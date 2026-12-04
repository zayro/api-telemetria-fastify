import fastifyKafka from "@fastify/kafka";
import { compatibilityPartitioner } from "@platformatic/kafka";
import type { FastifyInstance } from "fastify";

export async function registerAccountEventsProducer(app: FastifyInstance, brokers: string[]) {
  await app.register(fastifyKafka, {
    producer: {
      bootstrapBrokers: brokers,
      clientId: "auth-account-events",
      autocreateTopics: false,
      idempotent: true,
      acks: -1,
      // Mantiene la asignación de partición por usuario al migrar desde KafkaJS.
      partitioner: compatibilityPartitioner,
    },
  });
  return app.kafka.producer!;
}
