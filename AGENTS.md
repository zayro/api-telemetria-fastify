# Agente de mantenimiento de api-telemetria-fastify

Este servicio expone endpoints de telemetría, autenticación enterprise,
administración de módulos y registros de hoja de vida. Antes de editar, sigue el
flujo desde la ruta o el consumidor hasta el puerto y el adaptador que lo
implementan. Usa el código y las pruebas como referencia para el comportamiento.
Conserva los contratos públicos y el trabajo local del usuario.

## Arquitectura y estructura

```text
app.ts, telemetry.ts               Entrada y precarga de OpenTelemetry
src/
  domain/model/                    Modelos, errores y reglas de negocio
  domain/ports/out/                Contratos de repositorios, caché y correo
  application/ports/in/            Contratos de los casos de uso
  application/services/            Implementación y orquestación
  infrastructure/
    adapters/in/http/              Rutas, esquemas y mapeo HTTP
      routes/                      Rutas por funcionalidad
      middleware/                  Sesión, autorización, cabeceras y métricas
      plugins/                     Plugins HTTP compartidos
      utils/                       Utilidades y esquemas HTTP compartidos
    adapters/in/kafka.ts           Consumo, confirmación de offsets y DLQ
    adapters/out/                  PostgreSQL, Redis, Kafka, SMTP y observabilidad
    config/                        Configuración, composición y ciclo de vida
      plugins/                     Registro y opciones de PostgreSQL, Redis y Kafka
tests/                             Pruebas unitarias y de integración
```

- Mantén la dirección de dependencias hacia el dominio. Los adaptadores de
  entrada invocan puertos de aplicación y los servicios reciben puertos de
  salida. Reserva las dependencias de Fastify y los clientes de infraestructura
  para sus adaptadores y su configuración.
- Registra rutas y plugins con el alcance explícito de Fastify. Ubica reglas de
  negocio en el dominio y la coordinación de repositorios en los servicios.
  Compón las implementaciones en `src/infrastructure/config/bootstrap.ts`.
- Conserva los prefijos internos `/api/fastify`, `/api/node/auth` y
  `/api/node/records`, las reescrituras de Traefik en `compose.yaml` y los
  contratos de `/health/live`, `/health/ready` y `/metrics` cuando corresponda.

## Tecnologías y convenciones de código

- Usa Node.js 24.6 o superior, Fastify 5 y TypeScript estricto en ESM con
  `NodeNext`. Escribe los imports relativos con extensión `.js` y usa
  `import type` para los tipos. Consulta `package.json` y `package-lock.json`
  para las versiones exactas.
- Valida las entradas HTTP con el esquema JSON de la ruta. Usa `unknown` para
  datos externos hasta validarlos. Conserva los formatos de fechas, campos,
  estados HTTP y eventos de los que dependen los clientes.
- Utiliza `config.ts` para validar variables de entorno y `.env.example` para
  documentar nuevas variables con valores de ejemplo. Reutiliza Prettier y los
  scripts npm existentes. Aplica el formato solo al alcance del cambio.

## Seguridad

- Reutiliza `middleware/session.ts` y `plugins/session-jwt.ts`. Conserva la
  verificación JWT con algoritmo, emisor y audiencia configurados. Consulta
  el perfil vigente en cada petición protegida. Administración requiere tanto
  la asignación del módulo como el permiso `admin`.
- Preserva el límite de intentos con `@fastify/rate-limit` y la cabecera
  `Cache-Control: no-store` en los flujos sensibles. Trata las cabeceras
  `x-auth-*` del gateway como metadatos y aplica los guardas de sesión y permisos
  en las rutas que los requieren.
- Usa bcrypt para contraseñas y conserva los tokens de recuperación de un solo uso
  con hash y vencimiento. Mantén la respuesta de recuperación independiente de
  si existe la cuenta. Usa parámetros SQL para valores y listas permitidas para
  identificadores dinámicos.
- Usa datos sintéticos en ejemplos, pruebas y registros de diagnóstico. Omite
  secretos, contraseñas, tokens, enlaces de recuperación y datos sensibles
  de los logs, las métricas, los eventos y las respuestas de error.

## Infraestructura y garantías

- `@fastify/postgres` gestiona dos pools, telemetría y autenticación. Usa el
  pool de autenticación para los esquemas `auth` y `hv`. Conserva las
  transacciones, restricciones e idempotencia de las operaciones concurrentes.
- `@fastify/redis` gestiona la caché de ítems. Conserva el TTL y la
  invalidación después de escribir en PostgreSQL. Trata un valor malformado
  como un fallo de caché.
- KafkaJS consume y gestiona la DLQ. Confirma los offsets después de persistir
  el evento o después de que el broker confirme la copia en la DLQ. Conserva
  los bytes y cabeceras al reenviar. Deduplica por `event_id`.
- `@fastify/kafka` publica el outbox de cuentas. Guarda el usuario y su evento
  en la misma transacción y marca el evento publicado después de la confirmación
  del broker. Detén los procesos de Kafka antes de cerrar Fastify y sus
  conexiones. Finaliza OpenTelemetry al terminar el cierre.
- Reutiliza la instrumentación de OpenTelemetry y Prometheus. Usa plantillas
  de ruta como etiquetas para mantener controlada la cardinalidad.

## Verificación y entrega

- Para cambios de código, ejecuta `npm run check` para tipos, pruebas y build.
  CI también ejecuta `npm run format:check`. Usa `npm ci` cuando haga falta
  instalar las dependencias fijadas.
- Usa `node:test`, `tsx`, dobles tipados y `Fastify.inject`. Para verificar
  persistencia real de hoja de vida, usa `HV_TEST_DATABASE_URL` con una
  base de pruebas. Comprueba rutas autorizadas y denegadas cuando cambie el
  acceso y los escenarios de reintento cuando cambie Kafka.
- Resume los cambios, las comprobaciones realizadas y las verificaciones
  pendientes. En revisiones, prioriza hallazgos de seguridad, contratos,
  consistencia de datos y regresiones, con referencias al código.
