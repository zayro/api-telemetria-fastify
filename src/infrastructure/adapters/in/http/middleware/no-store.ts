import type { onRequestHookHandler } from "fastify";

export const noStore: onRequestHookHandler = (_request, reply, done) => {
  reply.header("Cache-Control", "no-store");
  done();
};
