import type { FastifyInstance } from "fastify";
import { getSession } from "./middleware/session.js";
import type { ModuleUseCases } from "../../../../application/ports/in/modules.js";

export function registerModuleRoutes(
  admin: FastifyInstance,
  modules: ModuleUseCases,
) {
  const params = {
    type: "object",
    required: ["id"],
    properties: { id: { type: "integer", minimum: 1, maximum: 2147483647 } },
  };
  admin.get("/modules", async () => ({
    ok: true,
    modules: await modules.list(),
  }));
  admin.put<{
    Params: { id: number };
    Body: { name: string; active: boolean };
  }>(
    "/modules/:id",
    {
      schema: {
        params,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["name", "active"],
          properties: {
            name: {
              type: "string",
              minLength: 1,
              maxLength: 100,
              pattern: "\\S",
            },
            active: { type: "boolean" },
          },
        },
      },
    },
    async (request, reply) => {
      const module = await modules.update(request.params.id, request.body);
      if (module === "protected")
        return reply.code(409).send({
          ok: false,
          error:
            "Administración debe permanecer activa para gestionar los accesos.",
        });
      if (!module)
        return reply
          .code(404)
          .send({ ok: false, error: "El módulo no existe." });
      return { ok: true, module };
    },
  );
  admin.get<{ Params: { id: number } }>(
    "/users/:id/modules",
    { schema: { params } },
    async (request, reply) => {
      const result = await modules.forUser(request.params.id);
      if (!result)
        return reply
          .code(404)
          .send({ ok: false, error: "El usuario no existe." });
      return { ok: true, ...result };
    },
  );
  admin.put<{ Params: { id: number }; Body: { moduleIds: number[] } }>(
    "/users/:id/modules",
    {
      schema: {
        params,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["moduleIds"],
          properties: {
            moduleIds: {
              type: "array",
              maxItems: 3,
              uniqueItems: true,
              items: { type: "integer", minimum: 1, maximum: 2147483647 },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const result = await modules.assign(
        getSession(request).userId,
        request.params.id,
        request.body.moduleIds,
      );
      if (result === "protected")
        return reply.code(409).send({
          ok: false,
          error: "No puedes retirar tu propio acceso a Administración.",
        });
      if (result === "missing")
        return reply
          .code(404)
          .send({ ok: false, error: "El usuario no existe." });
      return { ok: true };
    },
  );
}
