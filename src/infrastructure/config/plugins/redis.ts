import fastifyRedis from "@fastify/redis";
import type { FastifyInstance } from "fastify";
import { logError } from "../../adapters/out/observability.js";

export async function registerRedis(app: FastifyInstance, url: string) {
  await app.register(fastifyRedis, { url });
  app.redis.on("error", (error) => logError("redis_error", error));
  return app.redis;
}
