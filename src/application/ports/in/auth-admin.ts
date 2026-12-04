import type {
  AdminResource,
  AdminRow,
  AdminValues,
} from "../../../domain/model/auth-admin.js";

export interface AuthAdminUseCases {
  list(
    resource: AdminResource,
    search: string,
    limit: number,
    offset: number,
  ): Promise<{ rows: AdminRow[]; total: number }>;
  users(search: string): Promise<AdminRow[]>;
  options(): Promise<{ roles: AdminRow[]; companies: AdminRow[] }>;
  create(resource: AdminResource, values: AdminValues): Promise<AdminRow>;
  update(
    resource: AdminResource,
    keys: AdminValues,
    values: AdminValues,
  ): Promise<AdminRow | null>;
}
