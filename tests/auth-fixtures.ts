import type { AuthModule, AuthProfile } from "../src/domain/model/auth.js";

export const testModules: AuthModule[] = [
  { id_modules: 1, code: "hv", name: "Hoja de Vida", path: "/web/frontHv/" },
  {
    id_modules: 2,
    code: "admin",
    name: "Administración",
    path: "/web/login/welcome?module=admin",
  },
  {
    id_modules: 3,
    code: "firma",
    name: "Firma Electrónica",
    path: "/web/frontfirma/",
  },
];
export const testProfile: AuthProfile = {
  user: {
    id_users: 10,
    username: "tester",
    email: "test@example.invalid",
    nombrecompleto: "Test User",
  },
  roles: ["ADMIN"],
  modules: testModules,
  conf: { permissions: ["admin"], menu: [] },
};
