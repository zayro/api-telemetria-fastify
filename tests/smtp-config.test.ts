import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/infrastructure/config/config.js";
import { createRecoveryMailer } from "../src/infrastructure/adapters/out/recovery-mailer.js";

test("SMTP defaults leave delivery disabled and support explicit TLS configuration", () => {
  assert.equal(createRecoveryMailer(loadConfig({}).smtp), undefined);
  const config = loadConfig({
    SMTP_HOST: "smtp.example.com",
    SMTP_PORT: "465",
    SMTP_SECURE: "true",
    SMTP_USER: "example-user",
    SMTP_PASSWORD: "example-only",
    SMTP_FROM: "no-reply@example.com",
    AUTH_RECOVERY_URL: "https://example.com/web/login/recoveryPass",
  });
  assert.equal(config.smtp.secure, true);
  assert.equal(config.smtp.port, 465);
  assert.ok(createRecoveryMailer(config.smtp));
  for (const value of ["0", "65536", "invalid"])
    assert.throws(() => loadConfig({ SMTP_PORT: value }), /SMTP_PORT/);
  assert.throws(() => loadConfig({ SMTP_SECURE: "yes" }), /SMTP_SECURE/);
  assert.throws(
    () => loadConfig({ AUTH_RECOVERY_URL: "file:///tmp/token" }),
    /AUTH_RECOVERY_URL/,
  );
  assert.throws(
    () =>
      loadConfig({ AUTH_RECOVERY_URL: "https://user:password@example.com" }),
    /AUTH_RECOVERY_URL/,
  );
});
