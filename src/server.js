import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

const { createApp } = await import("./app.js");
const { createDatabase } = await import("./db.js");
const { SessionRepository } = await import("./repository.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const databasePath = process.env.DATABASE_PATH || path.join(projectRoot, "data", "freelanceflow.sqlite");
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "0.0.0.0";
const production = process.env.NODE_ENV === "production";
const sessionDays = Number(process.env.SESSION_DAYS || 7);
const secureCookies = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === "true"
    : production;

const db = createDatabase(databasePath);
const sessionRepository = new SessionRepository(db);
sessionRepository.removeExpired();

const app = createApp({
    db,
    sessionDays,
    secureCookies,
    publicDir: path.join(projectRoot, "public"),
});

const cleanupTimer = setInterval(() => sessionRepository.removeExpired(), 60 * 60 * 1000);
cleanupTimer.unref();

const server = app.listen(port, host, () => {
    console.log(`FreelanceFlow listening on http://${host}:${port}`);
    console.log(`SQLite database: ${databasePath}`);
});

function shutdown(signal) {
    console.log(`\n${signal}: shutting down...`);
    clearInterval(cleanupTimer);
    server.close(() => {
        db.close();
        process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
