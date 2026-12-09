/* Live smoke test for the steghide nodes --------------------------------------
 *   node dev/stego/live-test.mjs
 *   CIPHERFLOW_LIVE_BASE=http://127.0.0.1:8788 node dev/stego/live-test.mjs
 *
 * Downloads every steghide fixture from the deployed site, checks the bytes
 * against the committed copies, then imports the same File -> operation -> text
 * graph the local browser test uses and reads the payload from the real preview.
 * The page and every asset carry a cache-busting query so a stale GitHub Pages
 * edge cannot pass as a successful deployment. The site version must match
 * package.json; bump and publish before running it against a new release.
 */
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {testFixture} from "./browser-test.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const MANIFEST = path.join(ROOT, "dev/stego/fixtures/manifest.json");
const BASE = (process.env.CIPHERFLOW_LIVE_BASE || "https://celesteisscool.github.io/CipherFlow").replace(/\/+$/, "");
const CACHE_BUST = Date.now();
const BOOT_TIMEOUT = 120_000;

function liveUrl(relative) {
    return `${BASE}/${relative.replace(/^\/+/, "")}?live=${CACHE_BUST}`;
}

async function fetchFixture(relative) {
    const res = await fetch(liveUrl(relative), {cache: "no-store"});
    if (!res.ok) throw new Error(`${relative}: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}

async function main() {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
    const fixtures = manifest.fixtures.filter(fixture => fixture.operation === "Steghide Extract");
    if (!fixtures.length) throw new Error("No Steghide Extract fixtures in dev/stego/fixtures/manifest.json");
    const packageVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;

    const browser = await chromium.launch({headless: true}).catch(err => {
        throw new Error(`Could not launch Chromium. Run "npx playwright install chromium" first.\n${err.message}`);
    });
    const context = await browser.newContext({viewport: {width: 1440, height: 1000}, serviceWorkers: "block"});
    await context.addInitScript(() => {
        try { localStorage.setItem("cipherflow.tour.v1", "done"); } catch { /* storage disabled */ }
    });
    await context.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin === new URL(BASE).origin) url.searchParams.set("livecb", String(CACHE_BUST));
        await route.continue({url: url.toString()});
    });

    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on("pageerror", err => pageErrors.push(String(err)));
    page.on("console", message => {
        if (message.type() === "error") consoleErrors.push(message.text());
    });

    let failures = 0;
    try {
        await page.goto(liveUrl("Advanced/index.html"), {waitUntil: "domcontentloaded", timeout: BOOT_TIMEOUT});
        await page.waitForFunction(() => {
            const run = document.querySelector("#runBtn");
            return Boolean(window.__bootApp) && Boolean(run) && !run.disabled &&
                !document.querySelector("#boot");
        }, null, {timeout: BOOT_TIMEOUT});

        const liveVersion = await page.locator('meta[name="cipherflow-version"]').getAttribute("content");
        if (liveVersion !== packageVersion) {
            throw new Error(`live site reports ${liveVersion}, package.json has ${packageVersion}`);
        }
        console.log(`CipherFlow live test · ${BASE} · version ${liveVersion}`);
        console.log(`Checking ${fixtures.length} steghide fixtures`);

        for (const fixture of fixtures) {
            try {
                const carrier = await fetchFixture(`dev/stego/fixtures/${fixture.carrier}`);
                const localCarrier = fs.readFileSync(path.join(ROOT, "dev/stego/fixtures", fixture.carrier));
                if (!carrier.equals(localCarrier)) {
                    throw new Error("live carrier differs from the committed fixture");
                }
                const payload = await fetchFixture(`dev/stego/fixtures/${fixture.payload}`);
                const localPayload = fs.readFileSync(path.join(ROOT, "dev/stego/fixtures", fixture.payload));
                if (!payload.equals(localPayload)) {
                    throw new Error("live payload differs from the committed fixture");
                }

                const detail = await testFixture(page, fixture, carrier, payload);
                console.log(`ok    ${fixture.id} · ${detail}`);
            } catch (err) {
                failures++;
                console.error(`FAIL  ${fixture.id}\n      ${String(err.message || err).replace(/\n/g, "\n      ")}`);
            }
        }
    } finally {
        await browser.close().catch(() => {});
    }

    if (pageErrors.length) {
        failures += pageErrors.length;
        console.error(`FAIL  ${pageErrors.length} page error(s):\n      ${pageErrors.join("\n      ")}`);
    }
    if (consoleErrors.length) {
        failures += consoleErrors.length;
        console.error(`FAIL  ${consoleErrors.length} console error(s):\n      ${consoleErrors.join("\n      ")}`);
    }
    if (failures) {
        console.error(`\n${failures} live check(s) failed`);
        process.exit(1);
    }
    console.log(`\nall ${fixtures.length} live steghide fixtures passed`);
}

main().catch(err => {
    console.error(`FAIL  ${err.message || err}`);
    process.exit(1);
});
