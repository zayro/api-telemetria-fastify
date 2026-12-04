import type { FastifyPluginAsync } from "fastify";
import type { HvInput } from "../../../../domain/model/user-hv.js";
import type { HvUseCases } from "../../../../application/ports/in/user-hv.js";
import { requireModule } from "./middleware/module-access.js";
import { setHvErrorHandler } from "./middleware/error-handlers.js";
import type { ModuleAuthorization } from "./middleware/module-access.js";

interface HvOptions {
  useCases: HvUseCases;
  authorization: ModuleAuthorization;
}

const recordSchema = {
  type: "object",
  properties: {
    identificacion: { type: "string" },
    informacion: { type: "object", additionalProperties: true },
    created_at: { type: ["string", "null"], format: "date-time" },
  },
};
const identificacionSchema = {
  type: "string",
  minLength: 1,
  maxLength: 100,
  pattern: "\\S",
};

const userHvRoutes: FastifyPluginAsync<HvOptions> = async (
  app,
  { useCases, authorization },
) => {
  await requireModule(app, authorization, "hv");
  setHvErrorHandler(app);

  app.get(
    "/all",
    { schema: { response: { 200: { type: "array", items: recordSchema } } } },
    async () => useCases.list(),
  );

  app.get<{ Params: { identificacion: string } }>(
    "/buscar/:identificacion",
    {
      schema: {
        params: {
          type: "object",
          required: ["identificacion"],
          properties: { identificacion: identificacionSchema },
        },
        response: { 200: { type: "array", items: recordSchema } },
      },
    },
    async (request) => useCases.find(request.params.identificacion),
  );

  app.post<{ Body: HvInput }>(
    "/save",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["identificacion", "informacion"],
          properties: {
            identificacion: identificacionSchema,
            informacion: { type: "object", additionalProperties: true },
          },
        },
        response: { 200: recordSchema, 201: recordSchema },
      },
    },
    async (request, reply) => {
      const { inserted, record } = await useCases.save(request.body);
      return reply.code(inserted ? 201 : 200).send(record);
    },
  );
};

export default userHvRoutes;
