export type AdminResource = "roles" | "validations" | "information";
export type AdminValues = Record<string, string | number | null>;
export type AdminRow = Record<string, string | number | boolean | null>;

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const text = { type: ["string", "null"], maxLength: 255 };

// Los identificadores SQL y los campos editables provienen solo de esta lista.
export const adminResources = {
  roles: {
    table: "auth.users_roles",
    keys: ["id_users_roles"],
    fields: {
      name: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" },
      permission: { type: ["string", "null"], maxLength: 10000 },
    },
  },
  validations: {
    table: "auth.users_validation",
    keys: ["id_users_validation", "id_users_roles", "id_users"],
    fields: {
      id_users: id,
      id_users_roles: id,
      status: { type: "integer", enum: [0, 1] },
      verified: { type: ["integer", "null"], enum: [0, 1, null] },
    },
  },
  information: {
    table: "auth.users_information",
    keys: ["id_users_information", "id_users"],
    fields: {
      id_users: id,
      first_name: text,
      second_name: text,
      first_surname: text,
      second_surname: text,
      phone: { type: ["integer", "null"], minimum: 0, maximum: 2147483647 },
      id_company: {
        type: ["integer", "null"],
        minimum: 1,
        maximum: 2147483647,
      },
      image: {
        type: ["string", "null"],
        maxLength: 350000,
        pattern:
          "^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$",
      },
    },
  },
} as const;

export interface AuthAdminRepository {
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
