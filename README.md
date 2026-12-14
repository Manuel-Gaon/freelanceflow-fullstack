# FreelanceFlow Full-Stack

**Demo online:** [freelanceflow-fullstack.onrender.com](https://freelanceflow-fullstack.onrender.com) (plan gratuito: puede tardar unos segundos en despertar).

> **Demo y persistencia:** el servicio está desplegado en **Render**. El plan gratuito no incluye disco persistente, así que la base SQLite de la demo puede reiniciarse al redesplegar o reiniciar el servicio. La persistencia real requiere un disco persistente o PostgreSQL.

Versión full-stack separada de FreelanceFlow. Conserva el flujo original—proyectos, clientes, resumen, fecha límite, estado, prioridad y stack—y añade **cuentas, persistencia real, permisos por usuario, seguridad, tests y despliegue público en Render**.

> **Base de datos:** esta versión ejecutable usa **SQLite integrado en Node.js**, sin servicios externos. SQLite es apropiado para una instancia local o pequeña. Para varias instancias/producción con mayor tráfico, consulta [docs/POSTGRESQL.md](docs/POSTGRESQL.md). **Docker/PostgreSQL no se han ejecutado en este equipo porque no están instalados.**

## Funciones implementadas

### Proyectos

- Crear, consultar, editar y eliminar.
- Nombre, cliente, resumen, fecha límite, estado, prioridad y stack tecnológico.
- Buscar por nombre o cliente.
- Filtrar por estado y prioridad.
- Ordenar por creación, actualización, fecha, nombre, prioridad o estado; ascendente/descendente.
- Paginación configurable.
- Dashboard: total, pendientes, en progreso, completados; la API también expone `overdue` y `dueSoon`.
- Detalle completo, timestamps y `version`.
- **Optimistic locking:** `PATCH` puede enviar `version`; si otra sesión ha cambiado el proyecto, la API responde `409`.
- Sincronización entre pestañas con `BroadcastChannel`.
- Sincronización entre dispositivos mediante la misma base de datos y cuenta.
- Exportar copia JSON.
- Importar JSON propio o un backup de FreelanceFlow original. Un array de proyectos o `{ "projects": [...] }` es válido; máximo 100 por operación. Los IDs, propietario, timestamps y versión antiguos no sobrescriben datos. Los registros inválidos se omiten y se informan.
- Persistencia entre reinicios. Los datos de cada usuario están separados.

### Cuentas y seguridad

- Registro e inicio de sesión con correo + contraseña.
- Contraseñas con **scrypt**, salt aleatorio y comparación en tiempo constante.
- Sesiones aleatorias; en base de datos se guarda el hash SHA-256 del token, no el token.
- Cookie de sesión `HttpOnly`, `SameSite=Lax`, `Secure` opcional/obligatorio en producción; `Secure` se controla con `COOKIE_SECURE`.
- Expiración configurable de sesiones y limpieza de sesiones caducadas.
- **CSRF** con token por sesión. Todas las mutaciones autenticadas requieren `X-CSRF-Token`. La cookie CSRF no es `HttpOnly` para que JavaScript envíe el encabezado; no se debe revelar fuera del mismo sitio.
- Cierre de sesión y eliminación de sesión en servidor.
- Autorización en backend: todas las consultas de proyecto incluyen `owner_id`; el `ownerId`, `id`, `createdAt`, `updatedAt` y `version` del cliente no pueden reasignarse.
- Validación en backend y frontend; límites de longitud; validación de fechas calendario; valores de enum; JSON seguro.
- Prevención de inyección SQL mediante consultas preparadas.
- Prevención de XSS: no se usa `innerHTML`; contenido de usuario se inserta con `textContent`; los confirmadores no insertan HTML.
- Cabeceras de seguridad con Helmet, incluida CSP; `X-Powered-By` desactivado; `Permissions-Policy`.
- Rate limiting en autenticación y API. El limitador integrado es por proceso; una instalación multi-instancia necesita un store compartido.
- Límite de tamaño JSON; errores internos no se exponen al cliente.
- No se incluyen credenciales, claves, datos de pago ni información privada en el repositorio. Usa `.env` fuera de control de versiones.

### Accesibilidad

- Formularios con `label`, `required`, `maxlength`, mensajes `role="alert"`, `aria-invalid`, `aria-describedby`, `aria-live`.
- Foco a campos con error; navegación por teclado; botones reales; `:focus-visible`.
- `prefers-reduced-motion`.
- Estados vacíos, error, carga implícita y mensajes de resultado; diseño responsive.
- Renderizado seguro y contenido con puntos Unicode normales; no se necesita `innerHTML`.

## Estructura

```text
freelanceflow-fullstack/
├── src/
│   ├── app.js            Express app y rutas API
│   ├── server.js         servidor, configuración y shutdown
│   ├── db.js             SQLite + schema + transaction helper
│   ├── schema.sql        usuarios, sesiones, proyectos, índices, constraints
│   ├── repository.js     acceso a datos, filtros, stats, ownership, version
│   ├── auth.js           cookies, sesiones, CSRF, middleware
│   ├── passwords.js      scrypt + tokens + comparaciones seguras
│   └── validation.js     validación/normalización compartida por servidor
├── public/
│   ├── index.html
│   ├── app.js
│   ├── styles.css
│   └── favicon.svg
├── test/                 tests con Node test runner contra SQLite real
├── docs/POSTGRESQL.md
├── Dockerfile
├── .github/workflows/ci.yml
└── .env.example
```

## Requisitos

- **Node.js 22** o posterior.
- npm.
- No requiere PostgreSQL, Redis, Docker, frontend framework ni servicios externos para ejecutar esta versión.

Node puede mostrar una advertencia `ExperimentalWarning` porque `node:sqlite` está en evolución en Node 22. Confirma el soporte de SQLite para la versión exacta de Node que uses en producción; Node 24+ es una opción más estable si `node:sqlite` ya no está marcado como experimental en tu runtime.

## Ejecutar localmente

```powershell
cd C:\Users\manue\OneDrive\Desktop\Proyectos\freelanceflow-fullstack
Copy-Item .env.example .env   # opcional
npm install
npm start
```

Abre `http://localhost:3000`.

Por defecto la base de datos es `data/freelanceflow.sqlite`. `DATABASE_PATH`, `PORT`, `HOST`, `SESSION_DAYS` y `COOKIE_SECURE` pueden configurarse en `.env`. Si no hay `.env`, los valores por defecto sirven para desarrollo local.

### Validación

```powershell
npm test
npm run check
```

Los tests base verifican API real, SQLite real, CRUD, validación, autenticación, CSRF, CSRF inválido, propiedad entre usuarios, XSS como texto, inyección SQL, filtros, ordenación, paginación, stats, concurrencia, export/import y reapertura de una base persistente. No hay tests PostgreSQL.

### Prueba de navegador opcional

```powershell
npm run test:browser
```

Usa Playwright + **Microsoft Edge** en este equipo. Se puede elegir otro navegador con `BROWSER_CHANNEL` o `BROWSER_EXECUTABLE_PATH`. La prueba registra una cuenta temporal, crea/edita/elimina, comprueba que HTML malicioso no ejecuta ni inyecta elementos, prueba búsqueda/filtros, cierra sesión y elimina datos temporales. **No es parte de `npm test`.** En otros sistemas puedes instalar Chromium con `npx playwright install chromium` y configurar el canal disponible.

Validación HTML adicional, si tienes `html-validate`:

```powershell
npx html-validate public/index.html
```

## API

Todas las respuestas son JSON excepto `204`, `GET` de archivos estáticos y `GET /api/health`. Todas las rutas `/api/projects*` requieren sesión. Las mutaciones `POST`, `PATCH`, `DELETE` requieren `X-CSRF-Token`; los `POST` de proyecto también exigen `Content-Type: application/json`.

### Autenticación

```text
POST   /api/auth/register       { email, password }      → 201 { user, csrfToken }
POST   /api/auth/login          { email, password }      → 200 { user, csrfToken }
GET    /api/auth/me                                     → 200 { user }
GET    /api/auth/csrf                                   → 200 { csrfToken }
POST   /api/auth/logout                                 → 204
```

Contraseña: entre 8 y 200 caracteres. Correo: formato válido y máximo 254. El token CSRF devuelto se corresponde con la cookie `freelanceflow.csrf`; el navegador lo envía en `X-CSRF-Token` en mutaciones. Una respuesta `401` significa no autenticado; `403` puede ser CSRF no válido.

### Proyectos

```text
GET    /api/projects
POST   /api/projects
GET    /api/projects/stats
GET    /api/projects/export
POST   /api/projects/import
GET    /api/projects/:id
PATCH  /api/projects/:id
DELETE /api/projects/:id
```

**Crear:**

```json
{
  "name": "Sitio ACME",
  "client": "ACME",
  "summary": "Rediseño y desarrollo web",
  "dueDate": "2026-12-31",
  "status": "pendiente",
  "priority": "alta",
  "stack": ["HTML", "CSS", "JavaScript"]
}
```

- `name`: obligatorio, 1–100 caracteres.
- `client`: opcional, máximo 100.
- `summary`: obligatorio, 1–600.
- `dueDate`: opcional `YYYY-MM-DD`, fecha calendario válida; no se permiten fechas anteriores a hoy; `""` para borrar en `PATCH`. Hoy y fechas futuras son válidas. Los registros antiguos con fecha pasada no se borran retroactivamente, pero para editarlos debes vaciar la fecha o elegir hoy/futuro.
- `status`: `pendiente`, `en-progreso`, `completado`.
- `priority`: `baja`, `media`, `alta`.
- `stack`: array de textos o lista separada por comas; máximo 300 caracteres; duplicados eliminados; `[]`/`""` para borrar.
- `PATCH`: campos opcionales; `version` opcional; si se envía debe ser el `version` actual. Un `PATCH` obsoleto devuelve `409` y `current`.
- `POST` ignora `id`, `ownerId`, `createdAt`, `updatedAt`, `version`; no puede reasignar propiedad.

**Consulta `GET /api/projects`:**

```text
search=texto
status=pendiente|en-progreso|completado
priority=baja|media|alta
sort=createdAt|updatedAt|dueDate|name|priority|status
order=asc|desc
page=1
limit=12          máximo 100
```

Respuesta:

```json
{
  "items": [],
  "pagination": { "page": 1, "limit": 12, "total": 0, "totalPages": 1, "hasNext": false, "hasPrev": false }
}
```

**Crear:** `{ "project": { ... } }`. **Ver/editar:** `{ "project": { ... } }`. **Eliminar:** `204`. **Estadísticas:** conteos por estado + `overdue`, `dueSoon`. **Exportar:** `{ version, exportedAt, projects }`.

**Importar:** `{ "projects": [...] }`, un array directo o backup original FreelanceFlow. Devuelve `{ created, skipped, projects }`. Los proyectos nuevos reciben IDs/timestamps nuevos. La operación no elimina proyectos existentes. La importación no es atómica; registros inválidos se omiten.

**Errores:** `{ "error": { "message": "...", "details": { "campo": "mensaje" } } }`, con `details` solo donde aplica. Códigos habituales `400`, `401`, `403`, `404`, `409`, `413`, `429`, `500`.

## Reutilizar FreelanceFlow original

Si usaste el FreelanceFlow original en el mismo navegador, sus datos pueden seguir en `localStorage["freelanceflow.projects.v1"]`, aunque los archivos antiguos ya no estén en el portafolio. Un backup con ese array puede importarse si cada registro tiene `name`, `summary`, y el resto usa los campos originales. En la consola del navegador puedes hacer:

```js
copy(localStorage.getItem("freelanceflow.projects.v1"));
```

Guarda el portapapeles como `.json`. `client` puede estar vacío/omitido. El `stack` original es un array. Si algún registro original no tiene `summary`, se omite porque es obligatorio. Los proyectos con fecha límite pasada deben corregirse o vaciarse antes de importar. No se transfieren datos automáticamente sin que el usuario acepte y elija la cuenta.

## Producción

- Ejecuta Node detrás de un reverse proxy HTTPS; `app.set("trust proxy", 1)` está habilitado.
- `NODE_ENV=production`.
- `COOKIE_SECURE=true`.
- `DATABASE_PATH` en disco persistente, con backups.
- `HOST`, `PORT`, `SESSION_DAYS`.
- No reutilices contraseñas reales ni secretos de desarrollo. Esta app no necesita un `SESSION_SECRET` porque los tokens no se firman; se almacenan hashes server-side.
- Haz backups de la base SQLite incluyendo consistencia del journal WAL; para producción multi-instancia prefiere PostgreSQL.
- Revisa `docs/POSTGRESQL.md` para migración.
- Actualiza dependencias y ejecuta `npm audit`, tests y migraciones en staging. La demo pública está desplegada en Render; Docker y PostgreSQL no se han probado en este equipo.

### Docker

El `Dockerfile` está preparado, pero no puede verificarse aquí porque Docker no está instalado. Ejemplo:

```powershell
docker build -t freelanceflow-fullstack .
docker run -p 3000:3000 `
  -v freelanceflow-data:/data `
  -e COOKIE_SECURE=false `
  freelanceflow-fullstack
```

Para HTTPS público, `COOKIE_SECURE=true`. Un contenedor con volumen `/data` mantiene SQLite. Una base PostgreSQL externa requiere adaptar repositorio/configuración; no se incluye un `docker-compose` PostgreSQL no probado.

## CI

`.github/workflows/ci.yml` ejecuta `npm ci`, `npm test`, `npm run check`. No hay secretos ni base externa. Las pruebas usan SQLite `:memory:` y temporal.

## Integrar en el portafolio actual

`Proyectos/proyecto` conserva el portafolio. Su tarjeta FreelanceFlow anterior (`freelanceflow.html`, `freelanceflow.css`, `freelanceflow.js`) ha sido reemplazada por una tarjeta **FreelanceFlow Full-Stack** que abre la demo pública: [freelanceflow-fullstack.onrender.com](https://freelanceflow-fullstack.onrender.com). GitHub Pages solo sirve el portafolio estático; el backend necesita Node.js + SQLite/PostgreSQL persistente. No marques Docker/PostgreSQL como verificados hasta probarlos.

## Limitaciones actuales

- Sin verificación de correo, recuperación de contraseña, cambio de contraseña, MFA ni roles.
- Sin websockets; sincronización entre pestañas con `BroadcastChannel`, entre dispositivos al recargar/refetch.
- Sin Kanban/drag & drop; ordenación y filtros sí están implementados.
- Sin email, pagos, calendario externo ni integraciones.
- Sin elección de idioma; interfaz en español.
- SQLite para una sola instancia. Multi-instancia requiere PostgreSQL + store compartido de rate limit + gestión operativa.
- Docker y PostgreSQL no se han probado en este equipo. La demo pública está desplegada en Render. La prueba de navegador Playwright + Microsoft Edge sí se ha ejecutado localmente; no se incluye por defecto en CI.
