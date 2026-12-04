import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";

const timeWindow = "1 minute";

export const authRateLimits = {
  login: { max: 10, timeWindow },
  register: { max: 5, timeWindow },
  forgotPassword: { max: 3, timeWindow },
  resetPassword: { max: 5, timeWindow },
};

export async function registerAuthRateLimit(app: FastifyInstance) {
  await app.register(rateLimit, { global: false });
}
