import type { HvRepository } from "../../domain/ports/out/user-hv.js";
import type { HvUseCases } from "../ports/in/user-hv.js";

export function createHvService(repository: HvRepository): HvUseCases {
  return {
    list: () => repository.list(),
    find: (identificacion) => repository.find(identificacion),
    async save(input) {
      const { inserted, ...record } = await repository.save(input);
      return { inserted, record };
    },
  };
}
