import { randomBytes, scrypt, timingSafeEqual, createHash, randomUUID, randomBytes as bytes } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

// A syntactically valid dummy hash lets failed logins do the same expensive work.
export const DUMMY_PASSWORD_HASH =
    "scrypt$00000000000000000000000000000000$" + "0".repeat(KEY_LENGTH * 2);

export async function hashPassword(password) {
    const salt = randomBytes(SALT_LENGTH).toString("hex");
    const derived = await scryptAsync(password, salt, KEY_LENGTH);
    return `scrypt$${salt}$${Buffer.from(derived).toString("hex")}`;
}

export async function verifyPassword(password, storedHash) {
    if (typeof password !== "string" || typeof storedHash !== "string") return false;
    const [algorithm, salt, expectedHex] = storedHash.split("$");
    if (algorithm !== "scrypt" || !salt || !expectedHex || !/^[a-f0-9]+$/i.test(expectedHex)) return false;

    try {
        const expected = Buffer.from(expectedHex, "hex");
        if (expected.length !== KEY_LENGTH) return false;
        const actual = Buffer.from(await scryptAsync(password, salt, KEY_LENGTH));
        return actual.length === expected.length && timingSafeEqual(actual, expected);
    } catch {
        return false;
    }
}

export function sha256(value) {
    return createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytesLength = 32) {
    return bytes(bytesLength).toString("base64url");
}

export function safeEqual(left, right) {
    if (typeof left !== "string" || typeof right !== "string") return false;
    const a = Buffer.from(left);
    const b = Buffer.from(right);
    return a.length === b.length && timingSafeEqual(a, b);
}

export { randomUUID };
