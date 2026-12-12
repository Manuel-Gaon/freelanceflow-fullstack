import { chromium } from "playwright";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const port = Number(process.env.E2E_PORT || 3101);
const baseUrl = `http://127.0.0.1:${port}`;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "freelanceflow-browser-"));
const databasePath = path.join(tempDir, "e2e.sqlite");

const child = spawn(process.execPath, ["src/server.js"], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATABASE_PATH: databasePath },
    stdio: ["ignore", "pipe", "pipe"],
});
let serverOutput = "";

function futureDate(days = 30) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}
child.stdout.on("data", (data) => serverOutput += data);
child.stderr.on("data", (data) => serverOutput += data);

let browser;
try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt++) {
        try {
            const response = await fetch(`${baseUrl}/api/health`);
            if (response.ok) { ready = true; break; }
        } catch { /* server starting */ }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, `Server did not start:\n${serverOutput}`);

    const launchOptions = { headless: true };
    if (process.env.BROWSER_EXECUTABLE_PATH) launchOptions.executablePath = process.env.BROWSER_EXECUTABLE_PATH;
    else launchOptions.channel = process.env.BROWSER_CHANNEL || "msedge";

    browser = await chromium.launch(launchOptions);
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    let injectionDialog = false;
    page.on("dialog", async (dialog) => {
        if (dialog.type() !== "confirm") {
            injectionDialog = true;
            await dialog.dismiss();
        }
    });

    await page.goto(baseUrl);
    await page.locator("#show-register").click();
    await page.locator("#register-email").fill("browser@example.com");
    await page.locator("#register-password").fill("segura-123");
    await page.locator("#register-password-confirm").fill("segura-123");
    await page.locator("#register-form button[type=submit]").click();
    await page.locator("#app-view").waitFor({ state: "visible" });

    const injectedName = `XSS <img src=x onerror=alert(1)>`;
    await page.locator("#project-name").fill(injectedName);
    await page.locator("#project-client").fill("ACME");
    await page.locator("#project-summary").fill("Prueba <script>alert(1)</script> segura");
    await page.locator("#project-due-date").fill("2000-01-01");
    await page.locator("#submit-project").click();
    await page.waitForFunction(() => document.getElementById("dueDate-error")?.textContent.includes("pasado"));
    assert.equal(await page.locator(".project-card").count(), 0);
    await page.locator("#project-due-date").fill(futureDate(30));
    await page.locator("#project-priority").selectOption("alta");
    await page.locator("#project-stack").fill("HTML, CSS, JavaScript");
    await page.locator("#submit-project").click();
    await page.waitForFunction(() => document.getElementById("form-message")?.textContent.includes("Proyecto creado."));

    let card = page.locator(".project-card").filter({ hasText: injectedName }).first();
    await card.waitFor();
    assert.equal(await card.locator("h3").textContent(), injectedName);
    assert.equal(await page.locator("img[src=x]").count(), 0);
    assert.equal(injectionDialog, false, "User content must not create injection dialogs");

    await page.locator("#search-projects").fill("XSS");
    await page.waitForTimeout(400);
    card = page.locator(".project-card").filter({ hasText: injectedName }).first();
    await card.waitFor();

    await card.locator("button[data-action=edit]").click();
    await page.locator("#project-name").fill("Sitio actualizado");
    await page.locator("#submit-project").click();
    await page.waitForFunction(() => document.getElementById("form-message")?.textContent.includes("Proyecto actualizado."));

    // Clear search before checking/deleting the renamed project.
    await page.locator("#clear-filters").click();
    await page.waitForTimeout(300);
    card = page.locator(".project-card").filter({ hasText: "Sitio actualizado" }).first();
    await card.waitFor();

    // The app uses window.confirm for delete; accept only this confirmation.
    page.once("dialog", async (dialog) => {
        assert.equal(dialog.type(), "confirm");
        await dialog.accept();
    });
    await card.locator("button[data-action=delete]").click();
    await page.waitForFunction(() => document.getElementById("form-message")?.textContent.includes("Proyecto eliminado."));
    assert.equal(await page.locator(".project-card").filter({ hasText: "Sitio actualizado" }).count(), 0);

    await page.locator("#logout").click();
    await page.locator("#auth-view").waitFor({ state: "visible" });
    assert.deepEqual(pageErrors, []);
    console.log("Playwright + Microsoft Edge: registro, XSS seguro, CRUD, búsqueda, filtros, logout: OK");
} finally {
    if (browser) await browser.close();
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
}
