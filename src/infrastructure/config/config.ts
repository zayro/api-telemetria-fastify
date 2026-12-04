export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const port = Number(env.SERVICE_PORT || 8084);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SERVICE_PORT must be an integer between 1 and 65535");
  }
  const kafkaBrokers = (env.KAFKA_BROKERS || "kafka:9092")
    .split(",")
    .map((broker) => broker.trim());
  if (kafkaBrokers.some((broker) => !broker))
    throw new Error("KAFKA_BROKERS contains an empty broker");
  const databaseUrl = env.DATABASE_URL || "postgresql://app:app@postgres:5432/app";
  const redisUrl = env.REDIS_URL || "redis://redis:6379/0";
  // La autenticación puede aislarse en otra base; por defecto reutiliza la principal.
  const authDatabaseUrl = env.AUTH_DATABASE_URL || databaseUrl;
  const authTokenTtl = Number(env.AUTH_TOKEN_TTL_SECONDS || 3600);
  const smtpPort = Number(env.SMTP_PORT || 587);
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535)
    throw new Error("SMTP_PORT must be an integer between 1 and 65535");
  if (env.SMTP_SECURE && !["true", "false"].includes(env.SMTP_SECURE))
    throw new Error("SMTP_SECURE must be true or false");
  // El enlace público de recuperación no debe incluir credenciales en la URL.
  const recoveryUrl = env.AUTH_RECOVERY_URL || "http://localhost:8000/web/login/recoveryPass";
  const parsedRecoveryUrl = new URL(recoveryUrl);
  if (
    !["http:", "https:"].includes(parsedRecoveryUrl.protocol) ||
    parsedRecoveryUrl.username ||
    parsedRecoveryUrl.password
  )
    throw new Error("AUTH_RECOVERY_URL must be an HTTP(S) URL without credentials");
  if (!Number.isInteger(authTokenTtl) || authTokenTtl < 60 || authTokenTtl > 86400) {
    throw new Error("AUTH_TOKEN_TTL_SECONDS must be between 60 and 86400");
  }
  // Valida el protocolo y el host antes de pasar estas URLs a los clientes de infraestructura.
  for (const [name, value, protocols] of [
    ["DATABASE_URL", databaseUrl, ["postgres:", "postgresql:"]],
    ["AUTH_DATABASE_URL", authDatabaseUrl, ["postgres:", "postgresql:"]],
    ["REDIS_URL", redisUrl, ["redis:", "rediss:"]],
  ] as const) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`${name} must be a valid URL`);
    }
    if (!(protocols as readonly string[]).includes(url.protocol) || !url.hostname) {
      throw new Error(`${name} has an invalid protocol or host`);
    }
  }
  return {
    serviceName: env.SERVICE_NAME || "test-fastify-service",
    port,
    databaseUrl,
    authDatabaseUrl,
    jwtSecret: env.JWT_SECRET || "",
    authTokenTtl,
    recoveryUrl,
    smtp: {
      host: env.SMTP_HOST || "",
      port: smtpPort,
      secure: env.SMTP_SECURE === "true",
      user: env.SMTP_USER || "",
      password: env.SMTP_PASSWORD || "",
      from: env.SMTP_FROM || "",
    },
    redisUrl,
    kafkaBrokers,
    kafkaTopic: env.KAFKA_TOPIC || "test.events",
    kafkaAuthTopic: env.KAFKA_AUTH_TOPIC || "auth.user-events",
    kafkaDlqTopic: env.KAFKA_DLQ_TOPIC || "test.events.dlq",
    kafkaConsumerGroup: env.KAFKA_CONSUMER_GROUP || "test-fastify-service",
    // Sufijo v2: el formato cacheado cambio respecto a versiones anteriores
    itemsCacheKey: "node:items:v2",
  };
}
