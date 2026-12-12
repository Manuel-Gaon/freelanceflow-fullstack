import { randomToken, safeEqual, sha256 } from "./passwords.js";

export const SESSION_COOKIE_NAME = "freelanceflow.sid";
export const CSRF_COOKIE_NAME = "freelanceflow.csrf";
export const CSRF_HEADER_NAME = "x-csrf-token";

export function parseCookies(header = "") {
    const cookies = {};
    if (!header) return cookies;

    for (const part of header.split(";")) {
        const separator = part.indexOf("=");
        if (separator < 0) continue;
        const name = part.slice(0, separator).trim();
        const rawValue = part.slice(separator + 1).trim();
        if (!name) continue;
        try {
            cookies[name] = decodeURIComponent(rawValue);
        } catch {
            cookies[name] = rawValue;
        }
    }
    return cookies;
}

export function cookieMiddleware(req, _res, next) {
    req.cookies = parseCookies(req.headers.cookie || "");
    next();
}

function cookieOptions({ maxAgeMs, httpOnly = true, secure = false } = {}) {
    return {
        httpOnly,
        secure,
        sameSite: "lax",
        path: "/",
        ...(maxAgeMs ? { maxAge: maxAgeMs } : {}),
    };
}

export function sessionMiddleware(sessionRepository) {
    return (req, _res, next) => {
        req.session = null;
        req.user = null;

        const token = req.cookies?.[SESSION_COOKIE_NAME];
        if (token) {
            const session = sessionRepository.findByHashedId(sha256(token));
            if (session) {
                req.session = session;
                req.user = session.user;
            }
        }
        next();
    };
}

export function issueSession(sessionRepository, userId, { sessionDays = 7 } = {}) {
    const token = randomToken();
    const csrfToken = randomToken();
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + sessionDays * 24 * 60 * 60 * 1000);

    sessionRepository.create({
        id: sha256(token),
        userId,
        csrfToken,
        createdAt: createdAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
    });

    return { token, csrfToken, expiresAt };
}

export function setSessionCookies(res, session, { secure = false, sessionDays = 7 } = {}) {
    const maxAgeMs = sessionDays * 24 * 60 * 60 * 1000;
    res.cookie(SESSION_COOKIE_NAME, session.token, cookieOptions({ maxAgeMs, httpOnly: true, secure }));
    res.cookie(CSRF_COOKIE_NAME, session.csrfToken, cookieOptions({ maxAgeMs, httpOnly: false, secure }));
}

export function clearSessionCookies(res, { secure = false } = {}) {
    res.clearCookie(SESSION_COOKIE_NAME, cookieOptions({ secure, httpOnly: true }));
    res.clearCookie(CSRF_COOKIE_NAME, cookieOptions({ secure, httpOnly: false }));
}

export function requireAuth(req, res, next) {
    if (!req.user || !req.session) {
        return res.status(401).json({ error: { message: "Necesitas iniciar sesión." } });
    }
    return next();
}

export function requireCsrf(req, res, next) {
    if (!req.session) {
        return res.status(401).json({ error: { message: "Necesitas iniciar sesión." } });
    }

    const supplied = req.get(CSRF_HEADER_NAME) || "";
    if (!safeEqual(supplied, req.session.csrfToken)) {
        return res.status(403).json({ error: { message: "Token CSRF no válido. Recarga la página e inténtalo de nuevo." } });
    }
    return next();
}

export function requireCsrfToken(req, res, next) {
    if (!req.user || !req.session) return next();
    return requireCsrf(req, res, next);
}

export function rejectIfCsrfInvalid(req, res, next) {
    return requireCsrf(req, res, next);
}
