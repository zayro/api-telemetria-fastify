import type { FastifyInstance } from "fastify";
import jwt from "@fastify/jwt";
import { canAccessModule } from "../../application/auth.js";
import type { AuthRepository } from "../../application/auth.js";

export interface ModuleAuthorization {
  secret: string;
  repository: AuthRepository;
}

export async function requireModule(
  app: FastifyInstance,
  options: ModuleAuthorization,
  code: string,
) {
  await app.register(jwt, {
    secret: options.secret,
    verify: {
      algorithms: ["HS256"],
      allowedIss: "enterprise-auth",
      allowedAud: "module-login",
    },
  });
  app.addHook("onRequest", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    let subject: string;
    try {
      subject = (await request.jwtVerify<{ sub: string }>()).sub;
      if (!/^\d+$/.test(subject) || !Number.isSafeInteger(Number(subject)))
        throw new Error("Invalid subject");
    } catch {
      return reply
        .code(401)
        .send({ ok: false, error: "Sesión inválida o vencida." });
    }
    const profile = await options.repository.findProfile(Number(subject));
    if (!profile)
      return reply
        .code(401)
        .send({ ok: false, error: "Cuenta no habilitada." });
    if (!canAccessModule(profile, code))
      return reply
        .code(403)
        .send({ ok: false, error: "No tienes acceso a este módulo." });
  });
}
