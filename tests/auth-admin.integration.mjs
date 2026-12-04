// Ejecutar con la imagen del servicio y la configuracion de Compose.
// Todos los registros sinteticos y cambios se revierten en una unica transaccion.
import assert from "node:assert/strict";
import { randomInt, randomBytes } from "node:crypto";
import pg from "pg";
import fastify from "fastify";
import { hash } from "bcryptjs";
import { loadConfig } from "../dist/src/infrastructure/config/config.js";
import { registerAuthRoutes } from "../dist/src/infrastructure/adapters/in/http/auth-routes.js";
import { PostgresAuthRepository } from "../dist/src/infrastructure/adapters/out/postgres-auth.js";
import { PostgresAuthAdminRepository } from "../dist/src/infrastructure/adapters/out/postgres-auth-admin.js";
import { ensureModulesSchema } from "../dist/src/infrastructure/adapters/out/postgres-modules.js";
import { PostgresModuleRepository } from "../dist/src/infrastructure/adapters/out/postgres-module-access.js";
import { createAuthService } from "../dist/src/application/services/auth.js";
import { createAuthAdminService } from "../dist/src/application/services/auth-admin.js";
import { createModuleService } from "../dist/src/application/services/modules.js";

const pool = new pg.Pool({
  connectionString: loadConfig().authDatabaseUrl,
  connectionTimeoutMillis: 5000,
});
const client = await pool.connect();
const app = fastify();
let began = false;
try {
  await client.query("BEGIN");
  began = true;
  await client.query("SET LOCAL statement_timeout = '10s'");
  await client.query("SET LOCAL lock_timeout = '5s'");
  const id = randomInt(1000000000, 2000000000);
  const username = `auth-admin-check-${id}`;
  const password = randomBytes(24).toString("hex");
  // El pool de prueba mantiene la transaccion exterior, incluso si el repositorio
  // abre una transaccion para reservar IDs. No se realiza ningun COMMIT real.
  const transactionPool = {
    query: (...args) => client.query(...args),
    connect: async () => ({
      query: (sql, params) =>
        ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)
          ? Promise.resolve({ rows: [] })
          : client.query(sql, params),
      release() {},
    }),
  };
  const repository = new PostgresAuthAdminRepository(transactionPool);
  await ensureModulesSchema(transactionPool);
  const moduleRepository = new PostgresModuleRepository(transactionPool);
  const catalog = await moduleRepository.list();
  const adminModule = catalog.find((module) => module.code === "admin");
  const hvModule = catalog.find((module) => module.code === "hv");
  const firmaModule = catalog.find((module) => module.code === "firma");
  assert.equal(catalog.length, 3);
  for (const module of catalog)
    await moduleRepository.update(module.id_modules, {
      name: module.name,
      active: true,
    });
  const adminRole = await repository.create("roles", {
    name: username,
    permission: "[admin]",
  });
  await client.query(
    "INSERT INTO auth.users (id_users, username, email, password, created_at, updated_at) VALUES ($1,$2,$3,$4,now(),now())",
    [id, username, `${username}@example.invalid`, await hash(password, 4)],
  );
  await repository.create("validations", {
    id_users: id,
    id_users_roles: adminRole.id_users_roles,
    status: 1,
    verified: 1,
  });
  assert.equal(
    (await moduleRepository.forUser(id)).modules.some(
      (module) => module.enabled,
    ),
    false,
    "Las cuentas nuevas no reciben asignaciones implicitas",
  );
  await moduleRepository.assign(id, [adminModule.id_modules]);
  await registerAuthRoutes(app, {
    secret: randomBytes(48).toString("hex"),
    expiresIn: 60,
    auth: createAuthService(new PostgresAuthRepository(transactionPool)),
    administration: createAuthAdminService(repository),
    modules: createModuleService(moduleRepository),
  });
  const login = await app.inject({
    method: "POST",
    url: "/api/node/auth/login",
    payload: { username, password },
  });
  assert.equal(
    login.statusCode,
    200,
    "La cuenta sintetica debe poder autenticarse",
  );
  const headers = { authorization: `Bearer ${login.json().token}` };
  const request = async (method, path, payload) => {
    const result = await app.inject({
      method,
      url: `/api/node/auth/admin${path}`,
      headers,
      ...(payload ? { payload } : {}),
    });
    assert.ok(
      result.statusCode < 400,
      `${method} ${path}: ${result.statusCode}`,
    );
    return result.json();
  };
  const forModule = (code) =>
    app.inject({ url: `/api/node/auth/me?module=${code}`, headers });
  assert.equal((await forModule("hv")).statusCode, 403);
  await request("PUT", `/users/${id}/modules`, {
    moduleIds: [
      adminModule.id_modules,
      hvModule.id_modules,
      firmaModule.id_modules,
    ],
  });
  assert.equal((await forModule("hv")).statusCode, 200);
  await request("PUT", `/users/${id}/modules`, {
    moduleIds: [adminModule.id_modules, firmaModule.id_modules],
  });
  assert.equal((await forModule("hv")).statusCode, 403);
  await ensureModulesSchema(transactionPool);
  assert.equal(
    (await forModule("hv")).statusCode,
    403,
    "Reiniciar la migracion no debe restaurar un acceso revocado",
  );
  await request("PUT", `/modules/${firmaModule.id_modules}`, {
    name: firmaModule.name,
    active: false,
  });
  assert.equal((await forModule("firma")).statusCode, 403);
  const publicCatalog = await app.inject("/api/node/auth/modules");
  assert.equal(
    publicCatalog.json().modules.some((module) => module.code === "firma"),
    false,
  );
  await request("PUT", `/modules/${firmaModule.id_modules}`, {
    name: firmaModule.name,
    active: true,
  });
  assert.equal((await forModule("firma")).statusCode, 200);
  console.log(
    "PASS: catalogo, asignacion, revocacion inmediata, desactivacion global y migracion idempotente con PostgreSQL real",
  );
  const created = (
    await request("POST", "/roles", {
      name: `${username}-role`,
      permission: "[user:read]",
    })
  ).row;
  await request("PUT", `/roles/${created.id_users_roles}`, {
    name: `${username}-edited`,
    permission: "[user:read, user:write]",
  });
  const roleList = await request("GET", `/roles?q=${username}`);
  assert.ok(roleList.rows.some((role) => role.name === `${username}-edited`));
  const assignment = (
    await request("POST", "/validations", {
      id_users: id,
      id_users_roles: created.id_users_roles,
      status: 0,
      verified: 0,
    })
  ).row;
  await request(
    "PUT",
    `/validations/${assignment.id_users_validation}/${created.id_users_roles}/${id}`,
    {
      id_users: id,
      id_users_roles: created.id_users_roles,
      status: 1,
      verified: 1,
    },
  );
  const information = {
    id_users: id,
    first_name: "Synthetic",
    second_name: null,
    first_surname: "Test",
    second_surname: null,
    phone: 12345,
    id_company: null,
  };
  const info = (
    await request("POST", "/information", { ...information, image: "aW1hZ2U=" })
  ).row;
  await request("PUT", `/information/${info.id_users_information}/${id}`, {
    ...information,
    first_name: "O'Connor",
  });
  const infoList = await request("GET", `/information?q=${username}`);
  assert.equal(infoList.rows[0].first_name, "O'Connor");
  assert.equal(infoList.rows[0].has_image, true);
  assert.equal(Object.hasOwn(infoList.rows[0], "image"), false);
  const storedImage = await client.query(
    "SELECT image FROM auth.users_information WHERE id_users_information = $1 AND id_users = $2",
    [info.id_users_information, id],
  );
  assert.equal(storedImage.rows[0].image.toString(), "image");
  await request("GET", "/options");
  const users = await request("GET", `/users?q=${username}`);
  assert.equal(users.rows.length, 1);
  assert.equal(Object.hasOwn(users.rows[0], "password"), false);
  await request("PUT", `/roles/${adminRole.id_users_roles}`, {
    name: username,
    permission: null,
  });
  const revoked = await app.inject({
    url: "/api/node/auth/admin/roles",
    headers,
  });
  assert.equal(
    revoked.statusCode,
    403,
    "Los permisos revocados deben aplicarse al mismo JWT",
  );
  console.log(
    "PASS: login, creacion, edicion, busqueda, claves compuestas, imagen y revocacion con PostgreSQL real",
  );
} finally {
  await app.close();
  if (began) await client.query("ROLLBACK");
  client.release();
  await pool.end();
  console.log("ROLLBACK: los cambios de prueba no se conservaron");
}
