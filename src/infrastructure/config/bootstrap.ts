import { randomUUID } from "node:crypto";
import { shutdownTelemetry } from "./telemetry.js";
import fastify from "fastify";
import fastifyKafka from "@fastify/kafka";
import fastifyPostgres from "@fastify/postgres";
import fastifyRedis from "@fastify/redis";
import { compatibilityPartitioner } from "@platformatic/kafka";
import { loadConfig } from "./config.js";
import { createUseCases } from "../../application/services/use-cases.js";
import { createAuthService } from "../../application/services/auth.js";
import { createAccountService } from "../../application/services/accounts.js";
import { createAuthAdminService } from "../../application/services/auth-admin.js";
import { createModuleService } from "../../application/services/modules.js";
import { createHvService } from "../../application/services/user-hv.js";
import {
  createTracing,
  createStructuredLogger,
  logError,
} from "../adapters/out/observability.js";
import { createMetrics } from "../adapters/out/metrics.js";
import {
  ensureSchema,
  PostgresItemsRepository,
  PostgresEventsRepository,
} from "../adapters/out/postgres.js";
import { RedisItemsCache } from "../adapters/out/redis.js";
import { KafkaEventConsumer } from "../adapters/in/kafka.js";
import { registerRoutes } from "../adapters/in/http/routes.js";
import { registerAuthRoutes } from "../adapters/in/http/auth-routes.js";
import { PostgresAuthRepository } from "../adapters/out/postgres-auth.js";
import { ensureModulesSchema } from "../adapters/out/postgres-modules.js";
import { PostgresModuleRepository } from "../adapters/out/postgres-module-access.js";
import { PostgresAuthAdminRepository } from "../adapters/out/postgres-auth-admin.js";
import userHvRoutes from "../adapters/in/http/user-hv.js";
import {
  ensureAccountsSchema,
  PostgresAccountsRepository,
} from "../adapters/out/postgres-accounts.js";
import { createRecoveryMailer } from "../adapters/out/recovery-mailer.js";
import { KafkaAccountEvents } from "../adapters/out/account-events.js";
import { PostgresHvRepository } from "../adapters/out/postgres-user-hv.js";

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

// Punto de composicion: unico lugar que conoce las implementaciones concretas.
async function main() {
  const config = loadConfig();
  const tracing = createTracing(config.serviceName);
  const log = createStructuredLogger(config.serviceName);
  const metrics = createMetrics(config.serviceName);

  const app = fastify();
  let stopConsumer: (() => Promise<void>) | undefined;
  let accountEvents: KafkaAccountEvents | undefined;
  let shutdownPromise: Promise<void> | undefined;
  function shutdown(): Promise<void> {
    shutdownPromise ??= (async () => {
      // Los workers usan los pools y el productor que Fastify cierra.
      const failures: unknown[] = [];
      for (const close of [
        () => stopConsumer?.(),
        () => accountEvents?.stop(),
        () => app.close(),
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
    await app.register(fastifyPostgres, {
      name: "telemetry",
      connectionString: config.databaseUrl,
    });
    await app.register(fastifyPostgres, {
      name: "auth",
      connectionString: config.authDatabaseUrl,
    });
    const pool = app.pg.telemetry!.pool;
    const authPool = app.pg.auth!.pool;
    for (const clientPool of [pool, authPool]) {
      clientPool.on("error", (error) => logError("pg_pool_error", error));
    }

    await app.register(fastifyRedis, { url: config.redisUrl });
    const cache = app.redis;
    cache.on("error", (error) => logError("redis_error", error));

    await app.register(fastifyKafka, {
      producer: {
        bootstrapBrokers: config.kafkaBrokers,
        clientId: "auth-account-events",
        autocreateTopics: false,
        idempotent: true,
        acks: -1,
        // Mantiene la asignación de partición por usuario al migrar desde KafkaJS.
        partitioner: compatibilityPartitioner,
      },
    });
    const producer = app.kafka.producer!;
    accountEvents = new KafkaAccountEvents(
      authPool,
      (message) => producer.push(message),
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
    stopConsumer = () => consumer.stop();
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

    await ensureAccountsSchema(authPool);
    await ensureModulesSchema(authPool);
    const auth = createAuthService(new PostgresAuthRepository(authPool));
    await registerAuthRoutes(app, {
      auth,
      administration: createAuthAdminService(
        new PostgresAuthAdminRepository(authPool),
      ),
      modules: createModuleService(new PostgresModuleRepository(authPool)),
      secret: config.jwtSecret,
      expiresIn: config.authTokenTtl,
      accounts: createAccountService({
        repository: new PostgresAccountsRepository(authPool),
        mailer: createRecoveryMailer(config.smtp),
        recoveryUrl: config.recoveryUrl,
      }),
    });
    await app.register(userHvRoutes, {
      useCases: createHvService(new PostgresHvRepository(authPool)),
      authorization: { secret: config.jwtSecret, auth },
      prefix: "/api/node/records",
    });
    await ensureSchema(pool);
    await consumer.start();
    accountEvents.start();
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
