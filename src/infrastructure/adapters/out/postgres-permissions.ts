// El respaldo contiene listas como [admin, user:read], sin comillas JSON.
export function parsePermissions(permission: string | null) {
  return (permission ?? "")
    .replace(/[\[\]\r\n"']/g, "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}
