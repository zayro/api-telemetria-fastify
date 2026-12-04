import type { FastifyInstance } from "fastify";
import type { AccountRegistration } from "../../../../domain/model/accounts.js";
import type { AccountUseCases } from "../../../../application/ports/in/accounts.js";
import { authRateLimits } from "./plugins/rate-limit.js";

const passwordSchema = { type: "string", minLength: 12, maxLength: 72 };
const emailSchema = { type: "string", format: "email", maxLength: 255 };

// Se registra dentro del plugin auth para heredar no-store, errores y rate-limit.
export function registerAccountRoutes(
  auth: FastifyInstance,
  accounts: AccountUseCases,
) {
  auth.post<{ Body: AccountRegistration }>(
    "/register",
    {
      config: { rateLimit: authRateLimits.register },
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["username", "email", "password"],
          properties: {
            username: {
              type: "string",
              minLength: 1,
              maxLength: 255,
              pattern: "\\S",
            },
            email: emailSchema,
            password: passwordSchema,
          },
        },
      },
    },
    async (request, reply) => {
      const result = await accounts.register(request.body);
      if (result === "invalid-password")
        return reply.code(400).send({
          ok: false,
          error: "La contraseña no debe superar 72 bytes.",
        });
      if (result === "conflict")
        return reply.code(409).send({
          ok: false,
          error:
            "No se pudo crear la cuenta con esos datos. Usa otro usuario o correo.",
        });
      return reply.code(201).send({
        ok: true,
        message:
          "Usuario creado. Pendiente de habilitación por un administrador.",
      });
    },
  );

  auth.post<{ Body: { email: string } }>(
    "/forgot-password",
    {
      config: { rateLimit: authRateLimits.forgotPassword },
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["email"],
          properties: { email: emailSchema },
        },
      },
    },
    async (request, reply) => {
      const result = await accounts.requestRecovery(request.body.email);
      if (result === "unavailable")
        return reply.code(503).send({
          ok: false,
          error: "El envío de correos de recuperación aún no está configurado.",
        });
      if (result === "delivery-failed")
        request.log.error("No se pudo enviar el correo de recuperación");
      return reply.code(202).send({
        ok: true,
        message:
          "Si el correo corresponde a una cuenta, recibirás un enlace de recuperación.",
      });
    },
  );

  auth.post<{ Body: { token: string; password: string } }>(
    "/reset-password",
    {
      config: { rateLimit: authRateLimits.resetPassword },
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["token", "password"],
          properties: {
            token: { type: "string", pattern: "^[a-f0-9]{64}$" },
            password: passwordSchema,
          },
        },
      },
    },
    async (request, reply) => {
      const result = await accounts.resetPassword(
        request.body.token,
        request.body.password,
      );
      if (result === "invalid-password")
        return reply.code(400).send({
          ok: false,
          error: "La contraseña no debe superar 72 bytes.",
        });
      if (result === "invalid-token")
        return reply.code(400).send({
          ok: false,
          error: "El enlace no es válido o ha vencido. Solicita uno nuevo.",
        });
      return { ok: true, message: "Contraseña actualizada." };
    },
  );
}
