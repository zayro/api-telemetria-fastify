import type { FastifyInstance } from "fastify";
import type { AuthUseCases } from "../../../../../application/ports/in/auth.js";
import { canAccessModule } from "../../../../../domain/model/auth.js";
import { getSession, requireSession } from "../middleware/session.js";
import { authRateLimits } from "../plugins/rate-limit.js";

export function registerSessionRoutes(
  app: FastifyInstance,
  auth: AuthUseCases,
  expiresIn: number,
) {
  app.post<{
    Body: { username: string; password: string; module?: string };
  }>(
    "/login",
    {
      config: { rateLimit: authRateLimits.login },
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["username", "password"],
          properties: {
            module: { type: "string", enum: ["hv", "firma", "admin"] },
            username: {
              type: "string",
              minLength: 1,
              maxLength: 255,
              pattern: "\\S",
            },
            password: { type: "string", minLength: 1, maxLength: 72 },
          },
        },
      },
    },
    async (request, reply) => {
      const { username, password, module } = request.body;
      const result = await auth.login(username, password, module);
      if (result.status === "invalid-input")
        return reply
          .code(400)
          .send({ ok: false, error: "Datos de acceso invalidos." });
      if (result.status === "invalid-credentials")
        return reply.code(401).send({
          ok: false,
          error: "Credenciales invalidas o cuenta no habilitada.",
        });
      if (result.status !== "authenticated") {
        return reply.code(403).send({
          ok: false,
          error:
            "No tienes acceso al módulo seleccionado. Solicita la asignación a un administrador.",
        });
      }
      const { profile } = result;
      const token = await reply.jwtSign({
        sub: String(profile.user.id_users),
        email: profile.user.email,
        roles: profile.roles,
      });
      return {
        ok: true,
        token,
        access_token: token,
        token_type: "Bearer",
        expires_in: expiresIn,
        ...profile,
      };
    },
  );

  const sessionRequired = requireSession(auth);
  app.get<{ Querystring: { module?: string } }>(
    "/me",
    {
      preHandler: sessionRequired,
      schema: {
        querystring: {
          type: "object",
          properties: {
            module: { type: "string", enum: ["hv", "firma", "admin"] },
          },
        },
      },
    },
    async (request, reply) => {
      const { profile } = getSession(request);
      if (
        request.query.module &&
        !canAccessModule(profile, request.query.module)
      ) {
        return reply
          .code(403)
          .send({ ok: false, error: "No tienes acceso a este módulo." });
      }
      return { ok: true, ...profile };
    },
  );
  app.get("/menu", { preHandler: sessionRequired }, async (request) => {
    const { profile } = getSession(request);
    return {
      ok: true,
      menu: profile.conf.menu,
      permissions: profile.conf.permissions,
    };
  });
}
