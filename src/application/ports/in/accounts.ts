import type { AccountRegistration } from "../../../domain/model/accounts.js";

export interface AccountUseCases {
  register(
    user: AccountRegistration,
  ): Promise<"created" | "conflict" | "invalid-password">;
  requestRecovery(
    email: string,
  ): Promise<"accepted" | "unavailable" | "delivery-failed">;
  resetPassword(
    token: string,
    password: string,
  ): Promise<"changed" | "invalid-token" | "invalid-password">;
}
