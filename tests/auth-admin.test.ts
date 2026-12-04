import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fastify from "fastify";
import { testModules } from "./auth-fixtures.js";
import { createSigner } from "fast-jwt";
import type { Pool } from "pg";
import { registerAuthRoutes } from "../src/infrastructure/adapters/in/http/auth-routes.js";
import { PostgresAuthAdminRepository } from "../src/infrastructure/adapters/out/postgres-auth-admin.js";
import { createAuthService } from "../src/application/services/auth.js";
import { createAuthAdminService } from "../src/application/services/auth-admin.js";
import type {
  AdminResource,
  AdminValues,
} from "../src/domain/model/auth-admin.js";
import type { AuthAdminRepository } from "../src/domain/ports/out/auth-admin.js";

const secret = "synthetic-admin-test-secret-with-more-than-32-bytes";
const token = (claims = {}) =>
  createSigner({ key: secret, iss: "enterprise-auth", aud: "module-login" })({
    sub: "10",
    exp: Math.floor(Date.now() / 1000) + 60,
    ...claims,
  });
const values: Record<AdminResource, AdminValues> = {
  roles: { name: "TEST", permission: "[user:read]" },
  validations: { id_users: 12, id_users_roles: 6, status: 1, verified: 1 },
  information: {
    id_users: 12,
    first_name: "Test",
    second_name: null,
    first_surname: "User",
    second_surname: null,
    phone: 12345,
    id_company: null,
  },
};

async function fixture(t: TestContext) {
  const app = fastify();
  let permissions = ["admin"];
  let active = true;
  let failure: Error | null = null;
  let missing = false;
  const calls: {
    operation: string;
    resource?: AdminResource;
    values?: AdminValues;
    keys?: AdminValues;
    search?: string;
    limit?: number;
    offset?: number;
  }[] = [];
  const repository: AuthAdminRepository = {
    async list(resource, search, limit, offset) {
      calls.push({ operation: "list", resource, search, limit, offset });
      if (failure) throw failure;
      return { rows: [{ id_users: 12, username: "synthetic" }], total: 1 };
    },
    async users(search) {
      calls.push({ operation: "users", search });
      return [{ id_users: 12, username: "synthetic" }];
    },
    async options() {
      return { roles: [{ id_users_roles: 6, name: "TEST" }], companies: [] };
    },
    async create(resource, body) {
      calls.push({ operation: "create", resource, values: body });
      if (failure) throw failure;
      return { id_users_roles: 20 };
    },
    async update(resource, keys, body) {
      calls.push({ operation: "update", resource, keys, values: body });
      if (failure) throw failure;
      return missing ? null : { id_users_roles: 20 };
    },
  };
  await registerAuthRoutes(app, {
    secret,
    expiresIn: 60,
    administration: createAuthAdminService(repository),
    auth: createAuthService({
      async findCredentials() {
        return null;
      },
      async findProfile() {
        return active
          ? {
              user: {
                id_users: 10,
                username: "tester",
                email: "test@example.invalid",
                nombrecompleto: "Test",
              },
              roles: ["DEVELOPER"],
              modules: testModules,
              conf: { permissions, menu: [] },
            }
          : null;
      },
    }),
  });
  t.after(() => app.close());
  const headers = { authorization: `Bearer ${token()}` };
  return {
    app,
    calls,
    headers,
    revoke: () => {
      permissions = [];
    },
    disable: () => {
      active = false;
    },
    fail: (err: Error) => {
      failure = err;
    },
    missing: () => {
      missing = true;
    },
  };
}

test("all admin reads and writes require a valid authenticated session", async (t) => {
  const f = await fixture(t);
  for (const path of [
    "roles",
    "validations",
    "information",
    "users",
    "options",
  ]) {
    for (const headers of [
      {},
      { authorization: "Bearer invalid" },
      { authorization: `Bearer ${token({ exp: 1 })}` },
    ]) {
      assert.equal(
        (await f.app.inject({ url: `/api/node/auth/admin/${path}`, headers }))
          .statusCode,
        401,
      );
    }
  }
  for (const method of ["POST", "PUT"] as const) {
    const result = await f.app.inject({
      method,
      url: `/api/node/auth/admin/roles${method === "PUT" ? "/1" : ""}`,
      payload: values.roles,
    });
    assert.equal(result.statusCode, 401);
  }
  assert.equal(f.calls.length, 0);
});

test("permissions are checked in the database on every operation, even when JWT claims say admin", async (t) => {
  const f = await fixture(t);
  const url = "/api/node/auth/admin/roles";
  assert.equal(
    (await f.app.inject({ url, headers: f.headers })).statusCode,
    200,
  );
  f.revoke();
  for (const path of [
    "roles",
    "validations",
    "information",
    "users",
    "options",
  ]) {
    assert.equal(
      (
        await f.app.inject({
          url: `/api/node/auth/admin/${path}`,
          headers: {
            authorization: `Bearer ${token({ roles: ["ADMIN"], permissions: ["admin"] })}`,
          },
        })
      ).statusCode,
      403,
    );
  }
  assert.equal(
    (
      await f.app.inject({
        method: "POST",
        url,
        headers: f.headers,
        payload: values.roles,
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await f.app.inject({
        method: "PUT",
        url: `${url}/1`,
        headers: f.headers,
        payload: values.roles,
      })
    ).statusCode,
    403,
  );
  assert.equal(f.calls.length, 1);
  f.disable();
  assert.equal(
    (await f.app.inject({ url, headers: f.headers })).statusCode,
    401,
  );
});

test("admin lists are paginated, searchable, bounded and not cached", async (t) => {
  const f = await fixture(t);
  const result = await f.app.inject({
    url: "/api/node/auth/admin/information?q=synthetic&limit=10&offset=20",
    headers: f.headers,
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers["cache-control"], "no-store");
  assert.deepEqual(f.calls[0], {
    operation: "list",
    resource: "information",
    search: "synthetic",
    limit: 10,
    offset: 20,
  });
  assert.equal(result.body.includes("password"), false);
  for (const query of ["limit=101", "offset=-1", `q=${"a".repeat(256)}`]) {
    assert.equal(
      (
        await f.app.inject({
          url: `/api/node/auth/admin/roles?${query}`,
          headers: f.headers,
        })
      ).statusCode,
      400,
    );
  }
  assert.equal(
    (
      await f.app.inject({
        url: "/api/node/auth/admin/users?q=test",
        headers: f.headers,
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (
      await f.app.inject({
        url: "/api/node/auth/admin/options",
        headers: f.headers,
      })
    ).statusCode,
    200,
  );
});

test("creates all three resources and updates using the complete original composite key", async (t) => {
  const f = await fixture(t);
  for (const resource of Object.keys(values) as AdminResource[]) {
    const result = await f.app.inject({
      method: "POST",
      url: `/api/node/auth/admin/${resource}`,
      payload: values[resource],
      headers: f.headers,
    });
    assert.equal(result.statusCode, 201, result.body);
  }
  const result = await f.app.inject({
    method: "PUT",
    url: "/api/node/auth/admin/validations/100/2/12",
    payload: values.validations,
    headers: f.headers,
  });
  assert.equal(result.statusCode, 200, result.body);
  const call = f.calls.at(-1)!;
  assert.deepEqual({ ...call.keys }, {
    id_users_validation: 100,
    id_users_roles: 2,
    id_users: 12,
  });
  assert.equal(call.values?.id_users_roles, 6);
  assert.equal(
    (
      await f.app.inject({
        method: "PUT",
        url: "/api/node/auth/admin/roles/abc",
        payload: values.roles,
        headers: f.headers,
      })
    ).statusCode,
    400,
  );
  f.missing();
  assert.equal(
    (
      await f.app.inject({
        method: "PUT",
        url: "/api/node/auth/admin/roles/100",
        payload: values.roles,
        headers: f.headers,
      })
    ).statusCode,
    404,
  );
});

test("invalid role, status, verification, phone and image fields never reach persistence", async (t) => {
  const f = await fixture(t);
  for (const [resource, payload] of [
    ["roles", { ...values.roles, name: " " }],
    ["roles", { ...values.roles, name: "x".repeat(101) }],
    ["validations", { ...values.validations, status: 2 }],
    ["validations", { ...values.validations, verified: 9 }],
    ["validations", { ...values.validations, id_users_roles: -1 }],
    ["information", { ...values.information, phone: 3000000000 }],
    ["information", { ...values.information, image: "invalid !" }],
  ] as const) {
    const result = await f.app.inject({
      method: "POST",
      url: `/api/node/auth/admin/${resource}`,
      payload,
      headers: f.headers,
    });
    assert.equal(result.statusCode, 400, result.body);
  }
  assert.equal(f.calls.length, 0);
});

test("database errors are sanitized and referential conflicts do not return success", async (t) => {
  const f = await fixture(t);
  for (const code of ["23503", "23505", "22003"]) {
    f.fail(Object.assign(new Error("private SQL and credentials"), { code }));
    const result = await f.app.inject({
      method: "POST",
      url: "/api/node/auth/admin/roles",
      payload: values.roles,
      headers: f.headers,
    });
    assert.equal(result.statusCode, 409);
    assert.equal(result.body.includes("private SQL"), false);
  }
  f.fail(new Error("private SQL and credentials"));
  const result = await f.app.inject({
    url: "/api/node/auth/admin/roles",
    headers: f.headers,
  });
  assert.equal(result.statusCode, 503);
  assert.equal(result.body.includes("credentials"), false);
});

test("repository parameterizes values, preserves omitted images and targets every composite key column", async () => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const pool = {
    async query(sql: string, params: unknown[]) {
      calls.push({ sql, params });
      return { rows: [{ id_users_information: 7 }] };
    },
  };
  const repository = new PostgresAuthAdminRepository(pool as unknown as Pool);
  const body = {
    ...values.information,
    first_name: "Robert'); DROP TABLE auth.users;--",
    password: "ignored",
  };
  await repository.update(
    "information",
    { id_users_information: 7, id_users: 12 },
    body,
  );
  const call = calls[0]!;
  assert.match(call.sql, /WHERE id_users_information = \$8 AND id_users = \$9/);
  assert.doesNotMatch(call.sql, /DROP|password|image =/);
  assert.equal(call.params[1], body.first_name);
  assert.deepEqual(call.params.slice(-2), [7, 12]);
  await repository.update(
    "information",
    { id_users_information: 7, id_users: 12 },
    { ...values.information, image: "aW1hZ2U=" },
  );
  assert.equal(Buffer.isBuffer(calls[1]!.params[7]), true);
});

test("ID allocation locks the correct table, commits once and rolls back failures", async () => {
  const statements: string[] = [];
  let fail = false;
  const client = {
    async query(sql: string) {
      statements.push(sql);
      if (fail && sql.startsWith("INSERT"))
        throw new Error("synthetic write failure");
      return { rows: [{ id_users_roles: 20 }] };
    },
    release() {
      statements.push("RELEASE");
    },
  };
  const repository = new PostgresAuthAdminRepository({
    connect: async () => client,
  } as unknown as Pool);
  await repository.create("roles", values.roles);
  assert.equal(statements[0], "BEGIN");
  assert.equal(
    statements[1],
    "LOCK TABLE auth.users_roles IN SHARE ROW EXCLUSIVE MODE",
  );
  assert.deepEqual(statements.slice(-2), ["COMMIT", "RELEASE"]);
  statements.length = 0;
  fail = true;
  await assert.rejects(repository.create("roles", values.roles));
  assert.deepEqual(statements.slice(-2), ["ROLLBACK", "RELEASE"]);
});
