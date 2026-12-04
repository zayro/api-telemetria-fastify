import type { AuthProfile } from "../../../domain/model/auth.js";

export type LoginResult =
  | { status: "invalid-input" | "invalid-credentials" | "forbidden" }
  | { status: "authenticated"; profile: AuthProfile };

export interface AuthUseCases {
  login(
    username: string,
    password: string,
    module?: string,
  ): Promise<LoginResult>;
  findProfile(id: number): Promise<AuthProfile | null>;
}
