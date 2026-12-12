import { randomUUID } from "node:crypto";
import { ORDER_DIRECTIONS, SORT_FIELDS, todayISO } from "./validation.js";

function mapProject(row) {
    if (!row) return null;
    let stack = [];
    try {
        const parsed = JSON.parse(row.stack);
        if (Array.isArray(parsed)) stack = parsed.filter((item) => typeof item === "string");
    } catch {
        stack = [];
    }

    return {
        id: row.id,
        name: row.name,
        client: row.client,
        summary: row.summary,
        dueDate: row.due_date,
        status: row.status,
        priority: row.priority,
        stack,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        version: Number(row.version),
    };
}

function plusDays(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return todayISO(date);
}

function escapeLike(value) {
    return value.replace(/[\\%_]/g, "\\$&");
}

const SORT_SQL = Object.freeze({
    createdAt: "created_at",
    updatedAt: "updated_at",
    dueDate: "due_date",
    name: "lower(name)",
    priority: "priority",
    status: "status",
});

function orderBy(sort, order) {
    const safeSort = SORT_FIELDS.includes(sort) ? sort : "createdAt";
    const safeOrder = ORDER_DIRECTIONS.includes(order) ? order : "desc";

    if (safeSort === "dueDate") {
        return `CASE WHEN due_date = '' THEN 1 ELSE 0 END ASC, due_date ${safeOrder}`;
    }
    if (safeSort === "priority") {
        return `CASE priority WHEN 'alta' THEN 3 WHEN 'media' THEN 2 ELSE 1 END ${safeOrder}`;
    }
    return `${SORT_SQL[safeSort]} ${safeOrder}`;
}

export class ProjectRepository {
    constructor(db) {
        this.db = db;
    }

    list(ownerId, query = {}) {
        const search = String(query.search || "").trim().slice(0, 100);
        const status = query.status || "";
        const priority = query.priority || "";
        const page = query.page || 1;
        const limit = query.limit || 12;
        const sort = query.sort || "createdAt";
        const order = query.order || "desc";

        const conditions = ["owner_id = ?"];
        const params = [ownerId];

        if (search) {
            const pattern = `%${escapeLike(search.toLocaleLowerCase("es"))}%`;
            conditions.push(`(
                lower(name) LIKE ? ESCAPE '\\'
                OR lower(client) LIKE ? ESCAPE '\\'
            )`);
            params.push(pattern, pattern);
        }
        if (status) {
            conditions.push("status = ?");
            params.push(status);
        }
        if (priority) {
            conditions.push("priority = ?");
            params.push(priority);
        }

        const where = `WHERE ${conditions.join(" AND ")}`;
        const totalRow = this.db.prepare(`SELECT COUNT(*) AS total FROM projects ${where}`).get(...params);
        const total = Number(totalRow?.total || 0);
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const safePage = Math.min(page, totalPages);
        const offset = (safePage - 1) * limit;

        const rows = this.db.prepare(`
            SELECT * FROM projects
            ${where}
            ORDER BY ${orderBy(sort, order)}
            LIMIT ? OFFSET ?
        `).all(...params, limit, offset);

        return {
            items: rows.map(mapProject),
            pagination: {
                page: safePage,
                limit,
                total,
                totalPages,
                hasNext: safePage < totalPages,
                hasPrev: safePage > 1,
            },
        };
    }

    findById(ownerId, id) {
        return mapProject(this.db.prepare(
            "SELECT * FROM projects WHERE owner_id = ? AND id = ?"
        ).get(ownerId, id));
    }

    create(ownerId, data) {
        const id = randomUUID();
        const now = new Date().toISOString();

        this.db.prepare(`
            INSERT INTO projects (
                id, owner_id, name, client, summary, due_date, status,
                priority, stack, created_at, updated_at, version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `).run(
            id,
            ownerId,
            data.name,
            data.client || "",
            data.summary,
            data.dueDate || "",
            data.status || "pendiente",
            data.priority || "media",
            JSON.stringify(data.stack || []),
            now,
            now
        );

        return this.findById(ownerId, id);
    }

    update(ownerId, id, patch, suppliedVersion) {
        const current = this.findById(ownerId, id);
        if (!current) return { project: null, conflict: false, current: null };

        if (suppliedVersion !== undefined && suppliedVersion !== current.version) {
            return { project: null, conflict: true, current };
        }

        const merged = {
            name: patch.name ?? current.name,
            client: patch.client ?? current.client,
            summary: patch.summary ?? current.summary,
            dueDate: patch.dueDate ?? current.dueDate,
            status: patch.status ?? current.status,
            priority: patch.priority ?? current.priority,
            stack: patch.stack ?? current.stack,
        };

        if (Object.keys(patch).length === 0) {
            return { project: current, conflict: false, current };
        }

        const now = new Date().toISOString();
        const result = this.db.prepare(`
            UPDATE projects
            SET name = ?, client = ?, summary = ?, due_date = ?, status = ?,
                priority = ?, stack = ?, updated_at = ?, version = version + 1
            WHERE owner_id = ? AND id = ? AND version = ?
        `).run(
            merged.name,
            merged.client,
            merged.summary,
            merged.dueDate,
            merged.status,
            merged.priority,
            JSON.stringify(merged.stack),
            now,
            ownerId,
            id,
            current.version
        );

        if (Number(result.changes) === 0) {
            return { project: null, conflict: true, current: this.findById(ownerId, id) };
        }

        return { project: this.findById(ownerId, id), conflict: false, current };
    }

    remove(ownerId, id) {
        const result = this.db.prepare(
            "DELETE FROM projects WHERE owner_id = ? AND id = ?"
        ).run(ownerId, id);
        return Number(result.changes) > 0;
    }

    all(ownerId) {
        const rows = this.db.prepare(`
            SELECT * FROM projects
            WHERE owner_id = ?
            ORDER BY created_at ASC
        `).all(ownerId);
        return rows.map(mapProject);
    }

    stats(ownerId) {
        const today = todayISO();
        const soon = plusDays(7);
        const row = this.db.prepare(`
            SELECT
                COUNT(*) AS total,
                COALESCE(SUM(status = 'pendiente'), 0) AS pendiente,
                COALESCE(SUM(status = 'en-progreso'), 0) AS en_progreso,
                COALESCE(SUM(status = 'completado'), 0) AS completado,
                COALESCE(SUM(status != 'completado' AND due_date != '' AND due_date < ?), 0) AS overdue,
                COALESCE(SUM(status != 'completado' AND due_date >= ? AND due_date <= ?), 0) AS due_soon
            FROM projects
            WHERE owner_id = ?
        `).get(today, today, soon, ownerId);

        return {
            total: Number(row?.total || 0),
            pendiente: Number(row?.pendiente || 0),
            "en-progreso": Number(row?.en_progreso || 0),
            completado: Number(row?.completado || 0),
            overdue: Number(row?.overdue || 0),
            dueSoon: Number(row?.due_soon || 0),
        };
    }
}

export class UserRepository {
    constructor(db) {
        this.db = db;
    }

    findByEmail(email) {
        return this.db.prepare(
            "SELECT * FROM users WHERE email = ? COLLATE NOCASE"
        ).get(email) || null;
    }

    findById(id) {
        return this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) || null;
    }

    create({ id, email, passwordHash, createdAt }) {
        this.db.prepare(`
            INSERT INTO users (id, email, password_hash, created_at)
            VALUES (?, ?, ?, ?)
        `).run(id, email, passwordHash, createdAt);
        return this.findById(id);
    }
}

export class SessionRepository {
    constructor(db) {
        this.db = db;
    }

    create({ id, userId, csrfToken, createdAt, expiresAt }) {
        this.db.prepare(`
            INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?)
        `).run(id, userId, csrfToken, createdAt, expiresAt);
    }

    findByHashedId(id) {
        const row = this.db.prepare(`
            SELECT sessions.*, users.email
            FROM sessions
            JOIN users ON users.id = sessions.user_id
            WHERE sessions.id = ? AND sessions.expires_at > ?
        `).get(id, new Date().toISOString());
        if (!row) return null;

        return {
            id: row.id,
            userId: row.user_id,
            csrfToken: row.csrf_token,
            createdAt: row.created_at,
            expiresAt: row.expires_at,
            user: { id: row.user_id, email: row.email },
        };
    }

    removeByHashedId(id) {
        this.db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
    }

    removeExpired() {
        this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());
    }
}
