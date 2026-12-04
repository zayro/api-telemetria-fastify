import type { FastifyInstance } from "fastify";
import { adminResources } from "../../../../domain/model/auth-admin.js";
import type {
  AdminResource,
  AdminValues,
} from "../../../../domain/model/auth-admin.js";
import type { AuthUseCases } from "../../../../application/ports/in/auth.js";
import { requireSession } from "./middleware/session.js";
import { setAdminErrorHandler } from "./middleware/error-handlers.js";
import type { ModuleUseCases } from "../../../../application/ports/in/modules.js";
import type { AuthAdminUseCases } from "../../../../application/ports/in/auth-admin.js";
import { registerModuleRoutes } from "./module-routes.js";

export function registerAuthAdminRoutes(
  auth: FastifyInstance,
  administration: AuthAdminUseCases,
  sessionAuth: Pick<AuthUseCases, "findProfile">,
  modules?: ModuleUseCases,
) {
  auth.register(
    async (admin) => {
      admin.addHook(
        "onRequest",
        requireSession(sessionAuth, {
          module: {
            code: "admin",
            forbiddenMessage: "No tienes permiso para administrar usuarios.",
          },
        }),
      );
      setAdminErrorHandler(admin);
      if (modules) registerModuleRoutes(admin, modules);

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
          rows: await administration.users(request.query.q),
        }),
      );
      admin.get("/options", async () => ({
        ok: true,
        ...(await administration.options()),
      }));

      for (const resource of Object.keys(adminResources) as AdminResource[]) {
        const spec = adminResources[resource];
        admin.get<{
          Querystring: { q: string; limit: number; offset: number };
        }>(`/${resource}`, { schema: { querystring } }, async (request) => ({
          ok: true,
          ...(await administration.list(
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
            const row = await administration.create(resource, request.body);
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
            const row = await administration.update(
              resource,
              request.params,
              request.body,
            );
            if (!row)
              return reply.code(404).send({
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
