import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(__dirname, "schema.sql");

export function createDatabase(databasePath = ":memory:") {
    if (databasePath !== ":memory:") {
        fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
    }

    const db = new DatabaseSync(databasePath);
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA busy_timeout = 5000");

    if (databasePath !== ":memory:") {
        db.exec("PRAGMA journal_mode = WAL");
    }

    const schema = fs.readFileSync(schemaPath, "utf8");
    db.exec(schema);
    return db;
}

export function transaction(db, callback) {
    db.exec("BEGIN IMMEDIATE");
    try {
        const result = callback();
        db.exec("COMMIT");
        return result;
    } catch (error) {
        db.exec("ROLLBACK");
        throw error;
    }
}
