import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fastify from "fastify";
import pg from "pg";
import userHvRoutes from "../src/infrastructure/adapters/in/http/user-hv.js";
import { createHvService } from "../src/application/services/user-hv.js";
import { PostgresHvRepository } from "../src/infrastructure/adapters/out/postgres-user-hv.js";
import { createSigner } from "fast-jwt";
import { testProfile } from "./auth-fixtures.js";

const prefix = "/api/node/records";
const secret = "synthetic-hv-test-secret-with-more-than-32-bytes";
const authorization = {
  secret,
  auth: {
    findProfile: async () => testProfile,
  },
};
function authorizedApp() {
  const app = fastify();
  const token = createSigner({
    key: secret,
    iss: "enterprise-auth",
    aud: "module-login",
  })({ sub: "10", exp: Math.floor(Date.now() / 1000) + 60 });
  app.addHook("onRequest", async (request) => {
    request.headers.authorization = `Bearer ${token}`;
  });
  return app;
}

test("HV validates input before querying and hides database errors", async (t) => {
  const app = authorizedApp();
  t.after(() => app.close());
  let queries = 0;
  await app.register(userHvRoutes, {
    prefix,
    authorization,
    useCases: createHvService(
      new PostgresHvRepository({
        query: (async () => {
          queries++;
          throw new Error("private database details");
        }) as pg.Pool["query"],
      }),
    ),
  });
  for (const payload of [
    {},
    { identificacion: "", informacion: {} },
    { identificacion: "   ", informacion: {} },
    { identificacion: "x".repeat(101), informacion: {} },
    { identificacion: "123", informacion: null },
    { identificacion: "123", informacion: [] },
    { identificacion: "123", informacion: "invalid" },
    { identificacion: "123" },
  ]) {
    const response = await app.inject({
      method: "POST",
      url: `${prefix}/save`,
      payload,
    });
    assert.equal(response.statusCode, 400);
  }
  assert.equal(queries, 0);
  const response = await app.inject({
    method: "POST",
    url: `${prefix}/save`,
    payload: { identificacion: "123", informacion: {} },
  });
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.includes("private database details"), false);
  assert.equal(response.headers["cache-control"], "no-store");
});

test(
  "HV creates, updates and reads PostgreSQL records without duplicates",
  {
    skip: !process.env.HV_TEST_DATABASE_URL,
  },
  async (t) => {
    const pool = new pg.Pool({
      connectionString: process.env.HV_TEST_DATABASE_URL!,
    });
    const client = await pool.connect().catch(async (error: unknown) => {
      await pool.end();
      throw error;
    });
    const app = authorizedApp();
    t.after(async () => {
      try {
        await app.close();
      } finally {
        try {
          await client.query("ROLLBACK");
        } finally {
          client.release();
          await pool.end();
        }
      }
    });
    await client.query("BEGIN");
    await app.register(userHvRoutes, {
      prefix,
      useCases: createHvService(new PostgresHvRepository(client)),
      authorization,
    });
    const identificacion = `hv-test-${randomUUID()}`;
    const informacion = {
      nombre: "Prueba",
      nested: { items: ["uno", "dos"], active: true },
    };
    const save = (value: Record<string, unknown>) =>
      app.inject({
        method: "POST",
        url: `${prefix}/save`,
        payload: { identificacion, informacion: value },
      });
    const created = await save(informacion);
    assert.equal(created.statusCode, 201, created.body);
    assert.deepEqual(created.json().informacion, informacion);
    assert.equal(created.json().identificacion, identificacion);
    assert.ok(created.json().created_at);
    assert.equal("inserted" in created.json(), false);
    const updatedInfo = {
      ...informacion,
      nombre: "Actualizado",
      extra: { text: "áéí'" },
    };
    const updated = await save(updatedInfo);
    assert.equal(updated.statusCode, 200, updated.body);
    assert.deepEqual(updated.json().informacion, updatedInfo);
    assert.equal(updated.json().created_at, created.json().created_at);
    const found = await app.inject(`${prefix}/buscar/${identificacion}`);
    assert.equal(found.statusCode, 200);
    assert.deepEqual(found.json(), [updated.json()]);
    const all = await app.inject(`${prefix}/all`);
    assert.equal(all.statusCode, 200);
    assert.deepEqual(
      all
        .json()
        .find(
          (row: { identificacion: string }) =>
            row.identificacion === identificacion,
        ),
      updated.json(),
    );
    const concurrent = await Promise.all([
      save({ version: 1 }),
      save({ version: 2 }),
    ]);
    assert.deepEqual(
      concurrent.map((response) => response.statusCode),
      [200, 200],
    );
    const count = await client.query(
      "SELECT count(*)::int AS count FROM hv.registros_usuarios WHERE identificacion = $1",
      [identificacion],
    );
    assert.equal(count.rows[0].count, 1);
    const missing = await app.inject(
      `${prefix}/buscar/hv-test-missing-${randomUUID()}`,
    );
    assert.deepEqual(missing.json(), []);
    const injection = await app.inject(
      `${prefix}/buscar/${encodeURIComponent("' OR 1=1 --")}`,
    );
    assert.deepEqual(injection.json(), []);
  },
);
