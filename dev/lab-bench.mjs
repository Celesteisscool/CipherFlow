/* Headless benchmark for the verification lab ---------------------------------
 *   node dev/lab-bench.mjs
 *
 * Serves the built page, opens the lab in headless Chromium, runs every check, and reports
 * the wall time and the verdict counts. It does not modify the page or the plan. The
 * comparison baseline is the hand-timed serial run recorded before the worker pool:
 * 3:15.35 (195.35 s) on 2026-12-07. Override the port or URL with LAB_BENCH_PORT /
 * LAB_BENCH_URL, and the baseline with LAB_BENCH_BASELINE (seconds).
 *
 * Exit code is 1 when the run did not finish, when any check failed, or when the page
 * threw. Blocked rows (a browser without WebCrypto on this origin) are reported, not
 * failed.
 */
import fs from "node:fs";
import {spawn} from "node:child_process";
import {chromium} from "playwright";

const PORT = Number(process.env.LAB_BENCH_PORT || 8799);
const URL = process.env.LAB_BENCH_URL || `http://127.0.0.1:${PORT}/Advanced/index.html`;
const BASELINE = Number(process.env.LAB_BENCH_BASELINE || 195.35);
const RUN_TIMEOUT_MS = Number(process.env.LAB_BENCH_TIMEOUT_MS || 15 * 60 * 1000);
const PLAN = JSON.parse(fs.readFileSync("dev/testplan.json", "utf8"));

function seconds(value) {
    return Number(value).toFixed(2);
}
function labelFor(index) {
    if (index < PLAN.tests.length) {
        const test = PLAN.tests[index];
        return test.op || test.name || `#${index}`;
    }
    const roundtrip = index - PLAN.tests.length;
    if (roundtrip < (PLAN.roundtrips || []).length) {
        const pair = PLAN.roundtrips[roundtrip];
        return `${pair.encoder} → ${pair.decoder}`;
    }
    const text = roundtrip - (PLAN.roundtrips || []).length;
    return (PLAN.textRoundtrips || [])[text]?.label || `#${index}`;
}
function parseKey(key) {
    const at = String(key).lastIndexOf(":");
    return at < 0 ? {kind: String(key), index: -1} : {kind: key.slice(0, at), index: Number(key.slice(at + 1))};
}

async function waitForServer(url, timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        try {
            const res = await fetch(url);
            if (res.ok) return;
        } catch { /* not listening yet */ }
        if (Date.now() > deadline) throw new Error(`The dev server did not answer at ${url}.`);
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

async function main() {
    let server = null;
    if (!process.env.LAB_BENCH_URL) {
        server = spawn(process.execPath, ["dev/serve.mjs", String(PORT)], {
            cwd: process.cwd(),
            stdio: ["ignore", "ignore", "pipe"]
        });
        server.stderr.on("data", chunk => process.stderr.write(chunk));
        await waitForServer(URL);
    }

    const browser = await chromium.launch();
    let wallMs = 0;
    let workers = 0;
    let cores = 0;
    const pageErrors = [];
    try {
        const page = await browser.newPage();
        page.on("pageerror", error => pageErrors.push(String(error)));
        await page.goto(URL, {waitUntil: "domcontentloaded", timeout: 60000});
        await page.waitForFunction(() => window.__bootApp === true, null, {timeout: 60000});
        cores = await page.evaluate(() => Number(navigator.hardwareConcurrency) || 0);

        await page.click("#labOpenBtn");
        // The lab builds its rows only after assets/testplan.json arrives.
        await page.waitForFunction(
            () => document.querySelectorAll("#labList .test-row").length > 100,
            null,
            {timeout: 120000}
        );
        // A previous run in this browser must not be mistaken for this one.
        await page.evaluate(() => {
            localStorage.removeItem("cipherflow.lab.results.v1");
            localStorage.removeItem("cipherflow.lab.badge.v1");
        });
        if (await page.evaluate(() => !document.querySelector("#labClear")?.disabled)) {
            await page.click("#labClear");
        }

        const started = Date.now();
        // Time to the first finished check is the pool's startup cost: worker starts plus
        // the generated-module preload. It is recorded separately from the wall time.
        const firstResult = page.waitForFunction(() => {
            // A row wears its duration only once its check has actually finished.
            return [...document.querySelectorAll("#labList .test-time")].some(el => el.textContent.trim().length > 0);
        }, null, {timeout: RUN_TIMEOUT_MS, polling: 100}).then(() => Date.now() - started).catch(() => 0);
        await page.click("#labRun");
        await page.waitForFunction(() => {
            const run = document.querySelector("#labRun");
            return Boolean(run && (run.disabled || /Running/.test(run.textContent || "")));
        }, null, {timeout: 30000});
        await page.waitForFunction(() => {
            const run = document.querySelector("#labRun");
            return Boolean(run && !run.disabled && !/Running/.test(run.textContent || ""));
        }, null, {timeout: RUN_TIMEOUT_MS, polling: 250});
        wallMs = Date.now() - started;
        // saveLabResults() runs in the sweep's finally block, before the button re-enables.
        await page.waitForTimeout(250);
        workers = await page.evaluate(() => Number(document.querySelector("#labWorkers")?.dataset.workers || 0));

        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("cipherflow.lab.results.v1") || "null"));
        if (!saved || !Array.isArray(saved.items)) throw new Error("The run finished without saved results.");

        const counts = {};
        const perKind = {};
        for (const row of saved.items) {
            counts[row.s] = (counts[row.s] || 0) + 1;
            const {kind} = parseKey(row.k);
            perKind[kind] = (perKind[kind] || 0) + 1;
        }
        const executed = saved.items.filter(row => ["pass", "fail", "probe", "blocked"].includes(row.s)).length;
        const slowest = saved.items
            .filter(row => Number(row.d) > 0)
            .sort((a, b) => Number(b.d) - Number(a.d))
            .slice(0, 10)
            .map(row => ({check: labelFor(parseKey(row.k).index), key: row.k, ms: Number(row.d)}));

        const wallSeconds = wallMs / 1000;
        const firstResultMs = await firstResult;
        const totalCheckMs = Math.round(saved.items.reduce((sum, row) => sum + (Number(row.d) || 0), 0));
        const failures = saved.items
            .filter(row => row.s === "fail")
            .map(row => ({key: row.k, check: labelFor(parseKey(row.k).index), error: row.e}));
        const summary = {
            wallSeconds: Number(seconds(wallSeconds)),
            baselineSeconds: BASELINE,
            speedup: wallSeconds > 0 ? Number((BASELINE / wallSeconds).toFixed(2)) : null,
            cores,
            workers,
            firstResultMs: Math.round(firstResultMs),
            totalCheckMs,
            parallelEfficiency: wallSeconds > 0 && workers ? Number((totalCheckMs / 1000 / (wallSeconds * workers)).toFixed(2)) : null,
            totalRows: saved.items.length,
            executed,
            counts,
            perKind,
            checksPerSecond: wallSeconds > 0 ? Number((executed / wallSeconds).toFixed(1)) : null,
            slowest,
            failures,
            pageErrors
        };

        console.log(`\nLab benchmark — ${workers} worker${workers === 1 ? "" : "s"} on ${cores} logical cores`);
        console.log(`Wall:      ${seconds(wallSeconds)} s   (baseline ${seconds(BASELINE)} s, ${summary.speedup ?? "—"}×)`);
        console.log(`Startup:   ${(firstResultMs / 1000).toFixed(2)} s to first result · ${totalCheckMs} ms of check time`);
        console.log(`Executed:  ${executed} of ${saved.items.length} rows · ${summary.checksPerSecond ?? 0} checks/s`);
        console.log(`Verdicts:  ${Object.entries(counts).sort().map(([status, count]) => `${status} ${count}`).join(" · ")}`);
        console.log(`By kind:   ${Object.entries(perKind).sort().map(([kind, count]) => `${kind} ${count}`).join(" · ")}`);
        console.log("Slowest:");
        for (const row of slowest) console.log(`  ${String(row.ms).padStart(7)} ms  ${row.check}`);
        for (const row of failures) console.log(`  FAIL  ${row.check}  [${row.key}]\n        ${row.error}`);
        if (pageErrors.length) console.log(`Page errors: ${pageErrors.join(" | ")}`);
        console.log("\n" + JSON.stringify(summary, null, 2));

        const failed = Number(counts.fail || 0);
        if (failed || !executed || pageErrors.length) {
            console.error(`\nFAILED: ${failed} check(s) failed, ${executed} executed, ${pageErrors.length} page error(s).`);
            process.exitCode = 1;
        }
    } finally {
        await browser.close();
        if (server) {
            server.kill("SIGTERM");
        }
    }
}

main().catch(error => {
    console.error(`lab-bench: ${error && error.stack ? error.stack : error}`);
    process.exitCode = 1;
});
