import type { FastifyInstance, FastifyRequest } from "fastify";
import type { HttpMetrics } from "../../../out/contracts.js";

export function addHttpMetrics(
  app: FastifyInstance,
  metrics: Pick<HttpMetrics, "track">,
) {
  const timers = new WeakMap<
    FastifyRequest,
    ReturnType<HttpMetrics["track"]>
  >();
  app.addHook("preHandler", (request, _reply, done) => {
    const { url } = request.routeOptions;
    if (url) timers.set(request, metrics.track(url));
    done();
  });
  app.addHook("onResponse", (request, reply, done) => {
    timers.get(request)?.(reply.statusCode);
    done();
  });
}
