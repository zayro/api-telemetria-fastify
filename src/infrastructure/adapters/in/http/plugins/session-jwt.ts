import jwt from "@fastify/jwt";
import type { FastifyInstance } from "fastify";

const algorithm = "HS256";
const issuer = "enterprise-auth";
const audience = "module-login";

export async function registerSessionJwt(
  app: FastifyInstance,
  secret: string,
  expiresIn?: number,
) {
  await app.register(jwt, {
    secret,
    ...(expiresIn === undefined
      ? {}
      : { sign: { algorithm, iss: issuer, aud: audience, expiresIn } }),
    verify: {
      algorithms: [algorithm],
      allowedIss: issuer,
      allowedAud: audience,
    },
  });
}
