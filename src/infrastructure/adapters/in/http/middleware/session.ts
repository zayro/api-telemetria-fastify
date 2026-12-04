import type {
  FastifyInstance,
  FastifyRequest,
  preHandlerAsyncHookHandler,
} from "fastify";
import { canAccessModule } from "../../../../../domain/model/auth.js";
import type { AuthProfile } from "../../../../../domain/model/auth.js";
import type { AuthUseCases } from "../../../../../application/ports/in/auth.js";

interface Session {
  userId: number;
  profile: AuthProfile;
}

interface SessionOptions {
  invalidMessage?: string;
  module?: { code: string; forbiddenMessage: string };
}

const sessionKey = "authenticatedSession";

export function decorateSession(app: FastifyInstance) {
  app.decorateRequest(sessionKey, null);
}

export function getSession(request: FastifyRequest): Session {
  return request.getDecorator<Session>(sessionKey);
}

export function requireSession(
  auth: Pick<AuthUseCases, "findProfile">,
  {
    invalidMessage = "Sesion invalida o vencida.",
    module,
  }: SessionOptions = {},
): preHandlerAsyncHookHandler {
  return async (request, reply) => {
    let userId: number;
    try {
      const { sub } = await request.jwtVerify<{ sub: string }>();
      userId = Number(sub);
      if (!/^\d+$/.test(sub) || !Number.isSafeInteger(userId))
        throw new Error("Invalid subject");
    } catch {
      return reply.code(401).send({ ok: false, error: invalidMessage });
    }
    // Consulta el perfil vigente en cada petición protegida.
    const profile = await auth.findProfile(userId);
    if (!profile)
      return reply
        .code(401)
        .send({ ok: false, error: "Cuenta no habilitada." });
    if (module && !canAccessModule(profile, module.code))
      return reply
        .code(403)
        .send({ ok: false, error: module.forbiddenMessage });
    request.setDecorator(sessionKey, { userId, profile } satisfies Session);
  };
}
