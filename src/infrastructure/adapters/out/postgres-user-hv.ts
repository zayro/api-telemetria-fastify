import type { Pool } from "pg";
import type { HvInput, HvRecord } from "../../../domain/model/user-hv.js";
import type { HvRepository } from "../../../domain/ports/out/user-hv.js";

// AUTH_DATABASE_URL apunta a enterprise, donde tambien reside el esquema hv.
export class PostgresHvRepository implements HvRepository {
  constructor(private readonly pool: Pick<Pool, "query">) {}

  async list() {
    const { rows } = await this.pool.query<HvRecord>(
      "SELECT identificacion, informacion, created_at FROM hv.registros_usuarios ORDER BY identificacion",
    );
    return rows;
  }

  async find(identificacion: string) {
    const { rows } = await this.pool.query<HvRecord>(
      "SELECT identificacion, informacion, created_at FROM hv.registros_usuarios WHERE identificacion = $1",
      [identificacion],
    );
    return rows;
  }

  async save({ identificacion, informacion }: HvInput) {
    // ON CONFLICT evita duplicados y conserva la fecha original.
    const { rows } = await this.pool.query<HvRecord & { inserted: boolean }>(
      `INSERT INTO hv.registros_usuarios (identificacion, informacion)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (identificacion) DO UPDATE
       SET informacion = EXCLUDED.informacion
       RETURNING identificacion, informacion, created_at, (xmax = 0) AS inserted`,
      [identificacion, JSON.stringify(informacion)],
    );
    return rows[0]!;
  }
}
