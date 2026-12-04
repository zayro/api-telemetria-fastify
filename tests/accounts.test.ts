import { createAuthService } from "../src/application/services/auth.js";
import { createAccountService } from "../src/application/services/accounts.js";
import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fastify from "fastify";
import { compare } from "bcryptjs";
import { registerAuthRoutes } from "../src/infrastructure/adapters/in/http/auth-routes.js";
import type { AccountRegistration } from "../src/domain/model/accounts.js";

async function fixture(t: TestContext, smtp = true) {
  const app = fastify();
  const users: AccountRegistration[] = [];
  const resets = new Map<string, Date>();
  const mail: { to: string; url: string }[] = [];
  let passwordHash = "";
  await registerAuthRoutes(app, {
    secret: "test-only-secret-with-more-than-32-characters",
    expiresIn: 60,
    auth: createAuthService({
      async findCredentials() {
        return null;
      },
      async findProfile() {
        return null;
      },
    }),
    accounts: createAccountService({
      recoveryUrl: "https://example.com/web/login/recoveryPass",
      mailer: smtp
        ? {
            async send(to, url) {
              mail.push({ to, url });
            },
          }
        : undefined,
      repository: {
        async create(user) {
          if (
            users.some(
              (u) => u.username === user.username || u.email === user.email,
            )
          )
            return false;
          users.push(user);
          return true;
        },
        async findByEmail(email) {
          return email.toLowerCase() === "test@example.com"
            ? { id: 1, email: "test@example.com" }
            : null;
        },
        async saveReset(_id, tokenHash, expiresAt) {
          resets.clear();
          resets.set(tokenHash, expiresAt);
        },
        async resetPassword(tokenHash, hash) {
          const expiry = resets.get(tokenHash);
          if (!expiry || expiry.getTime() <= Date.now()) return false;
          resets.delete(tokenHash);
          passwordHash = hash;
          return true;
        },
      },
    }),
  });
  t.after(() => app.close());
  const post = (path: string, payload: object) =>
    app.inject({ method: "POST", url: `/api/node/auth/${path}`, payload });
  return { post, users, resets, mail, passwordHash: () => passwordHash };
}

test("register hashes passwords, trims usernames and rejects duplicates or invalid input", async (t) => {
  const f = await fixture(t);
  const payload = {
    username: " tester ",
    email: "TEST@example.com",
    password: "long password 123",
  };
  const response = await f.post("register", payload);
  assert.equal(response.statusCode, 201);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(f.users[0]!.username, "tester");
  assert.equal(f.users[0]!.email, "test@example.com");
  assert.equal(await compare(payload.password, f.users[0]!.password), true);
  assert.equal(response.body.includes(f.users[0]!.password), false);
  assert.equal((await f.post("register", payload)).statusCode, 409);
  for (const invalid of [
    { ...payload, password: "short" },
    { ...payload, password: "é".repeat(40) },
    { ...payload, email: "invalid" },
  ])
    assert.equal((await f.post("register", invalid)).statusCode, 400);
});

test("recovery sends an expiring single-use token and does not reveal unknown emails", async (t) => {
  const f = await fixture(t);
  const known = await f.post("forgot-password", { email: "test@example.com" });
  const unknown = await f.post("forgot-password", {
    email: "unknown@example.com",
  });
  assert.equal(known.statusCode, 202);
  assert.equal(unknown.body, known.body);
  assert.equal(f.mail.length, 1);
  const url = new URL(f.mail[0]!.url);
  assert.equal(url.origin, "https://example.com");
  const token = new URLSearchParams(url.hash.slice(1)).get("token")!;
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(known.body.includes(token), false);
  const digest = createHash("sha256").update(token).digest("hex");
  assert.equal(f.resets.has(token), false);
  assert.ok(f.resets.get(digest)!.getTime() > Date.now() + 14 * 60_000);
  const payload = { token, password: "new password 456" };
  assert.equal((await f.post("reset-password", payload)).statusCode, 200);
  assert.equal(await compare(payload.password, f.passwordHash()), true);
  assert.equal((await f.post("reset-password", payload)).statusCode, 400);
});

test("expired and superseded tokens fail, SMTP is required, and recovery is rate limited", async (t) => {
  const f = await fixture(t);
  await f.post("forgot-password", { email: "test@example.com" });
  const token = new URLSearchParams(new URL(f.mail[0]!.url).hash.slice(1)).get(
    "token",
  )!;
  await f.post("forgot-password", { email: "test@example.com" });
  assert.equal(
    (await f.post("reset-password", { token, password: "new password 456" }))
      .statusCode,
    400,
  );
  const next = new URLSearchParams(new URL(f.mail[1]!.url).hash.slice(1)).get(
    "token",
  )!;
  for (const key of f.resets.keys()) f.resets.set(key, new Date(0));
  assert.equal(
    (
      await f.post("reset-password", {
        token: next,
        password: "new password 456",
      })
    ).statusCode,
    400,
  );
  await f.post("forgot-password", { email: "test@example.com" });
  assert.equal(
    (await f.post("forgot-password", { email: "test@example.com" })).statusCode,
    429,
  );
  const disabled = await fixture(t, false);
  assert.equal(
    (await disabled.post("forgot-password", { email: "test@example.com" }))
      .statusCode,
    503,
  );
});
