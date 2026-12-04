import type { FastifyInstance } from "fastify";
import type { UseCases } from "../../../../../application/ports/in/use-cases.js";
import type { StructuredLogger, Tracing } from "../../../out/contracts.js";
import { getGatewayAuth } from "../utils/gateway-auth.js";

interface DiagnosticsOptions {
  serviceName: string;
  useCases: Pick<UseCases, "simulate">;
  tracing: Pick<Tracing, "currentTraceId" | "withSpan">;
  log: StructuredLogger;
}

const MAX_DELAY_MS = 2000;
const DEFAULT_DELAY_MS = 100;

function parseDelay(value: string | undefined) {
  const parsed = Number.parseInt(value ?? String(DEFAULT_DELAY_MS), 10);
  return Number.isNaN(parsed)
    ? DEFAULT_DELAY_MS
    : Math.max(0, Math.min(parsed, MAX_DELAY_MS));
}

export function registerDiagnosticsRoutes(
  app: FastifyInstance,
  { serviceName, useCases, tracing, log }: DiagnosticsOptions,
) {
  app.get("/public", (request) => {
    const auth = getGatewayAuth(request);
    log("node_public_access", { authenticated: Boolean(auth.user) });
    return {
      ok: true,
      service: serviceName,
      message: "Este endpoint es publico. No requiere autenticacion JWT.",
      auth,
    };
  });

  app.get<{ Querystring: { delay_ms?: string; fail?: string } }>(
    "/",
    { prefixTrailingSlash: "no-slash" },
    (request, reply) => {
      const delayMs = parseDelay(request.query.delay_ms);
      const forceFail = request.query.fail === "1";
      const auth = getGatewayAuth(request);

      const spanAttributes = {
        "app.delay_ms": delayMs,
        ...(auth.user ? { "enduser.id": auth.user } : {}),
        ...(auth.email ? { "enduser.email": auth.email } : {}),
        ...(auth.roles.length > 0
          ? { "enduser.role": auth.roles.join(",") }
          : {}),
      };

      return tracing.withSpan(
        "node.business_logic",
        spanAttributes,
        async () => {
          await useCases.simulate(delayMs);

          if (forceFail) {
            log("node_simulated_error", { user: auth.user });
            return reply.code(500).send({
              ok: false,
              service: serviceName,
              trace_id: tracing.currentTraceId(),
              error: "Error simulado para validar observabilidad.",
              auth,
            });
          }

          log("node_ok", {
            delay_ms: delayMs,
            user: auth.user,
            email: auth.email,
            roles: auth.roles,
          });
          return {
            ok: true,
            service: serviceName,
            trace_id: tracing.currentTraceId(),
            message: "pong",
            auth,
          };
        },
      );
    },
  );
}
