import test from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { publishAccountEvents } from "../src/infrastructure/adapters/out/account-events.js";

function database() {
  const statements: string[] = [];
  const event = {
    event_id: "3246bfa7-eade-4dd2-8c7f-00e6402e1294",
    user_id: 42,
    event_type: "auth.user.registered",
    occurred_at: new Date(),
  };
  let released = false;
  const pool = {
    async connect() {
      return {
        async query(sql: string) {
          statements.push(sql);
          return { rows: sql.startsWith("SELECT") ? [event] : [] };
        },
        release() {
          released = true;
        },
      };
    },
  } as unknown as Pool;
  return { pool, statements, event, released: () => released };
}

test("outbox publishes minimal user events and marks delivery only after Kafka acknowledges", async () => {
  const f = database();
  let payload: Record<string, unknown> | undefined;
  const count = await publishAccountEvents(
    f.pool,
    {
      async send(batch) {
        assert.equal(
          f.statements.some((sql) => sql.startsWith("UPDATE")),
          false,
        );
        assert.equal(batch.topic, "auth.user-events");
        assert.equal(batch.acks, -1);
        payload = JSON.parse(String(batch.messages[0]!.value));
        return [];
      },
    },
    "auth.user-events",
  );
  assert.equal(count, 1);
  assert.deepEqual(Object.keys(payload!).sort(), [
    "event_id",
    "event_type",
    "occurred_at",
    "schema_version",
    "user_id",
  ]);
  assert.equal(payload!.user_id, 42);
  assert.equal(f.statements.at(-1), "COMMIT");
  assert.equal(f.released(), true);
});

test("Kafka failures roll back outbox delivery, leaving the account event available for retry", async () => {
  const f = database();
  await assert.rejects(
    publishAccountEvents(
      f.pool,
      {
        async send() {
          throw new Error("Kafka unavailable");
        },
      },
      "auth.user-events",
    ),
    /Kafka unavailable/,
  );
  assert.equal(
    f.statements.some((sql) => sql.startsWith("UPDATE")),
    false,
  );
  assert.equal(f.statements.at(-1), "ROLLBACK");
  assert.equal(f.released(), true);
});
