import type { FastifyInstance } from "fastify";
import type { UseCases } from "../../../../application/ports/in/use-cases.js";
import type {
  HttpMetrics,
  Tracing,
  StructuredLogger,
} from "../../out/contracts.js";
import { addHttpMetrics } from "./middleware/http-metrics.js";
import { registerDiagnosticsRoutes } from "./routes/diagnostics.js";
import { registerEventRoutes } from "./routes/events.js";
import { registerItemRoutes } from "./routes/items.js";
import { registerHealthRoutes } from "./routes/health.js";
import { setTelemetryErrorHandler } from "./middleware/error-handlers.js";

interface RouteDependencies {
  serviceName: string;
  useCases: UseCases;
  metrics: HttpMetrics;
  tracing: Pick<Tracing, "currentTraceId" | "withSpan">;
  log: StructuredLogger;
  checkReadiness: () => Promise<void>;
}

export function registerRoutes(
  app: FastifyInstance,
  options: RouteDependencies,
) {
  app.register(
    async (api) => {
      addHttpMetrics(api, options.metrics);
      setTelemetryErrorHandler(api);
      registerDiagnosticsRoutes(api, options);
      registerItemRoutes(api, options);
      registerEventRoutes(api, options);
    },
    { prefix: "/api/fastify" },
  );
  registerHealthRoutes(app, options);
}
