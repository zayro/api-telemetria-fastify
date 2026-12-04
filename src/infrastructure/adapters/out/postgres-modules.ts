import type { Pool } from "pg";
import { parsePermissions } from "./postgres-permissions.js";

export async function ensureModulesSchema(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(2026120301)");
    await client.query(`CREATE TABLE IF NOT EXISTS auth.modules (
      id_modules integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      code varchar(40) UNIQUE NOT NULL CHECK (code IN ('hv', 'firma', 'admin')),
      name varchar(100) NOT NULL CHECK (btrim(name) <> ''),
      path text NOT NULL,
      active boolean NOT NULL DEFAULT true
    )`);
    await client.query(`CREATE TABLE IF NOT EXISTS auth.users_modules (
      id_users integer NOT NULL REFERENCES auth.users(id_users) ON DELETE CASCADE,
      id_modules integer NOT NULL REFERENCES auth.modules(id_modules),
      enabled boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (id_users, id_modules)
    )`);
    await client.query(`CREATE TABLE IF NOT EXISTS auth.schema_migrations (
      version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    await client.query(`INSERT INTO auth.modules (code, name, path) VALUES
      ('hv', 'Hoja de Vida', '/web/frontHv/'),
      ('admin', 'Administración', '/web/login/welcome?module=admin'),
      ('firma', 'Firma Electrónica', '/web/frontfirma/')
      ON CONFLICT (code) DO NOTHING`);
    const applied = await client.query(
      "SELECT 1 FROM auth.schema_migrations WHERE version = '20261203_module_access'",
    );
    if (!applied.rowCount) {
      // Conserva los accesos previos solo una vez. No reasigna al reiniciar.
      await client.query(`INSERT INTO auth.users_modules (id_users, id_modules)
        SELECT DISTINCT v.id_users, m.id_modules FROM auth.users_validation v
        CROSS JOIN auth.modules m WHERE v.status = 1 AND v.verified = 1
        AND m.code IN ('hv', 'firma') ON CONFLICT DO NOTHING`);
      const { rows } = await client.query<{
        id_users: number;
        permission: string | null;
      }>(
        `SELECT DISTINCT v.id_users, r.permission FROM auth.users_validation v
         JOIN auth.users_roles r USING (id_users_roles)
         WHERE v.status = 1 AND v.verified = 1`,
      );
      const administrators = [
        ...new Set(
          rows
            .filter((row) => parsePermissions(row.permission).includes("admin"))
            .map((row) => row.id_users),
        ),
      ];
      await client.query(
        `INSERT INTO auth.users_modules (id_users, id_modules)
        SELECT u.id_users, m.id_modules FROM auth.users u CROSS JOIN auth.modules m
        WHERE u.id_users = ANY($1::int[]) AND m.code = 'admin' ON CONFLICT DO NOTHING`,
        [administrators],
      );
      await client.query(
        "INSERT INTO auth.schema_migrations (version) VALUES ('20261203_module_access')",
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
