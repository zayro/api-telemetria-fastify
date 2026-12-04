import type { Pool } from "pg";
import { adminResources } from "../../../domain/model/auth-admin.js";
import type {
  AdminResource,
  AdminRow,
  AdminValues,
} from "../../../domain/model/auth-admin.js";

import type { AuthAdminRepository } from "../../../domain/ports/out/auth-admin.js";

const tables = {
  roles: "auth.users_roles",
  validations: "auth.users_validation",
  information: "auth.users_information",
} satisfies Record<AdminResource, string>;

export class PostgresAuthAdminRepository implements AuthAdminRepository {
  constructor(private readonly pool: Pool) {}

  async list(
    resource: AdminResource,
    search: string,
    limit: number,
    offset: number,
  ) {
    const spec = adminResources[resource];
    const columns = [
      ...new Set([
        ...spec.keys,
        ...Object.keys(spec.fields).filter((field) => field !== "image"),
      ]),
    ];
    const isRole = resource === "roles";
    const joins = isRole
      ? ""
      : " LEFT JOIN auth.users u ON u.id_users = t.id_users";
    const extra = isRole ? "" : ", u.username, u.email";
    const image =
      resource === "information" ? ", (t.image IS NOT NULL) AS has_image" : "";
    const condition = isRole
      ? "($1 = '' OR t.name ILIKE $2 OR t.id_users_roles::text = $1)"
      : `($1 = '' OR u.username ILIKE $2 OR u.email ILIKE $2 OR t.id_users::text = $1)`;
    const params = [search, `%${search}%`];
    const { rows } = await this.pool.query<AdminRow>(
      `SELECT ${columns.map((column) => `t.${column}`).join(", ")}${extra}${image}
       FROM ${tables[resource]} t${joins} WHERE ${condition}
       ORDER BY ${spec.keys.map((key) => `t.${key}`).join(", ")}
       LIMIT $3 OFFSET $4`,
      [...params, limit, offset],
    );
    const count = await this.pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM ${tables[resource]} t${joins} WHERE ${condition}`,
      params,
    );
    return { rows, total: Number(count.rows[0]!.total) };
  }

  async users(search: string) {
    const { rows } = await this.pool.query<AdminRow>(
      `SELECT id_users, username, email FROM auth.users
       WHERE $1 = '' OR username ILIKE $2 OR email ILIKE $2 OR id_users::text = $1
       ORDER BY username, id_users LIMIT 50`,
      [search, `%${search}%`],
    );
    return rows;
  }

  async options() {
    const roles = await this.pool.query<AdminRow>(
      "SELECT id_users_roles, name FROM auth.users_roles ORDER BY name LIMIT 500",
    );
    const companies = await this.pool.query<AdminRow>(
      "SELECT id, name FROM auth.company ORDER BY name, id LIMIT 500",
    );
    return { roles: roles.rows, companies: companies.rows };
  }

  private fields(resource: AdminResource, values: AdminValues) {
    return Object.keys(adminResources[resource].fields).filter((field) =>
      Object.hasOwn(values, field),
    );
  }

  private value(field: string, value: AdminValues[string] | undefined) {
    return field === "image" && typeof value === "string"
      ? Buffer.from(value, "base64")
      : value;
  }

  async create(resource: AdminResource, values: AdminValues) {
    const spec = adminResources[resource];
    const fields = this.fields(resource, values);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Estas tablas existentes no tienen secuencias; serializa la asignacion del ID.
      await client.query(
        `LOCK TABLE ${tables[resource]} IN SHARE ROW EXCLUSIVE MODE`,
      );
      const { rows } = await client.query<AdminRow>(
        `INSERT INTO ${tables[resource]} (${spec.keys[0]}, ${fields.join(", ")})
         SELECT COALESCE(MAX(${spec.keys[0]}), 0) + 1, ${fields.map((_, index) => `$${index + 1}`).join(", ")}
         FROM ${tables[resource]} RETURNING ${spec.keys.join(", ")}`,
        fields.map((field) => this.value(field, values[field])),
      );
      await client.query("COMMIT");
      return rows[0]!;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async update(
    resource: AdminResource,
    keys: AdminValues,
    values: AdminValues,
  ) {
    const spec = adminResources[resource];
    const fields = this.fields(resource, values);
    const { rows } = await this.pool.query<AdminRow>(
      `UPDATE ${tables[resource]} SET ${fields.map((field, index) => `${field} = $${index + 1}`).join(", ")}
       WHERE ${spec.keys.map((key, index) => `${key} = $${fields.length + index + 1}`).join(" AND ")}
       RETURNING ${spec.keys.join(", ")}`,
      [
        ...fields.map((field) => this.value(field, values[field])),
        ...spec.keys.map((key) => keys[key]),
      ],
    );
    return rows[0] ?? null;
  }
}
