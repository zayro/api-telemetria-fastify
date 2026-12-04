import fastifyPostgres from "@fastify/postgres";
import type { FastifyInstance } from "fastify";
import { logError } from "../../adapters/out/observability.js";

export async function registerPostgres(
  app: FastifyInstance,
  databaseUrl: string,
  authDatabaseUrl: string,
) {
  // Separa la carga de telemetría de los esquemas auth/hv y sus conexiones.
  await app.register(fastifyPostgres, { name: "telemetry", connectionString: databaseUrl });
  await app.register(fastifyPostgres, { name: "auth", connectionString: authDatabaseUrl });

  const pool = app.pg.telemetry!.pool;
  const authPool = app.pg.auth!.pool;
  for (const clientPool of [pool, authPool]) {
    clientPool.on("error", (error) => logError("pg_pool_error", error));
  }

  return { pool, authPool };
}
