import type { FastifyInstance } from "fastify";
import { EventNotFoundError } from "../../../../../domain/model/errors.js";

export function setTelemetryErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof EventNotFoundError) {
      return reply.code(404).send({ ok: false, error: err.message });
    }
    return reply.send(err);
  });
}

export function setAuthErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    const err = error as { statusCode?: number; validation?: unknown };
    const status =
      err.statusCode && err.statusCode < 500 ? err.statusCode : 503;
    if (status === 503)
      request.log.error({ err: error }, "Auth database unavailable");
    return reply.code(status).send({
      ok: false,
      error:
        status === 429
          ? "Demasiados intentos. Intenta nuevamente en un minuto."
          : err.validation
            ? "Datos inválidos. Revisa los campos e inténtalo nuevamente."
            : "No se pudo procesar la solicitud.",
    });
  });
}

export function setAdminErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    const err = error as { code?: string; statusCode?: number };
    if (["23503", "23505", "22003"].includes(err.code ?? "")) {
      return reply.code(409).send({
        ok: false,
        error:
          "Revisa los datos: el usuario, rol o empresa no existe, o el registro está duplicado.",
      });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({
        ok: false,
        error: "Datos inválidos. Revisa los campos e intenta nuevamente.",
      });
    }
    request.log.error({ err: error }, "Auth administration unavailable");
    return reply.code(503).send({
      ok: false,
      error:
        "No se pudo guardar o consultar la información. Intenta nuevamente.",
    });
  });
}

export function setHvErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    const err = error as { validation?: unknown; statusCode?: number };
    const status =
      err.statusCode && err.statusCode < 500 ? err.statusCode : 503;
    if (status === 503)
      request.log.error({ err: error }, "HV database unavailable");
    return reply.code(status).send({
      ok: false,
      error: err.validation
        ? "Datos del registro invalidos."
        : "No se pudo procesar la solicitud.",
    });
  });
}
