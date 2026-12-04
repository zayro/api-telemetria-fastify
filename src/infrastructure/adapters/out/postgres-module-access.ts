import type { Pool } from "pg";
import type {
  ModuleRecord,
  UserModule,
} from "../../../domain/model/modules.js";
import type { AuthUser } from "../../../domain/model/auth.js";

import type { ModuleRepository } from "../../../domain/ports/out/modules.js";

export class PostgresModuleRepository implements ModuleRepository {
  constructor(private readonly pool: Pool) {}
  async list() {
    return (
      await this.pool.query<ModuleRecord>(
        "SELECT id_modules, code, name, path, active FROM auth.modules ORDER BY id_modules",
      )
    ).rows;
  }
  async update(id: number, values: { name: string; active: boolean }) {
    const { rows } = await this.pool.query<ModuleRecord>(
      `UPDATE auth.modules SET name = $2, active = $3 WHERE id_modules = $1
       RETURNING id_modules, code, name, path, active`,
      [id, values.name.trim(), values.active],
    );
    return rows[0] ?? null;
  }
  async forUser(id: number) {
    const { rows: users } = await this.pool.query<
      Pick<AuthUser, "id_users" | "username" | "email">
    >("SELECT id_users, username, email FROM auth.users WHERE id_users = $1", [
      id,
    ]);
    if (!users[0]) return null;
    const { rows: modules } = await this.pool.query<UserModule>(
      `SELECT m.id_modules, m.code, m.name, m.path, m.active, COALESCE(um.enabled, false) AS enabled
       FROM auth.modules m LEFT JOIN auth.users_modules um ON um.id_modules = m.id_modules AND um.id_users = $1
       ORDER BY m.id_modules`,
      [id],
    );
    return { user: users[0], modules };
  }
  async assign(id: number, moduleIds: number[]) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const user = await client.query(
        "SELECT id_users FROM auth.users WHERE id_users = $1 FOR UPDATE",
        [id],
      );
      if (!user.rowCount) {
        await client.query("ROLLBACK");
        return false;
      }
      const known = await client.query(
        "SELECT id_modules FROM auth.modules WHERE id_modules = ANY($1::int[])",
        [moduleIds],
      );
      if (known.rowCount !== moduleIds.length)
        throw Object.assign(new Error("Unknown module"), { statusCode: 400 });
      await client.query(
        "UPDATE auth.users_modules SET enabled = false, updated_at = now() WHERE id_users = $1",
        [id],
      );
      await client.query(
        `INSERT INTO auth.users_modules (id_users, id_modules, enabled)
        SELECT $1, unnest($2::int[]), true
        ON CONFLICT (id_users, id_modules) DO UPDATE SET enabled = true, updated_at = now()`,
        [id, moduleIds],
      );
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
