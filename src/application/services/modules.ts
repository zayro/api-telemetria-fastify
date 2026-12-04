import type { ModuleRepository } from "../../domain/ports/out/modules.js";
import type { ModuleUseCases } from "../ports/in/modules.js";

export function createModuleService(
  repository: ModuleRepository,
): ModuleUseCases {
  return {
    async listActive() {
      return (await repository.list()).filter((module) => module.active);
    },
    list: () => repository.list(),
    async update(id, values) {
      const existing = (await repository.list()).find(
        (module) => module.id_modules === id,
      );
      if (existing?.code === "admin" && !values.active) return "protected";
      return repository.update(id, values);
    },
    forUser: (id) => repository.forUser(id),
    async assign(actorId, userId, moduleIds) {
      if (actorId === userId) {
        const adminModule = (await repository.list()).find(
          (module) => module.code === "admin",
        );
        if (adminModule && !moduleIds.includes(adminModule.id_modules))
          return "protected";
      }
      return (await repository.assign(userId, moduleIds))
        ? "assigned"
        : "missing";
    },
  };
}
