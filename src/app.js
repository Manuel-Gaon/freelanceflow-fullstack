import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { randomUUID } from "node:crypto";

import {
    CSRF_COOKIE_NAME,
    clearSessionCookies,
    cookieMiddleware,
    issueSession,
    requireAuth,
    requireCsrf,
    sessionMiddleware,
    setSessionCookies,
} from "./auth.js";
import {
    hashPassword,
    verifyPassword,
    DUMMY_PASSWORD_HASH,
} from "./passwords.js";
import {
    ProjectRepository,
    SessionRepository,
    UserRepository,
} from "./repository.js";
import {
    isValidEmail,
    normalizeEmail,
    ORDER_DIRECTIONS,
    parsePositiveInteger,
    PRIORITIES,
    SORT_FIELDS,
    STATUSES,
    validatePassword,
    validateProjectInput,
    validateVersion,
    ValidationError,
} from "./validation.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultPublicDir = path.resolve(__dirname, "..", "public");

function publicUser(user) {
    return { id: user.id, email: user.email };
}

function validationError(details, message = "Revisa los campos marcados.") {
    return new ValidationError(message, details);
}

function requireProjectPayload(body) {
    return validateProjectInput(body || {}, { partial: false });
}

function parseProjectQuery(req) {
    const status = req.query.status ? String(req.query.status) : "";
    const priority = req.query.priority ? String(req.query.priority) : "";
    const sort = req.query.sort ? String(req.query.sort) : "createdAt";
    const order = req.query.order ? String(req.query.order) : "desc";

    if (status && !STATUSES.includes(status)) throw new ValidationError("Estado no válido.");
    if (priority && !PRIORITIES.includes(priority)) throw new ValidationError("Prioridad no válida.");
    if (!SORT_FIELDS.includes(sort)) throw new ValidationError("Campo de ordenación no válido.");
    if (!ORDER_DIRECTIONS.includes(order)) throw new ValidationError("Dirección de ordenación no válida.");

    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";

    return {
        search,
        status,
        priority,
        sort,
        order,
        page: parsePositiveInteger(req.query.page, { name: "page", defaultValue: 1, max: 1_000_000 }),
        limit: parsePositiveInteger(req.query.limit, { name: "limit", defaultValue: 12, max: 100 }),
    };
}

function isUniqueConstraintError(error) {
    return error?.code === "ERR_SQLITE_ERROR" && /UNIQUE constraint failed/i.test(error.message);
}

function asyncHandler(handler) {
    return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function createApp({
    db,
    publicDir = defaultPublicDir,
    sessionDays = 7,
    secureCookies = false,
    rateLimiting = true,
} = {}) {
    if (!db) throw new Error("createApp requires a database.");

    const projectRepository = new ProjectRepository(db);
    const userRepository = new UserRepository(db);
    const sessionRepository = new SessionRepository(db);

    const app = express();
    app.disable("x-powered-by");
    app.set("trust proxy", 1);

    app.use(helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                baseUri: ["'self'"],
                connectSrc: ["'self'"],
                fontSrc: ["'self'"],
                formAction: ["'self'"],
                frameAncestors: ["'none'"],
                imgSrc: ["'self'", "data:"],
                objectSrc: ["'none'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'"],
                upgradeInsecureRequests: secureCookies ? [] : null,
            },
        },
        crossOriginEmbedderPolicy: false,
    }));
    app.use((_req, res, next) => {
        res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
        next();
    });
    app.use(express.json({ limit: "100kb", strict: true }));
    app.use(cookieMiddleware);
    app.use(sessionMiddleware(sessionRepository));

    const authLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 30,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: { message: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." } },
    });
    const apiLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 300,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: { message: "Demasiadas solicitudes. Espera unos minutos e inténtalo de nuevo." } },
    });

    if (rateLimiting) {
        app.use("/api/auth/login", authLimiter);
        app.use("/api/auth/register", authLimiter);
        app.use("/api", apiLimiter);
    }

    app.get("/api/health", (_req, res) => {
        db.prepare("SELECT 1 AS ok").get();
        res.json({ ok: true });
    });

    app.post("/api/auth/register", asyncHandler(async (req, res) => {
        const body = req.body || {};
        const email = normalizeEmail(body.email);
        const password = typeof body.password === "string" ? body.password : "";
        const errors = {};

        if (!isValidEmail(email)) errors.email = "Introduce un correo electrónico válido.";
        if (!validatePassword(password)) {
            errors.password = "La contraseña debe tener entre 8 y 200 caracteres.";
        }
        if (Object.keys(errors).length > 0) throw validationError(errors);

        if (userRepository.findByEmail(email)) {
            throw Object.assign(new Error("Ya existe una cuenta con ese correo."), { status: 409 });
        }

        const passwordHash = await hashPassword(password);
        const user = { id: randomUUID(), email, passwordHash, createdAt: new Date().toISOString() };

        try {
            userRepository.create({
                id: user.id,
                email: user.email,
                passwordHash: user.passwordHash,
                createdAt: user.createdAt,
            });
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw Object.assign(new Error("Ya existe una cuenta con ese correo."), { status: 409 });
            }
            throw error;
        }

        const session = issueSession(sessionRepository, user.id, { sessionDays });
        setSessionCookies(res, session, { secure: secureCookies, sessionDays });
        res.status(201).json({ user: publicUser(user), csrfToken: session.csrfToken });
    }));

    app.post("/api/auth/login", asyncHandler(async (req, res) => {
        const body = req.body || {};
        const email = normalizeEmail(body.email);
        const password = typeof body.password === "string" ? body.password : "";
        const user = email ? userRepository.findByEmail(email) : null;
        const validPassword = await verifyPassword(password, user?.password_hash || DUMMY_PASSWORD_HASH);

        if (!user || !validPassword) {
            throw Object.assign(new Error("Correo o contraseña incorrectos."), { status: 401 });
        }

        const session = issueSession(sessionRepository, user.id, { sessionDays });
        setSessionCookies(res, session, { secure: secureCookies, sessionDays });
        res.json({ user: publicUser(user), csrfToken: session.csrfToken });
    }));

    app.get("/api/auth/me", requireAuth, (req, res) => {
        res.json({ user: publicUser(req.user) });
    });

    app.get("/api/auth/csrf", requireAuth, (req, res) => {
        res.cookie(CSRF_COOKIE_NAME, req.session.csrfToken, {
            httpOnly: false,
            secure: secureCookies,
            sameSite: "lax",
            path: "/",
        });
        res.json({ csrfToken: req.session.csrfToken });
    });

    app.post("/api/auth/logout", requireAuth, requireCsrf, (req, res) => {
        sessionRepository.removeByHashedId(req.session.id);
        clearSessionCookies(res, { secure: secureCookies });
        res.status(204).end();
    });

    const projects = express.Router();
    projects.use(requireAuth);

    projects.get("/", (req, res) => {
        const query = parseProjectQuery(req);
        res.json(projectRepository.list(req.user.id, query));
    });

    projects.get("/stats", (req, res) => {
        res.json(projectRepository.stats(req.user.id));
    });

    projects.get("/export", (req, res) => {
        res.json({
            version: 1,
            exportedAt: new Date().toISOString(),
            projects: projectRepository.all(req.user.id),
        });
    });

    projects.post("/import", requireCsrf, asyncHandler(async (req, res) => {
        const incoming = Array.isArray(req.body) ? req.body : req.body?.projects;
        if (!Array.isArray(incoming)) {
            throw validationError({}, "El archivo debe contener un array o un objeto con una lista `projects`.");
        }
        if (incoming.length > 100) throw validationError({}, "Puedes importar un máximo de 100 proyectos por vez.");

        const created = [];
        const skipped = [];

        for (let index = 0; index < incoming.length; index++) {
            try {
                const data = validateProjectInput(incoming[index], { partial: false });
                created.push(projectRepository.create(req.user.id, data));
            } catch (error) {
                if (error instanceof ValidationError) {
                    skipped.push({ index, message: error.message, details: error.details });
                } else {
                    throw error;
                }
            }
        }

        res.status(201).json({ created: created.length, skipped, projects: created });
    }));

    projects.post("/", requireCsrf, (req, res) => {
        const data = requireProjectPayload(req.body);
        const project = projectRepository.create(req.user.id, data);
        res.status(201).json({ project });
    });

    projects.get("/:id", (req, res) => {
        const project = projectRepository.findById(req.user.id, req.params.id);
        if (!project) return res.status(404).json({ error: { message: "Proyecto no encontrado." } });
        return res.json({ project });
    });

    projects.patch("/:id", requireCsrf, (req, res) => {
        const body = req.body || {};
        const suppliedVersion = validateVersion(body.version);
        const { version: _version, ...projectFields } = body;
        const patch = validateProjectInput(projectFields, { partial: true });
        const result = projectRepository.update(req.user.id, req.params.id, patch, suppliedVersion);

        if (!result.project && !result.conflict) {
            return res.status(404).json({ error: { message: "Proyecto no encontrado." } });
        }
        if (result.conflict) {
            return res.status(409).json({
                error: { message: "El proyecto ha cambiado en otra sesión. Recarga antes de guardar." },
                current: result.current,
            });
        }
        return res.json({ project: result.project });
    });

    projects.delete("/:id", requireCsrf, (req, res) => {
        const removed = projectRepository.remove(req.user.id, req.params.id);
        if (!removed) return res.status(404).json({ error: { message: "Proyecto no encontrado." } });
        return res.status(204).end();
    });

    app.use("/api/projects", projects);

    app.use("/api", (_req, res) => {
        res.status(404).json({ error: { message: "Ruta API no encontrada." } });
    });

    app.use(express.static(publicDir, { etag: true, maxAge: 0 }));

    app.use((req, res, next) => {
        if (req.method === "GET" && !req.path.startsWith("/api")) {
            return res.sendFile(path.join(publicDir, "index.html"));
        }
        return next();
    });

    app.use((_req, res) => {
        res.status(404).json({ error: { message: "No encontrado." } });
    });

    app.use((error, _req, res, _next) => {
        const status = Number(error.status || error.statusCode || 500);
        const safeStatus = status >= 400 && status < 600 ? status : 500;

        if (error instanceof ValidationError || error.type === "entity.parse.failed" || error.type === "entity.too.large") {
            const message = error.type === "entity.too.large"
                ? "El contenido es demasiado grande."
                : error.message || "Revisa los campos marcados.";
            return res.status(error.type ? 400 : safeStatus).json({
                error: {
                    message,
                    details: error.details || {},
                },
            });
        }

        if (safeStatus < 500) {
            return res.status(safeStatus).json({ error: { message: error.message || "Solicitud no válida." } });
        }

        console.error(error);
        return res.status(500).json({ error: { message: "Ha ocurrido un error interno. Inténtalo de nuevo." } });
    });

    return app;
}
