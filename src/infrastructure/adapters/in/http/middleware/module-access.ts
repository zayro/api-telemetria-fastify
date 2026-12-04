import type { FastifyInstance } from "fastify";
import type { AuthUseCases } from "../../../../../application/ports/in/auth.js";
import { noStore } from "./no-store.js";
import { decorateSession, requireSession } from "./session.js";
import { registerSessionJwt } from "../plugins/session-jwt.js";

export interface ModuleAuthorization {
  secret: string;
  auth: Pick<AuthUseCases, "findProfile">;
}

export async function requireModule(
  app: FastifyInstance,
  { secret, auth }: ModuleAuthorization,
  code: string,
) {
  await registerSessionJwt(app, secret);
  decorateSession(app);
  app.addHook("onRequest", noStore);
  app.addHook(
    "onRequest",
    requireSession(auth, {
      invalidMessage: "Sesión inválida o vencida.",
      module: { code, forbiddenMessage: "No tienes acceso a este módulo." },
    }),
  );
}
