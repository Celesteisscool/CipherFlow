/* Simple CipherFlow — page shell, decode and encode ------------------------------
 * The page is a single centred column: text or files in, Magic's answer out. The
 * catalogue, engine and Magic scoring come from the shared magic-core; this file
 * owns the DOM, the run token, the per-input results, the file queue, the encoder
 * list and the answer.
 */
(() => {
"use strict";

const MAX_FILE = 64 * 1024 * 1024;
// Above 24 MB a Magic sweep stays on the primary worker instead of copying the file into
// all four pool workers.
const LARGE_FILE = 24 * 1024 * 1024;
const SWEEP_BYTES = 4000;
const RENDER_CHARS = 64 * 1024;
const SHOW_FIRST = 10;
const SHOW_MAX = 40;
const INSPECT_WINDOW = 64 * 1024;
const INSPECT_STRINGS = 8;
const VIEWER_MAX_PIXELS = 8 * 1024 * 1024;
const VIEWER_MAX_SIDE = 4096;
const VIEWER_MAX_ZOOM_PX = 20000;
const CODE_READER_SCRIPT = "assets/zxing-reader.js";
const CODE_READER_WASM = "assets/zxing-reader.wasm";
const CODE_READER_MAX_PIXELS = 8 * 1024 * 1024;
const CODE_READER_MAX_SIDE = 4096;
const CODE_READER_MAX_SYMBOLS = 16;
const VIEWER_SCAN_MIN_PX = 24;
const VIEWER_SCAN_DRAG_SLOP = 4;
const VIEWER_ZOOM_LEVELS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];
const VIEWER_CHANNELS = {red: 0, green: 1, blue: 2, alpha: 3};
const ENCODER_COMMON = CipherFlowMagic.MAGIC_COMMON_ENCODERS;
const ENCODER_MATCH_MAX = 20;
const DECODER_MATCH_MAX = 20;
const THEME_KEY = "cipherflow.theme.v1";
const PALETTE_KEY = "cipherflow.palette.v1";
// The same eight colour themes the editor's Settings offers, with the same ids, so a choice
// saved on either page paints both. The stylesheet carries both readings of each one.
const PALETTES = [
    {id: "default", name: "Folio", note: "The original blue on paper"},
    {id: "ember", name: "Ember", note: "Warm sand and rust"},
    {id: "nordic", name: "Nordic", note: "Cool slate and ice"},
    {id: "forest", name: "Forest", note: "Moss and pine"},
    {id: "plum", name: "Plum", note: "Violet and ink"},
    {id: "mono", name: "Graphite", note: "Grey on grey, no hue"},
    {id: "ocean", name: "Ocean", note: "Deep water and foam"},
    {id: "honey", name: "Honey", note: "Straw and gold"}
];
let paletteId = document.documentElement.dataset.palette || "default";
// The changelog is grouped by y release (w.x.y.z). Add a new group only when a new y release
// starts (a w.x.y.0 commit), never on a z bump: the z commits inside a release are already
// listed below it. Each bullet is one z commit, newest first inside its release.
const CHANGELOG = [
    {
        version: "1.1.1",
        date: "December 2026",
        items: [
            ["1.1.1.2", "Added the Hide direction to 36 Steganography nodes, with a cover-carrier row, Help text and Tools & formats notes."],
            ["1.1.1.1", "Added QuickStego 1.2 extraction for text hidden in 24-bit BMP carriers, with vendor fixtures, self-tests, Magic routing and Help text."],
            ["1.1.1.0", "Started the 1.1.1 release with the Simple changelog and the Files-tab Tools & formats reference."]
        ]
    },
    {
        version: "1.1.0",
        date: "December 2026",
        items: [
            ["1.1.0.35", "Added the Simple changelog button and modal, plus a Tools & formats list of every file tool and the carrier formats each one reads in the Files tab."],
            ["1.1.0.34", "OpenPuff WAVE and VOB carrier extraction, with vendor 4.00/4.01 fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.33", "OpenPuff TGA carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.32", "OpenPuff SWF carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.31", "OpenPuff PDF carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.30", "OpenPuff PCX carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.29", "OpenPuff Next/Sun carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.28", "OpenPuff MPG I/II carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.27", "OpenPuff MP3 carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.26", "OpenPuff FLV carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.25", "OpenPuff Bitmap carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.24", "OpenPuff AIFF carrier extraction, with vendor fixtures, self-tests, node UI, Magic, lab and Help updates."],
            ["1.1.0.23", "OpenPuff 3GPP carrier extraction; removed the OpenPuff gallery example; Magic stego tier order and Simple Stop tweaks."],
            ["1.1.0.22", "Genuine OpenPuff JPEG carrier extraction, with vendor fixtures, self-tests, picker and node UI support."],
            ["1.1.0.21", "Raised the editor, Magic and Simple file limit to 64 MB, and wired OpenPuff Extract bridge results into a carrier row."],
            ["1.1.0.20", "OpenPuff MP4/M4A carrier extraction, plus the Simple file-key box and Magic pool warm-up."],
            ["1.1.0.19", "Added the OpenPuff Extract node (PNG/ZIP carriers, libObfuscate WASM bridge, fixtures, self-tests, Magic and lab wiring); leet-scoring tweaks."],
            ["1.1.0.18", "Build-generated sitemap.xml and robots.txt pointer; the dev server serves XML and text with their real types."],
            ["1.1.0.17", "Added the Outguess Rebirth (OGR Web) Extract node with reference carriers, self-tests, lab and Magic wiring."],
            ["1.1.0.16", "EXIF and audio/video tags in the Simple inspector; fixed Files list rows shrinking; Binwalk carves and downloads embedded files."],
            ["1.1.0.15", "Removed the Pages deploy workflow so only the built-in branch deploy runs on each push."],
            ["1.1.0.14", "Shortened the Advanced help panel and added an autosave dot to the File button; the large-file toast shows once."],
            ["1.1.0.13", "QR code and barcode reading in the Simple image inspector, with a fullscreen drawn-box scan area (vendored zxing-wasm)."],
            ["1.1.0.12", "Inspect image viewer for Simple output previews; hex and text previews for binary answers; Magic scoring for file-signature payloads; editor link labelled Advanced."],
            ["1.1.0.11", "Image viewer, file inspector and paste capture in Simple; flashing viewer hint; robots.txt."],
            ["1.1.0.10", "Encoder argument settings button on each Encode row, with manual encode results kept beside the catalogue."],
            ["1.1.0.9", "Hid Magic rows that only repeat tool errors; remove buttons for every Magic key; bidirectional key-value checks in the lab; dictionary tiling for short decodes."],
            ["1.1.0.8", "Magic tiles short unspaced decodes completely into dictionary words; comments no longer quote puzzle plaintexts; tracked the lab benchmark and agent skills; split the Pages workflow into build and deploy."],
            ["1.1.0.7", "Simple back-to-top fades out to match its fade-in; Strings prior lowered so Morse leads for SOS-shaped input; docs and SCOWL credit refreshed."],
            ["1.1.0.6", "Magic fingerprints three-symbol group ciphers; Simple gets a searchable decoder list with per-cipher settings, a quiet motion pass and a settings popover above the column."],
            ["1.1.0.5", "Magic breaks score ties by cipher commonness and demotes Book Cipher Decode to a ×0.75 prior."],
            ["1.1.0.4", "Magic ranks strictly by score, scales negative priors, skips DNS over HTTPS and drops empty results; Pick takes a wired index."],
            ["1.1.0.3", "Magic sweeps every operation by default with targeted exclusions; lower weights for ROT47, Affine and encoders; Magic removal list and signature-shape hints."],
            ["1.1.0.2", "Signature-backed Base64 and Morse hints, with the MLP kept as a silent ranking prior; removed opt-in GoatCounter counts and the consent banner."],
            ["1.1.0.1", "Added the GitHub Pages deploy workflow and CNAME, and rebuilt the pages with the new version."],
            ["1.1.0.0", "Simple CipherFlow became the default page and the node editor moved to /Advanced/; share links forward, /Simple/ redirects, and Simple gained a settings menu for the shared color themes."]
        ]
    }
];
const STORAGE_KEY = "cipherflow.simple.v1";
const BRIDGE_DB = "cipherflow.simple.v1";
const BRIDGE_STORE = "carriers";
const BRIDGE_AGE = 15 * 60 * 1000;
const VERSION = document.querySelector('meta[name="cipherflow-version"]')?.content || "dev";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");
const strictDecoder = new TextDecoder("utf-8", {fatal: true});

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Replay the one-shot row entrance on a list. The class is removed again so a later
// re-render (typing, a live sweep) does not animate rows that were already there.
const rowTimers = new WeakMap();
function replayRows(list) {
    if (!list) return;
    list.classList.remove("rows-in");
    void list.offsetWidth;
    list.classList.add("rows-in");
    clearTimeout(rowTimers.get(list));
    rowTimers.set(list, setTimeout(() => list.classList.remove("rows-in"), 700));
}

const SUN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.1 5.1l1.4 1.4M17.5 17.5l1.4 1.4M18.9 5.1l-1.4 1.4M6.5 17.5l-1.4 1.4"/></svg>`;
const MOON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15.2A8.4 8.4 0 1 1 8.8 4a6.6 6.6 0 0 0 11.2 11.2z"/></svg>`;
const FILE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>`;

const EXT_MIME = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
    bmp: "image/bmp", webp: "image/webp", tif: "image/tiff", tiff: "image/tiff",
    ico: "image/x-icon", tga: "image/x-tga",
    wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", oga: "audio/ogg",
    flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", opus: "audio/opus",
    ogv: "video/ogg", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime",
    webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
    flv: "video/x-flv", "3gp": "video/3gpp", wmv: "video/x-ms-wmv",
    txt: "text/plain", csv: "text/csv", json: "application/json", xml: "application/xml",
    pdf: "application/pdf", zip: "application/zip", gz: "application/gzip", tar: "application/x-tar"
};

let files = [];
let fileSeq = 0;
let selectedFile = null;
let inspectedId = null;
const viewerStates = new Map();
const viewerPendingUrls = new Map();
const viewerLoadTokens = new WeakMap();
let viewerToken = 0;
const codeReads = new Map();
const exifReads = new Map();
const binwalkReads = new Map();
let codeReaderPromise = null;
let codeReaderReady = false;
let direction = "decode";
let activeTab = "text";
let depth = "quick";
let meta = null;
let libraryReady = false;
let engine = null;
let running = false;
let runToken = 0;
let textResult = null;
let queue = null;
let current = null;
let encodeResult = null;
let encodeSearch = "";
let encodeFiltered = [];
let encoderAll = null;
let decoderSearch = "";
let decoderFiltered = [];
let decoderAll = null;
// The decoder row whose settings tray is open: {op, values}. Values are the operation's
// argument list, so the tray starts from the same defaults Magic uses and only changes what
// the reader sets here.
let decoderConfig = null;
// The Encode direction gets the same tray, filled from the arguments a result was made with
// or from the operation's defaults before the first run.
let encodeConfig = null;
// The cover carrier chosen for a Steganography Hide run in the Encode direction.
let encodeCover = null;
// The encoder rows as last drawn, so a settings button addresses the row it sits on whether
// that row is a catalogue entry or a result.
let encodeShown = [];
let decodeTab = "text";
let saveTimer = 0;
let hydrating = true;
let keyboardRun = false;
let copyText = "";
let copyTimer = 0;
let downloadData = null;
let answerBinwalkFiles = [];
let pastedImageSeq = 0;
let pastedFileSeq = 0;
let pasteStatusTimer = 0;
let clipboardBusy = false;
let answerMediaToken = 0;

function formatSize(n) {
    const size = Number(n) || 0;
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
    return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function setLibraryStatus(message, state = "") {
    const status = $("#libraryStatus");
    status.textContent = message;
    status.dataset.state = state;
}

function applyTheme() {
    const dark = document.documentElement.dataset.theme === "dark";
    const button = $("#simpleTheme");
    button.innerHTML = dark ? SUN : MOON;
    const label = dark ? "Switch to light mode" : "Switch to dark mode";
    button.setAttribute("aria-label", label);
    button.title = label;
}

function toggleTheme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode */ }
    applyTheme();
    syncThemeColor();
}

// The browser paints its own chrome from this tag. Reading --bg back means a palette supplies
// its colour once, in the stylesheet, exactly as the editor does.
function syncThemeColor() {
    const tag = $('meta[name="theme-color"]');
    if (!tag) return;
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    if (bg) tag.content = bg;
}

function syncPaletteButtons() {
    for (const btn of $$("#simplePaletteList .palette-choice")) {
        const on = btn.dataset.palette === paletteId;
        btn.classList.toggle("on", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
    }
}

function setPalette(id, save = true) {
    const palette = PALETTES.find(p => p.id === id) || PALETTES[0];
    paletteId = palette.id;
    if (palette.id === "default") delete document.documentElement.dataset.palette;
    else document.documentElement.dataset.palette = palette.id;
    if (save) try { localStorage.setItem(PALETTE_KEY, palette.id); } catch { /* private mode */ }
    syncPaletteButtons();
    syncThemeColor();
}

function renderPalettes() {
    const list = $("#simplePaletteList");
    if (!list || list.childElementCount) return;
    for (const palette of PALETTES) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "palette-choice";
        btn.dataset.palette = palette.id;
        btn.setAttribute("aria-pressed", "false");
        btn.title = palette.note;
        const chip = document.createElement("span");
        chip.className = "palette-chip";
        chip.setAttribute("aria-hidden", "true");
        chip.innerHTML = "<i></i><i></i><i></i>";
        const name = document.createElement("span");
        name.className = "palette-name";
        name.textContent = palette.name;
        const note = document.createElement("span");
        note.className = "palette-note";
        note.textContent = palette.note;
        btn.append(chip, name, note);
        list.append(btn);
    }
    syncPaletteButtons();
}

function setSettingsOpen(open) {
    const panel = $("#simpleSettings");
    const button = $("#simpleSettingsBtn");
    panel.hidden = !open;
    button.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) ($("#simplePaletteList .palette-choice") || panel).focus();
}

function renderChangelog() {
    const body = $("#simpleChangelogBody");
    if (!body || body.childElementCount) return;
    for (const release of CHANGELOG) {
        const section = document.createElement("section");
        section.className = "changelog-release";
        const head = document.createElement("div");
        head.className = "changelog-release-head";
        const title = document.createElement("h3");
        title.textContent = `v${release.version}`;
        const date = document.createElement("span");
        date.className = "changelog-release-date";
        date.textContent = release.date;
        head.append(title, date);
        const list = document.createElement("ul");
        list.className = "changelog-list";
        for (const [version, text] of release.items) {
            const item = document.createElement("li");
            const tag = document.createElement("span");
            tag.className = "changelog-ver";
            tag.textContent = version;
            const desc = document.createElement("span");
            desc.className = "changelog-text";
            desc.textContent = text;
            item.append(tag, desc);
            list.append(item);
        }
        section.append(head, list);
        body.append(section);
    }
}

function setChangelogOpen(open) {
    const modal = $("#simpleChangelog");
    const button = $("#simpleChangelogBtn");
    if (!modal || !button) return;
    modal.hidden = !open;
    button.setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) return;
    renderChangelog();
    const body = $("#simpleChangelogBody");
    const close = $("#simpleChangelogClose");
    (close || body).focus();
}

// The file tool reference: every stego extractor Magic can run, paired with the carriers it
// reads from MAGIC_STEG_CARRIERS, plus the general file tools the inspector and Files tab use.
const FILE_FORMAT_NAMES = {
    png: "PNG", jpeg: "JPEG", gif: "GIF", bmp: "BMP", webp: "WebP", tiff: "TIFF",
    wav: "WAV", flac: "FLAC", ape: "APE", mp3: "MP3", mp4: "MP4", aiff: "AIFF",
    flv: "FLV", mpg: "MPG", au: "AU", pcx: "PCX", pdf: "PDF", swf: "SWF", tga: "TGA",
    avi: "AVI", voc: "VOC", pgm: "PGM", zip: "ZIP", text: "Text"
};
const EXTRACT_ONLY_STEGO = new Set(["MP3Stego Extract"]);
const GENERAL_FILE_TOOLS = [
    ["Magic sweep", "Any file format — detects the type and tries every matching tool"],
    ["Scan for Embedded Files (Binwalk)", "Any file; carves embedded files it recognises"],
    ["Detect File Type", "Any file"],
    ["Image viewer & image operations", "PNG, JPEG, GIF, BMP, WebP, TIFF, ICO, TGA"],
    ["Convert Image Format", "Input: JPEG, PNG, BMP, TIFF, GIF · output: JPEG, PNG, BMP, TIFF"],
    ["EXIF metadata", "JPEG, TIFF, PNG, WebP"],
    ["Audio & video tags", "MP3, AAC, WAV, AVI, FLAC, Ogg, Opus, MP4, M4A, MOV, 3GPP, Matroska, WebM"],
    ["QR codes & barcodes", "PNG, JPEG, GIF, BMP, WebP, TIFF, ICO, TGA"],
    ["PNG Palette Index Reveal", "PNG (indexed 1, 2, 4 or 8-bit)"]
];

function renderFileTools() {
    const body = $("#simpleFileToolsBody");
    if (!body || body.childElementCount) return;
    const addSection = (title, rows) => {
        const section = document.createElement("section");
        section.className = "file-tools-section";
        const head = document.createElement("h3");
        head.textContent = title;
        const list = document.createElement("ul");
        list.className = "file-tools-list";
        for (const [tool, formats] of rows) {
            const item = document.createElement("li");
            const name = document.createElement("span");
            name.className = "file-tools-name";
            name.textContent = tool;
            const fmt = document.createElement("span");
            fmt.className = "file-tools-formats";
            fmt.textContent = formats;
            item.append(name, fmt);
            list.append(item);
        }
        section.append(head, list);
        body.append(section);
    };
    const carriers = CipherFlowMagic.MAGIC_STEG_CARRIERS;
    const stegoRows = [];
    if (carriers && typeof carriers[Symbol.iterator] === "function") {
        for (const [tool, kinds] of carriers) {
            const list = Array.isArray(kinds) && kinds.length
                ? kinds.map(k => FILE_FORMAT_NAMES[k] || String(k).toUpperCase()).join(", ")
                : "Any file (raw volume)";
            const hasDirection = Array.isArray(meta?.ops?.[tool]?.args) &&
                meta.ops[tool].args.some(arg => arg && arg.name === "Direction");
            const direction = hasDirection && !EXTRACT_ONLY_STEGO.has(tool) ? "Extract + Hide" : "Extract only";
            stegoRows.push([tool, `${list} · ${direction}`]);
        }
    }
    addSection("Steganography tools", stegoRows);
    addSection("File analysis & conversion", GENERAL_FILE_TOOLS);
}

function setFileToolsOpen(open) {
    const modal = $("#simpleFileTools");
    const button = $("#fileToolsBtn");
    if (!modal || !button) return;
    modal.hidden = !open;
    button.setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) return;
    renderFileTools();
    const close = $("#simpleFileToolsClose");
    (close || $("#simpleFileToolsBody")).focus();
}

function updateTextMeta() {
    const text = $("#simpleText").value;
    const count = encoder.encode(text).length;
    $("#byteCount").textContent = `${count.toLocaleString("en-US")} ${count === 1 ? "byte" : "bytes"}`;
    $("#byteWarn").hidden = count <= SWEEP_BYTES;
}

function growText() {
    const area = $("#simpleText");
    const line = 22;
    area.style.height = "auto";
    area.style.height = `${Math.min(Math.max(area.scrollHeight, 8 * line), 20 * line)}px`;
}

function updateRunState() {
    const button = $("#runBtn");
    if (!button) return;
    if (running) {
        button.disabled = false;
        button.classList.add("stop");
        button.innerHTML = `<span class="stop-square" aria-hidden="true"></span>Stop`;
        return;
    }
    button.classList.remove("stop");
    button.textContent = direction === "encode" ? "Encode" : "Run Magic";
    button.disabled = !libraryReady || !$("#simpleText").value.trim();
}

function setRunningChrome(on) {
    running = on;
    $("#simpleText").disabled = on;
    for (const input of $$("#textKeyList [data-text-key]")) input.disabled = on;
    for (const button of $$("#textKeyList [data-key-remove]")) button.disabled = on;
    $("#swapTextKey").disabled = on;
    $("#addTextKey").disabled = on;
    for (const input of $$("#filesKeyList [data-file-key]")) input.disabled = on;
    $("#fileInput").disabled = on;
    $("#dropZone").disabled = on;
    $("#encoderSearch").disabled = on;
    $("#decoderSearch").disabled = on;
    for (const button of $$("[data-depth], [data-direction], [data-tab]")) button.disabled = on;
    renderFiles();
    updateRunState();
    updateTabMarks();
    const inspected = files.find(item => item.id === inspectedId);
    if (inspected) renderCodeReader(inspected);
    for (const s of viewerStates.values()) {
        if (s.scan && s.scan.active) syncViewerScanUI(s);
    }
}

function setProgress(message) {
    const box = $("#runProgress");
    box.hidden = false;
    $("#runProgressText").textContent = message;
}

function hideProgress() {
    $("#runProgress").hidden = true;
    $("#runProgressText").textContent = "";
}

function visibleTabs() {
    return $$("[data-tab]").filter(tab => !tab.hidden);
}

function applyTab(name) {
    activeTab = name;
    for (const tab of $$("[data-tab]")) {
        const on = tab.dataset.tab === name;
        tab.classList.toggle("on", on);
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
    }
    $("#panelText").hidden = name !== "text";
    $("#panelFiles").hidden = name !== "files";
    updateTabMarks();
    renderDecoderList();
}

function setTab(name) {
    if (running) return;
    if (name === "files" && (direction === "encode" || $("#tabFiles").hidden)) name = "text";
    applyTab(name);
    syncCurrent();
    renderResult();
}

function selectedEntry() {
    return files.find(entry => entry.id === selectedFile) || null;
}

function activeResult() {
    if (direction === "encode") return encodeResult;
    if (activeTab === "text") return textResult;
    return selectedEntry()?.result || null;
}

function syncCurrent() {
    current = activeResult();
}

function setDirection(next) {
    if (running) return;
    const was = direction;
    direction = next === "encode" ? "encode" : "decode";
    const encode = direction === "encode";
    for (const button of $$("[data-direction]")) {
        const on = button.dataset.direction === direction;
        button.classList.toggle("on", on);
        button.setAttribute("aria-pressed", String(on));
    }
    $("#simpleSubtitle").textContent = encode
        ? "See what your text turns into."
        : "Paste text or drop a file — Magic finds what it is.";
    $("#tabFiles").hidden = encode;
    $("#depthField").hidden = encode;
    $("#encodePanel").hidden = !encode;
    $("#decoderPanel").hidden = encode;
    if (encode) {
        if (was !== "encode") decodeTab = activeTab;
        applyTab("text");
    } else if (was === "encode") {
        applyTab(decodeTab === "files" && files.length ? "files" : "text");
    }
    syncCurrent();
    updateRunState();
    updateFileChrome();
    renderResult();
    renderDecoderList();
    scheduleSave();
}

function setDepth(next) {
    if (running) return;
    depth = next === "thorough" ? "thorough" : "quick";
    for (const button of $$("[data-depth]")) {
        const on = button.dataset.depth === depth;
        button.classList.toggle("on", on);
        button.setAttribute("aria-pressed", String(on));
    }
    $("#depthHint").textContent = depth === "thorough"
        ? "Sweeps every operation configuration; can take minutes."
        : "Sweeps the base library and the deep families.";
    markDepthStale();
    scheduleSave();
}

function showFileError(message) {
    const error = $("#fileError");
    error.textContent = message;
    error.hidden = !message;
}

function setPasteStatus(message, autoClear = Boolean(message)) {
    const status = $("#pasteStatus");
    if (!status) return;
    clearTimeout(pasteStatusTimer);
    pasteStatusTimer = 0;
    status.textContent = message;
    status.hidden = !message;
    if (message && autoClear) {
        pasteStatusTimer = setTimeout(() => {
            pasteStatusTimer = 0;
            status.hidden = true;
            status.textContent = "";
        }, 6000);
    }
}

function updateTabMarks() {
    const textBusy = running && queue?.current?.type === "text";
    const fileBusy = running && files.some(entry => entry.sweeping);
    const textMarks = direction === "encode" ? encodeResult : textResult;
    $("#tabText").dataset.state = textBusy ? "busy" : textMarks ? "done" : "";
    $("#tabFiles").dataset.state = fileBusy ? "busy" : files.some(entry => entry.result) ? "done" : "";
}

function updateFileChrome() {
    const tab = $("#tabFiles");
    tab.textContent = files.length ? `Files (${files.length})` : "Files";
    $("#emptyFiles").hidden = files.length > 0;
    const entry = selectedEntry();
    const runSelected = $("#runSelectedBtn");
    const runAll = $("#runAllFilesBtn");
    const pasteBtn = $("#pasteFilesBtn");
    if (pasteBtn) pasteBtn.disabled = running || clipboardBusy;
    if (running) {
        runSelected.disabled = false;
        runSelected.classList.add("stop");
        runSelected.innerHTML = `<span class="stop-square" aria-hidden="true"></span>Stop`;
        runAll.disabled = true;
    } else {
        runSelected.classList.remove("stop");
        runSelected.textContent = "Run selected";
        runSelected.disabled = !libraryReady || !entry || !entry.bytes;
        runAll.textContent = `Run all (${files.length})`;
        runAll.disabled = !libraryReady || !files.length;
    }
    updateTabMarks();
}

function renderFiles() {
    const list = $("#fileList");
    if (inspectedId != null && !files.some(entry => entry.id === inspectedId)) {
        inspectedId = null;
        resetInspectorViewer();
    }
    const known = new Set($$(".file-row", list).map(row => row.dataset.fileId));
    list.innerHTML = "";
    for (const entry of files) {
        const selected = entry.id === selectedFile;
        const inspected = entry.id === inspectedId;
        const state = entry.sweeping ? "busy" : entry.result ? "done" : "";
        const row = document.createElement("li");
        row.className = `file-row${selected ? " on" : ""}${known.has(String(entry.id)) ? "" : " row-in"}`;
        row.dataset.fileId = String(entry.id);
        row.innerHTML = `
            <button type="button" class="file-pick" data-pick-id="${entry.id}" aria-pressed="${selected}" title="Use ${escapeHtml(entry.name)}">
                <span class="file-icon">${FILE_ICON}</span>
                <span class="file-copy"><span class="file-name">${escapeHtml(entry.name)}</span><span class="file-size">${formatSize(entry.size)}</span></span>
            </button>
            ${state ? `<span class="file-state ${state}" aria-hidden="true"></span>` : ""}
            <button type="button" class="file-inspect${inspected ? " on" : ""}" data-inspect-id="${entry.id}" aria-expanded="${inspected}" aria-controls="fileInspector" title="Inspect ${escapeHtml(entry.name)}" aria-label="Inspect ${escapeHtml(entry.name)}">Inspect</button>
            <button type="button" class="file-remove" data-remove-id="${entry.id}" aria-label="Remove ${escapeHtml(entry.name)}" title="Remove">×</button>`;
        for (const button of row.querySelectorAll("button")) button.disabled = running;
        list.append(row);
    }
    updateFileChrome();
    syncInspectorChrome();
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"}[ch]));
}

function selectFile(id) {
    if (running) return;
    selectedFile = id;
    syncCurrent();
    renderFiles();
    renderResult();
}

async function addFiles(list) {
    if (running) return {added: 0, refused: 0};
    const incoming = [...(list || [])];
    setPasteStatus("");
    const refused = [];
    let added = 0;
    for (const file of incoming) {
        if (!file) continue;
        if (file.size > MAX_FILE) {
            refused.push(`Files up to 64 MB. This one is ${formatSize(file.size)}.`);
            continue;
        }
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const entry = {
                id: ++fileSeq,
                name: file.name || `file ${fileSeq}`,
                size: bytes.length,
                mime: file.type || mimeForBytes(bytes) || mimeForName(file.name || ""),
                bytes,
                result: null,
                sweeping: false
            };
            files.push(entry);
            selectedFile = entry.id;
            added++;
        } catch {
            refused.push(`${file.name || "This file"} could not be read.`);
        }
    }
    showFileError(refused[0] || "");
    if (added) {
        applyTab("files");
        syncCurrent();
        renderFiles();
        renderResult();
    }
    return {added, refused: refused.length};
}

/* ---------------------------------------------------------------- clipboard paste */
function isEditableTarget(target) {
    if (!target || !(target instanceof Element)) return false;
    if (target.isContentEditable) return true;
    return Boolean(target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"));
}

function clipboardFilesFrom(data) {
    const filesOut = [...(data.files || [])].filter(Boolean);
    if (filesOut.length) return filesOut;
    return [...(data.items || [])]
        .filter(item => item.kind === "file")
        .map(item => item.getAsFile())
        .filter(Boolean);
}

function clipboardHasPlainText(data) {
    try {
        if (data.getData("text/plain")) return true;
    } catch { /* types still carries the answer */ }
    return [...(data.types || [])].some(type => String(type).toLowerCase() === "text/plain");
}

function isClipboardFileType(type) {
    const clean = String(type || "").toLowerCase().split(";")[0].trim();
    if (!clean) return false;
    if (clean.startsWith("image/")) return true;
    return !clean.startsWith("text/") && clean !== "application/x-moz-file";
}

function extensionForClipboard(mime, fallbackName = "") {
    const clean = String(mime || "").toLowerCase().split(";")[0].trim();
    if (clean === "image/svg+xml") return "svg";
    if (clean === "image/avif") return "avif";
    if (clean === "image/heic" || clean === "image/heif") return "heic";
    if (clean.startsWith("text/")) return "txt";
    const known = extensionForMime(clean);
    if (known !== "bin") return known;
    const match = /\.([a-z0-9]{1,8})$/i.exec(String(fallbackName || ""));
    return match ? match[1].toLowerCase() : "bin";
}

function isGenericClipboardImageName(name) {
    const base = String(name || "").trim().toLowerCase();
    return !base || base === "blob" || base === "image" ||
        /^image(?:\s*\(\d+\))?\.(?:png|jpe?g|gif|webp|bmp|avif|heic|heif|svg|tiff?)$/.test(base);
}

function clipboardFileName(raw, mime) {
    const clean = String(raw || "").trim();
    const cleanMime = String(mime || "").toLowerCase();
    if (cleanMime.startsWith("image/")) {
        if (isGenericClipboardImageName(clean)) {
            return `pasted-image-${++pastedImageSeq}.${extensionForClipboard(cleanMime, clean)}`;
        }
        return clean;
    }
    if (!clean || clean.toLowerCase() === "blob") {
        return `pasted-file-${++pastedFileSeq}.${extensionForClipboard(cleanMime, clean)}`;
    }
    return clean;
}

function clipboardFile(file) {
    if (!file || typeof file.arrayBuffer !== "function") return null;
    const raw = String(file.name || "").trim();
    const mime = String(file.type || mimeForName(raw) || "").toLowerCase();
    const name = clipboardFileName(raw, mime);
    if (raw && name === raw) return file;
    const type = file.type || mime;
    try {
        return new File([file], name, {type, lastModified: file.lastModified || Date.now()});
    } catch {
        return {name, type, size: file.size, arrayBuffer: () => file.arrayBuffer()};
    }
}

function clipboardBlobFile(blob, mime) {
    const type = String(mime || blob.type || "").toLowerCase();
    const name = clipboardFileName("", type);
    try {
        return new File([blob], name, {type});
    } catch {
        return {name, type, size: blob.size, arrayBuffer: () => blob.arrayBuffer()};
    }
}

async function addClipboardFiles(list) {
    if (running || direction !== "decode") return {added: 0, refused: 0};
    const prepared = [];
    for (const item of list || []) {
        const file = clipboardFile(item);
        if (file) prepared.push(file);
    }
    if (!prepared.length) return {added: 0, refused: 0};
    const result = await addFiles(prepared);
    if (result.added) {
        setPasteStatus(result.added === 1
            ? "Pasted 1 file from the clipboard."
            : `Pasted ${result.added} files from the clipboard.`);
    }
    return result;
}

function pasteTextIntoTextTab(text) {
    if (running || direction !== "decode" || typeof text !== "string" || !text) return;
    const area = $("#simpleText");
    area.value = text;
    updateTextMeta();
    growText();
    updateRunState();
    setTab("text");
    markTextInputStale();
    scheduleSave();
    area.focus();
}

async function pasteFromClipboard() {
    if (running || direction !== "decode" || clipboardBusy) return;
    if (!navigator.clipboard || typeof navigator.clipboard.read !== "function") {
        setPasteStatus("This browser cannot read the clipboard. Press Ctrl+V on the page, or choose files instead.");
        return;
    }
    clipboardBusy = true;
    updateFileChrome();
    setPasteStatus("Reading the clipboard…", false);
    try {
        const entries = await navigator.clipboard.read();
        const pending = [];
        let text = "";
        for (const item of entries || []) {
            const types = Array.isArray(item.types) ? item.types : [];
            const imageType = types.find(type => String(type).toLowerCase().startsWith("image/"));
            const fileType = imageType || types.find(isClipboardFileType);
            if (fileType) {
                const blob = await item.getType(fileType);
                pending.push(clipboardBlobFile(blob, fileType));
                continue;
            }
            const textType = types.find(type => String(type).toLowerCase().split(";")[0].trim() === "text/plain");
            if (!text && textType) {
                const blob = await item.getType(textType);
                text = await blob.text();
            }
        }
        if (pending.length) {
            const result = await addClipboardFiles(pending);
            if (!result.added && !result.refused) setPasteStatus("");
        } else if (text) {
            setPasteStatus("");
            pasteTextIntoTextTab(text);
        } else {
            setPasteStatus("The clipboard has no image or file to paste.");
        }
    } catch (err) {
        const denied = err && (err.name === "NotAllowedError" || err.name === "SecurityError");
        const empty = err && (err.name === "NotFoundError" || err.name === "DataError");
        setPasteStatus(denied
            ? "Clipboard access was blocked. Press Ctrl+V on the page, or choose a file instead."
            : empty
                ? "The clipboard has no image or file to paste."
                : "Could not read the clipboard. Press Ctrl+V on the page, or choose a file instead.");
    } finally {
        clipboardBusy = false;
        updateFileChrome();
    }
}

function removeFile(id) {
    if (running) return;
    const index = files.findIndex(entry => entry.id === id);
    if (index < 0) return;
    if (inspectedId === id) closeInspector();
    const [entry] = files.splice(index, 1);
    const scan = codeReads.get(entry.id);
    if (scan) {
        scan.token++;
        codeReads.delete(entry.id);
    }
    exifReads.delete(entry.id);
    binwalkReads.delete(entry.id);
    revokeAnswer(entry.result);
    if (selectedFile === id) {
        const next = files[index] || files[index - 1] || null;
        selectedFile = next ? next.id : null;
    }
    syncCurrent();
    renderFiles();
    renderResult();
}

/* ---------------------------------------------------------------- file inspector */
// Quick facts are computed from bounded byte windows: the first and last 64 KB for
// strings, and format headers walked with small caps so a large file cannot block the page.
const INSPECT_TYPE_NAMES = {
    "image/png": "PNG image", "image/jpeg": "JPEG image", "image/gif": "GIF image",
    "image/bmp": "BMP image", "image/webp": "WebP image", "image/tiff": "TIFF image",
    "image/x-icon": "Icon image", "image/x-tga": "TGA image",
    "audio/wav": "WAV audio", "audio/mpeg": "MP3 audio", "audio/ogg": "Ogg audio",
    "audio/flac": "FLAC audio", "audio/mp4": "MP4 audio", "audio/aac": "AAC audio",
    "audio/opus": "Opus audio", "video/ogg": "Ogg video", "video/mp4": "MP4 video",
    "video/quicktime": "QuickTime video", "video/webm": "WebM video",
    "video/x-matroska": "Matroska video", "video/x-msvideo": "AVI video",
    "video/x-flv": "FLV video", "video/3gpp": "3GP video", "video/x-ms-wmv": "WMV video",
    "text/plain": "Plain text", "text/csv": "CSV text",
    "application/json": "JSON data", "application/xml": "XML data",
    "application/pdf": "PDF document", "application/zip": "ZIP archive",
    "application/gzip": "Gzip archive", "application/x-tar": "TAR archive"
};

function inspectText(bytes, offset, length) {
    let out = "";
    const start = Math.max(0, offset);
    const end = Math.min(bytes.length, start + length);
    for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
    return out;
}

function inspectU16BE(bytes, offset) {
    return (bytes[offset] << 8) | bytes[offset + 1];
}

function inspectU16LE(bytes, offset) {
    return bytes[offset] | (bytes[offset + 1] << 8);
}

function inspectU32BE(bytes, offset) {
    return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function inspectU32LE(bytes, offset) {
    return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function inspectPngDetails(bytes) {
    const details = [];
    const colorNames = {0: "greyscale", 2: "RGB", 3: "indexed", 4: "greyscale + alpha", 6: "RGBA"};
    if (bytes.length >= 26 && inspectText(bytes, 12, 4) === "IHDR") {
        const width = inspectU32BE(bytes, 16);
        const height = inspectU32BE(bytes, 20);
        const depth = bytes[24];
        const colorType = bytes[25];
        details.push({label: "Dimensions", value: `${width} × ${height} px`});
        details.push({
            label: "Image mode",
            value: `${depth}-bit${colorNames[colorType] ? ` ${colorNames[colorType]}` : ""}`
        });
    }
    const chunks = [];
    let offset = 8;
    let total = 0;
    let stopped = false;
    while (offset + 8 <= bytes.length && total < 64) {
        const length = inspectU32BE(bytes, offset);
        const name = inspectText(bytes, offset + 4, 4);
        if (!/^[A-Za-z]{4}$/.test(name)) { stopped = true; break; }
        total++;
        if (chunks.length < 10) {
            const size = length < 1024 ? `${length} B` : formatSize(length);
            chunks.push(`${name} (${size})`);
        }
        const next = offset + 12 + length;
        if (next > bytes.length) { stopped = true; break; }
        offset = next;
        if (name === "IEND") break;
    }
    if (chunks.length) {
        const more = total > chunks.length ? `, +${total - chunks.length} more` : "";
        details.push({label: "Chunks", value: `${chunks.join(", ")}${more}`});
    }
    if (!stopped && total >= 64 && offset < bytes.length) {
        details.push({label: "Chunk scan", value: "Stopped after the first 64 chunks."});
    } else if (stopped) {
        details.push({label: "Chunk scan", value: "Stopped early at a truncated or invalid chunk."});
    }
    return details;
}

function inspectJpegDetails(bytes) {
    const names = {
        0xC0: "SOF0", 0xC1: "SOF1", 0xC2: "SOF2", 0xC3: "SOF3", 0xC4: "DHT",
        0xC5: "SOF5", 0xC6: "SOF6", 0xC7: "SOF7", 0xC8: "JPG", 0xC9: "SOF9",
        0xCA: "SOF10", 0xCB: "SOF11", 0xCC: "DAC", 0xCD: "SOF13", 0xCE: "SOF14",
        0xCF: "SOF15", 0xD8: "SOI", 0xD9: "EOI", 0xDA: "SOS", 0xDB: "DQT",
        0xDC: "DNL", 0xDD: "DRI", 0xDE: "DHP", 0xDF: "EXP", 0xFE: "COM"
    };
    const markers = ["SOI"];
    let dimensions = "";
    let offset = 2;
    let count = 0;
    let stopped = false;
    while (offset + 1 < bytes.length && count < 160) {
        if (bytes[offset] !== 0xFF) { stopped = true; break; }
        while (offset < bytes.length && bytes[offset] === 0xFF) offset++;
        if (offset >= bytes.length) break;
        const marker = bytes[offset++];
        if (marker === 0x00) continue;
        count++;
        let name;
        if (marker >= 0xE0 && marker <= 0xEF) name = `APP${marker - 0xE0}`;
        else if (marker >= 0xD0 && marker <= 0xD7) name = `RST${marker - 0xD0}`;
        else name = names[marker] || `FF${marker.toString(16).toUpperCase().padStart(2, "0")}`;
        if (marker === 0xD9) { markers.push("EOI"); break; }
        if (marker === 0xDA) { markers.push("SOS"); break; }
        if ((marker >= 0xD0 && marker <= 0xD7) || marker === 0x01) {
            if (markers.length < 16) markers.push(name);
            continue;
        }
        if (offset + 2 > bytes.length) { stopped = true; break; }
        const length = inspectU16BE(bytes, offset);
        if (length < 2 || offset + length > bytes.length) { stopped = true; break; }
        if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker) && length >= 8) {
            const precision = bytes[offset + 2];
            const height = inspectU16BE(bytes, offset + 3);
            const width = inspectU16BE(bytes, offset + 5);
            const components = bytes[offset + 7];
            dimensions = `${width} × ${height} px, ${components} ${components === 1 ? "component" : "components"}, ${precision}-bit`;
        }
        if (marker === 0xE0 && inspectText(bytes, offset + 2, 4) === "JFIF") name = "APP0 (JFIF)";
        else if (marker === 0xE1 && inspectText(bytes, offset + 2, 6) === "Exif\0\0") name = "APP1 (Exif)";
        if (markers.length < 16) markers.push(name);
        else if (markers.length === 16) markers.push("…");
        offset += length;
    }
    const details = [];
    if (dimensions) details.push({label: "Dimensions", value: dimensions});
    details.push({label: "Markers", value: markers.join(", ")});
    if (stopped) details.push({label: "Marker scan", value: "Stopped at a truncated or invalid marker."});
    else if (count >= 160) details.push({label: "Marker scan", value: "Stopped after 160 markers."});
    return details;
}

function inspectGifDetails(bytes) {
    const details = [{label: "Version", value: inspectText(bytes, 0, 6)}];
    if (bytes.length >= 10) {
        details.push({label: "Dimensions", value: `${inspectU16LE(bytes, 6)} × ${inspectU16LE(bytes, 8)} px`});
    }
    return details;
}

function inspectPdfDetails(bytes) {
    const header = inspectText(bytes, 0, Math.min(bytes.length, 16));
    const match = /^%PDF-(\d+\.\d+)/.exec(header);
    if (match) {
        return [
            {label: "Header", value: `%PDF-${match[1]}`},
            {label: "Version", value: match[1]}
        ];
    }
    return [{label: "Header", value: header.slice(0, 8)}];
}

function inspectZipDetails(bytes) {
    const len = bytes.length;
    let pos = -1;
    const floor = Math.max(0, len - INSPECT_WINDOW - 22);
    for (let i = len - 22; i >= floor; i--) {
        if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
            const comment = inspectU16LE(bytes, i + 20);
            if (i + 22 + comment <= len) { pos = i; break; }
        }
    }
    if (pos < 0) return [{label: "Entries", value: "End record not found in the last 64 KB"}];
    const entries = inspectU16LE(bytes, pos + 10);
    const cdSize = inspectU32LE(bytes, pos + 12);
    const cdOffset = inspectU32LE(bytes, pos + 16);
    if (entries === 0xFFFF || cdSize === 0xFFFFFFFF || cdOffset === 0xFFFFFFFF) {
        return [{label: "Entries", value: "ZIP64 end record (count is not in the basic field)"}];
    }
    return [{label: "Entries", value: `${entries.toLocaleString("en-US")} ${entries === 1 ? "entry" : "entries"}`}];
}

function inspectWavDetails(bytes) {
    const details = [{label: "Container", value: "RIFF WAVE"}];
    const formats = {1: "PCM", 3: "IEEE float", 6: "A-law", 7: "µ-law", 0xFFFE: "Extensible"};
    let offset = 12;
    let chunks = 0;
    while (offset + 8 <= bytes.length && chunks < 64) {
        const id = inspectText(bytes, offset, 4);
        const size = inspectU32LE(bytes, offset + 4);
        if (id === "fmt " && size >= 16 && offset + 24 <= bytes.length) {
            const format = inspectU16LE(bytes, offset + 8);
            const channels = inspectU16LE(bytes, offset + 10);
            const sampleRate = inspectU32LE(bytes, offset + 12);
            const bits = inspectU16LE(bytes, offset + 22);
            details.push({
                label: "Format",
                value: `${formats[format] || `code ${format}`}, ${channels === 1 ? "mono" : `${channels} ch`}, ${sampleRate.toLocaleString("en-US")} Hz, ${bits}-bit`
            });
            break;
        }
        const next = offset + 8 + size + (size & 1);
        if (next <= offset || next > bytes.length) break;
        offset = next;
        chunks++;
    }
    return details;
}

function inspectFlacDetails(bytes) {
    const details = [{label: "Container", value: "FLAC"}];
    if (bytes.length >= 26 && (bytes[4] & 0x7F) === 0) {
        const blockLength = (bytes[5] << 16) | (bytes[6] << 8) | bytes[7];
        if (blockLength >= 18) {
            const hi = inspectU32BE(bytes, 18);
            const sampleRate = hi >>> 12;
            const channels = ((hi >>> 9) & 0x7) + 1;
            const bits = ((hi >>> 4) & 0x1F) + 1;
            const totalSamples = (hi & 0xF) * 4294967296 + inspectU32BE(bytes, 22);
            if (sampleRate) {
                let value = `${sampleRate.toLocaleString("en-US")} Hz, ${channels === 1 ? "mono" : `${channels} ch`}, ${bits}-bit`;
                if (totalSamples) value += `, ${Math.round((totalSamples / sampleRate) * 10) / 10} s`;
                details.push({label: "Stream info", value});
            }
        }
    }
    return details;
}

function inspectMp3Frame(bytes, offset) {
    const max = Math.min(bytes.length - 4, offset + 1024);
    for (let at = Math.max(0, offset); at <= max; at++) {
        if (bytes[at] !== 0xFF || (bytes[at + 1] & 0xE0) !== 0xE0) continue;
        const b1 = bytes[at + 1];
        const b2 = bytes[at + 2];
        const b3 = bytes[at + 3];
        const ver = (b1 >> 3) & 3;
        const layerBits = (b1 >> 1) & 3;
        if (ver === 1 || layerBits === 0) continue;
        const brIndex = (b2 >> 4) & 0xF;
        const srIndex = (b2 >> 2) & 3;
        if (brIndex === 0 || brIndex === 15 || srIndex === 3) continue;
        const mpeg1 = ver === 3;
        const layer = 4 - layerBits;
        const brTable = mpeg1
            ? (layer === 1 ? [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448]
                : layer === 2 ? [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384]
                    : [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320])
            : (layer === 1 ? [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256]
                : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]);
        const rates = mpeg1 ? [44100, 48000, 32000] : ver === 2 ? [22050, 24000, 16000] : [11025, 12000, 8000];
        const versions = {3: "MPEG 1", 2: "MPEG 2", 0: "MPEG 2.5"};
        const layers = ["", "I", "II", "III"];
        const channels = ((b3 >> 6) & 3) === 3 ? "mono" : "stereo";
        return `${versions[ver]} Layer ${layers[layer]}, ${brTable[brIndex]} kbps, ${rates[srIndex].toLocaleString("en-US")} Hz, ${channels}`;
    }
    return "";
}

function inspectMp3Details(bytes) {
    const details = [];
    let audioOffset = 0;
    if (ascii(bytes, 0, "ID3") && bytes.length >= 10) {
        const major = bytes[3];
        const minor = bytes[4];
        const flags = bytes[5];
        const size = ((bytes[6] & 0x7F) << 21) | ((bytes[7] & 0x7F) << 14) | ((bytes[8] & 0x7F) << 7) | (bytes[9] & 0x7F);
        let value = `ID3v2.${major}.${minor}, ${size.toLocaleString("en-US")} B`;
        if (flags & 0x40) value += ", extended header";
        if (flags & 0x10) value += ", footer";
        details.push({label: "ID3 tag", value});
        audioOffset = 10 + size;
    }
    if (bytes.length >= 128 && ascii(bytes, bytes.length - 128, "TAG")) {
        details.push({label: "ID3v1 tag", value: "Present in the last 128 bytes"});
    }
    const frame = audioOffset + 4 <= bytes.length ? inspectMp3Frame(bytes, audioOffset) : "";
    if (frame) details.push({label: "First frame", value: frame});
    if (!details.length) details.push({label: "Audio header", value: "MPEG frame sync, but no full header was parsed"});
    return details;
}

function inspectFormatDetails(bytes, sniffed) {
    if (sniffed === "image/png") return inspectPngDetails(bytes);
    if (sniffed === "image/jpeg") return inspectJpegDetails(bytes);
    if (sniffed === "image/gif") return inspectGifDetails(bytes);
    if (sniffed === "application/pdf") return inspectPdfDetails(bytes);
    if (sniffed === "application/zip" || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return inspectZipDetails(bytes);
    if (sniffed === "audio/wav") return inspectWavDetails(bytes);
    if (sniffed === "audio/flac") return inspectFlacDetails(bytes);
    if (sniffed === "audio/mpeg") return inspectMp3Details(bytes);
    return [];
}

function collectPrintableStrings(bytes, start, end, limit, out, seen) {
    let run = "";
    const flush = () => {
        const text = run.trim();
        run = "";
        if (text.length < 4 || seen.has(text) || out.length >= limit) return;
        seen.add(text);
        out.push(text.length > 120 ? `${text.slice(0, 119)}…` : text);
    };
    for (let i = start; i < end && out.length < limit; i++) {
        const b = bytes[i];
        if (b >= 0x20 && b <= 0x7e) {
            if (run.length < 160) run += String.fromCharCode(b);
        } else {
            flush();
        }
    }
    flush();
}

function printableStrings(bytes) {
    const out = [];
    const seen = new Set();
    const whole = bytes.length <= INSPECT_WINDOW * 2;
    if (whole) {
        collectPrintableStrings(bytes, 0, bytes.length, INSPECT_STRINGS, out, seen);
    } else {
        collectPrintableStrings(bytes, 0, INSPECT_WINDOW, 4, out, seen);
        collectPrintableStrings(bytes, bytes.length - INSPECT_WINDOW, bytes.length, INSPECT_STRINGS, out, seen);
    }
    return {strings: out, truncated: !whole};
}

/* EXIF is parsed only when the user clicks Read EXIF in the inspector. */
const EXIF_TAG_NAMES = {
    0x0100: "Image width", 0x0101: "Image height", 0x010E: "Image description",
    0x010F: "Camera make", 0x0110: "Camera model", 0x0112: "Orientation",
    0x011A: "X resolution", 0x011B: "Y resolution", 0x0128: "Resolution unit",
    0x0131: "Software", 0x0132: "Date modified", 0x013B: "Artist",
    0x0213: "YCbCr positioning", 0x8298: "Copyright",
    0x829A: "Exposure time", 0x829D: "F-number", 0x8822: "Exposure program",
    0x8827: "ISO speed", 0x9000: "EXIF version", 0x9003: "Date taken",
    0x9004: "Date digitized", 0x9010: "Offset time", 0x9011: "Offset time original",
    0x9012: "Offset time digitized", 0x9101: "Components configuration",
    0x9102: "Compressed bits per pixel", 0x9201: "Shutter speed value",
    0x9202: "Aperture value", 0x9203: "Brightness value", 0x9204: "Exposure bias",
    0x9205: "Max aperture value", 0x9206: "Subject distance", 0x9207: "Metering mode",
    0x9208: "Light source", 0x9209: "Flash", 0x920A: "Focal length",
    0x9214: "Subject area", 0x927C: "Maker note", 0x9286: "User comment",
    0x9290: "Sub-second time", 0x9291: "Sub-second time original",
    0x9292: "Sub-second time digitized", 0xA000: "FlashPix version",
    0xA001: "Color space", 0xA002: "Pixel X dimension", 0xA003: "Pixel Y dimension",
    0xA004: "Related sound file", 0xA20E: "Focal plane X resolution",
    0xA20F: "Focal plane Y resolution", 0xA210: "Focal plane resolution unit",
    0xA215: "Exposure index", 0xA217: "Sensing method", 0xA300: "File source",
    0xA301: "Scene type", 0xA302: "CFA pattern", 0xA401: "Custom rendered",
    0xA402: "Exposure mode", 0xA403: "White balance", 0xA404: "Digital zoom ratio",
    0xA405: "Focal length in 35 mm", 0xA406: "Scene capture type",
    0xA407: "Gain control", 0xA408: "Contrast", 0xA409: "Saturation",
    0xA40A: "Sharpness", 0xA40C: "Subject distance range", 0xA420: "Image unique ID",
    0xA430: "Camera owner", 0xA431: "Body serial number", 0xA432: "Lens specification",
    0xA433: "Lens make", 0xA434: "Lens model", 0xA435: "Lens serial number",
    0xA460: "Composite image", 0xA500: "Gamma"
};
const EXIF_GPS_NAMES = {
    0x0000: "GPS version", 0x0001: "GPS latitude ref", 0x0002: "GPS latitude",
    0x0003: "GPS longitude ref", 0x0004: "GPS longitude", 0x0005: "GPS altitude ref",
    0x0006: "GPS altitude", 0x0007: "GPS time", 0x0008: "GPS satellites",
    0x0009: "GPS status", 0x000A: "GPS measure mode", 0x000B: "GPS DOP",
    0x000C: "GPS speed ref", 0x000D: "GPS speed", 0x000E: "GPS track ref",
    0x000F: "GPS track", 0x0010: "GPS image direction ref", 0x0011: "GPS image direction",
    0x0012: "GPS map datum", 0x001D: "GPS date", 0x001E: "GPS differential"
};
const EXIF_INTEROP_NAMES = {
    0x0001: "Interop index", 0x0002: "Interop version", 0x1000: "Related image format",
    0x1001: "Related image width", 0x1002: "Related image height"
};
const EXIF_TYPE_SIZES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8};
const EXIF_ENUMS = {
    0x0112: {1: "Normal", 2: "Mirror horizontal", 3: "Rotate 180°", 4: "Mirror vertical", 5: "Mirror horizontal and rotate 270° CW", 6: "Rotate 90° CW", 7: "Mirror horizontal and rotate 90° CW", 8: "Rotate 270° CW"},
    0x0128: {2: "inches", 3: "centimeters"},
    0x8822: {0: "Not defined", 1: "Manual", 2: "Normal program", 3: "Aperture priority", 4: "Shutter priority", 5: "Creative program", 6: "Action program", 7: "Portrait mode", 8: "Landscape mode"},
    0x9207: {0: "Unknown", 1: "Average", 2: "Center-weighted average", 3: "Spot", 4: "Multi-spot", 5: "Multi-segment", 6: "Partial", 255: "Other"},
    0x9209: {0: "No flash", 1: "Fired", 5: "Fired, no return light", 7: "Fired, return light detected", 8: "On, did not fire", 9: "Fired", 16: "Off", 24: "Auto, did not fire", 25: "Auto, fired", 29: "Auto, fired, no return light", 31: "Auto, fired, return light detected", 32: "No flash function", 65: "Fired, red-eye reduction", 69: "Fired, red-eye reduction, no return light", 71: "Fired, red-eye reduction, return light detected", 79: "Fired, red-eye reduction, return light detected", 80: "On, red-eye reduction", 89: "Auto, fired, red-eye reduction", 93: "Auto, fired, red-eye reduction, no return light", 95: "Auto, fired, red-eye reduction, return light detected"},
    0xA001: {1: "sRGB", 2: "Adobe RGB", 65535: "Uncalibrated"},
    0xA402: {0: "Auto exposure", 1: "Manual exposure", 2: "Auto bracket"},
    0xA403: {0: "Auto white balance", 1: "Manual white balance"},
    0xA406: {0: "Standard", 1: "Landscape", 2: "Portrait", 3: "Night scene"}
};
const EXIF_MAX_ENTRIES = 512;

function decodeExifAscii(bytes) {
    let end = bytes.length;
    while (end > 0 && bytes[end - 1] === 0) end--;
    if (!end) return "";
    try {
        return new TextDecoder("utf-8", {fatal: false}).decode(bytes.subarray(0, end)).replace(/\0+$/g, "").trim();
    } catch {
        let out = "";
        for (let i = 0; i < end; i++) out += String.fromCharCode(bytes[i]);
        return out.trim();
    }
}

function decodeExifUnicode(bytes) {
    let little = true;
    let start = 0;
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) { little = false; start = 2; }
    else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) { start = 2; }
    let out = "";
    for (let i = start; i + 1 < bytes.length; i += 2) {
        const code = little ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1];
        if (code) out += String.fromCharCode(code);
    }
    return out.trim();
}

function exifTiffBytes(bytes, mime) {
    const isTiff = at => at >= 0 && at + 8 <= bytes.length &&
        ((bytes[at] === 0x49 && bytes[at + 1] === 0x49 && bytes[at + 2] === 0x2a && bytes[at + 3] === 0x00) ||
         (bytes[at] === 0x4d && bytes[at + 1] === 0x4d && bytes[at + 2] === 0x00 && bytes[at + 3] === 0x2a));
    const withPrefix = (start, end) => {
        if (isTiff(start)) return bytes.subarray(start, end);
        if (inspectText(bytes, start, 6) === "Exif\0\0" && isTiff(start + 6)) return bytes.subarray(start + 6, end);
        return null;
    };
    if (mime === "image/tiff") return isTiff(0) ? bytes : null;
    if (mime === "image/jpeg") {
        let offset = 2;
        while (offset + 2 <= bytes.length) {
            if (bytes[offset] !== 0xff) break;
            let marker = bytes[offset + 1];
            while (marker === 0xff && offset + 2 < bytes.length) { offset++; marker = bytes[offset + 1]; }
            offset += 2;
            if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
            if (marker === 0xd9 || marker === 0xda) break;
            if (offset + 2 > bytes.length) break;
            const length = inspectU16BE(bytes, offset);
            if (length < 2 || offset + length > bytes.length) break;
            if (marker === 0xe1 && inspectText(bytes, offset + 2, 6) === "Exif\0\0") {
                return withPrefix(offset + 8, offset + length);
            }
            offset += length;
        }
        return null;
    }
    if (mime === "image/png") {
        let offset = 8;
        while (offset + 12 <= bytes.length) {
            const length = inspectU32BE(bytes, offset);
            const name = inspectText(bytes, offset + 4, 4);
            if (!/^[A-Za-z]{4}$/.test(name)) break;
            const next = offset + 12 + length;
            if (next > bytes.length) break;
            if (name === "eXIf") return withPrefix(offset + 8, offset + 8 + length);
            offset = next;
            if (name === "IEND") break;
        }
        return null;
    }
    if (mime === "image/webp") {
        let offset = 12;
        while (offset + 8 <= bytes.length) {
            const id = inspectText(bytes, offset, 4);
            const size = inspectU32LE(bytes, offset + 4);
            const start = offset + 8;
            if (start + size > bytes.length) break;
            if (id === "EXIF") return withPrefix(start, start + size);
            offset = start + size + (size & 1);
        }
    }
    return null;
}

function formatExifScalar(value) {
    if (value && typeof value === "object") {
        if (!value.den) return `${value.num}/0`;
        const n = value.num / value.den;
        if (Number.isInteger(n)) return String(n);
        return String(Math.round(n * 1e6) / 1e6);
    }
    if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
    return String(value);
}

function exifRational(value) {
    if (!value || typeof value !== "object" || !value.den) return 0;
    return value.num / value.den;
}

function formatExifValue(tag, type, raw, state) {
    if (typeof raw === "string") {
        const text = raw.trim();
        if ((tag === 0x9000 || tag === 0xA000 || tag === 0x0002) && /^\d{4}$/.test(text)) {
            return `${text.slice(0, 2)}.${text.slice(2)}`;
        }
        return text;
    }
    if (type === 7) {
        const bytes = raw;
        if (tag === 0x9000 || tag === 0xA000 || tag === 0x0002) {
            const text = bytes.map(b => String.fromCharCode(b)).join("");
            return /^\d{4}$/.test(text) ? `${text.slice(0, 2)}.${text.slice(2)}` : text.trim();
        }
        if (tag === 0x927C) return `${bytes.length} bytes`;
        if (tag === 0x9286) {
            const head = bytes.slice(0, 8).map(b => String.fromCharCode(b)).join("");
            const body = bytes.slice(8);
            if (head.startsWith("UNICODE")) return decodeExifUnicode(body);
            return decodeExifAscii(body);
        }
        if (tag === 0x9101) {
            const map = {0: "-", 1: "Y", 2: "Cb", 3: "Cr", 4: "R", 5: "G", 6: "B"};
            return bytes.map(b => map[b] || String(b)).join(" ");
        }
        if (tag === 0x0000) return bytes.join(".");
        if (tag === 0xA300) return bytes[0] === 3 ? "Digital camera" : bytes[0] === 1 ? "Film scanner" : bytes[0] === 2 ? "Reflection print scanner" : "";
        if (tag === 0xA301) return bytes[0] === 1 ? "Directly photographed" : "";
        if (bytes.length && bytes.every(b => b >= 0x20 && b <= 0x7e)) {
            return bytes.map(b => String.fromCharCode(b)).join("").trim();
        }
        return bytes.map(b => b.toString(16).padStart(2, "0")).join(" ");
    }
    const values = raw;
    if (!values || !values.length) return "";
    const first = values[0];
    if (EXIF_ENUMS[tag] && values.length === 1) {
        const label = EXIF_ENUMS[tag][first];
        if (label) return label;
    }
    if (tag === 0x829A) {
        if (first && typeof first === "object" && first.num === 1 && first.den > 1) return `1/${first.den} s`;
        const n = exifRational(first);
        return n > 0 && n < 1 ? `1/${Math.round(1 / n)} s` : `${formatExifScalar(first)} s`;
    }
    if (tag === 0x829D) return `f/${formatExifScalar(first)}`;
    if (tag === 0x9204) {
        const n = exifRational(first) || first;
        return `${n > 0 ? "+" : ""}${formatExifScalar(first)} EV`;
    }
    if (tag === 0x920A || tag === 0xA405) return `${formatExifScalar(first)} mm`;
    if (tag === 0x0005) return first === 1 ? "Below sea level" : first === 0 ? "Above sea level" : formatExifScalar(first);
    if (tag === 0x0006) return `${formatExifScalar(first)} m`;
    if (tag === 0x0002 || tag === 0x0004) {
        if (values.length === 3) {
            const deg = exifRational(values[0]) + exifRational(values[1]) / 60 + exifRational(values[2]) / 3600;
            const ref = tag === 0x0002 ? state.gpsLatRef : state.gpsLonRef;
            if (deg) return `${Math.abs(deg).toFixed(6)}°${ref ? ` ${ref}` : ""}`;
        }
    }
    if (tag === 0x0007 && values.length === 3) {
        const pad = n => String(Math.floor(n)).padStart(2, "0");
        return `${pad(exifRational(values[0]))}:${pad(exifRational(values[1]))}:${pad(exifRational(values[2]))} UTC`;
    }
    return values.map(formatExifScalar).join(", ");
}

function parseExif(bytes, mime) {
    const tiff = exifTiffBytes(bytes, mime);
    if (!tiff || tiff.length < 8) return {found: false, entries: []};
    const little = tiff[0] === 0x49;
    const within = (at, len) => Number.isInteger(at) && at >= 0 && len >= 0 && at + len <= tiff.length;
    const u16 = at => little ? tiff[at] | (tiff[at + 1] << 8) : (tiff[at] << 8) | tiff[at + 1];
    const u32 = at => little
        ? (tiff[at] | (tiff[at + 1] << 8) | (tiff[at + 2] << 16) | (tiff[at + 3] << 24)) >>> 0
        : ((tiff[at] << 24) | (tiff[at + 1] << 16) | (tiff[at + 2] << 8) | tiff[at + 3]) >>> 0;
    if (!within(2, 2) || u16(2) !== 42) return {found: false, entries: []};
    const readValue = (type, count, valueAt) => {
        const size = EXIF_TYPE_SIZES[type];
        if (!size || !count || count > 4096) return null;
        const total = size * count;
        const at = total <= 4 ? valueAt : u32(valueAt);
        if (!within(at, total)) return null;
        if (type === 2) return decodeExifAscii(tiff.subarray(at, at + total));
        const values = [];
        for (let i = 0; i < count; i++) {
            const p = at + i * size;
            if (type === 1 || type === 7) values.push(tiff[p]);
            else if (type === 6) values.push(tiff[p] < 128 ? tiff[p] : tiff[p] - 256);
            else if (type === 3) values.push(u16(p));
            else if (type === 8) { const v = u16(p); values.push(v < 32768 ? v : v - 65536); }
            else if (type === 4) values.push(u32(p));
            else if (type === 9) { const v = u32(p); values.push(v > 0x7fffffff ? v - 4294967296 : v); }
            else if (type === 5) values.push({num: u32(p), den: u32(p + 4)});
            else if (type === 10) {
                const num = u32(p);
                const den = u32(p + 4);
                values.push({
                    num: num > 0x7fffffff ? num - 4294967296 : num,
                    den: den > 0x7fffffff ? den - 4294967296 : den
                });
            } else if (type === 11) values.push(new DataView(tiff.buffer, tiff.byteOffset + p, 4).getFloat32(0, little));
            else if (type === 12) values.push(new DataView(tiff.buffer, tiff.byteOffset + p, 8).getFloat64(0, little));
            else return null;
        }
        return values;
    };
    const entries = [];
    const state = {gpsLatRef: "", gpsLonRef: ""};
    const queue = [{offset: u32(4), kind: "ifd"}];
    const visited = new Set();
    let totalEntries = 0;
    while (queue.length && totalEntries < EXIF_MAX_ENTRIES) {
        const job = queue.shift();
        const offset = job.offset;
        if (!Number.isInteger(offset) || offset < 8 || visited.has(offset) || !within(offset, 2)) continue;
        visited.add(offset);
        const count = u16(offset);
        if (count > 512) continue;
        const start = offset + 2;
        if (!within(start, count * 12 + 4)) continue;
        const names = job.kind === "gps" ? EXIF_GPS_NAMES : job.kind === "interop" ? EXIF_INTEROP_NAMES : EXIF_TAG_NAMES;
        const subIfds = [];
        for (let i = 0; i < count && totalEntries < EXIF_MAX_ENTRIES; i++) {
            totalEntries++;
            const at = start + i * 12;
            const tag = u16(at);
            const type = u16(at + 2);
            const n = u32(at + 4);
            if (tag === 0x8769 || tag === 0x8825 || tag === 0xA005) {
                const pointer = readValue(4, 1, at + 8);
                if (pointer && pointer.length) {
                    subIfds.push({
                        offset: pointer[0],
                        kind: tag === 0x8769 ? "exif" : tag === 0x8825 ? "gps" : "interop"
                    });
                }
                continue;
            }
            if (tag === 0x0201 || tag === 0x0202) continue;
            const raw = readValue(type, n, at + 8);
            if (raw == null) continue;
            if (job.kind === "gps" && tag === 0x0001) state.gpsLatRef = String(raw).trim();
            if (job.kind === "gps" && tag === 0x0003) state.gpsLonRef = String(raw).trim();
            const label = names[tag] || (job.kind === "gps" ? EXIF_GPS_NAMES : EXIF_TAG_NAMES)[tag] ||
                `Tag 0x${tag.toString(16).toUpperCase().padStart(4, "0")}`;
            const value = formatExifValue(tag, type, raw, state);
            if (value) entries.push({label, value});
        }
        for (const sub of subIfds) queue.push(sub);
        const next = u32(start + count * 12);
        if (next) queue.push({offset: next, kind: "ifd"});
    }
    return {found: true, entries};
}

/* Audio and video tags: ID3 (MP3, AAC, WAV), Vorbis comments (FLAC, Ogg, Opus),
 * RIFF INFO (WAV, AVI), MP4/M4A/MOV metadata atoms and Matroska/WebM tags. */
const ID3_FRAME_NAMES = {
    TIT2: "Title", TT2: "Title", TPE1: "Artist", TP1: "Artist", TALB: "Album", TAL: "Album",
    TDRC: "Date", TYER: "Year", TYE: "Year", TDAT: "Date", TCON: "Genre", TCO: "Genre",
    TRCK: "Track", TRK: "Track", TPOS: "Disc", TPA: "Disc", TCOM: "Composer", TCM: "Composer",
    TPE2: "Album artist", TP2: "Album artist", TPE3: "Conductor", TPE4: "Remixer",
    TCOP: "Copyright", TPUB: "Publisher", TSSE: "Encoder software", TENC: "Encoded by",
    TBPM: "BPM", TBP: "BPM", TKEY: "Initial key", TKE: "Initial key", TLEN: "Length",
    TLE: "Length", TLAN: "Language", TLA: "Language", TIT1: "Grouping", TIT3: "Subtitle",
    TSRC: "ISRC", TOAL: "Original album", TOFN: "Original filename", TOLY: "Original lyricist",
    TOPE: "Original artist", TOWN: "Owner", TDRL: "Release time", TDOR: "Original date",
    TMED: "Media type", TMOO: "Mood", TPRO: "Produced notice", TSOA: "Sort album artist",
    TSOP: "Sort artist", TSO2: "Sort album", TSOT: "Sort title", TSOC: "Sort composer",
    TCMP: "Compilation", WXXX: "URL", WOAR: "Artist URL", WCOM: "Commercial URL",
    WCOP: "Copyright URL", WORS: "Official radio URL", WPAY: "Payment URL",
    WPUB: "Publisher URL", MVNM: "Movement name", MVIN: "Movement number",
    TXXX: "Custom", COMM: "Comment", COM: "Comment", USLT: "Lyrics", ULT: "Lyrics",
    APIC: "Picture", PIC: "Picture", POPM: "Rating", PCNT: "Play count"
};
const AUDIO_TAG_NAMES = {
    TITLE: "Title", ARTIST: "Artist", ALBUM: "Album", ALBUMARTIST: "Album artist",
    ALBUM_ARTIST: "Album artist", DATE: "Date", YEAR: "Year", TRACKNUMBER: "Track",
    TRACKTOTAL: "Total tracks", TOTALTRACKS: "Total tracks", DISCNUMBER: "Disc",
    DISCTOTAL: "Total discs", GENRE: "Genre", COMMENT: "Comment", DESCRIPTION: "Description",
    COMPOSER: "Composer", CONDUCTOR: "Conductor", PERFORMER: "Performer",
    ENCODER: "Encoder", ENCODED_BY: "Encoded by", COPYRIGHT: "Copyright", LICENSE: "License",
    ORGANIZATION: "Organization", ISRC: "ISRC", BPM: "BPM", LYRICS: "Lyrics",
    PUBLISHER: "Publisher", DATE_RELEASED: "Date released", DATE_ENCODED: "Date encoded",
    DATE_RECORDED: "Date recorded", PART_NUMBER: "Part number", TOTAL_PARTS: "Total parts"
};
const RIFF_INFO_NAMES = {
    IART: "Artist", INAM: "Title", IPRD: "Album", ICRD: "Date", ICMT: "Comment",
    IGNR: "Genre", ITRK: "Track", ISFT: "Software", IENG: "Engineer", ICOP: "Copyright",
    ICMS: "Commissioned", ISBJ: "Subject", IKEY: "Keywords", ILNG: "Language",
    IMUS: "Music by", IWRI: "Written by", IPRO: "Produced by", ISRC: "Source",
    ITCH: "Technician", ICMP: "Composer", ICRP: "Cropped", IDIM: "Dimensions",
    IDPI: "Dots per inch", ISHP: "Sharpness", ILGT: "Lightness", ICOL: "Colour",
    IMED: "Medium", ISRF: "Source form", ICES: "Location", IMIT: "Created by"
};
const MP4_TAG_NAMES = {
    "\u00A9nam": "Title", "\u00A9ART": "Artist", "\u00A9alb": "Album", "\u00A9day": "Date",
    "\u00A9cmt": "Comment", "\u00A9gen": "Genre", "\u00A9wrt": "Composer", "\u00A9too": "Encoder",
    "\u00A9lyr": "Lyrics", "\u00A9grp": "Grouping", "\u00A9cpy": "Copyright", "\u00A9des": "Description",
    "\u00A9dir": "Director", "\u00A9prd": "Producer", "\u00A9PRD": "Producer", "\u00A9st3": "Subtitle",
    "\u00A9url": "URL", "\u00A9xyz": "Location", "\u00A9mak": "Camera make", "\u00A9mod": "Camera model",
    aART: "Album artist", trkn: "Track", disk: "Disc", tmpo: "BPM", cpil: "Compilation",
    covr: "Cover image", gnre: "Genre", desc: "Description", ldes: "Long description",
    sonm: "Sort title", soal: "Sort album", soar: "Sort artist", soco: "Sort composer",
    tvsh: "TV show", tven: "Episode ID", tvsn: "Season", tves: "Episode", stik: "Media kind",
    pgap: "Gapless playback", purd: "Purchase date", pcst: "Podcast"
};

function tagLabelFromKey(key) {
    const upper = String(key || "").trim().toUpperCase();
    if (AUDIO_TAG_NAMES[upper]) return AUDIO_TAG_NAMES[upper];
    return upper.toLowerCase().replace(/[_-]+/g, " ").replace(/\b\w/g, ch => ch.toUpperCase());
}

function decodeTagLatin1(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
}

function decodeTagText(bytes, encoding = "utf-8") {
    if (!bytes || !bytes.length) return "";
    try {
        return new TextDecoder(encoding, {fatal: false}).decode(bytes);
    } catch {
        return decodeTagLatin1(bytes);
    }
}

function decodeTagUtf16(bytes, bigEndian = false) {
    if (!bytes || !bytes.length) return "";
    let little = !bigEndian;
    let start = 0;
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) { little = true; start = 2; }
    else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) { little = false; start = 2; }
    let out = "";
    for (let i = start; i + 1 < bytes.length; i += 2) {
        const code = little ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1];
        out += String.fromCharCode(code);
    }
    return out;
}

function id3DecodeBody(enc, body) {
    if (enc === 0) return decodeTagLatin1(body);
    if (enc === 1) return decodeTagUtf16(body);
    if (enc === 2) return decodeTagUtf16(body, true);
    if (enc === 3) return decodeTagText(body, "utf-8");
    return decodeTagLatin1(body);
}

function id3TextValue(data) {
    if (!data.length) return "";
    return id3DecodeBody(data[0], data.subarray(1)).replace(/^\ufeff/, "")
        .split("\u0000").map(part => part.trim()).filter(Boolean).join(" / ");
}

function id3PictureValue(data, major) {
    if (data.length < 4) return "";
    const enc = data[0];
    let pos = 1;
    let mime = "";
    if (major === 2) {
        mime = decodeTagLatin1(data.subarray(pos, pos + 3)).trim().toLowerCase();
        if (mime === "jpg") mime = "image/jpeg";
        else if (mime === "png") mime = "image/png";
        pos += 3;
    } else {
        let end = pos;
        while (end < data.length && data[end] !== 0) end++;
        mime = decodeTagLatin1(data.subarray(pos, end)).trim();
        pos = Math.min(data.length, end + 1);
    }
    if (pos >= data.length) return "";
    const picType = data[pos++];
    let desc = "";
    if (enc === 1 || enc === 2) {
        let end = pos;
        while (end + 1 < data.length && !(data[end] === 0 && data[end + 1] === 0)) end += 2;
        desc = decodeTagUtf16(data.subarray(pos, end), enc === 2).trim();
        pos = Math.min(data.length, end + 2);
    } else {
        let end = pos;
        while (end < data.length && data[end] !== 0) end++;
        desc = id3DecodeBody(enc, data.subarray(pos, end)).trim();
        pos = Math.min(data.length, end + 1);
    }
    const types = {3: "Front cover", 4: "Back cover", 5: "Leaflet", 6: "Media", 0: "Other"};
    return `${types[picType] || "Picture"} · ${mime || "image"}${desc ? ` · ${desc}` : ""} · ${formatSize(Math.max(0, data.length - pos))}`;
}

function id3CommentValue(data) {
    if (data.length < 5) return "";
    const enc = data[0];
    const body = data.subarray(4);
    let pos = 0;
    let desc = "";
    if (enc === 1 || enc === 2) {
        while (pos + 1 < body.length && !(body[pos] === 0 && body[pos + 1] === 0)) pos += 2;
        desc = decodeTagUtf16(body.subarray(0, pos), enc === 2).trim();
        pos = Math.min(body.length, pos + 2);
    } else {
        while (pos < body.length && body[pos] !== 0) pos++;
        desc = id3DecodeBody(enc, body.subarray(0, pos)).trim();
        pos = Math.min(body.length, pos + 1);
    }
    const text = id3DecodeBody(enc, body.subarray(pos)).replace(/^\ufeff/, "")
        .split("\u0000").map(part => part.trim()).filter(Boolean).join(" / ");
    return desc ? `${desc}: ${text}` : text;
}

function parseId3Frame(id, data, entries, major) {
    const name = ID3_FRAME_NAMES[id] || `Tag ${id}`;
    if (id === "TXXX") {
        const parts = id3DecodeBody(data[0] ?? 0, data.subarray(1)).replace(/^\ufeff/, "")
            .split("\u0000").map(part => part.trim());
        const desc = parts.shift() || "Custom";
        const value = parts.filter(Boolean).join(" / ");
        if (value) entries.push({label: `Custom: ${desc}`, value});
    } else if (id === "COMM" || id === "COM" || id === "USLT" || id === "ULT") {
        const value = id3CommentValue(data);
        if (value) entries.push({label: name, value});
    } else if (id === "APIC" || id === "PIC") {
        const value = id3PictureValue(data, major);
        if (value) entries.push({label: "Picture", value});
    } else if (id === "POPM") {
        let end = 0;
        while (end < data.length && data[end] !== 0) end++;
        const email = decodeTagLatin1(data.subarray(0, end));
        const rating = end + 1 < data.length ? data[end + 1] : 0;
        if (end + 1 < data.length) entries.push({label: "Rating", value: `${rating}/255${email ? ` (${email})` : ""}`});
    } else if (id === "PCNT") {
        let count = 0;
        for (let i = 0; i < data.length && i < 6; i++) count = count * 256 + data[i];
        if (count) entries.push({label: "Play count", value: String(count)});
    } else if (/^T/.test(id) || /^W/.test(id)) {
        const value = id3TextValue(data);
        if (value) entries.push({label: name, value});
    }
}

function inspectId3v2(bytes, start = 0) {
    if (start + 10 > bytes.length || inspectText(bytes, start, 3) !== "ID3") return null;
    const major = bytes[start + 3];
    if (major < 2 || major > 4) return null;
    const flags = bytes[start + 5];
    const size = ((bytes[start + 6] & 0x7f) << 21) | ((bytes[start + 7] & 0x7f) << 14) |
        ((bytes[start + 8] & 0x7f) << 7) | (bytes[start + 9] & 0x7f);
    if (size <= 0) return null;
    let offset = start + 10;
    const end = Math.min(bytes.length, offset + size);
    if (flags & 0x40) {
        if (offset + 4 > end) return {entries: [], found: true};
        if (major === 3) {
            const extSize = inspectU32BE(bytes, offset);
            offset += 4 + extSize;
        } else if (major === 4) {
            const extSize = ((bytes[offset] & 0x7f) << 21) | ((bytes[offset + 1] & 0x7f) << 14) |
                ((bytes[offset + 2] & 0x7f) << 7) | (bytes[offset + 3] & 0x7f);
            offset += Math.max(0, extSize);
        } else {
            offset += 4;
        }
    }
    const entries = [];
    let frames = 0;
    while (offset < end && frames < 200) {
        frames++;
        if (bytes[offset] === 0) break;
        let id, frameSize, headerSize;
        if (major === 2) {
            if (offset + 6 > end) break;
            id = inspectText(bytes, offset, 3);
            frameSize = (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5];
            headerSize = 6;
        } else {
            if (offset + 10 > end) break;
            id = inspectText(bytes, offset, 4);
            frameSize = major === 4
                ? ((bytes[offset + 4] & 0x7f) << 21) | ((bytes[offset + 5] & 0x7f) << 14) |
                    ((bytes[offset + 6] & 0x7f) << 7) | (bytes[offset + 7] & 0x7f)
                : inspectU32BE(bytes, offset + 4);
            headerSize = 10;
        }
        if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
        if (frameSize <= 0 || offset + headerSize + frameSize > end) break;
        const data = bytes.subarray(offset + headerSize, offset + headerSize + frameSize);
        offset += headerSize + frameSize;
        parseId3Frame(id, data, entries, major);
    }
    return {entries, found: true};
}

function inspectId3v1(bytes) {
    if (bytes.length < 128) return null;
    const at = bytes.length - 128;
    if (inspectText(bytes, at, 3) !== "TAG") return null;
    const field = (offset, length) => decodeTagLatin1(bytes.subarray(at + offset, at + offset + length))
        .replace(/\0+$/g, "").trim();
    const entries = [];
    const add = (label, value) => { if (value) entries.push({label, value}); };
    add("ID3v1 title", field(3, 30));
    add("ID3v1 artist", field(33, 30));
    add("ID3v1 album", field(63, 30));
    add("ID3v1 year", field(93, 4));
    if (bytes[at + 125] === 0 && bytes[at + 126] !== 0) {
        add("ID3v1 comment", field(97, 28));
        add("ID3v1 track", String(bytes[at + 126]));
    } else {
        add("ID3v1 comment", field(97, 30));
    }
    const genre = bytes[at + 127];
    if (genre && genre !== 255) add("ID3v1 genre", String(genre));
    return {entries, found: true};
}

function parseVorbisCommentBlock(data, start, entries) {
    let at = start;
    if (at + 8 > data.length) return;
    const vendorLen = inspectU32LE(data, at);
    at += 4;
    if (at + vendorLen + 4 > data.length) return;
    at += vendorLen;
    let count = inspectU32LE(data, at);
    at += 4;
    if (count > 500) count = 500;
    for (let i = 0; i < count && at + 4 <= data.length; i++) {
        const len = inspectU32LE(data, at);
        at += 4;
        if (at + len > data.length) break;
        const raw = decodeTagText(data.subarray(at, at + len), "utf-8");
        at += len;
        const eq = raw.indexOf("=");
        if (eq <= 0) continue;
        const key = raw.slice(0, eq).trim();
        const value = raw.slice(eq + 1).trim();
        if (value) entries.push({label: tagLabelFromKey(key), value});
    }
}

function inspectFlacPicture(block) {
    if (block.length < 32) return "";
    const type = inspectU32BE(block, 0);
    let at = 4;
    const mimeLen = inspectU32BE(block, at); at += 4;
    if (at + mimeLen > block.length) return "";
    const mime = decodeTagText(block.subarray(at, at + mimeLen), "utf-8"); at += mimeLen;
    if (at + 4 > block.length) return "";
    const descLen = inspectU32BE(block, at); at += 4;
    if (at + descLen > block.length) return "";
    const desc = decodeTagText(block.subarray(at, at + descLen), "utf-8"); at += descLen;
    if (at + 20 > block.length) return "";
    const width = inspectU32BE(block, at);
    const height = inspectU32BE(block, at + 4);
    const dataLen = inspectU32BE(block, at + 16);
    const types = {3: "Front cover", 4: "Back cover", 5: "Leaflet", 6: "Media", 0: "Other"};
    const parts = [types[type] || "Picture", mime || "image"];
    if (desc) parts.push(desc);
    if (width && height) parts.push(`${width} × ${height} px`);
    parts.push(formatSize(dataLen));
    return parts.join(" · ");
}

function inspectFlacTags(bytes) {
    if (!ascii(bytes, 0, "fLaC")) return null;
    const entries = [];
    let offset = 4;
    let blocks = 0;
    while (offset + 4 <= bytes.length && blocks < 32) {
        blocks++;
        const header = bytes[offset];
        const last = Boolean(header & 0x80);
        const type = header & 0x7f;
        const size = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
        offset += 4;
        if (offset + size > bytes.length) break;
        const block = bytes.subarray(offset, offset + size);
        if (type === 4) parseVorbisCommentBlock(block, 0, entries);
        else if (type === 6) {
            const pic = inspectFlacPicture(block);
            if (pic) entries.push({label: "Picture", value: pic});
        }
        offset += size;
        if (last) break;
    }
    return {entries, found: true};
}

function inspectOggTags(bytes) {
    if (!ascii(bytes, 0, "OggS")) return null;
    const entries = [];
    let offset = 0;
    let packets = 0;
    let current = [];
    while (offset + 27 <= bytes.length && packets < 12) {
        if (!ascii(bytes, offset, "OggS")) break;
        const segments = bytes[offset + 26];
        if (offset + 27 + segments > bytes.length) break;
        const table = bytes.subarray(offset + 27, offset + 27 + segments);
        let dataAt = offset + 27 + segments;
        for (const lace of table) {
            if (dataAt + lace > bytes.length) {
                return {entries, found: true};
            }
            for (let i = 0; i < lace; i++) current.push(bytes[dataAt + i]);
            dataAt += lace;
            if (lace < 255) {
                packets++;
                const packet = Uint8Array.from(current);
                current = [];
                if (packet.length >= 7 && packet[0] === 3 && inspectText(packet, 1, 6) === "vorbis") {
                    parseVorbisCommentBlock(packet, 7, entries);
                    return {entries, found: true};
                }
                if (packet.length >= 8 && inspectText(packet, 0, 8) === "OpusTags") {
                    parseVorbisCommentBlock(packet, 8, entries);
                    return {entries, found: true};
                }
            }
            if (current.length > 4 * 1024 * 1024) return {entries, found: true};
        }
        offset = dataAt;
    }
    return {entries, found: true};
}

function inspectRiffTags(bytes) {
    if (!ascii(bytes, 0, "RIFF")) return null;
    const entries = [];
    let offset = 12;
    let chunks = 0;
    while (offset + 8 <= bytes.length && chunks < 200) {
        chunks++;
        const id = inspectText(bytes, offset, 4);
        const size = inspectU32LE(bytes, offset + 4);
        const start = offset + 8;
        const end = start + size;
        if (end > bytes.length) break;
        if (id === "LIST" && size >= 4 && inspectText(bytes, start, 4) === "INFO") {
            let at = start + 4;
            while (at + 8 <= end) {
                const subId = inspectText(bytes, at, 4);
                const subSize = inspectU32LE(bytes, at + 4);
                const subStart = at + 8;
                if (subStart + subSize > end) break;
                const value = decodeTagLatin1(bytes.subarray(subStart, subStart + subSize)).replace(/\0+$/g, "").trim();
                if (value) entries.push({label: RIFF_INFO_NAMES[subId] || subId, value});
                at = subStart + subSize + (subSize & 1);
            }
        } else if (id === "id3 " || id === "ID3 ") {
            const id3 = inspectId3v2(bytes.subarray(start, end), 0);
            if (id3) entries.push(...id3.entries);
        } else if (id === "bext" && size >= 256) {
            const desc = decodeTagLatin1(bytes.subarray(start, start + 256)).replace(/\0+$/g, "").trim();
            const orig = size >= 288 ? decodeTagLatin1(bytes.subarray(start + 256, start + 288)).replace(/\0+$/g, "").trim() : "";
            const date = size >= 330 ? decodeTagLatin1(bytes.subarray(start + 320, start + 330)).replace(/\0+$/g, "").trim() : "";
            if (desc) entries.push({label: "BWF description", value: desc});
            if (orig) entries.push({label: "BWF originator", value: orig});
            if (date) entries.push({label: "BWF date", value: date});
        }
        offset = end + (size & 1);
    }
    return {entries, found: true};
}

function parseMp4DataAtom(bytes, start, end) {
    if (start + 8 > end) return null;
    const size = inspectU32BE(bytes, start);
    if (inspectText(bytes, start + 4, 4) !== "data") return null;
    const boxEnd = Math.min(end, start + size);
    const payloadStart = start + 8;
    if (size < 16 || payloadStart + 8 > boxEnd) return null;
    const kind = inspectU32BE(bytes, payloadStart) & 0x00ffffff;
    return {kind, body: bytes.subarray(payloadStart + 8, boxEnd)};
}

function parseMp4Item(bytes, type, start, end) {
    const name = MP4_TAG_NAMES[type] || (type.charCodeAt(0) === 0xA9 ? `Tag ${type.slice(1)}` : type);
    let at = start;
    const values = [];
    while (at + 8 <= end) {
        const size = inspectU32BE(bytes, at);
        if (size < 8 || at + size > end) break;
        if (inspectText(bytes, at + 4, 4) === "data") {
            const data = parseMp4DataAtom(bytes, at, end);
            if (data) values.push(data);
        }
        at += size;
    }
    if (!values.length) {
        if (end - start >= 4) {
            const len = inspectU16BE(bytes, start);
            const skip = (len === end - start - 4 || len === end - start - 2) ? 4 : 0;
            const text = decodeTagText(bytes.subarray(start + skip, end), "utf-8").replace(/\u0000/g, "").trim();
            if (text) return [{label: name, value: text}];
        }
        return null;
    }
    const out = [];
    for (const {kind, body} of values) {
        let value = "";
        if (type === "covr") {
            const mime = kind === 14 ? "image/png" : kind === 13 ? "image/jpeg" : "image";
            value = `${mime} · ${formatSize(body.length)}`;
        } else if (type === "trkn" || type === "disk") {
            const num = body.length >= 4 ? inspectU16BE(body, 2) : 0;
            const total = body.length >= 6 ? inspectU16BE(body, 4) : 0;
            if (num) value = `${num}${total ? ` of ${total}` : ""}`;
        } else if (type === "tmpo") {
            if (body.length >= 2) value = String(inspectU16BE(body, 0));
            else if (body.length === 1) value = String(body[0]);
        } else if (type === "cpil" || type === "pgap" || type === "pcst") {
            if (body.length) value = body[0] ? "Yes" : "No";
        } else if (type === "gnre") {
            if (body.length >= 2) value = String(inspectU16BE(body, 0) - 1);
        } else if (kind === 2) {
            value = decodeTagUtf16(body, true).replace(/\u0000/g, "").trim();
        } else if (body.length) {
            const text = decodeTagText(body, "utf-8").replace(/\u0000/g, "").trim();
            value = text || `${body.length} bytes`;
        }
        if (value) out.push({label: name, value});
    }
    return out;
}

function parseMp4Freeform(bytes, start, end, entries) {
    let at = start;
    let mean = "";
    let name = "";
    const values = [];
    while (at + 8 <= end) {
        const size = inspectU32BE(bytes, at);
        if (size < 8 || at + size > end) break;
        const child = inspectText(bytes, at + 4, 4);
        const payloadStart = at + 8;
        const payloadEnd = at + size;
        if (child === "mean" || child === "name") {
            const text = decodeTagText(bytes.subarray(payloadStart + 4, payloadEnd), "utf-8").replace(/\u0000/g, "").trim();
            if (child === "mean") mean = text; else name = text;
        } else if (child === "data") {
            const data = parseMp4DataAtom(bytes, at, end);
            if (data) values.push(data);
        }
        at += size;
    }
    const label = name || mean || "Custom tag";
    for (const {kind, body} of values) {
        const text = kind === 2 ? decodeTagUtf16(body, true) : decodeTagText(body, "utf-8");
        const value = text.replace(/\u0000/g, "").trim();
        if (value) entries.push({label, value});
    }
}

function parseMp4Boxes(bytes, start, end, entries, depth) {
    if (depth > 6) return;
    let offset = start;
    let count = 0;
    while (offset + 8 <= end && count < 1000) {
        count++;
        let size = inspectU32BE(bytes, offset);
        const type = inspectText(bytes, offset + 4, 4);
        let header = 8;
        if (size === 1) {
            if (offset + 16 > end) break;
            size = inspectU32BE(bytes, offset + 8) * 4294967296 + inspectU32BE(bytes, offset + 12);
            header = 16;
        } else if (size === 0) {
            size = end - offset;
        }
        if (size < header || offset + size > end) break;
        const payloadStart = offset + header;
        const boxEnd = offset + size;
        if (type === "moov" || type === "udta" || type === "ilst") {
            parseMp4Boxes(bytes, payloadStart, boxEnd, entries, depth + 1);
        } else if (type === "meta") {
            let childStart = payloadStart;
            if (childStart + 8 <= boxEnd && inspectText(bytes, childStart + 4, 4) !== "hdlr") childStart += 4;
            parseMp4Boxes(bytes, childStart, boxEnd, entries, depth + 1);
        } else if (type === "----") {
            parseMp4Freeform(bytes, payloadStart, boxEnd, entries);
        } else if (MP4_TAG_NAMES[type] || type.charCodeAt(0) === 0xA9) {
            const items = parseMp4Item(bytes, type, payloadStart, boxEnd);
            if (items) entries.push(...items);
        }
        offset = boxEnd;
    }
}

function inspectMp4Tags(bytes) {
    if (!ascii(bytes, 4, "ftyp")) return null;
    const entries = [];
    parseMp4Boxes(bytes, 0, bytes.length, entries, 0);
    return {entries, found: true};
}

function ebmlId(bytes, at, end) {
    if (at >= end) return null;
    const first = bytes[at];
    if (!first) return null;
    let len = 1;
    let mask = 0x80;
    while (len <= 4 && mask && !(first & mask)) { mask >>= 1; len++; }
    if (len > 4 || at + len > end) return null;
    let id = "";
    for (let i = 0; i < len; i++) id += bytes[at + i].toString(16).padStart(2, "0");
    return {id, len};
}

function ebmlSize(bytes, at, end) {
    if (at >= end) return null;
    const first = bytes[at];
    if (!first) return null;
    let len = 1;
    let mask = 0x80;
    while (len <= 8 && !(first & mask)) { mask >>= 1; len++; }
    if (len > 8 || at + len > end) return null;
    let value = first & (mask - 1);
    let allOnes = value === mask - 1;
    for (let i = 1; i < len; i++) {
        value = value * 256 + bytes[at + i];
        if (bytes[at + i] !== 0xff) allOnes = false;
    }
    return {value, len, unknown: allOnes};
}

function inspectEbmlTags(bytes) {
    if (!(bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)) return null;
    const entries = [];
    const masters = new Set(["18538067", "1549a966", "1254c367", "7373"]);
    const walk = (start, end, depth) => {
        if (depth > 5) return;
        let at = start;
        let count = 0;
        while (at < end && count < 2000) {
            count++;
            const idInfo = ebmlId(bytes, at, end);
            if (!idInfo) break;
            at += idInfo.len;
            const sizeInfo = ebmlSize(bytes, at, end);
            if (!sizeInfo) break;
            at += sizeInfo.len;
            const size = sizeInfo.unknown ? end - at : sizeInfo.value;
            const boxEnd = Math.min(end, at + size);
            if (boxEnd < at) break;
            const id = idInfo.id;
            if (masters.has(id)) {
                walk(at, boxEnd, depth + 1);
            } else if (id === "67c8") {
                let child = at;
                let tagName = "";
                let tagValue = "";
                while (child < boxEnd) {
                    const cid = ebmlId(bytes, child, boxEnd);
                    if (!cid) break;
                    child += cid.len;
                    const csize = ebmlSize(bytes, child, boxEnd);
                    if (!csize) break;
                    child += csize.len;
                    const cend = csize.unknown ? boxEnd : Math.min(boxEnd, child + csize.value);
                    if (cid.id === "45a3") tagName = decodeTagText(bytes.subarray(child, cend), "utf-8").trim();
                    else if (cid.id === "4487") tagValue = decodeTagText(bytes.subarray(child, cend), "utf-8").trim();
                    else if (cid.id === "4485") tagValue = `${formatSize(cend - child)}`;
                    child = cend;
                }
                if (tagName && tagValue) entries.push({label: tagLabelFromKey(tagName), value: tagValue});
            } else if (id === "7ba9" || id === "4d80" || id === "5741") {
                const text = decodeTagText(bytes.subarray(at, boxEnd), "utf-8").replace(/\u0000/g, "").trim();
                if (text) {
                    entries.push({
                        label: id === "7ba9" ? "Title" : id === "4d80" ? "Muxing app" : "Writing app",
                        value: text
                    });
                }
            } else if (id === "4489" && (size === 4 || size === 8)) {
                const view = new DataView(bytes.buffer, bytes.byteOffset + at, size);
                const value = size === 4 ? view.getFloat32(0, false) : view.getFloat64(0, false);
                if (Number.isFinite(value) && value > 0) {
                    entries.push({label: "Duration", value: value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`});
                }
            } else if (id === "4461" && size === 8) {
                const ns = inspectU32BE(bytes, at) * 4294967296 + inspectU32BE(bytes, at + 4);
                const ms = Math.round(ns / 1e6);
                if (ms >= 0 && ms <= 253402300799999) {
                    const date = new Date(Date.UTC(2001, 0, 1) + ms);
                    entries.push({label: "Date", value: date.toISOString().replace("T", " ").slice(0, 19) + " UTC"});
                }
            }
            at = boxEnd;
            if (sizeInfo.unknown) break;
        }
    };
    walk(0, bytes.length, 0);
    return {entries, found: true};
}

function parseMediaTags(bytes, mime) {
    const entries = [];
    let found = false;
    const take = result => {
        if (!result) return;
        found = true;
        if (result.entries) entries.push(...result.entries);
    };
    if (bytes.length >= 10 && inspectText(bytes, 0, 3) === "ID3") take(inspectId3v2(bytes, 0));
    if (mime === "audio/mpeg" || mime === "audio/x-mpeg" || mime === "audio/aac") take(inspectId3v1(bytes));
    if (mime === "audio/flac" || ascii(bytes, 0, "fLaC")) take(inspectFlacTags(bytes));
    if (mime === "audio/ogg" || mime === "audio/opus" || mime === "video/ogg" || ascii(bytes, 0, "OggS")) take(inspectOggTags(bytes));
    if (mime === "audio/wav" || mime === "video/x-msvideo" || ascii(bytes, 0, "RIFF")) take(inspectRiffTags(bytes));
    if (mime === "audio/mp4" || mime === "video/mp4" || mime === "video/quicktime" || mime === "video/3gpp" || ascii(bytes, 4, "ftyp")) take(inspectMp4Tags(bytes));
    if (mime === "video/webm" || mime === "video/x-matroska" || (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)) {
        take(inspectEbmlTags(bytes));
    }
    const seen = new Set();
    const cleaned = [];
    for (const item of entries) {
        const label = String(item.label || "").trim();
        const value = String(item.value || "").trim();
        if (!label || !value) continue;
        const key = `${label}\u0000${value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        cleaned.push({label, value});
        if (cleaned.length >= 200) break;
    }
    return {found, entries: cleaned};
}

function parseAllMetadata(bytes, mime) {
    const exif = parseExif(bytes, mime);
    const media = parseMediaTags(bytes, mime);
    return {found: exif.found || media.found, entries: [...exif.entries, ...media.entries]};
}

function exifReaderMarkup() {
    return `
        <div class="exif-reader" data-exif-reader>
            <div class="code-reader-bar">
                <button type="button" class="btn-secondary code-read-btn" data-exif-read>Read EXIF / tags</button>
                <p class="inspector-note" data-exif-note>Camera, date, audio and video tags. Read only when you click.</p>
            </div>
            <div class="exif-results" data-exif-results hidden></div>
        </div>
    `;
}

function renderExifReader(entry) {
    if (!entry || inspectedId !== entry.id) return;
    const root = $("[data-exif-reader]", $("#fileInspectorBody"));
    if (!root) return;
    const scan = exifReads.get(entry.id) || {status: "idle", entries: [], error: "", visible: true};
    const button = $("[data-exif-read]", root);
    const note = $("[data-exif-note]", root);
    const box = $("[data-exif-results]", root);
    if (!button || !note || !box) return;
    if (scan.status === "done") {
        button.textContent = scan.visible ? "Hide EXIF / tags" : "Show EXIF / tags";
        if (scan.entries.length) {
            note.textContent = `${scan.entries.length} ${scan.entries.length === 1 ? "tag" : "tags"} found.`;
        } else {
            note.textContent = scan.error || "No EXIF or tags were found in this file.";
        }
        if (scan.entries.length && scan.visible) {
            box.hidden = false;
            box.innerHTML = `<ul class="inspector-strings">${scan.entries.map(item => `<li><code>${escapeHtml(item.label)}: ${escapeHtml(item.value)}</code></li>`).join("")}</ul>`;
        } else {
            box.hidden = true;
            box.innerHTML = "";
        }
    } else if (scan.status === "error") {
        button.textContent = "Read EXIF / tags";
        note.textContent = scan.error || "The EXIF or tags could not be read.";
        box.hidden = true;
        box.innerHTML = "";
    } else {
        button.textContent = "Read EXIF / tags";
        note.textContent = "Camera, date, audio and video tags. Read only when you click.";
        box.hidden = true;
        box.innerHTML = "";
    }
}

function readExifFor(entry) {
    if (!entry || !entry.bytes) return;
    const existing = exifReads.get(entry.id);
    if (existing && existing.status === "done") {
        existing.visible = !existing.visible;
        renderExifReader(entry);
        return;
    }
    try {
        const parsed = parseAllMetadata(entry.bytes, mimeForBytes(entry.bytes) || mimeForName(entry.name) || "");
        exifReads.set(entry.id, {
            status: "done",
            entries: parsed.entries,
            error: parsed.found ? "No readable EXIF or tags were found." : "No EXIF or tag data was found in this file.",
            visible: true
        });
    } catch {
        exifReads.set(entry.id, {
            status: "error",
            entries: [],
            error: "The EXIF data could not be read.",
            visible: true
        });
    }
    renderExifReader(entry);
}

function binwalkReaderMarkup() {
    return `
        <div class="exif-reader" data-binwalk-reader>
            <div class="code-reader-bar">
                <button type="button" class="btn-secondary code-read-btn" data-binwalk-run>Run binwalk</button>
                <p class="inspector-note" data-binwalk-note>Finds embedded file signatures at any offset. Scanned only when you click.</p>
            </div>
            <div class="exif-results" data-binwalk-results hidden></div>
        </div>
    `;
}

function renderBinwalkReader(entry) {
    if (!entry || inspectedId !== entry.id) return;
    const root = $("[data-binwalk-reader]", $("#fileInspectorBody"));
    if (!root) return;
    const scan = binwalkReads.get(entry.id) || {status: "idle", findings: [], visible: true};
    const button = $("[data-binwalk-run]", root);
    const note = $("[data-binwalk-note]", root);
    const box = $("[data-binwalk-results]", root);
    if (!button || !note || !box) return;
    if (scan.status === "scanning") {
        button.disabled = true;
        button.textContent = "Scanning…";
        note.textContent = "Scanning file signatures…";
        box.hidden = true;
        box.innerHTML = "";
        return;
    }
    button.disabled = false;
    if (scan.status === "done") {
        if (scan.error) {
            button.textContent = "Run binwalk";
            note.textContent = scan.error;
            box.hidden = true;
            box.innerHTML = "";
            return;
        }
        const count = scan.findings.length;
        if (!count) {
            button.textContent = "Run binwalk";
            note.textContent = `No embedded file signatures were found${scan.truncated ? " in the first 8 MB" : ""}.`;
            box.hidden = true;
            box.innerHTML = "";
            return;
        }
        button.textContent = scan.visible ? "Hide results" : "Show results";
        const extras = [];
        if (scan.truncated) extras.push(`scanned the first ${formatSize(scan.scanned)} of ${formatSize(scan.total)}`);
        if (scan.stopped) extras.push(`stopped after ${count} findings`);
        note.textContent = `${count} ${count === 1 ? "signature" : "signatures"} found${extras.length ? ` · ${extras.join(" · ")}` : ""}.`;
        if (scan.visible) {
            box.hidden = false;
            const rows = scan.findings.map((item, index) => {
                const download = item.offset > 0
                    ? `<button type="button" class="btn-secondary code-result-btn binwalk-download" data-binwalk-download="${index}" title="Download the embedded ${escapeHtml(item.name)}">Download</button>`
                    : "";
                return `<li class="binwalk-finding"><code>0x${item.offset.toString(16).toUpperCase().padStart(8, "0")}  ${escapeHtml(item.name)}</code>${download}</li>`;
            }).join("");
            box.innerHTML = `<ul class="inspector-strings">${rows}</ul>`;
        } else {
            box.hidden = true;
            box.innerHTML = "";
        }
        return;
    }
    button.textContent = "Run binwalk";
    note.textContent = "Finds embedded file signatures at any offset. Scanned only when you click.";
    box.hidden = true;
    box.innerHTML = "";
}

function runBinwalkFor(entry) {
    if (!entry || !entry.bytes) return;
    const existing = binwalkReads.get(entry.id);
    if (existing && existing.status === "done" && !existing.error && existing.findings.length) {
        existing.visible = !existing.visible;
        renderBinwalkReader(entry);
        return;
    }
    binwalkReads.set(entry.id, {status: "scanning", findings: [], visible: true});
    renderBinwalkReader(entry);
    setTimeout(() => {
        let scan;
        try {
            scan = CipherFlowMagic.binwalkScan(entry.bytes);
        } catch {
            scan = {
                findings: [], report: "", truncated: false, stopped: false,
                scanned: 0, total: entry.bytes.length,
                error: "The binwalk scan could not finish."
            };
        }
        binwalkReads.set(entry.id, {status: "done", visible: true, ...scan});
        renderBinwalkReader(entry);
    }, 20);
}

function inspectEntry(entry) {
    const bytes = entry.bytes || new Uint8Array();
    const sniffed = mimeForBytes(bytes);
    const byName = mimeForName(entry.name);
    let mime = sniffed || byName || "application/octet-stream";
    const family = value => /^(audio|video)\/(mp4|quicktime|3gpp)$/.test(value) ? "mp4"
        : /^(audio|video)\/ogg$/.test(value) ? "ogg" : "";
    if (sniffed && byName && family(sniffed) && family(sniffed) === family(byName)) mime = byName;
    const source = sniffed ? "bytes" : byName ? "file name" : "unknown";
    const strings = printableStrings(bytes);
    const previewSource = sniffed || byName || entry.mime || "";
    const previewMime = previewSource.startsWith("image/") ? previewSource : "";
    return {
        typeName: INSPECT_TYPE_NAMES[mime] || "Binary file",
        mime,
        source,
        size: formatSize(bytes.length),
        byteCount: bytes.length,
        scanned: strings.truncated ? "First and last 64 KB" : "Whole file",
        details: inspectFormatDetails(bytes, sniffed),
        previewMime,
        strings: strings.strings,
        truncated: strings.truncated
    };
}

function syncViewerExpanded() {
    document.body.classList.toggle("viewer-expanded", [...viewerStates.values()].some(s => s.fullscreen));
}

function resetViewer(root) {
    if (!root) return;
    viewerLoadTokens.set(root, ++viewerToken);
    const s = viewerStates.get(root);
    if (s) {
        if (s.noteFlashTimer) clearTimeout(s.noteFlashTimer);
        if (s.scan) {
            s.scan.token++;
            s.scan.drag = null;
        }
        s.root.classList.remove("is-fullscreen");
        s.fullscreen = false;
        viewerStates.delete(root);
        syncViewerExpanded();
    }
    const pending = viewerPendingUrls.get(root);
    if (!pending) return;
    viewerPendingUrls.delete(root);
    try { URL.revokeObjectURL(pending); } catch { /* already gone */ }
}

function resetViewersIn(container) {
    if (!container) return;
    for (const root of [...container.querySelectorAll(".inspector-viewer")]) resetViewer(root);
}

function resetInspectorViewer() {
    resetViewersIn($("#fileInspectorBody"));
}

function resetAllViewers() {
    for (const root of new Set([...viewerStates.keys(), ...viewerPendingUrls.keys()])) resetViewer(root);
}

function loadViewerImage(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("decode failed"));
        img.src = url;
    });
}

function applyBitPlane(pixels, channelIndex, bit) {
    for (let i = 0; i < pixels.length; i += 4) {
        const value = ((pixels[i + channelIndex] >> bit) & 1) ? 255 : 0;
        pixels[i] = value;
        pixels[i + 1] = value;
        pixels[i + 2] = value;
        pixels[i + 3] = 255;
    }
    return pixels;
}

function applySuperimposed(pixels, bit) {
    for (let i = 0; i < pixels.length; i += 4) {
        pixels[i] = ((pixels[i] >> bit) & 1) ? 255 : 0;
        pixels[i + 1] = ((pixels[i + 1] >> bit) & 1) ? 255 : 0;
        pixels[i + 2] = ((pixels[i + 2] >> bit) & 1) ? 255 : 0;
        pixels[i + 3] = 255;
    }
    return pixels;
}

function viewerNextZoom(current, direction, width = 1, height = 1) {
    const longest = Math.max(1, width, height);
    const maxScale = Math.min(VIEWER_ZOOM_LEVELS[VIEWER_ZOOM_LEVELS.length - 1], VIEWER_MAX_ZOOM_PX / longest);
    const levels = VIEWER_ZOOM_LEVELS.filter(level => level <= maxScale + 1e-9);
    if (direction > 0) return levels.find(level => level > current * 1.02) ?? null;
    let previous = null;
    for (const level of levels) {
        if (level < current / 1.02) previous = level;
    }
    return previous;
}

function viewerFitScale(width, height, stageWidth, stageHeight) {
    const fit = Math.min(
        Math.max(40, stageWidth - 24) / width,
        Math.max(40, stageHeight - 24) / height
    );
    return Math.max(0.02, Math.min(16, fit));
}

function viewerMarkup() {
    const channelOptions = [["base", "Base image"], ["super", "Superimposed RGB"], ["red", "Red"], ["green", "Green"], ["blue", "Blue"], ["alpha", "Alpha"]]
        .map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
    const bitOptions = Array.from({length: 8}, (_, bit) =>
        `<option value="${bit}">${bit}${bit === 0 ? " (LSB)" : bit === 7 ? " (MSB)" : ""}</option>`).join("");
    return `
        <div class="inspector-viewer">
            <div class="viewer-controls" data-viewer-controls hidden>
                <div class="viewer-pickers">
                    <label class="viewer-field"><span>View</span><select data-viewer-view title="Superimposed RGB combines the red, green and blue bit planes of one bit into a colour image.">${channelOptions}</select></label>
                    <label class="viewer-field"><span>Bit</span><select data-viewer-bit title="Bit 0 is the least significant bit; bit 7 is the most significant bit." disabled>${bitOptions}</select></label>
                </div>
                <div class="viewer-actions">
                    <div class="viewer-zoom" role="group" aria-label="Image zoom">
                        <button type="button" data-viewer-zoom-out title="Zoom out" aria-label="Zoom out">−</button>
                        <output data-viewer-zoom-label aria-label="Zoom level">100%</output>
                        <button type="button" data-viewer-zoom-in title="Zoom in" aria-label="Zoom in">+</button>
                        <button type="button" data-viewer-fit title="Fit the image in the viewer">Fit</button>
                        <button type="button" data-viewer-actual title="Show the image at 100%">1:1</button>
                    </div>
                    <button type="button" class="viewer-scan-btn" data-viewer-scan-toggle title="Drag a box over a QR code or barcode to scan it" aria-label="Drag a box over a QR code or barcode to scan it" aria-pressed="false">Scan area</button>
                    <button type="button" class="viewer-fullscreen-btn" data-viewer-fullscreen title="Open in a full-window box" aria-label="Open in a full-window box" aria-pressed="false">Full screen</button>
                </div>
            </div>
            <div class="viewer-stage" data-viewer-stage tabindex="0" aria-label="Image preview viewport, loading" aria-busy="true">
                <div class="viewer-stage-inner">
                    <p class="viewer-message" data-viewer-message>Loading image preview…</p>
                    <div class="viewer-canvas-wrap" data-viewer-canvas-wrap hidden>
                        <canvas class="viewer-canvas" data-viewer-canvas role="img" aria-label="Image preview" hidden></canvas>
                        <div class="viewer-crop-layer" data-viewer-crop-layer hidden>
                            <div class="viewer-crop-box" data-viewer-crop-box hidden>
                                <span class="viewer-crop-handle" data-crop-handle="nw" aria-hidden="true"></span>
                                <span class="viewer-crop-handle" data-crop-handle="n" aria-hidden="true"></span>
                                <span class="viewer-crop-handle" data-crop-handle="ne" aria-hidden="true"></span>
                                <span class="viewer-crop-handle" data-crop-handle="e" aria-hidden="true"></span>
                                <span class="viewer-crop-handle" data-crop-handle="se" aria-hidden="true"></span>
                                <span class="viewer-crop-handle" data-crop-handle="s" aria-hidden="true"></span>
                                <span class="viewer-crop-handle" data-crop-handle="sw" aria-hidden="true"></span>
                                <span class="viewer-crop-handle" data-crop-handle="w" aria-hidden="true"></span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="viewer-scan-panel" data-viewer-scan-panel hidden>
                <div class="viewer-scan-bar">
                    <div class="viewer-scan-copy">
                        <b class="viewer-scan-title">Scan selected area</b>
                        <p class="inspector-note" data-viewer-scan-note aria-live="polite"></p>
                    </div>
                    <div class="viewer-scan-actions">
                        <button type="button" class="btn-secondary code-result-btn" data-viewer-scan-run disabled>Scan selection</button>
                    </div>
                </div>
                <div class="code-results viewer-scan-results" data-viewer-scan-results hidden></div>
            </div>
            <p class="inspector-note" data-viewer-note hidden></p>
        </div>
    `;
}

function showViewerError(root) {
    if (!root) return;
    const message = $("[data-viewer-message]", root);
    const stage = $("[data-viewer-stage]", root);
    const controls = $("[data-viewer-controls]", root);
    const note = $("[data-viewer-note]", root);
    if (message) {
        message.textContent = "This browser cannot show a preview of this image.";
        message.hidden = false;
    }
    if (stage) {
        stage.setAttribute("aria-busy", "false");
        stage.setAttribute("aria-label", "Image preview unavailable");
    }
    if (controls) controls.hidden = true;
    if (note) note.hidden = true;
}

function updateViewerLabels(s) {
    if (!s) return;
    const channel = s.view === "base" || s.view === "super" ? "" : `${s.view[0].toUpperCase()}${s.view.slice(1)}`;
    const viewLabel = s.view === "base"
        ? `Base image of ${s.name}`
        : s.view === "super"
            ? `Superimposed RGB bit ${s.bit} plane of ${s.name}`
            : `${channel} bit ${s.bit} plane of ${s.name}`;
    s.canvas.setAttribute("aria-label", `${viewLabel}, ${s.width} × ${s.height} pixels, shown at ${Math.round(s.scale * 100)}%`);
    s.zoomLabel.textContent = `${Math.round(s.scale * 100)}%`;
    s.zoomLabel.title = `${Math.round(s.width * s.scale)} × ${Math.round(s.height * s.scale)} px on screen`;
    s.viewSelect.value = s.view;
    s.bitSelect.value = String(s.bit);
    s.bitSelect.disabled = s.view === "base" || s.reduced;
    const notes = [];
    if (s.view === "base") {
        if (s.reduced) notes.push(`Reduced from ${s.origW} × ${s.origH} px; bit planes need an image with 8 million pixels or fewer and no side over 4096 px.`);
        notes.push("Drag the image to pan. Use Ctrl + scroll to zoom.");
    } else if (s.view === "super") {
        notes.push("Red, green and blue show that channel's bit; white = all three are 1, black = all three are 0. Drag the image to pan; use Ctrl + scroll to zoom.");
    } else {
        notes.push("White = 1, black = 0. Drag the image to pan; use Ctrl + scroll to zoom.");
    }
    if (s.fullscreen) notes.push(s.scan && s.scan.active ? "Press Escape to stop scanning; press it again to exit full screen." : "Press Escape to exit full screen.");
    s.note.textContent = notes.join(" ");
    s.zoomOut.disabled = viewerNextZoom(s.scale, -1, s.width, s.height) == null;
    s.zoomIn.disabled = viewerNextZoom(s.scale, 1, s.width, s.height) == null;
    s.fit.setAttribute("aria-pressed", String(s.mode === "fit"));
    s.actual.setAttribute("aria-pressed", String(s.mode === "manual" && Math.abs(s.scale - 1) < 0.001));
}

function applyViewerZoom(s) {
    if (!s) return;
    if (s.mode === "fit" && s.stage.clientWidth > 0 && s.stage.clientHeight > 0) {
        s.scale = viewerFitScale(s.width, s.height, s.stage.clientWidth, s.stage.clientHeight);
    }
    const onScreenW = Math.max(1, Math.round(s.width * s.scale));
    const onScreenH = Math.max(1, Math.round(s.height * s.scale));
    s.canvas.style.width = `${onScreenW}px`;
    s.canvas.style.height = `${onScreenH}px`;
    s.canvas.classList.toggle("pixelated", s.view !== "base" || s.scale >= 1);
    s.stage.classList.toggle("can-pan", s.stage.scrollWidth > s.stage.clientWidth + 1 || s.stage.scrollHeight > s.stage.clientHeight + 1);
    updateViewerLabels(s);
    renderScanOverlay(s);
    if (s.mode === "fit" && (s.stage.clientWidth <= 0 || s.stage.clientHeight <= 0) && !s.fitPending) {
        s.fitPending = true;
        requestAnimationFrame(() => {
            s.fitPending = false;
            if (viewerStates.get(s.root) === s && s.mode === "fit") applyViewerZoom(s);
        });
    }
}

function renderViewerView(s) {
    if (!s) return;
    if (s.view === "base" || s.reduced) {
        s.ctx.clearRect(0, 0, s.width, s.height);
        s.ctx.drawImage(s.base, 0, 0);
    } else if (s.view === "super") {
        const image = s.baseCtx.getImageData(0, 0, s.width, s.height);
        applySuperimposed(image.data, s.bit);
        s.ctx.putImageData(image, 0, 0);
    } else {
        const channel = VIEWER_CHANNELS[s.view];
        const image = s.baseCtx.getImageData(0, 0, s.width, s.height);
        applyBitPlane(image.data, channel, s.bit);
        s.ctx.putImageData(image, 0, 0);
    }
    applyViewerZoom(s);
}

function zoomViewerAt(s, next, clientX = null, clientY = null) {
    if (!s || next == null) return;
    const stageRect = s.stage.getBoundingClientRect();
    const canvasRect = s.canvas.getBoundingClientRect();
    const anchorX = clientX == null ? stageRect.left + s.stage.clientWidth / 2 : clientX;
    const anchorY = clientY == null ? stageRect.top + s.stage.clientHeight / 2 : clientY;
    const fx = canvasRect.width ? Math.min(1, Math.max(0, (anchorX - canvasRect.left) / canvasRect.width)) : 0.5;
    const fy = canvasRect.height ? Math.min(1, Math.max(0, (anchorY - canvasRect.top) / canvasRect.height)) : 0.5;
    s.mode = "manual";
    s.scale = next;
    applyViewerZoom(s);
    const nextRect = s.canvas.getBoundingClientRect();
    s.stage.scrollLeft += nextRect.left + fx * nextRect.width - anchorX;
    s.stage.scrollTop += nextRect.top + fy * nextRect.height - anchorY;
}

function stepViewerZoom(s, direction) {
    if (!s) return;
    zoomViewerAt(s, viewerNextZoom(s.scale, direction, s.width, s.height));
}

function flashViewerNote(s) {
    if (!s || !s.note || s.note.hidden || !s.note.textContent) return;
    if (s.noteFlashTimer) clearTimeout(s.noteFlashTimer);
    s.note.classList.remove("is-flashing");
    void s.note.offsetWidth;
    s.note.classList.add("is-flashing");
    s.noteFlashTimer = setTimeout(() => {
        s.noteFlashTimer = 0;
        s.note.classList.remove("is-flashing");
    }, 1600);
}

function startViewerPan(ev, s) {
    if (!s || ev.button !== 0 || ev.pointerType === "touch") return;
    if (s.scan && s.scan.active) return;
    if (!ev.target.closest || !ev.target.closest(".viewer-stage-inner")) return;
    s.pan = {id: ev.pointerId, x: ev.clientX, y: ev.clientY, left: s.stage.scrollLeft, top: s.stage.scrollTop, moved: false};
    try { s.stage.setPointerCapture(ev.pointerId); } catch { /* no capture */ }
    s.stage.classList.add("is-panning");
    ev.preventDefault();
}

function moveViewerPan(ev, s) {
    if (!s || !s.pan || s.pan.id !== ev.pointerId) return;
    const dx = ev.clientX - s.pan.x;
    const dy = ev.clientY - s.pan.y;
    if (!s.pan.moved && Math.hypot(dx, dy) < 3) return;
    s.pan.moved = true;
    s.stage.scrollLeft = s.pan.left - dx;
    s.stage.scrollTop = s.pan.top - dy;
    ev.preventDefault();
}

function endViewerPan(ev, s) {
    if (!s || !s.pan || s.pan.id !== ev.pointerId) return;
    const click = ev.type === "pointerup" && !s.pan.moved;
    s.pan = null;
    s.stage.classList.remove("is-panning");
    try {
        if (s.stage.hasPointerCapture(ev.pointerId)) s.stage.releasePointerCapture(ev.pointerId);
    } catch { /* already gone */ }
    if (click) flashViewerNote(s);
}

function zoomViewerOnWheel(ev, s) {
    if (!s || !ev.ctrlKey) return;
    if (!ev.target.closest || !ev.target.closest(".inspector-viewer")) return;
    ev.preventDefault();
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 100 : 1;
    const delta = ev.deltaY * unit;
    if (!delta) return;
    if (Math.sign(delta) !== Math.sign(s.wheelDelta)) s.wheelDelta = 0;
    s.wheelDelta += delta;
    if (Math.abs(s.wheelDelta) < 40) return;
    const direction = s.wheelDelta < 0 ? 1 : -1;
    s.wheelDelta = 0;
    const next = viewerNextZoom(s.scale, direction, s.width, s.height);
    if (next == null) return;
    zoomViewerAt(s, next, ev.clientX, ev.clientY);
}

function setViewerMode(s, mode) {
    if (!s) return;
    if (mode === "fit") {
        s.mode = "fit";
        applyViewerZoom(s);
        s.stage.scrollLeft = 0;
        s.stage.scrollTop = 0;
        return;
    }
    zoomViewerAt(s, 1);
}

function syncViewerFullscreen(s) {
    if (!s) return;
    const expanded = s.root.classList.contains("is-fullscreen");
    s.fullscreen = expanded;
    if (s.fullBtn) {
        const label = expanded ? "Exit full screen" : "Full screen";
        if (s.fullBtn.textContent !== label) s.fullBtn.textContent = label;
        const hint = expanded ? "Exit full screen" : "Open in a full-window box";
        s.fullBtn.title = hint;
        s.fullBtn.setAttribute("aria-label", hint);
        s.fullBtn.setAttribute("aria-pressed", String(expanded));
    }
    syncViewerExpanded();
    requestAnimationFrame(() => {
        if (viewerStates.get(s.root) !== s) return;
        applyViewerZoom(s);
        if (s.mode === "fit") {
            s.stage.scrollLeft = 0;
            s.stage.scrollTop = 0;
        }
    });
}

function exitViewerFullscreen(s, focus = true) {
    if (!s) return;
    if (s.scan && s.scan.active) stopViewerScan(s);
    s.root.classList.remove("is-fullscreen");
    syncViewerFullscreen(s);
    if (focus && s.fullBtn) s.fullBtn.focus();
}

function toggleViewerFullscreen(s) {
    if (!s) return;
    if (s.root.classList.contains("is-fullscreen")) {
        exitViewerFullscreen(s);
        return;
    }
    for (const other of viewerStates.values()) {
        if (other !== s && other.fullscreen) exitViewerFullscreen(other, false);
    }
    s.root.classList.add("is-fullscreen");
    syncViewerFullscreen(s);
}

function setViewerOption(s, kind, value) {
    if (!s) return;
    if (kind === "view") {
        const valid = value === "base" || value === "super" || Object.prototype.hasOwnProperty.call(VIEWER_CHANNELS, value);
        s.view = valid ? value : "base";
        if (s.reduced) s.view = "base";
    } else if (kind === "bit") {
        const bit = Number(value);
        s.bit = Number.isInteger(bit) && bit >= 0 && bit <= 7 ? bit : 0;
    }
    renderViewerView(s);
    if (s.scan && s.scan.active) invalidateViewerScan(s);
}

/* ---------------------------------------------------------------- scan area */
function viewerClamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function viewerCanvasMetrics(s) {
    const rect = s.canvas.getBoundingClientRect();
    const sx = rect.width > 0 ? rect.width / Math.max(1, s.width) : s.scale;
    const sy = rect.height > 0 ? rect.height / Math.max(1, s.height) : s.scale;
    return {rect, sx: sx || 1, sy: sy || 1};
}

function renderScanOverlay(s) {
    if (!s || !s.cropLayer || !s.cropBox) return;
    const scan = s.scan;
    const active = Boolean(scan && scan.active);
    s.cropLayer.hidden = !active;
    if (!active || !scan.sel) {
        s.cropBox.hidden = true;
        return;
    }
    const m = viewerCanvasMetrics(s);
    const sel = scan.sel;
    s.cropBox.hidden = false;
    s.cropBox.style.left = `${sel.x * m.sx}px`;
    s.cropBox.style.top = `${sel.y * m.sy}px`;
    s.cropBox.style.width = `${Math.max(1, sel.w * m.sx)}px`;
    s.cropBox.style.height = `${Math.max(1, sel.h * m.sy)}px`;
}

function syncViewerScanUI(s) {
    if (!s || !s.scan) return;
    const scan = s.scan;
    const active = Boolean(scan.active);
    if (s.scanBtn) {
        s.scanBtn.textContent = active ? "Stop scan" : "Scan area";
        s.scanBtn.setAttribute("aria-pressed", String(active));
        const hint = active ? "Stop scanning a selected area" : "Drag a box over a QR code or barcode to scan it";
        s.scanBtn.title = hint;
        s.scanBtn.setAttribute("aria-label", hint);
    }
    if (s.scanPanel) s.scanPanel.hidden = !active;
    renderScanOverlay(s);
    if (s.note) updateViewerLabels(s);
    if (!active) {
        if (s.scanResults) {
            s.scanResults.hidden = true;
            s.scanResults.innerHTML = "";
        }
        return;
    }
    const loading = scan.status === "loading";
    if (s.scanRun) {
        s.scanRun.disabled = loading || !scan.sel;
        s.scanRun.textContent = loading ? "Reading…" : "Scan selection";
    }
    if (s.scanNote) {
        if (loading) {
            s.scanNote.textContent = scan.loadingStage || "Reading codes in the selected area…";
        } else if (scan.status === "error") {
            s.scanNote.textContent = scan.error || "The codes could not be read.";
        } else if (scan.status === "done") {
            const count = (scan.results || []).length;
            s.scanNote.textContent = count
                ? `${count} ${count === 1 ? "code" : "codes"} found in the selected area. Drag the box to scan again.`
                : "No QR codes or barcodes were found in the selected area. Resize the box and try again.";
        } else if (scan.drag && scan.drag.changed) {
            s.scanNote.textContent = "Release to scan the selected area.";
        } else if (scan.sel) {
            s.scanNote.textContent = "Drag inside the box to move it. Drag a handle or edge to resize it. Release to scan.";
        } else {
            s.scanNote.textContent = "Drag a box over a QR code or barcode. Release to scan it.";
        }
    }
    const results = scan.results || [];
    if (s.scanResults) {
        s.scanResults.hidden = !results.length;
        s.scanResults.innerHTML = results.length ? codeResultCardsMarkup(results, "data-scan-copy", "data-scan-use") : "";
    }
}

function startViewerScan(s) {
    if (!s || !s.scan || !s.fullscreen || s.scan.active) return;
    const scan = s.scan;
    scan.active = true;
    scan.sel = null;
    scan.drag = null;
    scan.token++;
    scan.status = "idle";
    scan.results = [];
    scan.error = "";
    scan.loadingStage = "";
    syncViewerScanUI(s);
}

function stopViewerScan(s) {
    const scan = s && s.scan;
    if (!scan) return;
    scan.active = false;
    scan.sel = null;
    scan.drag = null;
    scan.token++;
    scan.status = "idle";
    scan.results = [];
    scan.error = "";
    scan.loadingStage = "";
    syncViewerScanUI(s);
}

function toggleViewerScan(s) {
    if (!s || !s.scan || !s.fullscreen) return;
    if (s.scan.active) stopViewerScan(s);
    else startViewerScan(s);
}

function invalidateViewerScan(s) {
    const scan = s && s.scan;
    if (!scan) return;
    scan.token++;
    scan.status = "idle";
    scan.results = [];
    scan.error = "";
    scan.loadingStage = "";
    syncViewerScanUI(s);
}

function scanIsCurrent(s, scan, token) {
    return viewerStates.get(s.root) === s && s.scan === scan && scan.active && scan.token === token;
}

function scanCanvasFromViewer(s, sel, paddingRatio = 0.1) {
    const sx = viewerClamp(Math.round(sel.x), 0, Math.max(0, s.width - 1));
    const sy = viewerClamp(Math.round(sel.y), 0, Math.max(0, s.height - 1));
    const sw = viewerClamp(Math.round(sel.x + sel.w) - sx, 1, s.width - sx);
    const sh = viewerClamp(Math.round(sel.y + sel.h) - sy, 1, s.height - sy);
    try {
        const pad = Math.max(24, Math.min(96, Math.round(Math.max(sw, sh) * paddingRatio)));
        const canvas = document.createElement("canvas");
        canvas.width = sw + pad * 2;
        canvas.height = sh + pad * 2;
        const ctx = canvas.getContext("2d", {willReadFrequently: true});
        if (!ctx) return null;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(s.canvas, sx, sy, sw, sh, pad, pad, sw, sh);
        return canvas;
    } catch {
        return null;
    }
}

function scanImageDataFromViewer(s, sel) {
    const canvas = scanCanvasFromViewer(s, sel);
    if (!canvas) return null;
    try {
        return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    } catch {
        return null;
    }
}

async function scanCodesSelection(s, scan, token, sel) {
    scan.loadingStage = window.ZXingWASM
        ? "Reading codes in the selected area…"
        : "Loading the local code reader (about 1 MB)…";
    syncViewerScanUI(s);
    const lib = await loadCodeReader();
    if (!scanIsCurrent(s, scan, token)) return;
    scan.loadingStage = "Reading codes in the selected area…";
    syncViewerScanUI(s);
    const imageData = scanImageDataFromViewer(s, sel);
    if (!imageData) throw new Error("The selected area could not be read.");
    const found = await lib.readBarcodes(imageData, {
        tryHarder: true,
        maxNumberOfSymbols: CODE_READER_MAX_SYMBOLS,
        formats: []
    });
    if (!scanIsCurrent(s, scan, token)) return;
    scan.results = collectCodeResults(lib, found);
    scan.status = "done";
}

async function scanViewerSelection(s) {
    if (!s || viewerStates.get(s.root) !== s) return;
    const scan = s.scan;
    if (!scan || !scan.active || !scan.sel || scan.status === "loading") return;
    const sel = {...scan.sel};
    const token = ++scan.token;
    scan.status = "loading";
    scan.results = [];
    scan.error = "";
    scan.loadingStage = window.ZXingWASM
        ? "Reading codes in the selected area…"
        : "Loading the local code reader (about 1 MB)…";
    syncViewerScanUI(s);
    try {
        await scanCodesSelection(s, scan, token, sel);
    } catch (err) {
        if (!scanIsCurrent(s, scan, token)) return;
        scan.status = "error";
        scan.error = err && err.message ? String(err.message) : "The codes could not be read.";
        scan.results = [];
    }
    if (scanIsCurrent(s, scan, token)) syncViewerScanUI(s);
}

function resizeViewerSelection(start, handle, dx, dy, maxW, maxH, minW, minH) {
    let left = start.x;
    let top = start.y;
    let right = start.x + start.w;
    let bottom = start.y + start.h;
    if (handle.includes("w")) left = viewerClamp(start.x + dx, 0, right - minW);
    if (handle.includes("e")) right = viewerClamp(start.x + start.w + dx, left + minW, maxW);
    if (handle.includes("n")) top = viewerClamp(start.y + dy, 0, bottom - minH);
    if (handle.includes("s")) bottom = viewerClamp(start.y + start.h + dy, top + minH, maxH);
    return {x: left, y: top, w: right - left, h: bottom - top};
}

function startViewerCrop(ev, s) {
    const scan = s && s.scan;
    if (!scan || !scan.active || scan.drag) return;
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const handleEl = ev.target.closest ? ev.target.closest("[data-crop-handle]") : null;
    const handle = handleEl && s.cropBox && s.cropBox.contains(handleEl) ? (handleEl.dataset.cropHandle || "") : "";
    const onBox = Boolean(!handle && scan.sel && ev.target.closest && ev.target.closest("[data-viewer-crop-box]"));
    const m = viewerCanvasMetrics(s);
    const imgX = viewerClamp((ev.clientX - m.rect.left) / m.sx, 0, s.width);
    const imgY = viewerClamp((ev.clientY - m.rect.top) / m.sy, 0, s.height);
    scan.drag = {
        id: ev.pointerId,
        mode: handle ? "resize" : onBox ? "move" : "draw",
        handle,
        startX: ev.clientX,
        startY: ev.clientY,
        startImgX: imgX,
        startImgY: imgY,
        startSel: scan.sel ? {...scan.sel} : null,
        metrics: m,
        changed: false
    };
    try { s.cropLayer.setPointerCapture(ev.pointerId); } catch { /* no capture */ }
}

function moveViewerCrop(ev, s) {
    const scan = s && s.scan;
    const drag = scan && scan.drag;
    if (!drag || drag.id !== ev.pointerId) return;
    const moved = Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY);
    if (moved < VIEWER_SCAN_DRAG_SLOP) return;
    ev.preventDefault();
    ev.stopPropagation();
    const m = drag.metrics;
    const dx = (ev.clientX - drag.startX) / m.sx;
    const dy = (ev.clientY - drag.startY) / m.sy;
    const minW = Math.min(s.width, Math.max(1, VIEWER_SCAN_MIN_PX / m.sx));
    const minH = Math.min(s.height, Math.max(1, VIEWER_SCAN_MIN_PX / m.sy));
    let next;
    if (drag.mode === "move" && drag.startSel) {
        next = {
            x: viewerClamp(drag.startSel.x + dx, 0, Math.max(0, s.width - drag.startSel.w)),
            y: viewerClamp(drag.startSel.y + dy, 0, Math.max(0, s.height - drag.startSel.h)),
            w: drag.startSel.w,
            h: drag.startSel.h
        };
    } else if (drag.mode === "resize" && drag.startSel) {
        next = resizeViewerSelection(drag.startSel, drag.handle, dx, dy, s.width, s.height, minW, minH);
    } else {
        const curX = viewerClamp((ev.clientX - m.rect.left) / m.sx, 0, s.width);
        const curY = viewerClamp((ev.clientY - m.rect.top) / m.sy, 0, s.height);
        let x1 = Math.min(drag.startImgX, curX);
        let x2 = Math.max(drag.startImgX, curX);
        let y1 = Math.min(drag.startImgY, curY);
        let y2 = Math.max(drag.startImgY, curY);
        if (x2 - x1 < minW) {
            if (curX >= drag.startImgX) {
                x2 = Math.min(s.width, x1 + minW);
                x1 = Math.max(0, x2 - minW);
            } else {
                x1 = Math.max(0, x2 - minW);
                x2 = Math.min(s.width, x1 + minW);
            }
        }
        if (y2 - y1 < minH) {
            if (curY >= drag.startImgY) {
                y2 = Math.min(s.height, y1 + minH);
                y1 = Math.max(0, y2 - minH);
            } else {
                y1 = Math.max(0, y2 - minH);
                y2 = Math.min(s.height, y1 + minH);
            }
        }
        next = {x: x1, y: y1, w: x2 - x1, h: y2 - y1};
    }
    const cur = scan.sel;
    if (cur && Math.abs(next.x - cur.x) < 1e-4 && Math.abs(next.y - cur.y) < 1e-4
        && Math.abs(next.w - cur.w) < 1e-4 && Math.abs(next.h - cur.h) < 1e-4) return;
    scan.sel = next;
    if (!drag.changed) {
        drag.changed = true;
        invalidateViewerScan(s);
    } else {
        renderScanOverlay(s);
    }
}

function endViewerCrop(ev, s) {
    const scan = s && s.scan;
    const drag = scan && scan.drag;
    if (!drag || drag.id !== ev.pointerId) return;
    scan.drag = null;
    try {
        if (s.cropLayer && s.cropLayer.hasPointerCapture(ev.pointerId)) s.cropLayer.releasePointerCapture(ev.pointerId);
    } catch { /* already gone */ }
    if (!drag.changed) return;
    if (ev.type === "pointerup") void scanViewerSelection(s);
    else syncViewerScanUI(s);
}

async function initViewer(root, source) {
    if (!root) return;
    resetViewer(root);
    const token = ++viewerToken;
    viewerLoadTokens.set(root, token);
    const bytes = source.bytes || new Uint8Array();
    const mime = source.mime || "image/png";
    const name = source.name || "image output";
    const url = URL.createObjectURL(new Blob([bytes], {type: mime}));
    viewerPendingUrls.set(root, url);
    let img;
    try {
        img = await loadViewerImage(url);
    } catch {
        if (viewerLoadTokens.get(root) === token) showViewerError(root);
        return;
    } finally {
        if (viewerPendingUrls.get(root) === url) {
            viewerPendingUrls.delete(root);
            try { URL.revokeObjectURL(url); } catch { /* already gone */ }
        }
    }
    if (viewerLoadTokens.get(root) !== token || !root.isConnected) return;
    try {
        const origW = img.naturalWidth;
        const origH = img.naturalHeight;
        if (!origW || !origH) throw new Error("empty image");
        if (typeof source.onLoad === "function") source.onLoad(origW, origH);
        const ratio = Math.min(
            1,
            Math.sqrt(VIEWER_MAX_PIXELS / (origW * origH)),
            VIEWER_MAX_SIDE / Math.max(origW, origH)
        );
        const width = Math.max(1, Math.round(origW * ratio));
        const height = Math.max(1, Math.round(origH * ratio));
        const reduced = width !== origW || height !== origH;
        const base = document.createElement("canvas");
        base.width = width;
        base.height = height;
        const baseCtx = base.getContext("2d", {willReadFrequently: true});
        if (!baseCtx) throw new Error("no canvas context");
        baseCtx.imageSmoothingEnabled = true;
        baseCtx.imageSmoothingQuality = "high";
        baseCtx.drawImage(img, 0, 0, width, height);
        const canvas = $("[data-viewer-canvas]", root);
        const canvasWrap = $("[data-viewer-canvas-wrap]", root);
        const stage = $("[data-viewer-stage]", root);
        const controls = $("[data-viewer-controls]", root);
        const viewSelect = $("[data-viewer-view]", root);
        const bitSelect = $("[data-viewer-bit]", root);
        if (!canvas || !canvasWrap || !stage || !controls || !viewSelect || !bitSelect) return;
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no display context");
        if (reduced) {
            for (const option of [...viewSelect.options]) {
                if (option.value !== "base") option.disabled = true;
            }
            viewSelect.title = "Bit planes need an image with 8 million pixels or fewer and no side over 4096 px.";
        }
        const s = {
            token,
            root,
            name,
            origW,
            origH,
            width,
            height,
            reduced,
            base,
            baseCtx,
            canvas,
            canvasWrap,
            cropLayer: $("[data-viewer-crop-layer]", root),
            cropBox: $("[data-viewer-crop-box]", root),
            ctx,
            stage,
            viewSelect,
            bitSelect,
            controls,
            note: $("[data-viewer-note]", root),
            message: $("[data-viewer-message]", root),
            zoomOut: $("[data-viewer-zoom-out]", root),
            zoomIn: $("[data-viewer-zoom-in]", root),
            zoomLabel: $("[data-viewer-zoom-label]", root),
            fit: $("[data-viewer-fit]", root),
            actual: $("[data-viewer-actual]", root),
            fullBtn: $("[data-viewer-fullscreen]", root),
            scanBtn: $("[data-viewer-scan-toggle]", root),
            scanPanel: $("[data-viewer-scan-panel]", root),
            scanNote: $("[data-viewer-scan-note]", root),
            scanRun: $("[data-viewer-scan-run]", root),
            scanResults: $("[data-viewer-scan-results]", root),
            view: "base",
            bit: 0,
            mode: "fit",
            scale: 1,
            wheelDelta: 0,
            pan: null,
            noteFlashTimer: 0,
            fitPending: false,
            fullscreen: false,
            scan: {active: false, sel: null, drag: null, status: "idle", results: [], error: "", loadingStage: "", token: 0}
        };
        viewerStates.set(root, s);
        root.addEventListener("click", ev => {
            if (viewerStates.get(root) !== s) return;
            if (ev.target.closest("[data-viewer-zoom-out]")) {
                stepViewerZoom(s, -1);
                return;
            }
            if (ev.target.closest("[data-viewer-zoom-in]")) {
                stepViewerZoom(s, 1);
                return;
            }
            if (ev.target.closest("[data-viewer-fit]")) {
                setViewerMode(s, "fit");
                return;
            }
            if (ev.target.closest("[data-viewer-actual]")) {
                setViewerMode(s, "actual");
                return;
            }
            if (ev.target.closest("[data-viewer-fullscreen]")) {
                toggleViewerFullscreen(s);
                return;
            }
            if (ev.target.closest("[data-viewer-scan-toggle]")) {
                toggleViewerScan(s);
                return;
            }
            if (ev.target.closest("[data-viewer-scan-run]")) {
                void scanViewerSelection(s);
                return;
            }
            const scanCopy = ev.target.closest("[data-scan-copy]");
            if (scanCopy) {
                const item = s.scan && s.scan.results ? s.scan.results[Number(scanCopy.dataset.scanCopy)] : null;
                if (item) void copyCodeResult(item.text, scanCopy);
                return;
            }
            const scanUse = ev.target.closest("[data-scan-use]");
            if (scanUse) {
                const item = s.scan && s.scan.results ? s.scan.results[Number(scanUse.dataset.scanUse)] : null;
                if (!item) return;
                if (running) {
                    if (s.scanNote) s.scanNote.textContent = "Wait for the current run to finish before using a code as text.";
                    return;
                }
                if (direction !== "decode") {
                    if (s.scanNote) s.scanNote.textContent = "Switch to Decode to use a code as text.";
                    return;
                }
                exitViewerFullscreen(s, false);
                pasteTextIntoTextTab(item.text);
            }
        });
        root.addEventListener("wheel", ev => zoomViewerOnWheel(ev, s), {passive: false});
        root.addEventListener("change", ev => {
            if (viewerStates.get(root) !== s) return;
            if (ev.target === s.viewSelect) setViewerOption(s, "view", ev.target.value);
            else if (ev.target === s.bitSelect) setViewerOption(s, "bit", ev.target.value);
        });
        stage.addEventListener("pointerdown", ev => startViewerPan(ev, s));
        stage.addEventListener("pointermove", ev => moveViewerPan(ev, s));
        stage.addEventListener("pointerup", ev => endViewerPan(ev, s));
        stage.addEventListener("pointercancel", ev => endViewerPan(ev, s));
        stage.addEventListener("lostpointercapture", ev => endViewerPan(ev, s));
        if (s.cropLayer) {
            s.cropLayer.addEventListener("pointerdown", ev => startViewerCrop(ev, s));
            s.cropLayer.addEventListener("pointermove", ev => moveViewerCrop(ev, s));
            s.cropLayer.addEventListener("pointerup", ev => endViewerCrop(ev, s));
            s.cropLayer.addEventListener("pointercancel", ev => endViewerCrop(ev, s));
            s.cropLayer.addEventListener("lostpointercapture", ev => endViewerCrop(ev, s));
        }
        stage.setAttribute("aria-busy", "false");
        stage.setAttribute("aria-label", "Image preview viewport");
        s.message.hidden = true;
        s.note.hidden = false;
        controls.hidden = false;
        canvasWrap.hidden = false;
        canvas.hidden = false;
        renderViewerView(s);
    } catch {
        if (viewerLoadTokens.get(root) === token) showViewerError(root);
    }
}

async function initInspectorViewer(entry, info) {
    const root = $(".inspector-viewer", $("#fileInspectorBody"));
    if (!root) return;
    await initViewer(root, {
        bytes: entry.bytes || new Uint8Array(),
        mime: info.previewMime,
        name: entry.name
    });
}

/* ---------------------------------------------------------------- code reader */
// The barcode reader is local and lazy: its script and WebAssembly file stay out of the
// first load until someone asks the inspector to read an image.
function loadCodeReader() {
    if (codeReaderReady && window.ZXingWASM) return Promise.resolve(window.ZXingWASM);
    if (codeReaderPromise) return codeReaderPromise;
    codeReaderPromise = (async () => {
        if (!window.ZXingWASM || typeof window.ZXingWASM.readBarcodes !== "function") {
            await new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = CODE_READER_SCRIPT;
                script.async = true;
                script.onload = resolve;
                script.onerror = () => {
                    script.remove();
                    reject(new Error("The code reader could not be loaded."));
                };
                document.head.append(script);
            });
        }
        const lib = window.ZXingWASM;
        if (!lib || typeof lib.readBarcodes !== "function") {
            throw new Error("The code reader did not load.");
        }
        // Fetch the wasm ourselves so a host that sends a generic MIME type still works
        // without a failed streaming-compile attempt in the console.
        const res = await fetch(CODE_READER_WASM);
        if (!res.ok) throw new Error("The code reader could not be loaded.");
        const wasmBinary = await res.arrayBuffer();
        lib.prepareZXingModule({overrides: {wasmBinary}});
        codeReaderReady = true;
        return lib;
    })().catch(err => {
        codeReaderPromise = null;
        throw err;
    });
    return codeReaderPromise;
}

async function codeImageData(entry) {
    const bytes = entry.bytes || new Uint8Array();
    const mime = mimeForBytes(bytes) || mimeForName(entry.name) || entry.mime || "image/png";
    const url = URL.createObjectURL(new Blob([bytes], {type: mime}));
    let img;
    try {
        img = await loadViewerImage(url);
    } catch {
        return null;
    } finally {
        try { URL.revokeObjectURL(url); } catch { /* already gone */ }
    }
    const origW = img.naturalWidth || 0;
    const origH = img.naturalHeight || 0;
    if (!origW || !origH) return null;
    const ratio = Math.min(
        1,
        Math.sqrt(CODE_READER_MAX_PIXELS / (origW * origH)),
        CODE_READER_MAX_SIDE / Math.max(origW, origH)
    );
    const width = Math.max(1, Math.round(origW * ratio));
    const height = Math.max(1, Math.round(origH * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", {willReadFrequently: true});
    if (!ctx) return null;
    // Transparent code images are common; flatten them onto white first.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, width, height);
    try {
        return ctx.getImageData(0, 0, width, height);
    } catch {
        return null;
    }
}

function codeResultCardsMarkup(results, copyAttr, useAttr) {
    return (results || []).map((item, i) => `
        <article class="code-result">
            <div class="code-result-head"><span class="code-result-format">${escapeHtml(item.label)}</span></div>
            <pre class="code-result-text" tabindex="0">${escapeHtml(item.text || "(empty)")}</pre>
            <div class="code-result-actions">
                <button type="button" class="btn-secondary code-result-btn" ${copyAttr}="${i}">Copy</button>
                <button type="button" class="btn-secondary code-result-btn" ${useAttr}="${i}"${running ? " disabled" : ""}>Use as text</button>
            </div>
        </article>
    `).join("");
}

function collectCodeResults(lib, found) {
    const seen = new Set();
    const results = [];
    for (const item of found || []) {
        if (!item || item.error || item.isValid === false) continue;
        const text = typeof item.text === "string" ? item.text : "";
        const bytes = item.bytes instanceof Uint8Array ? item.bytes : new Uint8Array();
        const fallback = !text && bytes.length
            ? Array.from(bytes, b => b.toString(16).padStart(2, "0")).join(" ")
            : "";
        const value = text || fallback;
        if (!value) continue;
        const format = String(item.format || "");
        const label = (typeof lib.formatToLabel === "function" && lib.formatToLabel(format)) || format || "Code";
        const key = `${format}\u0000${value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({label: String(label), format, text: value});
    }
    return results;
}

function codeReaderMarkup() {
    return `
        <div class="code-reader" data-code-reader>
            <div class="code-reader-bar">
                <button type="button" class="btn-secondary code-read-btn" data-code-read>Read codes</button>
                <p class="inspector-note" data-code-note>QR codes and common barcodes. The local reader loads on first use (about 1 MB).</p>
            </div>
            <div class="code-results" data-code-results hidden></div>
        </div>
    `;
}

function renderCodeReader(entry) {
    if (!entry || inspectedId !== entry.id) return;
    const root = $("[data-code-reader]", $("#fileInspectorBody"));
    if (!root) return;
    const scan = codeReads.get(entry.id) || {status: "idle", results: [], error: "", loadingStage: ""};
    const button = $("[data-code-read]", root);
    const note = $("[data-code-note]", root);
    const box = $("[data-code-results]", root);
    if (!button || !note || !box) return;
    const loading = scan.status === "loading";
    button.disabled = loading;
    button.textContent = loading ? "Reading…" : "Read codes";
    if (loading) {
        note.textContent = scan.loadingStage || "Reading codes…";
    } else if (scan.status === "error") {
        note.textContent = scan.error || "The codes could not be read.";
    } else if (scan.status === "done") {
        note.textContent = scan.results.length
            ? `${scan.results.length} ${scan.results.length === 1 ? "code" : "codes"} found.`
            : "No QR codes or barcodes were found in this image.";
    } else {
        note.textContent = "QR codes and common barcodes. The local reader loads on first use (about 1 MB).";
    }
    const results = scan.results || [];
    if (!results.length) {
        box.hidden = true;
        box.innerHTML = "";
        return;
    }
    box.hidden = false;
    box.innerHTML = codeResultCardsMarkup(results, "data-code-copy", "data-code-use");
}

async function readCodesFor(entry) {
    if (!entry || !entry.bytes) return;
    let scan = codeReads.get(entry.id);
    if (!scan) {
        scan = {status: "idle", results: [], error: "", loadingStage: "", token: 0};
        codeReads.set(entry.id, scan);
    }
    if (scan.status === "loading") return;
    const token = ++scan.token;
    scan.status = "loading";
    scan.results = [];
    scan.error = "";
    scan.loadingStage = window.ZXingWASM
        ? "Reading codes…"
        : "Loading the local code reader (about 1 MB)…";
    renderCodeReader(entry);
    try {
        const lib = await loadCodeReader();
        if (scan.token !== token) return;
        scan.loadingStage = "Reading codes…";
        renderCodeReader(entry);
        const imageData = await codeImageData(entry);
        if (scan.token !== token) return;
        const found = await lib.readBarcodes(imageData || entry.bytes, {
            tryHarder: true,
            maxNumberOfSymbols: CODE_READER_MAX_SYMBOLS,
            formats: []
        });
        if (scan.token !== token) return;
        scan.results = collectCodeResults(lib, found);
        scan.status = "done";
    } catch (err) {
        if (scan.token !== token) return;
        scan.status = "error";
        scan.error = err && err.message ? String(err.message) : "The codes could not be read.";
        scan.results = [];
    }
    if (scan.token === token) renderCodeReader(entry);
}

async function copyCodeResult(text, button) {
    if (typeof text !== "string" || !text) return;
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        fallbackCopy(text);
    }
    if (!button || !button.isConnected) return;
    button.textContent = "Copied";
    clearTimeout(button._copyTimer);
    button._copyTimer = setTimeout(() => {
        if (button.isConnected) button.textContent = "Copy";
    }, 1400);
}

function renderInspector(entry, info) {
    resetInspectorViewer();
    $("#fileInspectorTitle").textContent = entry.name;
    const hasPreview = Boolean(info.previewMime && entry.bytes.length);
    const preview = hasPreview
        ? `<section class="inspector-section" aria-labelledby="inspectorPreviewTitle">
            <h4 id="inspectorPreviewTitle">Image preview</h4>
            ${viewerMarkup()}
            ${codeReaderMarkup()}
        </section>`
        : "";
    const sizeText = `${info.size} · ${info.byteCount.toLocaleString("en-US")} ${info.byteCount === 1 ? "byte" : "bytes"}`;
    const details = info.details.length
        ? `<dl class="inspector-facts">${info.details.map(item => `<dt>${escapeHtml(item.label)}</dt><dd>${escapeHtml(item.value)}</dd>`).join("")}</dl>`
        : `<p class="inspector-empty">No format-specific details for this file type.</p>`;
    const strings = info.strings.length
        ? `<ul class="inspector-strings">${info.strings.map(text => `<li><code>${escapeHtml(text)}</code></li>`).join("")}</ul>`
        : `<p class="inspector-empty">No printable strings of 4 or more characters were found${info.truncated ? " in the sampled ranges" : ""}.</p>`;
    const scanNote = info.truncated
        ? `<p class="inspector-note">Strings come from the first and last 64 KB only.</p>`
        : "";
    const exifAllowed = /^image\/(jpeg|png|webp|tiff)$/.test(info.mime)
        || /^audio\//.test(info.mime) || /^video\//.test(info.mime);
    const exifSection = exifAllowed
        ? `<section class="inspector-section" aria-labelledby="inspectorExifTitle">
            <h4 id="inspectorExifTitle">EXIF / tags</h4>
            ${exifReaderMarkup()}
        </section>`
        : "";
    const binwalkSection = `<section class="inspector-section" aria-labelledby="inspectorBinwalkTitle">
            <h4 id="inspectorBinwalkTitle">Binwalk</h4>
            ${binwalkReaderMarkup()}
        </section>`;
    $("#fileInspectorBody").innerHTML = `
        ${preview}
        <dl class="inspector-facts">
            <dt>Type</dt>
            <dd>${escapeHtml(info.typeName)}<span class="inspector-sub">${escapeHtml(info.mime)} · from ${escapeHtml(info.source)}</span></dd>
            <dt>Size</dt>
            <dd>${escapeHtml(sizeText)}</dd>
            <dt>String scan</dt>
            <dd>${escapeHtml(info.scanned)}</dd>
        </dl>
        <section class="inspector-section" aria-labelledby="inspectorDetailsTitle">
            <h4 id="inspectorDetailsTitle">Format details</h4>
            ${details}
        </section>
        <section class="inspector-section" aria-labelledby="inspectorStringsTitle">
            <h4 id="inspectorStringsTitle">Printable strings</h4>
            ${strings}
            ${scanNote}
        </section>
        ${exifSection}
        ${binwalkSection}
        <p class="inspector-note">Read-only. This does not start a run or change the selected file.</p>
    `;
    if (exifAllowed) renderExifReader(entry);
    renderBinwalkReader(entry);
    if (hasPreview) {
        renderCodeReader(entry);
        void initInspectorViewer(entry, info);
    }
}

function syncInspectorChrome() {
    const panel = $("#fileInspector");
    const layout = $("#fileQueueLayout");
    if (!panel) return;
    const entry = files.find(item => item.id === inspectedId) || null;
    if (!entry) inspectedId = null;
    const open = Boolean(entry);
    panel.hidden = !open;
    if (layout) layout.classList.toggle("inspecting", open);
    for (const button of $$("#fileList [data-inspect-id]")) {
        const on = open && Number(button.dataset.inspectId) === inspectedId;
        button.classList.toggle("on", on);
        button.setAttribute("aria-expanded", on ? "true" : "false");
    }
}

function closeInspector(returnFocus = false) {
    const id = inspectedId;
    if (id == null) return;
    inspectedId = null;
    resetInspectorViewer();
    $("#fileInspectorBody").replaceChildren();
    syncInspectorChrome();
    if (!returnFocus) return;
    const button = $$("#fileList [data-inspect-id]").find(item => Number(item.dataset.inspectId) === id);
    if (button && !button.disabled) button.focus({preventScroll: true});
}

function toggleInspector(id) {
    if (running) return;
    const entry = files.find(item => item.id === id);
    if (!entry) return;
    if (inspectedId === id) {
        closeInspector();
        return;
    }
    inspectedId = id;
    renderInspector(entry, inspectEntry(entry));
    syncInspectorChrome();
}

/* ---------------------------------------------------------------- result model */
function rowKey(row) {
    return `${row.op}\u0000${JSON.stringify(row.args || [])}`;
}

function newResult(bytes, inputText, options = {}) {
    return {
        bytes,
        inputText,
        fileInput: Boolean(options.fileInput),
        sourceType: options.sourceType || "text",
        label: options.label || "",
        // The same input-side classification the editor's Magic node computes, so the family
        // prior and signature hint rank Simple's rows exactly as they rank the editor's.
        identification: typeof CipherFlowMagic.magicIdentify === "function"
            ? CipherFlowMagic.magicIdentify(inputText)
            : null,
        depth: depth === "thorough" ? 10 : 5,
        rows: [],
        selectedKey: null,
        selectedCache: null,
        userSelected: false,
        warning: "",
        stopped: false,
        ran: 0,
        probed: 0,
        showMore: false,
        stale: false,
        settled: false,
        error: "",
        bakeError: "",
        answer: null,
        baking: false,
        bakeSeq: 0,
        memo: new Map(),
        rawText: new Map()
    };
}

function revokeAnswer(result) {
    if (!result) return;
    if (result.answer?.url) {
        try { URL.revokeObjectURL(result.answer.url); } catch { /* already gone */ }
    }
    result.answer = null;
    result.answerText = false;
}

function attachRawText(result, rows) {
    for (const row of rows || []) {
        if (!row || !row.op) continue;
        const text = typeof row.text === "string" ? row.text : "";
        result.rawText.set(rowKey(row), text.slice(0, 8192));
    }
}

function probeText(result, row) {
    const raw = result.rawText.get(rowKey(row));
    return raw != null ? raw : String(row.preview || "");
}

function selectedRow(result = current) {
    if (!result || !result.rows.length) return null;
    if (result.selectedKey) {
        const found = result.rows.find(row => rowKey(row) === result.selectedKey);
        if (found) {
            result.selectedCache = found;
            return found;
        }
        if (result.selectedCache && rowKey(result.selectedCache) === result.selectedKey) {
            return result.selectedCache;
        }
    }
    result.selectedCache = result.rows[0];
    return result.selectedCache;
}

function rankRows(rows, result) {
    return CipherFlowMagic.rankMagicResults(
        rows, result.inputText, SHOW_MAX, result.memo, true, result.identification || null);
}

function argSummary(row) {
    const info = meta?.ops?.[row.op];
    if (!info) return "";
    const defaults = info.defaults || [];
    const values = Array.isArray(row.args) ? row.args : defaults;
    const parts = [];
    for (let i = 0; i < values.length && parts.length < 3; i++) {
        const value = values[i];
        const fallback = defaults[i];
        if (JSON.stringify(value) === JSON.stringify(fallback)) continue;
        const name = info.args?.[i]?.name || `Argument ${i + 1}`;
        if (/^(key|passphrase|password)$/i.test(name)) continue;
        if (value === true) parts.push(name);
        else if (value === false) parts.push(`${name}: off`);
        else if (typeof value === "string") parts.push(`${name}: ${value.length > 28 ? `${value.slice(0, 27)}…` : value}`);
        else if (typeof value === "number") parts.push(`${name}: ${value}`);
    }
    return parts.join(" · ");
}

function oneLine(value, max = 120) {
    return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function ascii(bytes, offset, text) {
    if (!bytes || bytes.length < offset + text.length) return false;
    for (let i = 0; i < text.length; i++) {
        if (bytes[offset + i] !== text.charCodeAt(i)) return false;
    }
    return true;
}

function mimeForBytes(bytes) {
    if (!bytes || !bytes.length) return "";
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (ascii(bytes, 0, "GIF8")) return "image/gif";
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) return "image/bmp";
    if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) return "image/webp";
    if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WAVE")) return "audio/wav";
    if (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) return "image/tiff";
    if (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a) return "image/tiff";
    if (ascii(bytes, 0, "OggS")) return "audio/ogg";
    if (ascii(bytes, 0, "fLaC")) return "audio/flac";
    if (ascii(bytes, 0, "ID3")) return "audio/mpeg";
    if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "audio/mpeg";
    if (ascii(bytes, 4, "ftyp")) {
        const brand = inspectText(bytes, 8, 4);
        if (/^(M4A |M4B |M4P |F4A )/.test(brand)) return "audio/mp4";
        if (brand === "qt  ") return "video/quicktime";
        if (/^3g[p2]/.test(brand)) return "video/3gpp";
        return "video/mp4";
    }
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
        const head = inspectText(bytes, 0, Math.min(bytes.length, 128));
        return head.includes("webm") ? "video/webm" : "video/x-matroska";
    }
    if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "AVI ")) return "video/x-msvideo";
    if (ascii(bytes, 0, "FLV")) return "video/x-flv";
    if (ascii(bytes, 0, "%PDF")) return "application/pdf";
    if (bytes[0] === 0x50 && bytes[1] === 0x4b &&
        ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))) return "application/zip";
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) return "application/gzip";
    return "";
}

function mimeForName(name) {
    const match = /\.([a-z0-9]+)$/i.exec(String(name || ""));
    return match ? EXT_MIME[match[1].toLowerCase()] || "" : "";
}

function sniffMime(bytes, name) {
    return mimeForBytes(bytes) || mimeForName(name) || "application/octet-stream";
}

function extensionForMime(mime) {
    const map = {
        "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/bmp": "bmp",
        "image/webp": "webp", "image/tiff": "tiff", "audio/wav": "wav", "audio/mpeg": "mp3",
        "audio/ogg": "ogg", "audio/flac": "flac", "audio/mp4": "m4a", "application/pdf": "pdf",
        "application/zip": "zip", "application/gzip": "gz"
    };
    return map[mime] || "bin";
}

function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "";
    const total = Math.round(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function answerFormatLabel(mime) {
    const names = {jpeg: "JPEG", mpeg: "MP3", "x-icon": "ICO", "x-tga": "TGA", svg: "SVG", "octet-stream": "Binary"};
    const sub = String(mime || "").split("/")[1] || "";
    return names[sub] || sub.toUpperCase() || "File";
}

function mostlyPrintable(bytes) {
    const sample = bytes.subarray(0, 4096);
    if (!sample.length) return false;
    let printable = 0;
    for (let i = 0; i < sample.length; i++) {
        const b = sample[i];
        if (b === 9 || b === 10 || b === 13 || (b >= 32 && b <= 126) || b >= 0xa0) printable++;
    }
    return printable / sample.length >= 0.9;
}

function hexPreview(bytes, limit = 128) {
    const lines = [];
    const end = Math.min(bytes.length, limit);
    for (let off = 0; off < end; off += 16) {
        const chunk = bytes.subarray(off, Math.min(end, off + 16));
        const hex = Array.from(chunk, b => b.toString(16).padStart(2, "0")).join(" ").padEnd(47);
        const ascii = Array.from(chunk, b => b >= 32 && b <= 126 ? String.fromCharCode(b) : ".").join("");
        lines.push(`${off.toString(16).padStart(8, "0")}  ${hex}  ${ascii}`);
    }
    if (bytes.length > limit) lines.push(`… ${formatSize(bytes.length - limit)} more`);
    return lines.join("\n");
}

function waveformPeaks(buffer, buckets = 96) {
    const channels = Math.min(2, buffer.numberOfChannels || 1);
    const length = buffer.length;
    const peaks = new Float32Array(buckets);
    const per = Math.max(1, Math.floor(length / buckets));
    for (let ch = 0; ch < channels; ch++) {
        const data = buffer.getChannelData(ch);
        for (let i = 0; i < buckets; i++) {
            const start = i * per;
            const end = Math.min(length, start + per);
            let peak = 0;
            for (let j = start; j < end; j++) {
                const value = Math.abs(data[j]);
                if (value > peak) peak = value;
            }
            if (peak > peaks[i]) peaks[i] = peak;
        }
    }
    let max = 0;
    for (let i = 0; i < buckets; i++) if (peaks[i] > max) max = peaks[i];
    if (max > 0) for (let i = 0; i < buckets; i++) peaks[i] /= max;
    return peaks;
}

function drawWaveform(canvas, peaks) {
    const width = 320;
    const height = 56;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = getComputedStyle(canvas).getPropertyValue("--accent").trim() || "#4a7dfc";
    const mid = height / 2;
    const step = width / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
        const bar = Math.max(1, peaks[i] * (height - 4));
        ctx.fillRect(i * step, mid - bar / 2, Math.max(1, step - 1), bar);
    }
}

function describeAnswer(bytes, outputFiles) {
    let data = bytes;
    let name = "";
    if (outputFiles && outputFiles.length) {
        data = outputFiles[0].bytes;
        name = outputFiles[0].name || "";
    }
    const size = data?.length || 0;
    if (!size) return {text: "", size, mime: "text/plain", name: name || "cipherflow-answer.txt"};
    try {
        const text = strictDecoder.decode(data);
        const controls = (text.match(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g) || []).length;
        if (controls <= Math.max(2, text.length * 0.01)) {
            return {text, size, mime: "text/plain", name: name || "cipherflow-answer.txt"};
        }
    } catch { /* not text */ }
    const mime = sniffMime(data, name);
    const kind = mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : "file";
    const answer = {
        binary: true,
        bytes: data,
        size,
        mime,
        name: name || `cipherflow-answer.${extensionForMime(mime)}`,
        kind
    };
    if (kind === "audio") {
        answer.url = URL.createObjectURL(new Blob([data], {type: mime}));
    } else if (kind === "file" && mostlyPrintable(data)) {
        answer.tryText = decoder.decode(data.subarray(0, RENDER_CHARS));
    }
    return answer;
}

function resultRowHtml(row, index, selected, best) {
    const score = Math.max(0, Number(row.score) || 0);
    const width = Math.min(100, Math.max(3, Math.round(100 * score / Math.max(1, best))));
    const args = argSummary(row);
    return `<li style="--i:${Math.min(index, 8)}">
        <button type="button" class="result-row${selected ? " on" : ""}" data-row-index="${index}" aria-pressed="${selected}">
            <span class="result-rank">${index + 1}</span>
            <span class="result-main">
                <span class="result-op">${escapeHtml(row.label || row.op)}${args ? `<span class="result-args"> · ${escapeHtml(args)}</span>` : ""}</span>
                <span class="result-preview">${escapeHtml(oneLine(row.preview))}</span>
            </span>
            <span class="result-score"><span class="result-track"><span class="result-bar" style="width:${width}%"></span></span><span class="result-value">${Math.round(score)}</span></span>
            <span class="result-check" aria-hidden="true">${selected ? "✓" : ""}</span>
        </button>
    </li>`;
}

function directionArgIndex(info) {
    return (info?.args || []).findIndex(arg => arg && arg.name === "Direction");
}

function directionArgChoice(info, kind) {
    const idx = directionArgIndex(info);
    if (idx < 0) return "";
    const arg = info.args[idx];
    const values = (Array.isArray(arg?.value) ? arg.value : [])
        .map(value => value && typeof value === "object" ? (value.value ?? value.name) : value)
        .map(value => String(value));
    const encode = values.find(value => value === "Encode" || value === "To" || value === "Hide");
    const decode = values.find(value => value === "Decode" || value === "From" || value === "Extract");
    return kind === "encode" ? (encode || "") : (decode || "");
}
function applySimpleDirection(info, values, kind) {
    const idx = directionArgIndex(info);
    if (idx < 0) return;
    const choice = directionArgChoice(info, kind);
    if (choice) values[idx] = choice;
}

function isStegoHider(name) {
    const info = meta?.ops?.[name];
    if (!info || info.module !== "CipherFlowStego") return false;
    if (EXTRACT_ONLY_STEGO.has(name)) return false;
    return directionArgIndex(info) >= 0;
}

function stegoEncodeCandidates() {
    const out = [];
    for (const [name, info] of Object.entries(meta?.ops || {})) {
        if (!isStegoHider(name)) continue;
        const args = Array.isArray(info.defaults) ? info.defaults.map(copyDecoderValue) : [];
        const idx = directionArgIndex(info);
        if (idx >= 0) args[idx] = "Hide";
        out.push({op: name, args, label: name, keyed: false, stego: true});
    }
    return out.sort((a, b) => a.op.localeCompare(b.op));
}

function encoderCatalogue() {
    if (!libraryReady || !meta) return [];
    if (!encoderAll) {
        const text = CipherFlowMagic.encoderCandidates({key: ""});
        const names = new Set(text.map(item => item.op));
        encoderAll = text.concat(stegoEncodeCandidates().filter(item => !names.has(item.op)));
    }
    return encoderAll;
}

function encodeRowMatches(row, query) {
    if (!query) return true;
    const parts = [row.op, row.label || ""];
    if (row.stego) parts.push("stego hide cover carrier");
    return parts.join(" ").toLowerCase().includes(query);
}

function packEncodeEnvelope(coverBytes, payloadBytes) {
    const cover = coverBytes instanceof Uint8Array ? coverBytes : new Uint8Array(coverBytes || 0);
    const payload = payloadBytes instanceof Uint8Array ? payloadBytes : new Uint8Array(payloadBytes || 0);
    const out = new Uint8Array(10 + cover.length + payload.length);
    out[0] = 0x43; out[1] = 0x46; out[2] = 0x48; out[3] = 0x50;
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    view.setUint16(4, 1, true);
    view.setUint32(6, cover.length, true);
    out.set(cover, 10);
    out.set(payload, 10 + cover.length);
    return out;
}

function setEncodeCoverError(message) {
    const el = $("#encodeCoverError");
    if (!el) return;
    el.textContent = message || "";
    el.hidden = !message;
}

function renderEncodeCover() {
    const row = $("#encodeCoverRow");
    if (!row) return;
    const configStego = direction === "encode" && encodeConfig && isStegoHider(encodeConfig.op);
    const resultRow = direction === "encode" && encodeResult ? selectedRow(encodeResult) : null;
    const resultStego = Boolean(resultRow && resultRow.stego);
    row.hidden = !(configStego || resultStego);
    const label = $("#encodeCoverName");
    if (label) {
        label.textContent = encodeCover
            ? `${encodeCover.name} · ${formatSize(encodeCover.bytes.length)}`
            : "Drop a cover file here, or choose one";
    }
    const clear = $("#encodeCoverClear");
    if (clear) clear.hidden = !encodeCover;
    if (!configStego && !resultStego) setEncodeCoverError("");
}

async function attachEncodeCoverFile(file) {
    if (!file) return;
    if (file.size > MAX_FILE) {
        setEncodeCoverError(`That cover file is too large (${formatSize(file.size)}); the limit is ${formatSize(MAX_FILE)}.`);
        return;
    }
    try {
        const buffer = await file.arrayBuffer();
        encodeCover = {name: file.name || "cover.bin", bytes: new Uint8Array(buffer), mime: file.type || ""};
        setEncodeCoverError("");
        renderEncodeCover();
    } catch {
        setEncodeCoverError("Could not read that cover file.");
    }
}

function sortedEncodeRows(rows) {
    const order = new Map(ENCODER_COMMON.map((name, index) => [name, index]));
    return rows.slice().sort((a, b) => {
        const ai = order.has(a.op) ? order.get(a.op) : Number.MAX_SAFE_INTEGER;
        const bi = order.has(b.op) ? order.get(b.op) : Number.MAX_SAFE_INTEGER;
        if (ai !== bi) return ai - bi;
        return a.op.localeCompare(b.op);
    });
}

const CONFIG_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 5h6M12.5 5h1M2.5 11h1M7.5 11h5"/><circle cx="10.5" cy="5" r="1.5"/><circle cx="5.5" cy="11" r="1.5"/></svg>';

function encodeConfigButton(row, index) {
    return `<button type="button" class="encode-config-btn" data-encode-config="${index}" title="Change the parameters for ${escapeHtml(row.op)}" aria-label="Change the parameters for ${escapeHtml(row.op)}">${CONFIG_ICON}</button>`;
}

function encodeRowHtml(row, index, selected) {
    const args = argSummary(row);
    const length = row.length || (row.text || "").length;
    const preview = row.stego
        ? `Hides the text into ${row.coverName || "the cover carrier"}`
        : `${oneLine(row.text)} · ${length.toLocaleString("en-US")} chars`;
    return `<li class="encode-item" style="--i:${Math.min(index, 8)}">
        <button type="button" class="result-row encode-row${selected ? " on" : ""}" data-encode-index="${index}" aria-pressed="${selected}">
            <span class="result-rank">${index + 1}</span>
            <span class="result-main">
                <span class="result-op">${escapeHtml(row.label || row.op)}${args ? `<span class="result-args"> · ${escapeHtml(args)}</span>` : ""}</span>
                <span class="result-preview">${escapeHtml(preview)}</span>
            </span>
            <span class="result-check" aria-hidden="true">${selected ? "✓" : ""}</span>
        </button>
        ${encodeConfigButton(row, index)}
    </li>`;
}

function encodeStaticHtml(row, index) {
    const args = argSummary(row);
    const note = row.stego ? "needs cover carrier" : args;
    return `<li class="encode-item" style="--i:${Math.min(index, 8)}">
        <button type="button" class="encode-static" data-encode-name="${escapeHtml(row.op)}" title="Choose the parameters for ${escapeHtml(row.op)}"><span class="result-rank">${index + 1}</span><span class="result-op">${escapeHtml(row.op)}${note ? `<span class="result-args"> · ${escapeHtml(note)}</span>` : ""}</span></button>
        ${encodeConfigButton(row, index)}
    </li>`;
}

function renderEncodeList() {
    const panel = $("#encodePanel");
    const encode = direction === "encode";
    const wasHidden = panel.hidden;
    panel.hidden = !encode;
    if (!encode) {
        closeEncoderConfig();
        $("#encoderList").innerHTML = "";
        $("#encoderEmpty").hidden = true;
        encodeFiltered = [];
        encodeShown = [];
        return;
    }
    const query = encodeSearch.trim().toLowerCase();
    // A manual encode leaves one row on the answer card, but the list itself stays the
    // catalogue so the reader can pick another encoder and change its settings.
    const fresh = Boolean(encodeResult && encodeResult.rows.length && !encodeResult.manual);
    const all = fresh
        ? sortedEncodeRows(encodeResult.rows)
        : encoderCatalogue().map(item => ({op: item.op, args: item.args, label: item.op, text: "", length: 0, stego: Boolean(item.stego)}));
    let list;
    if (fresh && query) {
        list = all.filter(row => encodeRowMatches(row, query)).slice(0, ENCODER_MATCH_MAX);
    } else if (fresh) {
        const common = all.filter(row => ENCODER_COMMON.includes(row.op));
        list = (common.length ? common : all).slice(0, ENCODER_COMMON.length);
    } else if (query) {
        list = all.filter(row => encodeRowMatches(row, query)).slice(0, ENCODER_MATCH_MAX);
    } else {
        const names = new Set(all.map(row => row.op));
        list = ENCODER_COMMON.filter(name => names.has(name)).map(name => ({op: name, args: [], label: name, text: "", length: 0, stego: false}));
    }
    encodeFiltered = fresh ? list : [];
    encodeShown = list;
    const chosen = fresh && current === encodeResult ? encodeResult.selectedKey : "";
    const listEl = $("#encoderList");
    const listWasEmpty = !listEl.childElementCount;
    listEl.innerHTML = list
        .map((row, index) => fresh ? encodeRowHtml(row, index, rowKey(row) === chosen) : encodeStaticHtml(row, index))
        .join("");
    listEl.hidden = !list.length;
    if (list.length && (wasHidden || listWasEmpty)) replayRows(listEl);
    const count = $("#encoderCount");
    if (!libraryReady) count.textContent = "";
    else if (fresh) count.textContent = query
        ? `${list.length} match${list.length === 1 ? "" : "es"} of ${encodeResult.rows.length}`
        : `${encodeResult.rows.length} of ${encodeResult.probed || encodeResult.rows.length} encoders produced text`;
    else count.textContent = `${encoderCatalogue().length} encoders${query ? ` · ${list.length} match${list.length === 1 ? "" : "es"}` : ""}`;
    let message = "";
    if (fresh && !list.length && !running) {
        message = query ? `No encoder matches “${encodeSearch.trim()}”.` : "No encoder produced text for this input.";
    } else if (!fresh && query && !list.length) {
        message = `No encoder matches “${encodeSearch.trim()}”.`;
    } else if (!fresh && !query && !list.length && libraryReady) {
        message = "No encoders are available.";
    }
    $("#encoderEmpty").hidden = !message;
    $("#encoderEmpty").textContent = message;
    renderEncodeCover();
}

// Every operation that is not an encoder is searchable here. The list is built once from the
// catalogue; the query only filters it, so typing stays cheap even with hundreds of entries.
function decoderCatalogue() {
    if (!libraryReady || !meta) return [];
    if (!decoderAll) {
        decoderAll = Object.keys(meta.ops || {}).filter(name => {
            const info = meta.ops[name];
            if (!info || info.flowControl || name === "Magic") return false;
            return CipherFlowMagic.magicOpClass(name) !== "encode";
        }).sort((a, b) => a.localeCompare(b));
    }
    return decoderAll;
}

function renderDecoderList() {
    const panel = $("#decoderPanel");
    if (!panel) return;
    const show = direction === "decode" && activeTab === "text";
    const wasHidden = panel.hidden;
    panel.hidden = !show;
    const query = decoderSearch.trim().toLowerCase();
    const head = $("#decoderHead");
    if (!show || !query) {
        // The tray belongs to a row in the list; when the list is gone so is it.
        closeDecoderConfig();
        if (head) head.hidden = true;
        $("#decoderList").innerHTML = "";
        $("#decoderList").hidden = true;
        $("#decoderCount").textContent = "";
        $("#decoderEmpty").hidden = true;
        decoderFiltered = [];
        return;
    }
    if (head) head.hidden = false;
    const all = decoderCatalogue();
    const list = all.filter(name => name.toLowerCase().includes(query)).slice(0, DECODER_MATCH_MAX);
    decoderFiltered = list;
    const listEl = $("#decoderList");
    const listWasEmpty = !listEl.childElementCount;
    listEl.innerHTML = list.map((name, index) => {
        const note = meta?.ops?.[name]?.category || "";
        return `<li style="--i:${Math.min(index, 8)}"><button type="button" class="result-row decoder-row" data-decoder-op="${escapeHtml(name)}"><span class="result-main"><span class="result-op">${escapeHtml(name)}</span>${note ? `<span class="result-preview">${escapeHtml(note)}</span>` : ""}</span></button></li>`;
    }).join("");
    listEl.hidden = !list.length;
    if (list.length && (wasHidden || listWasEmpty)) replayRows(listEl);
    $("#decoderCount").textContent = !libraryReady
        ? ""
        : `${list.length} match${list.length === 1 ? "" : "es"}`;
    let message = "";
    if (!list.length && libraryReady) message = `No decoder matches “${decoderSearch.trim()}”.`;
    $("#decoderEmpty").hidden = !message;
    $("#decoderEmpty").textContent = message;
}

// A typed decoder query takes over the answer card: show the matching decoders instead of
// Magic's answer and rankings until the query is cleared or a decoder is chosen.
function applyDecoderSearchMode() {
    const active = direction === "decode" && activeTab === "text" && Boolean(decoderSearch.trim()) && Boolean(current);
    $("#answerCard").classList.toggle("answer-searching", active);
    if (!active) return;
    for (const id of [
        "answerBody", "answerError", "retryBtn", "answerWarning", "resultsHead",
        "resultList", "resultsPending", "resultsEmpty", "showMore"
    ]) {
        const element = $(`#${id}`);
        if (element) element.hidden = true;
    }
}

function copyDecoderValue(value) {
    if (value && typeof value === "object") return JSON.parse(JSON.stringify(value));
    return value;
}

// A row with no arguments has nothing to set, so it runs on the click; one with arguments
// opens the tray under the list instead of running blind defaults.
function decoderHasSettings(info) {
    return (info?.args || []).some(arg => arg.type !== "label" && arg.name !== "Direction");
}

function decoderArgIsEmpty(value) {
    if (value == null || value === "") return true;
    return typeof value === "object" && !value.string;
}

function configState(kind) {
    return kind === "encode" ? encodeConfig : decoderConfig;
}

function setConfigState(kind, value) {
    if (kind === "encode") encodeConfig = value;
    else decoderConfig = value;
}

function configForm(kind) {
    return $(kind === "encode" ? "#encoderConfig" : "#decoderConfig");
}

function closeConfig(kind) {
    setConfigState(kind, null);
    const form = configForm(kind);
    if (form) {
        form.hidden = true;
        form.replaceChildren();
    }
    if (kind === "decode") {
        for (const row of $$("#decoderList [data-decoder-op]")) row.classList.remove("on");
    }
    if (kind === "encode") renderEncodeCover();
}

function closeDecoderConfig() {
    closeConfig("decode");
}

function closeEncoderConfig() {
    closeConfig("encode");
}

function openConfig(kind, name, presetArgs = null) {
    if (running || !libraryReady) return;
    const info = meta?.ops?.[name];
    if (!info) return;
    if (!decoderHasSettings(info)) {
        void (kind === "encode" ? runManualEncode(name) : runManualDecode(name));
        return;
    }
    // Clicking the open row again keeps whatever has been typed rather than resetting it.
    if (!presetArgs && configState(kind)?.op === name) {
        configForm(kind)?.scrollIntoView({block: "nearest"});
        return;
    }
    const values = Array.isArray(presetArgs)
        ? presetArgs.map(copyDecoderValue)
        : Array.isArray(info.defaults) ? info.defaults.map(copyDecoderValue) : [];
    applySimpleDirection(info, values, kind);
    if (!Array.isArray(presetArgs)) {
        const keyAt = typeof CipherFlowMagic.magicKeyArgIndex === "function"
            ? CipherFlowMagic.magicKeyArgIndex(info)
            : -1;
        const key = $("#textKey").value.trim();
        if (keyAt >= 0 && key && decoderArgIsEmpty(values[keyAt])) values[keyAt] = key;
    }
    setConfigState(kind, {op: name, values});
    if (kind === "decode") {
        for (const row of $$("#decoderList [data-decoder-op]")) {
            row.classList.toggle("on", row.dataset.decoderOp === name);
        }
    }
    renderConfig(kind);
    const form = configForm(kind);
    form?.scrollIntoView({block: "nearest"});
    form?.querySelector("input:not([disabled]), select:not([disabled]), textarea")?.focus({preventScroll: true});
}

function openDecoderConfig(name) {
    openConfig("decode", name);
}

function openEncoderConfig(name, presetArgs = null) {
    openConfig("encode", name, presetArgs);
}

function makeDecoderControl(arg, value, onChange) {
    if (arg.type === "boolean") {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = Boolean(value);
        input.addEventListener("change", () => onChange(input.checked));
        return input;
    }
    if (arg.type === "option" || arg.type === "argSelector") {
        const select = document.createElement("select");
        for (const opt of Array.isArray(arg.value) ? arg.value : []) {
            const optionValue = typeof opt === "object" ? (arg.type === "argSelector" ? opt.name : opt.value) : opt;
            const optionLabel = typeof opt === "object" ? (opt.name ?? opt.value) : opt;
            const option = document.createElement("option");
            option.value = String(optionValue ?? "");
            option.textContent = String(optionLabel ?? "");
            select.appendChild(option);
        }
        select.value = String(value ?? "");
        if (select.value === "" && select.options.length) select.selectedIndex = 0;
        select.addEventListener("change", () => onChange(select.value));
        return select;
    }
    if (arg.type === "toggleString") {
        const wrap = document.createElement("span");
        wrap.className = "decoder-toggle";
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        const current = value && typeof value === "object"
            ? value
            : {string: "", option: (arg.toggleValues || ["Hex"])[0]};
        input.value = current.string ?? "";
        const select = document.createElement("select");
        for (const opt of arg.toggleValues || ["Hex"]) {
            const option = document.createElement("option");
            option.value = opt;
            option.textContent = opt;
            select.appendChild(option);
        }
        select.value = current.option || (arg.toggleValues || ["Hex"])[0];
        input.addEventListener("input", () => onChange({string: input.value, option: select.value}));
        select.addEventListener("change", () => onChange({string: input.value, option: select.value}));
        wrap.append(input, select);
        return wrap;
    }
    if (arg.type === "editableOption" || arg.type === "editableOptionShort" || arg.type === "populateOption") {
        const wrap = document.createElement("span");
        wrap.className = "decoder-suggest";
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        input.value = String(value ?? "");
        const listId = `decoder-arg-${String(arg.name || "value").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Math.random().toString(36).slice(2, 7)}`;
        const list = document.createElement("datalist");
        list.id = listId;
        for (const opt of Array.isArray(arg.value) ? arg.value : []) {
            const optionValue = typeof opt === "object" ? (opt.value ?? opt.name) : opt;
            const option = document.createElement("option");
            option.value = String(optionValue ?? "");
            option.label = String(typeof opt === "object" ? (opt.name ?? opt.value) : opt);
            list.appendChild(option);
        }
        input.setAttribute("list", listId);
        input.addEventListener("input", () => onChange(input.value));
        wrap.append(input, list);
        return wrap;
    }
    if (arg.type === "number" || arg.type === "range") {
        const input = document.createElement("input");
        input.type = "number";
        input.step = String(arg.step ?? "any");
        if (arg.min !== undefined) input.min = String(arg.min);
        if (arg.max !== undefined) input.max = String(arg.max);
        input.value = value == null ? "" : String(value);
        input.addEventListener("input", () => onChange(input.value === "" ? "" : Number(input.value)));
        return input;
    }
    const input = document.createElement("input");
    input.type = "text";
    input.spellcheck = false;
    // populateMultiOption is an array of rotor lists; there is no one-line form for it, so it
    // keeps the operation's default and is shown as read-only rather than guessed at.
    if (arg.type === "populateMultiOption") {
        input.value = "";
        input.placeholder = "Uses the default";
        input.disabled = true;
        input.dataset.fixed = "1";
        return input;
    }
    input.value = String(value ?? "");
    input.addEventListener("input", () => onChange(input.value));
    return input;
}

// An argSelector can switch other arguments off for a mode (AES turns the GCM fields off for
// CBC, for example). The row a mode disables stays in place, greyed, so the tray does not jump
// around as the mode changes.
function syncDecoderArgAvailability(info, rows, values) {
    for (const entry of rows) {
        entry.row.classList.remove("arg-off");
        for (const el of entry.row.querySelectorAll("input, select, textarea, button")) {
            if (!el.dataset.fixed) el.disabled = false;
        }
    }
    (info.args || []).forEach((arg, index) => {
        if (arg.type !== "argSelector") return;
        const selected = (arg.value || []).find(opt => (opt.name ?? opt.value) === values[index]);
        for (const off of selected?.off || []) {
            const entry = rows.find(candidate => Number(candidate.row.dataset.argIndex) === off);
            if (!entry) continue;
            for (const el of entry.row.querySelectorAll("input, select, textarea, button")) el.disabled = true;
            entry.row.classList.add("arg-off");
        }
    });
}

function renderConfig(kind) {
    const config = configState(kind);
    const form = configForm(kind);
    if (!form) return;
    if (!config) {
        form.hidden = true;
        form.replaceChildren();
        return;
    }
    const info = meta?.ops?.[config.op];
    if (!info) {
        closeConfig(kind);
        return;
    }
    form.hidden = false;
    form.replaceChildren();

    const head = document.createElement("div");
    head.className = "decoder-config-head";
    const title = document.createElement("span");
    title.className = "decoder-config-title";
    title.textContent = `Configure ${config.op}`;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "decoder-config-close";
    close.setAttribute("aria-label", `Close ${kind === "encode" ? "encoder" : "decoder"} settings`);
    close.textContent = "×";
    close.addEventListener("click", () => closeConfig(kind));
    head.append(title, close);

    const fields = document.createElement("div");
    fields.className = "decoder-fields";
    const rows = [];
    (info.args || []).forEach((arg, index) => {
        if (arg.type === "label") return;
        if (arg.name === "Direction") return;
        const row = document.createElement("label");
        row.className = "decoder-field";
        row.dataset.argIndex = String(index);
        const name = document.createElement("span");
        name.textContent = arg.name || `Argument ${index + 1}`;
        row.appendChild(name);
        const control = makeDecoderControl(arg, config.values[index], written => {
            config.values[index] = written;
            syncDecoderArgAvailability(info, rows, config.values);
        });
        row.appendChild(control);
        if (arg.type === "boolean") row.classList.add("decoder-field-check");
        rows.push({row, arg});
        fields.appendChild(row);
    });
    syncDecoderArgAvailability(info, rows, config.values);

    const actions = document.createElement("div");
    actions.className = "decoder-config-actions";
    const run = document.createElement("button");
    run.type = "submit";
    run.className = "btn-primary";
    run.textContent = kind === "encode" ? "Encode" : "Decode";
    run.disabled = running;
    actions.appendChild(run);

    form.append(head, fields, actions);
    if (kind === "encode") renderEncodeCover();
}

function renderDecoderConfig() {
    renderConfig("decode");
}

// Run one chosen encoder on the whole text with the settings from its tray. The encoder list
// stays the catalogue afterwards, so another encoder can be tried without another sweep.
// `presetArgs` comes from the settings tray.
async function runManualEncode(name, presetArgs = null) {
    if (running || !libraryReady) return;
    const info = meta?.ops?.[name];
    if (!info) return;
    if (isStegoHider(name)) {
        const source = $("#simpleText").value;
        if (!encodeCover) {
            setEncodeCoverError(`${name}: attach a cover carrier before hiding.`);
            return;
        }
        if (!source.trim()) {
            setEncodeCoverError(`${name}: type a payload in the text box before hiding.`);
            return;
        }
        ensureEngine();
        const args = Array.isArray(presetArgs)
            ? presetArgs.map(copyDecoderValue)
            : Array.isArray(info.defaults) ? info.defaults.map(copyDecoderValue) : [];
        const defaults = Array.isArray(info.defaults) ? info.defaults : [];
        for (let i = 0; i < defaults.length; i++) {
            if (args[i] === undefined) args[i] = copyDecoderValue(defaults[i]);
        }
        const dirIdx = directionArgIndex(info);
        if (dirIdx >= 0) args[dirIdx] = "Hide";
        closeEncoderConfig();
        const payload = encoder.encode(source);
        const envelope = packEncodeEnvelope(encodeCover.bytes, payload);
        const row = {op: name, args, label: name, manual: true, stego: true, coverName: encodeCover.name};
        if (encodeResult) revokeAnswer(encodeResult);
        const result = newResult(envelope, source, {sourceType: "text"});
        result.depth = 0;
        result.rows = [row];
        result.selectedKey = rowKey(row);
        result.selectedCache = row;
        result.settled = true;
        result.probed = 1;
        result.ran = 1;
        result.manual = true;
        result.stegoCoverName = encodeCover.name;
        encodeResult = result;
        current = result;
        applyTab("text");
        renderResult();
        await bakeSelected(result, runToken);
        return;
    }
    const source = $("#simpleText").value;
    if (!source.trim()) return;
    ensureEngine();
    const args = Array.isArray(presetArgs)
        ? presetArgs.map(copyDecoderValue)
        : Array.isArray(info.defaults) ? info.defaults.map(copyDecoderValue) : [];
    if (!Array.isArray(presetArgs)) {
        const keyAt = typeof CipherFlowMagic.magicKeyArgIndex === "function"
            ? CipherFlowMagic.magicKeyArgIndex(info)
            : -1;
        const key = $("#textKey").value.trim();
        if (keyAt >= 0 && key && decoderArgIsEmpty(args[keyAt])) args[keyAt] = key;
    }
    applySimpleDirection(info, args, "encode");
    closeEncoderConfig();
    const bytes = encoder.encode(source);
    const row = {op: name, args, label: name, score: undefined, preview: "", manual: true};
    if (encodeResult) revokeAnswer(encodeResult);
    const result = newResult(bytes, source, {sourceType: "text"});
    result.depth = 0;
    result.rows = [row];
    result.selectedKey = rowKey(row);
    result.selectedCache = row;
    result.settled = true;
    result.probed = 1;
    result.ran = 1;
    result.manual = true;
    encodeResult = result;
    current = result;
    applyTab("text");
    renderResult();
    await bakeSelected(result, runToken);
}

// Run one chosen operation on the whole input, with its defaults (and the typed key when the
// operation takes one). This is the escape hatch beside Magic: no sweep, no ranking, just the
// decoder the reader picked. `presetArgs` comes from the settings tray.
async function runManualDecode(name, presetArgs = null) {
    if (running || !libraryReady) return;
    const info = meta?.ops?.[name];
    if (!info) return;
    const bytes = encoder.encode($("#simpleText").value);
    if (!bytes.length) return;
    ensureEngine();
    const args = Array.isArray(presetArgs)
        ? presetArgs.map(copyDecoderValue)
        : Array.isArray(info.defaults) ? info.defaults.map(copyDecoderValue) : [];
    if (!Array.isArray(presetArgs)) {
        const keyAt = typeof CipherFlowMagic.magicKeyArgIndex === "function"
            ? CipherFlowMagic.magicKeyArgIndex(info)
            : -1;
        const key = $("#textKey").value;
        if (keyAt >= 0 && key) args[keyAt] = key;
    }
    applySimpleDirection(info, args, "decode");
    closeDecoderConfig();
    decoderSearch = "";
    $("#decoderSearch").value = "";
    renderDecoderList();
    const row = {op: name, args, label: name, score: undefined, preview: "", manual: true};
    if (textResult) revokeAnswer(textResult);
    const result = newResult(bytes, decoder.decode(bytes), {sourceType: "text"});
    result.rows = [row];
    result.selectedKey = rowKey(row);
    result.selectedCache = row;
    result.settled = true;
    result.manual = true;
    textResult = result;
    current = result;
    applyTab("text");
    renderResult();
    await bakeSelected(result, runToken);
}

function renderResult() {
    const card = $("#answerCard");
    const wasHidden = card.hidden;
    if (!current) {
        resetViewersIn($("#answerMedia"));
        card.hidden = true;
        renderEncodeList();
        updateTabMarks();
        return;
    }
    card.hidden = false;
    const result = current;
    const encode = direction === "encode";
    const row = selectedRow(result);
    const body = $("#answerBody");
    const media = $("#answerMedia");
    const pre = $("#answerText");
    const binary = $("#answerBinary");
    const hex = $("#answerHex");
    const answerFiles = $("#answerFiles");
    const token = ++answerMediaToken;
    const bridgeTooLarge = Boolean(result.fileInput && result.bytes && result.bytes.length > MAX_FILE);
    const showNote = text => {
        if (token !== answerMediaToken) return;
        const full = [text, bridgeTooLarge ? "Too large to open in the editor — download it instead." : ""].filter(Boolean).join(" · ");
        $("#answerNote").hidden = !full;
        $("#answerNote").textContent = full;
    };
    resetViewersIn(media);
    media.className = "answer-media";
    media.hidden = true;
    media.replaceChildren();
    binary.hidden = true;
    hex.hidden = true;
    hex.textContent = "";
    answerBinwalkFiles = [];
    if (answerFiles) {
        answerFiles.hidden = true;
        answerFiles.innerHTML = "";
    }
    $("#answerAsText").hidden = true;
    pre.hidden = true;
    pre.textContent = "";
    $("#answerNote").hidden = true;
    $("#answerNote").textContent = "";
    downloadData = null;
    copyText = "";
    $("#copyAnswer").disabled = true;
    $("#downloadAnswer").disabled = true;
    $("#downloadAnswer").textContent = "Download";
    $("#openInEditor").hidden = true;

    if (row) {
        body.hidden = false;
        $("#answerOp").textContent = row.label || row.op;
        const args = argSummary(row);
        $("#answerArgs").textContent = args ? ` · ${args}` : "";
        $("#answerScore").textContent = encode
            ? (row.stego ? (row.coverName ? `hidden in ${row.coverName}` : "hide run") : `${(row.length || (row.text || "").length).toLocaleString("en-US")} chars`)
            : Number.isFinite(Number(row.score)) ? String(Math.round(row.score)) : "";
        $(".answer-track").hidden = encode;
        $("#answerBar").style.width = encode ? "0" : `${Math.min(100, Math.max(0, Math.round(Number(row.score) || 0)))}%`;

        const answer = result.answer;
        let note = "";
        if (answer) {
            if (answer.kind === "image") {
                media.classList.add("is-image");
                media.innerHTML = viewerMarkup();
                media.hidden = false;
                const showImage = (width, height) => showNote(`${formatSize(answer.size)} · ${answerFormatLabel(answer.mime)}${width && height ? ` · ${width} × ${height} px` : ""}`);
                showImage(answer.width, answer.height);
                const root = $(".inspector-viewer", media);
                if (root) {
                    void initViewer(root, {
                        bytes: answer.bytes,
                        mime: answer.mime,
                        name: answer.name || `${row.label || row.op} output`,
                        onLoad: (width, height) => {
                            answer.width = width;
                            answer.height = height;
                            showImage(width, height);
                        }
                    });
                }
                downloadData = {bytes: answer.bytes, name: answer.name, mime: answer.mime};
            } else if (answer.kind === "audio") {
                media.classList.add("is-audio");
                const audio = document.createElement("audio");
                audio.controls = true;
                audio.src = answer.url;
                const waveWrap = document.createElement("div");
                waveWrap.className = "answer-wave-wrap";
                const canvas = document.createElement("canvas");
                canvas.className = "answer-wave";
                canvas.hidden = true;
                const status = document.createElement("span");
                status.className = "answer-wave-status";
                status.textContent = answer.size > 12 * 1024 * 1024 ? "Waveform skipped — the file is large." : "Reading waveform…";
                waveWrap.append(canvas, status);
                media.append(audio, waveWrap);
                media.hidden = false;
                const showAudio = dur => showNote(`${formatSize(answer.size)} · ${answerFormatLabel(answer.mime)}${Number.isFinite(dur) && dur > 0 ? ` · ${formatDuration(dur)}` : ""}`);
                showAudio(answer.duration || audio.duration);
                const onDuration = () => showAudio(audio.duration || answer.duration);
                audio.addEventListener("loadedmetadata", onDuration);
                audio.addEventListener("durationchange", onDuration);
                if (answer.peaks) {
                    drawWaveform(canvas, answer.peaks);
                    canvas.hidden = false;
                    status.hidden = true;
                } else if (answer.size <= 12 * 1024 * 1024) {
                    const bytes = answer.bytes;
                    (async () => {
                        let ctx = null;
                        try {
                            const Ctx = window.AudioContext || window.webkitAudioContext;
                            if (!Ctx) throw new Error("no audio context");
                            ctx = new Ctx();
                            const buffer = await ctx.decodeAudioData(bytes.slice().buffer);
                            const peaks = waveformPeaks(buffer, 96);
                            answer.peaks = peaks;
                            if (token !== answerMediaToken) return;
                            drawWaveform(canvas, peaks);
                            canvas.hidden = false;
                            status.hidden = true;
                            if (!answer.duration) {
                                answer.duration = buffer.duration;
                                showAudio(buffer.duration);
                            }
                        } catch {
                            if (token === answerMediaToken) status.textContent = "No waveform preview.";
                        } finally {
                            try { if (ctx) await ctx.close(); } catch { /* already closed */ }
                        }
                    })();
                }
                downloadData = {bytes: answer.bytes, name: answer.name, mime: answer.mime};
            } else if (answer.binary) {
                $("#answerBinaryName").textContent = answer.name;
                $("#answerBinarySize").textContent = `${formatSize(answer.size)} · ${answerFormatLabel(answer.mime)}`;
                if (answer.tryText && result.answerText) {
                    pre.textContent = answer.tryText;
                    pre.hidden = false;
                    copyText = answer.tryText;
                    note = "Shown as text — Download keeps the original file.";
                } else {
                    binary.hidden = false;
                    hex.textContent = hexPreview(answer.bytes);
                    hex.hidden = false;
                }
                if (answer.tryText) {
                    const toggle = $("#answerAsText");
                    toggle.hidden = false;
                    toggle.textContent = result.answerText ? "View binary" : "Try as text";
                }
                downloadData = {bytes: answer.bytes, name: answer.name, mime: answer.mime};
            } else {
                const full = answer.text || "";
                pre.textContent = full ? full.slice(0, RENDER_CHARS) : "The operation returned no output.";
                pre.hidden = false;
                copyText = full;
                note = full.length > RENDER_CHARS ? "The full result is larger — copy or download it." : "";
                if (full) downloadData = {text: full, name: answer.name, mime: "text/plain"};
            }
        } else if (result.stopped) {
            const probe = probeText(result, row);
            pre.textContent = probe || "No output was recorded before the run stopped.";
            pre.hidden = false;
            copyText = probe;
            if (probe) downloadData = {text: probe, name: "cipherflow-answer.txt", mime: "text/plain"};
        } else if (result.baking) {
            pre.textContent = probeText(result, row) || "Baking…";
            pre.hidden = false;
            note = "Baking the full answer…";
        } else {
            pre.textContent = probeText(result, row) || "Waiting for output…";
            pre.hidden = false;
        }

        if (row.op === "Binwalk" && result.fileInput && result.bytes && answerFiles) {
            let files = [];
            try { files = CipherFlowMagic.binwalkCarve(result.bytes) || []; } catch { files = []; }
            if (files.length) {
                answerBinwalkFiles = files;
                answerFiles.hidden = false;
                answerFiles.innerHTML = `<div class="answer-files-head">Found files</div><ul class="inspector-strings">${files.map((file, index) => `<li class="binwalk-finding"><code>${escapeHtml(file.name)} · ${escapeHtml(formatSize(file.size))}</code><button type="button" class="btn-secondary code-result-btn binwalk-download" data-answer-binwalk-download="${index}" title="Download ${escapeHtml(file.name)}">Download</button></li>`).join("")}</ul>`;
            }
        }

        if (encode) renderEncodeCover();
        showNote(note);
        $("#copyAnswer").disabled = !copyText;
        $("#copyAnswer").textContent = "Copy";
        $("#downloadAnswer").disabled = !downloadData;
        $("#downloadAnswer").textContent = downloadData && result.fileInput
            ? `Download ${downloadFileName(downloadData)}`
            : "Download";
        $("#openInEditor").hidden = !result.settled || Boolean(result.error) || bridgeTooLarge || row.op === "Binwalk";
    } else {
        body.hidden = true;
        $("#answerOp").textContent = "";
        $("#answerArgs").textContent = "";
        $("#answerScore").textContent = "";
        $("#answerBar").style.width = "0";
        $(".answer-track").hidden = encode;
    }

    const pill = $("#answerPill");
    let pillText = "";
    if (result.stopped) pillText = "Stopped";
    else if (result.baking) pillText = "Baking…";
    else if (running) pillText = "Testing…";
    else if (result.stale) pillText = "Out of date — run again";
    pill.hidden = !pillText;
    pill.textContent = pillText;

    const engineError = result.error
        ? (/^(the engine|magic)/i.test(result.error) ? result.error : `The engine could not start. ${result.error}`)
        : "";
    const error = engineError || result.bakeError || "";
    $("#answerError").hidden = !error;
    $("#answerError").textContent = error;
    $("#retryBtn").hidden = !engineError || running;

    const warning = error ? "" : result.stopped
        ? (result.answer ? "Stopped — showing the best answer found before the stop."
            : result.baking ? "Stopped — loading the best answer found so far…"
                : "Stopped — the answer is the text found so far.")
        : result.warning;
    $("#answerWarning").hidden = !warning;
    $("#answerWarning").textContent = warning || "";

    if (encode) {
        $("#resultsHead").hidden = true;
        $("#resultList").hidden = true;
        $("#resultList").innerHTML = "";
        $("#resultCount").textContent = "";
        $("#resultsPending").hidden = true;
        $("#resultsEmpty").hidden = true;
        $("#showMore").hidden = true;
    } else {
        $("#resultsHead").hidden = false;
        $("#resultList").hidden = false;
        const list = $("#resultList");
        const listWasEmpty = !list.childElementCount;
        const visible = result.rows.slice(0, result.showMore ? SHOW_MAX : SHOW_FIRST);
        const best = result.rows.reduce((max, item) => Math.max(max, Number(item.score) || 0), 0) || 1;
        const chosen = row ? rowKey(row) : "";
        list.innerHTML = visible
            .map((item, index) => resultRowHtml(item, index, rowKey(item) === chosen, best))
            .join("");
        if (visible.length && (wasHidden || listWasEmpty)) replayRows(list);
        $("#resultCount").textContent = result.rows.length
            ? `${result.rows.length} result${result.rows.length === 1 ? "" : "s"}`
            : "";
        $("#resultsPending").hidden = !running || result.rows.length > 0;
        $("#resultsEmpty").hidden = !(result.settled && !result.error && !result.rows.length);
        $("#showMore").hidden = result.showMore || result.rows.length <= SHOW_FIRST;
    }
    renderEncodeList();
    applyDecoderSearchMode();
    updateTabMarks();
}

function markResultStale(result) {
    if (!result || running || result.stale) return;
    result.stale = true;
}

// A text edit invalidates the two text answers only: file answers are swept from the
// file and its own key, so changing the text box does not make them stale.
function markTextInputStale() {
    if (running) return;
    markResultStale(textResult);
    markResultStale(encodeResult);
    renderResult();
}

function markTextKeyStale() {
    if (running) return;
    markResultStale(textResult);
    markResultStale(encodeResult);
    renderResult();
}

function markFilesKeyStale() {
    if (running) return;
    for (const entry of files) markResultStale(entry.result);
    renderResult();
}

function markDepthStale() {
    if (running) return;
    markResultStale(textResult);
    markResultStale(encodeResult);
    for (const entry of files) markResultStale(entry.result);
    renderResult();
}

/* ---------------------------------------------------------------- persistence */
// Only the inputs a reload can reproduce are stored: the text, its keys (the file key
// too), the direction and the depth. File bytes, names, answers and rows never are.
function saveState() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const text = $("#simpleText");
    if (!text) return;
    const keys = textKeys();
    const fileKeyValues = fileKeys();
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            version: 1,
            text: text.value,
            textKey: keys[0] || "",
            textKeys: keys,
            filesKey: fileKeyValues[0] || "",
            filesKeys: fileKeyValues,
            direction,
            depth
        }));
    } catch { /* storage unavailable: the page still works */ }
}

function scheduleSave() {
    if (hydrating) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 300);
}

/* ---------------------------------------------------------------- editor bridge */
// The editor runs on the same origin, so a file answer can travel beside the link instead
// of inside it: Simple parks the carrier in IndexedDB under a random ticket and appends
// `&f=<ticket>`. The editor reads and deletes it once. Everything here is best effort: with
// storage unavailable the link still opens, with an empty File Input.
function openBridgeDb() {
    return new Promise((resolve, reject) => {
        let request;
        try {
            request = indexedDB.open(BRIDGE_DB, 1);
        } catch (err) {
            reject(err);
            return;
        }
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(BRIDGE_STORE)) {
                db.createObjectStore(BRIDGE_STORE, {keyPath: "id"});
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("IndexedDB could not open"));
        request.onblocked = () => reject(new Error("IndexedDB is blocked"));
    });
}

function putCarrier(db, entry) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(BRIDGE_STORE, "readwrite");
        tx.objectStore(BRIDGE_STORE).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("The carrier could not be stored."));
        tx.onabort = () => reject(tx.error || new Error("The carrier could not be stored."));
    });
}

function newTicket() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
        crypto.getRandomValues(bytes);
    } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function expireCarriers() {
    try {
        const db = await openBridgeDb();
        await new Promise(resolve => {
            const tx = db.transaction(BRIDGE_STORE, "readwrite");
            const store = tx.objectStore(BRIDGE_STORE);
            const request = store.openCursor();
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor) return;
                const entry = cursor.value;
                const age = Date.now() - Number(entry?.createdAt || 0);
                if (!entry || !entry.createdAt || age > BRIDGE_AGE || age < 0) cursor.delete();
                cursor.continue();
            };
            tx.oncomplete = resolve;
            tx.onerror = resolve;
            tx.onabort = resolve;
        });
        db.close();
    } catch { /* private mode: the bridge reports the miss when it is used */ }
}

function bridgeGraph(result, row) {
    const entry = result.fileInput ? selectedEntry() : null;
    // OpenPuff Extract reads its carrier from row ports instead of the main input. Give it
    // one row and wire the carrier into that port; the file ticket still fills the File node.
    const openpuff = row.op === "OpenPuff Extract";
    // No fixed w/h: the editor measures a fresh card from its own controls, so an operation
    // with a long argument list grows to fit instead of spilling its controls and preview
    // out of a default-sized box.
    const input = entry
        ? {
            id: 1, type: "file", x: 40, y: 120,
            fileName: entry.name, fileSize: entry.bytes.length, mime: entry.mime,
            fileData: "", fileAttached: false
        }
        : {
            id: 1, type: "input", x: 40, y: 120,
            text: result.inputText, encoding: "utf8"
        };
    const op = {
        id: 2, type: "op", x: 460, y: 120,
        op: row.op,
        values: Array.isArray(row.args) ? row.args.slice() : [],
        ...(openpuff ? {
            openpuffRows: [{
                id: 1,
                fileName: entry?.name || "",
                fileSize: entry?.bytes?.length || 0,
                fileMime: entry?.mime || "",
                fileData: "",
                fileAttached: false
            }]
        } : {})
    };
    return {
        app: "CipherFlow",
        version: 1,
        engine: meta?.version || "11.5.0",
        nodes: [input, op],
        edges: [{id: "e1", from: 1, to: 2, toPort: openpuff ? "cp:1" : "main", fromPort: "out"}],
        functions: [],
        view: {x: 0, y: 0, zoom: 0.8},
        autoRun: true
    };
}

async function openInEditor() {
    if (running || !current) return;
    const row = selectedRow(current);
    if (!row) return;
    const result = current;
    try {
        const payload = await CipherFlowShare.encodeGraph(bridgeGraph(result, row));
        if (payload.length > 64 * 1024) {
            window.alert("This answer is too large to open in the editor — download it instead.");
            return;
        }
        let suffix = "";
        if (result.fileInput) {
            const entry = selectedEntry();
            if (!entry || !entry.bytes || entry.bytes.length > MAX_FILE) return;
            const db = await openBridgeDb().catch(() => null);
            if (!db) {
                window.alert("The carrier could not be attached — choose the file again after the editor opens.");
            } else {
                try {
                    const ticket = newTicket();
                    await putCarrier(db, {
                        id: ticket,
                        name: entry.name,
                        mime: entry.mime,
                        size: entry.bytes.length,
                        bytes: entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength),
                        createdAt: Date.now()
                    });
                    suffix = `&f=${encodeURIComponent(ticket)}`;
                } catch {
                    window.alert("The carrier could not be attached — choose the file again after the editor opens.");
                } finally {
                    db.close();
                }
            }
        }
        window.location.href = `Advanced/#g=${payload}${suffix}`;
    } catch (err) {
        window.alert("The editor link could not be built: " + (err?.message || err));
    }
}

function restoreState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const saved = JSON.parse(raw);
        if (!saved || saved.version !== 1) return null;
        return {
            text: typeof saved.text === "string" ? saved.text : "",
            textKey: typeof saved.textKey === "string" ? saved.textKey : "",
            textKeys: (Array.isArray(saved.textKeys) ? saved.textKeys : [saved.textKey])
                .filter(key => typeof key === "string"),
            filesKeys: (Array.isArray(saved.filesKeys) ? saved.filesKeys : [saved.filesKey])
                .filter(key => typeof key === "string"),
            direction: saved.direction === "encode" ? "encode" : "decode",
            depth: saved.depth === "thorough" ? "thorough" : "quick"
        };
    } catch {
        return null;
    }
}

/* ---------------------------------------------------------------- run */
function ensureEngine() {
    if (!engine) engine = CipherFlowMagic.createEngine();
    return engine;
}

// Start the engine and its three extra workers while the page is idle, then load every
// module, so the first Run finds them already warm. A run that starts first owns the work.
let engineWarmQueued = false;
function warmEngineWhenIdle() {
    if (engineWarmQueued) return;
    engineWarmQueued = true;
    const start = () => {
        if (running || !libraryReady) return;
        ensureEngine();
        void CipherFlowMagic.warmMagicPool().catch(() => { /* a run retries anything that failed */ });
    };
    if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(start, {timeout: 2000});
    } else {
        setTimeout(start, 300);
    }
}

function queuePrefix() {
    if (!queue || queue.items.length <= 1 || !queue.current) return "";
    if (queue.current.type === "text") return "Text — ";
    const index = files.findIndex(entry => entry.id === queue.current.entry.id);
    return `File ${Math.max(0, index) + 1} of ${files.length} — `;
}

function stopRun() {
    if (!running) return;
    keyboardRun = false;
    const token = ++runToken;
    const result = current;
    if (result) {
        result.stopped = true;
        result.settled = true;
        result.baking = false;
        result.bakeError = "";
        result.bakeSeq++;
        revokeAnswer(result);
    }
    for (const entry of files) entry.sweeping = false;
    queue = null;
    try { CipherFlowMagic.cancel(); } catch { /* already stopped */ }
    running = false;
    setRunningChrome(false);
    hideProgress();
    renderFiles();
    renderResult();
    // Keep the answer the stop interrupted: bake the best row already found, so the
    // file name and the image/audio preview land the same way they do after a full run.
    if (result && result === current && direction === "decode" && !result.error
            && result.rows.length && selectedRow(result)) {
        void bakeSelected(result, token);
    }
}

async function bakeSelected(result, token) {
    const row = selectedRow(result);
    if (!row) return;
    const seq = ++result.bakeSeq;
    revokeAnswer(result);
    result.baking = true;
    result.bakeError = "";
    if (result === current) renderResult();
    try {
        const baked = await CipherFlowMagic.bakeRow(row, result.bytes, {returnType: "ArrayBuffer"});
        if (token !== runToken || seq !== result.bakeSeq) return;
        if (baked.error) result.bakeError = baked.error;
        else {
            result.answer = describeAnswer(baked.bytes, baked.files);
            if (row.stego && result.answer && result.answer.name) {
                const tool = row.op.replace(/ Extract$/, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
                const cover = result.stegoCoverName || row.coverName || "";
                const dot = cover.lastIndexOf(".");
                const stem = dot > 0 ? cover.slice(0, dot) : cover.replace(/\.[^.]+$/, "");
                const ext = (/\.([A-Za-z0-9]+)$/.exec(result.answer.name) || [])[0] || "";
                result.answer.name = `${stem || "cipherflow"}-${tool || "hide"}${ext}`;
            }
        }
    } catch (err) {
        if (token !== runToken || seq !== result.bakeSeq) return;
        if (!err?.cancelled) result.bakeError = err?.message || String(err);
    } finally {
        if (token === runToken && seq === result.bakeSeq) {
            result.baking = false;
            if (result === current) renderResult();
        }
    }
}

function applySweep(result, sweep) {
    attachRawText(result, sweep.results || []);
    const ranked = rankRows(sweep.results || [], result);
    if (ranked.length || !sweep.cancelled) result.rows = ranked;
    if (!result.userSelected && result.rows[0]) {
        result.selectedKey = rowKey(result.rows[0]);
        result.selectedCache = result.rows[0];
    }
    result.settled = true;
    result.stopped = Boolean(sweep.cancelled);
    result.probed = sweep.probed || 0;
    result.ran = sweep.ran || 0;
    $("#runProgress").dataset.probed = String(result.probed);
    $("#runProgress").dataset.ran = String(result.ran);
    if (sweep.error) {
        result.error = sweep.error;
    } else if (!result.stopped && result.rows.length) {
        const best = result.rows[0];
        const convincing = best.tier === "Confirmed" || best.tier === "Likely";
        result.warning = convincing ? "" : "Nothing looks convincing: these are the closest matches.";
    }
    if (result === current) renderResult();
}

// Every key typed under the text box, in order, trimmed and without blanks or repeats. The
// first is the single key the encode direction and the manual decoders still use.
function textKeys() {
    const out = [];
    for (const input of $$("#textKeyList [data-text-key]")) {
        const key = input.value.trim();
        if (key && !out.includes(key)) out.push(key);
    }
    return out;
}

// Every key typed in the file boxes, in order, trimmed and without blanks or repeats.
function fileKeys() {
    const out = [];
    for (const input of $$("#filesKeyList [data-file-key]")) {
        const key = input.value.trim();
        if (key && !out.includes(key)) out.push(key);
    }
    return out;
}

const KEY_REMOVE_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

function addTextKey(value = "") {
    const row = document.createElement("div");
    row.className = "key-row";
    const input = document.createElement("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.dataset.textKey = "";
    input.placeholder = "Another key (optional)";
    input.setAttribute("aria-label", "Additional key");
    input.value = value;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "key-remove";
    remove.dataset.keyRemove = "";
    remove.title = "Remove this key";
    remove.setAttribute("aria-label", "Remove this key");
    remove.innerHTML = KEY_REMOVE_ICON;
    row.append(input, remove);
    $("#textKeyList").append(row);
    return input;
}

// Any key row can go, but the page still needs one primary box for Swap and the manual
// decoders. The first remaining row takes the id, and removing the last row leaves an empty
// one behind, so the control never disappears.
function ensureTextKey() {
    let first = $("#textKeyList [data-text-key]");
    if (!first) first = addTextKey();
    const current = $("#textKey");
    if (current && current !== first) current.removeAttribute("id");
    first.id = "textKey";
    first.removeAttribute("aria-label");
    first.placeholder = "Passphrase, password or key";
    return first;
}

function textItem() {
    const bytes = encoder.encode($("#simpleText").value).slice(0, SWEEP_BYTES);
    return {
        type: "text",
        bytes,
        inputText: decoder.decode(bytes),
        fileInput: false,
        key: textKeys(),
        entry: null,
        result: null
    };
}

function fileItem(entry) {
    return {
        type: "file",
        bytes: entry.bytes,
        inputText: decoder.decode(entry.bytes.slice(0, SWEEP_BYTES)),
        fileInput: true,
        key: fileKeys(),
        entry,
        result: null
    };
}

async function startQueue(items, mode) {
    if (running || !libraryReady || !items.length) return;
    const token = ++runToken;
    for (const item of items) {
        if (item.type === "text") {
            revokeAnswer(textResult);
            textResult = null;
        } else {
            revokeAnswer(item.entry.result);
            item.entry.result = null;
            item.entry.sweeping = false;
        }
        item.result = null;
    }
    queue = {items, current: null, mode};
    current = null;
    $("#runProgress").dataset.probed = "";
    $("#runProgress").dataset.ran = "";
    setRunningChrome(true);
    setProgress("Loading the engine…");
    ensureEngine();
    renderResult();

    try {
        for (const item of items) {
            if (token !== runToken) break;
            queue.current = item;
            if (item.type === "text") {
                textResult = newResult(item.bytes, item.inputText, {sourceType: "text"});
                item.result = textResult;
                current = textResult;
                applyTab("text");
            } else {
                selectedFile = item.entry.id;
                item.entry.result = newResult(item.bytes, item.inputText, {
                    fileInput: true,
                    sourceType: "file",
                    label: item.entry.name
                });
                item.entry.sweeping = true;
                item.result = item.entry.result;
                current = item.result;
                applyTab("files");
            }
            $("#runProgress").dataset.depth = String(current.depth);
            renderFiles();
            renderResult();
            setProgress(`${queuePrefix()}Preparing…`);

            let sweep;
            try {
                sweep = await CipherFlowMagic.runSweep({
                    input: item.bytes,
                    fileInput: item.fileInput,
                    key: item.key,
                    scope: "Everything (loads every module)",
                    includeSlow: true,
                    includeEncoders: true,
                    includeStego: true,
                    depth: current.depth,
                    maxChunks: item.bytes.length > LARGE_FILE ? 1 : undefined,
                    shouldStop: () => token !== runToken,
                    onStatus: event => {
                        if (token !== runToken) return;
                        let message = "";
                        if (event.stage === "moduleError") {
                            message = `Magic: ${event.name} could not be loaded (${event.message})`;
                        } else if (event.stage === "base") {
                            message = `Magic is testing ${event.total.toLocaleString("en-US")} operations${event.chunks > 1 ? ` in ${event.chunks} chunks` : ""}…`;
                        } else if (event.stage === "progress") {
                            message = `${event.ran.toLocaleString("en-US")} of ${event.probed.toLocaleString("en-US")} — ${event.op || "…"}`;
                        } else if (event.stage === "deep") {
                            message = `Going deeper — ${event.family}…`;
                        } else if (event.stage === "config") {
                            message = `Going deeper — config sweep (depth ${current.depth})…`;
                        }
                        if (message) setProgress(`${queuePrefix()}${message}`);
                    },
                    onRows: rows => {
                        if (token !== runToken) return;
                        attachRawText(current, rows);
                        const ranked = rankRows(rows, current);
                        if (ranked.length) current.rows = ranked;
                        if (!current.userSelected && current.rows[0]) {
                            current.selectedKey = rowKey(current.rows[0]);
                            current.selectedCache = current.rows[0];
                        }
                        if (current === item.result) renderResult();
                    }
                });
            } catch (err) {
                if (token !== runToken) break;
                current.settled = true;
                if (err?.cancelled) current.stopped = true;
                else current.error = err?.message || "The engine could not start.";
                if (item.entry) item.entry.sweeping = false;
                renderResult();
                break;
            }
            if (token !== runToken) break;
            applySweep(current, sweep);
            if (item.entry) item.entry.sweeping = false;
            renderFiles();
            if (current.error || current.stopped) break;
            if (current.rows.length) {
                setProgress(`${queuePrefix()}Baking the answer…`);
                await bakeSelected(current, token);
                if (token !== runToken) break;
            }
        }
    } finally {
        if (token === runToken) {
            running = false;
            queue = null;
            setRunningChrome(false);
            hideProgress();
            renderFiles();
            renderResult();
            focusAnswerIfKeyboard();
        }
    }
}

async function startEncodeRun() {
    if (running || !libraryReady || !$("#simpleText").value.trim()) return;
    closeEncoderConfig();
    const token = ++runToken;
    const bytes = encoder.encode($("#simpleText").value).slice(0, SWEEP_BYTES);
    revokeAnswer(encodeResult);
    encodeResult = newResult(bytes, decoder.decode(bytes), {sourceType: "text"});
    encodeResult.depth = 0;
    current = encodeResult;
    setRunningChrome(true);
    setProgress("Loading the engine…");
    ensureEngine();
    renderResult();

    try {
        const sweep = await CipherFlowMagic.runEncoderSweep({
            input: bytes,
            key: $("#textKey").value,
            shouldStop: () => token !== runToken,
            onStatus: event => {
                if (token !== runToken) return;
                let message = "";
                if (event.stage === "moduleError") {
                    message = `Encode: ${event.name} could not be loaded (${event.message})`;
                } else if (event.stage === "base") {
                    encodeResult.probed = event.total || 0;
                    message = `Encoding with ${event.total.toLocaleString("en-US")} operations…`;
                } else if (event.stage === "progress") {
                    message = `${event.ran.toLocaleString("en-US")} of ${event.probed.toLocaleString("en-US")} — ${event.op || "…"}`;
                }
                if (message) setProgress(message);
            },
            onRows: rows => {
                if (token !== runToken) return;
                encodeResult.rows = sortedEncodeRows(rows);
                attachRawText(encodeResult, encodeResult.rows);
                if (!encodeResult.userSelected && encodeResult.rows[0]) {
                    encodeResult.selectedKey = rowKey(encodeResult.rows[0]);
                    encodeResult.selectedCache = encodeResult.rows[0];
                }
                if (encodeResult === current) renderResult();
            }
        });
        if (token !== runToken) return;
        encodeResult.rows = sortedEncodeRows(sweep.rows || []);
        attachRawText(encodeResult, encodeResult.rows);
        encodeResult.settled = true;
        encodeResult.stopped = Boolean(sweep.cancelled);
        encodeResult.probed = sweep.probed || 0;
        encodeResult.ran = sweep.ran || 0;
        if (sweep.error) encodeResult.error = sweep.error;
        if (!encodeResult.userSelected && encodeResult.rows[0]) {
            encodeResult.selectedKey = rowKey(encodeResult.rows[0]);
            encodeResult.selectedCache = encodeResult.rows[0];
        }
        renderResult();
        if (!encodeResult.stopped && !encodeResult.error && encodeResult.rows.length) {
            setProgress("Baking the answer…");
            await bakeSelected(encodeResult, token);
        }
    } catch (err) {
        if (token !== runToken) return;
        encodeResult.settled = true;
        if (err?.cancelled) encodeResult.stopped = true;
        else encodeResult.error = err?.message || "The engine could not start.";
        renderResult();
    } finally {
        if (token === runToken) {
            running = false;
            setRunningChrome(false);
            hideProgress();
            renderResult();
            focusAnswerIfKeyboard();
        }
    }
}

// Focus moves to the answer heading only after a run the keyboard started, and only
// once it settles; live ranking updates never take focus away from the input.
function focusAnswerIfKeyboard() {
    if (!keyboardRun) return;
    keyboardRun = false;
    const card = $("#answerCard");
    if (!card || card.hidden) return;
    const title = $("#answerTitle");
    if (title) title.focus({preventScroll: true});
}

function startTextRun() {
    if (running) {
        stopRun();
        return;
    }
    if (!$("#simpleText").value.trim()) return;
    if (direction === "encode") {
        void startEncodeRun();
        return;
    }
    void startQueue([textItem()], "text");
}

// The Files tab sweeps files only, and the Text tab sweeps text only: a run belongs to
// the tab it was started from, so a filled-in text box is never pulled into a file sweep.
function startSelectedRun() {
    if (running) {
        stopRun();
        return;
    }
    const entry = selectedEntry();
    if (!entry || !entry.bytes) return;
    void startQueue([fileItem(entry)], "selected");
}

function startAllRun() {
    if (running || !files.length) return;
    void startQueue(files.map(fileItem), "all");
}

function selectRow(row) {
    if (!current || !row) return;
    const key = rowKey(row);
    if (current.selectedKey !== key) {
        revokeAnswer(current);
        current.selectedKey = key;
        current.selectedCache = row;
        current.bakeError = "";
    }
    current.userSelected = true;
    renderResult();
    if (!running && current.settled && !current.stale && !current.error) {
        void bakeSelected(current, runToken);
    }
}

function fallbackCopy(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try { document.execCommand("copy"); } catch { /* copy is best effort */ }
    area.remove();
}

async function copyCurrent() {
    if (!copyText) return;
    try {
        await navigator.clipboard.writeText(copyText);
    } catch {
        fallbackCopy(copyText);
    }
    const button = $("#copyAnswer");
    button.textContent = "Copied";
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { button.textContent = "Copy"; }, 1400);
}

function downloadFileName(data) {
    return String(data?.name || "")
        .split(/[\\/]/).pop()
        .replace(/[<>:"|?*\u0000-\u001f]/g, "-")
        .trim()
        .slice(0, 120) || (data?.bytes ? "cipherflow-answer.bin" : "cipherflow-answer.txt");
}

function downloadCurrent() {
    if (!downloadData) return;
    const data = downloadData;
    const name = downloadFileName(data);
    const blob = data.bytes
        ? new Blob([data.bytes], {type: data.mime || "application/octet-stream"})
        : new Blob([data.text || ""], {type: data.mime || "text/plain"});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadBytesFile(bytes, name) {
    if (!bytes) return;
    const fileName = downloadFileName({name: name || "binwalk-output.bin", bytes});
    const blob = new Blob([bytes], {type: sniffMime(bytes, fileName)});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function loadCatalogue() {
    setLibraryStatus("Loading the library…");
    try {
        const res = await fetch("assets/meta.json");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        meta = await res.json();
        CipherFlowMagic.configure({
            ops: meta.ops,
            legacy: meta.legacy || {},
            assetBase: "assets/",
            onEngineStatus(status, detail) {
                if (!running) return;
                if (status === "loading" && detail) setProgress(`${queuePrefix()}${detail}`);
            }
        });
        libraryReady = true;
        const count = Object.keys(meta.ops || {}).length;
        setLibraryStatus(`${count.toLocaleString("en-US")} operations ready.`, "ready");
        window.__simpleReady = true;
        updateRunState();
        updateFileChrome();
        renderEncodeList();
        renderDecoderList();
        warmEngineWhenIdle();
    } catch (err) {
        setLibraryStatus("The operation library could not be loaded. Check the connection and reload.", "error");
        window.__simpleError = String(err && err.message || err);
    }
}

function initBackToTop() {
    const button = $("#backToTop");
    if (!button) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const leaveMs = 160;
    let ticking = false;
    let hideTimer = 0;
    const show = () => {
        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = 0;
        }
        button.classList.remove("is-leaving");
        button.hidden = false;
    };
    const hide = () => {
        if (button.hidden || hideTimer) return;
        if (reduce.matches) {
            button.hidden = true;
            return;
        }
        button.classList.add("is-leaving");
        hideTimer = setTimeout(() => {
            hideTimer = 0;
            button.classList.remove("is-leaving");
            button.hidden = true;
        }, leaveMs);
    };
    const sync = () => {
        ticking = false;
        if (window.scrollY < Math.max(320, window.innerHeight * 0.7)) hide();
        else show();
    };
    window.addEventListener("scroll", () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(sync);
    }, {passive: true});
    sync();
    button.addEventListener("click", () => {
        window.scrollTo({top: 0, behavior: reduce.matches ? "auto" : "smooth"});
    });
}

function init() {
    const saved = restoreState();
    $("#simpleVersion").textContent = VERSION;
    applyTheme();
    $("#simpleTheme").addEventListener("click", toggleTheme);
    renderPalettes();
    setPalette(document.documentElement.dataset.palette || "default", false);
    $("#simpleSettingsBtn").addEventListener("click", () => setSettingsOpen($("#simpleSettings").hidden));
    $("#simpleSettingsClose").addEventListener("click", () => {
        setSettingsOpen(false);
        $("#simpleSettingsBtn").focus();
    });
    $("#simpleChangelogBtn").addEventListener("click", () => setChangelogOpen($("#simpleChangelog").hidden));
    $("#simpleChangelogClose").addEventListener("click", () => {
        setChangelogOpen(false);
        $("#simpleChangelogBtn").focus();
    });
    $("#simpleChangelogDone").addEventListener("click", () => {
        setChangelogOpen(false);
        $("#simpleChangelogBtn").focus();
    });
    $("#simpleChangelog").addEventListener("pointerdown", ev => {
        if (ev.target === ev.currentTarget) setChangelogOpen(false);
    });
    $("#fileToolsBtn").addEventListener("click", () => setFileToolsOpen($("#simpleFileTools").hidden));
    $("#simpleFileToolsClose").addEventListener("click", () => {
        setFileToolsOpen(false);
        $("#fileToolsBtn").focus();
    });
    $("#simpleFileToolsDone").addEventListener("click", () => {
        setFileToolsOpen(false);
        $("#fileToolsBtn").focus();
    });
    $("#simpleFileTools").addEventListener("pointerdown", ev => {
        if (ev.target === ev.currentTarget) setFileToolsOpen(false);
    });
    $("#simplePaletteList").addEventListener("click", ev => {
        const choice = ev.target.closest(".palette-choice");
        if (choice) setPalette(choice.dataset.palette);
    });
    $("#fileInspectorClose").addEventListener("click", () => closeInspector(true));
    window.addEventListener("resize", () => {
        for (const s of viewerStates.values()) {
            if (s.mode !== "fit") continue;
            applyViewerZoom(s);
            s.stage.scrollLeft = 0;
            s.stage.scrollTop = 0;
        }
    });
    document.addEventListener("pointerdown", ev => {
        if ($("#simpleSettings").hidden) return;
        if (ev.target.closest("#simpleSettings, #simpleSettingsBtn")) return;
        setSettingsOpen(false);
    });
    document.addEventListener("keydown", ev => {
        if (ev.key !== "Escape") return;
        if (!$("#simpleFileTools").hidden) {
            setFileToolsOpen(false);
            $("#fileToolsBtn").focus();
            return;
        }
        if (!$("#simpleChangelog").hidden) {
            setChangelogOpen(false);
            $("#simpleChangelogBtn").focus();
            return;
        }
        const expanded = [...viewerStates.values()].find(s => s.fullscreen);
        if (expanded) {
            ev.preventDefault();
            if (expanded.scan && expanded.scan.active) {
                stopViewerScan(expanded);
                if (expanded.scanBtn) expanded.scanBtn.focus();
            } else {
                exitViewerFullscreen(expanded);
            }
            return;
        }
        if (!$("#simpleSettings").hidden) {
            setSettingsOpen(false);
            $("#simpleSettingsBtn").focus();
            return;
        }
        if (inspectedId != null) {
            ev.preventDefault();
            closeInspector(true);
        }
    });
    initBackToTop();

    for (const button of $$("[data-direction]")) {
        button.addEventListener("click", () => setDirection(button.dataset.direction));
    }
    for (const button of $$("[data-depth]")) {
        button.addEventListener("click", () => setDepth(button.dataset.depth));
    }

    const text = $("#simpleText");
    text.addEventListener("input", () => {
        updateTextMeta();
        growText();
        updateRunState();
        markTextInputStale();
        scheduleSave();
    });
    $("#textKeyList").addEventListener("input", ev => {
        if (!ev.target.matches("[data-text-key]")) return;
        markTextKeyStale();
        scheduleSave();
    });
    $("#addTextKey").addEventListener("click", () => {
        addTextKey().focus();
        scheduleSave();
    });
    // Every key row has an X. Removing the primary row promotes the next key; removing the
    // last row leaves one empty box so the control itself is never gone.
    $("#textKeyList").addEventListener("click", ev => {
        const button = ev.target.closest("[data-key-remove]");
        if (!button || running) return;
        button.closest(".key-row")?.remove();
        ensureTextKey();
        markTextKeyStale();
        scheduleSave();
    });
    // A ciphertext pasted into the key box, or the key pasted into the text box, is one click
    // from where it belongs; the byte count, the stale marks and the saved state follow it.
    $("#swapTextKey").addEventListener("click", () => {
        const text = $("#simpleText");
        const key = $("#textKey");
        const previous = text.value;
        text.value = key.value;
        key.value = previous;
        updateTextMeta();
        growText();
        updateRunState();
        markTextInputStale();
        scheduleSave();
    });
    $("#filesKeyList").addEventListener("input", ev => {
        if (!ev.target.matches("[data-file-key]")) return;
        markFilesKeyStale();
        scheduleSave();
    });
    if (saved) {
        text.value = saved.text;
        const keys = saved.textKeys.length ? saved.textKeys : [saved.textKey];
        $("#textKey").value = keys[0] || "";
        for (const key of keys.slice(1)) addTextKey(key);
        $$("#filesKeyList [data-file-key]").forEach((input, index) => {
            input.value = saved.filesKeys[index] || "";
        });
    }
    growText();
    updateTextMeta();

    for (const tab of $$("[data-tab]")) {
        tab.addEventListener("click", () => setTab(tab.dataset.tab));
    }
    $(".tabs").addEventListener("keydown", ev => {
        const tabs = visibleTabs();
        const at = tabs.indexOf(document.activeElement);
        if (at < 0) return;
        let next = null;
        if (ev.key === "ArrowRight") next = (at + 1) % tabs.length;
        else if (ev.key === "ArrowLeft") next = (at - 1 + tabs.length) % tabs.length;
        else if (ev.key === "Home") next = 0;
        else if (ev.key === "End") next = tabs.length - 1;
        if (next == null) return;
        ev.preventDefault();
        setTab(tabs[next].dataset.tab);
        tabs[next].focus();
    });

    const picker = $("#fileInput");
    $("#dropZone").addEventListener("click", () => picker.click());
    $("#pasteFilesBtn").addEventListener("click", () => void pasteFromClipboard());
    picker.addEventListener("change", () => {
        const chosen = [...picker.files];
        picker.value = "";
        void addFiles(chosen);
    });
    const zone = $("#dropZone");
    zone.addEventListener("dragover", ev => {
        ev.preventDefault();
        zone.classList.add("dragging");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("dragging"));
    zone.addEventListener("drop", ev => {
        ev.preventDefault();
        zone.classList.remove("dragging");
        void addFiles([...(ev.dataTransfer?.files || [])]);
    });
    document.addEventListener("paste", ev => {
        if (direction !== "decode" || running) return;
        const data = ev.clipboardData;
        if (!data) return;
        const pastedFiles = clipboardFilesFrom(data);
        const target = document.activeElement instanceof Element ? document.activeElement : ev.target;
        const editing = isEditableTarget(target);
        if (pastedFiles.length) {
            // A rich copy can carry both text and an image. Let a focused field keep its text.
            if (editing && clipboardHasPlainText(data)) return;
            ev.preventDefault();
            void addClipboardFiles(pastedFiles);
            return;
        }
        // On the Files tab, Ctrl+V with text goes to the Text tab instead of doing nothing.
        if (activeTab === "files" && !editing) {
            const text = data.getData("text/plain");
            if (!text) return;
            ev.preventDefault();
            pasteTextIntoTextTab(text);
        }
    });
    $("#fileList").addEventListener("click", ev => {
        const remove = ev.target.closest("[data-remove-id]");
        if (remove) {
            ev.stopPropagation();
            removeFile(Number(remove.dataset.removeId));
            return;
        }
        const inspect = ev.target.closest("[data-inspect-id]");
        if (inspect) {
            ev.stopPropagation();
            toggleInspector(Number(inspect.dataset.inspectId));
            return;
        }
        const pick = ev.target.closest("[data-pick-id]");
        if (pick) selectFile(Number(pick.dataset.pickId));
    });

    $("#fileInspectorBody").addEventListener("click", ev => {
        const entry = files.find(item => item.id === inspectedId) || null;
        if (!entry) return;
        if (ev.target.closest("[data-code-read]")) {
            void readCodesFor(entry);
            return;
        }
        if (ev.target.closest("[data-exif-read]")) {
            readExifFor(entry);
            return;
        }
        if (ev.target.closest("[data-binwalk-run]")) {
            runBinwalkFor(entry);
            return;
        }
        const binwalkDownload = ev.target.closest("[data-binwalk-download]");
        if (binwalkDownload) {
            const scan = binwalkReads.get(entry.id);
            const index = Number(binwalkDownload.dataset.binwalkDownload);
            const finding = scan && Array.isArray(scan.findings) ? scan.findings[index] : null;
            if (finding) {
                let files = [];
                try { files = CipherFlowMagic.binwalkCarve(entry.bytes, scan.findings) || []; } catch { files = []; }
                const file = files.find(item => item.offset === finding.offset && item.signature === finding.name);
                if (file) downloadBytesFile(file.bytes, file.name);
            }
            return;
        }
        const copyBtn = ev.target.closest("[data-code-copy]");
        if (copyBtn) {
            const scan = codeReads.get(entry.id);
            const item = scan && scan.results ? scan.results[Number(copyBtn.dataset.codeCopy)] : null;
            if (item) void copyCodeResult(item.text, copyBtn);
            return;
        }
        const useBtn = ev.target.closest("[data-code-use]");
        if (useBtn) {
            if (running) {
                const note = $("[data-code-note]", $("#fileInspectorBody"));
                if (note) note.textContent = "Wait for the current run to finish before using a code as text.";
                return;
            }
            const scan = codeReads.get(entry.id);
            const item = scan && scan.results ? scan.results[Number(useBtn.dataset.codeUse)] : null;
            if (item) pasteTextIntoTextTab(item.text);
            return;
        }
    });

    $("#runBtn").addEventListener("click", ev => {
        if (running) {
            stopRun();
            return;
        }
        keyboardRun = ev.detail === 0;
        startTextRun();
    });
    $("#encoderSearch").addEventListener("input", () => {
        encodeSearch = $("#encoderSearch").value;
        closeEncoderConfig();
        renderEncodeList();
    });
    const coverDrop = $("#encodeCoverDrop");
    const coverInput = $("#encodeCoverInput");
    if (coverDrop && coverInput) {
        coverDrop.addEventListener("click", () => coverInput.click());
        coverDrop.addEventListener("keydown", ev => {
            if (ev.key !== "Enter" && ev.key !== " ") return;
            ev.preventDefault();
            coverInput.click();
        });
        coverInput.addEventListener("change", () => {
            const file = coverInput.files?.[0];
            coverInput.value = "";
            if (file) void attachEncodeCoverFile(file);
        });
        for (const type of ["dragenter", "dragover"]) {
            coverDrop.addEventListener(type, ev => {
                ev.preventDefault();
                coverDrop.classList.add("dragging");
            });
        }
        for (const type of ["dragleave", "drop"]) {
            coverDrop.addEventListener(type, ev => {
                ev.preventDefault();
                coverDrop.classList.remove("dragging");
            });
        }
        coverDrop.addEventListener("drop", ev => {
            const file = ev.dataTransfer?.files?.[0];
            if (file) void attachEncodeCoverFile(file);
        });
    }
    const coverClear = $("#encodeCoverClear");
    if (coverClear) {
        coverClear.addEventListener("click", ev => {
            ev.stopPropagation();
            encodeCover = null;
            setEncodeCoverError("");
            renderEncodeCover();
        });
    }
    $("#encoderList").addEventListener("click", ev => {
        if (direction !== "encode") return;
        const settings = ev.target.closest("[data-encode-config]");
        if (settings) {
            const index = Number(settings.dataset.encodeConfig);
            const item = encodeShown[index];
            if (!item) return;
            // A result row's settings start from the arguments it was made with; a catalogue
            // row starts from the defaults, so the typed key can still fill the key argument.
            const result = encodeFiltered[index];
            openEncoderConfig(item.op, result ? result.args : null);
            return;
        }
        const pick = ev.target.closest("[data-encode-name]");
        if (pick) {
            openEncoderConfig(pick.dataset.encodeName);
            return;
        }
        const button = ev.target.closest("[data-encode-index]");
        if (!button || !encodeResult) return;
        const row = encodeFiltered[Number(button.dataset.encodeIndex)];
        if (row) selectRow(row);
    });
    $("#decoderSearch").addEventListener("input", () => {
        decoderSearch = $("#decoderSearch").value;
        closeDecoderConfig();
        renderDecoderList();
        renderResult();
    });
    $("#decoderList").addEventListener("click", ev => {
        const button = ev.target.closest("[data-decoder-op]");
        if (!button || direction !== "decode") return;
        openDecoderConfig(button.dataset.decoderOp);
    });
    $("#decoderConfig").addEventListener("submit", ev => {
        ev.preventDefault();
        if (!decoderConfig || running) return;
        const {op, values} = decoderConfig;
        closeDecoderConfig();
        void runManualDecode(op, values);
    });
    $("#decoderConfig").addEventListener("keydown", ev => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        closeDecoderConfig();
        $("#decoderSearch").focus();
    });
    $("#encoderConfig").addEventListener("submit", ev => {
        ev.preventDefault();
        if (!encodeConfig || running) return;
        const {op, values} = encodeConfig;
        if (isStegoHider(op) && !encodeCover) {
            setEncodeCoverError(`${op}: attach a cover carrier before hiding.`);
            return;
        }
        if (isStegoHider(op) && !$("#simpleText").value.trim()) {
            setEncodeCoverError(`${op}: type a payload in the text box before hiding.`);
            return;
        }
        closeEncoderConfig();
        void runManualEncode(op, values);
    });
    $("#encoderConfig").addEventListener("keydown", ev => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        closeEncoderConfig();
        $("#encoderSearch").focus();
    });
    $("#runSelectedBtn").addEventListener("click", ev => {
        if (running) {
            stopRun();
            return;
        }
        keyboardRun = ev.detail === 0;
        startSelectedRun();
    });
    $("#runAllFilesBtn").addEventListener("click", ev => {
        if (running) return;
        keyboardRun = ev.detail === 0;
        startAllRun();
    });
    $("#retryBtn").addEventListener("click", ev => {
        if (running) return;
        keyboardRun = ev.detail === 0;
        if (direction === "decode" && activeTab === "files" && selectedEntry()) startSelectedRun();
        else startTextRun();
    });
    $("#copyAnswer").addEventListener("click", () => void copyCurrent());
    $("#downloadAnswer").addEventListener("click", downloadCurrent);
    const answerFilesEl = $("#answerFiles");
    if (answerFilesEl) {
        answerFilesEl.addEventListener("click", ev => {
            const button = ev.target.closest("[data-answer-binwalk-download]");
            if (!button) return;
            const file = answerBinwalkFiles[Number(button.dataset.answerBinwalkDownload)];
            if (file) downloadBytesFile(file.bytes, file.name);
        });
    }
    $("#answerAsText").addEventListener("click", () => {
        if (!current || !current.answer || !current.answer.tryText) return;
        current.answerText = !current.answerText;
        renderResult();
    });
    $("#openInEditor").addEventListener("click", ev => {
        ev.preventDefault();
        void openInEditor();
    });
    $("#showMore").addEventListener("click", () => {
        if (!current) return;
        current.showMore = true;
        renderResult();
    });
    $("#resultList").addEventListener("click", ev => {
        const button = ev.target.closest("[data-row-index]");
        if (!button || !current) return;
        const row = current.rows[Number(button.dataset.rowIndex)];
        if (row) selectRow(row);
    });
    document.addEventListener("keydown", ev => {
        if (!(ev.ctrlKey || ev.metaKey) || ev.key !== "Enter") return;
        if (running) return;
        if (direction === "encode") {
            if (!$("#runBtn").disabled) {
                ev.preventDefault();
                keyboardRun = true;
                startTextRun();
            }
            return;
        }
        if (activeTab === "text" && !$("#runBtn").disabled) {
            ev.preventDefault();
            keyboardRun = true;
            startTextRun();
        } else if (activeTab === "files" && !$("#runSelectedBtn").disabled) {
            ev.preventDefault();
            keyboardRun = true;
            startSelectedRun();
        }
    });

    setTab("text");
    setDirection(saved ? saved.direction : "decode");
    setDepth(saved ? saved.depth : "quick");
    renderFiles();
    updateFileChrome();
    renderResult();
    renderEncodeList();
    updateRunState();
    hydrating = false;
    void expireCarriers();
    void loadCatalogue();
}

window.addEventListener("DOMContentLoaded", init);
window.addEventListener("pagehide", () => {
    resetAllViewers();
    saveState();
});
})();
