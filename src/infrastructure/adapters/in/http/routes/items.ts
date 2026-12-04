import type { FastifyInstance } from "fastify";
import type { UseCases } from "../../../../../application/ports/in/use-cases.js";
import type { Item } from "../../../../../domain/model/models.js";
import type { StructuredLogger } from "../../../out/contracts.js";
import { getGatewayAuth } from "../utils/gateway-auth.js";
import { nameBody } from "../utils/name-body.js";
import type { NameBody } from "../utils/name-body.js";

interface ItemsOptions {
  useCases: Pick<UseCases, "createItem" | "listItems">;
  log: StructuredLogger;
}

const serializeItem = (
  item: Item,
): { id: number; name: string; created_at: Date; created_by?: string } => ({
  id: item.id,
  name: item.name,
  created_at: item.createdAt,
});

export function registerItemRoutes(
  app: FastifyInstance,
  { useCases, log }: ItemsOptions,
) {
  app.post<NameBody>(
    "/items",
    { schema: { body: nameBody } },
    async (request, reply) => {
      const auth = getGatewayAuth(request);
      const item = await useCases.createItem(request.body.name);
      log("item_created", {
        item_id: item.id,
        user: auth.user,
        roles: auth.roles,
      });
      const serialized = serializeItem(item);
      if (auth.user) {
        serialized.created_by = auth.user;
      }
      return reply.code(201).send(serialized);
    },
  );

  app.get("/items", async () => {
    const { source, items } = await useCases.listItems();
    if (source === "cache") log("items_cache_hit");
    else log("items_cache_miss", { count: items.length });
    return { ok: true, source, items: items.map(serializeItem) };
  });
}
