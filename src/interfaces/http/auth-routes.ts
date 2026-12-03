import type {
  FastifyInstance,
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import { compare } from "bcryptjs";
import type { AuthRepository } from "../../application/auth.js";
import { canAccessModule } from "../../application/auth.js";
import type { ModuleRepository } from "../../application/modules.js";
import { registerAccountRoutes } from "./account-routes.js";
import type { AccountOptions } from "./account-routes.js";
import { registerAuthAdminRoutes } from "./auth-admin-routes.js";
import type { AuthAdminRepository } from "../../application/auth-admin.js";

interface AuthOptions {
  repository: AuthRepository;
  secret: string;
  expiresIn: number;
  accounts?: AccountOptions;
  administration?: AuthAdminRepository;
  modules?: ModuleRepository;
}

// Hash ficticio para que usuarios inexistentes tambien realicen una comparacion bcrypt.
const dummyHash =
  "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

export async function registerAuthRoutes(
  app: FastifyInstance,
  options: AuthOptions,
) {
  if (Buffer.byteLength(options.secret) < 32) {
    throw new Error("JWT_SECRET must contain at least 32 bytes");
  }
  const plugin: FastifyPluginAsync = async (auth) => {
    await auth.register(jwt, {
      secret: options.secret,
      sign: {
        algorithm: "HS256",
        iss: "enterprise-auth",
        aud: "module-login",
        expiresIn: options.expiresIn,
      },
      verify: {
        algorithms: ["HS256"],
        allowedIss: "enterprise-auth",
        allowedAud: "module-login",
      },
    });
    await auth.register(rateLimit, { global: false });
    auth.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "no-store");
    });
    auth.setErrorHandler((error, request, reply) => {
      const err = error as { statusCode?: number; validation?: unknown };
      const status =
        err.statusCode && err.statusCode < 500 ? err.statusCode : 503;
      if (status === 503)
        request.log.error({ err: error }, "Auth database unavailable");
      return reply.code(status).send({
        ok: false,
        error:
          status === 429
            ? "Demasiados intentos. Intenta nuevamente en un minuto."
            : err.validation
              ? "Datos inválidos. Revisa los campos e inténtalo nuevamente."
              : "No se pudo procesar la solicitud.",
      });
    });

    if (options.accounts) registerAccountRoutes(auth, options.accounts);
    if (options.modules) {
      const modules = options.modules;
      auth.get("/modules", async () => ({
        ok: true,
        modules: (await modules.list()).filter((module) => module.active),
      }));
    }

    auth.post<{
      Body: { username: string; password: string; module?: string };
    }>(
      "/login",
      {
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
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
        const { username, password } = request.body;
        if (Buffer.byteLength(password) > 72)
          return reply
            .code(400)
            .send({ ok: false, error: "Datos de acceso invalidos." });
        const credentials = await options.repository.findCredentials(
          username.trim(),
        );
        const validHash =
          credentials &&
          /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(credentials.password);
        const matches = await compare(
          password,
          validHash ? credentials.password : dummyHash,
        );
        const profile =
          credentials && validHash && matches
            ? await options.repository.findProfile(credentials.id)
            : null;
        if (!profile)
          return reply.code(401).send({
            ok: false,
            error: "Credenciales invalidas o cuenta no habilitada.",
          });
        if (
          request.body.module &&
          !canAccessModule(profile, request.body.module)
        ) {
          return reply
            .code(403)
            .send({
              ok: false,
              error:
                "No tienes acceso al módulo seleccionado. Solicita la asignación a un administrador.",
            });
        }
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
          expires_in: options.expiresIn,
          ...profile,
        };
      },
    );

    const currentProfile = async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      let subject: string;
      try {
        const payload = await request.jwtVerify<{ sub: string }>();
        subject = payload.sub;
        if (!/^\d+$/.test(subject) || !Number.isSafeInteger(Number(subject)))
          throw new Error("Invalid subject");
      } catch {
        reply
          .code(401)
          .send({ ok: false, error: "Sesion invalida o vencida." });
        return null;
      }
      const profile = await options.repository.findProfile(Number(subject));
      if (!profile)
        reply.code(401).send({ ok: false, error: "Cuenta no habilitada." });
      return profile;
    };
    if (options.administration)
      registerAuthAdminRoutes(
        auth,
        options.administration,
        currentProfile,
        options.modules,
      );
    auth.get<{ Querystring: { module?: string } }>(
      "/me",
      {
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
        const profile = await currentProfile(request, reply);
        if (
          profile &&
          request.query.module &&
          !canAccessModule(profile, request.query.module)
        ) {
          return reply
            .code(403)
            .send({ ok: false, error: "No tienes acceso a este módulo." });
        }
        if (profile) return { ok: true, ...profile };
      },
    );
    auth.get("/menu", async (request, reply) => {
      const profile = await currentProfile(request, reply);
      if (profile)
        return {
          ok: true,
          menu: profile.conf.menu,
          permissions: profile.conf.permissions,
        };
    });
  };
  await app.register(plugin, { prefix: "/api/node/auth" });
}
