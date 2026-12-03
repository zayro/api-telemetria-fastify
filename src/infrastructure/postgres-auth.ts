import type { Pool } from "pg";
import { parsePermissions } from "../application/auth.js";
import type {
  AuthProfile,
  AuthRepository,
  AuthUser,
  AuthModule,
} from "../application/auth.js";

export class PostgresAuthRepository implements AuthRepository {
  constructor(private readonly pool: Pool) {}

  async findCredentials(username: string) {
    const { rows } = await this.pool.query<{ id: number; password: string }>(
      "SELECT id_users AS id, password FROM auth.users WHERE username = $1 LIMIT 2",
      [username],
    );
    // Un nombre ambiguo nunca debe iniciar una sesion.
    return rows.length === 1 ? rows[0]! : null;
  }

  async findProfile(id: number): Promise<AuthProfile | null> {
    const { rows: users } = await this.pool.query<AuthUser>(
      `SELECT u.id_users, u.username, u.email,
        COALESCE(NULLIF(concat_ws(' ', i.first_name, i.second_name,
          i.first_surname, i.second_surname), ''), u.username) AS nombrecompleto
       FROM auth.users u LEFT JOIN auth.users_information i USING (id_users)
       WHERE u.id_users = $1`,
      [id],
    );
    const user = users[0];
    if (!user) return null;
    const { rows: roles } = await this.pool.query<{
      name: string;
      permission: string | null;
    }>(
      `SELECT DISTINCT r.name, r.permission FROM auth.users_validation v
       JOIN auth.users_roles r USING (id_users_roles)
       WHERE v.id_users = $1 AND v.status = 1 AND v.verified = 1`,
      [id],
    );
    if (!roles.length) return null;
    const { rows: menu } = await this.pool.query<
      AuthProfile["conf"]["menu"][number]
    >(
      `SELECT DISTINCT m.menu, m.link, m.icon, m.order_menu
       FROM auth.users_validation v
       JOIN auth.users_privileges p USING (id_users_roles)
       JOIN auth.users_menu m USING (id_users_menu)
       WHERE v.id_users = $1 AND v.status = 1 AND v.verified = 1
       ORDER BY m.order_menu, m.menu`,
      [id],
    );
    // El respaldo contiene listas como [admin, user:read], sin comillas JSON.
    const permissions = roles.flatMap(({ permission }) =>
      parsePermissions(permission),
    );
    const { rows: modules } = await this.pool.query<AuthModule>(
      `SELECT m.id_modules, m.code, m.name, m.path FROM auth.modules m
       JOIN auth.users_modules um USING (id_modules)
       WHERE um.id_users = $1 AND um.enabled AND m.active ORDER BY m.id_modules`,
      [id],
    );
    return {
      user,
      roles: [...new Set(roles.map((role) => role.name))],
      modules: modules.filter(
        (module) => module.code !== "admin" || permissions.includes("admin"),
      ),
      conf: { permissions: [...new Set(permissions)], menu },
    };
  }
}
