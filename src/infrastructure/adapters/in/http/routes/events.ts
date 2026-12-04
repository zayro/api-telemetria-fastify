import type { FastifyInstance } from "fastify";
import type { UseCases } from "../../../../../application/ports/in/use-cases.js";
import type { StoredEvent } from "../../../../../domain/model/models.js";
import type { StructuredLogger } from "../../../out/contracts.js";
import { getGatewayAuth } from "../utils/gateway-auth.js";
import { nameBody } from "../utils/name-body.js";
import type { NameBody } from "../utils/name-body.js";

interface EventsOptions {
  useCases: Pick<
    UseCases,
    "createEvent" | "listEvents" | "getEvent" | "updateEvent" | "deleteEvent"
  >;
  log: StructuredLogger;
}

interface EventParams {
  Params: { event_id: string };
}

const eventBody = { ...nameBody, additionalProperties: false };
const eventParams = {
  type: "object",
  required: ["event_id"],
  properties: { event_id: { type: "string", format: "uuid" } },
};

const serializeEvent = (event: StoredEvent) => ({
  event_id: event.eventId,
  name: event.name,
  received_at: event.receivedAt,
  updated_at: event.updatedAt,
});

export function registerEventRoutes(
  app: FastifyInstance,
  { useCases, log }: EventsOptions,
) {
  app.post<NameBody>(
    "/events",
    { schema: { body: eventBody } },
    async (request, reply) => {
      const auth = getGatewayAuth(request);
      const event = await useCases.createEvent(request.body.name);
      log("event_created", {
        event_id: event.eventId,
        user: auth.user,
        roles: auth.roles,
      });
      return reply.code(201).send({
        ok: true,
        event: serializeEvent(event),
        ...(auth.user ? { published_by: auth.user } : {}),
      });
    },
  );

  app.get("/events", async () => {
    const events = await useCases.listEvents();
    return { ok: true, events: events.map(serializeEvent) };
  });

  const eventRoute = "/events/:event_id";

  app.get<EventParams>(
    eventRoute,
    { schema: { params: eventParams } },
    async (request) => {
      const event = await useCases.getEvent(request.params.event_id);
      return { ok: true, event: serializeEvent(event) };
    },
  );

  app.put<EventParams & NameBody>(
    eventRoute,
    { schema: { params: eventParams, body: eventBody } },
    async (request) => {
      const { event_id: eventId } = request.params;
      const event = await useCases.updateEvent(eventId, request.body.name);
      log("event_updated", { event_id: eventId });
      return { ok: true, event: serializeEvent(event) };
    },
  );

  app.delete<EventParams>(
    eventRoute,
    { schema: { params: eventParams } },
    async (request, reply) => {
      const { event_id: eventId } = request.params;
      await useCases.deleteEvent(eventId);
      log("event_deleted", { event_id: eventId });
      return reply.code(204).send();
    },
  );
}
