import type { AuthUser } from "../../model/auth.js";
import type { ModuleRecord, UserModule } from "../../model/modules.js";

export interface ModuleRepository {
  list(): Promise<ModuleRecord[]>;
  update(
    id: number,
    values: { name: string; active: boolean },
  ): Promise<ModuleRecord | null>;
  forUser(id: number): Promise<{
    user: Pick<AuthUser, "id_users" | "username" | "email">;
    modules: UserModule[];
  } | null>;
  assign(id: number, moduleIds: number[]): Promise<boolean>;
}
