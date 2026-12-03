import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { adminResources } from "../../application/auth-admin.js";
import type {
  AdminResource,
  AdminValues,
  AuthAdminRepository,
} from "../../application/auth-admin.js";
import type { AuthProfile } from "../../application/auth.js";
import { canAccessModule } from "../../application/auth.js";
import type { ModuleRepository } from "../../application/modules.js";
import { registerModuleRoutes } from "./module-routes.js";

export function registerAuthAdminRoutes(
  auth: FastifyInstance,
  repository: AuthAdminRepository,
  currentProfile: (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => Promise<AuthProfile | null>,
  modules?: ModuleRepository,
) {
  auth.register(
    async (admin) => {
      // Reconsulta permisos en cada operacion: no confia en roles del cliente o del JWT.
      admin.addHook("onRequest", async (request, reply) => {
        const profile = await currentProfile(request, reply);
        if (!profile || reply.sent) return;
        if (!canAccessModule(profile, "admin")) {
          return reply
            .code(403)
            .send({
              ok: false,
              error: "No tienes permiso para administrar usuarios.",
            });
        }
      });

      if (modules) registerModuleRoutes(admin, modules);
      admin.setErrorHandler((error, request, reply) => {
        const err = error as { code?: string; statusCode?: number };
        if (["23503", "23505", "22003"].includes(err.code ?? "")) {
          return reply
            .code(409)
            .send({
              ok: false,
              error:
                "Revisa los datos: el usuario, rol o empresa no existe, o el registro está duplicado.",
            });
        }
        if (err.statusCode && err.statusCode < 500) {
          return reply
            .code(err.statusCode)
            .send({
              ok: false,
              error: "Datos inválidos. Revisa los campos e intenta nuevamente.",
            });
        }
        request.log.error({ err: error }, "Auth administration unavailable");
        return reply
          .code(503)
          .send({
            ok: false,
            error:
              "No se pudo guardar o consultar la información. Intenta nuevamente.",
          });
      });

      const querystring = {
        type: "object",
        additionalProperties: false,
        properties: {
          q: { type: "string", maxLength: 255, default: "" },
          limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          offset: {
            type: "integer",
            minimum: 0,
            maximum: 10000000,
            default: 0,
          },
        },
      };
      admin.get<{ Querystring: { q: string } }>(
        "/users",
        { schema: { querystring } },
        async (request) => ({
          ok: true,
          rows: await repository.users(request.query.q),
        }),
      );
      admin.get("/options", async () => ({
        ok: true,
        ...(await repository.options()),
      }));

      for (const resource of Object.keys(adminResources) as AdminResource[]) {
        const spec = adminResources[resource];
        admin.get<{
          Querystring: { q: string; limit: number; offset: number };
        }>(`/${resource}`, { schema: { querystring } }, async (request) => ({
          ok: true,
          ...(await repository.list(
            resource,
            request.query.q,
            request.query.limit,
            request.query.offset,
          )),
        }));
        const body = {
          type: "object",
          additionalProperties: false,
          required: Object.keys(spec.fields).filter(
            (field) => field !== "image",
          ),
          properties: spec.fields,
        };
        admin.post<{ Body: AdminValues }>(
          `/${resource}`,
          { schema: { body } },
          async (request, reply) => {
            const row = await repository.create(resource, request.body);
            return reply.code(201).send({ ok: true, row });
          },
        );
        const params = {
          type: "object",
          additionalProperties: false,
          required: spec.keys,
          properties: Object.fromEntries(
            spec.keys.map((key) => [
              key,
              { type: "integer", minimum: 1, maximum: 2147483647 },
            ]),
          ),
        };
        admin.put<{ Params: AdminValues; Body: AdminValues }>(
          `/${resource}/${spec.keys.map((key) => `:${key}`).join("/")}`,
          { schema: { body, params } },
          async (request, reply) => {
            const row = await repository.update(
              resource,
              request.params,
              request.body,
            );
            if (!row)
              return reply
                .code(404)
                .send({
                  ok: false,
                  error: "El registro ya no existe. Actualiza la lista.",
                });
            return { ok: true, row };
          },
        );
      }
    },
    { prefix: "/admin" },
  );
}
