import { randomUUID } from "node:crypto";
import { shutdownTelemetry } from "./telemetry.js";
import fastify from "fastify";
import { loadConfig } from "./src/config.js";
import { createUseCases } from "./src/application/use-cases.js";
import {
  createTracing,
  createStructuredLogger,
} from "./src/infrastructure/observability.js";
import { createMetrics } from "./src/infrastructure/metrics.js";
import {
  createPool,
  ensureSchema,
  PostgresItemsRepository,
  PostgresEventsRepository,
} from "./src/infrastructure/postgres.js";
import {
  createRedisClient,
  RedisItemsCache,
} from "./src/infrastructure/redis.js";
import { KafkaEventConsumer } from "./src/infrastructure/kafka.js";
import { registerRoutes } from "./src/interfaces/http/routes.js";
import { registerAuthRoutes } from "./src/interfaces/http/auth-routes.js";
import { PostgresAuthRepository } from "./src/infrastructure/postgres-auth.js";
import { ensureModulesSchema } from "./src/infrastructure/postgres-modules.js";
import { PostgresModuleRepository } from "./src/infrastructure/postgres-module-access.js";
import { PostgresAuthAdminRepository } from "./src/infrastructure/postgres-auth-admin.js";
import userHvRoutes from "./src/interfaces/http/user-hv.js";
import {
  ensureAccountsSchema,
  PostgresAccountsRepository,
} from "./src/infrastructure/postgres-accounts.js";
import { createRecoveryMailer } from "./src/infrastructure/recovery-mailer.js";
import { KafkaAccountEvents } from "./src/infrastructure/account-events.js";

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

// Punto de composicion: unico lugar que conoce las implementaciones concretas.
async function main() {
  const config = loadConfig();
  const tracing = createTracing(config.serviceName);
  const log = createStructuredLogger(config.serviceName);
  const metrics = createMetrics(config.serviceName);

  const pool = createPool(config.databaseUrl);
  const authPool = createPool(config.authDatabaseUrl);
  const cache = createRedisClient(config.redisUrl);
  const accountEvents = new KafkaAccountEvents(
    authPool,
    config.kafkaBrokers,
    config.kafkaAuthTopic,
    () => log("auth_event_publish_failed", { retry: true }),
  );

  const useCases = createUseCases({
    itemsRepository: new PostgresItemsRepository(pool, tracing, log),
    itemsCache: new RedisItemsCache(cache, tracing, config.itemsCacheKey),
    eventsRepository: new PostgresEventsRepository(pool, tracing, log),
    generateId: randomUUID,
    sleep,
  });

  const consumer = new KafkaEventConsumer({
    brokers: config.kafkaBrokers,
    topic: config.kafkaTopic,
    dlqTopic: config.kafkaDlqTopic,
    groupId: config.kafkaConsumerGroup,
    clientId: config.serviceName,
    tracing,
    log,
    metrics,
    onEvent: (event) => useCases.recordConsumedEvent(event),
  });

  const app = fastify();
  registerRoutes(app, {
    serviceName: config.serviceName,
    useCases,
    metrics,
    tracing,
    log,
    async checkReadiness() {
      await pool.query("SELECT 1");
      await authPool.query("SELECT 1 FROM auth.users LIMIT 0");
      await cache.ping();
      if (!consumer.isConnected())
        throw new Error("Kafka consumer disconnected");
    },
  });

  let shutdownPromise: Promise<void> | undefined;
  function shutdown(): Promise<void> {
    shutdownPromise ??= (async () => {
      // Cada recurso se intenta cerrar aunque otro falle. Telemetria sale al final.
      const failures: unknown[] = [];
      for (const close of [
        () => app.close(),
        () => consumer.stop(),
        () => accountEvents.stop(),
        () => (cache.isOpen ? cache.quit() : Promise.resolve()),
        () => pool.end(),
        () => authPool.end(),
        () => shutdownTelemetry(),
      ]) {
        try {
          await close();
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length)
        throw new AggregateError(failures, "Service shutdown failed");
    })();
    return shutdownPromise;
  }
  const onSignal = () => {
    const deadline = setTimeout(() => process.exit(1), 10_000).unref();
    void shutdown().then(
      () => {
        clearTimeout(deadline);
        process.exitCode = 0;
      },
      (error: unknown) => {
        console.error(error);
        process.exitCode = 1;
      },
    );
  };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);

  try {
    await ensureAccountsSchema(authPool);
    await ensureModulesSchema(authPool);
    await registerAuthRoutes(app, {
      repository: new PostgresAuthRepository(authPool),
      administration: new PostgresAuthAdminRepository(authPool),
      modules: new PostgresModuleRepository(authPool),
      secret: config.jwtSecret,
      expiresIn: config.authTokenTtl,
      accounts: {
        repository: new PostgresAccountsRepository(authPool),
        mailer: createRecoveryMailer(config.smtp),
        recoveryUrl: config.recoveryUrl,
      },
    });
    await app.register(userHvRoutes, {
      pool: authPool,
      authorization: { secret: config.jwtSecret, repository: new PostgresAuthRepository(authPool) },
      prefix: "/api/node/records",
    });
    await ensureSchema(pool);
    await cache.connect();
    await consumer.start();
    await accountEvents.start();
    await app.listen({ host: "0.0.0.0", port: config.port });
  } catch (error) {
    await shutdown().catch((shutdownError: unknown) =>
      console.error(shutdownError),
    );
    throw error;
  }
}

main().catch(async (err: unknown) => {
  console.error(err);
  await shutdownTelemetry().catch((error: unknown) => console.error(error));
  process.exitCode = 1;
});
