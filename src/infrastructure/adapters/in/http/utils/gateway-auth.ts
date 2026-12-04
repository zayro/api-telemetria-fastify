import type { FastifyRequest } from "fastify";

function parseRoles(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown =
      typeof raw === "string" && raw.startsWith("[") ? JSON.parse(raw) : raw;
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(
      (role): role is string => typeof role === "string",
    );
  } catch {
    return typeof raw === "string" ? [raw] : raw;
  }
}

export function getGatewayAuth(request: FastifyRequest) {
  const header = (name: string) => {
    const value = request.headers[name];
    return (Array.isArray(value) ? value[0] : value) || null;
  };
  const user = header("x-auth-user");
  const email = header("x-auth-email");
  const roles = parseRoles(request.headers["x-auth-roles"]);
  return { user, email, roles };
}
