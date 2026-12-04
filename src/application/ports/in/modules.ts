import type { AuthUser } from "../../../domain/model/auth.js";
import type {
  ModuleRecord,
  UserModule,
} from "../../../domain/model/modules.js";

export interface ModuleUseCases {
  listActive(): Promise<ModuleRecord[]>;
  list(): Promise<ModuleRecord[]>;
  update(
    id: number,
    values: { name: string; active: boolean },
  ): Promise<ModuleRecord | "protected" | null>;
  forUser(id: number): Promise<{
    user: Pick<AuthUser, "id_users" | "username" | "email">;
    modules: UserModule[];
  } | null>;
  assign(
    actorId: number,
    userId: number,
    moduleIds: number[],
  ): Promise<"assigned" | "protected" | "missing">;
}
