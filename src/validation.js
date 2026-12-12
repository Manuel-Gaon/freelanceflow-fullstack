export const STATUSES = ["pendiente", "en-progreso", "completado"];
export const PRIORITIES = ["baja", "media", "alta"];
export const SORT_FIELDS = [
    "createdAt",
    "updatedAt",
    "dueDate",
    "name",
    "priority",
    "status",
];
export const ORDER_DIRECTIONS = ["asc", "desc"];

export const LIMITS = Object.freeze({
    name: 100,
    client: 100,
    summary: 600,
    stack: 300,
    dueDate: 10,
    email: 254,
    passwordMin: 8,
    passwordMax: 200,
});

const PROJECT_FIELDS = [
    "name",
    "client",
    "summary",
    "dueDate",
    "status",
    "priority",
    "stack",
];

export class ValidationError extends Error {
    constructor(message = "Revisa los campos marcados.", details = {}) {
        super(message);
        this.name = "ValidationError";
        this.status = 400;
        this.details = details;
    }
}

export function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeEmail(value) {
    if (typeof value !== "string") return "";
    return value.trim().toLocaleLowerCase("es").slice(0, LIMITS.email + 1);
}

export function isValidEmail(value) {
    if (typeof value !== "string") return false;
    const email = value.trim().toLocaleLowerCase("es");
    return email.length <= LIMITS.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function validatePassword(value) {
    if (typeof value !== "string") return false;
    return value.length >= LIMITS.passwordMin && value.length <= LIMITS.passwordMax;
}

export function isValidDate(value) {
    if (typeof value !== "string") return false;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));

    return date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day;
}

/** Local calendar date in YYYY-MM-DD, matching <input type="date">. */
export function todayISO(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

/** Past calendar dates are rejected; today and future dates are allowed. */
export function isPastDate(value, today = todayISO()) {
    return typeof value === "string" && value < today;
}

export function parseStack(value, maxLength = LIMITS.stack) {
    if (value === undefined || value === null || value === "") return [];
    if (Array.isArray(value)) {
        if (value.some((item) => typeof item !== "string")) {
            throw new ValidationError("Revisa los campos marcados.", {
                stack: "Todas las tecnologías deben ser texto.",
            });
        }
        const parsed = value.map((item) => item.trim()).filter(Boolean);
        if (parsed.join(", ").length > maxLength) {
            throw new ValidationError("Revisa los campos marcados.", {
                stack: `El stack no puede superar ${maxLength} caracteres.`,
            });
        }
        return [...new Set(parsed)];
    }

    if (typeof value !== "string") {
        throw new ValidationError("Revisa los campos marcados.", {
            stack: "El stack debe ser texto o una lista de tecnologías.",
        });
    }

    if (value.length > maxLength) {
        throw new ValidationError("Revisa los campos marcados.", {
            stack: `El stack no puede superar ${maxLength} caracteres.`,
        });
    }

    return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
}

function validateStringField(errors, data, key, { required = false, maxLength }) {
    if (data[key] === undefined) return undefined;
    if (typeof data[key] !== "string") {
        errors[key] = "Introduce un texto válido.";
        return undefined;
    }

    const value = data[key].trim();
    if (required && !value) {
        errors[key] = key === "name" ? "El nombre es obligatorio." : "El resumen es obligatorio.";
    } else if (value.length > maxLength) {
        errors[key] = `No puede superar ${maxLength} caracteres.`;
    }
    return value;
}

/**
 * Validates and normalizes project fields. With partial=true only supplied fields are returned.
 */
export function validateProjectInput(input, { partial = false } = {}) {
    if (!isPlainObject(input)) {
        throw new ValidationError("El cuerpo debe ser un objeto JSON.");
    }

    const errors = {};
    const data = {};
    const has = (key) => Object.prototype.hasOwnProperty.call(input, key);

    if (!partial || has("name")) {
        if (input.name === undefined) {
            if (!partial) errors.name = "El nombre es obligatorio.";
        } else if (typeof input.name !== "string") {
            errors.name = "Introduce un texto válido.";
        } else {
            const name = input.name.trim();
            if (!name) errors.name = "El nombre es obligatorio.";
            else if (name.length > LIMITS.name) errors.name = `No puede superar ${LIMITS.name} caracteres.`;
            else data.name = name;
        }
    }

    if (!partial || has("client")) {
        if (input.client === undefined) {
            if (!partial) data.client = "";
        } else if (typeof input.client !== "string") {
            errors.client = "Introduce un texto válido.";
        } else {
            const client = input.client.trim();
            if (client.length > LIMITS.client) errors.client = `No puede superar ${LIMITS.client} caracteres.`;
            else data.client = client;
        }
    }

    if (!partial || has("summary")) {
        if (input.summary === undefined) {
            if (!partial) errors.summary = "El resumen es obligatorio.";
        } else if (typeof input.summary !== "string") {
            errors.summary = "Introduce un texto válido.";
        } else {
            const summary = input.summary.trim();
            if (!summary) errors.summary = "El resumen es obligatorio.";
            else if (summary.length > LIMITS.summary) errors.summary = `No puede superar ${LIMITS.summary} caracteres.`;
            else data.summary = summary;
        }
    }

    if (!partial || has("dueDate")) {
        if (input.dueDate === undefined) {
            if (!partial) data.dueDate = "";
        } else if (typeof input.dueDate !== "string") {
            errors.dueDate = "Introduce una fecha válida.";
        } else {
            const dueDate = input.dueDate;
            if (dueDate && !isValidDate(dueDate)) errors.dueDate = "Introduce una fecha válida.";
            else if (dueDate && isPastDate(dueDate)) errors.dueDate = "La fecha límite no puede estar en el pasado.";
            else data.dueDate = dueDate;
        }
    }

    if (!partial || has("status")) {
        if (input.status === undefined) {
            if (!partial) data.status = "pendiente";
        } else if (!STATUSES.includes(input.status)) {
            errors.status = "Selecciona un estado válido.";
        } else {
            data.status = input.status;
        }
    }

    if (!partial || has("priority")) {
        if (input.priority === undefined) {
            if (!partial) data.priority = "media";
        } else if (!PRIORITIES.includes(input.priority)) {
            errors.priority = "Selecciona una prioridad válida.";
        } else {
            data.priority = input.priority;
        }
    }

    if (!partial || has("stack")) {
        if (input.stack === undefined) {
            if (!partial) data.stack = [];
        } else {
            try {
                data.stack = parseStack(input.stack);
            } catch (error) {
                if (error instanceof ValidationError && error.details.stack) errors.stack = error.details.stack;
                else errors.stack = "El stack no es válido.";
            }
        }
    }

    if (Object.keys(errors).length > 0) throw new ValidationError(undefined, errors);

    // Never copy arbitrary fields such as ownerId, id, createdAt, updatedAt or version into SQL.
    return Object.fromEntries(Object.entries(data).filter(([key]) => PROJECT_FIELDS.includes(key)));
}

export function validateVersion(value) {
    if (value === undefined) return undefined;
    if (!Number.isInteger(value) || value < 1) {
        throw new ValidationError("Revisa los campos marcados.", {
            version: "La versión debe ser un entero positivo.",
        });
    }
    return value;
}

export function parsePositiveInteger(value, { name, defaultValue, max }) {
    if (value === undefined || value === "") return defaultValue;
    const raw = String(value);
    if (!/^\d+$/.test(raw)) throw new ValidationError(`${name} no es válido.`);
    const parsed = Number(raw);
    if (parsed < 1 || parsed > max) {
        throw new ValidationError(`${name} debe estar entre 1 y ${max}.`);
    }
    return parsed;
}
