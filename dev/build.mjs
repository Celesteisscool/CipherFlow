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
                <summary><h3>Quick start</h3></summary>
                <ul>
                    <li><b>Add a node:</b> click an item in the left list, drag it onto the canvas, or search for it.</li>
                    <li><b>Connect nodes:</b> drag from a circle on the right of one node (output) to a circle on the left of another (input).</li>
                    <li><b>Start and finish:</b> <b>Text Input / Output</b> and <b>File Input / Output</b> do both. With nothing wired in, type or drop a file. With data wired in, they show the result. There is no separate output node.</li>
                    <li><b>Run:</b> with <b>Auto-run</b> on, the graph updates as you edit. Press <b>Run</b> or <kbd>Ctrl</kbd>+<kbd>Enter</kbd> to run now.</li>
                </ul>
                <p>New here? Click <b>Take the tour</b> for a short walkthrough, or press <b>?</b> in the sidebar to reopen this panel.</p>
            </details>
            <details class="help-section">
                <summary><h3>Canvas and nodes</h3></summary>
                <ul>
                    <li>Drag the empty canvas to pan. Scroll to zoom. <b>Fit</b> frames the whole graph, and <b>Snap</b> keeps nodes on a grid.</li>
                    <li>Drag a node by its title bar to move it. Drag its bottom-right corner to resize it. Double-click the title to rename it.</li>
                    <li>The <b>chevron</b> in a node header collapses it. Wires stay connected.</li>
                    <li>The <b>eye</b> bypasses a node, passing its input straight through. The <b>snowflake</b> freezes a node and holds its current output until you unfreeze it (this session only).</li>
                    <li>Click a wire to select it, then click <b>×</b> or double-click to delete it. Drop an operation onto a wire to splice it into the chain.</li>
                    <li><b>Note</b> adds a sticky note with no ports. Drag a note onto a node to attach it as a caption. Click a dot on the note to tint it.</li>
                    <li>The <b>Map</b> in the top-right corner shows the whole graph. Hover it to peek, or press <kbd>M</kbd> to open it and move around. It is hidden on small screens.</li>
                    <li>On phones, the node list and symbol list open as drawers from the toolbar icons.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Operations and arguments</h3></summary>
                <p>Each operation has a box for its main input and a port for every argument. Type into a box, or wire a value into its port. A wire wins over a typed value. Wired numbers, switches and dropdowns use the value from the wire.</p>
                <ul>
                    <li><b>Join</b> combines several wires in order, with an optional separator.</li>
                    <li><b>Diff</b> compares <b>Expected</b> with <b>Actual</b> and marks every difference.</li>
                    <li><b>Fstring</b> builds a string from slots like <code>Hello {input1}</code>.</li>
                    <li><b>Math</b> evaluates arithmetic over wired numbers, with slots like <code>{input1} + {input2}</code>.</li>
                    <li><b>Switch</b> is a lookup table: wire a value in, add cases, and set an <em>otherwise</em> value. With no match and no otherwise, the input passes through.</li>
                    <li><b>Gate</b> waits for a click before passing data on. It also lets a loop run one step per click.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Lists (bundles)</h3></summary>
                <p>A <b>bundle</b> is a list on one thick wire. The bundle nodes sit in the <b>Bundles</b> group at the top of the node list.</p>
                <ul>
                    <li><b>Compact</b> collects up to 32 values into one bundle. Empty ports can take a typed value. Rename any port label.</li>
                    <li><b>Expand</b> splits a bundle back into separate outputs. Extra values are dropped.</li>
                    <li><b>Fork</b> splits text into parts on a chosen character and puts them on a bundle.</li>
                    <li><b>Pick</b> takes one value from a bundle by <b>Index</b> (1 is the first).</li>
                </ul>
                <p>An operation with a bundle input runs once per item and returns a bundle. Two bundles are paired by index. A single value is repeated for every item.</p>
            </details>
            <details class="help-section">
                <summary><h3>Preview and output</h3></summary>
                <p>Output boxes have <b>Text</b>, <b>Raw</b> and <b>Hex</b> views and a <b>Full</b> button to see the whole result. Image results show an <b>Image</b> view. Use the copy and save buttons to keep a result.</p>
            </details>
            <details class="help-section">
                <summary><h3>Symbol alphabets</h3></summary>
                <p>Open the <b>Symbols</b> tab on the left edge of the canvas for 353 symbol alphabets and 11,915 glyphs. Search by name or filter with the tag pills. Click a row to add that alphabet as a node.</p>
                <p>In the node, click tiles to build the text, or type directly in the box. <b>Clear</b> empties it. Where both sources provide art, use <b>Source</b> to choose CacheSleuth or dCode. On dCode nodes, <b>Variant</b> shows a solved mapping when one exists.</p>
            </details>
            <details class="help-section">
                <summary><h3>Magic</h3></summary>
                <p><b>Magic</b> is the wand node in the <b>Graph</b> group. It tries many operations on the input, ranks the results, and sends the row you click downstream. For text files it adds text-steganography decoders. For binary files it tries only extractors that match the file type.</p>
                <p>Results get a tier: <b>Confirmed</b>, <b>Likely</b>, <b>Possible</b> or <b>Runners-up</b>. Only Confirmed or Likely clears the warning. Options include <b>Show top</b> (up to 100 rows), <b>Scope</b>, <b>Include slow operations</b>, <b>Key</b>, <b>Include encoders</b>, <b>Search depth</b> (1–10) and <b>Include stego</b>. Higher depth tries more combinations and takes longer. While Magic runs, <b>Run</b> becomes <b>Stop</b>; stopping keeps the rows found so far. Unsafe, slow or random operations are skipped automatically.</p>
            </details>
            <details class="help-section">
                <summary><h3>Steganalysis and steganography</h3></summary>
                <p>The <b>Multimedia</b> group has audits that each return a text report:</p>
                <ul>
                    <li><b>PNG Chunks</b> lists every PNG chunk, its length and CRC, and any data after the end.</li>
                    <li><b>PDF Scan</b> shows structure, metadata, risky markers and data after the last EOF.</li>
                    <li><b>Image Info</b> reports format, size, frames and metadata for PNG, JPEG, GIF, WebP and BMP.</li>
                    <li><b>Spectrogram</b> draws audio as a frequency plot. Scroll to zoom time, hold <kbd>Shift</kbd> while scrolling to zoom frequency, drag to move and double-click to fit. <b>Merge channels</b> combines left and right. The output is a PNG.</li>
                    <li><b>Audio Levels</b> reports peak, RMS, DC offset, clipping and silence.</li>
                </ul>
                <p>The <b>Steganography</b> group has 38 nodes for files made by specific tools, such as OpenStego, JSteg, F5, OutGuess, StegX, SNOW, StegCloak and SilentEye. Thirty-six of the 37 tool nodes have a <b>Direction</b> option that defaults to <b>Extract</b>; choose <b>Hide</b> to write a carrier in that tool's own format that the same node reads back. In the Hide direction the normal input is the payload and a <b>Cover carrier</b> row supplies the carrier file (attached or wired); MP3Stego Extract stays extraction only, and PNG Palette Index Reveal is read-only. QuickStego 1.2 reads and writes text hidden in the 24-bit BMP it saved, using its QCE_S message header and end message marker with no password or encryption. Pick the node that matches the tool that made the file, and enter the same options used to hide the data. Outguess Rebirth (OGR Web) reads a baseline 4:2:0 JPEG with a 4-32 character password, and its Hide direction can store a filename, set JPEG quality and compress the payload; it is distinct from OutGuess 0.2-0.4. OpenPuff handles versions 4.00 and 4.01, with 8-bit RGB/RGBA PNG, baseline JPEG, MP4/M4A, 3GPP, 16-bit linear AIFF, Bitmap/BMP, FLV, MP3, MPG I/II, VOB, Next/Sun, PCX, PDF, SWF, TGA and WAVE carriers in ordered carrier rows or a ZIP, 8–32 printable-ASCII passwords, seven bit levels, and no signature requirement; its Hide direction currently writes PNG and Bitmap carrier chains.</p>
                <p>All of these run in this page. Nothing is uploaded.</p>
            </details>
            <details class="help-section">
                <summary><h3>Functions</h3></summary>
                <p>A function is a graph you build once and place as a node. Click <b>New function</b> at the top of the node list. Inside, <b>Function input</b> declares up to 32 inputs and <b>Function output</b> declares up to 32 outputs. Wire your body between them, then press <b>Done</b>.</p>
                <ul>
                    <li>Click or drag the function from the node list to place an instance. Editing the definition updates every instance.</li>
                    <li><b>Run test</b> runs the body on each input's test sample. A sample can be text, a file, or a value wired in from the body.</li>
                    <li>Tick <b>Can be typed in</b> to give every instance a text box for that input. The box shows the test sample as its default.</li>
                    <li>A bundle into an instance runs the function once per item. Two bundles are paired by index. A function cannot call itself.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Selecting several nodes</h3></summary>
                <ul>
                    <li><kbd>Shift</kbd>+click adds or removes a node. <kbd>Shift</kbd>+drag on empty canvas selects everything in the box.</li>
                    <li>Drag any selected node to move the selection. <kbd>Delete</kbd> removes it and its wires.</li>
                    <li><kbd>Ctrl</kbd>+<kbd>C</kbd>, <kbd>Ctrl</kbd>+<kbd>X</kbd> and <kbd>Ctrl</kbd>+<kbd>V</kbd> copy, cut and paste. The clipboard holds JSON, so you can paste into another tab or a file.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Shortcuts</h3></summary>
                <p>On a Mac, <kbd>⌘</kbd> works in place of <kbd>Ctrl</kbd>. Open <b>Settings</b> (the gear) to turn canvas keys on or change them. Canvas keys start off; arrows, <kbd>Enter</kbd>, <kbd>Escape</kbd>, <kbd>Delete</kbd> and <kbd>1</kbd>–<kbd>9</kbd> always work. Settings also has eight color themes, each in light and dark.</p>
                <ul class="help-keys">
                    <li><kbd>Ctrl</kbd>+<kbd>K</kbd> opens the command palette: run, fit, save, share, or find any operation, node, function or symbol. With a node selected, add <kbd>Shift</kbd> to replace it. With one selected node, search for “inverse” to insert or swap its inverse. With a wire selected, choose a node to splice it into that wire.</li>
                    <li><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>I</kbd> inserts the inverse of the selected node; add <kbd>Shift</kbd> to swap the node in place.</li>
                    <li><kbd>Ctrl</kbd>+<kbd>Enter</kbd> runs the graph.</li>
                    <li><kbd>Ctrl</kbd>+<kbd>S</kbd> saves in this browser. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> downloads the graph.</li>
                    <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes; add <kbd>Shift</kbd> to redo.</li>
                    <li><kbd>Delete</kbd> or <kbd>Backspace</kbd> removes the selection or a wire. <kbd>Escape</kbd> closes a panel, cancels a wire or clears the selection.</li>
                    <li>Arrow keys move between cards. <kbd>Enter</kbd> opens a card's ports; arrows choose and <kbd>Enter</kbd> picks, or press <kbd>1</kbd>–<kbd>9</kbd>. With canvas keys on: <kbd>Shift</kbd>+arrows move the selection; <kbd>E</kbd> edits a box; <kbd>W</kbd> steps through wires; <kbd>I</kbd> <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd> move the view; <kbd>−</kbd>/<kbd>=</kbd> zoom; <kbd>B</kbd> bypasses; <kbd>F</kbd> freezes; <kbd>M</kbd> folds the card; <kbd>Shift</kbd>+<kbd>E</kbd> opens or leaves a function's canvas.</li>
                </ul>
            </details>
            <details class="help-section">
                <summary><h3>Graphs and files</h3></summary>
                <p>The <b>File</b> menu keeps your graphs. <b>Load</b> opens a graph saved in this browser. <b>New blank graph</b> and <b>Browse examples…</b> replace the canvas; saved graphs stay. <b>Save</b> and <b>Save as…</b> name and keep a graph, and the canvas is also autosaved as you work.</p>
                <p><b>Import</b> opens a <code>.json</code> file. <b>Export</b> downloads the current graph. <b>Copy as CyberChef recipe</b> and <b>Paste a CyberChef recipe…</b> move a straight chain between CipherFlow and CyberChef. <b>Copy share link</b> puts a compressed graph in the link after <code>#</code>; attached file bytes are not included.</p>
            </details>
            <details class="help-section">
                <summary><h3>Checking the operations</h3></summary>
                <p>The <b>flask</b> icon opens the verification lab. It runs known-answer vectors, live probes and wiring checks, and records failures in this browser. Use <b>Run all checks</b>, <b>Run visible</b> or <b>Retry failures</b>, and filter by <b>Known-answer</b>, <b>Live probes</b> or <b>Recreated ops</b>.</p>
            </details>
            <div class="help-section help-contact">
                <h3>Contact</h3>
                <p>CipherFlow is built and looked after by <b>Celesteisscool</b>. For a bug, a wrong answer, an idea or a cryptogram you cannot solve, Discord is the best way to reach me.</p>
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
            <button class="icon-button" id="simpleChangelogBtn" type="button" title="Changelog" aria-label="Changelog" aria-haspopup="dialog" aria-expanded="false" aria-controls="simpleChangelog"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16M4 12h16M4 19h10"/><circle cx="19" cy="19" r="1.4" fill="currentColor" stroke="none"/></svg></button>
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
                    <input id="encoderSearch" type="search" autocomplete="off" spellcheck="false" placeholder="Search encoders — base64, hex, morse, stego…">
                    <div class="encode-head"><span>Encoders</span><span id="encoderCount"></span></div>
                    <ul class="result-list encode-list" id="encoderList" aria-label="Encoders"></ul>
                    <p class="encode-empty" id="encoderEmpty" role="status" hidden></p>
                    <div class="encode-cover" id="encodeCoverRow" hidden>
                        <div class="encode-head"><span>Cover carrier</span><span id="encodeCoverHint">required for Hide</span></div>
                        <div class="encode-cover-drop" id="encodeCoverDrop" tabindex="0" role="button" aria-label="Choose a cover carrier file">
                            <input id="encodeCoverInput" type="file" hidden>
                            <span class="encode-cover-name" id="encodeCoverName">Drop a cover file here, or choose one</span>
                            <button type="button" class="btn-secondary encode-cover-clear" id="encodeCoverClear" hidden>Remove</button>
                        </div>
                        <p class="simple-error" id="encodeCoverError" role="status" hidden></p>
                    </div>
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
                    <span class="label">Keys for these files (optional)</span>
                    <div class="key-list" id="filesKeyList">
                        <label class="file-key-row">
                            <span>Key A (optional)</span>
                            <input id="filesKeyA" data-file-key type="text" autocomplete="off" spellcheck="false" placeholder="Passphrase, password or key">
                        </label>
                        <label class="file-key-row">
                            <span>Key B (optional)</span>
                            <input id="filesKeyB" data-file-key type="text" autocomplete="off" spellcheck="false" placeholder="Passphrase, password or key">
                        </label>
                        <label class="file-key-row">
                            <span>Key C (optional)</span>
                            <input id="filesKeyC" data-file-key type="text" autocomplete="off" spellcheck="false" placeholder="Passphrase, password or key">
                        </label>
                    </div>
                    <p class="hint">Used by keyed ciphers and password-protected steganography. OpenPuff uses these as its three passwords, in order.</p>
                </div>
                <div class="simple-actions">
                    <button class="btn-primary" id="runSelectedBtn" type="button" aria-keyshortcuts="Control+Enter Meta+Enter" disabled>Run selected</button>
                    <button class="btn-secondary" id="runAllFilesBtn" type="button" disabled>Run all (0)</button>
                    <button class="btn-secondary" id="fileToolsBtn" type="button" title="List the file tools CipherFlow supports and the formats each one reads" aria-haspopup="dialog" aria-expanded="false" aria-controls="simpleFileTools">Tools &amp; formats</button>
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
                <div class="answer-files" id="answerFiles" hidden></div>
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
<div class="modal" id="simpleChangelog" hidden>
    <div class="settings-card simple-changelog-card" role="dialog" aria-modal="true" aria-labelledby="simpleChangelogTitle">
        <div class="help-head">
            <div>
                <div class="lab-kicker">CipherFlow</div>
                <h2 class="lab-title" id="simpleChangelogTitle">Changelog</h2>
                <p class="lab-sub">Every change in each release, grouped by feature release (w.x.y). Updated when a new y release starts.</p>
            </div>
            <button class="icon-button lab-close" id="simpleChangelogClose" type="button" title="Close changelog" aria-label="Close changelog"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </div>
        <div class="settings-body simple-changelog-body" id="simpleChangelogBody"></div>
        <div class="settings-foot">
            <span class="settings-version" title="CipherFlow version ${APP_VERSION}">CipherFlow v${APP_VERSION}</span>
            <button class="btn-primary" id="simpleChangelogDone" type="button">Done</button>
        </div>
    </div>
</div>
<div class="modal" id="simpleFileTools" hidden>
    <div class="settings-card simple-file-tools-card" role="dialog" aria-modal="true" aria-labelledby="simpleFileToolsTitle">
        <div class="help-head">
            <div>
                <div class="lab-kicker">CipherFlow</div>
                <h2 class="lab-title" id="simpleFileToolsTitle">File tools &amp; formats</h2>
                <p class="lab-sub">Every file tool CipherFlow runs on an uploaded file, and the carrier formats each one reads. Magic picks the matching tools automatically for the file's detected format.</p>
            </div>
            <button class="icon-button lab-close" id="simpleFileToolsClose" type="button" title="Close tools list" aria-label="Close tools list"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </div>
        <div class="settings-body simple-file-tools-body" id="simpleFileToolsBody"></div>
        <div class="settings-foot">
            <span class="settings-version" title="CipherFlow version ${APP_VERSION}">CipherFlow v${APP_VERSION}</span>
            <button class="btn-primary" id="simpleFileToolsDone" type="button">Done</button>
        </div>
    </div>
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
// Sitemap for the canonical public pages. Simple/ is only a redirect with noindex, so it is
// not listed. Add new public pages here when they are published, and remove pages that go
// away, so the next build keeps /sitemap.xml in step with the site.
const SITE_ORIGIN = "https://cipherflow.org";
const SITEMAP_PAGES = ["/", "/Advanced/"];
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    SITEMAP_PAGES.map(p => `  <url>\n    <loc>${SITE_ORIGIN}${p}</loc>\n  </url>\n`).join("") +
    `</urlset>\n`;
fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemapXml);
console.log("wrote sitemap.xml", SITEMAP_PAGES.length, "urls");
console.log("wrote index.html (Simple)", (simpleHtml.length / 1024).toFixed(1), "KB", "and Simple/index.html (redirect)");
console.log("worker", worker.length, "modules", modules.length);
