import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/db.js";

const PASSWORD = "segura-123";

async function startServer() {
    const db = createDatabase(":memory:");
    const app = createApp({ db, rateLimiting: false });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    return {
        baseUrl,
        db,
        async close() {
            await new Promise((resolve) => server.close(resolve));
            db.close();
        },
    };
}

function cookieNameValue(setCookie) {
    return setCookie.split(";")[0];
}

function storeCookies(response, jar) {
    const setCookies = typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [response.headers.get("set-cookie")].filter(Boolean);

    for (const header of setCookies) {
        const [nameValue] = header.split(";");
        const separator = nameValue.indexOf("=");
        if (separator > -1) jar.set(nameValue.slice(0, separator), nameValue.slice(separator + 1));
    }
}

async function request(baseUrl, jar, method, path, body, { rawBody = null, headers = {}, csrf = true } = {}) {
    const requestHeaders = { ...headers };
    const hasBody = rawBody !== null || body !== undefined;
    if (hasBody && !requestHeaders["Content-Type"]) requestHeaders["Content-Type"] = "application/json";

    if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrf) {
        let csrfToken = jar.get("freelanceflow.csrf") || "";
        try { csrfToken = decodeURIComponent(csrfToken); } catch { /* send raw */ }
        if (csrfToken) requestHeaders["X-CSRF-Token"] = csrfToken;
    }

    const cookie = [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
    if (cookie) requestHeaders.Cookie = cookie;

    const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: requestHeaders,
        body: rawBody !== null ? rawBody : body === undefined ? undefined : JSON.stringify(body),
    });
    storeCookies(response, jar);

    let payload = null;
    if (response.status !== 204) payload = await response.json().catch(() => null);
    return { response, payload };
}

async function register(baseUrl, jar, email = "usuario@example.com") {
    const result = await request(baseUrl, jar, "POST", "/api/auth/register", { email, password: PASSWORD });
    assert.equal(result.response.status, 201, JSON.stringify(result.payload));
    return result.payload;
}

function futureDate(days = 30) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function project(overrides = {}) {
    return {
        name: "Sitio web",
        client: "ACME",
        summary: "Rediseño y desarrollo del sitio",
        dueDate: futureDate(),
        status: "pendiente",
        priority: "alta",
        stack: ["HTML", "CSS", "JavaScript"],
        ...overrides,
    };
}

test("health check y API 404", async (t) => {
    const server = await startServer();
    t.after(server.close);
    const jar = new Map();

    const health = await request(server.baseUrl, jar, "GET", "/api/health");
    assert.equal(health.response.status, 200);
    assert.deepEqual(health.payload, { ok: true });

    const missing = await request(server.baseUrl, jar, "GET", "/api/no-existe");
    assert.equal(missing.response.status, 404);
});

test("registro, sesión, login, logout y CSRF", async (t) => {
    const server = await startServer();
    t.after(server.close);
    const jar = new Map();

    const unauthenticated = await request(server.baseUrl, new Map(), "GET", "/api/projects");
    assert.equal(unauthenticated.response.status, 401);

    const payload = await register(server.baseUrl, jar);
    assert.equal(payload.user.email, "usuario@example.com");
    assert.ok(payload.csrfToken);
    assert.ok(jar.has("freelanceflow.sid"));
    assert.ok(jar.has("freelanceflow.csrf"));
    assert.ok(!jar.get("freelanceflow.sid").includes("usuario@example.com"));

    const me = await request(server.baseUrl, jar, "GET", "/api/auth/me");
    assert.equal(me.response.status, 200);
    assert.equal(me.payload.user.email, "usuario@example.com");

    const duplicate = await request(server.baseUrl, new Map(), "POST", "/api/auth/register", {
        email: "usuario@example.com", password: PASSWORD,
    });
    assert.equal(duplicate.response.status, 409);

    const badLogin = await request(server.baseUrl, new Map(), "POST", "/api/auth/login", {
        email: "usuario@example.com", password: "incorrecta",
    });
    assert.equal(badLogin.response.status, 401);

    const loginJar = new Map();
    const login = await request(server.baseUrl, loginJar, "POST", "/api/auth/login", {
        email: "USUARIO@example.com", password: PASSWORD,
    });
    assert.equal(login.response.status, 200);

    // Missing CSRF is rejected even with a valid session.
    const noCsrfResponse = await fetch(`${server.baseUrl}/api/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: `freelanceflow.sid=${loginJar.get("freelanceflow.sid")}` },
        body: JSON.stringify(project()),
    });
    assert.equal(noCsrfResponse.status, 403);

    const wrongCsrf = await request(server.baseUrl, loginJar, "POST", "/api/projects", project(), { csrf: false, headers: { "X-CSRF-Token": "incorrecto" } });
    assert.equal(wrongCsrf.response.status, 403);

    const logout = await request(server.baseUrl, loginJar, "POST", "/api/auth/logout");
    assert.equal(logout.response.status, 204);
    const afterLogout = await request(server.baseUrl, loginJar, "GET", "/api/auth/me");
    assert.equal(afterLogout.response.status, 401);
});

test("validación de registro no acepta correos ni contraseñas inválidos", async (t) => {
    const server = await startServer();
    t.after(server.close);
    const jar = new Map();

    for (const body of [
        { email: "nope", password: PASSWORD },
        { email: "a@b.co", password: "corta" },
        { email: "a@b.co", password: "x".repeat(201) },
        { email: "a@b.co", password: PASSWORD, extra: true },
    ]) {
        const result = await request(server.baseUrl, jar, "POST", "/api/auth/register", body);
        if (body.extra) {
            // Unknown fields are not a validation requirement; valid credentials still register.
            assert.equal(result.response.status, 201);
        } else {
            assert.equal(result.response.status, 400);
            assert.ok(result.payload.error.details);
        }
    }
});

test("CRUD completo, propiedad, XSS seguro, inyección SQL y datos no editables", async (t) => {
    const server = await startServer();
    t.after(server.close);
    const owner = new Map();
    const intruder = new Map();
    await register(server.baseUrl, owner, "owner@example.com");
    await register(server.baseUrl, intruder, "intruder@example.com");

    const invalid = await request(server.baseUrl, owner, "POST", "/api/projects", { name: "", summary: "" });
    assert.equal(invalid.response.status, 400);
    assert.ok(invalid.payload.error.details.name);
    assert.ok(invalid.payload.error.details.summary);

    const invalidDate = await request(server.baseUrl, owner, "POST", "/api/projects", project({ dueDate: "2024-02-30" }));
    assert.equal(invalidDate.response.status, 400);
    assert.ok(invalidDate.payload.error.details.dueDate);

    const pastDate = await request(server.baseUrl, owner, "POST", "/api/projects", project({ dueDate: "2000-01-01" }));
    assert.equal(pastDate.response.status, 400);
    assert.ok(pastDate.payload.error.details.dueDate);
    assert.match(pastDate.payload.error.details.dueDate, /pasado/);

    const xssPayload = "<img src=x onerror=alert(1)><script>alert(1)</script>";
    const sqlPayload = "x'); DROP TABLE projects; --";
    const create = await request(server.baseUrl, owner, "POST", "/api/projects", project({
        name: xssPayload,
        summary: sqlPayload,
        stack: [xssPayload, "HTML"],
        ownerId: intruder.get("freelanceflow.sid"),
        id: "attacker-id",
        createdAt: "1900-01-01T00:00:00.000Z",
        version: 999,
    }));
    assert.equal(create.response.status, 201, JSON.stringify(create.payload));
    const created = create.payload.project;
    assert.equal(created.name, xssPayload);
    assert.equal(created.summary, sqlPayload);
    assert.notEqual(created.id, "attacker-id");
    assert.notEqual(created.createdAt, "1900-01-01T00:00:00.000Z");
    assert.equal(created.version, 1);
    assert.equal(created.stack[0], xssPayload);

    const ownerList = await request(server.baseUrl, owner, "GET", "/api/projects");
    assert.equal(ownerList.payload.pagination.total, 1);
    const intruderList = await request(server.baseUrl, intruder, "GET", "/api/projects");
    assert.equal(intruderList.payload.pagination.total, 0);

    const intruderRead = await request(server.baseUrl, intruder, "GET", `/api/projects/${created.id}`);
    assert.equal(intruderRead.response.status, 404);
    const intruderPatch = await request(server.baseUrl, intruder, "PATCH", `/api/projects/${created.id}`, { name: "Robado", version: 1 });
    assert.equal(intruderPatch.response.status, 404);
    const intruderDelete = await request(server.baseUrl, intruder, "DELETE", `/api/projects/${created.id}`);
    assert.equal(intruderDelete.response.status, 404);

    const pastPatch = await request(server.baseUrl, owner, "PATCH", `/api/projects/${created.id}`, { dueDate: "2000-01-01", version: 1 });
    assert.equal(pastPatch.response.status, 400);
    assert.ok(pastPatch.payload.error.details.dueDate);

    const patch = await request(server.baseUrl, owner, "PATCH", `/api/projects/${created.id}`, {
        name: "Sitio actualizado",
        client: "",
        dueDate: "",
        stack: [],
        status: "en-progreso",
        version: 1,
    });
    assert.equal(patch.response.status, 200, JSON.stringify(patch.payload));
    assert.equal(patch.payload.project.name, "Sitio actualizado");
    assert.equal(patch.payload.project.client, "");
    assert.equal(patch.payload.project.dueDate, "");
    assert.deepEqual(patch.payload.project.stack, []);
    assert.equal(patch.payload.project.version, 2);
    assert.ok(patch.payload.project.updatedAt >= created.updatedAt);

    const stale = await request(server.baseUrl, owner, "PATCH", `/api/projects/${created.id}`, { name: "Conflicto", version: 1 });
    assert.equal(stale.response.status, 409);
    assert.equal(stale.payload.current.version, 2);

    const current = await request(server.baseUrl, owner, "GET", `/api/projects/${created.id}`);
    assert.equal(current.payload.project.name, "Sitio actualizado");

    // Tables remain intact after SQL-looking user data.
    assert.doesNotThrow(() => server.db.prepare("SELECT COUNT(*) FROM projects").get());

    const remove = await request(server.baseUrl, owner, "DELETE", `/api/projects/${created.id}`);
    assert.equal(remove.response.status, 204);
    const removed = await request(server.baseUrl, owner, "GET", `/api/projects/${created.id}`);
    assert.equal(removed.response.status, 404);
});

test("búsqueda, filtros, ordenación, paginación, dashboard, exportación e importación", async (t) => {
    const server = await startServer();
    t.after(server.close);
    const jar = new Map();
    await register(server.baseUrl, jar);

    const fixtures = [
        project({ name: "Web ACME", client: "ACME", status: "pendiente", priority: "alta", dueDate: futureDate(5) }),
        project({ name: "Web Beta", client: "Beta", status: "en-progreso", priority: "media", dueDate: futureDate(1) }),
        project({ name: "API ACME", client: "ACME", status: "completado", priority: "baja", dueDate: "" }),
        project({ name: "Móvil", client: "Gamma", status: "pendiente", priority: "alta", dueDate: futureDate(10) }),
    ];
    for (const item of fixtures) {
        const result = await request(server.baseUrl, jar, "POST", "/api/projects", item);
        assert.equal(result.response.status, 201, JSON.stringify(result.payload));
    }

    const search = await request(server.baseUrl, jar, "GET", `/api/projects?search=${encodeURIComponent("acme")}`);
    assert.equal(search.payload.pagination.total, 2);
    assert.ok(search.payload.items.every((item) => `${item.name} ${item.client}`.toLocaleLowerCase("es").includes("acme")));

    const injectionSearch = await request(server.baseUrl, jar, "GET", `/api/projects?search=${encodeURIComponent("' OR 1=1 --")}`);
    assert.equal(injectionSearch.payload.pagination.total, 0);

    const wildcardSearch = await request(server.baseUrl, jar, "GET", `/api/projects?search=${encodeURIComponent("%")}`);
    assert.equal(wildcardSearch.payload.pagination.total, 0);

    const filtered = await request(server.baseUrl, jar, "GET", "/api/projects?status=pendiente&priority=alta");
    assert.equal(filtered.payload.pagination.total, 2);
    assert.ok(filtered.payload.items.every((item) => item.status === "pendiente" && item.priority === "alta"));

    const sorted = await request(server.baseUrl, jar, "GET", "/api/projects?sort=name&order=asc&limit=100");
    const names = sorted.payload.items.map((item) => item.name);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));

    const dueSorted = await request(server.baseUrl, jar, "GET", "/api/projects?sort=dueDate&order=asc&limit=100");
    const dueItems = dueSorted.payload.items;
    const firstEmpty = dueItems.findIndex((item) => !item.dueDate);
    if (firstEmpty !== -1) assert.ok(dueItems.slice(firstEmpty).every((item) => !item.dueDate));

    const page1 = await request(server.baseUrl, jar, "GET", "/api/projects?page=1&limit=3&sort=name&order=asc");
    assert.equal(page1.payload.items.length, 3);
    assert.equal(page1.payload.pagination.total, 4);
    assert.equal(page1.payload.pagination.totalPages, 2);
    assert.equal(page1.payload.pagination.hasNext, true);
    const page2 = await request(server.baseUrl, jar, "GET", "/api/projects?page=2&limit=3&sort=name&order=asc");
    assert.equal(page2.payload.items.length, 1);
    assert.equal(page2.payload.pagination.hasPrev, true);

    const invalidQuery = await request(server.baseUrl, jar, "GET", "/api/projects?status=inventado");
    assert.equal(invalidQuery.response.status, 400);
    const invalidLimit = await request(server.baseUrl, jar, "GET", "/api/projects?limit=101");
    assert.equal(invalidLimit.response.status, 400);

    const stats = await request(server.baseUrl, jar, "GET", "/api/projects/stats");
    assert.equal(stats.payload.total, 4);
    assert.equal(stats.payload.pendiente, 2);
    assert.equal(stats.payload["en-progreso"], 1);
    assert.equal(stats.payload.completado, 1);

    const exported = await request(server.baseUrl, jar, "GET", "/api/projects/export");
    assert.equal(exported.payload.version, 1);
    assert.equal(exported.payload.projects.length, 4);

    const imported = await request(server.baseUrl, jar, "POST", "/api/projects/import", {
        projects: [
            // Original FreelanceFlow backups can contain ids, timestamps, ownership and version; only project fields are imported.
            { id: "old", createdAt: "old", updatedAt: "old", ownerId: "someone", version: 100, ...fixtures[0], name: "Importado" },
            { name: "", summary: "No válido" },
        ],
    });
    assert.equal(imported.response.status, 201, JSON.stringify(imported.payload));
    assert.equal(imported.payload.created, 1);
    assert.equal(imported.payload.skipped.length, 1);

    const afterImport = await request(server.baseUrl, jar, "GET", "/api/projects/stats");
    assert.equal(afterImport.payload.total, 5);
});

test("rechaza JSON malformado y payloads inválidos sin afectar datos", async (t) => {
    const server = await startServer();
    t.after(server.close);
    const jar = new Map();
    await register(server.baseUrl, jar);

    let csrfToken = decodeURIComponent(jar.get("freelanceflow.csrf") || "");
    const sessionCookie = jar.get("freelanceflow.sid");
    const malformed = await fetch(`${server.baseUrl}/api/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: `freelanceflow.sid=${sessionCookie}; freelanceflow.csrf=${jar.get("freelanceflow.csrf")}`, "X-CSRF-Token": csrfToken },
        body: "{nope",
    });
    assert.equal(malformed.status, 400);
    await malformed.json();

    const before = await request(server.baseUrl, jar, "GET", "/api/projects/stats");
    const invalidPayloads = [
        null,
        [],
        { name: "X", summary: "Y", stack: ["HTML", 1] },
        { name: "X", summary: "Y", dueDate: 123 },
        { name: "X".repeat(101), summary: "Y" },
    ];
    for (const payload of invalidPayloads) {
        const result = await request(server.baseUrl, jar, "POST", "/api/projects", payload);
        assert.equal(result.response.status, 400);
    }
    const after = await request(server.baseUrl, jar, "GET", "/api/projects/stats");
    assert.equal(after.payload.total, before.payload.total);
});

test("SQLite persiste datos entre reaperturas del mismo archivo", async (t) => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "freelanceflow-test-"));
    const databasePath = path.join(tempDir, "test.sqlite");
    t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

    let db = createDatabase(databasePath);
    db.prepare(`
        INSERT INTO users (id, email, password_hash, created_at)
        VALUES ('user', 'persist@example.com', 'not-used', ?)
    `).run(new Date().toISOString());
    db.prepare(`
        INSERT INTO projects (id, owner_id, name, summary, created_at, updated_at)
        VALUES ('project', 'user', 'Persistente', 'Sobrevive reinicios', ?, ?)
    `).run(new Date().toISOString(), new Date().toISOString());
    db.close();

    db = createDatabase(databasePath);
    const row = db.prepare("SELECT name, summary FROM projects WHERE id = 'project'").get();
    assert.deepEqual({ ...row }, { name: "Persistente", summary: "Sobrevive reinicios" });
    db.close();
});
