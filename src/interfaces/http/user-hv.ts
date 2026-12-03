import type { FastifyPluginAsync } from "fastify";
import type { Pool } from "pg";
import { requireModule } from "./module-access.js";
import type { ModuleAuthorization } from "./module-access.js";

interface HvBody {
  identificacion: string;
  informacion: Record<string, unknown>;
}

interface HvRow extends HvBody {
  created_at: Date | null;
}

interface HvOptions {
  pool: Pick<Pool, "query">;
  authorization: ModuleAuthorization;
}

const recordSchema = {
  type: "object",
  properties: {
    identificacion: { type: "string" },
    informacion: { type: "object", additionalProperties: true },
    created_at: { type: ["string", "null"], format: "date-time" },
  },
};
const identificacionSchema = {
  type: "string",
  minLength: 1,
  maxLength: 100,
  pattern: "\\S",
};

// AUTH_DATABASE_URL apunta a enterprise, donde tambien reside el esquema hv.
const userHvRoutes: FastifyPluginAsync<HvOptions> = async (app, { pool, authorization }) => {
  await requireModule(app, authorization, "hv");
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
  });
  app.setErrorHandler((error, request, reply) => {
    const err = error as { validation?: unknown; statusCode?: number };
    const status =
      err.statusCode && err.statusCode < 500 ? err.statusCode : 503;
    if (status === 503)
      request.log.error({ err: error }, "HV database unavailable");
    return reply.code(status).send({
      ok: false,
      error: err.validation
        ? "Datos del registro invalidos."
        : "No se pudo procesar la solicitud.",
    });
  });

  app.get(
    "/all",
    { schema: { response: { 200: { type: "array", items: recordSchema } } } },
    async () => {
      const { rows } = await pool.query<HvRow>(
        "SELECT identificacion, informacion, created_at FROM hv.registros_usuarios ORDER BY identificacion",
      );
      return rows;
    },
  );

  app.get<{ Params: { identificacion: string } }>(
    "/buscar/:identificacion",
    {
      schema: {
        params: {
          type: "object",
          required: ["identificacion"],
          properties: { identificacion: identificacionSchema },
        },
        response: { 200: { type: "array", items: recordSchema } },
      },
    },
    async (request) => {
      const { rows } = await pool.query<HvRow>(
        "SELECT identificacion, informacion, created_at FROM hv.registros_usuarios WHERE identificacion = $1",
        [request.params.identificacion],
      );
      return rows;
    },
  );

  app.post<{ Body: HvBody }>(
    "/save",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["identificacion", "informacion"],
          properties: {
            identificacion: identificacionSchema,
            informacion: { type: "object", additionalProperties: true },
          },
        },
        response: { 200: recordSchema, 201: recordSchema },
      },
    },
    async (request, reply) => {
      const { identificacion, informacion } = request.body;
      // ON CONFLICT evita duplicados incluso con solicitudes simultaneas.
      // created_at conserva la fecha original al actualizar.
      const { rows } = await pool.query<HvRow & { inserted: boolean }>(
        `INSERT INTO hv.registros_usuarios (identificacion, informacion)
         VALUES ($1, $2::jsonb)
         ON CONFLICT (identificacion) DO UPDATE
         SET informacion = EXCLUDED.informacion
         RETURNING identificacion, informacion, created_at, (xmax = 0) AS inserted`,
        [identificacion, JSON.stringify(informacion)],
      );
      const row = rows[0]!;
      return reply.code(row.inserted ? 201 : 200).send({
        identificacion: row.identificacion,
        informacion: row.informacion,
        created_at: row.created_at,
      });
    },
  );
};

export default userHvRoutes;
