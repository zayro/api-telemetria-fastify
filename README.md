# Servicio de prueba Fastify

## Administración de auth

### Acceso por módulo

Al iniciar, `ensureModulesSchema` crea `auth.modules`, `auth.users_modules` y
registra la migración `20261203_module_access` en `auth.schema_migrations` dentro
de una transacción. Carga los códigos estables `hv`, `admin` y `firma`.
La primera ejecución conserva los accesos HV/firma de cuentas con validaciones
activas y verificadas; solo las cuentas con permiso `admin` reciben Administración.
Las ejecuciones siguientes conservan asignaciones, revocaciones y cambios del catálogo.
No se asignan módulos automáticamente a cuentas registradas después de la migración.

- `GET /auth/modules`: catálogo público de módulos activos para el selector.
- `POST /auth/login`: admite `module`; devuelve 403 si no está asignado o está inactivo.
- `GET /auth/me?module=hv|firma|admin`: comprueba la asignación actual en la base.
- `GET /auth/admin/modules`: catálogo completo, requiere acceso administrativo.
- `PUT /auth/admin/modules/:id`: cambia nombre y estado; código y ruta son inmutables.
- `GET /auth/admin/users/:id/modules`: asignaciones del usuario.
- `PUT /auth/admin/users/:id/modules`: guarda `{ "moduleIds": [1, 3] }` de forma atómica.

Las rutas públicas anteriores llevan el prefijo `/api/fastify` (internamente
`/api/node`). Administración requiere simultáneamente permiso `admin` y asignación
activa. No puede desactivarse globalmente ni retirarse el propio acceso desde su API.
HV verifica JWT y asignación antes de cualquier consulta o escritura de registros.
Su router dedicado acepta `/api/fastify/records/` y `/api/node/records/` y conserva
el contrato interno `/api/node/records/`. La verificación de JWT y módulo se realiza
en Fastify, sin depender del middleware JWT general del gateway.
Los claims del token no sustituyen las asignaciones vigentes.

Los endpoints `/api/fastify/auth/admin` (internamente `/api/node/auth/admin`)
requieren un JWT del login y el permiso `admin` vigente en la base. Los permisos
se consultan en cada operación, incluso si el JWT conserva roles anteriores.

- `GET /roles`, `/validations`, `/information`: búsqueda `q`, `limit` (máximo 100) y `offset`.
- `POST /roles`, `/validations`, `/information`: crea un registro con ID generado en una transacción.
- `PUT /roles/:id_users_roles`: edita nombre y permisos.
- `PUT /validations/:id_users_validation/:id_users_roles/:id_users`: edita rol, estado y verificación.
- `PUT /information/:id_users_information/:id_users`: edita nombres, teléfono, empresa e imagen opcional.
- `GET /users?q=...`: busca usuarios para asignaciones, sin exponer contraseñas.
- `GET /options`: roles y empresas para los formularios.

Las tablas existentes son `auth.users_roles`, `auth.users_validation` y
`auth.users_information`, conservando su estructura existente. La imagen se envía como
base64; omitirla conserva la existente y `null` la elimina. Las claves completas
de la URL identifican el registro original al editar, aunque cambie su rol.

Pruebas HTTP y de persistencia: `tests/auth-admin.test.ts` (incluidas en `npm test`).
`tests/auth-admin.integration.mjs` comprueba las operaciones contra PostgreSQL real
desde la imagen compilada del servicio; usa registros sintéticos y revierte toda
la transacción sin conservar cambios.

Servicio HTTP del app con Node.js 24, TypeScript 7 y Fastify 5 para probar
observabilidad, persistencia, cache y consumo de eventos. Se expone a traves
de Traefik (`/api/fastify`); dentro de Docker escucha en el puerto `8084`.

## Arquitectura

```text
app.ts                      entrada del proceso
telemetry.ts                precarga del SDK OpenTelemetry con --import
src/
  domain/
    model/                  modelos, reglas y errores de negocio
    ports/out/              contratos de repositorios, cache y correo
  application/
    ports/in/               contratos de los casos de uso
    services/               implementaciones de los casos de uso
  infrastructure/
    adapters/in/            rutas Fastify y consumo de eventos Kafka
    adapters/out/           PostgreSQL, Redis, SMTP, publicacion Kafka y observabilidad
    config/                 configuracion y ciclo de vida del servicio
tests/                      pruebas TypeScript con node:test y tsx
dist/                       JavaScript compilado para produccion (generado)
```

Fastify y el consumidor Kafka invocan los contratos de `src/application/ports/in/`.
Los servicios reciben los adaptadores de salida a traves de los contratos de
`src/domain/ports/out/`. `src/infrastructure/config/bootstrap.ts` conecta las
implementaciones y gestiona el arranque y cierre del servicio.
Los plugins de PostgreSQL, Redis y Kafka se configuran en `src/infrastructure/config/plugins/`.
JWT y los límites de peticiones se configuran en `src/infrastructure/adapters/in/http/plugins/`.
Los modelos usan `Date` internamente y conservan el formato HTTP snake_case.

En el adaptador HTTP, `routes.ts` registra diagnóstico, ítems y eventos bajo
`/api/fastify`, y mantiene salud y métricas fuera de ese grupo. `auth-routes.ts`
registra sesión, cuentas y administración bajo `/api/node/auth`. En `middleware/`
viven los hooks de sesión, acceso, `Cache-Control` y métricas, además de los manejadores
de errores. `utils/` contiene el lector de cabeceras del gateway y el esquema
de nombre compartido entre ítems y eventos.

TypeScript usa `strict`, `noUncheckedIndexedAccess` y
`exactOptionalPropertyTypes`. Los imports relativos terminan en `.js` para que
el resultado compilado funcione con ESM y `NodeNext`. JSON externo se trata
como `unknown` y se valida antes de usarlo. Un cache malformado se trata como
un miss. Cada instancia de metricas tiene su propio registro.

## Desarrollo

Requiere Node.js 24.6 o superior y npm. Desde esta carpeta:

```powershell
npm ci
Copy-Item .env.example .env
node --env-file=.env --import tsx --import ./telemetry.ts app.ts
```

PostgreSQL, Redis, Kafka y el colector OTLP deben estar disponibles. El archivo
`.env.example` contiene direcciones locales. Los topics Kafka deben existir,
incluido el de DLQ. El servicio no carga `.env` automaticamente.

Con las variables ya configuradas, `npm run dev` inicia el servicio con recarga
automatica. Para usar `.env` con recarga:

```powershell
node --env-file=.env --import tsx --watch --import ./telemetry.ts app.ts
```

## Calidad y produccion

```powershell
npm run check        # tipos, pruebas y compilacion
npm run format       # aplicar formato Prettier
npm run format:check # verifica el formato y el ancho preferido de 100 caracteres
npm run build
npm start            # ejecuta dist/ con telemetria y source maps
```

Prettier usa 100 caracteres como ancho preferido. VS Code muestra una guia y
ajusta el salto de linea a esa columna; se conserva el formatter configurado
para cada lenguaje.

Las versiones estan fijadas en `package.json` y `package-lock.json`; usa
`npm ci` para reproducir la instalacion. Docker compila en una etapa separada
y ejecuta solo dependencias de produccion como usuario `node` con Node.js 24.
`compose.yaml` se incluye desde la plataforma que proporciona las dependencias.
`@fastify/postgres` gestiona los pools de telemetría y autenticación.
`@fastify/redis` gestiona la conexión de caché. Al recibir SIGTERM o SIGINT,
el servicio detiene el consumidor y el publicador de cuentas antes de cerrar
Fastify y sus conexiones. La telemetría se vacía al final, con un límite de
diez segundos para todo el cierre por señal.

Las metricas usan `@prometheus-io/client`, sucesor oficial de `prom-client`
([cambio de nombre](https://github.com/prometheus/client_js/blob/main/CHANGELOG.md)).

## Endpoints

- `GET /api/fastify/public`: informacion publica sin JWT.
- `GET /api/fastify?delay_ms=100&fail=0`: responde `pong`; `delay_ms` acepta 0-2000
  y `fail=1` genera un error 500 simulado.
- `POST /api/fastify/items` con `{"name":"app"}` y `GET /api/fastify/items`: ejemplo
  con PostgreSQL y cache Redis (cache-aside, TTL 30 s).
- `POST /api/fastify/events`: crea un evento, responde `201` y no publica en Kafka.
- `GET /api/fastify/events`: los 20 eventos mas recientes.
- `GET|PUT|DELETE /api/fastify/events/{event_id}`: `404` si no existe; `400` si el
  id no es UUID o el nombre es invalido (1-100 caracteres).
- `GET /health/live`: el proceso responde.
- `GET /health/ready`: verifica PostgreSQL, Redis y la conexion del consumidor
  Kafka; responde `503` si alguno falla.
- `GET /metrics`: metricas Prometheus.

## Kafka

El servicio consume `test.events`, publicado por FastAPI, con KafkaJS.
Confirma manualmente el siguiente offset despues de guardar en PostgreSQL;
si falla, reintenta desde el ultimo offset confirmado. Los mensajes invalidos
se conservan en `test.events.dlq` antes de confirmar su offset original.
La insercion es idempotente por `event_id`. Los grupos nuevos leen desde el
principio del historial retenido; el grupo predeterminado es `test-fastify-service`.
Los spans de consumo recuperan el contexto W3C de las cabeceras del evento.
El publicador del outbox de cuentas usa `@fastify/kafka` y espera la
confirmación del broker antes de marcar el evento como publicado.

## Configuracion

`SERVICE_NAME`, `SERVICE_PORT`, `DATABASE_URL`, `REDIS_URL`, `KAFKA_BROKERS`,
`KAFKA_TOPIC`, `KAFKA_DLQ_TOPIC`, `KAFKA_CONSUMER_GROUP`,
`OTEL_EXPORTER_OTLP_ENDPOINT` y `DEPLOYMENT_ENVIRONMENT`. En Compose apuntan
a los nombres de servicio de la red Docker. Fuera de Docker, usar
`KAFKA_BROKERS=localhost:29092`.

Al iniciar se validan el puerto (entero entre 1 y 65535), los brokers no vacios
y los protocolos de las URLs de PostgreSQL y Redis.

## Pruebas

Las pruebas usan dobles tipados y `Fastify.inject`; no requieren servicios
externos ni Docker. Cubren casos de uso, rutas HTTP, offsets y DLQ de Kafka,
configuracion, cache y metricas:

```powershell
npm test
npm run typecheck
```

GitHub Actions ejecuta formato, tipos, pruebas y build en cada push y pull request.

## Autenticacion enterprise

Login, consulta de sesion y menu para `microFrontend/module-login`:
ver [configuracion y endpoints](../../postgres/LOGIN.md).

### Registro y recuperacion de contrasena

Los registros exitosos generan `auth.user.registered` en el topic
`KAFKA_AUTH_TOPIC` (predeterminado `auth.user-events`). Usuario y evento se
guardan en la misma transaccion; `auth.account_event_outbox` conserva los
eventos pendientes y un publicador reintenta cada tres segundos hasta recibir
confirmacion de Kafka. Un fallo de Kafka no convierte un usuario ya creado en
un error de registro. La entrega es al menos una vez: los consumidores deben
deduplicar por `event_id`. El evento contiene `event_id`, `event_type`, `user_id`,
`occurred_at` y `schema_version`, sin contrasenas, tokens ni datos de contacto.
Los intentos rechazados por validacion o duplicados no generan este evento.
`kafka-init` crea el topic al desplegar. La respuesta HTTP confirma la creacion
en PostgreSQL; no afirma que Kafka haya recibido ya el evento.

`module-login` incluye `/createUser` y `/recoveryPass` (bajo `/web/login/`
en Docker). Ambas usan por defecto `/api/fastify/auth` (Traefik acepta tanto
`/api/fastify/auth/*` como `/api/node/auth/*` y los reescribe a `/api/node/auth/*`),
configurable con `VITE_AUTH_API_URL`; el proxy de desarrollo conserva `VITE_AUTH_TARGET`.

- `POST /api/node/auth/register`: `{ "username": "usuario", "email": "usuario@example.com", "password": "una clave de 12 caracteres o mas" }`.
  Responde 201 y crea el usuario sin roles. Un administrador debe asignar roles
  con `status = 1` y `verified = 1` en `auth.users_validation` para permitir su acceso.
  Un usuario o correo duplicado responde 409. La asignacion del id se serializa
  con un bloqueo transaccional de `auth.users`, cuyo esquema actual no tiene secuencia.
- `POST /api/node/auth/forgot-password`: `{ "email": "usuario@example.com" }`.
  Responde 202 tanto para correos conocidos como desconocidos. El enlace usa un
  token aleatorio de 32 bytes, valido por 15 minutos y para un solo uso; una nueva
  solicitud invalida el enlace anterior. Solo se guarda su hash SHA-256.
- `POST /api/node/auth/reset-password`: `{ "token": "...", "password": "..." }`.
  Actualiza el hash bcrypt y consume el token atomicamente. Token vencido o usado: 400. Las claves de registro y cambio requieren 12 caracteres como minimo y
  72 bytes como maximo; no se recortan espacios.

Al iniciar se crea `auth.password_resets` si no existe; el usuario de
`AUTH_DATABASE_URL` necesita permiso CREATE en el esquema `auth`. Los limites por
IP y minuto son 5 registros, 3 solicitudes de correo y 5 cambios de contrasena.
El cambio de clave no revoca JWT ya emitidos; conservan su caducidad actual.

Configurar las siguientes variables en el `.env` de infraestructura para Docker,
o en el entorno del servicio para ejecucion local. No incluirlas en variables VITE:

```dotenv
AUTH_RECOVERY_URL=http://localhost:8000/web/login/recoveryPass
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=REEMPLAZAR
SMTP_PASSWORD=REEMPLAZAR
SMTP_FROM=no-reply@example.com
```

Los valores son ejemplos; no se incluyen credenciales reales. Por defecto
`SMTP_HOST` queda vacio y recuperacion devuelve 503 indicando que falta configurar
el envio. `SMTP_SECURE=false` exige STARTTLS; para TLS directo usar puerto 465 y
`SMTP_SECURE=true`. Se valida el certificado del servidor. El enlace se construye
desde `AUTH_RECOVERY_URL`, nunca desde el Host de la peticion; usar el dominio
publico HTTPS del despliegue. El token viaja en el fragmento del enlace y la vista
lo retira de la barra de direcciones al abrirlo. Si SMTP falla, el servidor registra
un mensaje sin token ni credenciales y mantiene la respuesta publica generica.

## Registros de hoja de vida

El repositorio de hoja de vida usa `AUTH_DATABASE_URL`, la misma
conexion a `enterprise` del login. Requiere que exista `hv.registros_usuarios`;
el respaldo de estructura permite recrearla. Fastify verifica internamente el JWT
y la asignacion activa del modulo `hv` (sin depender del middleware JWT general
de Traefik), y Traefik acepta tanto `/api/fastify/records/*` como `/api/node/records/*`
conservando el prefijo interno `/api/node/records/*`.

- `POST /api/node/records/save`: crea (`201`) o actualiza (`200`) por
  `identificacion`, conservando `created_at`. El cuerpo es
  `{"identificacion":"123456","informacion":{"datos_personales":{"nombre":"Ana"}}}`.
  La identificacion acepta 1-100 caracteres y `informacion` es un objeto JSON.
  Cada actualizacion reemplaza el objeto `informacion` completo.
- `GET /api/node/records/buscar/:identificacion`: devuelve un arreglo con el
  registro, o `[]` cuando no existe. La identificacion se envia sin Hashids.
- `GET /api/node/records/all`: devuelve los registros ordenados por identificacion.

El frontend puede usar `records/save` y `records/buscar/:identificacion` con
`/api/node/` o `/api/fastify/` como URL base (ambos prefijos se enrutan a
`/api/node/records/*` a traves de Traefik). No existe una columna `estado` en la tabla actual.

Para probar contra PostgreSQL real, define `HV_TEST_DATABASE_URL` y ejecuta
`npx tsx --test tests/user-hv.test.ts`. La prueba crea y actualiza un registro
con identificador aleatorio dentro de una transaccion que revierte al terminar.
