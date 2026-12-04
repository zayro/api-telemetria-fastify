import type { AuthModule } from "./auth.js";

export interface ModuleRecord extends AuthModule {
  active: boolean;
}
export interface UserModule extends ModuleRecord {
  enabled: boolean;
}
