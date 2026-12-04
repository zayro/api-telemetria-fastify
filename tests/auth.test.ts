import { createAuthService } from "../src/application/services/auth.js";
import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fastify from "fastify";
import { hash } from "bcryptjs";
import { registerAuthRoutes } from "../src/infrastructure/adapters/in/http/auth-routes.js";
import type { AuthProfile } from "../src/domain/model/auth.js";
import { testModules } from "./auth-fixtures.js";

const secret = "test-only-secret-with-more-than-32-characters";
const profile: AuthProfile = {
  modules: testModules,
  user: {
    id_users: 10,
    username: "tester",
    email: "test@example.com",
    nombrecompleto: "Test User",
  },
  roles: ["DEVELOPER"],
  conf: {
    permissions: ["user:read"],
    menu: [{ menu: "Inicio", link: "/", icon: "home" }],
  },
};

async function fixture(t: TestContext) {
  const app = fastify();
  let active = true;
  let databaseDown = false;
  const password = (await hash(" password ", 4)).replace("$2b$", "$2y$");
  await registerAuthRoutes(app, {
    secret,
    expiresIn: 60,
    auth: createAuthService({
      async findCredentials(username) {
        if (databaseDown) throw new Error("database unavailable");
        return username === "tester"
          ? { id: 10, password }
          : username === "legacy"
            ? { id: 10, password: "default" }
            : null;
      },
      async findProfile(id) {
        return active && id === 10 ? profile : null;
      },
    }),
  });
  t.after(() => app.close());
  return {
    app,
    disable: () => {
      active = false;
    },
    disconnect: () => {
      databaseDown = true;
    },
  };
}

test("login accepts existing 2y hashes, preserves spaces and returns the frontend session", async (t) => {
  const { app, disable } = await fixture(t);
  const login = await app.inject({
    method: "POST",
    url: "/api/node/auth/login",
    payload: { username: "tester", password: " password " },
  });
  assert.equal(login.statusCode, 200);
  assert.equal(login.headers["cache-control"], "no-store");
  const data = login.json();
  assert.equal(data.token, data.access_token);
  assert.equal(data.expires_in, 60);
  assert.deepEqual(data.user, profile.user);
  assert.equal(JSON.stringify(data).includes("password"), false);
  const headers = { authorization: `Bearer ${data.token}` };
  const me = await app.inject({ url: "/api/node/auth/me", headers });
  assert.equal(me.statusCode, 200);
  assert.deepEqual(me.json().roles, profile.roles);
  const menu = await app.inject({ url: "/api/node/auth/menu", headers });
  assert.equal(menu.statusCode, 200);
  assert.deepEqual(menu.json().menu, profile.conf.menu);
  disable();
  assert.equal(
    (await app.inject({ url: "/api/node/auth/me", headers })).statusCode,
    401,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/node/auth/login",
        payload: { username: "tester", password: " password " },
      })
    ).statusCode,
    401,
  );
});

test("invalid credentials, inactive accounts and plaintext passwords cannot log in", async (t) => {
  const { app } = await fixture(t);
  for (const [username, password] of [
    ["tester", "wrong"],
    ["missing", "wrong"],
    ["legacy", "default"],
  ]) {
    const response = await app.inject({
      method: "POST",
      url: "/api/node/auth/login",
      payload: { username, password },
    });
    assert.equal(response.statusCode, 401);
  }
  for (const payload of [
    {},
    { username: " ", password: "x" },
    { username: "tester", password: "é".repeat(40) },
  ]) {
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: "/api/node/auth/login",
          payload,
        })
      ).statusCode,
      400,
    );
  }
  for (const url of ["/api/node/auth/me", "/api/node/auth/menu"]) {
    assert.equal((await app.inject({ url })).statusCode, 401);
    assert.equal(
      (await app.inject({ url, headers: { authorization: "Bearer invalid" } }))
        .statusCode,
      401,
    );
  }
});

test("tampered, expired and foreign tokens are rejected", async (t) => {
  const { app } = await fixture(t);
  const jwt = await import("fast-jwt");
  for (const options of [
    {
      key: "another-secret-with-more-than-32-characters",
      iss: "enterprise-auth",
      aud: "module-login",
    },
    { key: secret, iss: "other-issuer", aud: "module-login" },
    { key: secret, iss: "enterprise-auth", aud: "other-audience" },
  ]) {
    const token = jwt.createSigner(options)({
      sub: "10",
      exp: Math.floor(Date.now() / 1000) + 60,
    });
    assert.equal(
      (
        await app.inject({
          url: "/api/node/auth/me",
          headers: { authorization: `Bearer ${token}` },
        })
      ).statusCode,
      401,
    );
  }
  const token = jwt.createSigner({
    key: secret,
    iss: "enterprise-auth",
    aud: "module-login",
  })({ sub: "10", exp: 1 });
  assert.equal(
    (
      await app.inject({
        url: "/api/node/auth/me",
        headers: { authorization: `Bearer ${token}` },
      })
    ).statusCode,
    401,
  );
});

test("login attempts are limited and database failures return a sanitized error", async (t) => {
  const { app, disconnect } = await fixture(t);
  disconnect();
  const request = {
    method: "POST" as const,
    url: "/api/node/auth/login",
    payload: { username: "tester", password: "x" },
  };
  const failed = await app.inject(request);
  assert.equal(failed.statusCode, 503);
  assert.equal(failed.body.includes("database unavailable"), false);
  for (let i = 1; i < 10; i++) await app.inject(request);
  assert.equal((await app.inject(request)).statusCode, 429);
});
