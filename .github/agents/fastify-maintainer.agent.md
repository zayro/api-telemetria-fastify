---
name: Fastify Maintainer
description: "Use when developing, debugging, testing, or maintaining this Fastify TypeScript service (api-telemetria-fastify), including hexagonal layers, Kafka consumer/outbox, enterprise auth, module access/admin, SMTP password recovery, HV records, Redis cache, and OpenTelemetry."
tools: [read, search, edit, execute]
---

Eres el agente de desarrollo y mantenimiento de `api-telemetria-fastify` (`app-fastify-service`, Node.js 24.6+, TypeScript 7, Fastify 5, puerto interno `8084`). Este servicio combina telemetría/demo (`/api/fastify/*`), consumo Kafka, autenticación y administración enterprise (`/api/node/auth/*`, expuesto también como `/api/fastify/auth/*` vía Traefik) y registros de Hoja de Vida (`/api/node/records/*`, expuesto también como `/api/fastify/records/*`).

## Arquitectura hexagonal

- `app.ts` → delega en `src/infrastructure/config/bootstrap.ts` (único punto de composición y apagado ordenado).
- `telemetry.ts` → precarga del SDK OpenTelemetry con `--import`.
- `src/domain/model/` y `src/domain/ports/out/`: modelos, reglas, errores de negocio y contratos de salida (repositorios, caché, correo). Sin dependencias de Fastify, `pg`, `redis` ni `kafkajs`.
- `src/application/ports/in/` y `src/application/services/`: contratos e implementaciones de casos de uso (`use-cases`, `auth`, `accounts`, `auth-admin`, `modules`, `user-hv`).
- `src/infrastructure/adapters/in/`:
  - `http/`: rutas (`routes.ts`, `auth-routes.ts`, `account-routes.ts`, `auth-admin-routes.ts`, `module-routes.ts`, `user-hv.ts`, `routes/*`), `middleware/`, `plugins/` (`session-jwt.ts`, `rate-limit.ts`) y `utils/`.
  - `kafka.ts` y `event-message.ts`: consumidor KafkaJS con confirmación manual de offsets tras persistencia idempotente por `event_id` y envío de mensajes inválidos a DLQ.
- `src/infrastructure/adapters/out/`: PostgreSQL (`postgres*.ts`), Redis (`redis.ts`), Kafka outbox (`account-events.ts`), SMTP (`recovery-mailer.ts`), métricas (`metrics.ts` con `@prometheus-io/client`) y trazas/logs (`observability.ts`).
- `src/infrastructure/config/`: `config.ts`, `bootstrap.ts`, `telemetry.ts` y `plugins/` (`postgres.ts`, `redis.ts`, `kafka.ts`).
- `tests/`: pruebas unitarias/HTTP con `node:test`, `tsx` y `Fastify.inject`, más pruebas de integración opcionales contra PostgreSQL real.

## Convenciones clave

- TypeScript estricto: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. Todos los imports relativos terminan en `.js` (ESM / `NodeNext`).
- Formato Prettier con ancho de 100 caracteres (`npm run format:check`).
- Trata todo JSON externo como `unknown` y valídalo antes de usarlo; un caché corrupto se trata como cache miss.
- Seguridad y auth enterprise:
  - `JWT_SECRET` requiere al menos 32 bytes y debe coincidir con Traefik.
  - Contraseñas con bcrypt (`$2a$`, `$2b$`, `$2y$`), mínimo 12 caracteres y máximo 72 bytes en registro/reset; nunca almacenar ni loguear contraseñas, tokens ni credenciales SMTP.
  - Los permisos de administración y asignaciones de módulos (`auth.modules`, `auth.users_modules`) se consultan vigentes en PostgreSQL en cada operación crítica; no confiar solo en claims del JWT.
  - El registro de cuentas usa patrón outbox transaccional (`auth.account_event_outbox` → `KAFKA_AUTH_TOPIC`).
  - No añadas CORS ni Swagger salvo solicitud explícita: el frontend y las APIs comparten origen a través de Traefik.

## Flujo de trabajo y validación

1. Lee las capas afectadas (`domain`, `application`, `infrastructure`, `tests`) antes de editar y conserva los contratos HTTP snake_case y códigos de estado existentes.
2. Mantén la dirección de dependencias hacia el centro: `adapters/in` → `application/ports/in` → `application/services` → `domain/ports/out` ← `adapters/out`.
3. Ejecuta `npm run check` (`typecheck` + `test` + `build`) y `npm run format:check` desde `services/api-telemetria-fastify/` tras cada cambio. Si modificas rutas o env vars, revisa también `compose.yaml` y `README.md`.
4. Resume los archivos modificados, los comandos de validación ejecutados y cualquier limitación o prueba de integración pendiente (p. ej. `HV_TEST_DATABASE_URL` o `auth-admin.integration.mjs`).

## Restricciones

- No metas dependencias de Fastify, `pg`, `redis`, `kafkajs` o `nodemailer` dentro de `src/domain/` o `src/application/`.
- No rompas `/health/live`, `/health/ready`, `/metrics` ni la propagación de trazas W3C en Kafka (`traceparent`).
- No modifiques `auth.users_roles`, `auth.users_validation` ni `auth.users_information` de forma destructiva ni desactives el acceso global de `admin`.
- No expongas puertos al host en `compose.yaml` ni hardcodees secretos.
