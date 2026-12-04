import type { FastifyInstance } from "fastify";
import type { HttpMetrics, StructuredLogger } from "../../../out/contracts.js";
import { errorMessage } from "../../../../../domain/model/error-utils.js";

interface HealthOptions {
  serviceName: string;
  metrics: Pick<HttpMetrics, "contentType" | "render">;
  checkReadiness: () => Promise<void>;
  log: StructuredLogger;
}

export function registerHealthRoutes(
  app: FastifyInstance,
  { serviceName, metrics, checkReadiness, log }: HealthOptions,
) {
  app.get("/metrics", async (_request, reply) => {
    reply.header("Content-Type", metrics.contentType);
    return metrics.render();
  });

  app.get("/health/live", async () => ({ status: "UP", service: serviceName }));

  app.get("/health/ready", async (_request, reply) => {
    try {
      await checkReadiness();
      return { status: "UP", service: serviceName };
    } catch (err) {
      log("readiness_check_failed", { error: errorMessage(err) });
      return reply.code(503).send({ status: "DOWN", service: serviceName });
    }
  });
}
