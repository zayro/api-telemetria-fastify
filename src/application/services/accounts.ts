import { createHash, randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import type {
  AccountsRepository,
  RecoveryMailer,
} from "../../domain/ports/out/accounts.js";
import type { AccountUseCases } from "../ports/in/accounts.js";

interface AccountDependencies {
  repository: AccountsRepository;
  mailer: RecoveryMailer | undefined;
  recoveryUrl: string;
}

const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export function createAccountService({
  repository,
  mailer,
  recoveryUrl,
}: AccountDependencies): AccountUseCases {
  return {
    async register({ username, email, password }) {
      if (Buffer.byteLength(password) > 72) return "invalid-password";
      const created = await repository.create({
        username: username.trim(),
        email: email.trim().toLowerCase(),
        password: await hash(password, 12),
      });
      return created ? "created" : "conflict";
    },
    async requestRecovery(email) {
      if (!mailer) return "unavailable";
      const user = await repository.findByEmail(email.trim());
      if (!user) return "accepted";
      const token = randomBytes(32).toString("hex");
      await repository.saveReset(
        user.id,
        digest(token),
        new Date(Date.now() + 15 * 60_000),
      );
      const url = new URL(recoveryUrl);
      url.hash = new URLSearchParams({ token }).toString();
      try {
        await mailer.send(user.email, url.toString());
      } catch {
        return "delivery-failed";
      }
      return "accepted";
    },
    async resetPassword(token, password) {
      if (Buffer.byteLength(password) > 72) return "invalid-password";
      const changed = await repository.resetPassword(
        digest(token),
        await hash(password, 12),
      );
      return changed ? "changed" : "invalid-token";
    },
  };
}
