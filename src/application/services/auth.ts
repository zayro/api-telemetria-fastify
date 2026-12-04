import { compare } from "bcryptjs";
import { canAccessModule } from "../../domain/model/auth.js";
import type { AuthRepository } from "../../domain/ports/out/auth.js";
import type { AuthUseCases } from "../ports/in/auth.js";

// Los usuarios inexistentes tambien realizan una comparacion bcrypt.
const dummyHash =
  "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

export function createAuthService(repository: AuthRepository): AuthUseCases {
  return {
    async login(username, password, module) {
      if (Buffer.byteLength(password) > 72) return { status: "invalid-input" };
      const credentials = await repository.findCredentials(username.trim());
      const validHash =
        credentials &&
        /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(credentials.password);
      const matches = await compare(
        password,
        validHash ? credentials.password : dummyHash,
      );
      const profile =
        credentials && validHash && matches
          ? await repository.findProfile(credentials.id)
          : null;
      if (!profile) return { status: "invalid-credentials" };
      if (module && !canAccessModule(profile, module))
        return { status: "forbidden" };
      return { status: "authenticated", profile };
    },
    findProfile: (id) => repository.findProfile(id),
  };
}
