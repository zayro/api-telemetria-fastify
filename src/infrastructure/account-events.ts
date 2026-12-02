import { Kafka, logLevel } from "kafkajs";
import type { Producer } from "kafkajs";
import type { Pool } from "pg";

interface AccountEvent {
  event_id: string;
  user_id: number;
  event_type: string;
  occurred_at: Date;
}

// La cuenta y su evento se guardan juntos. Kafka se reintenta sin repetir el registro.
export async function publishAccountEvents(
  pool: Pool,
  producer: Pick<Producer, "send">,
  topic: string,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<AccountEvent>(
      `SELECT event_id, user_id, event_type, occurred_at FROM auth.account_event_outbox
       WHERE published_at IS NULL ORDER BY occurred_at LIMIT 50 FOR UPDATE SKIP LOCKED`,
    );
    for (const event of rows) {
      await producer.send({
        topic,
        acks: -1,
        messages: [
          {
            key: String(event.user_id),
            value: JSON.stringify({ ...event, schema_version: 1 }),
          },
        ],
      });
      await client.query(
        "UPDATE auth.account_event_outbox SET published_at = now() WHERE event_id = $1",
        [event.event_id],
      );
    }
    await client.query("COMMIT");
    return rows.length;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export class KafkaAccountEvents {
  private readonly producer: Producer;
  private timer: ReturnType<typeof setInterval> | undefined;
  private pending: Promise<void> | undefined;

  constructor(
    private readonly pool: Pool,
    brokers: string[],
    private readonly topic: string,
    private readonly reportFailure: () => void,
  ) {
    this.producer = new Kafka({
      clientId: "auth-account-events",
      brokers,
      logLevel: logLevel.WARN,
    }).producer({
      allowAutoTopicCreation: false,
      idempotent: true,
      maxInFlightRequests: 1,
    });
  }

  async start() {
    await this.producer.connect();
    const flush = () => {
      if (this.pending) return;
      this.pending = publishAccountEvents(this.pool, this.producer, this.topic)
        .then(() => undefined)
        .catch(() => this.reportFailure())
        .finally(() => {
          this.pending = undefined;
        });
    };
    this.timer = setInterval(flush, 3000);
    this.timer.unref();
    flush();
  }

  async stop() {
    clearInterval(this.timer);
    await this.pending;
    await this.producer.disconnect();
  }
}
