import fs from "node:fs";
import path from "node:path";
import {MODULE_NAME, renderModule} from "./dcode/payload.mjs";
import {MODULE_NAME as STEGO_MODULE_NAME, renderModule as renderStegoModule} from "./stego/payload.mjs";
import {glyphDataBundle, spriteStats} from "./symbols/index.mjs";

const ROOT = process.cwd();
// The node editor is its own page under Advanced/; the root index.html is the Simple page,
// written further below. Both sit beside the shared assets/ folder.
const EDITOR_DIR = path.join(ROOT, "Advanced");
const OUT = path.join(EDITOR_DIR, "index.html");
// The release number lives in package.json and is written into the page here: the sidebar
// brand and the Settings footer show it, and <meta name="cipherflow-version"> carries it for
// anything reading the built shell. w counts proud releases, x good updates, y new features or
// small updates, and z average commits or work in progress.
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
if (!/^\d+\.\d+\.\d+\.\d+$/.test(APP_VERSION)) throw new Error("package.json version must be w.x.y.z, got: " + APP_VERSION);
const MODULE_DIR = path.join(ROOT, "dev/modules/modules");

const WORKER_PATH = "/tmp/chefworker.js";
if (!fs.existsSync(WORKER_PATH)) throw new Error("Missing extracted CyberChef worker: " + WORKER_PATH);

const HOOK = `
;(function () {
    // CipherFlow host hooks -------------------------------------------------
    // The extracted CyberChef worker normally fetches modules/<Name>.js from its
    // own origin. Here the host page fetches the module file and delivers it over
    // postMessage instead, so the worker still runs entirely from its own blob.
    self.loadRequiredModules = function (recipeConfig) {
        for (const step of recipeConfig || []) {
            const mod = self.OperationConfig && self.OperationConfig[step.op] && self.OperationConfig[step.op].module;
            if (mod && mod !== "Default" && !(mod in self.OpModules)) {
                self.postMessage({action: "cipherflowModuleMissing", name: mod, op: step.op});
            }
        }
    };
    self.addEventListener("message", function (ev) {
        const d = ev.data || {};
        if (d.action === "cipherflowModule") {
            try {
                (0, eval)(String(d.source) + "\\n//# sourceURL=cipherflow-" + d.name + ".js");
                self.postMessage({action: "cipherflowModuleLoaded", name: d.name});
            } catch (err) {
                self.postMessage({action: "cipherflowModuleError", name: d.name, message: String((err && err.message) || err)});
            }
        }
    });

    // Magic ---------------------------------------------------------------
    // Runs every candidate operation once over the same input inside this worker
    // (one message instead of hundreds) and returns their raw text results. The
    // host page scores and ranks them.
    self.addEventListener("message", async function (ev) {
        const d = ev.data || {};
        if (d.action !== "cipherflowProbe") return;
        const data = d.data || {};
        const results = [];
        // Every candidate gets its own copy of the input. Operations are allowed to work on
        // the bytes they are handed, and several do (arithmetic, XOR, bit shifts), so reusing
        // one buffer let each operation read whatever the one before it left behind — From
        // Base64 decoded correctly on its own and returned mojibake in the middle of a sweep.
        const source = data.input instanceof ArrayBuffer
            ? data.input
            : (data.input && data.input.buffer ? data.input.buffer.slice(0) : new ArrayBuffer(0));
        const list = data.candidates || [];
        // The host's scorer can use a much longer tail than the old 1,500-character slice.
        const MAGIC_RESULT_CHARS = 8192;
        // The finished row from the previous candidate rides the next progress message, so
        // the host can rank what has already come back instead of waiting for the whole
        // sweep. Nothing extra is posted: the row hitches a ride on a message that was
        // being sent anyway.
        let carried = null;
        // A symbol-fingerprint candidate asks for lookalike folding: NFKC makes the micro sign
        // and Greek mu one character, and lowercasing makes capital thorn match þ. The probe
        // has to bake the text the candidate was written for, not the raw spelling.
        const foldInput = buffer => {
            try {
                const text = new TextDecoder("utf-8", {fatal: false}).decode(buffer)
                    .normalize("NFKC").toLowerCase();
                return new TextEncoder().encode(text).buffer;
            } catch (err) {
                return buffer;
            }
        };
        for (let i = 0; i < list.length; i++) {
            const candidate = list[i];
            // One message per candidate lets a timed-out sweep name the operation it was
            // inside instead of reporting a blank count.
            self.postMessage({action: "cipherflowProbeProgress", data: {id: data.id, done: i, total: list.length, op: candidate.op, row: carried}});
            carried = null;
            const started = Date.now();
            try {
                const candidateInput = candidate.fold ? foldInput(source) : source;
                const res = await self.chef.bake(candidateInput.slice(0), [{op: candidate.op, args: candidate.args || []}], {returnType: "string"});
                // A failed operation leaves the dish as the untouched input and sets
                // res.error; reading that dish as output would invent a result. This is
                // why every image extractor that refused a file used to appear as a
                // Magic row: the probe scored the input image as if it were text.
                const failure = res && res.error;
                if (failure) {
                    results.push({op: candidate.op, args: candidate.args || [], label: candidate.label || "", fold: candidate.fold === true, ok: false, error: String(failure.displayStr || failure).slice(0, 200), ms: Date.now() - started});
                } else {
                    // Score the raw value, not the presentation: image, archive and chart
                    // operations present themselves as markup, which would otherwise look
                    // like very promising text.
                    let text = "";
                    const raw = res && res.dish ? res.dish.value : null;
                    if (typeof raw === "string") text = raw;
                    else if (raw != null) {
                        try { text = String(await res.dish.get("string")); } catch (err) { text = ""; }
                    }
                    if (!text && res && typeof res.result === "string") text = res.result;
                    // The arguments come back with the result: a swept candidate is not always the
                    // operation's default, and the host needs the exact ones to bake the pick.
                    results.push({op: candidate.op, args: candidate.args || [], label: candidate.label || "", fold: candidate.fold === true, ok: true, text: text.slice(0, MAGIC_RESULT_CHARS), length: text.length, kind: res && res.type, ms: Date.now() - started});
                }
            } catch (err) {
                results.push({op: candidate.op, args: candidate.args || [], label: candidate.label || "", ok: false, error: String((err && err.message) || err).slice(0, 200), ms: Date.now() - started});
            }
            carried = results[results.length - 1];
        }
        self.postMessage({action: "cipherflowProbeProgress", data: {id: data.id, done: list.length, total: list.length, op: "", row: carried}});
        self.postMessage({action: "cipherflowProbeDone", data: {id: data.id, results: results, ms: Date.now() - (data.started || Date.now())}});
    });
})();
`;

const worker = fs.readFileSync(WORKER_PATH, "utf8") + "\n" + HOOK;
// The recreated dCode operations are generated from dev/dcode/*.mjs into one more
// module bundle, delivered to the worker exactly like the built-in ones.
const moduleFile = path.join(MODULE_DIR, MODULE_NAME + ".js");
fs.writeFileSync(moduleFile, renderModule());
console.log("Recreated ops module:", (fs.statSync(moduleFile).size / 1024).toFixed(1), "KB");
const stegoModuleFile = path.join(MODULE_DIR, STEGO_MODULE_NAME + ".js");
fs.writeFileSync(stegoModuleFile, renderStegoModule());
console.log("Steganography module:", (fs.statSync(stegoModuleFile).size / 1024).toFixed(1), "KB");
const moduleFiles = fs.readdirSync(MODULE_DIR).filter(f => f.endsWith(".js")).sort();
const modules = moduleFiles.map(file => ({
    name: file.replace(/\.js$/, ""),
    source: fs.readFileSync(path.join(MODULE_DIR, file), "utf8")
}));

const meta = fs.readFileSync(path.join(ROOT, "dev/meta.json"), "utf8");
const tests = JSON.parse(fs.readFileSync(path.join(ROOT, "dev/testplan.json"), "utf8"));
const css = fs.readFileSync(path.join(ROOT, "dev/styles.css"), "utf8");
// Simple reuses the editor's tokens and components, then its own layout. The two files are
// concatenated into one stylesheet so the subpage makes a single CSS request.
const simpleJs = fs.readFileSync(path.join(ROOT, "dev/simple.js"), "utf8");
const simpleCss = css + "\n" + fs.readFileSync(path.join(ROOT, "dev/simple.css"), "utf8");
// The toy nodes play from files beside the page: the Bad Apple PV and the DOOM engine, each
// fetched only when its card is first used, so dev/app.js just names the paths and no copy is
// inlined here.
const app = fs.readFileSync(path.join(ROOT, "dev/app.js"), "utf8");
// The engine and the Magic machinery live in one shared script: the editor inlines it, and
// the Simple subpage loads the same file from assets/. One source, two pages.
const magicCore = fs.readFileSync(path.join(ROOT, "dev/magic-core.js"), "utf8");
// The cipher-family classifier is generated by `node dev/magic-train.mjs --identify-train`.
// Its absence is a build error, not a silent downgrade: shipping without it would lose both
// the card hint and the family prior.
const MAGIC_IDENTIFY_PATH = path.join(ROOT, "dev/magic-identify.js");
if (!fs.existsSync(MAGIC_IDENTIFY_PATH)) {
    throw new Error("Missing generated model: dev/magic-identify.js (run node dev/magic-train.mjs --identify-train)");
}
const magicIdentify = fs.readFileSync(MAGIC_IDENTIFY_PATH, "utf8");
// The graph-link encoder is shared the same way: the editor inlines it, and Simple loads it
// from assets/ so both pages write the same `#g=` format.
const shareLink = fs.readFileSync(path.join(ROOT, "dev/share-link.js"), "utf8");
// The symbol tag vocabulary and its measurements, shared with the build scripts: the app
// runs this exact file over a picture, dev/symbols/tags.mjs runs it over the shipped art.
const tagMath = fs.readFileSync(path.join(ROOT, "dev/symbols/tagmath.js"), "utf8");
// The chess rules are shared the same way: one file, inlined here and loaded directly by
// dev's checks, so the board in the page and the tests agree on what a legal move is.
const chessJs = fs.readFileSync(path.join(ROOT, "dev/chess.js"), "utf8");

// Symbol ciphers travel as one JSON file of data URLs under assets/: the panel and the
// node draw straight from it once it is fetched, and a visit that never opens a symbol
// cipher never downloads it. Every cipher has already passed its count check
// (dev/symbols/index.mjs).
const glyphs = glyphDataBundle();
const glyphStats = spriteStats();
console.log("glyphs:", glyphStats.ciphers, "ciphers", glyphStats.symbols, "symbols",
    (glyphStats.bytes / 1024).toFixed(0), "KB of source art");

// Slug and name for every cipher, so the command box can offer them before any art has
// arrived; the glyphs stay in assets/glyphs.json where they are only fetched when needed.
const symbolIndex = Object.fromEntries(Object.entries(glyphs.ciphers).map(([slug, c]) => [slug, c.name]));

const jsonForScript = str => str.replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

// The site is static but no longer one file: everything heavy is written to assets/ and
// fetched when it is first needed. The node editor shell in Advanced/index.html keeps the
// app and the operation catalogue; the engine, the per-operation modules, the symbol art, the
// test plan and the PV are plain files, so a first visit downloads a small document, a graph that
// never opens the lab or a symbol cipher never pays for either, and only the modules a
// carried recipe actually names are ever fetched.
const ASSET_DIR = path.join(ROOT, "assets");
const MODULE_OUT = path.join(ASSET_DIR, "modules");
fs.rmSync(MODULE_OUT, {recursive: true, force: true});
fs.mkdirSync(MODULE_OUT, {recursive: true});
fs.writeFileSync(path.join(ASSET_DIR, "chefworker.js"), worker);
fs.writeFileSync(path.join(ASSET_DIR, "magic-core.js"), magicCore);
fs.writeFileSync(path.join(ASSET_DIR, "magic-identify.js"), magicIdentify);
fs.writeFileSync(path.join(ASSET_DIR, "share-link.js"), shareLink);
// Simple fetches the catalogue from here instead of carrying a second copy of the metadata.
fs.writeFileSync(path.join(ASSET_DIR, "meta.json"), meta);
fs.writeFileSync(path.join(ASSET_DIR, "simple.js"), simpleJs);
fs.writeFileSync(path.join(ASSET_DIR, "simple.css"), simpleCss);
for (const m of modules) fs.writeFileSync(path.join(MODULE_OUT, m.name + ".js"), m.source);
fs.writeFileSync(path.join(ASSET_DIR, "glyphs.json"), JSON.stringify(glyphs));
/* Verification-lab carriers are too big to ride inside the plan: the lab fetches a
 * fixture only when its row runs. Each stego check is copied out here and the plan
 * keeps the byte counts plus the two file names for the row to fetch. */
const TESTPLAN_FIXTURES = path.join(ASSET_DIR, "testplan-fixtures");
fs.rmSync(TESTPLAN_FIXTURES, {recursive: true, force: true});
fs.mkdirSync(TESTPLAN_FIXTURES, {recursive: true});
let testplanFixtureBytes = 0;
for (const item of tests.tests) {
    if (item.kind !== "stego" || !item.id || !item.carrier || !item.payload) continue;
    const carrier = fs.readFileSync(path.join(ROOT, "dev/stego/fixtures", item.carrier));
    const payload = fs.readFileSync(path.join(ROOT, "dev/stego/fixtures", item.payload));
    fs.writeFileSync(path.join(TESTPLAN_FIXTURES, item.id + ".carrier"), carrier);
    fs.writeFileSync(path.join(TESTPLAN_FIXTURES, item.id + ".payload"), payload);
    item.inputFile = item.id + ".carrier";
    item.expectedFile = item.id + ".payload";
    item.inputSize = carrier.length;
    item.expectedSize = payload.length;
    testplanFixtureBytes += carrier.length + payload.length;
}
fs.writeFileSync(path.join(ASSET_DIR, "testplan.json"), JSON.stringify(tests));
fs.copyFileSync(path.join(ROOT, "dev/badapple.webm"), path.join(ASSET_DIR, "badapple.webm"));
// The DOOM node boots this module: linuxdoom-1.10 built to WebAssembly, shareware WAD inside.
fs.copyFileSync(path.join(ROOT, "dev/doom.wasm"), path.join(ASSET_DIR, "doom.wasm"));
const fixedAssets = ["chefworker.js", "magic-core.js", "magic-identify.js", "share-link.js", "meta.json", "simple.js", "simple.css", "glyphs.json", "testplan.json", "badapple.webm", "doom.wasm", "zxing-reader.js", "zxing-reader.wasm"]
    .reduce((n, name) => n + fs.statSync(path.join(ASSET_DIR, name)).size, 0);
const assetBytes = fixedAssets + testplanFixtureBytes + modules.reduce((n, m) => n + Buffer.byteLength(m.source), 0);
console.log("assets:", (assetBytes / 1024 / 1024).toFixed(1), "MB in", modules.length, "modules");

// The favicon is the sidebar's node-graph mark, inline as an SVG data URI: no extra file to
// ship, no request, and it still works when index.html is opened straight off disk or served
// from Pages. The brand mark inverts with the theme, so the dark-scheme link overrides the
// light default below it.
const faviconSvg = (bg, fg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">` +
    `<rect width="16" height="16" rx="4.5" fill="${bg}"/>` +
    `<g fill="none" stroke="${fg}" stroke-width="1.5" stroke-linecap="round">` +
    `<circle cx="4" cy="3.2" r="1.55"/><circle cx="12" cy="8" r="1.55"/><circle cx="4" cy="12.8" r="1.55"/>` +
    `<path d="M5.5 3.9 10.4 7.1M5.5 12.1 10.4 8.9"/></g></svg>`;
const faviconHref = (bg, fg) => "data:image/svg+xml," + encodeURIComponent(faviconSvg(bg, fg));

const html = `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#ecece8" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b0d10" media="(prefers-color-scheme: dark)">
<link rel="icon" type="image/svg+xml" href="${faviconHref("#17181a", "#f8f8f5")}">
<link rel="icon" type="image/svg+xml" href="${faviconHref("#eef0f4", "#14171c")}" media="(prefers-color-scheme: dark)">
<script>
// Apply the saved theme and palette before the first paint so the loading screen does not
// flash the wrong colour. initTheme() repeats this once the app boots.
(function () {
    try {
        var t = localStorage.getItem("cipherflow.theme.v1") ||
            (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
        document.documentElement.dataset.theme = t;
        var p = localStorage.getItem("cipherflow.palette.v1");
        if (p && p !== "default") document.documentElement.dataset.palette = p;
    } catch (e) { /* storage unavailable; keep the default */ }
})();
</script>
<title>CipherFlow — node-based CyberChef</title>
<meta name="description" content="A node editor for chaining CyberChef's operations with multiple inputs.">
<meta name="cipherflow-symbols" content="${glyphStats.ciphers}">
<meta name="cipherflow-version" content="${APP_VERSION}">
<style>
${css}
</style>
</head>
<body>
<noscript><p style="padding:24px;font:14px system-ui">CipherFlow needs JavaScript. All processing happens locally in this page.</p></noscript>

<div class="boot" id="boot" role="status" aria-live="polite">
    <div class="boot-card">
        <span class="boot-spinner" aria-hidden="true"></span>
        <div class="boot-title">CipherFlow</div>
        <div class="boot-sub">Node editor — everything runs in your browser</div>
        <div class="boot-status" id="bootStatus">Loading the engine…</div>
        <div class="boot-progress" aria-hidden="true">
            <div class="boot-bar"><span class="boot-bar-fill" id="bootBarFill"></span></div>
            <span class="boot-pct" id="bootPct">4%</span>
        </div>
        <div class="boot-error" id="bootError" hidden></div>
        <button class="btn-primary boot-retry" id="bootRetry" hidden>Reload</button>
    </div>
</div>
<script>
/* Sits directly under the splash so it runs before the payload islands below are parsed,
 * which is most of a cold load and is invisible to the app, whose script comes last. The
 * browser reports nothing while it parses, so this stretch is a clock-based estimate: it is
 * capped at the first measured stage, and app.js takes the bar over the moment it runs. */
(function () {
    var shell = document.getElementById("boot");
    var fill = document.getElementById("bootBarFill");
    var label = document.getElementById("bootPct");
    if (!shell || !fill) return;
    var from = 4, to = 40, ms = 5000, t0 = performance.now();
    var timer = setInterval(function () {
        if (window.__bootApp || !document.getElementById("bootBarFill")) { clearInterval(timer); return; }
        var t = Math.min(1, (performance.now() - t0) / ms);
        var pct = from + (to - from) * (1 - Math.pow(1 - t, 3));
        fill.style.width = pct.toFixed(1) + "%";
        if (label) label.textContent = Math.round(pct) + "%";
    }, 100);
})();
</script>

<div id="app">
    <main class="stage" id="stage">
        <div class="toolbar" id="toolbar"></div>
        <div class="world" id="world">
            <svg class="edges-svg" id="edgesSvg" aria-hidden="true"><g id="edgesLayer"></g></svg>
            <div class="nodes-layer" id="nodesLayer"></div>
            <svg class="edge-handles-svg" id="edgeHandlesSvg" aria-hidden="true"><g id="edgeHandlesLayer"></g></svg>
        </div>
        <div class="stage-controls">
            <button class="zoom-btn" id="zoomOut" title="Zoom out">−</button>
            <span class="zoom-value" id="zoomLabel">100%</span>
            <button class="zoom-btn" id="zoomIn" title="Zoom in">+</button>
            <button class="zoom-btn fit-btn" id="fitBtn" title="Fit graph to view"><span id="fitBtnIcon"></span>Fit</button>
            <button class="zoom-btn fit-btn" id="snapBtn" title="Snap is off: click to keep every node on the grid" aria-pressed="false"><span id="snapBtnIcon"></span>Snap</button>
            <button class="zoom-btn fit-btn" id="orderBtn" title="Order nodes: lay the graph out left to right"><span id="orderBtnIcon"></span>Order</button>
        </div>
        <div class="run-status" id="runStatus" title="Last run summary"><span class="status-dot"></span><span id="runStatusText">Loading engine…</span></div>
        <div class="minimap" id="minimap" data-open="false">
            <div class="minimap-head">
                <span class="minimap-title">Map</span>
            </div>
            <div class="minimap-body" id="minimapBody">
                <canvas id="minimapCanvas" tabindex="0"
                        aria-label="Mini map of the graph. Drag the outlined box to move the view, click to jump, or use the arrow keys, plus and minus to zoom, Enter, or Escape to fold it."></canvas>
                <div class="minimap-tip" id="minimapTip" role="tooltip" hidden></div>
                <div class="minimap-empty" id="minimapEmpty" hidden>Nothing on the canvas yet</div>
            </div>
            <button class="minimap-pill" id="minimapPill" type="button"
                    aria-expanded="false" aria-controls="minimapBody" aria-keyshortcuts="M"
                    title="Show the mini map (M)"></button>
        </div>
    </main>

    <aside class="sidebar" id="sidebar">
        <div class="sidebar-head">
            <div class="brand"><span class="brand-mark"></span><span title="CipherFlow version ${APP_VERSION}">CipherFlow · v${APP_VERSION}</span></div>
            <a class="btn-secondary sidebar-simple" id="simpleBtn" href="../" title="Open Simple mode"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.7 4.6L18.5 9l-3.4 3.3.8 4.7-3.9-2.2-3.9 2.2.8-4.7L5.5 9l4.8-1.4z"/></svg>Simple mode</a>
            <div class="sidebar-title-row">
                <h1 class="sidebar-title">Node list</h1>
                <span class="count-badge"><span id="opCount">0</span> nodes</span>
                <button class="icon-button" id="themeBtn" title="Toggle dark / light mode"></button>
                <a class="icon-button" id="githubBtn" href="https://github.com/Celesteisscool/CipherFlow" target="_blank" rel="noopener noreferrer" title="CipherFlow on GitHub" aria-label="CipherFlow on GitHub"></a>
                <button class="icon-button" id="settingsBtn" title="Settings"></button>
                <button class="icon-button" id="helpBtn" title="How this works"></button>
                <button class="icon-button" id="labOpenBtn" title="Open the verification lab"></button>
                <button class="icon-button sidebar-close" id="sidebarCloseBtn" title="Close node list"></button>
            </div>
            <div class="search-wrap">
                <span id="searchIcon"></span>
                <input id="paletteSearch" class="search-input" placeholder="Search operations" autocomplete="off" spellcheck="false" aria-label="Search operations">
                <button class="search-clear" id="searchClear" title="Clear search"></button>
            </div>
            <p class="sidebar-hint">Click to add, or drag onto the canvas. Wire a second input into any key, IV or text argument. Engine: <span id="engineLabel">CyberChef</span>.</p>
        </div>
        <div class="sidebar-body" id="paletteBody"></div>
        <div class="sidebar-foot">
            <span class="engine-dot" id="engineDot"></span>
            <span class="foot-text" id="engineStatus">Starting the engine…</span>
        </div>
    </aside>
</div>

<div class="sidebar-backdrop" id="sidebarBackdrop"></div>

<div class="modal" id="lab" hidden>
    <div class="lab-card">
        <div class="lab-head">
            <div class="lab-title-wrap">
                <div class="lab-kicker"><span id="labKickerIcon"></span> Verification lab</div>
                <h2 class="lab-title">Every operation, checked</h2>
                <p class="lab-sub">Known-answer vectors from CyberChef's own test suite where they exist, live probes through the engine everywhere else, graph-wiring checks, and a Magic sweep with one row per cipher that has a text test vector. Nothing leaves this page.</p>
                <div class="lab-tabs">
                    <button class="lab-tab on" data-labtab="ops">Operations</button>
                    <button class="lab-tab" data-labtab="wiring">Graph wiring</button>
                    <button class="lab-tab" data-labtab="magic">Magic</button>
                </div>
            </div>
            <button class="icon-button lab-close" id="labClose" title="Close"></button>
        </div>
        <div class="lab-tools">
            <button class="btn-primary" id="labRun">Run all checks</button>
            <button class="btn-secondary" id="labRunVisible" disabled>Run visible</button>
            <button class="btn-secondary" id="labRetry" disabled>Retry failures</button>
            <button class="btn-secondary" id="labPairOpen" hidden>Pair check</button>
            <button class="btn-secondary" id="labStop" disabled>Stop</button>
            <button class="btn-secondary" id="labCopy">Copy report</button>
            <button class="btn-secondary" id="labClear" disabled>Clear</button>
            <div class="lab-search"><input class="search-input" id="labSearch" placeholder="Filter operations…" autocomplete="off" spellcheck="false" aria-label="Filter checks"></div>
            <select class="lab-filter" id="labFilter" aria-label="Filter checks by result">
                <option value="all">All checks</option>
                <option value="run">Executed</option>
                <option value="fail">Failures</option>
                <option value="blocked">Blocked</option>
                <option value="official">Known-answer</option>
                <option value="dcode">Recreated ops</option>
                <option value="stego">Steganography</option>
                <option value="probes">Live probes</option>
                <option value="magic" hidden>Magic ciphers</option>
                <option value="skip">Not auto-run</option>
            </select>
        </div>
        <div class="lab-ops-chrome" id="labOpsChrome">
            <div class="lab-progress-wrap">
                <div class="lab-progress"><span id="labProgressBar"></span></div>
                <span class="lab-progress-label" id="labProgressLabel">0 / 0</span>
                <span class="lab-eta" id="labEta"></span>
            </div>
            <div class="lab-workers" id="labWorkers" hidden></div>
            <div class="lab-failure-strip" id="labFailureStrip" hidden>
                <span class="lab-failure-dot" aria-hidden="true"></span>
                <span id="labFailureText"></span>
                <button class="mini-btn" id="labFailureJump" type="button">Jump to first</button>
            </div>
        </div>
        <div class="lab-summary" id="labSummary"></div>
        <div class="lab-pairs" id="labPairs" hidden>
            <div class="lab-pairs-head">
                <div class="lab-pairs-copy">
                    <div class="lab-pairs-title">Pair check</div>
                    <div class="lab-pairs-sub">Every value is tried as the input, with every other value as the Magic key, in both directions. The same list is both the inputs and the keys. Use the × beside a value to remove it.</div>
                </div>
                <div class="lab-pairs-actions">
                    <button class="btn-secondary" id="labPairAdd" type="button">Add value</button>
                    <button class="btn-primary" id="labPairRun" type="button" disabled>Check pairs</button>
                    <button class="btn-secondary" id="labPairClear" type="button" disabled>Clear results</button>
                </div>
            </div>
            <div class="lab-pair-values" id="labPairValues"></div>
            <div class="lab-pair-status" id="labPairStatus"></div>
            <div class="lab-pair-results" id="labPairResults" hidden></div>
        </div>
        <div class="lab-list-wrap"><div class="lab-list" id="labList"></div><div class="lab-list" id="magicList" hidden></div></div>
        <div class="integration-wrap" id="integrationWrap" hidden></div>
    </div>
</div>

<div class="modal" id="examples" hidden>
    <div class="ex-card" role="dialog" aria-modal="true" aria-labelledby="exTitle">
        <div class="ex-head">
            <div>
                <div class="lab-kicker">CipherFlow</div>
                <h2 class="lab-title" id="exTitle">Example graphs</h2>
                <p class="ex-lede">Ready-made graphs to open, take apart and edit. Opening one replaces the canvas; the graphs you saved in this browser stay.</p>
            </div>
            <button class="icon-button lab-close" id="exClose" title="Close"></button>
        </div>
        <div class="ex-grid" id="exGrid"></div>
    </div>
</div>

<div class="modal" id="help" hidden>
    <div class="help-card">
        <div class="help-head">
            <div>
                <div class="lab-kicker">CipherFlow</div>
                <h2 class="lab-title">How this works</h2>
            </div>
            <button class="btn-secondary" id="tourBtn">Take the tour</button>
            <button class="icon-button lab-close" id="helpClose" title="Close"></button>
        </div>
        <div class="help-body">
            <div class="help-links">
                <a href="https://github.com/Celesteisscool/CipherFlow" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
                <span aria-hidden="true">·</span>
                <a href="https://github.com/Celesteisscool/CipherFlow/issues/new" target="_blank" rel="noopener noreferrer">Report an issue</a>
                <button class="help-expand" id="helpExpandAll" type="button">Expand all</button>
            </div>
            <details class="help-section" open>
                <summary><h3>Build a graph</h3></summary>
                <p>Every node is a step. Circles on a node are <b>ports</b>: inputs on the left, outputs on the right. Drag from an output to an input to draw a wire, and data flows along it. Add nodes from the list on the left — click one, drag it onto the canvas, or search for it. The list is grouped into <b>Functions</b> (blocks you build), <b>Graph</b> (the wiring nodes: Text Input / Output, File Input / Output, Join, Diff, Fstring, Math, Switch, Gate and Magic), <b>Bundles</b> (Compact, Expand, Pick and Fork, the nodes that carry lists) and <b>Operations</b> by category. The operations recreated from dCode and CacheSleuth come after the built-in ones in categories of their own, and the <b>Symbols</b> tab down the left edge of the canvas holds the symbol alphabets, which have a section below.</p>
                <p>New here? <b>Take the tour</b> at the top of this panel walks through the canvas in seven steps — it also offers itself the first time the page is opened in a browser, and the <b>?</b> button in the sidebar brings this panel back whenever you want it.</p>
            </details>
            <details class="help-section">
                <summary><h3>Text and file nodes are input <em>and</em> output</h3></summary>
                <p><b>Text Input / Output</b> and <b>File Input / Output</b> each have a port on both sides. With nothing piped into the left port, the text node shows a box for you to type your own value, and the file node shows a drop area. As soon as you pipe data in, that input wins and the node displays it instead — so either is the end of a chain on its own, with copy and save buttons on its preview. There is no separate Output node to add.</p>
            </details>
            <details class="help-section">
                <summary><h3>Preview controls</h3></summary>
                <p>Every output box has <b>Text</b> and <b>Raw</b> views plus <b>Hex</b>, and a <b>Full</b> box that shows the whole result instead of cutting it off. When the result is an image, it renders in place and the tabs become <b>Image</b>, <b>Raw</b> and <b>Hex</b>. Raw shows the underlying bytes one character per byte; Hex writes the same bytes out in hexadecimal.</p>
            </details>
            <details class="help-section">
                <summary><h3>Operations and their arguments</h3></summary>
                <p>Every operation carries a box for its own main input, and <b>every</b> argument it has gets a port of its own — a key, an IV, a password, but also a number, a switch or a dropdown. Type straight into a box and the node runs on what you typed, or wire another node's output into the port and the wire wins: the box dims and shows the value arriving on the wire, cut short if it runs long. A wired number is read as a number, a switch as on or off, and a wire into a dropdown picks whichever option it matches.</p>
                <ul>
                    <li><b>Join</b> merges several wires into one in order, with an optional separator.</li>
                    <li><b>Diff</b> puts two wires side by side: wire the value you expect into <b>Expected</b> and the value you got into <b>Actual</b>, and the node marks every character that differs, with a headline that reads identical or counts the changes. Bytes that are not text are compared as hex, so a changed byte shows up the same way. The marked reading flows out as text, so it can be copied or fed into the next step.</li>
                    <li><b>Fstring</b> builds one string out of several: type a shape like <code>Hello {input1}, key {input2}</code> and each slot is filled from that numbered port — an f-string whose variables are wires.</li>
                    <li><b>Math</b> uses the same numbered slots for arithmetic: type <code>({input1} * {input2}) - {input3}</code> and it evaluates <code>+ - * / %</code>, parentheses and <code>^</code> (or <code>**</code>) over the wired numbers.</li>
                    <li><b>Switch</b> is a lookup table: wire a value into it, add a case per key with the value to hand on, and give an <em>otherwise</em> value for when nothing matches. Both halves of a case and the otherwise value take wires too — the wire wins while it is connected. With no otherwise at all (nothing wired and nothing typed) the input is passed straight through. Keys match exactly, once surrounding spaces are trimmed.</li>
                    <li><b>Gate</b> hands nothing on until it is pressed, and a wire that loops back through a gate is not a cycle: each press lets the loop run one step further.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Lists on one wire</h3></summary>
                <p>A <b>bundle</b> is a list carried on one wire, drawn <b>thicker</b> than a normal wire. The three bundle nodes sit together in the <b>Bundles</b> section at the top of the node list. <b>Compact</b> gathers everything plugged into it into a single bundle; its <b>Inputs</b> field sets how many ports it offers (1–32), and a port with no wire takes a <b>string typed under it</b>, so a literal can travel in the same bundle as wired values. Nested bundles are flattened, changing the count grows or shrinks the card to fit, and the preview numbers what the wire is carrying. Every port label on Compact and Expand is a text field: type over it to name that input or output, and the name is saved with the graph. Wires follow the port's position, not its name.</p>
                <p><b>Expand</b> spreads that bundle back over as many outputs as its own <b>Outputs</b> field says. Values past the number of outputs are dropped, and outputs with no value to carry come out empty. Lowering either count removes the wires on the ports that disappear.</p>
                <p><b>Fork</b> splits a text on a character — piped in, or typed on the node — and puts the parts on one bundled wire, so a comma-separated line becomes a list without being wired up part by part. Leave the box empty to split nothing.</p>
                <p><b>Pick</b> takes one value out of a bundle. Set <b>Index</b> to 1 for the first value, or wire a number into <b>Index</b> to choose it with a wire — the wire wins while it is connected. An index past the end gives an empty value. Its output is a single value, so the wire after it is a normal one.</p>
                <p>An <b>operation</b> downstream of a bundle runs once per value and hands back a bundle, so a whole chain can work through a list without being wired once per item. That applies to arguments too: a bundle on a key, number or switch port runs the operation once per entry, two bundles are <b>zipped</b> by index, and a single value is broadcast against the whole list. A blank entry stays blank rather than failing the run.</p>
            </details>
            <details class="help-section">
                <summary><h3>Symbol alphabets</h3></summary>
                <p>Down the left edge of the canvas is the <b>Symbols</b> tab, and behind it every symbol cipher this page can draw: <b>353 alphabets</b> and 11,915 glyphs, from pigpen and the dancing men to Ogham, the Voynich hand, Dothraki, Teyvat, Wingdings, and the alphabets dCode and CacheSleuth publish art for. Search by name, or narrow the list with the <b>tag pills</b> — Thin or Bold, Straight or Curved, Dots, Pixels, Filled, Monochrome or Coloured. The pills in a group are alternatives, so choosing one releases the other; the count in the header, and a <b>Reset</b> beside it, say how much of the catalogue is left. With tags chosen every row carries how well it matches as a percentage, best first, and each row previews ten of its glyphs.</p>
                <p>Click a row to drop that alphabet on the canvas as a node. The node is a <b>transcription surface</b>: click tiles in the grid and their letters are appended to the box under it, in the order you clicked them — type in the box instead if you already have the reading, and <b>Clear</b> empties it. The strip between grid and box repeats what you clicked as smaller labelled glyphs, and the text in the box is what leaves the node. A tile whose key is more than one character is separated from the one before it, so the reading cannot fuse.</p>
                <p>Where both sources publish art for the same alphabet, a <b>Source</b> switch redraws the node with CacheSleuth's drawings or with dCode's. Where dCode also publishes a solved mapping for a cipher, a <b>Variant</b> switch on a dCode node captions each tile with that cryptogram's own letters instead of dCode's look-alike.</p>
            </details>
            <details class="help-section">
                <summary><h3>Magic</h3></summary>
                <p><b>Magic</b> lives in the <b>Graph</b> section of the node list (the wand icon). It is not a recipe: it finds the single operation that best explains the input, ranks the results, and sends the row you click downstream. Typed or computed text is swept by the cipher library — every Caesar shift, the Affine and Rail Fence key spaces, keyspace variants, and keyed ciphers when a Key is set. A text file adds the text steganography decoders; a binary file is swept only by the extractors that read its carrier, so the two kinds never mix.</p>
                <p><b>How it decides.</b> Each result is scored on how much it reads like real output: printable characters, English letter frequencies, common letter pairs, dictionary words, word shape and sentence structure. For non-Latin text, Unicode script coherence, shape, structure and entropy are judged instead; no language label is added. Code and configuration need two independent signals, and JSON must carry real strings. File signatures, PEM envelopes, documents, URLs, email and IP addresses, and timestamps count as structure. A refusal, an operation's error, or a result with nothing visible in it is dropped, and analysis or chart reports are not findings. Rows carry a tier — <b>Confirmed</b>, <b>Likely</b>, <b>Possible</b> or <b>Runners-up</b> — and only Confirmed or Likely clears the warning. <b>Show top</b> is the number of rows the card lists, up to 100: the list is sorted strictly by score, and findings, runners-up and the next decodes fill the count. Every operation node is swept by default, including analysis, chart, generator, brute-force and slow operations; the toggles can still leave slow operations or encoders out. Encoders sit below the decodes, capped at 20; conversions named <b>To …</b> cap at 15.</p>
                <p><b>Options and stopping.</b> <b>Search depth</b> is a 1–10 slider. 1 stops after the base pass; 2 adds the deep families only when the ranking is weak; 3–5 always add the ROT, encoding, transposition, Vigenère/Beaufort and Morse/Bacon/Tap families; 6–9 add operation-config sweeps for operations with at most 8, 16, 32 or 64 combinations; and 10 is exhaustive — every dropdown value and toggle of every eligible operation, with full combinations up to 256 and one-argument-at-a-time coverage above that. The seven options are <b>Show top</b>, <b>Scope</b> (all modules, only loaded modules or only the core set), <b>Include slow operations</b>, <b>Key</b>, <b>Include encoders</b>, <b>Search depth</b> and <b>Include stego</b>. The sweep has no total time cap: the card reports progress and ranks rows as they arrive, and the graph's <b>Run</b> button becomes <b>Stop</b> while it runs. Stopping keeps the rows found so far with a Stopped warning. Every operation node is probed by default, including analysis and chart operations and brute-force tables, except <b>Syntax highlighter</b>, <b>ROT47 Brute Force</b>, <b>Convert to NATO alphabet</b>, <b>To HTML Entity</b>, <b>Generate Lorem Ipsum</b>, <b>Numberwang</b>, <b>From UNIX Timestamp</b>, <b>Convert data units</b>, <b>CSV to JSON</b>, <b>Automated Validation Test Op</b>, <b>Bombe</b>, <b>Multiple Bombe</b>, <b>Colossus</b>, <b>Raw Inflate</b> and <b>DNS over HTTPS</b>. Raw Inflate has no header or checksum and can inflate arbitrary text into an unbounded buffer, and DNS over HTTPS needs a network lookup that can stall a sweep, so neither is ever probed. Operations whose output changes between runs — random generators, key generation, random salts or IVs, the clock, shuffles and the colour-palette randomiser — are never probed, and neither is any checksum operation. Turn <b>Include slow operations</b> off to leave the slow and network operations out.</p>
            </details>
            <details class="help-section">
                <summary><h3>Steganalysis, all local</h3></summary>
                <p>The six audits below head the <b>Multimedia</b> category of the node list, above the operations they read bytes for.</p>
                <ul>
                    <li><b>PNG Chunks</b> reads a PNG's container the way pngcheck does: every chunk with its length and CRC, the IHDR dimensions and colour type, tEXt/zTXt/iTXt text, and anything appended after IEND.</li>
                    <li><b>PDF Scan</b> is the pdfid/pdfinfo view: header and version, object, stream and page counts, title/author strings, the risky markers (/JS, /OpenAction, /Launch, /EmbeddedFile, /Encrypt…), every %%EOF, and data appended after the last one.</li>
                    <li><b>Image Info</b> is identify: format, dimensions, bit depth, frames and metadata for PNG, JPEG, GIF, WebP and BMP.</li>
                    <li><b>Spectrogram</b> draws audio as a frequency plot over time: upload an audio file on the card or wire one in, then scroll or pinch to zoom the time axis, hold <kbd>Shift</kbd> while scrolling to zoom the frequency band, drag the picture to move it and double-click to fit the file again. Its <b>Merge channels</b> switch folds left and right into one plot instead of giving each a lane, and the whole file leaves on the node's output wire as a PNG of the same plot.</li>
                    <li><b>Audio Levels</b> is the loudness measurement — peak, RMS, DC offset, clipping and silence.</li>
                </ul>
                <p>Each takes bytes on its left port and hands back one text report.</p>
                <p>The <b>Steganography</b> category holds thirty-five decoders for specific tools' carriers. <b>Gifshuffle Extract</b> reads a GIF written by Matthew Kwan's Gifshuffle 2.0: the message is a factoradic number with a one sentinel stored as an ordering of the palette's unique colours, optionally Huffman-compressed with -C, ICE-encrypted with the -p password, and written in legacy v1 palette order with -1. <b>StegoLSB Image Extract</b> reads a PNG or BMP written by stego-lsb 1.7.4's image mode: a length tag as wide as the image's total capacity in platform byte order, then the tag and payload most-significant bit first in the n low bits of every channel value, including alpha. <b>Hide4PGP Extract</b> reads a BMP, WAV or VOC carrier written by Heinz Repp's Hide4PGP 2.0: a one-to-four-byte self-delimiting length in the first samples, the payload spread evenly over the low bits of the rest, and every byte scrambled with an 8-bit linear CFB transform. It reads 24-bit and true-greyscale 8-bit BMPs, palette BMPs, 16-bit WAV and 8-bit VOC. <b>DIIT Extract</b> reads a PNG written by the Digital Invisible Ink Toolkit 1.5: a 32-bit little-endian length and the file's bits most-significant first in the selected channel-bit range, following BlindHide, HideSeek, FilterFirst, BattleSteg or DynamicBattleSteg's pixel walk and the password used. <b>Hide In Picture Extract</b> reads a BMP or GIF written by Hide In Picture 2.1: an 8-byte salt and IV, a CFB-encrypted HP header carrying the version, flags, size, compression, stored filename and optional CRC-32, and the file itself under Blowfish or Rijndael (AES-256); the password-seeded scatter skips a GIF's transparent pixels, and the recovered file keeps its stored name. <b>pdf_hide Extract</b> reads a PDF written by Nicolas Canceill's PDF HIDE 0.0: after qpdf rewrites it in QDF form, the tool stores n-bit numerals in the numeric operands of TJ kerning arrays. The original algorithm seeds a logistic map from SHA-1(key) and skips a redundancy fraction; Improvements (-i) uses Python's random.Random(key) and is the vendor's recommended mode; Custom range restricts values to the LaTeX kerning intervals and forces at most six bits. The first 20 used numerals are SHA-1(payload), the next carry the payload and the final 20 are SHA-1(key); a wrong key normally fails the marker search and a wrong setting fails the payload check. <b>DeepSound Extract</b> reads a WAV, FLAC or Monkey's Audio APE carrier written by DeepSound 2.0 through 2.3: the 26-byte DSCF or DSC2 header in the low nibbles of the raw bytes, the 2, 4 or 8 carrier bytes per hidden byte selected by its quality mode, the optional AES-256-ECB file entries (2.0's zero-padded ASCII key or 2.1+'s SHA-256 of the UTF-16LE password), and the DSSF records and trailers, with a name or index selector for carriers holding several files. WAV data chunks are scanned directly; FLAC and APE carriers are decoded losslessly in the worker first, because DeepSound hides the data in the PCM those formats carry. <b>StegFS Extract</b> reads a StegFS volume image (the 2015.08 or 202X.XX FUSE filesystem) and recovers one file from its path and password, checking each encrypted block's SHA-256 and the 202X.XX HMAC. <b>OutGuess Extract</b> reads the quantised DCT coefficients of a JPEG written by OutGuess 0.2 or 0.4 (the carrier format did not change), rebuilds the key-seeded RC4 iterator, decrypts the 16-bit seed and length header, and follows the same coefficient choices to recover the message. Leave its key empty for OutGuess's default key, and enable the error-correction switch for a carrier written with -e. <b>PDFStego Extract</b> reads a PDF written by aagallag's PDFStego: the hidden base64 text is a font-size-zero run on the last page, which PoDoFo stores as a hex string in a Flate-compressed content stream. The operation inflates the streams, decodes the PDF strings and tests the base64 runs against AES-128-GCM; its key is PBKDF2-HMAC-SHA1 with the fixed salt <code>barf</code> and 10,000 rounds, and the blob is a 12-byte IV, a 16-byte tag and the ciphertext. The password is required, and the GCM tag rejects a wrong one. <b>OpenStego Extract</b> reads a PNG, BMP, GIF or JPEG written by OpenStego's RandomLSB or LSB plugin: it parses the OpenStego v1 or v2 header, undoes the optional password-based DES or current AES-128/256 encryption and GZIP compression, and puts the original file bytes on the wire. <b>JPHide / JPSeek Extract</b> reads a JPEG's DCT coefficients with JPSeek's scan and recovers a file hidden by JPHide from its passphrase. <b>JSteg Extract</b> reads the same kind of coefficients in JSteg's order and takes the file from its 5-bit length-width header; JSteg has no password, encryption or signature, and JSteg-Shell's added name and RC4 layer are not part of it. <b>JSteg-Shell Extract</b> reads the same JSteg payload and then removes Korejwa's wrapper: an optional stored file name, RC4-40 encryption keyed by XOR-folding the password into five bytes, and a final korejwa, cMk4 or cMk5 trailer. Leave Password empty for an unencrypted carrier; the trailer verifies the password and the recovered file keeps its stored name. <b>F5 Extract</b> reads a JPEG written by Andreas Westfeld's F5: a password-seeded SHA1PRNG drives a Fisher-Yates permutation of every quantised DCT coefficient and the XOR pads on the 32-bit header and payload, the header's top byte gives the matrix parameter k and its low 23 bits the byte count, and a (1, 2^k-1, k) code recovers k bits per group, with k=0 falling back to plain LSBs. The password is the one given with <code>-p</code>; f5.jar's default is abc123. <b>SNOW Extract</b> reads the trailing tabs and spaces that Matthew Kwan's SNOW 20130616 appends to text: a tab starts the message, groups of 0-7 spaces carry three bits each, and the optional <code>-C</code> Huffman compression and <code>-p</code> ICE encryption are undone from the Compressed and Password options. It takes text in and gives text out. <b>zwsp-steg Extract</b> reads the invisible characters left by the zwsp-steg 1.0.1 npm package: 11 base-3 digits per UTF-16 code unit with U+200B, U+200C and U+200D, or 7 base-5 digits in full mode with U+200E and U+200F added, while every visible character is ignored. Auto uses full mode when the two marks are present; select the mode explicitly if a full-mode carrier happens to use only the three shared characters. <b>Steg Extract</b> reads the text carrier written by geezee's Steg 1.0: eight space-like characters (U+0020, U+00A0, U+2000, U+2002, U+2003, U+2004, U+2005 and U+2008) each carry three bits, every other character is ignored, and the message ends at the first NUL byte. It has no password, header or checksum. <b>SilentEye Extract</b> reads a BMP, WAV, JPEG or PNG written by SilentEye 0.4.x's plug-ins (a PNG carries a BMP carrier's pixels, since the tool itself writes only BMP, JPEG and WAV): for BMP, PNG and WAV a 32-bit little-endian length sits in the low bits of the selected colour bytes or PCM channels, either at the top, at the bottom, or at the BMP signature position, and the payload is spread either equally over the carrier or inline. It undoes SilentEye's optional qCompress wrapping (a 4-byte big-endian size and a zlib stream), its text or file-name format byte, and its optional AES-256/128-CBC encryption, whose key is fixed in the tool and whose IV is the first 16 hex digits of MD5(passphrase). Give it the same 1-6 bits, header position, distribution and colours (BMP/PNG) or channels (WAV) chosen when hiding; Auto tries every header position and keeps the one that yields a valid payload, with every colour or channel. It reads 8-, 24- and 32-bit uncompressed BMPs, PNGs holding those pixels, and 8- or 16-bit integer PCM WAVs. Its JPEG (luminance interval) plug-in hides one bit in the mean luminance of each 8x8 block: MD5(passphrase) seeds the interval tables and k (2-40) sets their width, with the header at the top, bottom or signature position. There the passphrase is a table seed, not encryption, and bits, distribution, colours and channels do not apply; the image must be the JPEG SilentEye wrote, because re-saving it destroys the payload. <b>PNG Palette Index Reveal</b> rebuilds the picture stored in an indexed PNG's palette indices: it inflates the image data, undoes the scanline filters and writes the index plane as an 8-bit greyscale PNG, index 0 black and the last palette entry white. When a palette maps several entries to one colour the file renders flat while its indices still hold a bitmap; SilentEye's BMP layout never sees those indices, so this is how such a carrier is viewed. <b>Stegpy Extract</b> reads PNG, BMP, WebP, WAV and JPEG carriers written by stegpy 0.2.0's stegv3 format: bits sit in the colour bytes of every pixel, in a WAV's bytes after the first 10,000, or in JPEG DCT coefficients, with the bit count stored in the first carrier value; a password adds a Fernet layer over a PBKDF2-HMAC-SHA256 key. GIF is refused because stegpy keeps its bits in palette indices, and the carrier must be the file stegpy wrote. Its <b>Video</b> carrier option demuxes stegpy's MP4/MOV output and asks the browser's WebCodecs H.264 decoder for each frame, then reads the (1,2) and (2,1) luminance DCT coefficients of every 8x8 block, majority-votes stegpy's nine repeated bits, and removes the same stegv3 or Fernet layer; it needs Chromium's WebCodecs support and refuses MKV, WebM and AVI. <b>WavSteg Extract</b> reads a WAV written by stego-lsb's WavSteg: it follows the interleaved PCM samples, takes the low bits of each little-endian sample's last byte (the most-significant byte for 16-, 24- and 32-bit audio), and packs them back into bytes. WavSteg has no header, so give it the same LSB count and exact byte count used to hide (or 0 to dump the carrier's whole LSB capacity); it reads 8-, 16-, 24- and 32-bit integer PCM. <b>HiddenWave Extract</b> reads the text carrier written by techchipnet's HiddenWave: one bit in the least-significant bit of every PCM data byte, eight bits per character, ending at the first <code>###</code>, with no password or length field. <b>Stegano Extract</b> reads a PNG or BMP written by Stegano 3.0's LSB module: an ASCII byte count and colon sit in the low bit of each pixel's red, green and blue channels, followed by the message in three bits per pixel, with the similar Generator option and Shift matching the <code>-g</code> and <code>-s</code> used and UTF-8 or UTF-32LE decoding. <b>wbStego4open Extract</b> reads a plaintext carrier written by wbStego4open 4.3: a 24-bit little-endian length, a three-character extension and the file's bytes, either sequential or spread evenly by the tool's distribution option. It reads uncompressed 4-, 8- and 24-bit BMPs, the compatible text/HTML method (eight tab/space bits before each line ending), the standard text method (spaces and NULs) and PDF (the same groups before CRs outside objects). Protected Blowfish/Twofish/CAST/Rijndael carriers and wbStego 2.x/3.x carriers are refused. <b>StegCloak Extract</b> reads a text carrier written by StegCloak 1.1.1: a run of six invisible Unicode code points after one word of the cover, a two-bit alphabet with a Huffman layer for repeated pairs, LZUTF8 compression, AES-256-CTR keyed by PBKDF2-HMAC-SHA512, and an optional HMAC-SHA256. Leave the password empty only for a carrier written with its no-encryption option. <b>Stegify/CloackedPixel/LSBSteg Extract</b> reads the three simple RGB-LSB carriers selected by its Tool option: Stegify v1.2 stores a 30-bit quarter count in its first five pixels and two bits per R, G and B channel in x-then-y order; Cloacked Pixel stores a little-endian AES-256-CBC payload length and IV+ciphertext in scanline RGB order, with SHA-256 of the password as the key and PKCS#7 padding to 32 bytes; LSBSteg stores a 64-bit big-endian length and then the file's bytes in OpenCV's BGR bit-plane order. Cloacked Pixel requires its password; Stegify and LSBSteg do not. <b>StegoShare Extract</b> rejoins the PNG set written by StegoShare 1.01: give it the whole set as a ZIP, or one image when the file fit in a single cover, and it reads each image's low-bit payload (three blue, two green and three red LSBs) and MD5-keyed XOR, drops the first image's 256-byte file-name block and joins the shares in index order. A missing trailing StegoShare image cannot be detected, because the format has no end marker. <b>Steghide Extract</b> reads a carrier written by steghide 0.5.1 or 0.6.0 and detects it by signature: a JPEG (non-zero quantised DCT coefficients), a BMP (1-, 4-, 8- or 24-bit uncompressed pixels), a WAV (8- or 16-bit PCM samples) or an AU (mu-law or 8/16-bit PCM). It rebuilds the passphrase-seeded permutation of that carrier's samples, reads the 24-bit header, and decrypts with the key size libmcrypt reports for that cipher (32 bytes for the Rijndael modules and Twofish, 8 to 256 bytes for the rest). libmcrypt names Rijndael by block size, so the default rijndael-128.cbc payload is AES-256-CBC, while rijndael-192 and rijndael-256 use 24- and 32-byte blocks. It handles <code>-e none</code>; Twofish, Blowfish, CAST-128, CAST-256, DES, 3DES, RC2, xTEA, Serpent, SAFER-SK64, SAFER-SK128, Threeway, LOKI97, GOST and SAFER+ in ECB, CBC, CFB, OFB, NCFB, NOFB and CTR; all three Rijndael block sizes; and Arcfour, PANAMA, WAKE and Enigma in stream mode. It then undoes the optional zlib compression and verifies the CRC32. PANAMA's 32-byte IV is read from the front of its stream-mode ciphertext. Encoding is not offered for any of them. <b>StegoSuite Extract</b> reads a BMP, PNG, GIF or JPEG written by StegoSuite 0.9.4. Its payload layer is shared by every carrier: packed message and file blocks are compressed into a zlib-wrapped DEFLATE stream, encrypted with AES-256-CTR under a PBKDF2-HMAC-SHA1 key (65,536 rounds, 16-byte salt prepended), and prefixed with a three-byte big-endian total length. BMP and PNG put three bits in each point's red, green and blue LSBs, using the vendor's four-diagonal homogeneity filter and password-seeded point shuffle. GIF carries the payload in the palette permutation (GIFShuffle), and JPEG uses StegoSuite's F5 variant, whose Java Random seed is the sum of the password's character codes. Every carrier is encrypted even when the password is empty. Text messages are returned as message.txt and file blocks keep their stored names. The sorted-palette GIF fallback is not read. <b>HStego Extract</b> reads a PNG, PGM, TIFF or JPEG written by HStego 0.6.1 in its HS2 format: PNG, PGM and TIFF carriers keep the payload in spatial least-significant bits spread with syndrome-trellis codes over the colour channels, and JPEG carriers use quantised DCT coefficients. The TIFF path accepts uncompressed 8-bit classic TIFFs with grayscale, RGB or RGBA samples, single or multiple strips, and ignores alpha; compressed, tiled, 16-bit, palette, CMYK and multi-page TIFFs are refused. Three scrypt-derived keys (N=2^18, r=8, p=1) unlock the AES-256-EAX header and payload, and the payload may be compressed. Leave the password empty for a carrier written without one. The recovered bytes come back as hstego.payload.bin. <b>MP3Stego Extract</b> reads an MPEG-1 Layer III file written by MP3Stego 1.1.19: each granule/channel's side-info part2_3_length contributes one payload bit through its parity, and a SHA-1(password) generator selects the positions used. It undoes the SHA-1-derived 3DES-EDE-CBC layer and the gzip compression, returning the original bytes. Only frame headers and side information are read, so no audio decode or bit-reservoir walk is needed. The carrier must be the MP3Stego output itself, and a wrong password normally fails the 3DES padding or gzip header rather than an authentication check. <b>StegX Extract</b> reads a BMP, PNG, WAV, AVI, FLV or MP3 carrier written by StegX 1.1.0: the BMP path reads the LSB modes, which keep two bits in each pixel byte (through the password-seeded random permutation, or sequentially XORed once the pixels or payload pass 50,000 bytes), the EOF mode, which appends the payload after the pixels, and the metadata mode, which inserts it between the header and the pixels and moves the two length fields; the PNG path reads both its EOF mode, with the signature where IEND ends, and its metadata mode, where the payload is split over two tEXt chunks; the WAV path reads both its LSB mode, which StegX only writes for PCM audio and always lays out sequentially with the XOR stream, and its EOF mode, with the signature where the data chunk ends; the MP3 path reads its LSB mode, which keeps three bits in every MPEG frame header and XORs the rebuilt bytes with glibc's rand() stream, and its EOF mode, with the signature after the last frame or ID3v1 tag; the AVI path reads the Junk-chunk mode, where a JUNK marker and the signature follow the RIFF size field, and the FLV path reads both the EOF mode, with the payload after the last tag, and the EOC mode, which spreads the payload over the video tags, permutes their order with the password-seeded shuffle and XORs each block. The signature carries the method, algorithm, payload length, stored file name and, for a carrier made without a user password, the 64-character password StegX generated; the Junk-chunk, EOF and LSB payloads are then unshuffled and XORed with the same password-seeded LCG stream, while the BMP and PNG metadata modes only unshuffle them. Every mode StegX 1.1.0 offers is decoded here. <b>StegX (Delta-Sec) Extract</b> reads the separate StegX 2.x PNG format: Argon2id or PBKDF2 derives a pixel permutation, an HMAC sentinel and a v2/v3 AES-256-GCM header with an optional ChaCha20-Poly1305 wrapper, and the operation also reads matrix-Hamming positions, the default Laplacian adaptive mask, real-half and decoy-half layouts, zlib, Brotli, zstd and bzip2 payloads, and tar bundles. Legacy v1 is behind a switch. Raw-LZMA2, zstd-dictionary, keyfile, YubiKey and HILL-adaptive carriers are refused with a clear error. <b>MobiStego Extract</b> reads a PNG written by Pasquale Paola's Android app: two message bits in the low two bits of every red, green and blue channel, four channels per byte and most-significant bits first, with <code>@!#</code> and <code>#!@</code> framing the text. The app splits the image into 512-pixel blocks only to save memory, so the whole image is scanned. Leave Password empty for a carrier written without one; otherwise enter the same password, because the app derives a 32-byte AES key with SHA-256 and stores AES-256-ECB with PKCS#5 padding as base64 wrapped at 76 columns. The PNG the app saved is lossless; its JPEG copy is not. <b>OpenPuff</b> is not bundled: its carrier layer is closed and undocumented, so a node could not honestly extract it. Native tools such as zsteg and binwalk are separate programs with no browser equivalent, so they are not bundled either.</p>
                <p>The rest of a sweep is already in the operation list, and these reports pipe into it: <b>Strings</b> for printable runs, <b>Extract LSB</b> and <b>View Bit Plane</b> for hidden bit layers, <b>Extract RGBA</b> and <b>Randomize Colour Palette</b> for channel and palette tricks, <b>Extract EXIF</b> for camera metadata, <b>Scan for Embedded Files</b> for signatures at any offset, and <b>Extract Files</b> for carving — all in the page, with nothing uploaded.</p>
            </details>
            <details class="help-section">
                <summary><h3>Canvas, wires and view</h3></summary>
                <ul>
                    <li>Drag a node by its title bar to move it; drag the dotted canvas to pan, or scroll to zoom. <b>Fit</b>, in the bottom-left controls, frames the whole graph.</li>
                    <li>The <b>Map</b> in the top-right corner previews the whole graph: hover the pill to peek, press <kbd>M</kbd> to open and focus it, and it folds itself when the pointer leaves (or on <kbd>Escape</kbd>). Drag the outlined box to move the view, click elsewhere on the map to jump there, and hover a block for its title. While the map has focus the arrow keys move the view (<kbd>Shift</kbd> for a bigger step), <kbd>Enter</kbd> recentres on the selection, and <kbd>+</kbd>/<kbd>−</kbd> zoom the canvas. It is hidden below 900px.</li>
                    <li>Drop an operation from the list <b>onto a wire</b> and it <b>splices</b> in where it landed: the wire splits and both halves reattach to the new node, so a step can be added to the middle of a chain without cutting the wire by hand. It is one undo step, and a node with no main input and output (a Note, a flow-control step, a two-sided tool) is refused and lands beside the wire instead.</li>
                    <li>The <b>chevron</b> in a node's header collapses it. Wires stay connected while collapsed.</li>
                    <li>A <b>Note</b>, from the Graph list, is a sticky note on the canvas: no ports and nothing to run, just somewhere to explain the graph. Click one of the six dots along its bottom edge to tint it; the words and the tint are saved with the graph, and a resized note gives the extra room to its text. Dragging the note card onto a node and <b>dropping</b> it there <b>sticks</b> the note under that node: the card under the pointer is outlined, and letting go turns the note into a caption hanging off that node's bottom edge. The node takes the note's tint, and the caption travels with it through drags, resizes, Snap and Order, is edited right there, and saves as part of the graph. Letting go anywhere else just moves the note. A node wears one caption; the <b>×</b> on it lets the note go and puts it back on the canvas as a card.</li>
                    <li>The <b>eye</b> beside it bypasses the node: its input passes through untouched, so one step can be switched off without unwiring it. The title is struck through while it is bypassed, and clicking the eye again runs it normally. A bypassed node is saved that way, and undo puts it back.</li>
                    <li>The <b>snowflake</b> beside the eye freezes the node: it holds the output it has at that moment and stops running, so an edit upstream cannot overwrite a reference value. The card wears an icy ring while it is frozen and the snowflake stays pressed in; click it again to let the node run. A freeze lasts for this session only — it is not written into the save, so a reload runs the node afresh.</li>
                    <li>Drag the bottom-right corner of a node to resize it. A long output scrolls inside the node instead of forcing it open, so it can be shrunk right down to a readable minimum. Double-click a title to rename any node, an operation or a function instance included.</li>
                    <li><b>Snap</b>, beside Fit in the bottom-left controls, is a toggle. Turning it on puts every node on the graph back on the nearest grid dot and then keeps them there: dragged nodes track the grid as they move. It lights up while it is holding and the setting is remembered, so a reload comes back snapped. The same controls are the function editor's controls: Fit, Snap and zoom act on whichever graph is open.</li>
                    <li>Click a wire to select it — an <b>×</b> appears in the middle. Click the × to remove it, or double-click the wire.</li>
                    <li>The sun or moon icon in the sidebar switches between dark and light, and the choice is remembered. The gear's <b>Color theme</b> section changes the palette the whole editor is drawn in.</li>
                    <li>On a phone the node list and the symbol alphabets are <b>drawers</b>: the two icons at either end of the toolbar open them, and placing a node closes the drawer again so the canvas comes back.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Several nodes at once</h3></summary>
                <ul>
                    <li><kbd>Shift</kbd>+click a node to add it to the selection, or click it again to take it back out.</li>
                    <li><kbd>Shift</kbd>+drag on the empty canvas draws a box and selects everything it touches.</li>
                    <li>Dragging any selected node moves the whole selection, and <kbd>Delete</kbd> removes all of it with its wires.</li>
                    <li><kbd>Ctrl</kbd>+<kbd>C</kbd>, <kbd>Ctrl</kbd>+<kbd>X</kbd> and <kbd>Ctrl</kbd>+<kbd>V</kbd> copy, cut and paste the selection. The same JSON goes to your system clipboard, so a fragment can be pasted into another tab or a file and pasted back in.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Functions</h3></summary>
                <p>A function is a graph of your own: build a body once, then place it like any other node. Press <b>New function</b> at the top of the node list to create one and its editor opens. Inside, the <b>Function input</b> node declares what the function takes — rename each row, give it a sample value, and add as many rows as you need — up to 32 inputs and 32 outputs on one function. Wire those into your body, and wire the body into the <b>Function output</b> node, which declares what it hands back. <b>Run test</b> tries the body on its sample values.</p>
                <p>The editor window is the <b>same canvas</b> pointed at the definition, with its own <b>node list</b> down the right side — the same operations, search and gestures as the sidebar. The <b>Nodes</b> button in the header tucks the list away when you want the whole width for the canvas.</p>
                <p>Press <b>Done</b> and the function appears in the node list: click or drag it onto the canvas to place an instance, which has one input port per declared input and one output port per declared output. Editing the definition updates every instance — the pencil in an instance's head (or the one beside the function in the node list) reopens the editor. A function cannot call itself, and definitions are saved inside the graph file, so a shared file keeps its functions.</p>
                <p>Wiring a bundle into an <b>instance</b> runs the function once per entry and hands each declared output back as a bundle of the results. Two bundles wired into two inputs are <b>zipped</b>: run one takes entry 1 of both, run two takes entry 2 of both, and so on — so a function that needs a name and a key can be applied to two lists in step. When the lists differ in length the longer one decides, and an input whose list has run out gets an empty value.</p>
                <p>Each declared input carries a <b>test sample</b>, which is what the body runs on when you press <b>Run test</b>. A sample can be <b>Text</b> you type, a <b>File</b> you attach, or a value <b>piped in</b> from a node in the body — wire something into the port on the sample row and it takes over. That is how a fixture is derived: build the value with nodes, pipe it in, and every instance can fall back to it. A function that works on an image, an archive or any other bytes can be tested on the real thing from inside the editor.</p>
                <p>Tick <b>Can be typed in</b> on a declared input and every instance of the function grows a box for it, so a constant can be typed straight onto the node instead of needing something wired into the port. The box shows the input's test sample as its <b>default</b>, so you can see the value an untouched instance will run on; typing in the box overrides it, emptying the box puts the default back, and a wire into the port overrides both.</p>
            </details>
            <details class="help-section">
                <summary><h3>Running and shortcuts</h3></summary>
                <p>With <b>Auto-run</b> on, the graph re-runs as you edit; <b>Run</b> forces a fresh pass. On a Mac, <kbd>⌘</kbd> works wherever <kbd>Ctrl</kbd> is listed. The gear in the sidebar opens <b>Settings</b>, where each canvas key can be rebound: click the key, press the one you want, and the choice is remembered in this browser. A key already in use swaps with the action that had it, and <b>Reset to defaults</b> puts every key back. A switch over the list turns the whole canvas key set <b>on</b> or off: it starts <b>off</b>, so none of those single letters does anything until you switch it on, while the arrows, <kbd>Enter</kbd>, <kbd>Escape</kbd>, <kbd>Delete</kbd> and <kbd>1</kbd>–<kbd>9</kbd> are always on. The same panel carries the <b>color theme</b>: eight palettes — Folio, Ember, Nordic, Forest, Plum, Graphite, Ocean and Honey — each with a light and a dark reading.</p>
                <ul class="help-keys">
                    <li><kbd>Ctrl</kbd>+<kbd>K</kbd> opens the command palette: run, fit, save, share, or jump to any operation, node, function or symbol cipher. Add <kbd>Shift</kbd> with one node selected and the same box <b>replaces</b> that node instead of adding another: the node keeps its place on the canvas, its input and output wires stay connected where the replacement has the same ports, and Enter on a command row still just runs the command. With one node selected it also offers that node's <b>inverse</b>: type “inverse” and pick <b>Insert inverse</b> to put the operation that undoes that step right after it — <b>From Base64</b> after a <b>To Base64</b>, <b>Leet Decode</b> after <b>Leet Encode</b>, <b>AES Decrypt</b> after <b>AES Encrypt</b> — wired to its output and carrying the settings both steps share, or open the box with <kbd>Shift</kbd> and the same row swaps the node for its inverse in place. The partner is found by name, so every operation with an opposite in the library has one: To/From, Encode/Decode, Encrypt/Decrypt, Compress/Decompress, Escape/Unescape, Serialize/Deserialize, or a conversion that reads back the other way, like <b>JSON to CSV</b> after <b>CSV to JSON</b>. A step with no inverse — a hash, a parser — says so instead of guessing. With one <b>wire</b> selected instead, a node-shaped pick goes <b>into</b> that wire: it splits and the new step sits at the middle of the curve, the same splice as dropping it there. A node with no main input and output cannot go into a wire, so it is added where the pointer is and says why.</li>
                    <li><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>I</kbd> adds the inverse of the selected node without opening the palette: one node selected, and the operation that undoes it is put right after it, wired to its output and carrying the settings both steps share. Add <kbd>Shift</kbd> and the node is swapped for its inverse in place instead. A step with no inverse says so instead of guessing.</li>
                    <li><kbd>Ctrl</kbd>+<kbd>Enter</kbd> runs the graph</li>
                    <li><kbd>Ctrl</kbd>+<kbd>S</kbd> saves in this browser</li>
                    <li><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> downloads the graph</li>
                    <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes; add <kbd>Shift</kbd> to redo</li>
                    <li><kbd>Ctrl</kbd>+<kbd>C</kbd>, <kbd>Ctrl</kbd>+<kbd>X</kbd> and <kbd>Ctrl</kbd>+<kbd>V</kbd> copy, cut and paste</li>
                    <li><kbd>Delete</kbd> or <kbd>Backspace</kbd> removes the selection or a wire</li>
                    <li><kbd>Escape</kbd> closes a panel, cancels a wire, clears the selection</li>
                    <li><kbd>Shift</kbd>+click or drag adds to the selection</li>
                    <li><kbd>Arrow keys</kbd> walk between cards; <kbd>Enter</kbd> opens a card's ports, the arrows choose one and <kbd>Enter</kbd> picks it, or press <kbd>1</kbd>–<kbd>9</kbd> to pick a port straight away. Pick an output, move to another card and pick an input to wire the two. <kbd>Shift</kbd>+arrows move the selection instead of walking to another card, and with nothing selected they pan the camera like <kbd>I</kbd> <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd>. <kbd>Shift</kbd>+<kbd>E</kbd> opens a function card's own canvas, and pressing it again inside a function brings you back to the graph. <kbd>E</kbd> chooses a box on the card to type in — arrows move between boxes, <kbd>Enter</kbd> starts typing (or presses a toggle) and <kbd>Escape</kbd> leaves the box. <kbd>W</kbd> steps through the wires on the card so <kbd>Delete</kbd> can remove one. <kbd>I</kbd> <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd> move the camera over the graph, and <kbd>−</kbd> and <kbd>=</kbd> zoom out and in. <kbd>B</kbd> bypasses, <kbd>F</kbd> freezes and <kbd>M</kbd> folds the card the cursor is on, or every selected card. <kbd>Delete</kbd> removes the card the cursor is on and steps to the card nearest it; <kbd>Escape</kbd> backs out. Everything in this row except the arrows, <kbd>Enter</kbd>, <kbd>Escape</kbd>, <kbd>Delete</kbd> and <kbd>1</kbd>–<kbd>9</kbd> is behind one switch in <b>Settings</b>, off until you turn it on.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Graphs and files</h3></summary>
                <p>The <b>File</b> menu in the toolbar keeps your graphs. <b>Load</b> lists everything saved in this browser, newest first — click one to open it, or use the trash to delete it. <b>New blank graph</b> and <b>Browse examples…</b> replace whatever is on the canvas; the saved graphs stay.</p>
                <p><b>Browse examples…</b> opens the gallery: ready-made graphs for a ROT13 round trip, Base64 and Morse chains, a JWT, a symbol alphabet, an Fstring, a hex decode, the AES example and a steganography graph with OpenStego, JPHide, StegoShare, StegFS, OutGuess, JSteg, F5, SNOW, WavSteg, HiddenWave, Stegano, wbStego4open, StegCloak, SilentEye, stegpy, DeepSound, steghide, StegoSuite, HStego, StegX, Gifshuffle, StegoLSB, Hide4PGP, DIIT, Hide In Picture and Stegify/Cloacked Pixel/LSBSteg extractions, including an OpenStego image that hides another image, a StegFS volume hiding a text file, an OutGuess 0.2 cow JPEG, a JSteg budgie JPEG, an F5 JPEG whose password-seeded coefficient permutation hides a note, a SNOW text carrier whose visible winter ASCII art hides a small snowman drawing in its trailing whitespace, a WavSteg WAV whose least-significant sample bits carry a short note, a HiddenWave WAV whose PCM data bytes carry a short text message ending in its ### marker, a Stegano PNG whose red, green and blue low bits carry a length-prefixed message, a wbStego4open 24-bit BMP whose pixel bytes carry a text file with its three-character extension, and a StegCloak cover whose invisible characters hide an encrypted note. Each one opens as an ordinary graph with its wires in place, so it can be taken apart, renamed and saved like anything else.</p>
                <p><b>Save</b> keeps the graph under its name: <b>Save “name”</b> overwrites it and <b>Save as…</b> saves it under another name. A graph with no name asks for one, and the name it is saved under shows at the top of the menu. Separately, the canvas is autosaved as you work, so a reload brings back exactly what you had even if you never named it.</p>
                <p><b>Import</b> opens a <code>.json</code> graph file and <b>Export</b> downloads the current graph, or every saved graph in one file. Everything runs in this page — no data leaves it.</p>
                <p><b>Copy as CyberChef recipe</b> and <b>Paste a CyberChef recipe…</b>, in the File menu, move a straight chain of operations between CipherFlow and CyberChef. The copy writes the same JSON CyberChef's own Copy recipe button does — operation names, typed arguments, and a bypassed step as a disabled one — and the paste builds that chain left to right with its arguments filled in. Only one unbranched chain travels: a wire into an argument, a branch, a bundle or a CipherFlow-only operation is refused with a message rather than quietly dropped.</p>
                <p><b>Copy share link</b> puts the graph in the address bar as a link, compressed and encoded after the <code>#</code> — the part a browser never sends to the server. Opening one asks before it replaces the canvas; attached file bytes are not included, because a link is too small to carry them.</p>
            </details>
            <details class="help-section">
                <summary><h3>Checking the operations</h3></summary>
                <p>The <b>flask</b> icon in the sidebar opens the verification lab: known-answer vectors, encode/decode round-trips and graph-wiring checks for every operation. <b>Run all checks</b> sweeps the lot; search or filter first and <b>Run visible</b> covers just those rows, while <b>Retry failures</b> re-runs what came back red. Results are kept in this browser, so closing the tab does not lose a long run, and the flask carries a count of unresolved failures. The filter beside the search narrows the rows to the <b>Known-answer</b> vectors, the <b>Live probes</b> or the <b>Recreated ops</b> — the dCode and CacheSleuth alphabets — so the recreated work is never mixed in with the built-in checks.</p>
            </details>
            <div class="help-section help-contact">
                <h3>Contact</h3>
                <p>CipherFlow is built and looked after by <b>Celesteisscool</b>. A bug, an operation that gives a wrong answer, an idea, or a cryptogram that will not come out — Discord is the way to reach me.</p>
                <div class="contact-gate" id="contactGate">
                    <button class="btn-primary" id="contactReveal" type="button">Reveal my Discord</button>
                    <a class="btn-secondary" href="https://github.com/Celesteisscool/CipherFlow/issues/new" target="_blank" rel="noopener noreferrer">Open an issue on GitHub</a>
                </div>
                <div class="contact-ask" id="contactAsk" hidden>
                    <p>Have you read the whole help panel?</p>
                    <div class="contact-ask-actions">
                        <button class="btn-secondary" id="contactRead" type="button">Yes, all of it</button>
                        <button class="btn-secondary" id="contactNotYet" type="button">Not yet</button>
                    </div>
                </div>
                <div class="contact-card" id="contactCard" hidden>
                    <span class="contact-label">Discord</span>
                    <code class="contact-handle" id="contactHandle">Celesteisscool</code>
                    <button class="btn-secondary" id="contactCopy" type="button">Copy</button>
                    <p class="contact-note">Discord asks for a short reason when a friend request is sent. Put something about CipherFlow in it — the cipher you were working on, the bug you hit, this page — so the request is clearly from here rather than from nowhere.</p>
                    <p class="contact-also">No Discord? <a href="https://github.com/Celesteisscool/CipherFlow/issues/new" target="_blank" rel="noopener noreferrer">Open an issue on GitHub</a> instead — bugs, wrong answers and ideas all get read there.</p>
                </div>
            </div>
        </div>
    </div>
</div>

<div class="modal" id="settings" hidden>
    <div class="settings-card" role="dialog" aria-modal="true" aria-labelledby="settingsTitle">
        <div class="help-head">
            <div>
                <div class="lab-kicker">CipherFlow</div>
                <h2 class="lab-title" id="settingsTitle">Settings</h2>
                <p class="lab-sub">Pick a color theme, switch the canvas keys on, or click a key and press the one you want. All of it is saved in this browser.</p>
            </div>
            <button class="icon-button lab-close" id="settingsClose" title="Close"></button>
        </div>
        <div class="settings-body">
            <details class="settings-group" open>
                <summary>Color theme</summary>
                <div class="palette-list" id="paletteList" role="group" aria-label="Color theme"></div>
                <p class="kb-fixed">Each palette is drawn light or dark, so the sun and moon button in the sidebar still switches between the two readings. The choice is saved in this browser.</p>
            </details>
            <details class="settings-group">
                <summary>Controls</summary>
                <div class="kb-master">
                        <span class="kb-master-text"><b>Canvas keys</b><small>Power-user shortcuts: E, W, B, F, M, R, I, J, K, L, −, = and Shift+E</small></span>
                        <button type="button" class="switch kb-all" id="kbAllSwitch" role="switch" aria-checked="false" aria-label="Canvas keys" title="Canvas keys are off: click to switch them on"></button>
                    </div>
                    <div class="kb-bind-list" id="kbBindList"></div>
                <p class="kb-hint" id="kbHint"></p>
                <p class="kb-fixed">The switch above starts off, so none of these keys does anything until you turn it on. The arrows, <kbd>Enter</kbd>, <kbd>Escape</kbd>, <kbd>Delete</kbd> and <kbd>1</kbd>–<kbd>9</kbd> are always on and cannot be rebound: they are how a card, a port pick or a box is left.</p>
            </details>
        </div>
        <div class="settings-foot">
            <span class="settings-version" title="CipherFlow version ${APP_VERSION}">CipherFlow v${APP_VERSION}</span>
            <button class="btn-secondary" id="kbReset" type="button">Reset to defaults</button>
            <button class="btn-primary" id="settingsDone" type="button">Done</button>
        </div>
    </div>
</div>

<input type="file" id="openFileInput" accept="application/json,.json" hidden>
<div id="toasts"></div>

<script type="application/json" id="symbolIndex">${jsonForScript(JSON.stringify(symbolIndex))}</script>

<script type="application/json" id="metaData">${jsonForScript(meta)}</script>

<script>
${tagMath}
</script>

<script>
${chessJs}
</script>

<script>
${magicIdentify}
</script>

<script>
${magicCore}
</script>

<script>
${shareLink}
</script>

<script>
${app}
</script>
</body>
</html>
`;

fs.mkdirSync(EDITOR_DIR, {recursive: true});
fs.writeFileSync(OUT, html);
console.log("wrote", OUT, (html.length / 1024 / 1024).toFixed(2), "MB");

// Simple CipherFlow ---------------------------------------------------------
// The site's front page: one centred column, the same shared scripts, a smaller stylesheet,
// and no analytics. Its assets are fetched from assets/ beside this page at the site root;
// the node editor lives at Advanced/.
const simpleHtml = `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<script>
/* Graph links made while the editor was the root page carry the graph in the fragment.
 * A fragment never reaches the server, so forward it before this page boots. */
(function () {
    if (/^#g=/.test(location.hash || "")) location.replace("Advanced/" + location.hash);
})();
</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#ecece8" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b0d10" media="(prefers-color-scheme: dark)">
<link rel="icon" type="image/svg+xml" href="${faviconHref("#17181a", "#f8f8f5")}">
<link rel="icon" type="image/svg+xml" href="${faviconHref("#eef0f4", "#14171c")}" media="(prefers-color-scheme: dark)">
<script>
// Match the editor: apply the saved theme and palette before the first paint.
(function () {
    try {
        var t = localStorage.getItem("cipherflow.theme.v1") ||
            (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
        document.documentElement.dataset.theme = t;
        var p = localStorage.getItem("cipherflow.palette.v1");
        if (p && p !== "default") document.documentElement.dataset.palette = p;
    } catch (e) { /* storage unavailable; keep the default */ }
})();
</script>
<title>CipherFlow</title>
<meta name="description" content="Paste text or drop a file and let CipherFlow Magic find what it is. Everything runs in your browser.">
<meta name="cipherflow-version" content="${APP_VERSION}">
<link rel="stylesheet" href="assets/simple.css">
<noscript><style>.simple-shell{display:none !important}</style></noscript>
</head>
<body>
<noscript>
    <div class="simple-noscript card">
        <h1>CipherFlow needs JavaScript</h1>
        <p>The page runs entirely in your browser. Enable JavaScript and reload to use it.</p>
    </div>
</noscript>
<div class="simple-shell">
    <header class="simple-head">
        <div class="simple-brand">
            <span class="simple-mark" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="4" cy="3.2" r="1.55"/><circle cx="12" cy="8" r="1.55"/><circle cx="4" cy="12.8" r="1.55"/><path d="M5.5 3.9 10.4 7.1M5.5 12.1 10.4 8.9"/></svg></span>
            <div>
                <h1>CipherFlow</h1>
                <p id="simpleSubtitle">Paste text or drop a file — Magic finds what it is.</p>
            </div>
        </div>
        <div class="simple-controls">
            <div class="seg" role="group" aria-label="Mode">
                <button type="button" class="on" data-direction="decode" aria-pressed="true">Decode</button>
                <button type="button" data-direction="encode" aria-pressed="false">Encode</button>
            </div>
            <button class="icon-button" id="simpleTheme" type="button" title="Switch to dark mode" aria-label="Switch to dark mode"></button>
            <div class="simple-settings-wrap">
                <button class="icon-button" id="simpleSettingsBtn" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="simpleSettings" title="Settings" aria-label="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
                <div class="simple-settings" id="simpleSettings" role="dialog" aria-label="Settings" hidden>
                    <div class="simple-settings-head">
                        <b>Settings</b>
                        <button class="icon-button" id="simpleSettingsClose" type="button" title="Close settings" aria-label="Close settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
                    </div>
                    <p class="simple-settings-label">Color theme</p>
                    <div class="palette-list" id="simplePaletteList" role="group" aria-label="Color theme"></div>
                    <p class="simple-settings-note">Each palette is drawn light or dark; the sun and moon button switches the reading.</p>
                </div>
            </div>
            <a class="btn-secondary simple-advanced" href="Advanced/" title="Open the node editor"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>Advanced</a>
        </div>
    </header>

    <main>
        <section class="card simple-card" aria-labelledby="inputTitle">
            <h2 id="inputTitle" class="sr-only">Input</h2>
            <div class="tabs" role="tablist" aria-label="Input">
                <button type="button" role="tab" id="tabText" aria-controls="panelText" aria-selected="true" tabindex="0" data-tab="text">Text</button>
                <button type="button" role="tab" id="tabFiles" aria-controls="panelFiles" aria-selected="false" tabindex="-1" data-tab="files">Files</button>
            </div>

            <div class="tab-panel" id="panelText" role="tabpanel" aria-labelledby="tabText">
                <label class="sr-only" for="simpleText">Text to explain</label>
                <textarea id="simpleText" rows="8" spellcheck="false" placeholder="Paste ciphertext, encoded text, or anything you want Magic to explain…"></textarea>
                <div class="simple-meta"><span id="byteCount">0 bytes</span><span id="byteWarn" class="warn" hidden>Only the first 4,000 bytes are swept.</span></div>
                <div class="field">
                    <div class="field-head">
                        <label for="textKey">Key (optional)</label>
                        <span class="field-tools">
                            <button class="swap-btn" id="swapTextKey" type="button" aria-label="Swap the text and the key" title="Swap the text box and this key">Swap</button>
                            <button class="swap-btn key-add" id="addTextKey" type="button" aria-label="Add another key" title="Add another key">+</button>
                        </span>
                    </div>
                    <div class="key-list" id="textKeyList">
                        <div class="key-row">
                            <input id="textKey" data-text-key type="text" autocomplete="off" spellcheck="false" placeholder="Passphrase, password or key">
                            <button class="key-remove" data-key-remove type="button" title="Remove this key" aria-label="Remove this key"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
                        </div>
                    </div>
                    <p class="hint">Used by keyed ciphers and password-protected steganography. A second key re-runs only the keyed ciphers, once with each key.</p>
                </div>
                <div class="field" id="depthField">
                    <span class="label" id="depthLabel">Search depth</span>
                    <div class="seg simple-depth" role="group" aria-labelledby="depthLabel">
                        <button type="button" class="on" data-depth="quick" aria-pressed="true">Quick</button>
                        <button type="button" data-depth="thorough" aria-pressed="false">Thorough</button>
                    </div>
                    <p class="hint" id="depthHint">Sweeps the base library and the deep families.</p>
                </div>
                <div class="simple-actions">
                    <button class="btn-primary" id="runBtn" type="button" aria-keyshortcuts="Control+Enter Meta+Enter" disabled>Run Magic</button>
                </div>
                <div class="encode-tools" id="encodePanel" hidden>
                    <label class="sr-only" for="encoderSearch">Search encoders</label>
                    <input id="encoderSearch" type="search" autocomplete="off" spellcheck="false" placeholder="Search encoders — base64, hex, morse…">
                    <div class="encode-head"><span>Encoders</span><span id="encoderCount"></span></div>
                    <ul class="result-list encode-list" id="encoderList" aria-label="Encoders"></ul>
                    <p class="encode-empty" id="encoderEmpty" role="status" hidden></p>
                    <form class="decoder-config encode-config" id="encoderConfig" hidden></form>
                </div>
            </div>

            <div class="tab-panel" id="panelFiles" role="tabpanel" aria-labelledby="tabFiles" hidden>
                <input id="fileInput" type="file" multiple hidden>
                <div class="file-drop-row">
                    <button class="drop-zone" id="dropZone" type="button"><span class="drop-full">Drop files here, or <b>choose files</b></span><span class="drop-short">Choose files</span></button>
                    <button class="btn-secondary paste-files-btn" id="pasteFilesBtn" type="button" title="Paste an image or copied file from the clipboard (Ctrl+V)" aria-label="Paste an image or copied file from the clipboard"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="4" rx="1.5"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/></svg>Paste</button>
                </div>
                <p class="simple-error" id="fileError" role="status" hidden></p>
                <p class="paste-status" id="pasteStatus" role="status" hidden></p>
                <div class="file-queue-layout" id="fileQueueLayout">
                    <div class="file-queue-main">
                        <ul class="file-list" id="fileList"></ul>
                        <p class="empty-files" id="emptyFiles">No files yet. Drop or paste one above.</p>
                    </div>
                    <aside class="file-inspector" id="fileInspector" aria-labelledby="fileInspectorTitle" hidden>
                        <div class="file-inspector-head">
                            <div class="file-inspector-title">
                                <p class="file-inspector-kicker">File inspector</p>
                                <h3 class="file-inspector-name" id="fileInspectorTitle"></h3>
                            </div>
                            <button type="button" class="file-inspector-close" id="fileInspectorClose" title="Close inspector" aria-label="Close file inspector">×</button>
                        </div>
                        <div class="file-inspector-body" id="fileInspectorBody"></div>
                    </aside>
                </div>
                <div class="field">
                    <label for="filesKey">Key for these files (optional)</label>
                    <input id="filesKey" type="text" autocomplete="off" spellcheck="false" placeholder="Passphrase, password or key">
                    <p class="hint">Used by keyed ciphers and password-protected steganography.</p>
                </div>
                <div class="simple-actions">
                    <button class="btn-primary" id="runSelectedBtn" type="button" aria-keyshortcuts="Control+Enter Meta+Enter" disabled>Run selected</button>
                    <button class="btn-secondary" id="runAllFilesBtn" type="button" disabled>Run all (0)</button>
                </div>
            </div>
            <p class="library-status" id="libraryStatus" role="status">Loading the library…</p>
        </section>

        <div class="run-progress" id="runProgress" role="status" aria-live="polite" aria-atomic="false" hidden>
            <span class="run-bar" aria-hidden="true"></span>
            <p id="runProgressText"></p>
        </div>

        <section class="card simple-answer" id="answerCard" hidden aria-labelledby="answerTitle">
            <h2 class="sr-only" id="answerTitle" tabindex="-1">Answer</h2>
            <div id="answerBody" hidden>
                <div class="answer-head">
                    <div class="answer-title"><span class="answer-op" id="answerOp"></span><span class="answer-args" id="answerArgs"></span></div>
                    <div class="answer-side"><span class="answer-pill" id="answerPill" hidden></span><span class="answer-track" aria-hidden="true"><span class="answer-bar" id="answerBar"></span></span><span class="answer-score" id="answerScore"></span></div>
                </div>
                <div class="answer-media" id="answerMedia" hidden></div>
                <pre class="answer-text" id="answerText" tabindex="0"></pre>
                <div class="answer-binary" id="answerBinary" hidden>
                    <span class="file-icon answer-binary-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg></span>
                    <span class="binary-copy"><span class="binary-name" id="answerBinaryName"></span><span class="binary-size" id="answerBinarySize"></span></span>
                </div>
                <pre class="answer-hex" id="answerHex" tabindex="0" hidden></pre>
                <p class="answer-note" id="answerNote" hidden></p>
                <div class="answer-actions">
                    <button class="btn-secondary" id="copyAnswer" type="button" disabled>Copy</button>
                    <button class="btn-secondary" id="downloadAnswer" type="button" disabled>Download</button>
                    <button class="btn-secondary" id="answerAsText" type="button" hidden>Try as text</button>
                    <a class="btn-secondary" id="openInEditor" href="Advanced/" hidden>Open in editor</a>
                </div>
            </div>
            <p class="answer-error" id="answerError" role="alert" hidden></p>
            <button class="btn-secondary answer-retry" id="retryBtn" type="button" hidden>Retry</button>
            <div class="answer-warning" id="answerWarning" role="status" hidden></div>
            <div class="encode-tools decoder-tools" id="decoderPanel">
                <label class="sr-only" for="decoderSearch">Search decoders</label>
                <input id="decoderSearch" type="search" autocomplete="off" spellcheck="false" placeholder="Magic didnt find your cipher? Search here to use any cipher we have">
                <div class="encode-head" id="decoderHead" hidden><span>Decoders</span><span id="decoderCount"></span></div>
                <ul class="result-list encode-list" id="decoderList" aria-label="Decoders"></ul>
                <p class="encode-empty" id="decoderEmpty" role="status" hidden></p>
                <form class="decoder-config" id="decoderConfig" hidden></form>
            </div>
            <div class="results-head" id="resultsHead"><span>Results</span><span id="resultCount"></span></div>
            <ol class="result-list" id="resultList"></ol>
            <p class="results-pending" id="resultsPending" role="status" hidden>Testing the library — rankings appear here as results arrive…</p>
            <div class="results-empty" id="resultsEmpty" role="status" hidden>
                <p>Nothing in the library produced usable output for this input.</p>
                <p class="results-hint">Try a longer input, add a key, or open the editor.</p>
            </div>
            <button class="btn-secondary show-more" id="showMore" type="button" hidden>Show 30 more</button>
        </section>

        <footer class="simple-foot">
            <p>Nothing leaves this page. CipherFlow · v<span id="simpleVersion">${APP_VERSION}</span></p>
            <p><a href="Advanced/">Open the node editor</a></p>
        </footer>
    </main>
    <button class="back-to-top" id="backToTop" type="button" title="Back to top" aria-label="Back to top" hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
    </button>
</div>
<script src="assets/magic-identify.js"></script>
<script src="assets/magic-core.js"></script>
<script src="assets/share-link.js"></script>
<script src="assets/simple.js"></script>
</body>
</html>
`;
// /Simple/ was the public home of this page before the flip. GitHub Pages cannot answer with
// a 301, so the old path carries a redirect instead: the inline script keeps a graph hash (it
// reaches the root forwarder and then /Advanced/), and the meta refresh is the no-JavaScript
// fallback. The canonical link tells search engines where the page actually lives now.
const simpleRedirectHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>CipherFlow</title>
<link rel="canonical" href="../">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=../">
<script>location.replace("../" + location.hash);</script>
</head>
<body>
<p>Simple mode is now CipherFlow's front page. <a href="../">Continue to CipherFlow</a>.</p>
</body>
</html>
`;
fs.mkdirSync(path.join(ROOT, "Simple"), {recursive: true});
fs.writeFileSync(path.join(ROOT, "Simple", "index.html"), simpleRedirectHtml);
fs.writeFileSync(path.join(ROOT, "index.html"), simpleHtml);
console.log("wrote index.html (Simple)", (simpleHtml.length / 1024).toFixed(1), "KB", "and Simple/index.html (redirect)");
console.log("worker", worker.length, "modules", modules.length);
