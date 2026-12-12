# Migración futura a PostgreSQL

Esta versión ejecutable usa `node:sqlite`. **No se ha probado contra PostgreSQL ni se incluye un adaptador PostgreSQL funcional.** Este documento es un plan de migración, no una afirmación de compatibilidad. No añadas `DATABASE_URL` a `.env` esperando que la app la use.

## Por qué migrar

- Varias instancias/workers compartiendo datos.
- Mayor concurrencia que SQLite permite con un solo escritor.
- Backups, replicación, roles y operaciones PostgreSQL.
- Despliegue en plataformas serverless/efímeras sin disco persistente.
- Búsqueda avanzada o escalado futuro.

## Dependencias

```powershell
npm install pg
npm install -D node-pg-migrate   # o la herramienta de migraciones elegida
```

## Configuración

```env
DATABASE_URL=postgres://user:password@localhost:5432/freelanceflow
```

No incluyas contraseñas reales en repositorio, logs ni capturas. Usa secretos del proveedor. El nombre `DATABASE_URL` es solo propuesta; hay que leerlo en `server.js`.

## Esquema equivalente propuesto

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE project_status AS ENUM ('pendiente', 'en-progreso', 'completado');
CREATE TYPE project_priority AS ENUM ('baja', 'media', 'alta');

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,       -- usar citext o normalizar lower(email)
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE sessions (
    id TEXT PRIMARY KEY,              -- SHA-256 del token, nunca el token
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

CREATE TABLE projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
    client TEXT NOT NULL DEFAULT '' CHECK (length(client) <= 100),
    summary TEXT NOT NULL CHECK (length(trim(summary)) BETWEEN 1 AND 600),
    due_date DATE,                    -- NULL en vez de ''
    status project_status NOT NULL DEFAULT 'pendiente',
    priority project_priority NOT NULL DEFAULT 'media',
    stack JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);
CREATE INDEX projects_owner_id_idx ON projects(owner_id);
CREATE INDEX projects_owner_status_idx ON projects(owner_id, status);
CREATE INDEX projects_owner_priority_idx ON projects(owner_id, priority);
CREATE INDEX projects_owner_due_date_idx ON projects(owner_id, due_date);
CREATE INDEX projects_owner_updated_at_idx ON projects(owner_id, updated_at);
CREATE INDEX projects_owner_name_idx ON projects(owner_id, lower(name));
```

Diferencias que exigen cambios de código:

- SQLite usa `id TEXT` con `crypto.randomUUID()`; PostgreSQL puede usar UUID.
- La app actual guarda `due_date` como `''`; PostgreSQL suele preferir `NULL`.
- La app actual guarda `stack TEXT` con JSON; PostgreSQL puede usar `JSONB`.
- `COLLATE NOCASE` en SQLite se reemplaza por `lower(email)` + índice/unicidad y `WHERE lower(email)=lower($1)`.
- `LIKE` case-insensitive se reemplaza por `ILIKE` o `lower(...) LIKE lower(...)`. Conservar escape de `%`, `_`, `\`.
- `LIMIT ? OFFSET ?` se convierte en `LIMIT $n OFFSET $n`; todos los demás `?` se numeran.
- `result.changes` se reemplaza por `result.rowCount`.
- `run`, `get`, `all` se reemplazan por `query`, `query + rows[0]`, `query + rows`.
- `DatabaseSync` se reemplaza por `Pool`; no ejecutar transacciones sobre conexiones `pool.query` entrelazadas; usar `pool.connect()`, `BEGIN`, `COMMIT`, `ROLLBACK`, `release`.
- Las consultas sí están parametrizadas, pero no se pueden reutilizar placeholders `?`; hay que renumerar.
- Validar `stack` JSON y `dueDate`, mantener owner scoping, CSRF, contraseñas, sesiones, rate limit store y tests.
- `version` se actualiza con `version = version + 1`; conservar `AND version = $n` y `RETURNING`.
- `updated_at` puede actualizarse en aplicación o trigger.
- El `orderBy` sigue siendo whitelist; nunca insertar `req.query.sort/order` en SQL.

## Adaptador

Crear un repositorio PostgreSQL que implemente la misma interfaz:

```js
list(ownerId, query)
findById(ownerId, id)
create(ownerId, data)
update(ownerId, id, patch, suppliedVersion)
remove(ownerId, id)
all(ownerId)
stats(ownerId)
```

Y equivalentes `UserRepository` + `SessionRepository`. No mezclar SQLite y PostgreSQL en la misma app sin migrar datos. `src/app.js` puede permanecer si el contrato se conserva.

## Migración de datos

1. Crear snapshot consistente de SQLite. Con WAL, usar herramienta de backup SQLite (`VACUUM INTO`) o `sqlite3 .backup`, no copiar solo el archivo principal.
2. Crear schema PostgreSQL y ejecutar migraciones versionadas.
3. Exportar usuarios, sesiones y proyectos. Si no se quiere conservar sesiones, forzar nuevo login.
4. Preservar `id`, `owner_id`, `created_at`, `updated_at`, `version` si el formato lo permite; IDs SQLite TEXT no son UUID válidos y deberán remapearse.
5. Convertir `''` `due_date` a `NULL`, `stack` TEXT JSON a `JSONB`, `dueDate` `YYYY-MM-DD`, y timestamps a `TIMESTAMPTZ`.
6. Importar con validación; no confiar en backups de clientes ni en `ownerId` enviado por usuarios.
7. Ejecutar tests unitarios + integración PostgreSQL + E2E; probar concurrencia dos `PATCH` con la misma `version`.
8. Comparar conteos por usuario/status/priority antes/después; backup y plan de rollback.
9. Deployar con migraciones antes de app; verificar health, login, CRUD, CSRF, aislamiento y backups.

## Otras mejoras de producción

- `express-rate-limit` con `rate-limit-redis` o store compartido.
- PostgreSQL `LISTEN/NOTIFY`, Redis pub/sub o websockets para sincronización real-time.
- Búsqueda `tsvector`/trigram si `ILIKE` no basta.
- Sesiones `rotation`, expiración inactiva, revocación, login history si el threat model lo exige.
- Email verification, password reset, MFA, roles, audit logs, export/delete account.
- Observabilidad sin registrar contraseñas, tokens, CSRF, datos privados ni stack traces al usuario.
