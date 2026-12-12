CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
    client TEXT NOT NULL DEFAULT '' CHECK(length(client) <= 100),
    summary TEXT NOT NULL CHECK(length(trim(summary)) BETWEEN 1 AND 600),
    due_date TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pendiente'
        CHECK(status IN ('pendiente', 'en-progreso', 'completado')),
    priority TEXT NOT NULL DEFAULT 'media'
        CHECK(priority IN ('baja', 'media', 'alta')),
    stack TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(stack)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1)
);

CREATE INDEX IF NOT EXISTS projects_owner_id_idx ON projects(owner_id);
CREATE INDEX IF NOT EXISTS projects_owner_status_idx ON projects(owner_id, status);
CREATE INDEX IF NOT EXISTS projects_owner_priority_idx ON projects(owner_id, priority);
CREATE INDEX IF NOT EXISTS projects_owner_due_date_idx ON projects(owner_id, due_date);
CREATE INDEX IF NOT EXISTS projects_owner_updated_at_idx ON projects(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS projects_owner_name_idx ON projects(owner_id, name);
