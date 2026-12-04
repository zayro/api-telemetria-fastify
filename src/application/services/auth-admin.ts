import type { AuthAdminRepository } from "../../domain/ports/out/auth-admin.js";
import type { AuthAdminUseCases } from "../ports/in/auth-admin.js";

export function createAuthAdminService(
  repository: AuthAdminRepository,
): AuthAdminUseCases {
  return {
    list: (resource, search, limit, offset) =>
      repository.list(resource, search, limit, offset),
    users: (search) => repository.users(search),
    options: () => repository.options(),
    create: (resource, values) => repository.create(resource, values),
    update: (resource, keys, values) =>
      repository.update(resource, keys, values),
  };
}
