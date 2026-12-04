export type AdminResource = "roles" | "validations" | "information";
export type AdminValues = Record<string, string | number | null>;
export type AdminRow = Record<string, string | number | boolean | null>;

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const text = { type: ["string", "null"], maxLength: 255 };

// Campos editables y claves de los recursos de administracion.
export const adminResources = {
  roles: {
    keys: ["id_users_roles"],
    fields: {
      name: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" },
      permission: { type: ["string", "null"], maxLength: 10000 },
    },
  },
  validations: {
    keys: ["id_users_validation", "id_users_roles", "id_users"],
    fields: {
      id_users: id,
      id_users_roles: id,
      status: { type: "integer", enum: [0, 1] },
      verified: { type: ["integer", "null"], enum: [0, 1, null] },
    },
  },
  information: {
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
