import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import type { AccountRegistration } from "../../../domain/model/accounts.js";

import type { AccountsRepository } from "../../../domain/ports/out/accounts.js";

export async function ensureAccountsSchema(pool: Pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS auth.password_resets (
    user_id integer PRIMARY KEY REFERENCES auth.users(id_users) ON DELETE CASCADE,
    token_hash char(64) UNIQUE NOT NULL,
    expires_at timestamptz NOT NULL
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS auth.account_event_outbox (
    event_id uuid PRIMARY KEY,
    user_id integer NOT NULL,
    event_type text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz
  )`);
}

export class PostgresAccountsRepository implements AccountsRepository {
  constructor(private readonly pool: Pool) {}

  async create(user: AccountRegistration) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // El esquema enterprise existente no tiene secuencia para id_users.
      // El bloqueo serializa la asignacion con cualquier otro INSERT a la tabla.
      await client.query("LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE");
      const duplicate = await client.query(
        "SELECT 1 FROM auth.users WHERE username = $1 OR lower(email) = lower($2)",
        [user.username, user.email],
      );
      if (duplicate.rowCount) {
        await client.query("ROLLBACK");
        return false;
      }
      const { rows } = await client.query<{ id_users: number }>(
        `INSERT INTO auth.users (id_users, username, email, password, created_at, updated_at)
         SELECT COALESCE(MAX(id_users), 0) + 1, $1, $2, $3, now(), now() FROM auth.users RETURNING id_users`,
        [user.username, user.email, user.password],
      );
      await client.query(
        `INSERT INTO auth.account_event_outbox (event_id, user_id, event_type)
         VALUES ($1, $2, 'auth.user.registered')`,
        [randomUUID(), rows[0]!.id_users],
      );
      // Los roles y la habilitacion quedan exclusivamente a cargo del administrador.
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "23505") return false;
      throw error;
    } finally {
      client.release();
    }
  }

  async findByEmail(email: string) {
    const { rows } = await this.pool.query<{ id: number; email: string }>(
      "SELECT id_users AS id, email FROM auth.users WHERE lower(email) = lower($1) LIMIT 2",
      [email],
    );
    return rows.length === 1 ? rows[0]! : null;
  }

  async saveReset(id: number, tokenHash: string, expiresAt: Date) {
    await this.pool.query(
      `INSERT INTO auth.password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at`,
      [id, tokenHash, expiresAt],
    );
  }

  async resetPassword(tokenHash: string, passwordHash: string) {
    // DELETE y UPDATE en una sola sentencia: el token solo puede consumirse una vez.
    const result = await this.pool.query(
      `WITH consumed AS (
         DELETE FROM auth.password_resets WHERE token_hash = $1 AND expires_at > now()
         RETURNING user_id
       ) UPDATE auth.users SET password = $2, updated_at = now()
         WHERE id_users IN (SELECT user_id FROM consumed)`,
      [tokenHash, passwordHash],
    );
    return result.rowCount === 1;
  }
}
