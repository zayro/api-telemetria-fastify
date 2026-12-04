import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fastify from "fastify";
import { hash } from "bcryptjs";
import { createSigner } from "fast-jwt";
import type { Pool } from "pg";
import { registerAuthRoutes } from "../src/infrastructure/adapters/in/http/auth-routes.js";
import userHvRoutes from "../src/infrastructure/adapters/in/http/user-hv.js";
import { createAuthService } from "../src/application/services/auth.js";
import { createModuleService } from "../src/application/services/modules.js";
import { createAuthAdminService } from "../src/application/services/auth-admin.js";
import { createHvService } from "../src/application/services/user-hv.js";
import { PostgresHvRepository } from "../src/infrastructure/adapters/out/postgres-user-hv.js";
import { testModules, testProfile } from "./auth-fixtures.js";
import type { AuthRepository } from "../src/domain/ports/out/auth.js";
import type { ModuleRecord } from "../src/domain/model/modules.js";
import type { ModuleRepository } from "../src/domain/ports/out/modules.js";
import type { AuthAdminRepository } from "../src/domain/ports/out/auth-admin.js";

const secret = "module-access-test-secret-with-more-than-32-characters";
const sign = () =>
  createSigner({ key: secret, iss: "enterprise-auth", aud: "module-login" })({
    sub: "10",
    roles: ["ADMIN"],
    modules: ["hv", "firma", "admin"],
    exp: Math.floor(Date.now() / 1000) + 300,
  });

async function fixture(t: TestContext) {
  const app = fastify();
  t.after(() => app.close());
  const catalog: ModuleRecord[] = testModules.map((module) => ({
    ...module,
    active: true,
  }));
  const assignments = new Map<number, number[]>([
    [10, [1, 2]],
    [20, []],
  ]);
  let permissions = ["admin"];
  const password = await hash("synthetic-password", 4);
  const auth: AuthRepository = {
    findCredentials: async (username) =>
      username === "tester" ? { id: 10, password } : null,
    findProfile: async () => ({
      ...testProfile,
      conf: { permissions, menu: [] },
      modules: catalog.filter(
        (module) =>
          module.active && assignments.get(10)?.includes(module.id_modules),
      ),
    }),
  };
  const modules: ModuleRepository = {
    list: async () => catalog,
    update: async (id, values) => {
      const module = catalog.find((entry) => entry.id_modules === id);
      if (!module) return null;
      Object.assign(module, values);
      return module;
    },
    forUser: async (id) =>
      assignments.has(id)
        ? {
            user: {
              id_users: id,
              username: `tester-${id}`,
              email: "synthetic@example.invalid",
            },
            modules: catalog.map((module) => ({
              ...module,
              enabled: assignments.get(id)!.includes(module.id_modules),
            })),
          }
        : null,
    assign: async (id, ids) => {
      if (!assignments.has(id)) return false;
      if (
        ids.some(
          (value) => !catalog.some((module) => module.id_modules === value),
        )
      )
        throw Object.assign(new Error("unknown"), { statusCode: 400 });
      assignments.set(id, [...ids]);
      return true;
    },
  };
  const administration: AuthAdminRepository = {
    list: async () => ({ rows: [], total: 0 }),
    users: async () => [],
    options: async () => ({ roles: [], companies: [] }),
    create: async () => ({}),
    update: async () => null,
  };
  await registerAuthRoutes(app, {
    secret,
    expiresIn: 300,
    auth: createAuthService(auth),
    modules: createModuleService(modules),
    administration: createAuthAdminService(administration),
  });
  const headers = { authorization: `Bearer ${sign()}` };
  const request = (method: "GET" | "PUT", path: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/node/auth${path}`,
      headers,
      ...(payload ? { payload } : {}),
    });
  return {
    app,
    request,
    assignments,
    auth,
    catalog,
    headers,
    revokeAdmin: () => {
      permissions = [];
    },
  };
}

test("login validates the selected module and /me consults current assignments instead of JWT claims", async (t) => {
  const f = await fixture(t);
  for (const [module, expected] of [
    ["hv", 200],
    ["firma", 403],
  ] as const) {
    const result = await f.app.inject({
      method: "POST",
      url: "/api/node/auth/login",
      payload: { username: "tester", password: "synthetic-password", module },
    });
    assert.equal(result.statusCode, expected, result.body);
    if (expected === 403) assert.equal(result.json().token, undefined);
  }
  assert.equal((await f.request("GET", "/me?module=hv")).statusCode, 200);
  assert.equal(
    (await f.request("PUT", "/admin/users/10/modules", { moduleIds: [2] }))
      .statusCode,
    200,
  );
  assert.equal((await f.request("GET", "/me?module=hv")).statusCode, 403);
  assert.equal((await f.request("GET", "/me?module=admin")).statusCode, 200);
});

test("public selector lists only active modules and global disable overrides user assignments", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.app.inject("/api/node/auth/modules")).json().modules.length,
    3,
  );
  assert.equal(
    (
      await f.request("PUT", "/admin/modules/1", {
        name: "Hoja de Vida",
        active: false,
      })
    ).statusCode,
    200,
  );
  const visible = (await f.app.inject("/api/node/auth/modules")).json().modules;
  assert.equal(
    visible.some((module: { code: string }) => module.code === "hv"),
    false,
  );
  assert.equal((await f.request("GET", "/me?module=hv")).statusCode, 403);
  assert.deepEqual(f.assignments.get(10), [1, 2]);
});

test("module administration requires both the admin permission and module assignment", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.app.inject("/api/node/auth/admin/modules")).statusCode,
    401,
  );
  f.assignments.set(10, [1]);
  assert.equal((await f.request("GET", "/admin/modules")).statusCode, 403);
  f.assignments.set(10, [2]);
  f.revokeAdmin();
  assert.equal((await f.request("GET", "/admin/modules")).statusCode, 403);
});

test("admins can grant and revoke access for another user with validation and no partial writes", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.request("PUT", "/admin/users/20/modules", { moduleIds: [1, 3] }))
      .statusCode,
    200,
  );
  const result = await f.request("GET", "/admin/users/20/modules");
  assert.deepEqual(
    result
      .json()
      .modules.filter((module: { enabled: boolean }) => module.enabled)
      .map((module: { code: string }) => module.code),
    ["hv", "firma"],
  );
  for (const ids of [[1, 1], [999], [-1], [1, 2, 3, 4]]) {
    assert.equal(
      (await f.request("PUT", "/admin/users/20/modules", { moduleIds: ids }))
        .statusCode,
      400,
    );
    assert.deepEqual(f.assignments.get(20), [1, 3]);
  }
  assert.equal(
    (await f.request("PUT", "/admin/users/20/modules", { moduleIds: [] }))
      .statusCode,
    200,
  );
  assert.deepEqual(f.assignments.get(20), []);
  assert.equal(
    (await f.request("GET", "/admin/users/999/modules")).statusCode,
    404,
  );
  assert.equal(
    (await f.request("PUT", "/admin/users/999/modules", { moduleIds: [] }))
      .statusCode,
    404,
  );
});

test("administration remains reachable and its catalog identifiers cannot be changed", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (
      await f.request("PUT", "/admin/modules/2", {
        name: "Administración",
        active: false,
      })
    ).statusCode,
    409,
  );
  assert.equal(
    (await f.request("PUT", "/admin/users/10/modules", { moduleIds: [] }))
      .statusCode,
    409,
  );
  const result = await f.request("PUT", "/admin/modules/1", {
    name: "HV",
    active: true,
    code: "admin",
    path: "https://evil.invalid",
  });
  assert.equal(result.statusCode, 200);
  assert.equal(f.catalog[0]!.code, "hv");
  assert.equal(f.catalog[0]!.path, "/web/frontHv/");
});

test("HV API rejects missing tokens and revoked module access before reading any records", async (t) => {
  const f = await fixture(t);
  const { app } = f;
  let queries = 0;
  await app.register(userHvRoutes, {
    prefix: "/records",
    authorization: { secret, auth: createAuthService(f.auth) },
    useCases: createHvService(
      new PostgresHvRepository({
        query: (async () => {
          queries++;
          return { rows: [] };
        }) as unknown as Pool["query"],
      }),
    ),
  });
  assert.equal((await app.inject("/records/all")).statusCode, 401);
  assert.equal(
    (
      await app.inject({
        url: "/records/all",
        headers: { authorization: "Bearer fake" },
      })
    ).statusCode,
    401,
  );
  assert.equal(
    (await app.inject({ url: "/records/all", headers: f.headers })).statusCode,
    200,
  );
  f.assignments.set(10, [2]);
  const denied = await app.inject({ url: "/records/all", headers: f.headers });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.headers["cache-control"], "no-store");
  assert.equal(queries, 1);
  assert.equal((await app.inject("/api/node/auth/modules")).statusCode, 200);
});
