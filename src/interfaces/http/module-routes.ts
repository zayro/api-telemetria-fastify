import type { FastifyInstance } from "fastify";
import type { ModuleRepository } from "../../application/modules.js";

export function registerModuleRoutes(
  admin: FastifyInstance,
  repository: ModuleRepository,
) {
  const params = {
    type: "object",
    required: ["id"],
    properties: { id: { type: "integer", minimum: 1, maximum: 2147483647 } },
  };
  admin.get("/modules", async () => ({
    ok: true,
    modules: await repository.list(),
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
      const existing = (await repository.list()).find(
        (module) => module.id_modules === request.params.id,
      );
      if (existing?.code === "admin" && !request.body.active)
        return reply
          .code(409)
          .send({
            ok: false,
            error:
              "Administración debe permanecer activa para gestionar los accesos.",
          });
      const module = await repository.update(request.params.id, request.body);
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
      const result = await repository.forUser(request.params.id);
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
      const subject = (request.user as { sub?: string }).sub;
      if (Number(subject) === request.params.id) {
        const adminModule = (await repository.list()).find(
          (module) => module.code === "admin",
        );
        if (
          adminModule &&
          !request.body.moduleIds.includes(adminModule.id_modules)
        )
          return reply
            .code(409)
            .send({
              ok: false,
              error: "No puedes retirar tu propio acceso a Administración.",
            });
      }
      if (!(await repository.assign(request.params.id, request.body.moduleIds)))
        return reply
          .code(404)
          .send({ ok: false, error: "El usuario no existe." });
      return { ok: true };
    },
  );
}
