import type { AuthModule, AuthUser } from "./auth.js";

export interface ModuleRecord extends AuthModule {
  active: boolean;
}
export interface UserModule extends ModuleRecord {
  enabled: boolean;
}
export interface ModuleRepository {
  list(): Promise<ModuleRecord[]>;
  update(
    id: number,
    values: { name: string; active: boolean },
  ): Promise<ModuleRecord | null>;
  forUser(
    id: number,
  ): Promise<{
    user: Pick<AuthUser, "id_users" | "username" | "email">;
    modules: UserModule[];
  } | null>;
  assign(id: number, moduleIds: number[]): Promise<boolean>;
}
