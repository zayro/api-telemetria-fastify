import type { AuthProfile } from "../../model/auth.js";

export interface AuthRepository {
  findCredentials(
    username: string,
  ): Promise<{ id: number; password: string } | null>;
  findProfile(id: number): Promise<AuthProfile | null>;
}
