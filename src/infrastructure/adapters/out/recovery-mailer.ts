import nodemailer from "nodemailer";
import type { RecoveryMailer } from "../../../domain/ports/out/accounts.js";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

export function createRecoveryMailer(
  config: SmtpConfig,
): RecoveryMailer | undefined {
  if (!config.host || !config.from) return undefined;
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    ...(config.user
      ? { auth: { user: config.user, pass: config.password } }
      : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    async send(to, resetUrl) {
      await transport.sendMail({
        from: config.from,
        to: { address: to, name: "" },
        subject: "Recuperar contraseña",
        text: `Recibimos una solicitud para restablecer tu contraseña.\n\nAbre este enlace (válido durante 15 minutos y para un solo uso):\n${resetUrl}\n\nSi no solicitaste este cambio, ignora este mensaje.`,
      });
    },
  };
}
