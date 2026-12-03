export interface AuthUser {
  id_users: number;
  username: string;
  email: string;
  nombrecompleto: string;
}

export interface AuthProfile {
  user: AuthUser;
  roles: string[];
  modules: AuthModule[];
  conf: {
    permissions: string[];
    menu: { menu: string; link: string; icon: string }[];
  };
}

export interface AuthModule {
  id_modules: number;
  code: string;
  name: string;
  path: string;
}

export function canAccessModule(profile: AuthProfile, code: string) {
  return (
    profile.modules.some((module) => module.code === code) &&
    (code !== "admin" || profile.conf.permissions.includes("admin"))
  );
}

export function parsePermissions(permission: string | null) {
  return (permission ?? "")
    .replace(/[\[\]\r\n"']/g, "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export interface AuthRepository {
  findCredentials(
    username: string,
  ): Promise<{ id: number; password: string } | null>;
  findProfile(id: number): Promise<AuthProfile | null>;
}
