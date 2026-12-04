import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import type { AuthUseCases } from "../../../../application/ports/in/auth.js";
import type { ModuleUseCases } from "../../../../application/ports/in/modules.js";
import type { AccountUseCases } from "../../../../application/ports/in/accounts.js";
import type { AuthAdminUseCases } from "../../../../application/ports/in/auth-admin.js";
import { registerAccountRoutes } from "./account-routes.js";
import { registerAuthAdminRoutes } from "./auth-admin-routes.js";
import { setAuthErrorHandler } from "./middleware/error-handlers.js";
import { noStore } from "./middleware/no-store.js";
import { decorateSession } from "./middleware/session.js";
import { registerAuthRateLimit } from "./plugins/rate-limit.js";
import { registerSessionJwt } from "./plugins/session-jwt.js";
import { registerSessionRoutes } from "./routes/session.js";

interface AuthOptions {
  auth: AuthUseCases;
  secret: string;
  expiresIn: number;
  accounts?: AccountUseCases;
  administration?: AuthAdminUseCases;
  modules?: ModuleUseCases;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  options: AuthOptions,
) {
  if (Buffer.byteLength(options.secret) < 32) {
    throw new Error("JWT_SECRET must contain at least 32 bytes");
  }
  const plugin: FastifyPluginAsync = async (auth) => {
    await registerSessionJwt(auth, options.secret, options.expiresIn);
    await registerAuthRateLimit(auth);
    decorateSession(auth);
    auth.addHook("onRequest", noStore);
    setAuthErrorHandler(auth);

    if (options.accounts) registerAccountRoutes(auth, options.accounts);
    if (options.modules) {
      const modules = options.modules;
      auth.get("/modules", async () => ({
        ok: true,
        modules: await modules.listActive(),
      }));
    }
    registerSessionRoutes(auth, options.auth, options.expiresIn);
    if (options.administration)
      registerAuthAdminRoutes(
        auth,
        options.administration,
        options.auth,
        options.modules,
      );
  };
  await app.register(plugin, { prefix: "/api/node/auth" });
}
