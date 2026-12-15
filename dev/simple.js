/* Simple CipherFlow — page shell, decode and encode ------------------------------
 * The page is a single centred column: text or files in, Magic's answer out. The
 * catalogue, engine and Magic scoring come from the shared magic-core; this file
 * owns the DOM, the run token, the per-input results, the file queue, the encoder
 * list and the answer.
 */
(() => {
"use strict";

const MAX_FILE = 64 * 1024 * 1024;
const LARGE_FILE = 24 * 1024 * 1024;
const SWEEP_BYTES = 4000;
const RENDER_CHARS = 64 * 1024;
const SHOW_FIRST = 10;
const SHOW_MAX = 40;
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
    txt: "text/plain", csv: "text/csv", json: "application/json", xml: "application/xml",
    pdf: "application/pdf", zip: "application/zip", gz: "application/gzip", tar: "application/x-tar"
};

let files = [];
let fileSeq = 0;
let selectedFile = null;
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
    $("#filesKey").disabled = on;
    $("#fileInput").disabled = on;
    $("#dropZone").disabled = on;
    $("#encoderSearch").disabled = on;
    $("#decoderSearch").disabled = on;
    for (const button of $$("[data-depth], [data-direction], [data-tab]")) button.disabled = on;
    renderFiles();
    updateRunState();
    updateTabMarks();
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
    const known = new Set($$(".file-row", list).map(row => row.dataset.fileId));
    list.innerHTML = "";
    for (const entry of files) {
        const selected = entry.id === selectedFile;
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
            <button type="button" class="file-remove" data-remove-id="${entry.id}" aria-label="Remove ${escapeHtml(entry.name)}" title="Remove">×</button>`;
        for (const button of row.querySelectorAll("button")) button.disabled = running;
        list.append(row);
    }
    updateFileChrome();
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
    if (running) return;
    const incoming = [...(list || [])];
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
}

function removeFile(id) {
    if (running) return;
    const index = files.findIndex(entry => entry.id === id);
    if (index < 0) return;
    const [entry] = files.splice(index, 1);
    revokeAnswer(entry.result);
    if (selectedFile === id) {
        const next = files[index] || files[index - 1] || null;
        selectedFile = next ? next.id : null;
    }
    syncCurrent();
    renderFiles();
    renderResult();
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
    if (ascii(bytes, 4, "ftyp")) return "audio/mp4";
    if (ascii(bytes, 0, "%PDF")) return "application/pdf";
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return "application/zip";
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
    if (kind === "image" || kind === "audio") {
        answer.url = URL.createObjectURL(new Blob([data], {type: mime}));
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

function encoderCatalogue() {
    if (!libraryReady || !meta) return [];
    if (!encoderAll) encoderAll = CipherFlowMagic.encoderCandidates({key: ""});
    return encoderAll;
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
    return `<li class="encode-item" style="--i:${Math.min(index, 8)}">
        <button type="button" class="result-row encode-row${selected ? " on" : ""}" data-encode-index="${index}" aria-pressed="${selected}">
            <span class="result-rank">${index + 1}</span>
            <span class="result-main">
                <span class="result-op">${escapeHtml(row.label || row.op)}${args ? `<span class="result-args"> · ${escapeHtml(args)}</span>` : ""}</span>
                <span class="result-preview">${escapeHtml(oneLine(row.text))} · ${length.toLocaleString("en-US")} chars</span>
            </span>
            <span class="result-check" aria-hidden="true">${selected ? "✓" : ""}</span>
        </button>
        ${encodeConfigButton(row, index)}
    </li>`;
}

function encodeStaticHtml(row, index) {
    const args = argSummary(row);
    return `<li class="encode-item" style="--i:${Math.min(index, 8)}">
        <button type="button" class="encode-static" data-encode-name="${escapeHtml(row.op)}" title="Choose the parameters for ${escapeHtml(row.op)}"><span class="result-rank">${index + 1}</span><span class="result-op">${escapeHtml(row.op)}${args ? `<span class="result-args"> · ${escapeHtml(args)}</span>` : ""}</span></button>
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
        : encoderCatalogue().map(item => ({op: item.op, args: item.args, label: item.op, text: "", length: 0}));
    let list;
    if (fresh && query) {
        list = all.filter(row => row.op.toLowerCase().includes(query)).slice(0, ENCODER_MATCH_MAX);
    } else if (fresh) {
        const common = all.filter(row => ENCODER_COMMON.includes(row.op));
        list = (common.length ? common : all).slice(0, ENCODER_COMMON.length);
    } else if (query) {
        list = all.filter(row => row.op.toLowerCase().includes(query)).slice(0, ENCODER_MATCH_MAX);
    } else {
        const names = new Set(all.map(row => row.op));
        list = ENCODER_COMMON.filter(name => names.has(name)).map(name => ({op: name, args: [], label: name, text: "", length: 0}));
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
    return (info?.args || []).some(arg => arg.type !== "label");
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
    media.hidden = true;
    media.replaceChildren();
    binary.hidden = true;
    pre.hidden = true;
    pre.textContent = "";
    $("#answerNote").hidden = true;
    $("#answerNote").textContent = "";
    downloadData = null;
    copyText = "";
    $("#copyAnswer").disabled = true;
    $("#downloadAnswer").disabled = true;
    $("#openInEditor").hidden = true;

    if (row) {
        body.hidden = false;
        $("#answerOp").textContent = row.label || row.op;
        const args = argSummary(row);
        $("#answerArgs").textContent = args ? ` · ${args}` : "";
        $("#answerScore").textContent = encode
            ? `${(row.length || (row.text || "").length).toLocaleString("en-US")} chars`
            : Number.isFinite(Number(row.score)) ? String(Math.round(row.score)) : "";
        $(".answer-track").hidden = encode;
        $("#answerBar").style.width = encode ? "0" : `${Math.min(100, Math.max(0, Math.round(Number(row.score) || 0)))}%`;

        const answer = result.answer;
        let note = "";
        if (answer) {
            if (answer.kind === "image" || answer.kind === "audio") {
                const element = document.createElement(answer.kind === "image" ? "img" : "audio");
                if (answer.kind === "image") {
                    element.alt = `${row.label || row.op} output`;
                } else {
                    element.controls = true;
                }
                element.src = answer.url;
                media.append(element);
                media.hidden = false;
                note = `${formatSize(answer.size)} · ${answer.mime}`;
                downloadData = {bytes: answer.bytes, name: answer.name, mime: answer.mime};
            } else if (answer.binary) {
                $("#answerBinaryName").textContent = answer.name;
                $("#answerBinarySize").textContent = `${formatSize(answer.size)} · ${answer.mime}`;
                binary.hidden = false;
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

        const bridgeTooLarge = Boolean(result.fileInput && result.bytes && result.bytes.length > LARGE_FILE);
        if (bridgeTooLarge) {
            note = note
                ? `${note} · Too large to open in the editor — download it instead.`
                : "Too large to open in the editor — download it instead.";
        }
        $("#answerNote").hidden = !note;
        $("#answerNote").textContent = note;
        $("#copyAnswer").disabled = !copyText;
        $("#copyAnswer").textContent = "Copy";
        $("#downloadAnswer").disabled = !downloadData;
        $("#openInEditor").hidden = !result.settled || Boolean(result.error) || bridgeTooLarge;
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
        ? "Stopped — the answer is the text found so far."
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
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            version: 1,
            text: text.value,
            textKey: keys[0] || "",
            textKeys: keys,
            filesKey: $("#filesKey").value,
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
        values: Array.isArray(row.args) ? row.args.slice() : []
    };
    return {
        app: "CipherFlow",
        version: 1,
        engine: meta?.version || "11.5.0",
        nodes: [input, op],
        edges: [{id: "e1", from: 1, to: 2, toPort: "main", fromPort: "out"}],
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
            if (!entry || !entry.bytes || entry.bytes.length > LARGE_FILE) return;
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
            filesKey: typeof saved.filesKey === "string" ? saved.filesKey : "",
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

function queuePrefix() {
    if (!queue || queue.items.length <= 1 || !queue.current) return "";
    if (queue.current.type === "text") return "Text — ";
    const index = files.findIndex(entry => entry.id === queue.current.entry.id);
    return `File ${Math.max(0, index) + 1} of ${files.length} — `;
}

function stopRun() {
    if (!running) return;
    keyboardRun = false;
    runToken++;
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
        else result.answer = describeAnswer(baked.bytes, baked.files);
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
        key: $("#filesKey").value,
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
    if (!running && current.settled && !current.stopped && !current.stale && !current.error) {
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

function downloadCurrent() {
    if (!downloadData) return;
    const data = downloadData;
    const name = String(data.name || "")
        .split(/[\\/]/).pop()
        .replace(/[<>:"|?*\u0000-\u001f]/g, "-")
        .trim()
        .slice(0, 120) || (data.bytes ? "cipherflow-answer.bin" : "cipherflow-answer.txt");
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

async function loadCatalogue() {
    setLibraryStatus("Loading the library…");
    try {
        const res = await fetch("assets/meta.json");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        meta = await res.json();
        CipherFlowMagic.configure({
            ops: meta.ops,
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
    $("#simplePaletteList").addEventListener("click", ev => {
        const choice = ev.target.closest(".palette-choice");
        if (choice) setPalette(choice.dataset.palette);
    });
    document.addEventListener("pointerdown", ev => {
        if ($("#simpleSettings").hidden) return;
        if (ev.target.closest("#simpleSettings, #simpleSettingsBtn")) return;
        setSettingsOpen(false);
    });
    document.addEventListener("keydown", ev => {
        if (ev.key === "Escape" && !$("#simpleSettings").hidden) {
            setSettingsOpen(false);
            $("#simpleSettingsBtn").focus();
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
    $("#filesKey").addEventListener("input", () => {
        markFilesKeyStale();
        scheduleSave();
    });
    if (saved) {
        text.value = saved.text;
        const keys = saved.textKeys.length ? saved.textKeys : [saved.textKey];
        $("#textKey").value = keys[0] || "";
        for (const key of keys.slice(1)) addTextKey(key);
        $("#filesKey").value = saved.filesKey;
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
    $("#fileList").addEventListener("click", ev => {
        const remove = ev.target.closest("[data-remove-id]");
        if (remove) {
            ev.stopPropagation();
            removeFile(Number(remove.dataset.removeId));
            return;
        }
        const pick = ev.target.closest("[data-pick-id]");
        if (pick) selectFile(Number(pick.dataset.pickId));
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
window.addEventListener("pagehide", saveState);
})();
