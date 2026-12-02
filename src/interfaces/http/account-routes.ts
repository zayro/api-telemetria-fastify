import { createHash, randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import type { FastifyInstance } from "fastify";
import type {
  AccountRegistration,
  AccountsRepository,
  RecoveryMailer,
} from "../../application/accounts.js";

export interface AccountOptions {
  repository: AccountsRepository;
  mailer: RecoveryMailer | undefined;
  recoveryUrl: string;
}
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const passwordSchema = { type: "string", minLength: 12, maxLength: 72 };
const emailSchema = { type: "string", format: "email", maxLength: 255 };

// Se registra dentro del plugin auth para heredar no-store, errores y rate-limit.
export function registerAccountRoutes(
  auth: FastifyInstance,
  options: AccountOptions,
) {
  auth.post<{ Body: AccountRegistration }>(
    "/register",
    {
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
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
      if (Buffer.byteLength(request.body.password) > 72)
        return reply.code(400).send({
          ok: false,
          error: "La contraseña no debe superar 72 bytes.",
        });
      const created = await options.repository.create({
        username: request.body.username.trim(),
        email: request.body.email.trim().toLowerCase(),
        password: await hash(request.body.password, 12),
      });
      if (!created)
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
      config: { rateLimit: { max: 3, timeWindow: "1 minute" } },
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
      if (!options.mailer)
        return reply.code(503).send({
          ok: false,
          error: "El envío de correos de recuperación aún no está configurado.",
        });
      const user = await options.repository.findByEmail(
        request.body.email.trim(),
      );
      if (user) {
        const token = randomBytes(32).toString("hex");
        await options.repository.saveReset(
          user.id,
          digest(token),
          new Date(Date.now() + 15 * 60_000),
        );
        const url = new URL(options.recoveryUrl);
        url.hash = new URLSearchParams({ token }).toString();
        try {
          await options.mailer.send(user.email, url.toString());
        } catch {
          // La respuesta no revela si existe la cuenta ni incluye el enlace o credenciales SMTP.
          request.log.error("No se pudo enviar el correo de recuperación");
        }
      }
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
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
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
      if (Buffer.byteLength(request.body.password) > 72)
        return reply.code(400).send({
          ok: false,
          error: "La contraseña no debe superar 72 bytes.",
        });
      const changed = await options.repository.resetPassword(
        digest(request.body.token),
        await hash(request.body.password, 12),
      );
      if (!changed)
        return reply.code(400).send({
          ok: false,
          error: "El enlace no es válido o ha vencido. Solicita uno nuevo.",
        });
      return { ok: true, message: "Contraseña actualizada." };
    },
  );
}
