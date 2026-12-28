/* CipherFlow Magic core ------------------------------------------------------------
 * The engine and the Magic machinery shared by the editor (index.html) and CipherFlow
 * Simple (Simple/index.html). It is a classic script, not a module, because the editor
 * inlines it and Simple loads it with a plain <script>.
 *
 * Nothing here reads the editor's DOM or globals. The host calls configure() with the
 * operation catalogue and the page's asset base before the first engine starts:
 *
 *     CipherFlowMagic.configure({ops: OPS, assetBase: "assets/"});
 *
 * The node editor in Advanced/ uses "../assets/"; the root Simple page uses "assets/".
 */
(function (global) {
    "use strict";

    const config = {
        ops: null,
        legacy: {},
        legacyAliases: new Map(),
        assetBase: "assets/",
        onEngineStatus: null
    };

    function configure(options = {}) {
        if (options.ops && typeof options.ops === "object") config.ops = options.ops;
        if (options.legacy && typeof options.legacy === "object") {
            config.legacy = options.legacy;
            const aliases = new Map();
            for (const [oldName, leg] of Object.entries(options.legacy)) {
                if (!leg || !leg.op) continue;
                if (!aliases.has(leg.op)) aliases.set(leg.op, []);
                aliases.get(leg.op).push(oldName);
            }
            config.legacyAliases = aliases;
        }
        if (typeof options.assetBase === "string" && options.assetBase) {
            config.assetBase = options.assetBase.endsWith("/") ? options.assetBase : options.assetBase + "/";
        }
        if (typeof options.onEngineStatus === "function") config.onEngineStatus = options.onEngineStatus;
    }

    /* The page ships beside a static assets/ folder: the engine and its per-operation
     * modules are fetched when they are first needed instead of riding inside the
     * document. Same-origin GETs only; nothing here posts anything anywhere. */
    async function fetchText(path, onProgress) {
        let res;
        try {
            res = await fetch(path);
        } catch {
            throw new Error(`Could not fetch ${path} — the site could not be reached.`);
        }
        if (!res.ok) throw new Error(`Could not load ${path} (HTTP ${res.status}).`);
        const total = Number(res.headers.get("content-length")) || 0;
        if (!onProgress || !res.body || !total) return res.text();
        // Content-Length counts the bytes on the wire; a host that compresses the file reports
        // fewer than are decoded, so the fraction is clamped rather than trusted to reach 1.
        const reader = res.body.getReader();
        const parts = [];
        let seen = 0;
        for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            parts.push(value);
            seen += value.length;
            onProgress(Math.min(1, seen / total));
        }
        return new Blob(parts).text();
    }

    // The worker source is the same for every engine and runs to several megabytes. Fetch it
    // once per asset base: the Magic pool starts three more engines from it.
    const workerSources = new Map();
    function workerSource(onProgress) {
        const base = config.assetBase;
        if (workerSources.has(base)) {
            if (onProgress) onProgress(1);
            return workerSources.get(base);
        }
        const task = fetchText(base + "chefworker.js", onProgress).catch(err => {
            workerSources.delete(base);
            throw err;
        });
        workerSources.set(base, task);
        return task;
    }

    // Module text is immutable for a build. Every engine used to fetch each module itself, so
    // four lab workers paid for the same file four times; the first fetch is kept and shared.
    const moduleCaches = new Map();
    function moduleSource(name) {
        const base = config.assetBase;
        let cache = moduleCaches.get(base);
        if (!cache) {
            cache = new Map();
            moduleCaches.set(base, cache);
        }
        if (!cache.has(name)) {
            cache.set(name, fetchText(`${base}modules/${encodeURIComponent(name)}.js`).catch(err => {
                cache.delete(name);
                throw err;
            }));
        }
        return cache.get(name);
    }

    // How much of one start() unpacking the payload accounts for. The rest is the worker
    // compiling it, which reports nothing from inside, so the splash splits its bar this way.
    const UNPACK_SHARE = 0.3;
    // A Magic probe is one long worker bake with progress messages. The sweep has no total time
    // cap any more; this is how long it may go without hearing anything before the worker is
    // treated as wedged.
    const MAGIC_STALL_MS = 120000;

    // Does an engine response actually carry data? `result` is the payload the worker
    // computes for the requested return type; a null/undefined result with no dish value
    // means the bake returned nothing at all (an empty string or zero-length ArrayBuffer
    // is still a real answer and passes this test).
    function bakeHasData(response) {
        if (!response) return false;
        if (response.error) return true;
        if (response.result != null) return true;
        const value = response.dish && response.dish.value;
        return value != null;
    }

    class ChefEngine {
        constructor() {
            this.worker = null;
            this.loaded = false;
            this.loading = null;
            this.chain = Promise.resolve();
            this.pending = null;
            this.seq = 0;
            this.lastError = "";
            this.onStatus = null;
            // 0..1 across one start(), for the splash bar. Pool engines leave it null.
            this.onProgress = null;
            this.moduleWaiters = new Map();
            this.modulesSent = new Set();
            this.modulePromises = new Map();
            this.probeWaiter = null;
            // How many bakes have ever come back with real data. Zero means the engine is
            // still cold, which is the only time an empty pass is treated as a failure.
            this.bakesWithData = 0;
        }

        /* Magic: run a list of candidate operations over one input inside the worker
         * (a single round trip) and hand back their wrapped text results. */
        async probe(input, candidates, options = {}) {
            const previous = this.chain;
            let release;
            this.chain = new Promise(r => release = r);
            await previous.catch(() => {});
            try {
                await this.start();
                return await this._probe(input, candidates, options);
            } finally {
                release();
            }
        }

        _probe(input, candidates, options) {
            return new Promise((resolve, reject) => {
                if (!this.worker) {
                    reject(new Error("The engine is not running."));
                    return;
                }
                const id = ++this.seq;
                // A timeout of 0 means no total cap. The stall timer below is the failure path.
                const timeoutMs = options.timeout === 0 ? 0 : Math.max(5000, options.timeout || 90000);
                const waiter = {
                    id, resolve, reject, timer: 0, stallTimer: 0,
                    total: (candidates || []).length,
                    done: 0,
                    lastOp: "",
                    onProgress: options.onProgress || null
                };
                // A probe cannot be cancelled inside the worker: it is one long bake, and the
                // sweep behind it queues on the same chain. A stall or a spent budget stops the
                // worker rather than leaving it to answer a probe no one is waiting for.
                const fail = message => {
                    if (this.probeWaiter !== waiter) return;
                    this.probeWaiter = null;
                    clearTimeout(waiter.timer);
                    clearTimeout(waiter.stallTimer);
                    const old = this.worker;
                    this.worker = null;
                    this.loaded = false;
                    this.loading = null;
                    this.modulesSent.clear();
                    this.modulePromises.clear();
                    this.moduleWaiters.clear();
                    try { old?.terminate(); } catch { /* already gone */ }
                    this.setStatus("error");
                    reject(new Error(message));
                };
                // Every progress message resets this, so a healthy long sweep is never cut off;
                // only a worker that has gone silent is restarted.
                waiter.armStall = () => {
                    clearTimeout(waiter.stallTimer);
                    waiter.stallTimer = setTimeout(() => {
                        const last = waiter.lastOp ? ` (last operation: ${waiter.lastOp})` : "";
                        fail(`Magic stalled after ${Math.round(MAGIC_STALL_MS / 1000)}s without progress${last}. The engine was restarted.`);
                    }, MAGIC_STALL_MS);
                };
                if (timeoutMs) waiter.timer = setTimeout(() => {
                    const last = waiter.lastOp ? ` (last operation: ${waiter.lastOp})` : "";
                    fail(`Magic timed out after ${Math.round(timeoutMs / 1000)}s${last}. The engine was restarted.`);
                }, timeoutMs);
                waiter.armStall();
                this.probeWaiter = waiter;
                try {
                    this.worker.postMessage({action: "cipherflowProbe", data: {id, input, candidates, started: Date.now()}});
                } catch (err) {
                    clearTimeout(waiter.timer);
                    clearTimeout(waiter.stallTimer);
                    this.probeWaiter = null;
                    reject(err);
                }
            });
        }

        async start() {
            if (this.loaded && this.worker) return;
            if (this.loading) return this.loading;
            this.loading = (async () => {
                this.setStatus("loading", "Loading the engine…");
                this.report(0);
                const source = await this.source(f => this.report(f * UNPACK_SHARE));
                this.setStatus("loading", "Starting the local engine…");
                this.report(UNPACK_SHARE);
                const url = URL.createObjectURL(new Blob([source + "\n//# sourceURL=cipherflow-chef-worker.js"], {type: "text/javascript"}));
                let worker;
                try {
                    worker = new Worker(url);
                } finally {
                    URL.revokeObjectURL(url);
                }
                this.worker = worker;
                await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error("The CyberChef worker did not start.")), 20000);
                    const onReady = e => {
                        if (e.data?.action === "workerLoaded") {
                            clearTimeout(timer);
                            worker.removeEventListener("message", onReady);
                            resolve();
                        }
                    };
                    worker.addEventListener("message", onReady);
                    worker.addEventListener("error", ev => {
                        clearTimeout(timer);
                        const msg = ev.message || "The engine failed to start.";
                        reject(new Error(msg));
                    }, {once: true});
                });
                this.attach();
                worker.postMessage({action: "docURL", data: location.href.split(/[#?]/)[0]});
                // An operation refusing its arguments is an ordinary outcome here, not a crash:
                // the node carries the message. CyberChef's Recipe still reports every one of
                // them through loglevel at error level, and a worker's console is the page's
                // console, so a lab sweep or a Magic run painted hundreds of red lines for
                // failures the app had already shown. Nothing reads the worker log, and the
                // engine's real failures still arrive as bakeError or as a worker error event.
                worker.postMessage({action: "setLogLevel", data: "silent"});
                this.modulesSent.clear();
                this.modulePromises.clear();
                // A restarted worker is cold again.
                this.bakesWithData = 0;
                this.loaded = true;
                this.setStatus("ready");
                this.report(1);
            })().catch(err => {
                this.lastError = err.message || String(err);
                this.setStatus("error");
                throw err;
            });
            try {
                await this.loading;
            } finally {
                this.loading = null;
            }
        }

        setStatus(status, detail) {
            if (this.onStatus) this.onStatus(status, detail);
        }

        report(fraction) {
            if (this.onProgress) this.onProgress(Math.max(0, Math.min(1, fraction)));
        }

        async source(onProgress) {
            return workerSource(onProgress);
        }

        // Turn this engine off for good. Only the Magic pool uses it: the primary engine is
        // restarted by the ordinary timeout path instead.
        stop() {
            if (this.worker) {
                try { this.worker.terminate(); } catch { /* already gone */ }
            }
            this.worker = null;
            this.loaded = false;
            this.loading = null;
            this.modulesSent.clear();
            this.modulePromises.clear();
            for (const waiter of this.moduleWaiters.values()) {
                clearTimeout(waiter.timer);
                waiter.reject(new Error("The engine was stopped."));
            }
            this.moduleWaiters.clear();
            if (this.probeWaiter) {
                clearTimeout(this.probeWaiter.timer);
                const waiter = this.probeWaiter;
                this.probeWaiter = null;
                waiter.reject(new Error("The engine was stopped."));
            }
            if (this.pending) {
                clearTimeout(this.pending.timer);
                const pending = this.pending;
                this.pending = null;
                pending.reject(new Error("The engine was stopped."));
            }
            this.bakesWithData = 0;
        }

        // Stop a running Magic sweep now. The worker cannot cancel inside one probe, so the
        // only immediate escape is to terminate it; the caller gets a marked error and keeps
        // whatever rows were already reported. The engine restarts lazily on the next probe.
        cancelProbe() {
            const waiter = this.probeWaiter;
            this.probeWaiter = null;
            try { this.stop(); } catch { /* already gone */ }
            if (!waiter) return;
            clearTimeout(waiter.timer);
            clearTimeout(waiter.stallTimer);
            const error = new Error("The Magic sweep was stopped.");
            error.cancelled = true;
            waiter.reject(error);
        }

        async ensureModules(recipeConfig) {
            const needed = new Set();
            const ops = config.ops || {};
            for (const step of recipeConfig || []) {
                const info = ops[step.op];
                const mod = info?.module;
                if (mod && mod !== "Default") needed.add(mod);
                for (const extra of info?.requires || []) {
                    if (extra && extra !== "Default") needed.add(extra);
                }
            }
            for (const name of needed) {
                if (this.modulesSent.has(name)) continue;
                await this.sendModule(name);
            }
        }

        async sendModule(name) {
            if (this.modulesSent.has(name)) return;
            if (this.modulePromises.has(name)) return this.modulePromises.get(name);
            let task;
            task = (async () => {
                await this.start();
                let source;
                try {
                    source = await moduleSource(name);
                } catch (err) {
                    throw new Error(`The ${name} module could not be loaded: ${err.message || err}`);
                }
                if (!this.worker) throw new Error("The engine was stopped.");
                await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => {
                        this.moduleWaiters.delete(name);
                        reject(new Error(`The ${name} module did not load.`));
                    }, 25000);
                    this.moduleWaiters.set(name, {resolve, reject, timer});
                    this.worker.postMessage({action: "cipherflowModule", name, source});
                });
                this.modulesSent.add(name);
            })().catch(err => {
                if (this.modulePromises.get(name) === task) this.modulePromises.delete(name);
                throw err;
            });
            this.modulePromises.set(name, task);
            return task;
        }

        attach() {
            const worker = this.worker;
            worker.onmessage = ev => {
                const msg = ev.data || {};
                if (msg.action === "cipherflowModuleLoaded") {
                    const waiter = this.moduleWaiters.get(msg.name);
                    if (waiter) {
                        clearTimeout(waiter.timer);
                        this.moduleWaiters.delete(msg.name);
                        waiter.resolve();
                    }
                    return;
                }
                if (msg.action === "cipherflowModuleError") {
                    const waiter = this.moduleWaiters.get(msg.name);
                    if (waiter) {
                        clearTimeout(waiter.timer);
                        this.moduleWaiters.delete(msg.name);
                        waiter.reject(new Error(msg.message || "Module failed to load"));
                    }
                    return;
                }
                if (msg.action === "bakeComplete" || msg.action === "bakeError" || msg.action === "dishReturned") {
                    const id = msg.data?.id;
                    if (!id || !this.pending || this.pending.id !== id) return;
                    const pending = this.pending;
                    this.pending = null;
                    clearTimeout(pending.timer);
                    if (msg.action === "bakeError") {
                        pending.reject(new Error(String(msg.data?.error || "Operation failed")));
                    } else {
                        pending.resolve(msg.data);
                    }
                    return;
                }
                if (msg.action === "cipherflowProbeProgress") {
                    const waiter = this.probeWaiter;
                    if (!waiter || (msg.data && msg.data.id !== waiter.id)) return;
                    waiter.done = Number(msg.data.done) || 0;
                    waiter.lastOp = String(msg.data.op || waiter.lastOp);
                    if (waiter.armStall) waiter.armStall();
                    if (waiter.onProgress) {
                        // A reporter belongs to the caller; it must not break the probe. A row
                        // rides along once the previous candidate has finished, so the card can
                        // show a ranking while the sweep is still running.
                        try { waiter.onProgress({done: waiter.done, total: waiter.total, op: waiter.lastOp, row: msg.data.row || null}); } catch {}
                    }
                    return;
                }
                if (msg.action === "cipherflowProbeDone") {
                    const waiter = this.probeWaiter;
                    if (!waiter || (msg.data && msg.data.id !== waiter.id)) return;
                    this.probeWaiter = null;
                    clearTimeout(waiter.timer);
                    clearTimeout(waiter.stallTimer);
                    waiter.resolve(msg.data || {results: []});
                }
            };
            worker.onerror = ev => {
                const message = ev.message || "The CyberChef worker crashed.";
                this.lastError = message;
                this.loaded = false;
                if (this.pending) {
                    const p = this.pending;
                    this.pending = null;
                    clearTimeout(p.timer);
                    p.reject(new Error(message));
                }
                try { worker.terminate(); } catch {}
                if (this.worker === worker) this.worker = null;
                this.setStatus("error");
            };
            worker.onmessageerror = () => {
                if (this.pending) {
                    const p = this.pending;
                    this.pending = null;
                    clearTimeout(p.timer);
                    p.reject(new Error("The engine returned an unreadable message."));
                }
            };
        }

        async bake(recipeConfig, input, options = {}) {
            const previous = this.chain;
            let release;
            this.chain = new Promise(r => release = r);
            await previous.catch(() => {});
            try {
                await this.start();
                await this.ensureModules(recipeConfig);
                let response = await this._bake(recipeConfig, input, options);
                // A bake that carries neither a dish value nor a result has not really
                // answered: the very first pass on a freshly started worker can come back
                // like that. An empty answer is not a result, so ask again before the
                // caller turns it into a silent empty output.
                for (let attempt = 0; attempt < 2 && !bakeHasData(response); attempt++) {
                    await new Promise(r => setTimeout(r, 40));
                    response = await this._bake(recipeConfig, input, options);
                }
                if (bakeHasData(response)) this.bakesWithData++;
                return response;
            } finally {
                release();
            }
        }

        _bake(recipeConfig, input, options) {
            return new Promise((resolve, reject) => {
                if (!this.worker) {
                    reject(new Error("The engine is not running."));
                    return;
                }
                const id = ++this.seq;
                const timeoutMs = Math.max(1000, options.timeout || 30000);
                const timer = setTimeout(() => {
                    if (this.pending?.id === id) this.pending = null;
                    const old = this.worker;
                    this.worker = null;
                    this.loaded = false;
                    try { old?.terminate(); } catch {}
                    this.setStatus("error");
                    reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s. The engine was restarted.`));
                }, timeoutMs);
                this.pending = {id, resolve, reject, timer};
                const msg = {
                    action: "bake",
                    data: {
                        input,
                        recipeConfig,
                        options: {returnType: options.returnType || "ArrayBuffer"},
                        id,
                        bakeId: id,
                        inputNum: -1
                    }
                };
                try {
                    this.worker.postMessage(msg);
                } catch (err) {
                    clearTimeout(timer);
                    this.pending = null;
                    reject(err);
                }
            });
        }

        bakeOp(op, args, input, options = {}) {
            return this.bake([{op, args}], input, options);
        }

        bakeRecipe(recipe, input, options = {}) {
            return this.bake(recipe, input, options);
        }

        loadedModules() {
            return new Set(["Default", ...this.modulesSent]);
        }
    }

    /* ---------------------------------------------------------------- Magic core */
    // The catalogue is injected at configure() time, so the planners can run on either page.
    function ops() {
        return config.ops || {};
    }
    // The planners ask which modules the editor has loaded when the scope is "Loaded modules
    // only". The primary engine is the one createEngine() made; pool engines do not replace it.
    function loadedModuleSet() {
        return config.primaryEngine ? config.primaryEngine.loadedModules() : new Set(["Default"]);
    }
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
    const magicDecoder = new TextDecoder("utf-8", {fatal: false});
    function utf8(bytes) {
        return magicDecoder.decode(bytes);
    }
    // Magic only uses the first 4,000 UTF-16 units of its input as text. A UTF-8 sequence is
    // at most 4 bytes and a replaced bad byte gives 1 unit per byte, so 16,000 bytes always
    // hold those 4,000 units; decoding only that prefix keeps a large file from becoming a
    // huge string on every sweep.
    const MAGIC_INPUT_PREFIX_BYTES = 16000;
    function magicInputText(input) {
        const bytes = input instanceof Uint8Array
            ? input
            : input instanceof ArrayBuffer
                ? new Uint8Array(input)
                : ArrayBuffer.isView(input)
                    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
                    : new Uint8Array(0);
        const view = bytes.length > MAGIC_INPUT_PREFIX_BYTES ? bytes.subarray(0, MAGIC_INPUT_PREFIX_BYTES) : bytes;
        return utf8(view).slice(0, 4000);
    }

    /* ================================================================ Magic
     * Magic runs every operation in the library over one input, scores each result for
     * how much it looks like real, useful output, and hands back the best few. The
     * probing happens inside the engine worker (one message for hundreds of bakes);
     * scoring and ranking happen here, where the heuristics are easy to follow.
     */

    // Operations that are slow, random, time dependent or need the network. They are
    // skipped unless the node asks for them, so a Magic sweep stays interactive.
    const MAGIC_SKIP = new Set([
        "HTTP request", "DNS over HTTPS", "Sleep", "Get Time", "Generate UUID",
        "Generate RSA Key Pair", "Generate ECDSA Key Pair", "Generate PGP Key Pair",
        "Pseudo-Random Prime Generator", "Pseudo-Random Integer Generator", "Pseudo-Random Number Generator",
        "Bcrypt", "Bcrypt compare", "Scrypt", "Argon2", "RSA Sign", "RSA Verify",
        "Bombe", "Colossus", "Multiple Bombe", "Optical Character Recognition",
        "Yara Rules", "Detect File Type", "Extract Files", "Scan for Embedded Files",
        "Magic"
    ]);

    // Catalogue entries that are useful as nodes but never as Magic rows: Syntax highlighter
    // only re-presents the input as markup; ROT47 Brute Force and Numberwang label or tabulate
    // it; Convert to NATO alphabet and To HTML Entity spell it out; Generate Lorem Ipsum invents
    // text; From UNIX Timestamp, Convert data units and CSV to JSON only restate or tabulate the
    // input; DNS over HTTPS needs a network lookup, and a slow or blocked resolver can hold up
    // the whole sweep. They stay out of the sweep even though every other operation runs.
    // DNS over HTTPS is also in MAGIC_SKIP, but this is the list that keeps Include slow
    // operations from bringing it back.
    const MAGIC_SWEEP_EXCLUDE = new Set([
        // A raw deflate stream has no header or checksum, so arbitrary text can inflate into an
        // unbounded buffer. On the 24-byte hex input this one never returned inside the probe's
        // 120 s budget and cost a sweep 331 of its 666 candidates; a decoder that can consume the
        // whole sweep is not safe to offer as a guess, even with Include slow operations on.
        "Raw Inflate",
        "Syntax highlighter",
        "ROT47 Brute Force",
        "Convert to NATO alphabet",
        "To HTML Entity",
        "Generate Lorem Ipsum",
        "Numberwang",
        "From UNIX Timestamp",
        "Convert data units",
        "CSV to JSON",
        // CyberChef's own parameter-validation fixture. Its success path prints the argument
        // table and its failure path prints "Non Empty Toggle String cannot be empty"; neither
        // is ever a decode, and the failure line reads like prose to the scorer.
        "Automated Validation Test Op",
        // The Bombe family needs a crib, rotor wiring and a plugboard that Magic has no fields
        // for. Its default run only returns validation text ("Crib cannot be empty", "Rotor
        // wiring must be 26 unique upper-case letters"), which the scorer can mistake for prose.
        "Bombe",
        "Multiple Bombe",
        "Colossus",
        "DNS over HTTPS"
    ]);

    // Operations whose output changes between runs: random generators, key generation, random
    // salts and IVs, the clock and shuffles. A probe can surface a lucky-looking result that
    // cannot be reproduced, so they are never swept, whatever the slow-operations toggle says.
    const MAGIC_NONDETERMINISTIC = new Set([
        "Bcrypt", "Fernet Encrypt", "Generate ECDSA Key Pair", "Generate PGP Key Pair",
        "Generate RSA Key Pair", "Generate TOTP", "Generate UUID", "Get Time",
        "Homophonic Substitution Encode", "Pseudo-Random Integer Generator",
        "Pseudo-Random Number Generator", "Pseudo-Random Prime Generator",
        "Randomize Colour Palette", "Shuffle", "XKCD Random Number"
    ]);

    // Checksum operations reduce the input to a short fingerprint, so a sweep has nothing to
    // read back and only gains a row of hex noise. They are never swept.
    const MAGIC_CHECKSUM = new Set([
        "Adler-32 Checksum", "CRC Checksum", "Fletcher-8 Checksum", "Fletcher-16 Checksum",
        "Fletcher-32 Checksum", "Fletcher-64 Checksum", "Generate all checksums",
        "Luhn Checksum", "TCP/IP Checksum", "XOR Checksum"
    ]);

    function magicSweepExcluded(name) {
        return magicSetHas(MAGIC_SWEEP_EXCLUDE, name) || magicSetHas(MAGIC_NONDETERMINISTIC, name) || magicSetHas(MAGIC_CHECKSUM, name);
    }

    // Operations that only describe or draw their input rather than transform it. Only the
    // encoder reference sweep still leaves these out.
    const MAGIC_NOISE = new Set([
        "Entropy", "Index of Coincidence", "Frequency distribution", "Scatter chart",
        "Hex Density chart", "Numberwang", "Show Base64 offsets", "Hamming Distance",
        "Convert speed", "Detect File Type", "Scan for Embedded Files", "Render Image",
        // Every casing, spelling and accent of the input: 2^n entries, so a 60-character input
        // is a 24-second wait inside the worker and a wall of near-duplicates after it.
        "Get All Casings",
        "Play Media", "Syntax highlighter", "Generate Lorem Ipsum", "Generate HOTP",
        "Generate TOTP", "Generate UUID", "Generate Image",     "Generate QR Code", "Generate Barcode", "Render Markdown", "Magic",
        // Every subset of the input is 2^n entries. On an 8 KB WAV whose bytes split into ~30
        // tokens this exhausted the renderer before the probe could even time out, taking the
        // whole page (and any stego result beside it) with it.
        "Power Set"
    ]);

    const MAGIC_COMMON_WORDS = new Set("the and for you that with this from have not are was but all can her his one our out day get has him its new now old see two way who did let put say she too use man men world time year people days thing part place work week case point number group problem fact attack dawn secret code cipher hello world test flag message data key text meet bridge midnight eagle lands land north south east west left right door open close under over inside outside house room water fire earth air light dark night morning evening today tomorrow yesterday friend friends family mother father sister brother home school money food pizza burger soda game play read write speak listen start stop begin end first last next many much more most some any every each other another same different good bad great small large long short high low young early late real sure free full able best better please thanks thank sorry yes answer question story book page word words letter letters name names place places city town country road street river mountain sea boat ship train car plane walk run jump sit stand sleep wake eat drink buy sell give take find think know want need like love hate help show tell ask call wait try turn keep hold bring look feel seem leave move live believe hope wish plan idea team order line list side top bottom front back hour minute second week month year always never often sometimes maybe perhaps really very quite just only even also still yet about above across after against along among around before behind below beside between beyond during except inside into near since through toward under until upon within without would could should might must shall will may does did done being been having had has".split(/\s+/));

    // Everyday English beyond the list above, in blocks so it stays readable. Scoring only asks
    // whether a word is in the set, so a word repeated above costs nothing.
    const MAGIC_MORE_WORDS = [
        "about above across act add after again against age ago agree air allow almost alone along already although always among amount another anyone anything appear apply area argue army around arrive art article ask away baby back bad bag ball bank bar base beat beautiful become bed before behind believe below beyond bill bit black blood blue board body born both box boy break bring brother build burn business cafe call camera capital card care carry catch cause cell center century certain chair chance change charge child choice choose church city civil claim class clear close coach cold college color come common company compare computer concern condition conference consider consumer contain continue cost country couple course court cover create crime culture cup current customer cut dark",
        "daughter dead deal death debate decade decide decision deep defense degree describe design despite detail determine develop difference difficult dinner direction director discover discuss disease doctor dog down draw dream drive drop drug during early east easy eat economic edge education editor effect effort eight either election else employee energy enjoy enough enter entire environment especially establish evening event ever everyone everything evidence exactly example experience explain eye face fact factor fail fall family far fast father fear federal feeling few field fight figure fill film final finally financial find fine finger finish fire firm fish five floor fly focus follow food foot force foreign forget form former forward four free friend front full fund future",
        "game garden general generation girl give glass goal good government great green ground grow growth guess gun guy hair half hand hang happen happy hard head health hear heart heat heavy help herself high himself history hit hold home hope hospital hot hotel hour house however huge human hundred husband idea identify image imagine impact important improve include increase indeed individual industry information inside instead institution interest international interview investment involve issue itself job join keep kid kill kind kitchen know knowledge land language large last late later laugh law lawyer lead leader learn least leave leg legal less letter level lie life light likely line little live local long lose loss love low machine main maintain major manage manager many market material matter maybe mean measure media medical meeting member memory mention method middle might million mind minute miss mission model modern moment money month morning mother mouth move movement movie much music myself",
        "name nation national natural nature near nearly necessary need network never news newspaper next nice night nine node none north note nothing notice number occur offer office officer official often once only open operation opportunity option order organization other outside owner page pain painting paper parent part particular partner party pass past patience patient pattern pay peace people perfect perform perhaps period person personal phone physical pick picture piece place plan plant play player point police policy political poor popular population position possible power practice prepare present president pressure pretty prevent price private probably problem process produce product program project property protect prove provide public pull purpose push put quality question quickly quite race radio raise range rate rather reach ready real reality realize reason receive recent recently recognize record reduce reflect region relate relationship religious remain remember remove report represent require research resource respond response rest result return reveal rich right rise risk road rock role room rule safe same save scene school science score sea season seat second section security seek seem sell send senior sense series serious serve service set seven several shake share she shoot short shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin small smile social society soldier somebody someone something sometimes son song soon sort sound source south space speak special specific speech spend sport spring staff stage stand standard star start state statement station stay step still stock stop store story strategy street strong structure student study stuff style subject success such suddenly suffer suggest summer support sure surface system",
        "table take talk task tax teach teacher team technology television tell ten tend term test than thank themselves theory there these they thing think third those though thought thousand threat three through throughout throw thus time today together tonight too top total tough toward town trade traditional training travel treat treatment tree trial trip trouble true truth try turn two type under understand unit until upon us usually value various very victim view violence visit voice vote wait walk wall want war watch water way weapon wear week weight well west whatever when where whether which while white whole whom whose why wide wife win wind window wish within without woman wonder word work worker world worry would write writer wrong yard year yes yet young yourself",
        "quick brown fox jumps lazy cat hat bat rat sat ran sun moon sky bird leaf leaves grass hill river ocean stone gold silver copper iron steel sword shield castle king queen prince princess magic spell witch wizard dragon knight horse lock hidden find search look secret message cipher attack dawn midnight eagle lands bridge meet enemy battle fight peace love hate fear hope relax dream night light fire earth air storm rain snow cloud",
        "password passphrase hunter admin administrator login logout account access granted denied allowed forbidden permission privileges root sudo terminal command script payload exploit vulnerability secure insecure encryption decryption encrypted decrypted ciphertext plaintext hash salt digest signature certificate token session cookie server client database query table column record field value buffer overflow stack heap memory pointer address register kernel process thread socket packet protocol header footer checksum verify verified correct incorrect true false hidden visible reveal answer question solve solved puzzle challenge score vault safe code combination unlocked locked sealed welcome goodbye congratulations success failure warning alert notice info debug trace clue hint riddle mystery treasure map compass treasure hunt"
    ].join(" ").split(/\s+/);
    for (const word of MAGIC_MORE_WORDS) MAGIC_COMMON_WORDS.add(word);
    // Everyday English beyond the hand-curated blocks above: the English 35 level of
    // SCOWL (Spell Checker Oriented Word Lists) 2020.12.07, with the American and British
    // spelling lists merged and filtered to plain lowercase words. This is the common
    // dictionary band, not the 219,000-word full list: rare, archaic and dialect spellings
    // would make a lucky scramble read as English without helping a real decode. See
    // LICENSES/SCOWL.txt and NOTICE for the licence.
    const MAGIC_SCOWL_WORDS = `
        aardvark aback abacus abacuses abandon abandoned abandoning abandonment abandons abate abated
        abates abating abbey abbeys abbot abbots abbreviate abbreviated abbreviates abbreviating
        abbreviation abbreviations abdicate abdicated abdicates abdicating abdication abdications
        abdomen abdomens abdominal abduct abducted abducting abducts aberration aberrations abet abets
        abetted abetting abhor abhorred abhorrence abhorrent abhorring abhors abide abides abiding
        abilities ability abject ablaze able abler ablest ably abnormal abnormalities abnormality
        abnormally aboard abode abodes abolish abolished abolishes abolishing abolition abominable
        abomination aboriginal aborigine aborigines abort aborted aborting abortion abortions abortive
        aborts abound abounded abounding abounds about above aboveboard abrasive abrasives abreast
        abridge abridged abridges abridging abroad abrupt abrupter abruptest abruptly abscess abscessed
        abscesses abscessing abscond absconded absconding absconds absence absences absent absented
        absentee absentees absenting absents absolute absolutely absolutes absolutest absolve absolved
        absolves absolving absorb absorbed absorbent absorbents absorbing absorbs absorption abstain
        abstained abstaining abstains abstention abstentions abstinence abstract abstracted abstracting
        abstraction abstractions abstracts abstruse absurd absurder absurdest absurdities absurdity
        absurdly abundance abundances abundant abundantly abuse abused abuser abusers abuses abusing
        abusive abysmal abyss abysses academic academically academics academies academy accede acceded
        accedes acceding accelerate accelerated accelerates accelerating acceleration accelerations
        accelerator accelerators accent accented accenting accents accentuate accentuated accentuates
        accentuating accept acceptability acceptable acceptably acceptance acceptances accepted
        accepting accepts access accessed accesses accessibility accessible accessing accessories
        accessory accident accidental accidentally accidentals accidents acclaim acclaimed acclaiming
        acclaims acclimate acclimated acclimates acclimating acclimatise acclimatised acclimatises
        acclimatising acclimatize acclimatized acclimatizes acclimatizing accolade accolades accommodate
        accommodated accommodates accommodating accommodation accommodations accompanied accompanies
        accompaniment accompaniments accompanist accompanists accompany accompanying accomplice
        accomplices accomplish accomplished accomplishes accomplishing accomplishment accomplishments
        accord accordance accorded according accordingly accordion accordions accords accost accosted
        accosting accosts account accountability accountable accountancy accountant accountants
        accounted accounting accounts accredit accredited accrediting accredits accrue accrued accrues
        accruing accumulate accumulated accumulates accumulating accumulation accumulations accuracy
        accurate accurately accusation accusations accuse accused accuser accusers accuses accusing
        accustom accustomed accustoming accustoms ace aced aces ache ached aches achievable achieve
        achieved achievement achievements achieves achieving aching acid acidity acids acing acknowledge
        acknowledged acknowledgement acknowledgements acknowledges acknowledging acknowledgment
        acknowledgments acne acorn acorns acoustic acoustics acquaint acquaintance acquaintances
        acquainted acquainting acquaints acquiesce acquiesced acquiescence acquiesces acquiescing
        acquire acquired acquires acquiring acquisition acquisitions acquit acquits acquittal acquittals
        acquitted acquitting acre acreage acreages acres acrid acrider acridest acrimonious acrimony
        acrobat acrobatic acrobatics acrobats acronym acronyms across acrylic acrylics act acted acting
        action actions activate activated activates activating active actively actives activist
        activists activities activity actor actors actress actresses acts actual actualities actuality
        actually actuary acumen acupuncture acute acutely acuter acutes acutest adage adages adamant
        adapt adaptable adaptation adaptations adapted adapter adapting adaptive adaptor adapts add
        added addendum addict addicted addicting addiction addictions addictive addicts adding addition
        additional additionally additions additive additives address addressed addressee addressees
        addresses addressing adds adept adepts adequate adequately adhere adhered adherence adherent
        adherents adheres adhering adhesion adhesive adhesives adjacent adjective adjectives adjoin
        adjoined adjoining adjoins adjourn adjourned adjourning adjournment adjournments adjourns
        adjunct adjuncts adjust adjustable adjusted adjusting adjustment adjustments adjusts administer
        administered administering administers administration administrations administrative
        administrator administrators admirable admirably admiral admirals admiration admire admired
        admirer admirers admires admiring admissible admission admissions admit admits admittance
        admitted admittedly admitting admonish admonished admonishes admonishing admonition admonitions
        ado adobe adobes adolescence adolescences adolescent adolescents adopt adopted adopting adoption
        adoptions adopts adorable adoration adore adored adores adoring adorn adorned adorning adornment
        adornments adorns adrift adroit adroitly ads adulation adult adulterate adulterated adulterates
        adulterating adulteration adulteries adultery adulthood adults advance advanced advancement
        advancements advances advancing advantage advantaged advantageous advantages advantaging advent
        adventure adventured adventurer adventurers adventures adventuring adventurous adverb adverbial
        adverbials adverbs adversaries adversary adverse adversely adverser adversest adversities
        adversity advert advertise advertised advertisement advertisements advertiser advertisers
        advertises advertising adverts advice advisable advise advised adviser advisers advises advising
        advisor advisories advisors advisory advocate advocated advocates advocating aeon aeons aerial
        aerials aerodynamic aerodynamics aeroplane aeroplanes aerosol aerosols aerospace aesthetic
        aesthetically afar affable affably affair affairs affect affectation affectations affected
        affecting affection affectionate affectionately affections affects affidavit affidavits
        affiliate affiliated affiliates affiliating affiliation affiliations affinities affinity affirm
        affirmation affirmations affirmative affirmatives affirmed affirming affirms affix affixed
        affixes affixing afflict afflicted afflicting affliction afflictions afflicts affluence affluent
        afford affordable afforded affording affords affront affronted affronting affronts afield aflame
        afloat afoot aforementioned aforesaid afraid afresh african africans after aftereffect
        aftereffects afterlife afterlives aftermath aftermaths afternoon afternoons afterthought
        afterthoughts afterward afterwards again against age aged ageing agencies agency agenda agendas
        agent agents ages aggravate aggravated aggravates aggravating aggravation aggravations aggregate
        aggregated aggregates aggregating aggression aggressive aggressively aggressiveness aggressor
        aggressors aghast agile agility aging agitate agitated agitates agitating agitation agitations
        agitator agitators aglow agnostic agnosticism agnostics ago agonies agonise agonised agonises
        agonising agonize agonized agonizes agonizing agony agree agreeable agreeably agreed agreeing
        agreement agreements agrees agricultural agriculture aground ahead ahoy aid aide aided aides
        aiding aids ail ailed ailing ailment ailments ails aim aimed aiming aimless aimlessly aims air
        airborne aircraft aired airfield airfields airier airiest airing airline airliner airliners
        airlines airmail airmailed airmailing airmails airplane airplanes airport airports airs airstrip
        airstrips airtight airy aisle aisles ajar akin alarm alarmed alarming alarmingly alarmist
        alarmists alarms alas albeit albino albinos album albums alcohol alcoholic alcoholics alcoholism
        alcohols alcove alcoves ale alert alerted alerting alerts ales alga algae algebra algebraic
        algorithm algorithms alias aliased aliases aliasing alibi alibied alibiing alibis alien alienate
        alienated alienates alienating alienation aliened aliening aliens alight alighted alighting
        alights align aligned aligning alignment alignments aligns alike alimony alive alkali alkalies
        alkaline all allah allay allayed allaying allays allegation allegations allege alleged allegedly
        alleges allegiance allegiances alleging allegorical allegories allegory allergic allergies
        allergy alleviate alleviated alleviates alleviating alley alleys alliance alliances allied
        allies alligator alligators allocate allocated allocates allocating allocation allocations allot
        allotment allotments allots allotted allotting allow allowable allowance allowances allowed
        allowing allows alloy alloyed alloying alloys allude alluded alludes alluding allure allured
        allures alluring allusion allusions ally allying almanac almanacs almighty almond almonds almost
        alms aloft alone along alongside aloof aloud alpha alphabet alphabetic alphabetical
        alphabetically alphabets alphanumeric already also altar altars alter alterable alteration
        alterations altered altering alternate alternated alternately alternates alternating alternation
        alternative alternatively alternatives alternator alters although altitude altitudes alto
        altogether altos altruism altruistic aluminium aluminum always amalgamate amalgamated
        amalgamates amalgamating amalgamation amalgamations amass amassed amasses amassing amateur
        amateurish amateurs amaze amazed amazement amazes amazing amazingly ambassador ambassadors amber
        ambiance ambiances ambidextrous ambience ambiences ambient ambiguities ambiguity ambiguous
        ambiguously ambition ambitions ambitious ambitiously ambivalence ambivalent amble ambled ambles
        ambling ambulance ambulances ambush ambushed ambushes ambushing amen amenable amend amended
        amending amendment amendments amends amenities amenity american americanism americanisms
        americans amethyst amethysts amiable amiably amicable amicably amid amidst amiss ammonia
        ammunition amnesia amnestied amnesties amnesty amnestying amoeba amoebae amoebas amok among
        amongst amoral amorous amorphous amount amounted amounting amounts amp ampere amperes ampersand
        ampersands amphetamine amphetamines amphibian amphibians amphibious amphitheater amphitheaters
        amphitheatre amphitheatres ample ampler amplest amplification amplifications amplified amplifier
        amplifiers amplifies amplify amplifying amplitude amply amps amputate amputated amputates
        amputating amputation amputations amulet amulets amuse amused amusement amusements amuses
        amusing amusingly anachronism anachronisms anaemia anaemic anaesthesia anaesthetic anaesthetics
        anagram anal analgesic analgesics analog analogies analogous analogue analogy analyse analysed
        analyser analyses analysing analysis analyst analysts analytic analytical analyze analyzed
        analyzer analyzes analyzing anarchic anarchism anarchist anarchists anarchy anathema anatomical
        anatomies anatomy ancestor ancestors ancestral ancestries ancestry anchor anchorage anchorages
        anchored anchoring anchors anchovies anchovy ancient ancienter ancientest ancients and android
        androids anecdote anecdotes anemia anemic anesthesia anesthetic anesthetics anew angel angelic
        angels anger angered angering angers angle angled angler anglers angles angling angrier angriest
        angrily angry angst anguish anguished anguishes anguishing angular animal animals animate
        animated animates animating animation animations animosities animosity ankle ankles annals annex
        annexation annexations annexed annexes annexing annihilate annihilated annihilates annihilating
        annihilation anniversaries anniversary annotate annotated annotates annotating annotation
        annotations announce announced announcement announcements announcer announcers announces
        announcing annoy annoyance annoyances annoyed annoying annoyingly annoys annual annually annuals
        annuities annuity annul annulled annulling annulment annulments annuls anoint anointed anointing
        anoints anomalies anomalous anomaly anon anonymity anonymous anonymously anorak anoraks another
        answer answerable answered answering answers ant antagonise antagonised antagonises antagonising
        antagonism antagonisms antagonist antagonistic antagonists antagonize antagonized antagonizes
        antagonizing anteater anteaters antelope antelopes antenna antennae antennas anthem anthems
        anthill anthills anthologies anthology anthrax anthropological anthropologist anthropologists
        anthropology antibiotic antibiotics antibodies antibody antic anticipate anticipated anticipates
        anticipating anticipation anticipations anticlimax anticlimaxes antics antidote antidotes
        antifreeze antipathies antipathy antiquate antiquated antiquates antiquating antique antiqued
        antiques antiquing antiquities antiquity antiseptic antiseptics antisocial antitheses antithesis
        antler antlers antonym antonyms ants anus anuses anvil anvils anxieties anxiety anxious
        anxiously any anybodies anybody anyhow anyone anyplace anything anythings anyway anywhere aorta
        aortas apart apartheid apartment apartments apathetic apathy ape aped aperture apertures apes
        apex apexes aphorism aphorisms apiece aping aplomb apocryphal apologetic apologetically
        apologies apologise apologised apologises apologising apologize apologized apologizes
        apologizing apology apostle apostles apostrophe apostrophes appal appall appalled appalling
        appallingly appalls appals apparatus apparatuses apparel appareled appareling apparelled
        apparelling apparels apparent apparently apparition apparitions appeal appealed appealing
        appeals appear appearance appearances appeared appearing appears appease appeased appeasement
        appeasements appeases appeasing append appendage appendages appended appendices appendicitis
        appending appendix appendixes appends appetiser appetisers appetising appetite appetites
        appetizer appetizers appetizing applaud applauded applauding applauds applause apple apples
        appliance appliances applicability applicable applicant applicants application applications
        applicator applicators applied applies apply applying appoint appointed appointee appointees
        appointing appointment appointments appoints apposite appraisal appraisals appraise appraised
        appraises appraising appreciable appreciate appreciated appreciates appreciating appreciation
        appreciations appreciative apprehend apprehended apprehending apprehends apprehension
        apprehensions apprehensive apprentice apprenticed apprentices apprenticeship apprenticeships
        apprenticing approach approachable approached approaches approaching appropriate appropriated
        appropriately appropriates appropriating appropriation appropriations approval approvals approve
        approved approves approving approximate approximated approximately approximates approximating
        approximation approximations apricot apricots april aprils apron aprons apt apter aptest
        aptitude aptitudes aptly aquamarine aquamarines aquarium aquariums aquatic aquatics aqueduct
        aqueducts arable arbiter arbiters arbitrarily arbitrary arbitrate arbitrated arbitrates
        arbitrating arbitration arbitrator arbitrators arbor arbors arbour arbours arc arcade arcades
        arcane arced arch archaeological archaeologist archaeologists archaeology archaic archbishop
        archbishops arched archer archers archery arches archest archetypal arching archipelago
        archipelagos architect architects architectural architecture architectures archive archived
        archives archiving archway archways arcing arcs ardent ardently ardor ardors ardour ardours
        arduous arduously are area areas arena arenas ares arguable arguably argue argued argues arguing
        argument argumentative arguments aria arias arid arise arisen arises arising aristocracies
        aristocracy aristocrat aristocratic aristocrats arithmetic ark arks arm armadillo armadillos
        armament armaments armchair armchairs armed armies arming armistice armistices armor armored
        armories armoring armors armory armour armoured armouries armouring armours armoury armpit
        armpits arms army aroma aromas aromatic aromatics arose around arouse aroused arouses arousing
        arraign arraigned arraigning arraigns arrange arranged arrangement arrangements arranges
        arranging array arrayed arraying arrays arrears arrest arrested arresting arrests arrival
        arrivals arrive arrived arrives arriving arrogance arrogant arrogantly arrow arrows arse arsenal
        arsenals arsenic arses arson art artefact artefacts arterial arteries artery artful arthritic
        arthritics arthritis artichoke artichokes article articles articulate articulated articulately
        articulates articulating articulation articulations artifact artifacts artifice artifices
        artificial artificially artillery artisan artisans artist artistic artistically artistry artists
        arts artwork asbestos ascend ascended ascending ascends ascension ascensions ascent ascents
        ascertain ascertained ascertaining ascertains ascetic ascetics ascribe ascribed ascribes
        ascribing asexual ash ashamed ashcan ashed ashen ashes ashing ashore ashtray ashtrays asian
        asians aside asides ask askance asked askew asking asks asleep asparagus aspect aspects aspen
        aspens aspersion aspersions asphalt asphalted asphalting asphalts asphyxiate asphyxiated
        asphyxiates asphyxiating asphyxiation asphyxiations aspirant aspirants aspiration aspirations
        aspire aspired aspires aspirin aspiring aspirins ass assail assailant assailants assailed
        assailing assails assassin assassinate assassinated assassinates assassinating assassination
        assassinations assassins assault assaulted assaulter assaulting assaults assemble assembled
        assembler assemblers assembles assemblies assembling assembly assent assented assenting assents
        assert asserted asserting assertion assertions assertive asserts asses assess assessed assesses
        assessing assessment assessments assessor assessors asset assets assign assigned assigning
        assignment assignments assigns assimilate assimilated assimilates assimilating assimilation
        assist assistance assistant assistants assisted assisting assists associate associated
        associates associating association associations associative assort assorted assorting assortment
        assortments assorts assume assumed assumes assuming assumption assumptions assurance assurances
        assure assured assureds assures assuring asterisk asterisked asterisking asterisks asteroid
        asteroids asthma astonish astonished astonishes astonishing astonishingly astonishment astound
        astounded astounding astounds astray astride astringent astringents astrological astrology
        astronaut astronauts astronomer astronomers astronomical astronomy astute astutely astuter
        astutest asylum asylums asymmetry asynchronous asynchronously ate atheism atheist atheistic
        atheists athlete athletes athletic athletics atlas atlases atmosphere atmospheres atmospheric
        atom atomic atoms atone atoned atonement atones atoning atrocious atrociously atrocities
        atrocity attach attached attaching attachment attachments attack attacked attacker attacking
        attacks attain attained attaining attainment attainments attains attempt attempted attempting
        attempts attend attendance attendances attendant attendants attended attending attends attention
        attentions attentive attentively attest attested attesting attests attic attics attire attired
        attires attiring attitude attitudes attorney attorneys attract attracted attracting attraction
        attractions attractive attractiveness attracts attributable attribute attributed attributes
        attributing attribution auburn auction auctioned auctioneer auctioneers auctioning auctions
        audacious audacity audible audibles audibly audience audiences audio audios audit audited
        auditing audition auditioned auditioning auditions auditor auditorium auditoriums auditors
        auditory audits augment augmented augmenting augments august auguster augustest augusts aunt
        aunts aura aural auras auspicious austere austerer austerest austerities austerity authentic
        authentically authenticate authenticated authenticates authenticating authenticity author
        authored authoring authorisation authorisations authorise authorised authorises authorising
        authoritarian authoritative authoritatively authorities authority authorization authorizations
        authorize authorized authorizes authorizing authors authorship auto autobiographical
        autobiographies autobiography autocracies autocracy autocrat autocratic autocrats autograph
        autographed autographing autographs automate automated automates automatic automatically
        automatics automating automation automobile automobiled automobiles automobiling automotive
        autonomous autonomy autopsied autopsies autopsy autopsying autos autumn autumnal autumns
        auxiliaries auxiliary avail availability available availed availing avails avalanche avalanches
        avarice avaricious avenge avenged avenges avenging avenue avenues average averaged averages
        averaging averse aversion aversions avert averted averting averts aviation aviator aviators avid
        avocado avocados avoid avoidable avoidance avoided avoiding avoids avow avowal avowals avowed
        avowing avows await awaited awaiting awaits awake awaken awakened awakening awakens awakes
        awaking award awarded awarding awards aware awareness away awe awed awes awesome awful awfuller
        awfullest awfully awhile awing awkward awkwarder awkwardest awkwardly awkwardness awning awnings
        awoke awoken awry axe axed axes axing axiom axiomatic axioms axis axle axles aye ayes azalea
        azaleas azure azures babble babbled babbles babbling babe babes babied babier babies babiest
        baboon baboons baby babying babyish bachelor bachelors back backbone backbones backed backer
        backers backfire backfired backfires backfiring backgammon background backgrounds backhand
        backhanded backhanding backhands backing backings backlash backlashes backlog backlogged
        backlogging backlogs backpack backpacked backpacking backpacks backs backside backslash
        backspace backstage backtrack backtracked backtracking backtracks backward backwards backwoods
        bacon bacteria bacterial bacterium bad badder baddest bade badge badger badgered badgering
        badgers badges badly badminton badness baffle baffled baffles baffling bag bagel bagels baggage
        bagged baggier baggiest bagging baggy bags bail bailed bailing bails bait baited baiting baits
        bake baked baker bakeries bakers bakery bakes baking balance balanced balances balancing
        balconies balcony bald balded balder baldest balding baldness balds bale baled bales baling balk
        balked balking balks ball ballad ballads ballast ballasted ballasting ballasts balled ballerina
        ballerinas ballet ballets balling ballistics balloon ballooned ballooning balloons ballot
        balloted balloting ballots ballroom ballrooms balls balm balmier balmiest balms balmy baloney
        bamboo bamboos bamboozle bamboozled bamboozles bamboozling ban banal banana bananas band bandage
        bandaged bandages bandaging bandanna bandannas banded bandied bandier bandies bandiest banding
        bandit bandits bands bandstand bandstands bandwagon bandwagons bandwidth bandy bandying bang
        banged banging bangs bani banish banished banishes banishing banister banisters banjo banjos
        bank banked banker bankers banking banknote banknotes bankrupt bankruptcies bankruptcy
        bankrupted bankrupting bankrupts banks banned banner banners banning banquet banqueted
        banqueting banquets bans banter bantered bantering banters baptise baptised baptises baptising
        baptism baptisms baptize baptized baptizes baptizing bar barb barbarian barbarians barbaric
        barbarous barbecue barbecued barbecues barbecuing barbed barber barbered barbering barbers
        barbing barbiturate barbiturates barbs bard bards bare bareback bared barefoot barely barer
        bares barest bargain bargained bargainer bargaining bargains barge barged barges barging baring
        baritone baritones bark barked barking barks barley barman barn barnacle barnacles barns
        barnyard barnyards barometer barometers baron barons baroque barrage barraged barrages barraging
        barred barrel barreled barreling barrelled barrelling barrels barren barrener barrenest barrens
        barrette barrettes barricade barricaded barricades barricading barrier barriers barring barrings
        barrister barristers bars bartender bartenders barter bartered bartering barters base baseball
        baseballs based baseline basement basements baser bases basest bash bashed bashes bashful
        bashing basic basically basics basil basin basing basins basis bask basked basket basketball
        basketballs baskets basking basks bass basses bassoon bassoons bastard bastards baste basted
        bastes basting bat batch batched batches batching bath bathe bathed bathes bathing bathroom
        bathrooms baths bathtub bathtubs baton batons bats batsman battalion battalions batted batter
        battered batteries battering batters battery batting battle battled battlefield battlefields
        battles battleship battleships battling baud baulk baulked baulking baulks bawdier bawdiest
        bawdy bawl bawled bawling bawls bay bayed baying bayonet bayoneted bayoneting bayonets bayou
        bayous bays bazaar bazaars beach beached beaches beaching beacon beacons bead beaded beadier
        beadiest beading beads beady beagle beagles beak beaked beaker beakers beaks beam beamed beaming
        beams bean beaned beaning beans bear bearable beard bearded bearding beards bearer bearers
        bearing bearings bears beast beasts beat beaten beater beaters beating beats beautician
        beauticians beauties beautified beautifies beautiful beautifully beautify beautifying beauty
        beaver beavered beavering beavers became because beckon beckoned beckoning beckons become
        becomes becoming bed bedbug bedbugs bedclothes bedded bedder bedding bedlam bedlams bedridden
        bedrock bedrocks bedroom bedrooms beds bedside bedsides bedspread bedspreads bedtime bedtimes
        bee beech beeches beef beefed beefier beefiest beefing beefs beefy beehive beehives been beeper
        beer beers bees beeswax beet beetle beetled beetles beetling beets beeves befall befallen
        befalling befalls befell befit befits befitted befitting before beforehand befriend befriended
        befriending befriends beg began beggar beggared beggaring beggars begged begging begin beginner
        beginners beginning beginnings begins begrudge begrudged begrudges begrudging begs beguile
        beguiled beguiles beguiling begun behalf behalves behave behaved behaves behaving behavior
        behavioral behaviour behavioural behead beheaded beheading beheads beheld behind behinds behold
        beholder beholding beholds beige being beings belabor belabored belaboring belabors belabour
        belaboured belabouring belabours belated belatedly belch belched belches belching belfries
        belfry belie belied belief beliefs belies believable believe believed believer believers
        believes believing belittle belittled belittles belittling bell bellboy bellboys belled bellhop
        bellhops bellied bellies belligerent belligerents belling bellow bellowed bellowing bellows
        bells belly bellying belong belonged belonging belongings belongs beloved beloveds below belt
        belted belting belts belying bemoan bemoaned bemoaning bemoans bemuse bemused bemuses bemusing
        bench benched benches benching bend bender bending bends beneath benediction benedictions
        benefactor benefactors beneficial beneficiaries beneficiary benefit benefited benefiting
        benefits benevolence benevolences benevolent benighted benign bent bents bequeath bequeathed
        bequeathing bequeaths bequest bequests bereave bereaved bereavement bereavements bereaves
        bereaving bereft beret berets berried berries berry berrying berserk berth berthed berthing
        berths beseech beseeches beseeching beset besets besetting beside besides besiege besieged
        besieges besieging besought best bested bestial bestiality besting bestow bestowed bestowing
        bestows bests bet beta betcha betray betrayal betrayals betrayed betraying betrays betrothal
        betrothals bets better bettered bettering betterment betters betting bettor bettors between
        beverage beverages beware bewared bewares bewaring bewilder bewildered bewildering bewilderment
        bewilders bewitch bewitched bewitches bewitching beyond bias biased biases biasing bib bible
        biblical bibliographic bibliographies bibliography bibs bicentennial bicentennials bicker
        bickered bickering bickers bicycle bicycled bicycles bicycling bid bidden bidding bide bides
        biding bids biennial biennials bifocals big bigamist bigamists bigamous bigamy bigger biggest
        bigot bigoted bigotry bigots bike biked bikes biking bikini bikinis bilateral bile bilingual
        bilinguals bill billboard billboards billed billfold billfolds billiards billing billion
        billions billow billowed billowing billows bills bin binaries binary bind binder binders binding
        bindings binds bingo binned binning binomial bins biochemical biochemistry biodegradable
        biographer biographers biographical biographies biography biological biologically biologist
        biologists biology bipartisan biped bipeds biplane biplanes birch birched birches birching bird
        birdcage birdcages birded birding birds birth birthday birthdays birthed birthing birthmark
        birthmarks birthplace birthplaces births biscuit biscuits bisect bisected bisecting bisects
        bisexual bisexuals bishop bishops bison bit bitch bitched bitches bitching bite bites biting
        bitmap bits bitten bitter bitterer bitterest bitterly bitterness bittersweet bittersweets
        bizarre blab blabbed blabbing blabs black blackberries blackberry blackberrying blackbird
        blackbirds blackboard blackboards blacked blacken blackened blackening blackens blacker blackest
        blackhead blackheads blacking blackjack blackjacked blackjacking blackjacks blacklist
        blacklisted blacklisting blacklists blackmail blackmailed blackmailer blackmailers blackmailing
        blackmails blackout blackouts blacks blacksmith blacksmiths blacktop blacktopped blacktopping
        blacktops bladder bladders blade blades blame blamed blameless blamer blames blaming blanch
        blanched blanches blanching blancmange bland blander blandest blank blanked blanker blankest
        blanket blanketed blanketing blankets blanking blankly blanks blare blared blares blaring
        blaspheme blasphemed blasphemes blasphemies blaspheming blasphemous blasphemy blast blasted
        blaster blasting blasts blatant blatantly blaze blazed blazer blazers blazes blazing bleach
        bleached bleaches bleaching bleak bleaker bleakest blearier bleariest bleary bleat bleated
        bleating bleats bled bleed bleeding bleeds blemish blemished blemishes blemishing blend blended
        blending blends bless blessed blesses blessing blessings blew blight blighted blighting blights
        blimp blimps blind blinded blinder blindest blindfold blindfolded blindfolding blindfolds
        blinding blindingly blindly blindness blinds blink blinked blinker blinkered blinkering blinkers
        blinking blinks blip blips bliss blissful blissfully blister blistered blistering blisters
        blithe blithely blither blithest blitz blitzed blitzes blitzing blizzard blizzards blob blobbed
        blobbing blobs bloc block blockade blockaded blockades blockading blockage blockbuster
        blockbusters blocked blockhead blockheads blocking blocks blocs blog blogged blogger bloggers
        blogging blogs blond blonde blonder blondes blondest blonds blood blooded bloodhound bloodhounds
        bloodied bloodier bloodies bloodiest blooding bloods bloodshed bloodshot bloodstream
        bloodthirstier bloodthirstiest bloodthirsty bloody bloodying bloom bloomed blooming blooms
        blossom blossomed blossoming blossoms blot blotch blotched blotches blotching blots blotted
        blotter blotters blotting blouse bloused blouses blousing blow blowing blown blowout blowouts
        blows blowtorch blowtorches blubber blubbered blubbering blubbers bludgeon bludgeoned
        bludgeoning bludgeons blue bluebell bluebells blueberries blueberry bluebird bluebirds blued
        bluegrass blueprint blueprinted blueprinting blueprints bluer blues bluest bluff bluffed bluffer
        bluffest bluffing bluffs bluing blunder blundered blundering blunders blunt blunted blunter
        bluntest blunting bluntly bluntness blunts blur blurb blurred blurring blurs blurt blurted
        blurting blurts blush blushed blushes blushing bluster blustered blustering blusters boa boar
        board boarded boarder boarders boarding boards boardwalk boardwalks boars boas boast boasted
        boastful boastfully boasting boasts boat boated boating boats bob bobbed bobbin bobbing bobbins
        bobcat bobcats bobs bobsled bobsledded bobsledding bobsleds bode boded bodes bodice bodices
        bodies bodily boding body bodyguard bodyguards bodywork bog bogged bogging boggle boggled
        boggles boggling bogs bogus boil boiled boiler boilers boiling boils boisterous bold bolder
        boldest boldly boldness bologna bolster bolstered bolstering bolsters bolt bolted bolting bolts
        bomb bombard bombarded bombarding bombardment bombardments bombards bombed bomber bombers
        bombing bombings bombs bond bondage bonded bonding bonds bone boned bones bonfire bonfires
        bonier boniest boning bonnet bonnets bonus bonuses bony boo booby booed booing book bookcase
        bookcases booked bookend bookends booking bookings bookkeeper bookkeepers bookkeeping booklet
        booklets bookmark bookmarked bookmarking bookmarks books bookshelf bookshop bookshops bookstore
        bookworm bookworms boom boomed boomerang boomeranged boomeranging boomerangs booming booms boon
        boons boor boorish boors boos boost boosted booster boosters boosting boosts boot booted bootee
        bootees booth booths booties booting bootleg bootlegged bootlegging bootlegs boots bootstrap
        booty booze bop border bordered bordering borderline borderlines borders bore bored boredom
        bores boring boringly born borne borough boroughs borrow borrowed borrowing borrows bosom bosoms
        boss bossed bosses bossier bossiest bossing bossy botanical botanist botanists botany botch
        botched botches botching both bother bothered bothering bothers bothersome bottle bottled
        bottleneck bottlenecks bottles bottling bottom bottomed bottoming bottomless bottoms bough
        boughs bought boulder boulders boulevard boulevards bounce bounced bounces bouncing bound
        boundaries boundary bounded bounding boundless bounds bounties bountiful bounty bouquet bouquets
        bourbon bourgeois bourgeoisie bout boutique boutiques bouts bovine bovines bow bowed bowel
        bowels bowing bowl bowled bowlegged bowler bowling bowls bows box boxcar boxcars boxed boxer
        boxers boxes boxing boy boycott boycotted boycotting boycotts boyfriend boyfriends boyhood
        boyhoods boyish boys bra brace braced bracelet bracelets braces bracing bracket bracketed
        bracketing brackets brackish brag braggart braggarts bragged bragging brags braid braided
        braiding braids brain brained brainier brainiest braining brainless brains brainstorm
        brainstormed brainstorming brainstorms brainwash brainwashed brainwashes brainwashing brainy
        braise braised braises braising brake braked brakes braking bran branch branched branches
        branching brand branded brandied brandies branding brandish brandished brandishes brandishing
        brands brandy brandying bras brash brasher brashest brass brasses brassier brassiere brassieres
        brassiest brassy brat brats bravado brave braved bravely braver bravery braves bravest braving
        bravo bravos brawl brawled brawling brawls brawn brawnier brawniest brawny bray brayed braying
        brays brazen brazened brazening brazens brazier braziers breach breached breaches breaching
        bread breaded breading breads breadth breadths breadwinner breadwinners break breakable
        breakables breakdown breakdowns breakfast breakfasted breakfasting breakfasts breaking breakneck
        breakpoints breaks breakthrough breakthroughs breakwater breakwaters breast breasted breasting
        breasts breath breathe breathed breather breathers breathes breathing breathless breaths
        breathtaking bred breed breeder breeders breeding breeds breeze breezed breezes breezier
        breeziest breezing breezy brethren brevity brew brewed breweries brewery brewing brews bribe
        bribed bribery bribes bribing brick bricked bricking bricklayer bricklayers bricks bridal
        bridals bride bridegroom bridegrooms brides bridesmaid bridesmaids bridge bridged bridges
        bridging bridle bridled bridles bridling brief briefcase briefcases briefed briefer briefest
        briefing briefly briefs brigade brigades bright brighten brightened brightening brightens
        brighter brightest brightly brightness brilliance brilliant brilliantly brilliants brim brimmed
        brimming brims brimstone brine bring bringing brings brinier briniest brink brinks briny brisk
        brisked brisker briskest brisking briskly brisks bristle bristled bristles bristling britches
        british britisher brittle brittler brittlest broach broached broaches broaching broad broadcast
        broadcasting broadcasts broaden broadened broadening broadens broader broadest broadly broads
        broadside broadsided broadsides broadsiding brocade brocaded brocades brocading broccoli
        brochure brochures broil broiled broiler broilers broiling broils broke broken broker brokered
        brokering brokers bronchitis bronco broncos bronze bronzed bronzes bronzing brooch brooches
        brood brooded brooding broods brook brooked brooking brooks broom brooms broth brother
        brotherhood brotherhoods brotherly brothers broths brought brow browbeat browbeaten browbeating
        browbeats brown browned browner brownest brownie brownies browning browns brows browse browsed
        browses browsing bruise bruised bruises bruising brunch brunched brunches brunching brunette
        brunettes brunt brush brushed brushes brushing brusque brusquer brusquest brutal brutalities
        brutality brutally brute brutes brutish bubble bubbled bubbles bubblier bubbliest bubbling
        bubbly buck bucked bucket bucketed bucketing buckets bucking buckle buckled buckles buckling
        bucks bud budded buddies budding buddy budge budged budges budget budgeted budgeting budgets
        budging buds buff buffalo buffaloed buffaloes buffaloing buffed buffer buffered buffering
        buffers buffet buffeted buffeting buffets buffing buffoon buffoons buffs bug bugged bugger
        buggers buggier buggies buggiest bugging buggy bugle bugled bugler buglers bugles bugling bugs
        build builder builders building buildings builds built bulb bulbous bulbs bulge bulged bulges
        bulging bulk bulked bulkier bulkiest bulking bulks bulky bull bulldog bulldogged bulldogging
        bulldogs bulldoze bulldozed bulldozer bulldozers bulldozes bulldozing bulled bullet bulletin
        bulletined bulletining bulletins bullets bullfight bullfighter bullfighters bullfights bullfrog
        bullfrogs bullied bullies bulling bullion bulls bully bullying bum bumblebee bumblebees bummed
        bummer bummest bumming bump bumped bumper bumpers bumpier bumpiest bumping bumps bumpy bums bun
        bunch bunched bunches bunching bundle bundled bundles bundling bung bungalow bungalows bungle
        bungled bungler bunglers bungles bungling bunion bunions bunk bunked bunker bunkers bunking
        bunks bunnies bunny buns buoy buoyancy buoyant buoyed buoying buoys burble burbled burbles
        burbling burden burdened burdening burdens burdensome bureau bureaucracies bureaucracy
        bureaucrat bureaucratic bureaucrats bureaus burger burgers burglar burglaries burglars burglary
        burgle burial burials buried buries burlap burlier burliest burly burn burned burner burners
        burning burnish burnished burnishes burnishing burns burnt burp burped burping burps burr burred
        burring burro burros burrow burrowed burrowing burrows burrs bursar burst bursting bursts bury
        burying bus bused buses bush bushed bushel busheled busheling bushelled bushelling bushellings
        bushels bushes bushier bushiest bushing bushy busied busier busies busiest busily business
        businesses businessman businessmen businesswoman businesswomen busing bust busted busting bustle
        bustled bustles bustling busts busy busybodies busybody busying but butcher butchered butcheries
        butchering butchers butchery butler butlers buts butt butte butted butter buttercup buttercups
        buttered butterflied butterflies butterfly butterflying buttering buttermilk butters
        butterscotch buttery buttes butting buttock buttocks button buttoned buttonhole buttonholed
        buttonholes buttonholing buttoning buttons buttress buttressed buttresses buttressing butts
        buxom buy buyer buyers buying buys buzz buzzard buzzards buzzed buzzer buzzers buzzes buzzing
        bye byes bygone bygones bypass bypassed bypasses bypassing bystander bystanders byte bytes byway
        byways cab cabaret cabarets cabbage cabbages cabbed cabbing cabin cabinet cabinets cabins cable
        cabled cables cabling caboose cabooses cabs cacao cacaos cache cached caches caching cackle
        cackled cackles cackling cacti cactus cad caddie caddied caddies caddying cadence cadences cadet
        cadets cafeteria cafeterias caffeine cage caged cages cagey cagier cagiest caging cajole cajoled
        cajoles cajoling cake caked cakes caking calamities calamity calcium calculate calculated
        calculates calculating calculation calculations calculator calculators calculi calculus calendar
        calendared calendaring calendars calf caliber calibers calibrate calibrated calibrates
        calibrating calibration calibrations calibre calibres calico calicoes calk calked calking calks
        call callable called caller callers calligraphy calling callings callous calloused callouses
        callousing callow calls callus callused calluses callusing calm calmed calmer calmest calming
        calmly calmness calms calorie calories calve calves cam camaraderie came camel camels cameo
        cameos camera cameras camouflage camouflaged camouflages camouflaging camp campaign campaigned
        campaigner campaigners campaigning campaigns camped camper campers camping camps campus campuses
        can canal canals canaries canary cancel canceled canceling cancellation cancellations cancelled
        cancelling cancels cancer cancers candid candidacies candidacy candidate candidates candidly
        candied candies candle candled candles candlestick candlesticks candling candor candour candy
        candying cane caned canes canine canines caning canister canisters canker cankered cankering
        cankers canned canneries cannery cannibal cannibalism cannibals cannier canniest canning cannon
        cannoned cannoning cannons cannot canny canoe canoed canoeing canoes canon canonical canons
        canopied canopies canopy canopying cans cant cantaloupe cantaloupes cantankerous canteen
        canteens canter cantered cantering canters canvas canvased canvases canvasing canvass canvassed
        canvasser canvassers canvasses canvassing canyon canyons cap capabilities capability capable
        capably capacitance capacities capacitor capacitors capacity cape caped caper capered capering
        capers capes capillaries capillary capital capitalisation capitalise capitalised capitalises
        capitalising capitalism capitalist capitalists capitalization capitalize capitalized capitalizes
        capitalizing capitals capitulate capitulated capitulates capitulating capped capping caprice
        caprices capricious capriciously caps capsize capsized capsizes capsizing capsule capsuled
        capsules capsuling captain captained captaining captains caption captioned captioning captions
        captivate captivated captivates captivating captive captives captivities captivity captor
        captors capture captured captures capturing car caramel caramels carat carats caravan caravans
        carbohydrate carbohydrates carbon carbons carburetor carburetors carburettor carburettors
        carcass carcasses carcinogenic card cardboard carded cardiac cardigan cardigans cardinal
        cardinals carding cards care cared career careered careering careers carefree careful carefuller
        carefullest carefully carefulness careless carelessly carelessness cares caress caressed
        caresses caressing caretaker caretakers cargo cargoes caribou caribous caricature caricatured
        caricatures caricaturing caring carnage carnal carnation carnations carnival carnivals carnivore
        carnivores carnivorous carol caroled caroling carolled carolling carols carouse caroused
        carouses carousing carp carped carpenter carpentered carpentering carpenters carpentry carpet
        carpeted carpeting carpets carping carps carriage carriages carriageway carried carrier carriers
        carries carrion carrot carrots carry carrying cars cart carted cartel cartels cartilage
        cartilages carting cartographer cartographers cartography carton cartons cartoon cartooned
        cartooning cartoonist cartoonists cartoons cartridge cartridges carts cartwheel cartwheeled
        cartwheeling cartwheels carve carved carves carving cascade cascaded cascades cascading case
        cased cases cash cashed cashes cashew cashews cashier cashiered cashiering cashiers cashing
        cashmere casing casings casino casinos cask casket caskets casks casserole casseroled casseroles
        casseroling cassette cassettes cast castaway castaways caste caster casters castes castigate
        castigated castigates castigating casting castings castle castled castles castling castoff
        castoffs castrate castrated castrates castrating casts casual casually casuals casualties
        casualty cat cataclysm cataclysmic cataclysms catalog cataloged cataloging catalogs catalogue
        catalogued catalogues cataloguing catapult catapulted catapulting catapults cataract cataracts
        catastrophe catastrophes catastrophic catcall catcalled catcalling catcalls catch catches
        catchier catchiest catching catchings catchment catchy catechism catechisms categorical
        categorically categories categorise categorised categorises categorising categorize categorized
        categorizes categorizing category cater catered caterer caterers catering caterpillar
        caterpillars caters catfish catfishes cathedral cathedrals catholic catholicism catholicisms
        catholics catnap catnapped catnapping catnaps catnip cats cattle catwalk catwalks caucus
        caucused caucuses caucusing caught cauliflower cauliflowers caulk caulked caulking caulks causal
        causality cause caused causes causeway causeways causing caustic caustics caution cautioned
        cautioning cautions cautious cautiously cavalier cavaliers cavalries cavalry cave caveat caveats
        caved cavern caverns caves caviar caving cavities cavity cavort cavorted cavorting cavorts caw
        cawed cawing caws cease ceased ceasefire ceaseless ceaselessly ceases ceasing cedar cedars cede
        ceded cedes ceding ceiling ceilings celebrate celebrated celebrates celebrating celebration
        celebrations celebrities celebrity celery celestial celibacy celibate celibates cell cellar
        cellars cellist cellists cello cellophane cellos cells cellular cellulars cellulose celsius
        cement cemented cementing cements cemeteries cemetery censor censored censoring censors
        censorship censure censured censures censuring census censused censuses censusing cent
        centennial centennials center centered centering centerpiece centerpieces centers centimeter
        centimeters centimetre centimetres centipede centipedes central centralise centralised
        centralises centralising centralize centralized centralizes centralizing centrally centrals
        centre centred centrepiece centrepieces centres centrifuge centring cents centuries century
        ceramic cereal cereals cerebral ceremonial ceremonials ceremonies ceremonious ceremony certain
        certainly certainties certainty certificate certificated certificates certificating certified
        certifies certify certifying cervical cessation cessations chafe chafed chafes chaff chaffed
        chaffing chaffs chafing chagrin chagrined chagrining chagrins chain chained chaining chains
        chainsaw chair chaired chairing chairman chairmen chairperson chairpersons chairs chalet chalets
        chalice chalices chalk chalked chalkier chalkiest chalking chalks chalky challenge challenged
        challenger challengers challenges challenging chamber chambers chameleon chameleons champ
        champagne champagnes champed champing champion championed championing champions championship
        championships champs chance chanced chancellor chancellors chances chancing chandelier
        chandeliers change changeable changed changeover changes changing channel channeled channeling
        channelled channelling channels chant chanted chanting chants chaos chaotic chap chapel chapels
        chaperon chaperone chaperoned chaperones chaperoning chaperons chaplain chaplains chapped
        chapping chaps chapter chapters char character characterisation characterise characterised
        characterises characterising characteristic characteristically characteristics characterization
        characterize characterized characterizes characterizing characters charcoal charcoals charge
        chargeable charged charger charges charging chariot chariots charisma charismatic charismatics
        charitable charitably charities charity charlatan charlatans charm charmed charming charms
        charred charring chars chart charted charter chartered chartering charters charting charts chase
        chased chases chasing chasm chasms chassis chaste chasten chastened chastening chastens chaster
        chastest chastise chastised chastisement chastisements chastises chastising chastity chat chats
        chatted chatter chatterbox chatterboxes chattered chattering chatters chattier chattiest
        chatting chatty chauffeur chauffeured chauffeuring chauffeurs chauvinist chauvinists cheap
        cheapen cheapened cheapening cheapens cheaper cheapest cheaply cheapness cheat cheated cheating
        cheats check checked checker checkers checking checkout checkpoint checks checkup checkups cheek
        cheeked cheeking cheeks cheep cheeped cheeping cheeps cheer cheered cheerful cheerfuller
        cheerfullest cheerfully cheerfulness cheerier cheeriest cheering cheers cheery cheese
        cheesecloth cheesed cheeses cheesing cheetah cheetahs chef chefs chemical chemically chemicals
        chemist chemistry chemists cheque chequed chequer chequers cheques chequing cherish cherished
        cherishes cherishing cherries cherry cherub cherubim cherubs chess chest chestnut chestnuts
        chests chew chewed chewier chewiest chewing chews chewy chi chic chicano chicer chicest chick
        chicken chickened chickening chickens chicks chide chided chides chiding chief chiefer chiefest
        chiefly chiefs chieftain chieftains child childbirth childbirths childhood childhoods childish
        childlike children chili chilies chill chilled chiller chillest chilli chillier chillies
        chilliest chilling chills chilly chime chimed chimes chiming chimney chimneys chimp chimpanzee
        chimpanzees chimps chin china chink chinked chinking chinks chinned chinning chins chintz chip
        chipmunk chipmunks chipped chipper chippers chipping chips chiropractor chiropractors chirp
        chirped chirping chirps chisel chiseled chiseling chiselled chiselling chisels chivalrous
        chivalry chlorine chloroform chloroformed chloroforming chloroforms chlorophyll chocolate
        chocolates choice choicer choices choicest choir choirs choke choked chokes choking cholera
        cholesterol choose chooses choosier choosiest choosing choosy chop chopped chopper choppered
        choppering choppers choppier choppiest chopping choppy chops choral chorals chord chords chore
        choreographer choreographers choreography chores chortle chortled chortles chortling chorus
        chorused choruses chorusing chose chosen chow chowder chowders chowed chowing chows christen
        christened christening christenings christens christian christianities christianity christians
        christmas christmases chrome chromed chromes chroming chromium chromosome chromosomes chronic
        chronically chronicle chronicled chronicles chronicling chronological chronologically
        chronologies chronology chrysanthemum chrysanthemums chubbier chubbiest chubby chuck chucked
        chucking chuckle chuckled chuckles chuckling chucks chug chugged chugging chugs chum chummed
        chummier chummiest chumming chummy chums chunk chunkier chunkiest chunks chunky church churches
        churn churned churning churns chute chutes cia cider ciders cigar cigarette cigarettes cigars
        cinch cinched cinches cinching cinder cindered cindering cinders cinema cinemas cinnamon cipher
        ciphered ciphering ciphers circa circle circled circles circling circuit circuited circuiting
        circuitous circuitry circuits circular circulars circulate circulated circulates circulating
        circulation circulations circulatory circumcise circumcised circumcises circumcising
        circumcision circumcisions circumference circumferences circumflex circumstance circumstanced
        circumstances circumstancing circumstantial circumvent circumvented circumventing circumvention
        circumvents circus circuses cistern cisterns citation citations cite cited cites cities citing
        citizen citizens citizenship citric citrus citruses city civic civics civil civilian civilians
        civilisation civilisations civilise civilised civilises civilising civilities civility
        civilization civilizations civilize civilized civilizes civilizing clack clacked clacking clacks
        clad claim claimed claiming claims clairvoyance clairvoyant clairvoyants clam clamber clambered
        clambering clambers clammed clammier clammiest clamming clammy clamor clamored clamoring clamors
        clamour clamoured clamouring clamours clamp clamped clamping clamps clams clan clandestine clang
        clanged clanging clangs clank clanked clanking clanks clans clap clapped clapper clappers
        clapping claps claptrap claret clarification clarifications clarified clarifies clarify
        clarifying clarinet clarinets clarity clash clashed clashes clashing clasp clasped clasping
        clasps class classed classes classic classical classics classification classifications
        classified classifies classify classifying classing classmate classmates classroom classrooms
        classy clatter clattered clattering clatters clause clauses claustrophobia claw clawed clawing
        claws clay clean cleaned cleaner cleaners cleanest cleaning cleanlier cleanliest cleanliness
        cleanly cleans cleanse cleansed cleanser cleansers cleanses cleansing clear clearance clearances
        cleared clearer clearest clearing clearings clearly clearness clears cleat cleats cleavage
        cleavages cleave cleaved cleaver cleavers cleaves cleaving clef clefs cleft clefts clemency
        clench clenched clenches clenching clergies clergy clergyman clergymen cleric clerical clerics
        clerk clerked clerking clerks clever cleverer cleverest cleverly cleverness click clicked
        clicking clicks client clients cliff cliffs clii climactic climate climates climax climaxed
        climaxes climaxing climb climbed climber climbers climbing climbs clime climes clinch clinched
        clinches clinching cling clinging clings clinic clinical clinically clinics clink clinked
        clinking clinks clip clipboard clipboards clipped clipping clippings clips clique cliques
        clitoris clix cloak cloaked cloaking cloaks clock clocked clocking clocks clockwise clockwork
        clockworks clod clods clog clogged clogging clogs cloister cloistered cloistering cloisters
        clone clones close closed closely closeness closer closes closest closet closeted closeting
        closets closing closure closures clot cloth clothe clothed clothes clothespin clothespins
        clothing cloths clots clotted clotting cloud cloudburst cloudbursts clouded cloudier cloudiest
        clouding clouds cloudy clout clouted clouting clouts clove cloven clover clovers cloves clown
        clowned clowning clowns club clubbed clubbing clubhouse clubhouses clubs cluck clucked clucking
        clucks clue clued clueless clues cluing clump clumped clumping clumps clumsier clumsiest
        clumsily clumsiness clumsy clung cluster clustered clustering clusters clutch clutched clutches
        clutching clutter cluttered cluttering clutters clvi clvii clxi clxii clxiv clxix clxvi clxvii
        coach coached coaches coaching coagulate coagulated coagulates coagulating coagulation coal
        coaled coalesce coalesced coalesces coalescing coaling coalition coalitions coals coarse
        coarsely coarsen coarsened coarseness coarsening coarsens coarser coarsest coast coastal coasted
        coaster coasters coasting coastline coastlines coasts coat coated coating coats coax coaxed
        coaxes coaxing cob cobalt cobble cobbler cobblers cobra cobras cobs cobweb cobwebs cocaine cock
        cocked cockeyed cockier cockiest cocking cockpit cockpits cockroach cockroaches cocks cocktail
        cocktails cocky cocoa cocoas coconut coconuts cocoon cocooned cocooning cocoons cod codded
        codding code coded codes coding cods coefficient coefficients coerce coerced coerces coercing
        coercion coexist coexisted coexistence coexisting coexists coffee coffees coffer coffers coffin
        coffined coffining coffins cog cogency cogent cognac cognacs cognitive cogs coherence coherent
        coherently coil coiled coiling coils coin coinage coinages coincide coincided coincidence
        coincidences coincidental coincidentally coincides coinciding coined coining coins coke coked
        cokes coking col colander colanders cold colder coldest coldly coldness colds colic collaborate
        collaborated collaborates collaborating collaboration collaborations collaborative collaborator
        collaborators collage collages collapse collapsed collapses collapsible collapsing collar
        collarbone collarbones collared collaring collars collate collated collateral collates collating
        collation colleague colleagues collect collected collecting collection collections collective
        collectively collectives collector collectors collects college colleges collegiate collide
        collided collides colliding collie collies collision collisions colloquial colloquialism
        colloquialisms collusion colon colonel colonels colones colonial colonials colonies colonisation
        colonise colonised colonises colonising colonization colonize colonized colonizes colonizing
        colons colony color colored coloreds colorful coloring colorless colors colossal colour coloured
        coloureds colourful colouring colourless colours colt colts column columns coma comas comb
        combat combatant combatants combated combating combats combed combination combinations combine
        combined combines combing combining combs combustible combustibles combustion come comeback
        comedian comedians comedies comedy comelier comeliest comely comes comestible comestibles comet
        comets comfort comfortable comfortably comforted comforting comforts comic comical comics coming
        comings comma command commandant commandants commanded commandeer commandeered commandeering
        commandeers commander commanders commanding commandment commandments commando commandos commands
        commas commemorate commemorated commemorates commemorating commemoration commemorations commence
        commenced commencement commencements commences commencing commend commendable commendation
        commendations commended commending commends comment commentaries commentary commentator
        commentators commented commenting comments commerce commercial commercialise commercialised
        commercialises commercialising commercialism commercialize commercialized commercializes
        commercializing commercially commercials commiserate commiserated commiserates commiserating
        commiseration commiserations commission commissioned commissioner commissioners commissioning
        commissions commit commitment commitments commits committed committee committees committing
        commodities commodity commodore commodores common commoner commonest commonly commonplace
        commonplaces commons commonwealth commonwealths commotion commotions communal commune communed
        communes communicable communicate communicated communicates communicating communication
        communications communicative communicator communing communion communions communique communiques
        communism communist communists communities community commutative commute commuted commuter
        commuters commutes commuting compact compacted compacter compactest compacting compaction
        compacts companies companion companions companionship company comparable comparative
        comparatively comparatives compare compared compares comparing comparison comparisons
        compartment compartments compass compassed compasses compassing compassion compassionate
        compatibility compatible compatibles compatriot compatriots compel compelled compelling compels
        compensate compensated compensates compensating compensation compensations compete competed
        competence competences competent competently competes competing competition competitions
        competitive competitor competitors compilation compilations compile compiled compiler compilers
        compiles compiling complacency complacent complain complained complaining complains complaint
        complaints complement complementary complemented complementing complements complete completed
        completely completeness completer completes completest completing completion complex complexes
        complexion complexioned complexions complexities complexity compliance compliant complicate
        complicated complicates complicating complication complications complied complies compliment
        complimentary complimented complimenting compliments comply complying component components
        compose composed composer composers composes composing composite composites composition
        compositions compost composted composting composts composure compound compounded compounding
        compounds comprehend comprehended comprehending comprehends comprehensible comprehension
        comprehensions comprehensive comprehensively comprehensives compress compressed compresses
        compressing compression comprise comprised comprises comprising compromise compromised
        compromises compromising compulsion compulsions compulsive compulsories compulsory compunction
        compunctions computation computational computations compute computed computer computerise
        computerised computerises computerising computerize computerized computerizes computerizing
        computers computes computing comrade comrades comradeship con concatenate concatenated
        concatenates concatenating concatenation concatenations concave conceal concealed concealing
        concealment conceals concede conceded concedes conceding conceit conceited conceits conceivable
        conceivably conceive conceived conceives conceiving concentrate concentrated concentrates
        concentrating concentration concentrations concentric concept conception conceptions concepts
        conceptual conceptually concern concerned concerning concerns concert concerted concerting
        concerto concertos concerts concession concessions conciliate conciliated conciliates
        conciliating conciliation concise concisely conciseness conciser concisest conclude concluded
        concludes concluding conclusion conclusions conclusive conclusively concoct concocted concocting
        concoction concoctions concocts concord concordance concourse concourses concrete concreted
        concretes concreting concur concurred concurrence concurrences concurrency concurrent
        concurrently concurring concurs concussion concussions condemn condemnation condemnations
        condemned condemning condemns condensation condensations condense condensed condenses condensing
        condescend condescended condescending condescends condiment condiments condition conditional
        conditionally conditionals conditioned conditioning conditions condolence condolences condom
        condominium condominiums condoms condone condoned condones condoning condor condors conducive
        conduct conducted conducting conductor conductors conducts cone cones confection confections
        confederacies confederacy confederate confederated confederates confederating confederation
        confederations confer conference conferences conferred conferrer conferring confers confess
        confessed confesses confessing confession confessions confetti confidant confidants confide
        confided confidence confidences confident confidential confidentiality confidentially
        confidently confides confiding configurable configuration configurations configure configured
        configures configuring confine confined confinement confinements confines confining confirm
        confirmation confirmations confirmed confirming confirms confiscate confiscated confiscates
        confiscating confiscation confiscations conflict conflicted conflicting conflicts conform
        conformed conforming conformity conforms confound confounded confounding confounds confront
        confrontation confrontations confronted confronting confronts confuse confused confuses
        confusing confusion congeal congealed congealing congeals congenial congest congested congesting
        congestion congests conglomerate conglomerated conglomerates conglomerating congratulate
        congratulated congratulates congratulating congratulations congregate congregated congregates
        congregating congregation congregations congress congresses congressman congressmen
        congresswoman congresswomen congruent conical conifer coniferous conifers conjecture conjectured
        conjectures conjecturing conjugal conjugate conjugated conjugates conjugating conjugation
        conjugations conjunction conjunctions conjure conjured conjures conjuring connect connected
        connecting connection connections connective connectivity connector connectors connects conned
        conning connoisseur connoisseurs connotation connotations connote connoted connotes connoting
        conquer conquered conquering conqueror conquerors conquers conquest conquests cons conscience
        consciences conscientious conscious consciously consciousness consciousnesses consecrate
        consecrated consecrates consecrating consecutive consensus consensuses consent consented
        consenting consents consequence consequences consequent consequential consequently conservation
        conservatism conservative conservatives conservatories conservatory conserve conserved conserves
        conserving consider considerable considerably considerate consideration considerations
        considered considering considers consign consigned consigning consignment consignments consigns
        consist consisted consistencies consistency consistent consistently consisting consists
        consolation consolations console consoled consoles consolidate consolidated consolidates
        consolidating consolidation consolidations consoling consonant consonants consort consorted
        consorting consortium consorts conspicuous conspicuously conspiracies conspiracy conspirator
        conspirators conspire conspired conspires conspiring constancy constant constantly constants
        constellation constellations consternation constipation constituencies constituency constituent
        constituents constitute constituted constitutes constituting constitution constitutional
        constitutionally constitutionals constitutions constrain constrained constraining constrains
        constraint constraints constrict constricted constricting constriction constrictions constricts
        construct constructed constructing construction constructions constructive constructs construe
        construed construes construing consul consular consulate consulates consuls consult consultancy
        consultant consultants consultation consultations consulted consulting consults consumable
        consumables consume consumed consumer consumerism consumers consumes consuming consummate
        consummated consummates consummating consumption contact contacted contacting contacts contagion
        contagions contagious contain contained container containers containing contains contaminate
        contaminated contaminates contaminating contamination contemplate contemplated contemplates
        contemplating contemplation contemplative contemplatives contemporaries contemporary contempt
        contemptible contemptuous contend contended contender contenders contending contends content
        contented contenting contention contentions contentious contentment contents contest contestant
        contestants contested contesting contests context contexts contextual contiguous continent
        continental continentals continents contingencies contingency contingent contingents continual
        continually continuation continuations continue continued continues continuing continuity
        continuous continuously continuum contort contorted contorting contortion contortions contorts
        contour contoured contouring contours contraband contraception contraceptive contraceptives
        contract contracted contracting contraction contractions contractor contractors contracts
        contractual contradict contradicted contradicting contradiction contradictions contradictory
        contradicts contraption contraptions contraries contrary contrast contrasted contrasting
        contrasts contravene contravenes contravention contribute contributed contributes contributing
        contribution contributions contributor contributors contributory contrite contrive contrived
        contrives contriving control controllable controlled controller controllers controlling controls
        controversial controversies controversy convalesce convalesced convalescence convalescences
        convalescent convalescents convalesces convalescing convection convene convened convenes
        convenience conveniences convenient conveniently convening convent convention conventional
        conventionally conventions convents converge converged convergence converges converging
        conversant conversation conversational conversations converse conversed conversely converses
        conversing conversion conversions convert converted converter converters convertible
        convertibles converting converts convex convey conveyance conveyances conveyed conveying conveys
        convict convicted convicting conviction convictions convicts convince convinced convinces
        convincing convincingly convoluted convoy convoyed convoying convoys convulse convulsed
        convulses convulsing convulsion convulsions convulsive coo cooed cooing cook cookbook cookbooks
        cooked cooker cookie cookies cooking cooks cool cooled cooler coolers coolest cooling coolly
        cools coop cooped cooper cooperate cooperated cooperates cooperating cooperation cooperative
        cooperatives cooping coops coordinate coordinated coordinates coordinating coordination
        coordinator coos cop cope coped copes copied copier copiers copies coping copious copiously
        copped copper copperhead copperheads coppers copping cops copulate copulation copy copying
        copyright copyrighted copyrighting copyrights coral corals cord corded cordial cordially
        cordials cording cordless cordon cordoned cordoning cordons cords corduroy core cored cores
        coring cork corked corking corks corkscrew corkscrewed corkscrewing corkscrews corn cornea
        corneas corned corner cornered cornering corners cornet cornets cornflakes cornier corniest
        corning cornmeal corns cornstarch corny corollary coronaries coronary coronation coronations
        coroner coroners corporal corporals corporate corporation corporations corps corpse corpses
        corpulent corpus corpuscle corpuscles corral corralled corralling corrals correct corrected
        correcter correctest correcting correction corrections corrective correctly correctness
        corrector corrects correlate correlated correlates correlating correlation correlations
        correspond corresponded correspondence correspondences correspondent correspondents
        corresponding correspondingly corresponds corridor corridors corroborate corroborated
        corroborates corroborating corroboration corrode corroded corrodes corroding corrosion corrosive
        corrosives corrupt corrupted corrupter corruptest corruptible corrupting corruption corruptions
        corrupts corsage corsages corset corseted corseting corsets cortex cosier cosies cosiest cosily
        cosiness cosmetic cosmetics cosmic cosmology cosmonaut cosmonauts cosmopolitan cosmopolitans
        cosmos cosmoses cost costed costing costings costlier costliest costly costs costume costumed
        costumes costuming cosy cot cots cottage cottages cotton cottoned cottoning cottons cottontail
        cottontails cottonwood cottonwoods couch couched couches couching cougar cougars cough coughed
        coughing coughs could council councillor councillors councilor councilors councils counsel
        counseled counseling counselled counselling counsellor counsellors counselor counselors counsels
        count countable countdown countdowns counted countenance countenanced countenances countenancing
        counter counteract counteracted counteracting counteracts counterattack counterattacked
        counterattacking counterattacks counterbalance counterbalanced counterbalances counterbalancing
        counterclockwise countered counterexample counterfeit counterfeited counterfeiting counterfeits
        countering counterpart counterparts counters countersign countersigned countersigning
        countersigns countess countesses counties counting countless countries country countryman
        countrymen countryside countrysides counts county coup couple coupled couples coupling coupon
        coupons coups courage courageous courageously courier couriers course coursed courser courses
        coursing court courted courteous courteously courtesies courtesy courthouse courthouses courting
        courtroom courtrooms courts courtship courtships courtyard courtyards cousin cousins cove
        covenant covenanted covenanting covenants cover coverage covered covering covers covert covertly
        coverts coves covet coveted coveting covetous covets cow coward cowardice cowardly cowards
        cowboy cowboys cowed cower cowered cowering cowers cowgirl cowgirls cowhide cowhides cowing cows
        cox coy coyer coyest coyote coyotes cozier cozies coziest cozily coziness cozy cpa crab crabbed
        crabbier crabbiest crabbing crabby crabs crack cracked cracker crackers cracking crackle
        crackled crackles crackling crackpot crackpots cracks cradle cradled cradles cradling craft
        crafted craftier craftiest craftily crafting crafts craftsman craftsmen crafty crag craggier
        craggiest craggy crags cram crammed cramming cramp cramped cramping cramps crams cranberries
        cranberry crane craned cranes craning cranium craniums crank cranked crankier crankiest cranking
        cranks cranky crap crash crashed crashes crashing crass crasser crassest crate crated crater
        cratered cratering craters crates crating crave craved craves craving cravings crawl crawled
        crawling crawls crayfish crayfishes crayon crayoned crayoning crayons craze crazed crazes
        crazier crazies craziest crazily craziness crazing crazy creak creaked creakier creakiest
        creaking creaks creaky cream creamed creamier creamiest creaming creams creamy crease creased
        creases creasing create created creates creating creation creations creative creatively
        creatives creativity creator creators creature creatures credence credential credentials
        credibility credible credit creditable credited crediting creditor creditors credits credulous
        creed creeds creek creeks creep creepier creepiest creeping creeps creepy cremate cremated
        cremates cremating cremation cremations crepe crepes crept crescendo crescendos crescent
        crescents crest crested crestfallen cresting crests cretin cretinous cretins crevasse crevasses
        crevice crevices crew crewed crewing crews crib cribbed cribbing cribs cricket crickets cried
        cries crime crimes criminal criminally criminals crimson crimsoned crimsoning crimsons cringe
        cringed cringes cringing crinkle crinkled crinkles crinkling cripple crippled cripples crippling
        crises crisis crisp crisped crisper crispest crisping crisply crisps crispy crisscross
        crisscrossed crisscrosses crisscrossing criteria criterion critic critical critically criticise
        criticised criticises criticising criticism criticisms criticize criticized criticizes
        criticizing critics critique critiqued critiques critiquing croak croaked croaking croaks
        crochet crocheted crocheting crochets crock crockery crocks crocodile crocodiles crocus crocuses
        crofts cronies crony crook crooked crookeder crookedest crooking crooks croon crooned crooning
        croons crop cropped cropping crops croquet cross crossbow crossbows crossed crosser crosses
        crossest crossing crossings crossroad crossroads crosswalk crosswalks crossword crosswords
        crotch crotches crouch crouched crouches crouching crow crowbar crowbars crowd crowded crowding
        crowds crowed crowing crown crowned crowning crowns crows crucial crucially crucified crucifies
        crucifix crucifixes crucifixion crucifixions crucify crucifying crude crudely cruder crudest
        crudity cruel crueler cruelest crueller cruellest cruelly cruelties cruelty cruise cruised
        cruiser cruisers cruises cruising crumb crumbed crumbing crumble crumbled crumbles crumblier
        crumbliest crumbling crumbly crumbs crummier crummiest crummy crumple crumpled crumples
        crumpling crunch crunched crunches crunching crunchy crusade crusaded crusader crusaders
        crusades crusading crush crushed crushes crushing crust crustacean crustaceans crusted crustier
        crustiest crusting crusts crusty crutch crutches crux cruxes cry crybabies crybaby crying crypt
        cryptic crypts crystal crystallisation crystallise crystallised crystallises crystallising
        crystallization crystallize crystallized crystallizes crystallizing crystals cub cube cubed
        cubes cubic cubicle cubicles cubing cubs cuckoo cuckoos cucumber cucumbers cuddle cuddled
        cuddles cuddling cuddly cue cued cues cuff cuffed cuffing cuffs cuing cuisine cuisines culinary
        cull culled culling culls culminate culminated culminates culminating culmination culminations
        culpable culprit culprits cult cultivate cultivated cultivates cultivating cultivation cults
        cultural culturally culture cultured cultures culturing cum cumbersome cumming cums cumulative
        cunning cunninger cunningest cunningly cup cupboard cupboards cupful cupfuls cupped cupping cups
        cur curable curator curators curb curbed curbing curbs curd curdle curdled curdles curdling
        curds cure cured cures curfew curfews curing curio curios curiosities curiosity curious
        curiously curl curled curling curls curly currant currants currencies currency current currently
        currents curricula curriculum curried curries curry currying curse cursed curses cursing cursor
        cursory curt curtail curtailed curtailing curtails curtain curtained curtaining curtains curter
        curtest curtsied curtsies curtsy curtsying curvature curvatures curve curved curves curving
        cushion cushioned cushioning cushions custard custards custodian custodians custody custom
        customary customer customers customisation customise customised customises customising
        customization customize customized customizes customizing customs cut cutback cutbacks cute
        cuter cutest cuticle cuticles cutlery cutlet cutlets cuts cutter cutters cutthroat cutthroats
        cutting cuttings cyanide cybernetics cycle cycled cycles cyclic cycling cyclist cyclists cyclone
        cyclones cylinder cylinders cylindrical cymbal cymbals cynic cynical cynicism cynics cypress
        cypresses cyst cysts czar czars dab dabbed dabbing dabble dabbled dabbles dabbling dabs
        dachshund dachshunds dad daddies daddy dads daemon daffodil daffodils daft dagger daggers
        dailies daily daintier dainties daintiest daintily dainty dairies dairy dais daises daisies
        daisy dallied dallies dally dallying dam damage damaged damages damaging dame dames dammed
        damming damn damnation damned damnedest damning damns damp damped dampen dampened dampening
        dampens damper dampest damping dampness damps dams damsel damsels dance danced dancer dancers
        dances dancing dandelion dandelions dandier dandies dandiest dandruff dandy danger dangerous
        dangerously dangers dangle dangled dangles dangling dank danker dankest dapper dapperer
        dapperest dare dared daredevil daredevils dares daring dark darken darkened darkening darkens
        darker darkest darkly darkness darling darlings darn darned darning darns dart darted darting
        darts dash dashboard dashboards dashed dashes dashing dastardly data database databases date
        dated dates dating datum daub daubed daubing daubs daughter daughters daunt daunted daunting
        dauntless daunts dawdle dawdled dawdles dawdling dawn dawned dawning dawns day daybreak daydream
        daydreamed daydreaming daydreams daylight days daytime daze dazed dazes dazing dazzle dazzled
        dazzles dazzling ddt deacon deacons dead deaden deadened deadening deadens deader deadest
        deadlier deadliest deadline deadlines deadlock deadlocked deadlocking deadlocks deadly deaf
        deafer deafest deafness deal dealer dealers dealing dealings deals dealt dean deans dear dearer
        dearest dearly dears dearth dearths death deathbed deathbeds deaths deaves debase debased
        debasement debasements debases debasing debatable debate debated debates debating debaucheries
        debauchery debilitate debilitated debilitates debilitating debilities debility debit debited
        debiting debits debonair debrief debriefed debriefing debriefs debris debt debtor debtors debts
        debug debugged debugger debugging debugs debunk debunked debunking debunks debut debuted
        debuting debuts decade decadence decadent decadents decades decanter decanters decapitate
        decapitated decapitates decapitating decay decayed decaying decays decease deceased deceases
        deceasing deceit deceitful deceitfully deceits deceive deceived deceives deceiving december
        decembers decencies decency decent decently decentralisation decentralise decentralised
        decentralises decentralising decentralization decentralize decentralized decentralizes
        decentralizing deception deceptions deceptive decibel decibels decide decided decidedly decides
        deciding deciduous decimal decimals decimate decimated decimates decimating decipher deciphered
        deciphering deciphers decision decisions decisive decisively deck decked decking decks
        declaration declarations declare declared declares declaring declension decline declined
        declines declining decode decoded decoder decodes decoding decompose decomposed decomposes
        decomposing decomposition decorate decorated decorates decorating decoration decorations
        decorative decorator decorators decorous decorum decoy decoyed decoying decoys decrease
        decreased decreases decreasing decree decreed decreeing decrees decrepit decried decries decry
        decrying dedicate dedicated dedicates dedicating dedication dedications deduce deduced deduces
        deducing deduct deducted deducting deduction deductions deductive deducts deed deeded deeding
        deeds deem deemed deeming deems deep deepen deepened deepening deepens deeper deepest deeply
        deeps deer deface defaced defaces defacing defamation defamatory defame defamed defames defaming
        default defaulted defaulting defaults defeat defeated defeating defeatist defeats defecate
        defecated defecates defecating defect defected defecting defective defectives defects defence
        defenced defenceless defences defencing defend defendant defendants defended defender defenders
        defending defends defense defensed defenseless defenses defensible defensing defensive defer
        deference deferential deferred deferring defers defiance defiant defiantly deficiencies
        deficiency deficient deficit deficits defied defies defile defiled defiles defiling definable
        define defined defines defining definite definitely definition definitions definitive deflate
        deflated deflates deflating deflation deflect deflected deflecting deflection deflections
        deflects deform deformed deforming deformities deformity deforms defraud defrauded defrauding
        defrauds defrost defrosted defrosting defrosts deft defter deftest deftly defunct defy defying
        degenerate degenerated degenerates degenerating degradation degrade degraded degrades degrading
        degree degrees dehydrate dehydrated dehydrates dehydrating deified deifies deify deifying deign
        deigned deigning deigns deities deity deject dejected dejecting dejection dejects delay delayed
        delaying delays delectable delegate delegated delegates delegating delegation delegations delete
        deleted deleterious deletes deleting deletion deletions deli deliberate deliberated deliberately
        deliberates deliberating deliberation deliberations delicacies delicacy delicate delicately
        delicatessen delicatessens delicious deliciously delight delighted delightful delighting
        delights delimit delimited delimiter delimiters delimiting delimits delinquencies delinquency
        delinquent delinquents delirious deliriously delirium deliriums delis deliver deliverance
        delivered deliveries delivering delivers delivery delta deltas delude deluded deludes deluding
        deluge deluged deluges deluging delusion delusions deluxe delve delved delves delving demagogue
        demagogues demand demanded demanding demands demean demeaned demeaning demeanor demeanour
        demeans demented dementia demerit demerits demise demised demises demising democracies democracy
        democrat democratic democratically democrats demolish demolished demolishes demolishing
        demolition demolitions demon demons demonstrably demonstrate demonstrated demonstrates
        demonstrating demonstration demonstrations demonstrative demonstratives demonstrator
        demonstrators demoralise demoralised demoralises demoralising demoralize demoralized demoralizes
        demoralizing demote demoted demotes demoting demotion demotions demount demure demurely demurer
        demurest den denial denials denied denies denigrate denim denims denomination denominations
        denominator denominators denote denoted denotes denoting denounce denounced denounces denouncing
        dens dense densely denser densest densities density dent dental dented denting dentist dentistry
        dentists dents denunciation denunciations deny denying deodorant deodorants deodorise deodorised
        deodorises deodorising deodorize deodorized deodorizes deodorizing depart departed departing
        department departmental departments departs departure departures depend dependable dependant
        dependants depended dependence dependencies dependency dependent dependents depending depends
        depict depicted depicting depiction depicts deplete depleted depletes depleting deplorable
        deplore deplored deplores deploring deport deportation deportations deported deporting
        deportment deports depose deposed deposes deposing deposit deposited depositing deposits depot
        depots deprave depraved depraves depraving depravities depravity deprecate deprecated deprecates
        deprecating depreciate depreciated depreciates depreciating depreciation depress depressed
        depresses depressing depressingly depression depressions deprivation deprivations deprive
        deprived deprives depriving depth depths deputies deputy derail derailed derailing derailment
        derailments derails derange deranged deranges deranging derelict derelicts deride derided
        derides deriding derision derivation derivations derivative derivatives derive derived derives
        deriving derogatory derrick derricks descend descendant descendants descended descendent
        descending descends descent descents describable describe described describes describing
        description descriptions descriptive descriptor descriptors desecrate desecrated desecrates
        desecrating desecration desegregation desert deserted deserter deserters deserting deserts
        deserve deserved deserves deserving design designate designated designates designating
        designation designations designed designer designers designing designs desirability desirable
        desire desired desires desiring desirous desist desisted desisting desists desk desks desktop
        desolate desolated desolates desolating desolation despair despaired despairing despairs
        desperate desperately desperation despicable despise despised despises despising despite
        despondent despot despotic despots dessert desserts destabilise destabilize destination
        destinations destine destined destines destinies destining destiny destitute destitution destroy
        destroyed destroyer destroyers destroying destroys destruction destructive detach detachable
        detached detaches detaching detachment detachments detail detailed detailing details detain
        detained detaining detains detect detectable detected detecting detection detective detectives
        detector detectors detects detention detentions deter detergent detergents deteriorate
        deteriorated deteriorates deteriorating deterioration determinable determination determinations
        determine determined determines determining determinism deterministic deterred deterrent
        deterrents deterring deters detest detested detesting detests dethrone dethroned dethrones
        dethroning detonate detonated detonates detonating detonation detonations detonator detonators
        detour detoured detouring detours detract detracted detracting detracts detriment detrimental
        detriments devalue devastate devastated devastates devastating devastation develop developed
        developer developers developing development developments develops deviant deviate deviated
        deviates deviating deviation deviations device devices devil deviled deviling devilled devilling
        devils devious devise devised devises devising devoid devolution devolve devolved devolves
        devolving devote devoted devotee devotees devotes devoting devotion devotions devour devoured
        devouring devours devout devouter devoutest devoutly dew dexterity dexterous diabetes diabetic
        diabetics diabolical diagnose diagnosed diagnoses diagnosing diagnosis diagnostic diagnostics
        diagonal diagonally diagonals diagram diagrammed diagramming diagrams dial dialect dialects
        dialed dialing dialings dialled dialling diallings dialog dialogue dialogues dials diameter
        diameters diametrically diamond diamonds diaper diapered diapering diapers diaphragm diaphragms
        diaries diarrhea diarrhoea diary diatribe dice diced dices dicing dictate dictated dictates
        dictating dictation dictations dictator dictatorial dictators dictatorship dictatorships diction
        dictionaries dictionary did die died dies diesel dieseled dieseling diesels diet dietaries
        dietary dieted dieting diets differ differed difference differences different differential
        differentiate differentiated differentiates differentiating differentiation differently
        differing differs difficult difficulties difficulty diffuse diffused diffuses diffusing
        diffusion dig digest digested digestible digesting digestion digestions digestive digests
        digging digit digital digitally digitise digitised digitises digitising digitize digitized
        digitizes digitizing digits dignified dignifies dignify dignifying dignitaries dignitary
        dignities dignity digress digressed digresses digressing digression digressions digs dike diked
        dikes diking dilapidated dilate dilated dilates dilating dilation dilemma dilemmas diligence
        diligent diligently dill dills dilute diluted dilutes diluting dilution dim dime dimension
        dimensional dimensions dimer dimes diminish diminished diminishes diminishing diminutive
        diminutives dimly dimmed dimmer dimmest dimming dimple dimpled dimples dimpling dims din dine
        dined diner diners dines dinghies dinghy dingier dingiest dingy dining dinned dinner dinnered
        dinnering dinners dinning dinosaur dinosaurs dins diocese dioceses dioxide dip diphtheria
        diphthong diphthongs diploma diplomacy diplomas diplomat diplomata diplomatic diplomatically
        diplomats dipped dipping dips dire direct directed directer directest directing direction
        directions directive directives directly directness director directories directors directory
        directs direr direst dirge dirges dirt dirtied dirtier dirties dirtiest dirty dirtying
        disabilities disability disable disabled disables disabling disadvantage disadvantaged
        disadvantageous disadvantages disadvantaging disagree disagreeable disagreeably disagreed
        disagreeing disagreement disagreements disagrees disallow disallowed disallowing disallows
        disambiguate disappear disappearance disappearances disappeared disappearing disappears
        disappoint disappointed disappointing disappointment disappointments disappoints disapproval
        disapprove disapproved disapproves disapproving disarm disarmament disarmed disarming disarms
        disarray disarrayed disarraying disarrays disaster disasters disastrous disavow disavowed
        disavowing disavows disband disbanded disbanding disbands disbelief disbelieve disbelieved
        disbelieves disbelieving disburse disbursed disbursement disbursements disburses disbursing disc
        discard discarded discarding discards discern discerned discernible discerning discerns
        discharge discharged discharges discharging disciple disciples disciplinarian disciplinarians
        disciplinary discipline disciplined disciplines disciplining disclaim disclaimed disclaimer
        disclaiming disclaims disclose disclosed discloses disclosing disclosure disclosures disco
        discolor discoloration discolorations discolored discoloring discolors discolour discolouration
        discolourations discoloured discolouring discolours discomfort discomforted discomforting
        discomforts disconcert disconcerted disconcerting disconcerts disconnect disconnected
        disconnecting disconnects disconsolate disconsolately discontent discontented discontenting
        discontents discontinue discontinued discontinues discontinuing discontinuity discord discordant
        discorded discording discords discos discount discounted discounting discounts discourage
        discouraged discouragement discouragements discourages discouraging discourse discoursed
        discourses discoursing discourteous discourtesies discourtesy discover discovered discoveries
        discovering discovers discovery discredit discredited discrediting discredits discreet
        discreeter discreetest discreetly discrepancies discrepancy discrete discretion discretionary
        discriminate discriminated discriminates discriminating discrimination discriminatory discs
        discus discuses discuss discussed discusses discussing discussion discussions disdain disdained
        disdainful disdaining disdains disease diseased diseases disembark disembarkation disembarked
        disembarking disembarks disenchantment disengage disengaged disengages disengaging disentangle
        disentangled disentangles disentangling disfavor disfavored disfavoring disfavors disfavour
        disfavoured disfavouring disfavours disfigure disfigured disfigures disfiguring disgrace
        disgraced disgraceful disgraces disgracing disgruntle disgruntled disgruntles disgruntling
        disguise disguised disguises disguising disgust disgusted disgusting disgustingly disgusts dish
        dishearten disheartened disheartening disheartens dished dishes dishing dishonest dishonestly
        dishonesty dishonor dishonorable dishonored dishonoring dishonors dishonour dishonourable
        dishonoured dishonouring dishonours dishwasher dishwashers disillusion disillusioned
        disillusioning disillusionment disillusions disincentive disinfect disinfectant disinfectants
        disinfected disinfecting disinfects disingenuous disinherit disinherited disinheriting
        disinherits disintegrate disintegrated disintegrates disintegrating disintegration disinterested
        disjoint disjointed disjointing disjoints disk disks dislike disliked dislikes disliking
        dislocate dislocated dislocates dislocating dislocation dislocations dislodge dislodged
        dislodges dislodging disloyal disloyalty dismal dismally dismantle dismantled dismantles
        dismantling dismay dismayed dismaying dismays dismember dismembered dismembering dismembers
        dismiss dismissal dismissals dismissed dismisses dismissing dismissive dismount dismounted
        dismounting dismounts disobedience disobedient disobey disobeyed disobeying disobeys disorder
        disordered disordering disorderly disorders disown disowned disowning disowns disparage
        disparaged disparages disparaging disparate disparities disparity dispassionate dispassionately
        dispatch dispatched dispatches dispatching dispel dispelled dispelling dispels dispensaries
        dispensary dispensation dispensations dispense dispensed dispenser dispensers dispenses
        dispensing dispersal disperse dispersed disperses dispersing dispersion displace displaced
        displacement displacements displaces displacing display displayed displaying displays displease
        displeased displeases displeasing displeasure disposable disposables disposal disposals dispose
        disposed disposes disposing disposition dispositions dispossess dispossessed dispossesses
        dispossessing disproportionate disprove disproved disproves disproving dispute disputed disputes
        disputing disqualified disqualifies disqualify disqualifying disquiet disquieted disquieting
        disquiets disregard disregarded disregarding disregards disrepair disreputable disrepute
        disrespect disrespected disrespectful disrespecting disrespects disrupt disrupted disrupting
        disruption disruptions disruptive disrupts dissatisfaction dissatisfied dissatisfies dissatisfy
        dissatisfying dissect dissected dissecting dissection dissections dissects disseminate
        disseminated disseminates disseminating dissemination dissension dissensions dissent dissented
        dissenter dissenters dissenting dissents dissertation dissertations disservice disservices
        dissident dissidents dissimilar dissimilarities dissimilarity dissipate dissipated dissipates
        dissipating dissipation dissociate dissociated dissociates dissociating dissociation dissolute
        dissolution dissolve dissolved dissolves dissolving dissonance dissonances dissuade dissuaded
        dissuades dissuading distance distanced distances distancing distant distantly distaste
        distasteful distastes distend distended distending distends distil distill distillation
        distillations distilled distiller distilleries distillers distillery distilling distills distils
        distinct distincter distinctest distinction distinctions distinctive distinctively distinctly
        distinguish distinguishable distinguished distinguishes distinguishing distort distorted
        distorter distorting distortion distortions distorts distract distracted distracting distraction
        distractions distracts distraught distress distressed distresses distressing distressingly
        distribute distributed distributes distributing distribution distributions distributor
        distributors district districts distrust distrusted distrustful distrusting distrusts disturb
        disturbance disturbances disturbed disturbing disturbs disuse disused disuses disusing ditch
        ditched ditches ditching dither dithered dithering dithers ditties ditto dittoed dittoing dittos
        ditty dive dived diver diverge diverged divergence divergences divergent diverges diverging
        divers diverse diversified diversifies diversify diversifying diversion diversions diversities
        diversity divert diverted diverting diverts dives divest divested divesting divests divide
        divided dividend dividends divides dividing divine divined diviner divines divinest diving
        divining divinities divinity divisible division divisions divisive divisor divisors divorce
        divorced divorces divorcing divulge divulged divulges divulging dizzied dizzier dizzies dizziest
        dizziness dizzy dizzying dna docile dock docked docking docks doctor doctorate doctored
        doctoring doctors doctrine doctrines document documentaries documentary documentation documented
        documenting documents dodge dodged dodges dodging dodo doe doer doers does dog dogged doggedly
        doggerel dogging doghouse doghouses dogma dogmas dogmatic dogs dogwood dogwoods doilies doily
        doing doldrums dole doled doleful dolefully doles doling doll dollar dollars dolled dollies
        dolling dolls dolly dolphin dolphins domain domains dome domed domes domestic domesticate
        domesticated domesticates domesticating domesticity domestics domicile domiciled domiciles
        domiciling dominance dominant dominants dominate dominated dominates dominating domination
        doming dominion dominions domino dominoes don donate donated donates donating donation donations
        done donkey donkeys donor donors dons doodle doodled doodles doodling doom doomed dooming dooms
        door doorman doormen doors doorstep doorsteps doorway doorways dope doped dopes dopey dopier
        dopiest doping dormant dormitories dormitory dorsal dos dose dosed doses dosing dot dote doted
        dotes doting dots dotted dotting double doubled doubles doubling doubly doubt doubted doubtful
        doubtfully doubting doubtless doubts dough doughnut doughnuts dour dourer dourest douse doused
        douses dousing dove doves dowdier dowdies dowdiest dowdy down downcast downed downfall downfalls
        downgrade downgraded downgrades downgrading downhearted downhill downhills downier downiest
        downing downpour downpours downright downs downstairs downstream downtown downward downwards
        downy dowries dowry doze dozed dozen dozens dozes dozing drab drabber drabbest drabs draconian
        draft drafted draftier draftiest drafting drafts draftsman draftsmen drafty drag dragged
        dragging dragon dragonflies dragonfly dragons drags drain drainage drained draining drains drama
        dramas dramatic dramatically dramatisation dramatisations dramatise dramatised dramatises
        dramatising dramatist dramatists dramatization dramatizations dramatize dramatized dramatizes
        dramatizing drank drape draped draperies drapery drapes draping drastic drastically draught
        draughtier draughtiest draughts draughtsman draughtsmen draughty draw drawback drawbacks
        drawbridge drawbridges drawer drawers drawing drawings drawl drawled drawling drawls drawn draws
        dread dreaded dreadful dreadfully dreading dreads dream dreamed dreamer dreamers dreamier
        dreamiest dreaming dreams dreamt dreamy drearier dreariest dreary dredge dredged dredges
        dredging dregs drench drenched drenches drenching dress dressed dresser dressers dresses
        dressier dressiest dressing dressings dressmaker dressmakers dressy drew dribble dribbled
        dribbles dribbling dried drier driers dries driest drift drifted drifting drifts driftwood drill
        drilled drilling drills drily drink drinkable drinker drinkers drinking drinks drip dripped
        dripping drips drive drivel driveled driveling drivelled drivelling drivels driven driver
        drivers drives driveway driveways driving drizzle drizzled drizzles drizzling droll droller
        drollest drone droned drones droning drool drooled drooling drools droop drooped drooping droops
        drop dropout dropouts dropped dropping droppings drops dross drought droughts drove droves drown
        drowned drowning drowns drowse drowsed drowses drowsier drowsiest drowsiness drowsing drowsy
        drudge drudged drudgery drudges drudging drug drugged drugging druggist druggists drugs
        drugstore drugstores drum drummed drummer drummers drumming drums drumstick drumsticks drunk
        drunkard drunkards drunken drunkenly drunkenness drunker drunkest drunks dry dryer dryers drying
        dryly dryness drys dual dualism dub dubbed dubbing dubious dubiously dubs duchess duchesses duck
        ducked ducking duckling ducklings ducks duct ducts dud dude duded dudes duding duds due duel
        dueled dueling duelled duelling duellings duels dues duet duets duff dug dugout dugouts duke
        dukes dull dulled duller dullest dulling dullness dulls dully duly dumb dumbbell dumbbells
        dumber dumbest dumbfound dumbfounded dumbfounding dumbfounds dummies dummy dump dumped dumpier
        dumpiest dumping dumpling dumplings dumps dumpster dumpy dunce dunces dune dunes dung dunged
        dungeon dungeons dunging dungs dunk dunked dunking dunks dunno duo dupe duped dupes duping
        duplex duplexes duplicate duplicated duplicates duplicating duplication duplicity durability
        durable duration duress during dusk duskier duskiest dusky dust dustbin dusted dustier dustiest
        dusting dustmen dustpan dustpans dusts dusty dutch duties dutiful dutifully duty duvet dwarf
        dwarfed dwarfing dwarfs dwell dweller dwellers dwelling dwellings dwells dwelt dwindle dwindled
        dwindles dwindling dye dyed dyeing dyes dying dyked dyking dynamic dynamical dynamically
        dynamics dynamite dynamited dynamites dynamiting dynamo dynamos dynasties dynasty dysentery
        dyslexia each eager eagerer eagerest eagerly eagerness eagle eagles ear earache earaches eardrum
        eardrums earl earlier earliest earls early earmark earmarked earmarking earmarks earn earned
        earner earners earnest earnestly earnestness earnests earning earnings earns earring earrings
        ears earshot earth earthed earthier earthiest earthing earthlier earthliest earthly earthquake
        earthquakes earths earthworm earthworms earthy ease eased easel easels eases easier easiest
        easily easing east easter easterlies easterly eastern easters eastward easy easygoing eat eaten
        eater eating eats eave eaves eavesdrop eavesdropped eavesdropping eavesdrops ebb ebbed ebbing
        ebbs ebonies ebony eccentric eccentricities eccentricity eccentrics ecclesiastical echo echoed
        echoes echoing eclectic eclipse eclipsed eclipses eclipsing ecological ecologically ecologist
        ecologists ecology economic economical economically economics economies economise economised
        economises economising economist economists economize economized economizes economizing economy
        ecosystem ecosystems ecstasies ecstasy ecstatic ecumenical eczema eddied eddies eddy eddying
        edge edged edger edges edgewise edgier edgiest edging edgy edible edibles edict edicts edifice
        edifices edit edited editing edition editions editor editorial editorials editors editorship
        edits educate educated educates educating education educational educations educator educators
        eel eels eerie eerier eeriest effect effected effecting effective effectively effectiveness
        effects effectual effeminate effervescent efficiencies efficiency efficient efficiently effigies
        effigy effort effortless effortlessly efforts effusive effusively egalitarian egg egged egging
        eggplant eggplants eggs ego egocentric egoism egos egotism egotist egotists eigenvalue eight
        eighteen eighteens eighteenth eighteenths eighth eighths eighties eightieth eightieths eights
        eighty either ejaculate ejaculated ejaculates ejaculating ejaculation ejaculations eject ejected
        ejecting ejection ejections ejects eke eked ekes eking elaborate elaborated elaborately
        elaborates elaborating elaboration elaborations elapse elapsed elapses elapsing elastic
        elasticity elastics elation elbow elbowed elbowing elbows elder elderly elders eldest elect
        elected electing election elections elective electives elector electoral electorate electorates
        electors electric electrical electrically electrician electricians electricity electrified
        electrifies electrify electrifying electrocute electrocuted electrocutes electrocuting
        electrocution electrocutions electrode electrodes electrolysis electromagnetic electron
        electronic electronically electronics electrons electrostatic elects elegance elegant elegantly
        elegies elegy element elemental elementary elements elephant elephants elevate elevated elevates
        elevating elevation elevations elevator elevators eleven elevens eleventh elevenths elf elicit
        elicited eliciting elicits eligibility eligible eliminate eliminated eliminates eliminating
        elimination eliminations elite elites elitism elitist elk elks ellipse ellipses ellipsis
        elliptic elliptical elm elms elongate elongated elongates elongating elope eloped elopement
        elopements elopes eloping eloquence eloquent eloquently else elsewhere elucidate elude eluded
        eludes eluding elusive elves email emailed emailing emails emanate emanated emanates emanating
        emancipate emancipated emancipates emancipating emancipation embalm embalmed embalming embalms
        embankment embankments embargo embargoed embargoes embargoing embark embarked embarking embarks
        embarrass embarrassed embarrasses embarrassing embarrassment embarrassments embassies embassy
        embed embedded embedding embeds embellish embellished embellishes embellishing embellishment
        embellishments ember embers embezzle embezzled embezzlement embezzles embezzling embitter
        embittered embittering embitters emblem emblems embodied embodies embodiment embody embodying
        emboss embossed embosses embossing embrace embraced embraces embracing embroider embroidered
        embroideries embroidering embroiders embroidery embryo embryonic embryos emerald emeralds emerge
        emerged emergence emergencies emergency emergent emerges emerging emigrant emigrants emigrate
        emigrated emigrates emigrating emigration emigrations eminence eminences eminent eminently emir
        emirs emissaries emissary emission emissions emit emits emitted emitting emotion emotional
        emotionally emotions emotive empathy emperor emperors emphases emphasis emphasise emphasised
        emphasises emphasising emphasize emphasized emphasizes emphasizing emphatic emphatically
        emphysema empire empires empirical employ employed employee employees employer employers
        employing employment employments employs emporium emporiums empower empowered empowering
        empowers empress empresses emptied emptier empties emptiest emptiness empty emptying emulate
        emulated emulates emulating emulation emulations emulator emulators emulsion emulsions enable
        enabled enables enabling enact enacted enacting enactment enactments enacts enamel enameled
        enameling enamelled enamelling enamellings enamels encapsulate encapsulated encapsulates
        encapsulating encase encased encases encasing enchant enchanted enchanting enchantment
        enchantments enchants encircle encircled encircles encircling enclose enclosed encloses
        enclosing enclosure enclosures encode encoded encodes encoding encompass encompassed encompasses
        encompassing encore encored encores encoring encounter encountered encountering encounters
        encourage encouraged encouragement encouragements encourages encouraging encroach encroached
        encroaches encroaching encrypted encryption encumber encumbered encumbering encumbers
        encumbrance encumbrances encyclopaedia encyclopaedias encyclopedia encyclopedias end endanger
        endangered endangering endangers endear endeared endearing endearment endearments endears
        endeavor endeavored endeavoring endeavors endeavour endeavoured endeavouring endeavours ended
        endemic endemics ending endings endive endives endless endlessly endorse endorsed endorsement
        endorsements endorses endorsing endow endowed endowing endowment endowments endows ends
        endurance endure endured endures enduring endways enema enemas enemies enemy energetic
        energetically energies energy enforce enforced enforcement enforces enforcing engage engaged
        engagement engagements engages engaging engender engendered engendering engenders engine
        engineer engineered engineering engineers engines england english englisher englishes engrave
        engraved engraver engravers engraves engraving engravings engross engrossed engrosses engrossing
        engulf engulfed engulfing engulfs enhance enhanced enhancement enhancements enhances enhancing
        enigma enigmas enigmatic enjoy enjoyable enjoyed enjoying enjoyment enjoyments enjoys enlarge
        enlarged enlargement enlargements enlarges enlarging enlighten enlightened enlightening
        enlightenment enlightens enlist enlisted enlisting enlistment enlistments enlists enliven
        enlivened enlivening enlivens enmities enmity enormities enormity enormous enormously enough
        enquire enquired enquires enquiries enquiring enquiry enrage enraged enrages enraging enrich
        enriched enriches enriching enrichment enrol enroll enrolled enrolling enrollment enrollments
        enrolls enrolment enrolments enrols ensemble ensembles enshrine enshrined enshrines enshrining
        ensign ensigns enslave enslaved enslaves enslaving ensue ensued ensues ensuing ensure ensured
        ensures ensuring entail entailed entailing entails entangle entangled entanglement entanglements
        entangles entangling enter entered entering enterprise enterprises enterprising enters entertain
        entertained entertainer entertainers entertaining entertainment entertainments entertains
        enthral enthrall enthralled enthralling enthralls enthrals enthusiasm enthusiasms enthusiast
        enthusiastic enthusiastically enthusiasts entice enticed enticement enticements entices enticing
        entire entirely entirety entities entitle entitled entitles entitling entity entomologist
        entomologists entomology entrails entrance entranced entrances entrancing entrant entrants
        entrap entrapped entrapping entraps entreat entreated entreaties entreating entreats entreaty
        entrench entrenched entrenches entrenching entries entropy entrust entrusted entrusting entrusts
        entry entwine entwined entwines entwining enumerate enumerated enumerates enumerating
        enumeration enunciate enunciated enunciates enunciating enunciation envelop envelope enveloped
        envelopes enveloping envelops enviable envied envies envious enviously environment environmental
        environmentally environments environs envisage envisaged envisages envisaging envoy envoys envy
        envying enzyme enzymes eon eons epaulet epaulets epaulette epaulettes ephemeral epic epics
        epidemic epidemics epidermis epidermises epilepsy epileptic epileptics epilogue epilogues
        episode episodes epitaph epitaphs epithet epithets epitome epitomes epoch epochs epsilon equal
        equaled equaling equalise equalised equalises equalising equality equalize equalized equalizes
        equalizing equalled equalling equally equals equanimity equate equated equates equating equation
        equations equator equatorial equators equestrian equestrians equilateral equilaterals
        equilibrium equine equines equinox equinoxes equip equipment equipped equipping equips equitable
        equities equity equivalence equivalent equivalently equivalents equivocal era eradicate
        eradicated eradicates eradicating eras erase erased eraser erasers erases erasing erasure erect
        erected erecting erection erections erects ergo ergonomic erode eroded erodes eroding erosion
        erotic err errand errands errant erratic erratically erred erring erroneous erroneously error
        errors errs erstwhile erudite erupt erupted erupting eruption eruptions erupts escalate
        escalated escalates escalating escalation escalator escalators escapade escapades escape escaped
        escapes escaping escapism escort escorted escorting escorts eskimo eskimos esophagi esophagus
        esoteric especial especially espionage essay essayed essaying essays essence essences essential
        essentially essentials establish established establishes establishing establishment
        establishments estate estates esteem esteemed esteeming esteems estimate estimated estimates
        estimating estimation estimations estrangement estrangements etch etched etches etching etchings
        eternal eternally eternities eternity ether ethereal ethic ethical ethically ethics ethnic
        ethnics ethos etiquette etymological etymologies etymology eulogies eulogise eulogised eulogises
        eulogising eulogize eulogized eulogizes eulogizing eulogy euphemism euphemisms eureka europe
        european europeans euthanasia evacuate evacuated evacuates evacuating evacuation evacuations
        evade evaded evades evading evaluate evaluated evaluates evaluating evaluation evaluations
        evangelical evangelicals evangelism evangelist evangelistic evangelists evaporate evaporated
        evaporates evaporating evaporation evasion evasions evasive eve even evened evener evenest
        evening evenings evenly evenness evens event eventful events eventual eventualities eventuality
        eventually ever evergreen evergreens everlasting everlastings evermore every everybody everyday
        everyone everything everywhere eves evict evicted evicting eviction evictions evicts evidence
        evidenced evidences evidencing evident evidently evil eviler evilest eviller evillest evils
        evocative evoke evoked evokes evoking evolution evolutionary evolve evolved evolves evolving ewe
        ewes exacerbate exacerbated exacerbates exacerbating exact exacted exacter exactest exacting
        exactly exacts exaggerate exaggerated exaggerates exaggerating exaggeration exaggerations exalt
        exaltation exalted exalting exalts exam examination examinations examine examined examiner
        examiners examines examining example exampled examples exampling exams exasperate exasperated
        exasperates exasperating exasperation excavate excavated excavates excavating excavation
        excavations exceed exceeded exceeding exceedingly exceeds excel excelled excellence excellent
        excellently excelling excels except excepted excepting exception exceptional exceptionally
        exceptions excepts excerpt excerpted excerpting excerpts excess excesses excessive excessively
        exchange exchanged exchanges exchanging excise excised excises excising excitable excite excited
        excitement excitements excites exciting exclaim exclaimed exclaiming exclaims exclamation
        exclamations exclude excluded excludes excluding exclusion exclusive exclusively exclusives
        excommunicate excommunicated excommunicates excommunicating excommunication excommunications
        excrement excrete excreted excretes excreting excruciating excursion excursions excusable excuse
        excused excuses excusing executable execute executed executes executing execution executioner
        executioners executions executive executives executor executors exemplary exemplified
        exemplifies exemplify exemplifying exempt exempted exempting exemption exemptions exempts
        exercise exercised exercises exercising exert exerted exerting exertion exertions exerts exhale
        exhaled exhales exhaling exhaust exhausted exhausting exhaustion exhaustive exhausts exhibit
        exhibited exhibiting exhibition exhibitions exhibits exhilarate exhilarated exhilarates
        exhilarating exhilaration exhort exhortation exhortations exhorted exhorting exhorts exhume
        exhumed exhumes exhuming exile exiled exiles exiling exist existed existence existences existent
        existential existentially existing exists exit exited exiting exits exodus exoduses exonerate
        exonerated exonerates exonerating exoneration exorbitant exotic exotics expand expandable
        expanded expanding expands expanse expanses expansion expansions expansive expatriate
        expatriated expatriates expatriating expect expectancy expectant expectation expectations
        expected expecting expects expediencies expediency expedient expedients expedite expedited
        expedites expediting expedition expeditions expel expelled expelling expels expend expendable
        expendables expended expending expenditure expenditures expends expense expenses expensive
        experience experienced experiences experiencing experiment experimental experimentally
        experimentation experimented experimenting experiments expert expertise expertly experts
        expiration expire expired expires expiring expiry explain explained explaining explains
        explanation explanations explanatory expletive expletives explicable explicit explicitly explode
        exploded explodes exploding exploit exploitation exploited exploiting exploits exploration
        explorations explore explored explorer explorers explores exploring explosion explosions
        explosive explosives exponent exponential exponentially exponents export exported exporter
        exporters exporting exports expose exposed exposes exposing exposition expositions exposure
        exposures expound expounded expounding expounds express expressed expresses expressing
        expression expressions expressive expressively expressly expressway expressways expulsion
        expulsions exquisite extant extemporaneous extend extended extending extends extension
        extensions extensive extensively extent extents exterior exteriors exterminate exterminated
        exterminates exterminating extermination exterminations external externally externals extinct
        extincted extincting extinction extinctions extincts extinguish extinguished extinguisher
        extinguishers extinguishes extinguishing extol extolled extolling extols extort extorted
        extorting extortion extortionate extorts extra extract extracted extracting extraction
        extractions extracts extracurricular extradite extradited extradites extraditing extradition
        extraditions extraneous extraordinarily extraordinary extrapolate extrapolated extrapolates
        extrapolating extrapolation extrapolations extras extraterrestrial extraterrestrials
        extravagance extravagances extravagant extravagantly extreme extremely extremer extremes
        extremest extremist extremists extremities extremity extricate extricated extricates extricating
        extrovert extroverts exuberance exuberant exude exuded exudes exuding exult exultant exultation
        exulted exulting exults eye eyeball eyeballed eyeballing eyeballs eyebrow eyebrows eyed eyeing
        eyelash eyelashes eyelid eyelids eyes eyesight eyesore eyesores eyewitness eyewitnesses fable
        fables fabric fabricate fabricated fabricates fabricating fabrication fabrications fabrics
        fabulous facade facades face faced faceless faces facet faceted faceting facetious facets facial
        facials facile facilitate facilitated facilitates facilitating facilities facility facing
        facsimile facsimiled facsimileing facsimiles fact faction factions factor factored factorial
        factories factoring factorisation factorization factors factory facts factual factually
        faculties faculty fad fade faded fades fading fads faeces faggot faggots fagot fagots fahrenheit
        fail failed failing failings fails failure failures faint fainted fainter faintest fainting
        faintly faints fair fairer fairest fairies fairly fairness fairs fairy faith faithful faithfully
        faithfulness faithfuls faithless faiths fake faked fakes faking falcon falcons fall fallacies
        fallacious fallacy fallen fallible falling fallout falls false falsehood falsehoods falsely
        falser falsest falsetto falsettos falsification falsifications falsified falsifies falsify
        falsifying falsities falsity falter faltered faltering falters fame famed familiar familiarise
        familiarised familiarises familiarising familiarity familiarize familiarized familiarizes
        familiarizing familiars families family famine famines famous fan fanatic fanatical fanatics
        fancied fancier fancies fanciest fanciful fancy fancying fanfare fanfares fang fangs fanned
        fanning fans fantasied fantasies fantastic fantastically fantasy fantasying far faraway farce
        farces fare fared fares farewell farewells faring farm farmed farmer farmers farming farmland
        farms farther farthest fascinate fascinated fascinates fascinating fascination fascinations
        fascism fascist fascists fashion fashionable fashionably fashioned fashioning fashions fast
        fasted fasten fastened fastener fasteners fastening fastenings fastens faster fastest fastidious
        fasting fasts fat fatal fatalistic fatalities fatality fatally fate fated fateful fates father
        fathered fatherhood fathering fatherland fatherlands fatherly fathers fathom fathomed fathoming
        fathoms fatigue fatigued fatigues fatiguing fating fats fatten fattened fattening fattens fatter
        fattest fattier fatties fattiest fatty fatuous faucet faucets fault faulted faultier faultiest
        faulting faultless faults faulty fauna faunas favor favorable favorably favored favoring
        favorite favorites favoritism favors favour favourable favourably favoured favouring favourite
        favourites favouritism favours fawn fawned fawning fawns faze fazed fazes fazing fbi fear feared
        fearful fearfully fearing fearless fearlessly fears fearsome feasibility feasible feast feasted
        feasting feasts feat feather feathered featherier featheriest feathering feathers feathery feats
        feature featured features featuring februaries february feces fed federal federalism federalist
        federalists federals federation federations feds fee feeble feebler feeblest feed feedback
        feeder feeders feeding feeds feel feeler feelers feeling feelings feels fees feet feign feigned
        feigning feigns feint feinted feinting feints feline felines fell felled feller fellest felling
        fellow fellows fellowship fellowships fells felon felonies felons felony felt felted felting
        felts female females feminine feminines femininity feminism feminist feminists fen fence fenced
        fences fencing fend fended fender fenders fending fends ferment fermentation fermented
        fermenting ferments fern ferns ferocious ferociously ferocity ferret ferreted ferreting ferrets
        ferried ferries ferry ferrying fertile fertilisation fertilise fertilised fertiliser fertilisers
        fertilises fertilising fertility fertilization fertilize fertilized fertilizer fertilizers
        fertilizes fertilizing fervent fervently fervor fervour fester festered festering festers
        festival festivals festive festivities festivity festoon festooned festooning festoons fetch
        fetched fetches fetching feted fetid feting fetish fetishes fetter fettered fettering fetters
        fetus fetuses feud feudal feudalism feuded feuding feuds fever feverish feverishly fevers few
        fewer fewest fez fezzes fiasco fiascoes fib fibbed fibber fibbers fibbing fiber fiberglass
        fibers fibre fibreglass fibres fibs fiche fickle fickler ficklest fiction fictional fictions
        fictitious fiddle fiddled fiddler fiddlers fiddles fiddling fiddly fidelity fidget fidgeted
        fidgeting fidgets fidgety field fielded fielding fields fiend fiendish fiendishly fiends fierce
        fiercely fierceness fiercer fiercest fierier fieriest fiery fiesta fiestas fifteen fifteens
        fifteenth fifteenths fifth fifths fifties fiftieth fiftieths fifty fig fight fighter fighters
        fighting fights figment figments figs figurative figuratively figure figured figurehead
        figureheads figures figuring filament filaments filch filched filches filching file filed files
        filet filing fill filled filler fillet filleted filleting fillets fillies filling fills filly
        film filmed filmier filmiest filming films filmy filter filtered filtering filters filth
        filthier filthiest filthy fin final finale finales finalise finalised finalises finalising
        finalist finalists finality finalize finalized finalizes finalizing finally finals finance
        financed finances financial financially financier financiers financing finch finches find
        finding findings finds fine fined finely finer fines finesse finessed finesses finessing finest
        finger fingered fingering fingernail fingernails fingerprint fingerprinted fingerprinting
        fingerprints fingers fingertip fingertips finickier finickiest finicky fining finish finished
        finishes finishing finite fins fir fire firearm firearms firecracker firecrackers fired
        firefighter firefighters fireflies firefly fireman firemen fireplace fireplaces fireproof
        fireproofed fireproofing fireproofs fires fireside firesides firewood firework fireworks firing
        firm firmed firmer firmest firming firmly firmness firms firmware firs first firsthand firstly
        firsts fiscal fiscals fish fished fisher fisheries fisherman fishermen fishery fishes fishier
        fishiest fishing fishy fission fissure fissures fist fists fit fitful fitness fits fitted fitter
        fittest fitting fittings five fiver fives fix fixable fixation fixations fixed fixes fixing
        fixture fixtures fizz fizzed fizzes fizzing fizzle fizzled fizzles fizzling fizzy flabbier
        flabbiest flabby flag flagged flagging flagpole flagpoles flagrant flagrantly flags flagship
        flagships flagstone flagstones flail flailed flailing flails flair flairs flak flake flaked
        flakes flakier flakiest flaking flaky flamboyance flamboyant flamboyantly flame flamed flames
        flaming flamingo flamingos flammable flammables flank flanked flanking flanks flannel flanneled
        flanneling flannelled flannelling flannels flap flapjack flapjacks flapped flapping flaps flare
        flared flares flaring flash flashback flashbacks flashed flasher flashes flashest flashier
        flashiest flashing flashlight flashlights flashy flask flasks flat flatly flatness flats flatted
        flatten flattened flattening flattens flatter flattered flatterer flatterers flattering flatters
        flattery flattest flatting flaunt flaunted flaunting flaunts flautist flautists flavor flavored
        flavoring flavorings flavors flavour flavoured flavouring flavourings flavours flaw flawed
        flawing flawless flawlessly flaws flea fleas fleck flecked flecking flecks fled fledged
        fledgling fledglings flee fleece fleeced fleeces fleecier fleeciest fleecing fleecy fleeing
        flees fleet fleeted fleeter fleetest fleeting fleets flesh fleshed fleshes fleshier fleshiest
        fleshing fleshy flew flex flexed flexes flexibility flexible flexibly flexing flick flicked
        flicker flickered flickering flickers flicking flicks flied flier fliers flies fliest flight
        flightier flightiest flightless flights flighty flimsier flimsiest flimsiness flimsy flinch
        flinched flinches flinching fling flinging flings flint flints flip flippant flipped flipper
        flippers flippest flipping flips flirt flirtation flirtations flirtatious flirted flirting
        flirts flit flits flitted flitting float floated floating floats flock flocked flocking flocks
        flog flogged flogging flogs flood flooded flooder flooding floodlight floodlighted floodlighting
        floodlights floods floor floored flooring floors flop flopped floppier floppies floppiest
        flopping floppy flops flora floral floras florid florist florists floss flossed flosses flossing
        flotilla flotillas flounce flounced flounces flouncing flounder floundered floundering flounders
        flour floured flouring flourish flourished flourishes flourishing flours flout flouted flouting
        flouts flow flowed flower flowered flowerier floweriest flowering flowers flowery flowing flown
        flows flu fluctuate fluctuated fluctuates fluctuating fluctuation fluctuations flue fluency
        fluent fluently flues fluff fluffed fluffier fluffiest fluffing fluffs fluffy fluid fluids fluke
        flukes flung flunk flunked flunkies flunking flunks flunky fluorescent flurried flurries flurry
        flurrying flush flushed flusher flushes flushest flushing fluster flustered flustering flusters
        flute fluted flutes fluting flutist flutists flutter fluttered fluttering flutters flux fluxed
        fluxes fluxing fly flyer flyers flying flyover flyovers foal foaled foaling foals foam foamed
        foamier foamiest foaming foams foamy focal focus focused focuses focusing fodder fodders foe
        foes fog fogey fogeys fogged foggier foggiest fogging foggy foghorn foghorns fogies fogs fogy
        foible foibles foil foiled foiling foils foist foisted foisting foists fold folded folder
        folders folding folds foliage folk folklore folks folksier folksiest folksy follies follow
        followed follower followers following followings follows folly foment fomented fomenting foments
        fond fonder fondest fondle fondled fondles fondling fondly fondness font fonts food foods
        foodstuff foodstuffs fool fooled foolhardier foolhardiest foolhardy fooling foolish foolishly
        foolishness foolproof fools foot footage football footballs footed foothill foothills foothold
        footholds footing footings footlights footnote footnoted footnotes footnoting footpath footpaths
        footprint footprints foots footstep footsteps footstool footstools footwear footwork for forage
        foraged forages foraging foray forayed foraying forays forbade forbear forbearance forbearing
        forbears forbid forbidden forbidding forbiddings forbids forbore forborne force forced forceful
        forcefully forceps forces forcible forcibly forcing ford forded fording fords fore forearm
        forearmed forearming forearms forebode foreboded forebodes foreboding forebodings forecast
        forecasting forecasts forefather forefathers forefinger forefingers forefront forefronts forego
        foregoes foregoing foregone foreground foregrounded foregrounding foregrounds forehead foreheads
        foreign foreigner foreigners foreleg forelegs foreman foremen foremost forensic forensics
        foreplay forerunner forerunners fores foresaw foresee foreseeable foreseeing foreseen foresees
        foreshadow foreshadowed foreshadowing foreshadows foresight foreskin foreskins forest forestall
        forestalled forestalling forestalls forested foresting forestry forests foretaste foretasted
        foretastes foretasting foretell foretelling foretells forethought foretold forever forewarn
        forewarned forewarning forewarns forewent foreword forewords forfeit forfeited forfeiting
        forfeits forgave forge forged forger forgeries forgers forgery forges forget forgetful
        forgetfulness forgets forgetting forging forgive forgiven forgiveness forgives forgiving forgo
        forgoes forgoing forgone forgot forgotten fork forked forking forks forlorn form formal
        formalise formalised formalises formalising formalities formality formalize formalized
        formalizes formalizing formally formals format formation formations formative formats formatted
        formatting formed former formerly formidable forming formless forms formula formulae formulas
        formulate formulated formulates formulating formulation formulations fornication forsake
        forsaken forsakes forsaking forsook forswear forswearing forswears forswore forsworn fort forte
        fortes forth forthcoming forthright forthwith forties fortieth fortieths fortification
        fortifications fortified fortifies fortify fortifying fortitude fortnight fortnightly fortress
        fortresses forts fortuitous fortunate fortunately fortune fortunes forty forum forums forward
        forwarded forwarder forwardest forwarding forwards forwent fossil fossilise fossilised
        fossilises fossilising fossilize fossilized fossilizes fossilizing fossils foster fostered
        fostering fosters fought foul fouled fouler foulest fouling fouls found foundation foundations
        founded founder foundered foundering founders founding foundling foundlings foundries foundry
        founds fount fountain fountains founts four fours fourteen fourteens fourteenth fourteenths
        fourth fourths fowl fowled fowling fowls fox foxed foxes foxier foxiest foxing foxy foyer foyers
        fracas fracases fractal fraction fractional fractions fracture fractured fractures fracturing
        fragile fragility fragment fragmentary fragmentation fragmented fragmenting fragments fragrance
        fragrances fragrant frail frailer frailest frailties frailty frame framed frames framework
        frameworks framing franc franchise franchised franchises franchising francs frank franked
        franker frankest frankfurter frankfurters franking frankly franks frantic frantically fraternal
        fraternise fraternised fraternises fraternising fraternities fraternity fraternize fraternized
        fraternizes fraternizing fraud frauds fraudulent fraudulently fraught fray frayed fraying frays
        freak freaked freaking freaks freckle freckled freckles freckling free freed freedom freedoms
        freehand freeing freelance freely freer frees freest freeway freeways freeze freezer freezers
        freezes freezing freight freighted freighter freighters freighting freights french frenzied
        frenzies frenzy frequencies frequency frequent frequented frequenter frequentest frequenting
        frequently frequents fresh freshen freshened freshening freshens fresher freshest freshly
        freshman freshmen freshness freshwater fret fretful fretfully frets fretted fretting friar
        friars friction friday fridays fried friend friended friending friendlier friendlies friendliest
        friendliness friendly friends friendship friendships fries frieze friezes frigate frigates
        fright frighted frighten frightened frightening frighteningly frightens frightful frightfully
        frighting frights frigid frigidity frill frillier frilliest frills frilly fringe fringed fringes
        fringing frisk frisked friskier friskiest frisking frisks frisky fritter frittered frittering
        fritters frivolities frivolity frivolous frizzier frizziest frizzy fro frock frocks frog frogs
        frolic frolicked frolicking frolics from frond fronds front frontage frontages frontal fronted
        frontier frontiers fronting fronts frost frostbit frostbite frostbites frostbiting frostbitten
        frosted frostier frostiest frosting frostings frosts frosty froth frothed frothier frothiest
        frothing froths frothy frown frowned frowning frowns froze frozen frugal frugality frugally
        fruit fruited fruitful fruitier fruitiest fruiting fruition fruitless fruitlessly fruits fruity
        frustrate frustrated frustrates frustrating frustration frustrations fry frying fudge fudged
        fudges fudging fuel fueled fueling fuelled fuelling fuels fugitive fugitives fulcrum fulcrums
        fulfil fulfill fulfilled fulfilling fulfillment fulfills fulfilment fulfils full fulled fuller
        fullest fulling fullness fulls fully fumble fumbled fumbles fumbling fume fumed fumes fumigate
        fumigated fumigates fumigating fumigation fuming fun function functional functionality
        functionally functioned functioning functions fund fundamental fundamentalism fundamentalist
        fundamentalists fundamentally fundamentals funded funding funds funeral funerals fungi fungicide
        fungicides fungus funnel funneled funneling funnelled funnelling funnels funner funnest funnier
        funnies funniest funnily funny fur furies furious furiously furl furled furling furlong furlongs
        furlough furloughed furloughing furloughs furls furnace furnaces furnish furnished furnishes
        furnishing furnishings furniture furor furore furores furors furred furrier furriest furring
        furrow furrowed furrowing furrows furry furs further furthered furthering furthermore furthers
        furthest furtive furtively furtiveness fury fuse fused fuselage fuselages fuses fusing fusion
        fuss fussed fusses fussier fussiest fussing fussy futile futility future futures futuristic fuzz
        fuzzed fuzzes fuzzier fuzziest fuzzing fuzzy gab gabbed gabbing gable gables gabs gadget gadgets
        gag gagged gagging gags gaiety gaily gain gained gainful gaining gains gait gaits gal gala
        galactic galas galaxies galaxy gale gales gall gallant gallantry gallants galled galleries
        gallery galley galleys galling gallivant gallivanted gallivanting gallivants gallon gallons
        gallop galloped galloping gallops gallows galls galore gals galvanise galvanised galvanises
        galvanising galvanize galvanized galvanizes galvanizing gambit gambits gamble gambled gambler
        gamblers gambles gambling game gamed gamer games gamest gaming gamma gamut gamuts gander ganders
        gang ganged ganging gangling gangplank gangplanks gangrene gangrened gangrenes gangrening gangs
        gangster gangsters gangway gangways gap gape gaped gapes gaping gaps garage garaged garages
        garaging garb garbage garbed garbing garble garbled garbles garbling garbs garden gardened
        gardener gardeners gardenia gardenias gardening gardens gargle gargled gargles gargling gargoyle
        gargoyles garish garland garlanded garlanding garlands garlic garment garments garnet garnets
        garnish garnished garnishes garnishing garret garrets garrison garrisoned garrisoning garrisons
        garrulous garter garters gas gaseous gases gash gashed gashes gashing gasket gaskets gasoline
        gasp gasped gasping gasps gassed gassing gastric gate gated gates gateway gateways gather
        gathered gathering gatherings gathers gating gaudier gaudiest gaudy gauge gauged gauges gauging
        gaunt gaunter gauntest gauntlet gauntlets gauze gave gavel gavels gawk gawked gawkier gawkiest
        gawking gawks gawky gay gayer gayest gays gaze gazed gazelle gazelles gazes gazette gazetted
        gazettes gazetting gazing gear geared gearing gears gee geed geeing gees geese gel gelatin geld
        gelded gelding geldings gelds gem gems gender genders gene genealogical genealogies genealogy
        genera general generalisation generalisations generalise generalised generalises generalising
        generality generalization generalizations generalize generalized generalizes generalizing
        generally generals generate generated generates generating generation generations generator
        generators generic generics generosities generosity generous generously genes geneses genesis
        genetic genetically geneticist geneticists genetics genial genially genie genies genii genital
        genitals genius geniuses genocide genre genres gent gentile gentiles gentility gentle gentled
        gentleman gentlemen gentleness gentler gentles gentlest gentling gently gentries gentry gents
        genuine genuinely genuineness genus geographic geographical geographically geographies geography
        geological geologies geologist geologists geology geometric geometries geometry geranium
        geraniums gerbil gerbils germ germicide germicides germinate germinated germinates germinating
        germination germs gestation gesticulate gesticulated gesticulates gesticulating gesture gestured
        gestures gesturing get getaway getaways gets getting geyser geysers ghastlier ghastliest ghastly
        ghetto ghettos ghost ghosted ghosting ghostlier ghostliest ghostly ghosts ghoul ghouls giant
        giants gibber gibbered gibbering gibberish gibbers gibe gibed gibes gibing giddier giddiest
        giddiness giddy gift gifted gifting gifts gig gigantic gigged gigging giggle giggled giggles
        giggling gigs gild gilded gilding gilds gill gills gilt gilts gimme gimmick gimmicks gin ginger
        gingerbread gingerly gingham ginned ginning gins giraffe giraffes girder girders girdle girdled
        girdles girdling girl girlfriend girlfriends girlhood girlhoods girlish girls girth girths gist
        give given givens gives giving gizzard gizzards glacial glacier glaciers glad gladden gladdened
        gladdening gladdens gladder gladdest glade glades gladiator gladiators gladly glads glamorise
        glamorised glamorises glamorising glamorize glamorized glamorizes glamorizing glamorous glamour
        glamoured glamouring glamours glance glanced glances glancing gland glands glandular glare
        glared glares glaring glass glassed glasses glassier glassiest glassing glassware glassy glaze
        glazed glazes glazing gleam gleamed gleaming gleams glean gleaned gleaning gleans glee glen
        glens glib glibber glibbest glibly glide glided glider gliders glides gliding glimmer glimmered
        glimmering glimmers glimpse glimpsed glimpses glimpsing glint glinted glinting glints glisten
        glistened glistening glistens glitter glittered glittering glitters gloat gloated gloating
        gloats global globally globe globes globular globule globules gloom gloomier gloomiest gloomy
        gloried glories glorification glorified glorifies glorify glorifying glorious gloriously glory
        glorying gloss glossaries glossary glossed glosses glossier glossies glossiest glossing glossy
        glove gloved gloves gloving glow glowed glower glowered glowering glowers glowing glows glucose
        glue glued glues gluing glum glummer glummest glut gluts glutted glutting glutton gluttons
        gluttony glycerin glycerine gnarl gnarled gnarling gnarls gnash gnashed gnashes gnashing gnat
        gnats gnaw gnawed gnawing gnaws gnome gnomes gnp gnu gnus goad goaded goading goads goal goalie
        goalies goalkeeper goalkeepers goals goat goatee goatees goats gob gobbed gobbing gobble gobbled
        gobbles gobbling goblet goblets goblin goblins gobs god godchild godchildren goddess goddesses
        godfather godfathers godless godlier godliest godlike godly godmother godmothers godparent
        godparents gods godsend godsends goes goggle goggles going gold golden goldener goldenest
        goldfish goldfishes golds goldsmith goldsmiths golf golfed golfer golfers golfing golfs gondola
        gondolas gone goner goners gong gonged gonging gongs gonna goo good goodbye goodies goodness
        goodnight goods goodwill goody gooey goof goofed goofier goofiest goofing goofs goofy gooier
        gooiest goon goons goose goosed gooses goosing gop gopher gophers gore gored gores gorge gorged
        gorgeous gorges gorging gorier goriest gorilla gorillas goring gory gosh gosling goslings gospel
        gospels gossamer gossip gossiped gossiping gossips got gotten gouge gouged gouges gouging
        goulash goulashes gourd gourds gourmet gourmets gout govern governed governess governesses
        governing government governmental governments governor governors governs gown gowned gowning
        gowns grab grabbed grabber grabbing grabs grace graced graceful gracefully graceless graces
        gracing gracious graciously graciousness gradation gradations grade graded grader grades
        gradient gradients grading gradual gradually graduate graduated graduates graduating graduation
        graduations graffiti graffito graft grafted grafting grafts grain grains gram grammar grammars
        grammatical grammatically gramophone grams grand grandchild grandchildren granddaughter
        granddaughters grander grandest grandeur grandfather grandfathered grandfathering grandfathers
        grandiose grandly grandmother grandmothers grandparent grandparents grands grandson grandsons
        grandstand grandstanded grandstanding grandstands granite grannies granny granola grant granted
        granting grants granular granule granules grape grapefruit grapefruits grapes grapevine
        grapevines graph graphed graphic graphical graphically graphics graphing graphite graphs grapple
        grappled grapples grappling grasp grasped grasping grasps grass grassed grasses grasshopper
        grasshoppers grassier grassiest grassing grassy grate grated grateful gratefully grater graters
        grates gratification gratifications gratified gratifies gratify gratifying grating gratings
        gratitude gratuities gratuitous gratuitously gratuity grave graved gravel graveled graveling
        gravelled gravelling gravels gravely graven graver graves gravest gravestone gravestones
        graveyard graveyards gravies graving gravitate gravitated gravitates gravitating gravitation
        gravitational gravity gravy gray grayed grayer grayest graying grays graze grazed grazes grazing
        grease greased greases greasier greasiest greasing greasy great greater greatest greatly
        greatness greats greed greedier greediest greedily greediness greedy greek greeks green
        greenback greenbacks greened greener greenery greenest greenhorn greenhorns greenhouse
        greenhouses greening greens greet greeted greeting greetings greets gregarious gremlin gremlins
        grenade grenades grew grey greyed greyer greyest greyhound greyhounds greying greys grid griddle
        griddles gridiron gridirons grids grief griefs grievance grievances grieve grieved grieves
        grieving grievous grill grille grilled grilles grilling grills grim grimace grimaced grimaces
        grimacing grime grimed grimes grimier grimiest griming grimly grimmer grimmest grimy grin grind
        grinder grinders grinding grinds grindstone grindstones grinned grinning grins grip gripe griped
        gripes griping gripped gripping grips grislier grisliest grisly gristle grit grits gritted
        grittier grittiest gritting gritty grizzled grizzlier grizzlies grizzliest grizzly groan groaned
        groaning groans grocer groceries grocers grocery groggier groggiest groggy groin groins groom
        groomed grooming grooms groove grooved grooves groovier grooviest grooving groovy grope groped
        gropes groping gross grossed grosser grosses grossest grossing grossly grotesque grotesques
        grotto grottoes grouch grouched grouches grouchier grouchiest grouching grouchy ground grounded
        grounding groundless grounds groundwork group grouped grouper groupers grouping groupings groups
        grouse groused grouses grousing grove grovel groveled groveling grovelled grovelling grovels
        groves grow grower growers growing growl growled growling growls grown grows growth growths
        groyne groynes grub grubbed grubbier grubbiest grubbing grubby grubs grudge grudged grudges
        grudging gruel grueling gruelling gruellings gruesome gruesomer gruesomest gruff gruffer
        gruffest gruffly grumble grumbled grumbles grumbling grumpier grumpiest grumpy grunt grunted
        grunting grunts guarantee guaranteed guaranteeing guarantees guarantor guarantors guard guarded
        guardian guardians guarding guards gubernatorial guerrilla guerrillas guess guessable guessed
        guesses guessing guesswork guest guested guesting guests guffaw guffawed guffawing guffaws
        guidance guide guidebook guidebooks guided guideline guidelines guides guiding guild guilds
        guile guillotine guillotined guillotines guillotining guilt guiltier guiltiest guiltily
        guiltless guilty guinea guise guises guitar guitarist guitars gulch gulches gulf gulfs gull
        gulled gullet gullets gullible gullies gulling gulls gully gulp gulped gulping gulps gum gumdrop
        gumdrops gummed gummier gummiest gumming gummy gumption gums gun gunfire gunman gunmen gunned
        gunner gunners gunning gunpowder guns gunshot gunshots guppies guppy gurgle gurgled gurgles
        gurgling guru gurus gush gushed gusher gushers gushes gushing gust gusted gustier gustiest
        gusting gusts gusty gut guts gutted gutter guttered guttering gutters gutting guy guyed guying
        guys guzzle guzzled guzzles guzzling gybe gybed gybes gybing gym gymnasium gymnasiums gymnast
        gymnastics gymnasts gyms gynaecologist gynaecologists gynaecology gynecologist gynecologists
        gynecology gyrate gyrated gyrates gyrating gyration gyrations gyroscope gyroscopes habit
        habitable habitat habitation habitations habitats habits habitual habitually hack hacked hacker
        hackers hacking hackney hackneyed hackneying hackneys hacks hacksaw hacksaws had haddock
        haddocks haemoglobin haemophilia haemorrhage haemorrhaged haemorrhages haemorrhaging hag haggard
        haggle haggled haggles haggling hags hail hailed hailing hails hailstone hailstones hair haircut
        haircuts hairdo hairdos hairdresser hairdressers haired hairier hairiest hairline hairlines
        hairs hairy hale haled haler hales halest half halfway halibut halibuts haling hall hallelujah
        hallelujahs hallmark hallmarked hallmarking hallmarks halloween halloweens halls hallucination
        hallucinations hallway hallways halo haloed haloing halon halos halt halted halter haltered
        haltering halters halting halts halve halved halves halving ham hamburger hamburgers hamlet
        hamlets hammed hammer hammered hammering hammers hamming hammock hammocks hamper hampered
        hampering hampers hams hamster hamsters hamstring hamstringing hamstrings hamstrung hand handbag
        handbags handbook handbooks handcuff handcuffed handcuffing handcuffs handed handedness handful
        handfuls handicap handicapped handicapping handicaps handicraft handicrafts handier handiest
        handing handiwork handkerchief handkerchiefs handle handlebar handlebars handled handler
        handlers handles handling handmade handout handouts handrail handrails hands handshake
        handshakes handsome handsomer handsomest handwriting handy hang hangar hangars hanged hanger
        hangers hanging hangings hangout hangouts hangover hangovers hangs hanker hankered hankering
        hankers haphazard hapless happen happened happening happenings happens happier happiest happily
        happiness happy harangue harangued harangues haranguing harass harassed harasses harassing
        harassment harbor harbored harboring harbors harbour harboured harbouring harbours hard hardback
        harden hardened hardening hardens harder hardest hardier hardiest hardliner hardliners hardly
        hardship hardships hardware hardwood hardwoods hardy hare harebrained hared harem harems hares
        haring hark harked harking harks harlot harlots harm harmed harmful harmfully harming harmless
        harmlessly harmonic harmonica harmonicas harmonies harmonious harmonise harmonised harmonises
        harmonising harmonize harmonized harmonizes harmonizing harmony harms harness harnessed
        harnesses harnessing harp harped harping harpist harpists harpoon harpooned harpooning harpoons
        harps harpsichord harpsichords harried harries harrow harrowed harrowing harrows harry harrying
        harsh harsher harshest harshly harshness hart harts harvest harvested harvester harvesters
        harvesting harvests has hash hashed hashes hashing hassle hassled hassles hassling haste hasted
        hasten hastened hastening hastens hastes hastier hastiest hastily hasting hasty hat hatch
        hatched hatches hatchet hatchets hatching hate hated hateful hatefully hates hating hatred
        hatreds hats hatted hatting haughtier haughtiest haughtily haughtiness haughty haul hauled
        hauling hauls haunt haunted haunting haunts have haven havens haves having havoc hawk hawked
        hawking hawks hay hayed haying hays haystack haystacks haywire hazard hazarded hazarding
        hazardous hazards haze hazed hazel hazels hazes hazier haziest hazing hazy head headache
        headaches headed header headers headfirst headier headiest heading headings headland headlands
        headlight headlights headline headlined headlines headlining headlong headmaster headphone
        headphones headquarter headquarters headrest headrests headroom heads headstone headstones
        headstrong headway heady heal healed healer healers healing heals health healthcare healthful
        healthier healthiest healthy heap heaped heaping heaps hear heard hearing hearings hears hearsay
        hearse hearses heart heartache heartaches heartbeat heartbeats heartbreak heartbreaks
        heartbroken heartburn hearten heartened heartening heartens heartfelt hearth hearths heartier
        hearties heartiest heartily heartless hearts hearty heat heated heatedly heater heaters heath
        heathen heathens heather heating heats heave heaved heaven heavenlier heavenliest heavenly
        heavens heaves heavier heavies heaviest heavily heaviness heaving heavy heavyweight heavyweights
        hebrew hebrews heckle heckled heckler hecklers heckles heckling hectic hedge hedged hedgehog
        hedgehogs hedges hedging heed heeded heeding heedless heeds heel heeled heeling heels heftier
        heftiest hefty heifer heifers height heighten heightened heightening heightens heights heinous
        heir heirloom heirlooms heirs held helicopter helicoptered helicoptering helicopters heliport
        heliports helium hell hellish hello hellos helm helmet helmets helms help helped helper helpers
        helpful helpfully helping helpings helpless helplessly helps hem hemisphere hemispheres hemlock
        hemlocks hemmed hemming hemoglobin hemophilia hemorrhage hemorrhaged hemorrhages hemorrhaging
        hemp hems hen hence henceforth henchman henchmen hens hepatitis her herald heralded heralding
        heralds herb herbivorous herbs herd herded herding herds here hereabouts hereafter hereafters
        hereby hereditary heredity herein heresies heresy heretic heretical heretics herewith heritage
        heritages hermaphrodite hermit hermits hernia hernias hero heroes heroic heroin heroine heroins
        heroism heron herons herpes herring herrings hers herself hes hesitancy hesitant hesitate
        hesitated hesitates hesitating hesitation hesitations heterogeneous heterosexual heterosexuality
        heterosexuals heuristic hew hewed hewing hews hexadecimal hexagon hexagonal hexagons hey heyday
        heydays hiatus hiatuses hibernate hibernated hibernates hibernating hibernation hiccup hiccuped
        hiccuping hiccups hick hickories hickory hicks hid hidden hide hideaway hideaways hided hideous
        hideously hides hiding hierarchical hierarchies hierarchy hieroglyphic hieroglyphics high
        highbrow highbrows higher highest highland highlands highlight highlighted highlighting
        highlights highly highs highway highways hijack hijacked hijacking hijacks hike hiked hiker
        hikers hikes hiking hilarious hilarity hill hillbillies hillbilly hillier hilliest hills
        hillside hillsides hilly hilt hilts him hims himself hind hinder hindered hindering hinders
        hindrance hindrances hinds hindsight hinge hinged hinges hinging hint hinted hinterland
        hinterlands hinting hints hip hipped hipper hippest hippie hippies hipping hippopotamus
        hippopotamuses hippy hips hire hired hires hiring his hispanic hispanics hiss hissed hisses
        hissing histogram historian historians historic historical historically histories history hit
        hitch hitched hitches hitchhike hitchhiked hitchhiker hitchhikers hitchhikes hitchhiking
        hitching hither hitherto hits hitting hive hived hives hiving hoard hoarded hoarder hoarders
        hoarding hoards hoarse hoarseness hoarser hoarsest hoax hoaxed hoaxes hoaxing hobbies hobbit
        hobble hobbled hobbles hobbling hobby hobbyhorse hobbyhorses hobgoblin hobgoblins hobnob
        hobnobbed hobnobbing hobnobs hobo hobos hock hocked hockey hocking hocks hodgepodge hodgepodges
        hoe hoed hoeing hoes hog hogged hogging hogs hoist hoisted hoisting hoists hold holder holders
        holding holds holdup holdups hole holed holes holiday holidayed holidaying holidays holier
        holiest holiness holing holler hollered hollering hollers hollies hollow hollowed hollower
        hollowest hollowing hollows holly holocaust holocausts holster holstered holstering holsters
        holy homage homages home homed homeland homelands homeless homelier homeliest homely homemade
        homes homesick homesickness homespun homestead homesteaded homesteading homesteads homeward
        homework homey homeys homicidal homicide homicides homier homiest homing homogeneous homogenise
        homogenised homogenises homogenising homogenize homogenized homogenizes homogenizing homonym
        homonyms homophobic homosexual homosexuality homosexuals hone honed hones honest honester
        honestest honestly honesty honey honeycomb honeycombed honeycombing honeycombs honeyed honeying
        honeymoon honeymooned honeymooning honeymoons honeys honeysuckle honeysuckles honing honk honked
        honking honks honor honorable honorary honored honoring honors honour honourable honoured
        honouring honours hood hooded hooding hoodlum hoodlums hoods hoodwink hoodwinked hoodwinking
        hoodwinks hoof hoofed hoofing hoofs hook hooked hooking hooks hoop hooped hooping hoops hooray
        hoot hooted hooter hooting hoots hooves hop hope hoped hopeful hopefully hopefuls hopeless
        hopelessly hopes hoping hopped hopper hopping hops hopscotch hopscotched hopscotches
        hopscotching horde horded hordes hording horizon horizons horizontal horizontally horizontals
        hormone hormones horn horned hornet hornets hornier horniest horns horny horoscope horoscopes
        horrendous horrendously horrible horribly horrid horrific horrified horrifies horrify horrifying
        horror horrors horse horseback horsed horseman horseplay horsepower horseradish horseradishes
        horses horseshoe horseshoed horseshoeing horseshoes horsing horticultural horticulture hose
        hosed hoses hosiery hosing hospitable hospital hospitalisation hospitalisations hospitalise
        hospitalised hospitalises hospitalising hospitality hospitalization hospitalizations hospitalize
        hospitalized hospitalizes hospitalizing hospitals host hostage hostages hosted hostel hosteled
        hosteling hostels hostess hostessed hostesses hostessing hostile hostiles hostility hosting
        hosts hot hotbed hotbeds hotel hotels hothead hotheaded hotheads hotly hotter hottest hound
        hounded hounding hounds hour hourglass hourglasses hourly hours house houseboat houseboats
        housed household households housekeeper housekeepers houses housewarming housewarmings housewife
        housewives housework housing housings hove hovel hovels hover hovered hovering hovers how
        however howl howled howling howls hows hub hubbub hubbubs hubs huddle huddled huddles huddling
        hue hued hues huff huffed huffier huffiest huffing huffs huffy hug huge hugely huger hugest
        hugged hugging hugs huh hulk hulking hulks hull hullabaloo hullabaloos hulled hulling hulls hum
        human humane humanely humaner humanest humanise humanised humanises humanising humanism humanist
        humanitarian humanitarians humanities humanity humanize humanized humanizes humanizing humanly
        humans humble humbled humbler humbles humblest humbling humbly humbug humdrum humid humidified
        humidifies humidify humidifying humidity humiliate humiliated humiliates humiliating humiliation
        humiliations humility hummed humming hummingbird hummingbirds humor humored humoring humorist
        humorists humorous humorously humors humour humoured humouring humours hump humped humping humps
        hums hunch hunchback hunchbacks hunched hunches hunching hundred hundreds hundredth hundredths
        hung hunger hungered hungering hungers hungrier hungriest hungrily hungry hunk hunks hunt hunted
        hunter hunters hunting hunts hurdle hurdled hurdles hurdling hurl hurled hurling hurls hurrah
        hurrahed hurrahing hurrahs hurricane hurricanes hurried hurriedly hurries hurry hurrying hurt
        hurtful hurting hurtle hurtled hurtles hurtling hurts husband husbanded husbanding husbands hush
        hushed hushes hushing husk husked huskier huskies huskiest huskily huskiness husking husks husky
        hustle hustled hustler hustlers hustles hustling hut hutch hutches huts hyacinth hyacinths
        hybrid hybrids hydrant hydrants hydraulic hydraulics hydroelectric hydrogen hydroplane
        hydroplaned hydroplanes hydroplaning hyena hyenas hygiene hygienic hymn hymnal hymnals hymned
        hymning hymns hyperbole hypertension hyphen hyphenate hyphenated hyphenates hyphenating
        hyphenation hyphened hyphening hyphens hypnosis hypnotic hypnotics hypnotise hypnotised
        hypnotises hypnotising hypnotism hypnotist hypnotists hypnotize hypnotized hypnotizes
        hypnotizing hypochondria hypochondriac hypochondriacs hypocrisies hypocrisy hypocrite hypocrites
        hypocritical hypotenuse hypotenuses hypotheses hypothesis hypothesise hypothesised hypothesises
        hypothesising hypothesize hypothesized hypothesizes hypothesizing hypothetical hysteria hysteric
        hysterical hysterically hysterics ice iceberg icebergs icebreaker icebreakers iced ices icicle
        icicles icier iciest icing icings icon icons icy idea ideal idealise idealised idealises
        idealising idealist idealistic idealists idealize idealized idealizes idealizing ideally ideals
        ideas identical identically identifiable identification identified identifier identifiers
        identifies identify identifying identities identity ideological ideologically ideologies
        ideology idiocies idiocy idiom idiomatic idioms idiosyncrasies idiosyncrasy idiosyncratic idiot
        idiotic idiots idle idled idler idles idlest idling idly idol idolise idolised idolises
        idolising idolize idolized idolizes idolizing idols ids idyllic ifs igloo igloos ignite ignited
        ignites igniting ignition ignitions ignorance ignorant ignore ignored ignores ignoring iguana
        iguanas iii ilk ill illegal illegally illegals illegible illegibly illegitimate illicit
        illiteracy illiterate illiterates illness illnesses illogical ills illuminate illuminated
        illuminates illuminating illumination illuminations illusion illusions illusory illustrate
        illustrated illustrates illustrating illustration illustrations illustrative illustrator
        illustrators illustrious image imaged imagery images imaginable imaginary imagination
        imaginations imaginative imagine imagined imagines imaging imagining imbalance imbalances
        imbecile imbeciles imitate imitated imitates imitating imitation imitations imitative imitator
        imitators immaculate immaculately immaterial immature immaturity immeasurable immeasurably
        immediate immediately immense immensely immensities immensity immerse immersed immerses
        immersing immersion immersions immigrant immigrants immigrate immigrated immigrates immigrating
        immigration imminent imminently immobile immobilise immobilised immobilises immobilising
        immobilize immobilized immobilizes immobilizing immoral immoralities immorality immortal
        immortality immortals immovable immune immunisation immunisations immunise immunised immunises
        immunising immunity immunization immunizations immunize immunized immunizes immunizing imp
        impact impacted impacting impacts impair impaired impairing impairment impairments impairs
        impale impaled impales impaling impart imparted impartial impartiality impartially imparting
        imparts impassable impasse impasses impassioned impassive impatience impatiences impatient
        impatiently impeach impeached impeaches impeaching impeccable impedance impede impeded impedes
        impediment impediments impeding impel impelled impelling impels impend impended impending
        impends impenetrable imperative imperatives imperceptible imperceptibly imperfect imperfection
        imperfections imperfectly imperfects imperial imperialism imperialist imperials imperil
        imperiled imperiling imperilled imperilling imperils impersonal impersonally impersonate
        impersonated impersonates impersonating impersonation impersonations impertinence impertinent
        impervious impetuous impetuously impetus impetuses impinge impinged impinges impinging impish
        implacable implant implanted implanting implants implausible implement implementable
        implementation implementations implemented implementer implementing implements implicate
        implicated implicates implicating implication implications implicit implicitly implied implies
        implore implored implores imploring imply implying impolite import importance important
        importantly importation importations imported importing imports impose imposed imposes imposing
        imposition impositions impossibilities impossibility impossible impossibles impossibly impostor
        impostors impotence impotent impound impounded impounding impounds impoverish impoverished
        impoverishes impoverishing impractical imprecise impregnable impregnate impregnated impregnates
        impregnating impress impressed impresses impressing impression impressionable impressions
        impressive impressively imprint imprinted imprinting imprints imprison imprisoned imprisoning
        imprisonment imprisonments imprisons improbabilities improbability improbable improbably
        impromptu impromptus improper improperly improprieties impropriety improve improved improvement
        improvements improves improving improvisation improvisations improvise improvised improvises
        improvising imps impudence impudent impulse impulsed impulses impulsing impulsive impulsively
        impunity impure impurer impurest impurities impurity inabilities inability inaccessible
        inaccuracies inaccuracy inaccurate inaction inactive inactivity inadequacies inadequacy
        inadequate inadequately inadmissible inadvertent inadvertently inadvisable inalienable inane
        inaner inanest inanimate inapplicable inappropriate inarticulate inasmuch inaudible inaugural
        inaugurals inaugurate inaugurated inaugurates inaugurating inauguration inaugurations
        inauspicious inborn inbred inbreed inbreeding inbreeds inbuilt incalculable incandescence
        incandescent incantation incantations incapable incapacitate incapacitated incapacitates
        incapacitating incapacity incarcerate incarcerated incarcerates incarcerating incarceration
        incarcerations incarnate incarnated incarnates incarnating incarnation incarnations incendiaries
        incendiary incense incensed incenses incensing incentive incentives inception inceptions
        incessant incessantly incest incestuous inch inched inches inching incidence incidences incident
        incidental incidentally incidentals incidents incinerate incinerated incinerates incinerating
        incinerator incinerators incision incisions incisive incisor incisors incite incited incitement
        incitements incites inciting inclination inclinations incline inclined inclines inclining
        include included includes including inclusion inclusions inclusive incognito incognitos
        incoherence incoherent incoherently income incomes incoming incomparable incompatibilities
        incompatibility incompatible incompatibles incompatibly incompetence incompetent incompetents
        incomplete incomprehensible inconceivable inconclusive incongruities incongruity incongruous
        inconsequential inconsiderable inconsiderate inconsistencies inconsistency inconsistent
        inconsolable inconspicuous inconvenience inconvenienced inconveniences inconveniencing
        inconvenient inconveniently incorporate incorporated incorporates incorporating incorporation
        incorrect incorrectly incorrigible increase increased increases increasing increasingly
        incredible incredibly incredulity incredulous increment incremental incremented increments
        incriminate incriminated incriminates incriminating incubate incubated incubates incubating
        incubation incubator incubators incumbent incumbents incur incurable incurables incurred
        incurring incurs indebted indecencies indecency indecent indecision indecisive indeed
        indefensible indefinable indefinite indefinitely indelible indelibly indelicate indent
        indentation indentations indented indenting indents independence independent independently
        independents indescribable indestructible indeterminate index indexed indexes indexing indian
        indians indicate indicated indicates indicating indication indications indicative indicatives
        indicator indicators indices indict indicted indicting indictment indictments indicts
        indifference indifferent indigenous indigestible indigestion indignant indignantly indignation
        indignities indignity indigo indirect indirection indirectly indiscreet indiscretion
        indiscretions indiscriminate indiscriminately indispensable indispensables indisposed
        indisputable indistinct indistinguishable individual individualism individualist individualists
        individuality individually individuals indivisible indoctrinate indoctrinated indoctrinates
        indoctrinating indoctrination indolence indolent indomitable indoor indoors induce induced
        inducement inducements induces inducing induct inducted inducting induction inductions inducts
        indulge indulged indulgence indulgences indulgent indulges indulging industrial
        industrialisation industrialise industrialised industrialises industrialising industrialist
        industrialists industrialization industrialize industrialized industrializes industrializing
        industries industrious industry inedible ineffective ineffectual inefficiencies inefficiency
        inefficient inefficiently inelegant ineligible ineligibles inept ineptitude inequalities
        inequality inert inertia inertial inescapable inevitable inevitably inexact inexcusable
        inexhaustible inexorable inexorably inexpensive inexperience inexperienced inexplicable
        inexplicably inextricably infallible infamies infamous infamy infancy infant infantile
        infantries infantry infants infatuation infatuations infeasible infect infected infecting
        infection infections infectious infects infelicities infelicity infer inference inferences
        inferior inferiority inferiors inferno infernos inferred inferring infers infertile infest
        infestation infestations infested infesting infests infidel infidelities infidelity infidels
        infield infields infiltrate infiltrated infiltrates infiltrating infiltration infinite
        infinitely infinitesimal infinitesimals infinities infinitive infinitives infinity infirm
        infirmaries infirmary infirmities infirmity infix inflame inflamed inflames inflaming
        inflammable inflammation inflammations inflammatory inflatable inflate inflated inflates
        inflating inflation inflationary inflection inflections inflexible inflexion inflexions inflict
        inflicted inflicting inflicts influence influenced influences influencing influential influenza
        influx influxes info inform informal informality informally informant informants information
        informational informative informed informer informers informing informs infraction infractions
        infrared infrastructure infrequent infrequently infringe infringed infringement infringements
        infringes infringing infuriate infuriated infuriates infuriating infuse infused infuses infusing
        infusion infusions ingenious ingeniously ingenuity ingest ingested ingesting ingests ingrain
        ingrained ingraining ingrains ingratiate ingratiated ingratiates ingratiating ingratitude
        ingredient ingredients inhabit inhabitant inhabitants inhabited inhabiting inhabits inhale
        inhaled inhaler inhalers inhales inhaling inherent inherently inherit inheritance inheritances
        inherited inheriting inherits inhibit inhibited inhibiting inhibition inhibitions inhibits
        inhospitable inhuman inhumane inhumanities inhumanity initial initialed initialing
        initialisation initialise initialised initialises initialising initialization initialize
        initialized initializes initializing initialled initialling initially initials initiate
        initiated initiates initiating initiation initiations initiative initiatives initiator
        initiators inject injected injecting injection injections injects injunction injunctions injure
        injured injures injuries injuring injurious injury injustice injustices ink inked inkier inkiest
        inking inkling inklings inks inky inlaid inland inlay inlaying inlays inlet inlets inmate
        inmates inn innards innate inner innermost inning innings innkeeper innkeepers innocence
        innocent innocently innocents innocuous innovation innovations innovative inns innuendo
        innuendos innumerable inoculate inoculated inoculates inoculating inoculation inoculations
        inoffensive inoperative inopportune inordinate input inputs inputted inputting inquest inquests
        inquire inquired inquires inquiries inquiring inquiry inquisition inquisitions inquisitive ins
        insane insanely insaner insanest insanity insatiable inscribe inscribed inscribes inscribing
        inscription inscriptions inscrutable insect insecticide insecticides insects insecure
        insecurities insecurity insensitive insensitivity inseparable inseparables insert inserted
        inserting insertion insertions inserts inside insider insiders insides insidious insight
        insights insignia insignificance insignificant insincere insincerely insincerity insinuate
        insinuated insinuates insinuating insinuation insinuations insipid insist insisted insistence
        insistent insisting insists insofar insolence insolent insoluble insolvency insolvent insolvents
        insomnia inspect inspected inspecting inspection inspections inspector inspectors inspects
        inspiration inspirations inspire inspired inspires inspiring instability install installation
        installations installed installing installment installments installs instalment instalments
        instance instanced instances instancing instant instantaneous instantaneously instantly instants
        instead instep insteps instigate instigated instigates instigating instigation instil instill
        instilled instilling instills instils instinct instinctive instincts institute instituted
        institutes instituting institution institutional institutionalise institutionalised
        institutionalises institutionalising institutionalize institutionalized institutionalizes
        institutionalizing institutions instruct instructed instructing instruction instructions
        instructive instructor instructors instructs instrument instrumental instrumentals instrumented
        instrumenting instruments insubordinate insubordination insubstantial insufferable insufficient
        insufficiently insular insulate insulated insulates insulating insulation insulator insulators
        insulin insult insulted insulting insults insurance insurances insure insured insurer insurers
        insures insurgent insurgents insuring insurmountable insurrection insurrections intact intake
        intakes intangible intangibles integer integers integral integrals integrate integrated
        integrates integrating integration integrity intellect intellects intellectual intellectually
        intellectuals intelligence intelligent intelligently intelligible intelligibly intend intended
        intending intends intense intensely intenser intensest intensified intensifies intensify
        intensifying intensities intensity intensive intensives intent intention intentional
        intentionally intentions intents inter interact interacted interacting interaction interactions
        interactive interactively interacts intercede interceded intercedes interceding intercept
        intercepted intercepting interception interceptions intercepts interchange interchangeable
        interchanged interchanges interchanging intercom intercoms interconnect intercontinental
        intercourse interdependence interdependent interest interested interesting interestingly
        interests interface interfaced interfaces interfacing interfere interfered interference
        interferes interfering interim interior interiors interject interjected interjecting
        interjection interjections interjects interlock interlocked interlocking interlocks interloper
        interlopers interlude interluded interludes interluding intermarriage intermarriages
        intermarried intermarries intermarry intermarrying intermediaries intermediary intermediate
        intermediates interment interments interminable interminably intermingle intermingled
        intermingles intermingling intermission intermissions intermittent intermittently intern
        internal internally internals international internationally internationals interned internet
        interning interns interplanetary interplay interpolation interpose interposed interposes
        interposing interpret interpretation interpretations interpreted interpreter interpreters
        interpreting interprets interracial interred interring interrogate interrogated interrogates
        interrogating interrogation interrogations interrogator interrogators interrupt interrupted
        interrupting interruption interruptions interrupts inters intersect intersected intersecting
        intersection intersections intersects intersperse interspersed intersperses interspersing
        interstate interstates interstellar intertwine intertwined intertwines intertwining interval
        intervals intervene intervened intervenes intervening intervention interventions interview
        interviewed interviewer interviewers interviewing interviews interweave interweaves interweaving
        interwove interwoven intestinal intestine intestines intimacies intimacy intimate intimated
        intimately intimates intimating intimation intimations intimidate intimidated intimidates
        intimidating intimidation into intolerable intolerably intolerance intolerant intonation
        intonations intoxicate intoxicated intoxicates intoxicating intoxication intractable intramural
        intransitive intransitives intravenous intravenouses intrepid intricacies intricacy intricate
        intrigue intrigued intrigues intriguing intrinsic intrinsically introduce introduced introduces
        introducing introduction introductions introductory introspective introvert introverts intrude
        intruded intruder intruders intrudes intruding intrusion intrusions intrusive intuition
        intuitions intuitive intuitively inundate inundated inundates inundating inundation inundations
        invade invaded invader invaders invades invading invalid invalidate invalidated invalidates
        invalidating invalided invaliding invalids invaluable invariable invariables invariably
        invariant invasion invasions invective invent invented inventing invention inventions inventive
        inventor inventoried inventories inventors inventory inventorying invents inverse inversely
        inverses inversion inversions invert invertebrate invertebrates inverted inverting inverts
        invest invested investigate investigated investigates investigating investigation investigations
        investigator investigators investing investment investments investor investors invests
        inveterate invigorate invigorated invigorates invigorating invincible invisibility invisible
        invisibly invitation invitations invite invited invites inviting invocation invocations invoice
        invoiced invoices invoicing invoke invoked invokes invoking involuntarily involuntary involve
        involved involvement involvements involves involving invulnerable inward inwardly inwards iodine
        ion ions iota iotas iou irascible irate ire iridescence iridescent iris irises irk irked irking
        irks iron ironed ironic ironically ironies ironing irons irony irradiate irradiated irradiates
        irradiating irrational irrationally irrationals irreconcilable irrefutable irregular
        irregularities irregularity irregulars irrelevance irrelevances irrelevant irreparable
        irreplaceable irrepressible irreproachable irresistible irrespective irresponsibility
        irresponsible irretrievable irretrievably irreverence irreverent irreversible irrevocable
        irrevocably irrigate irrigated irrigates irrigating irrigation irritability irritable irritably
        irritant irritants irritate irritated irritates irritating irritation irritations irs islam
        islamic islams island islander islanders islands isle isles isolate isolated isolates isolating
        isolation issue issued issues issuing isthmus isthmuses italic italicise italicised italicises
        italicising italicize italicized italicizes italicizing italics itch itched itches itchier
        itchiest itching itchy item itemise itemised itemises itemising itemize itemized itemizes
        itemizing items iterate iteration iterations iterative itinerant itinerants itineraries
        itinerary its itself ivies ivories ivory ivy jab jabbed jabber jabbered jabbering jabbers
        jabbing jabs jack jackal jackals jackass jackasses jackdaw jacked jacket jackets jacking
        jackknife jackknifed jackknifes jackknifing jackknives jackpot jackpots jacks jade jaded jades
        jading jagged jaggeder jaggedest jaguar jaguars jail jailed jailer jailers jailing jails
        jalopies jalopy jam jamb jamboree jamborees jambs jammed jamming jams jangle jangled jangles
        jangling janitor janitors januaries january jar jargon jarred jarring jars jaundice jaundiced
        jaundices jaundicing jaunt jaunted jauntier jauntiest jauntily jaunting jaunts jaunty javelin
        javelins jaw jawbone jawboned jawbones jawboning jawed jawing jaws jay jays jaywalk jaywalked
        jaywalker jaywalkers jaywalking jaywalks jazz jazzed jazzes jazzing jealous jealousies jealously
        jealousy jeans jeer jeered jeering jeers jell jelled jellied jellies jelling jells jelly
        jellyfish jellyfishes jellying jeopardise jeopardised jeopardises jeopardising jeopardize
        jeopardized jeopardizes jeopardizing jeopardy jerk jerked jerkier jerkiest jerking jerks jerky
        jersey jerseys jest jested jester jesters jesting jests jet jets jetted jetties jetting jettison
        jettisoned jettisoning jettisons jetty jew jewel jeweled jeweler jewelers jeweling jewelled
        jeweller jewellers jewellery jewelling jewelries jewelry jewels jewish jews jibe jibed jibes
        jibing jiffies jiffy jig jigged jigging jiggle jiggled jiggles jiggling jigs jigsaw jigsawed
        jigsawing jigsaws jilt jilted jilting jilts jingle jingled jingles jingling jinx jinxed jinxes
        jinxing jitterier jitteriest jitters jittery job jobbed jobbing jobs jockey jockeyed jockeying
        jockeys jocular jog jogged jogger joggers jogging jogs john join joined joining joins joint
        jointed jointing jointly joints joke joked joker jokers jokes joking jollied jollier jollies
        jolliest jolly jollying jolt jolted jolting jolts jostle jostled jostles jostling jot jots
        jotted jotting journal journalism journalist journalists journals journey journeyed journeying
        journeys jovial jovially joy joyed joyful joyfuller joyfullest joyfully joying joyous joyously
        joys joystick jubilant jubilation jubilee jubilees judaism judaisms judge judged judgement
        judgements judges judging judgment judgments judicial judicially judiciaries judiciary judicious
        judiciously judo jug jugged juggernaut jugging juggle juggled juggler jugglers juggles juggling
        jugs jugular jugulars juice juiced juices juicier juiciest juicing juicy julies july jumble
        jumbled jumbles jumbling jumbo jumbos jump jumped jumper jumpers jumpier jumpiest jumping jumps
        jumpy junction junctions juncture junctures june junes jungle jungles junior juniors juniper
        junipers junk junked junket junketed junketing junkets junkie junkies junking junks junta juntas
        juries jurisdiction juror jurors jury just juster justest justice justices justifiable
        justifiably justification justifications justified justifies justify justifying justly jut jute
        juts jutted jutting juvenile juveniles juxtapose juxtaposed juxtaposes juxtaposing juxtaposition
        juxtapositions kaleidoscope kaleidoscopes kangaroo kangaroos karat karate karats kayak kayaked
        kayaking kayaks keel keeled keeling keels keen keened keener keenest keening keenly keens keep
        keeper keepers keeping keeps keepsake keepsakes keg kegs kelp ken kennel kenneled kenneling
        kennelled kennelling kennels kept kerb kerbed kerbing kerbs kerchief kerchiefs kernel kernels
        kerosene ketchup kettle kettles key keyboard keyboarded keyboarding keyboards keyed keyhole
        keyholes keying keynote keynoted keynotes keynoting keys keystone keystones keystroke keystrokes
        keyword keywords khaki khakis kick kickback kickbacks kicked kicking kickoff kickoffs kicks kid
        kidded kidding kidnap kidnapped kidnapper kidnappers kidnapping kidnaps kidney kidneys kids kill
        killed killer killers killing killings kills kiln kilned kilning kilns kilo kilobyte kilobytes
        kilogram kilograms kilometer kilometers kilometre kilometres kilos kilowatt kilowatts kilt kilts
        kimono kimonos kin kind kinda kinder kindergarten kindergartens kindest kindle kindled kindles
        kindlier kindliest kindling kindly kindness kindnesses kindred kinds kinfolk king kingdom
        kingdoms kingfisher kingfishers kings kink kinked kinkier kinkiest kinking kinks kinky kinship
        kiosk kiosks kipper kiss kissed kisses kissing kit kitchen kitchenette kitchenettes kitchens
        kite kited kites kiting kits kitten kittens kitties kitty kiwi kiwis knack knacker knacks
        knapsack knapsacks knead kneaded kneading kneads knee kneecap kneecapped kneecapping kneecaps
        kneed kneeing kneel kneeling kneels knees knelt knew knickers knife knifed knifes knifing knight
        knighted knighthood knighthoods knighting knights knit knits knitted knitting knives knob knobs
        knock knocked knocker knockers knocking knockout knockouts knocks knoll knolls knot knots
        knotted knottier knottiest knotting knotty know knowing knowingly knowings knowledge
        knowledgeable known knows knuckle knuckled knuckles knuckling koala koalas koran korans kosher
        koshered koshering koshers kowtow kowtowed kowtowing kowtows kudos lab label labeled labeling
        labelled labelling labels labor laboratories laboratory labored laborer laborers laboring
        laborious laboriously labors labour laboured labourer labourers labouring labours labs labyrinth
        labyrinths lace laced lacerate lacerated lacerates lacerating laceration lacerations laces
        lacier laciest lacing lack lacked lacking lackluster lacklustre lacks lacquer lacquered
        lacquering lacquers lacrosse lacy lad ladder laddered laddering ladders lade laded laden lades
        ladies lading ladle ladled ladles ladling lads lady ladybug ladybugs ladylike lag lager laggard
        laggards lagged lagging lagoon lagoons lags laid lain lair lairs lake lakes lamb lambda lambed
        lambing lambs lame lamed lament lamentable lamentation lamentations lamented lamenting laments
        lamer lames lamest laming lamp lampoon lampooned lampooning lampoons lamps lance lanced lances
        lancing land landed lander landing landings landladies landlady landlocked landlord landlords
        landmark landmarks landowner landowners lands landscape landscaped landscapes landscaping
        landslid landslide landslides landsliding lane lanes language languages languid languish
        languished languishes languishing languor languorous languors lankier lankiest lanky lantern
        lanterns lap lapel lapels lapped lapping laps lapse lapsed lapses lapsing larcenies larceny lard
        larded larding lards large largely larger larges largest lark larked larking larks larva larvae
        larynges laryngitis larynx lascivious laser lasers lash lashed lashes lashing lass lasses last
        lasted lasting lastly lasts latch latched latches latching late lately latent later lateral
        lateraled lateraling laterals latest latex lath lathe lathed lather lathered lathering lathers
        lathes lathing laths latin latiner latins latitude latitudes latrine latrines latter lattice
        lattices laud laudable lauded lauding lauds laugh laughable laughed laughing laughingstock
        laughingstocks laughs laughter launch launched launcher launchers launches launching launder
        laundered laundering launders laundries laundry laureate laureates laurel laurels lava
        lavatories lavatory lavender lavenders lavish lavished lavisher lavishes lavishest lavishing law
        lawful lawless lawmaker lawmakers lawn lawns laws lawsuit lawsuits lawyer lawyers lax laxative
        laxatives laxer laxest laxity lay layer layered layering layers laying layman laymen layout
        layouts lays lazied lazier lazies laziest laziness lazy lazying leach lead leaded leaden leader
        leaders leadership leading leads leaf leafed leafier leafiest leafing leaflet leafleted
        leafleting leaflets leafs leafy league leagued leagues leaguing leak leakage leakages leaked
        leaking leaks leaky lean leaned leaner leanest leaning leans leap leaped leapfrog leapfrogged
        leapfrogging leapfrogs leaping leaps leapt learn learned learning learns learnt lease leased
        leases leash leashed leashes leashing leasing least leather leathery leave leaved leaves leaving
        lectern lecterns lecture lectured lecturer lecturers lectures lecturing led ledge ledger ledgers
        ledges lee leech leeched leeches leeching leek leeks leer leered leerier leeriest leering leers
        leery leeway left lefter leftest leftmost lefts leg legacies legacy legal legalise legalised
        legalises legalising legalistic legality legalize legalized legalizes legalizing legally legals
        legend legendary legends legged legging leggings legibility legible legibly legion legions
        legislate legislated legislates legislating legislation legislative legislator legislators
        legislature legislatures legitimacy legitimate legitimated legitimately legitimates legitimating
        legs legume legumes leisure leisurely lemme lemon lemonade lemons lend lending lends length
        lengthen lengthened lengthening lengthens lengthier lengthiest lengths lengthwise lengthy
        leniency lenient lens lenses lent lentil lentils leopard leopards leotard leotards leper lepers
        leprosy lesbian lesbians lesion lesions less lessen lessened lessening lessens lesser lesson
        lessons lest let letdown letdowns lethal lethargic lethargy lets letter lettered letterhead
        letterheads lettering letters letting lettuce lettuces letup letups leukaemia leukemia levee
        levees level leveled leveling levelled levelling levels lever leverage leveraged leverages
        leveraging levered levering levers levied levies levity levy levying lewd lewder lewdest lexical
        lexicon lexicons liabilities liability liable liaison liaisons liar liars libel libeled libeling
        libelled libelling libellous libelous libels liberal liberalisation liberalise liberalised
        liberalises liberalising liberalism liberalization liberalize liberalized liberalizes
        liberalizing liberally liberals liberate liberated liberates liberating liberation libertarian
        liberties liberty librarian librarians libraries library libretto lice licence licences license
        licensed licenses licensing lichen lichens lick licked licking licks licorice licorices lid lids
        lie lied lies lieu lieutenant lieutenants life lifeboat lifeboats lifeforms lifeguard lifeguards
        lifeless lifelike lifeline lifelines lifelong lifespan lifestyle lifestyles lifetime lifetimes
        lift lifted lifting lifts ligament ligaments ligature ligatures light lighted lighten lightened
        lightening lightens lighter lighters lightest lighthouse lighthouses lighting lightly lightness
        lightning lightninged lightnings lights lightweight lightweights lii likable like likeable liked
        likelier likeliest likelihood likelihoods likely liken likened likeness likenesses likening
        likens liker likes likest likewise liking lilac lilacs lilies lilt lilted lilting lilts lily
        limb limber limbered limbering limbers limbo limbs lime limed limelight limerick limericks limes
        limestone liming limit limitation limitations limited limiting limitless limits limousine
        limousines limp limped limper limpest limping limps linchpin linchpins line lineage lineages
        linear linearly lined linefeed linen liner liners lines linger lingered lingerie lingering
        lingers lingo lingoes linguist linguistic linguistics linguists liniment liniments lining
        linings link linkage linked linker linking links linoleum lint lion lioness lionesses lions lip
        lips lipstick lipsticked lipsticking lipsticks liquefied liquefies liquefy liquefying liqueur
        liqueurs liquid liquidate liquidated liquidates liquidating liquidation liquidations liquids
        liquor liquored liquorice liquoring liquors lisp lisped lisping lisps list listed listen
        listened listener listeners listening listens listing listings listless lists lit litanies
        litany liter literacy literal literally literals literary literate literates literature liters
        lithe lither lithest lithium litigation litre litres litter litterbug litterbugs littered
        littering litters little littler littlest liturgical liturgies liturgy livable live liveable
        lived livelier liveliest livelihood livelihoods liveliness lively liven livened livening livens
        liver livers lives livest livestock livid living livings lix lizard lizards llama llamas load
        loadable loaded loader loading loads loaf loafed loafer loafers loafing loafs loam loan loaned
        loaning loans loath loathe loathed loathes loathing loathings loathsome loaves lob lobbed
        lobbied lobbies lobbing lobby lobbying lobbyist lobbyists lobe lobes lobotomy lobs lobster
        lobsters local locale locales localise localised localises localising localities locality
        localize localized localizes localizing locally locals locate located locates locating location
        locations lock locked locker lockers locket lockets locking locks locksmith locksmiths
        locomotion locomotive locomotives locust locusts lodge lodged lodger lodgers lodges lodging
        lodgings loft lofted loftier loftiest loftiness lofting lofts lofty log logarithm logarithmic
        logged logger logging logic logical logically logician logo logs loin loincloth loincloths loins
        loiter loitered loiterer loiterers loitering loiters loll lolled lolling lollipop lollipops
        lolls lone lonelier loneliest loneliness lonely lonesome long longed longer longest longevity
        longhand longing longings longish longitude longitudes longitudinal longs longshoreman
        longshoremen look looked looking lookout lookouts looks loom loomed looming looms loon loonie
        loonier loonies looniest loons loony loop looped loophole loopholes looping loops loose loosed
        loosely loosen loosened loosening loosens looser looses loosest loosing loot looted looting
        loots lop lope loped lopes loping lopped lopping lops lopsided lord lorded lording lords lore
        lorries lorry lose loser losers loses losing loss losses lost lot lotion lotions lots lotteries
        lottery lotus lotuses loud louder loudest loudly loudness loudspeaker loudspeakers lounge
        lounged lounges lounging louse louses lousier lousiest lousy lovable love loved lovelier
        lovelies loveliest loveliness lovely lover lovers loves loving lovingly low lowdown lowed lower
        lowered lowering lowers lowest lowing lowlier lowliest lowly lows loyal loyaler loyalest
        loyalties loyalty lozenge lozenges lsd lubricant lubricants lubricate lubricated lubricates
        lubricating lubrication lucid luck lucked luckier luckiest luckily lucking lucks lucky lucrative
        ludicrous ludicrously lug luggage lugged lugging lugs lukewarm lull lullabies lullaby lulled
        lulling lulls lumber lumbered lumbering lumberjack lumberjacks lumbers luminaries luminary
        luminous lump lumped lumpier lumpiest lumping lumps lumpy lunacies lunacy lunar lunatic lunatics
        lunch lunched luncheon luncheons lunches lunching lunchtime lung lunge lunged lunges lunging
        lungs lupin lupine lupines lupins lurch lurched lurches lurching lure lured lures lurid luring
        lurk lurked lurking lurks luscious lush lusher lushes lushest lust lusted luster lustier
        lustiest lusting lustre lustrous lusts lusty lute lutes luxuriant luxuriate luxuriated
        luxuriates luxuriating luxuries luxurious luxury lvi lvii lxi lxii lxiv lxix lxvi lxvii lye
        lying lymph lymphatic lymphatics lynch lynched lynches lynching lyre lyres lyric lyrical lyrics
        macabre macaroni macaronis mace maced maces machete machetes machine machined machinery machines
        machining machinist machinists macho macing mackerel mackerels macroscopic mad madam madame
        madams madcap madcaps madden maddened maddening maddens madder maddest made madhouse madhouses
        madly madman madmen madness mads maelstrom maelstroms magazine magazines magenta maggot maggots
        magic magical magically magician magicians magistrate magistrates magnanimity magnanimous
        magnanimously magnate magnates magnesium magnet magnetic magnetise magnetised magnetises
        magnetising magnetism magnetize magnetized magnetizes magnetizing magnets magnificence
        magnificent magnified magnifies magnify magnifying magnitude magnitudes magnolia magnolias
        magnum magpie magpies mahoganies mahogany maid maiden maidens maids mail mailbox mailboxes
        mailed mailing mailman mailmen mails maim maimed maiming maims main mainframe mainframes
        mainland mainlands mainline mainly mains mainstay mainstays mainstream maintain maintainability
        maintainable maintained maintainer maintainers maintaining maintains maintenance maize maizes
        majestic majestically majesties majesty major majored majoring majorities majority majors make
        maker makers makes makeshift makeshifts makeup makeups making maladies maladjusted malady
        malaria male males malevolence malevolent malformed malfunction malice malicious maliciously
        malign malignancies malignancy malignant maligned maligning maligns mall mallard mallards
        malleable mallet mallets malls malnutrition malpractice malpractices malt malted malting
        maltreat maltreated maltreating maltreats malts mama mamas mamma mammal mammalian mammals
        mammoth mammoths man manacle manacled manacles manacling manage manageable managed management
        manager managerial managers manages managing mandate mandated mandates mandating mandatory
        mandible mandibles mandolin mandolins mane manes maneuver maneuvered maneuvering maneuvers mange
        manger mangers mangier mangiest mangle mangled mangles mangling mango mangoes mangrove mangroves
        mangy manhandle manhandled manhandles manhandling manhole manholes manhood mania maniac maniacal
        maniacs manias manic manicure manicured manicures manicuring manicurist manicurists manifest
        manifestation manifestations manifested manifesting manifestly manifesto manifestos manifests
        manifold manifolded manifolding manifolds manipulate manipulated manipulates manipulating
        manipulation manipulations mankind manlier manliest manliness manly manned mannequin mannequins
        manner mannerism mannerisms manners manning mannish manoeuvre manoeuvred manoeuvres manoeuvring
        manor manors manpower mans mansion mansions manslaughter mantel mantelpiece mantelpieces mantels
        mantle mantled mantles mantling manual manually manuals manufacture manufactured manufacturer
        manufacturers manufactures manufacturing manure manured manures manuring manuscript manuscripts
        many map maple maples mapped mapper mapping mappings maps mar marathon marathons marble marbled
        marbles marbling march marched marcher marches marching mare mares margarine margin marginal
        marginally margins maria marigold marigolds marijuana marina marinas marinate marinated
        marinates marinating marine mariner mariners marines marionette marionettes marital maritime
        mark marked markedly marker markers market marketable marketed marketing marketplace
        marketplaces markets marking markings marks marksman marksmen marmalade maroon marooned
        marooning maroons marquee marquees marred marriage marriages married marries marring marrow
        marrows marry marrying mars marsh marshal marshaled marshaling marshalled marshalling marshals
        marshes marshier marshiest marshmallow marshmallows marshy marsupial marsupials mart martial
        martin marts martyr martyrdom martyred martyring martyrs marvel marveled marveling marvelled
        marvelling marvellous marvelous marvels marxism marxisms marxist marxists mas mascara mascaraed
        mascaraing mascaras mascot mascots masculine masculines mash mashed mashes mashing mask masked
        masking masks masochist masochists mason masonry masons masquerade masqueraded masquerades
        masquerading mass massacre massacred massacres massacring massage massaged massages massaging
        massed masses massing massive massively mast master mastered masterful mastering masterly
        mastermind masterminded masterminding masterminds masterpiece masterpieces masters mastery
        masticate masticated masticates masticating masts masturbation mat matador matadors match
        matchbook matchbooks matched matches matching matchless matchmaker matchmakers mate mated
        material materialise materialised materialises materialising materialism materialist
        materialistic materialists materialize materialized materializes materializing materials
        maternal maternity mates math mathematical mathematically mathematician mathematicians
        mathematics maths mating matriarch matriarchal matriarchs matrices matriculate matriculated
        matriculates matriculating matriculation matrimonial matrimony matrix matron matronly matrons
        mats matt matte matted matter mattered mattering matters mattes matting mattress mattresses
        matts mature matured maturer matures maturest maturing maturities maturity maudlin maul mauled
        mauling mauls mausoleum mausoleums mauve maverick mavericks maxim maxima maximal maximise
        maximised maximises maximising maximize maximized maximizes maximizing maxims maximum maximums
        may maybe maybes mayhem mayonnaise mayor mayors mays maze mazes meadow meadows meager meagre
        meal mealier mealiest meals mealy mean meander meandered meandering meanders meaner meanest
        meaning meaningful meaningless meanings means meant meantime meanwhile measles measlier
        measliest measly measurable measure measured measurement measurements measures measuring meat
        meats mechanic mechanical mechanically mechanics mechanise mechanised mechanises mechanising
        mechanism mechanisms mechanize mechanized mechanizes mechanizing medal medallion medallions
        medals meddle meddled meddler meddlers meddles meddlesome meddling media median medias mediate
        mediated mediates mediating mediation mediator mediators medical medically medicals medicate
        medicated medicates medicating medication medications medicinal medicine medicines medieval
        mediocre mediocrities mediocrity meditate meditated meditates meditating meditation meditations
        medium mediums medley medleys meek meeker meekest meekly meekness meet meeting meetings meets
        megabyte megabytes megalomaniac megaphone megaphoned megaphones megaphoning megaton megatons
        melancholy mellow mellowed mellower mellowest mellowing mellows melodic melodies melodious
        melodrama melodramas melodramatic melody melon melons melt melted melting melts member members
        membership memberships membrane membranes memento mementos memo memoir memoirs memorable
        memorably memorandum memorandums memorial memorials memories memorise memorised memorises
        memorising memorize memorized memorizes memorizing memory memos men menace menaced menaces
        menacing menagerie menageries mend mended mending mends menial menials menopause menstrual
        menstruate menstruated menstruates menstruating menstruation mental mentalities mentality
        mentally menthol mention mentioned mentioning mentions mentor mentored mentoring mentors menu
        menus meow meowed meowing meows mercantile mercenaries mercenary merchandise merchandised
        merchandises merchandising merchant merchants mercies merciful mercifully merciless mercilessly
        mercury mercy mere merely meres merest merge merged merger mergers merges merging meridian
        meridians meringue meringues merit merited meriting merits mermaid mermaids merrier merriest
        merrily merriment merry mes mesdames mesh meshed meshes meshing mess message messages messed
        messenger messengers messes messier messiest messing messy met metabolic metabolism metabolisms
        metal metallic metallurgy metals metamorphose metamorphoses metamorphosis metaphor metaphorical
        metaphorically metaphors metaphysical metaphysics mete meted meteor meteoric meteorite
        meteorites meteorologist meteorologists meteorology meteors meter metered metering meters metes
        method methodical methodology methods meticulous meting metre metres metric metro metropolis
        metropolises metropolitan metros mettle mew mewed mewing mews mezzanine mezzanines miaow miaowed
        miaowing miaows mice microbe microbes microbiology microcode microcomputer microcomputers
        microfiche microfilm microfilmed microfilming microfilms micrometer micrometers micrometre
        micrometres microorganism microorganisms microphone microphones microprocessor microscope
        microscopes microscopic microsecond microseconds microwave microwaved microwaves microwaving
        midday middle middleman middlemen middles midget midgets midnight midriff midriffs midst
        midstream midsummer midway midways midwife midwifed midwifes midwifing midwives mien miens might
        mightier mightiest mighty migraine migraines migrant migrants migrate migrated migrates
        migrating migration migrations migratory mike miked mikes miking mild milder mildest mildew
        mildewed mildewing mildews mildly mile mileage mileages miles milestone milestones militancy
        militant militants militarily military militate militated militates militating militia militias
        milk milked milker milkier milkiest milking milkman milkmen milks milky mill milled miller
        millers milligram milligrams millimeter millimeters millimetre millimetres milliner milliners
        millinery milling million millionaire millionaires millions millionth millionths millisecond
        milliseconds mills mime mimed mimes mimic mimicked mimicking mimicries mimicry mimics miming
        mince minced mincemeat minces mincing mind mindbogglingly minded mindedness mindful minding
        mindless mindlessly minds mine mined minefield miner mineral minerals miners mines mingle
        mingled mingles mingling miniature miniatures minibus minibuses minicomputer minimal minimalism
        minimalist minimally minimise minimised minimises minimising minimize minimized minimizes
        minimizing minimum minimums mining minion minions minister ministered ministerial ministering
        ministers ministries ministry mink minks minnow minnows minor minored minoring minorities
        minority minors minstrel minstrels mint minted minting mints minuet minuets minus minuscule
        minuscules minuses minute minuted minuter minutes minutest minuting miracle miracles miraculous
        miraculously mirage mirages mire mired mires miring mirror mirrored mirroring mirrors mirth
        misadventure misadventures misapprehension misappropriate misappropriated misappropriates
        misappropriating misappropriation misappropriations misbehave misbehaved misbehaves misbehaving
        misbehavior misbehaviour miscarriage miscarriages miscarried miscarries miscarry miscarrying
        miscellaneous miscellany mischief mischievous misconception misconceptions misconduct
        misconducted misconducting misconducts misconstrue misconstrued misconstrues misconstruing
        misdeed misdeeds misdemeanor misdemeanors misdemeanour misdemeanours misdirect misdirected
        misdirecting misdirection misdirects miser miserable miserably miseries miserly misers misery
        misfit misfits misfitted misfitting misfortune misfortunes misgiving misgivings misguide
        misguided misguides misguiding mishap mishaps misinform misinformation misinformed misinforming
        misinforms misinterpret misinterpretation misinterpreted misinterpreting misinterprets misjudge
        misjudged misjudges misjudging mislaid mislay mislaying mislays mislead misleading misleads
        misled mismanagement mismatch mismatched mismatches mismatching misnomer misnomers misplace
        misplaced misplaces misplacing misprint misprinted misprinting misprints misquote misquoted
        misquotes misquoting misread misreading misreads misrepresent misrepresentation
        misrepresentations misrepresented misrepresenting misrepresents miss missed misses misshapen
        missile missiles missing mission missionaries missionary missions missive missives misspell
        misspelled misspelling misspellings misspells mist mistake mistaken mistakenly mistakes
        mistaking misted mister mistier mistiest misting mistletoe mistook mistress mistresses mistrust
        mistrusted mistrusting mistrusts mists misty mistype mistyping misunderstand misunderstanding
        misunderstandings misunderstands misunderstood misuse misused misuses misusing mite mites
        mitigate mitigated mitigates mitigating mitt mitten mittens mitts mix mixed mixer mixers mixes
        mixing mixture mixtures mnemonic mnemonics moan moaned moaning moans moat moats mob mobbed
        mobbing mobile mobiles mobilisation mobilisations mobilise mobilised mobilises mobilising
        mobility mobilization mobilizations mobilize mobilized mobilizes mobilizing mobs moccasin
        moccasins mock mocked mockeries mockery mocking mockingbird mockingbirds mocks mod modal mode
        model modeled modeling modelings modelled modelling modellings models moderate moderated
        moderately moderates moderating moderation moderator moderators modern modernisation modernise
        modernised modernises modernising modernity modernization modernize modernized modernizes
        modernizing moderns modes modest modestly modesty modicum modicums modification modifications
        modified modifier modifiers modifies modify modifying modular modulate modulated modulates
        modulating modulation modulations module modules mohair moist moisten moistened moistening
        moistens moister moistest moisture molar molars molasses mold molded moldier moldiest molding
        moldings molds moldy mole molecular molecule molecules moles molest molested molesting molests
        mollified mollifies mollify mollifying mollusc molluscs mollusk mollusks molt molted molten
        molting molts mom moment momentarily momentary momentous moments momentum moms monarch
        monarchies monarchs monarchy monasteries monastery monastic monastics monday mondays monetarism
        monetary money mongoose mongrel mongrels monies monitor monitored monitoring monitors monk
        monkey monkeyed monkeying monkeys monks monochrome monogamous monogamy monogram monogrammed
        monogramming monograms monolithic monologue monologues monopolies monopolise monopolised
        monopolises monopolising monopolize monopolized monopolizes monopolizing monopoly monorail
        monorails monosyllable monosyllables monotonically monotonous monotony monsoon monsoons monster
        monsters monstrosities monstrosity monstrous month monthlies monthly months monument monumental
        monuments moo mood moodier moodiest moodily moods moody mooed mooing moon moonbeam moonbeams
        mooned mooning moonlight moonlighted moonlighting moonlights moons moor moored mooring moorings
        moors moos moose moot mooted mooting moots mop mope moped mopes moping mopped mopping mops moral
        morale moralist moralists moralities morality morally morals morass morasses moratorium
        moratoriums morbid more moreover morgue morgues morn morning mornings morns moron moronic morons
        morose morphine morphology morsel morsels mortal mortality mortally mortals mortar mortared
        mortaring mortars mortgage mortgaged mortgages mortgaging mortification mortified mortifies
        mortify mortifying mortuaries mortuary mosaic mosaics mosque mosques mosquito mosquitoes moss
        mosses mossier mossiest mossy most mostly motel motels moth mothball mothballed mothballing
        mothballs mother mothered motherhood mothering motherly mothers moths motif motifs motion
        motioned motioning motionless motions motivate motivated motivates motivating motivation
        motivations motive motives motley motleys motlier motliest motor motorbike motorbikes motorcade
        motorcades motorcycle motorcycled motorcycles motorcycling motored motoring motorise motorised
        motorises motorising motorist motorists motorize motorized motorizes motorizing motors motorway
        motorways motto mottoes mould moulded mouldier mouldiest moulding mouldings moulds mouldy moult
        moulted moulting moults mound mounded mounding mounds mount mountain mountaineer mountaineered
        mountaineering mountaineers mountainous mountains mounted mounting mounts mourn mourned mourner
        mourners mournful mourning mourns mouse moused mouses mousier mousiest mousing mousse moussed
        mousses moussing moustache moustaches mousy mouth mouthed mouthful mouthfuls mouthing mouthpiece
        mouthpieces mouths movable movables move moved movement movements mover movers moves movie
        movies moving mow mowed mower mowers mowing mows mrs much muck mucked mucking mucks mucous mucus
        mud muddied muddier muddies muddiest muddle muddled muddles muddling muddy muddying muff muffed
        muffin muffing muffins muffle muffled muffler mufflers muffles muffling muffs mug mugged mugger
        muggers muggier muggiest mugginess mugging muggy mugs mulch mulched mulches mulching mule mules
        mull mulled mulling mulls multi multinational multinationals multiple multiples multiplication
        multiplications multiplicative multiplicities multiplicity multiplied multiplies multiply
        multiplying multiprocessing multitasking multitude multitudes mum mumble mumbled mumbles
        mumbling mummies mummified mummifies mummify mummifying mummy mumps mums munch munched munches
        munching mundane municipal municipalities municipality municipals mural murals murder murdered
        murderer murderers murdering murderous murders murkier murkiest murky murmur murmured murmuring
        murmurs muscle muscled muscles muscling muscular muse mused muses museum museums mush mushed
        mushes mushier mushiest mushing mushroom mushroomed mushrooming mushrooms mushy music musical
        musically musicals musician musicians musing musk musket muskets muslim muslims muss mussed
        mussel mussels musses mussing must mustache mustaches mustang mustangs mustard muster mustered
        mustering musters mustier mustiest musts musty mutant mutants mutate mutated mutates mutating
        mutation mutations mute muted mutely muter mutes mutest mutilate mutilated mutilates mutilating
        mutilation mutilations muting mutinied mutinies mutinous mutiny mutinying mutt mutter muttered
        muttering mutters mutton mutts mutual mutually muzzle muzzled muzzles muzzling myopic myriad
        myriads mys myself mysteries mysterious mysteriously mystery mystic mystical mysticism mystics
        mystified mystifies mystify mystifying myth mythical mythological mythologies mythology myths
        nab nabbed nabbing nabs nag nagged nagging nags nail nailed nailing nails naive naively naiver
        naivest naivety naked nakedness name named nameless namely names namesake namesakes naming nap
        napalm napalmed napalming napalms nape napes napkin napkins napped nappies napping nappy naps
        narcotic narcotics narrate narrated narrates narrating narration narrations narrative narratives
        narrator narrators narrow narrowed narrower narrowest narrowing narrowly narrowness narrows
        nasal nasals nastier nastiest nastily nastiness nasty nation national nationalise nationalised
        nationalises nationalising nationalism nationalist nationalistic nationalists nationalities
        nationality nationalize nationalized nationalizes nationalizing nationally nationals nations
        nationwide native natives nativities nativity nattier nattiest natty natural naturalisation
        naturalise naturalised naturalises naturalising naturalist naturalists naturalization naturalize
        naturalized naturalizes naturalizing naturally naturalness naturals nature natures naught
        naughtier naughtiest naughtily naughtiness naughts naughty nausea nauseate nauseated nauseates
        nauseating nauseous nautical naval navel navels navies navigable navigate navigated navigates
        navigating navigation navigator navigators navy nay nays nazi nazis near nearby neared nearer
        nearest nearing nearly nears nearsighted nearsightedness neat neater neatest neatly neatness
        nebula nebulae nebulous necessaries necessarily necessary necessitate necessitated necessitates
        necessitating necessities necessity neck necked neckerchief neckerchiefs necking necklace
        necklaces neckline necklines necks necktie neckties necrophilia nectar nectarine nectarines need
        needed needier neediest needing needle needled needles needless needlessly needlework needling
        needs needy negate negated negates negating negation negations negative negatived negatively
        negatives negativing neglect neglected neglectful neglecting neglects negligee negligees
        negligence negligent negligently negligible negotiable negotiate negotiated negotiates
        negotiating negotiation negotiations negotiator negotiators negro negroes neigh neighbor
        neighbored neighborhood neighborhoods neighboring neighborliness neighborly neighbors neighbour
        neighboured neighbourhood neighbourhoods neighbouring neighbourliness neighbourly neighbours
        neighed neighing neighs neither neon neophyte neophytes nephew nephews nepotism nerve nerved
        nerves nerving nervous nervously nervousness nest nested nesting nestle nestled nestles nestling
        nests net nether nets netted netting nettle nettled nettles nettling network networked
        networking networks neural neurologist neurologists neurology neuron neurons neuroses neurosis
        neurotic neurotics neuter neutered neutering neuters neutral neutralise neutralised neutralises
        neutralising neutrality neutralize neutralized neutralizes neutralizing neutrals neutron
        neutrons never nevertheless new newbie newbies newborn newborns newcomer newcomers newer newest
        newfangled newly news newsagents newscast newscaster newscasters newscasts newsier newsiest
        newsletter newsletters newspaper newspapers newsprint newsstand newsstands newsy newt newton
        newts next nibble nibbled nibbles nibbling nice nicely nicer nicest niceties nicety niche niches
        nick nicked nickel nickels nicking nickname nicknamed nicknames nicknaming nicks nicotine niece
        nieces niftier niftiest nifty nigh night nightclub nightclubbed nightclubbing nightclubs
        nightfall nightgown nightgowns nightingale nightingales nightly nightmare nightmares nightmarish
        nights nighttime nil nimble nimbler nimblest nimbly nincompoop nincompoops nine nines nineteen
        nineteens nineteenth nineteenths nineties ninetieth ninetieths ninety ninnies ninny ninth ninths
        nip nipped nippier nippiest nipping nipple nipples nippy nips nit nitrate nitrated nitrates
        nitrating nitrogen nits nitwit nitwits nobility noble nobleman noblemen nobler nobles noblest
        noblewoman noblewomen nobly nobodies nobody nocturnal nod nodded nodding node nodes nods noes
        noise noised noiseless noiselessly noises noisier noisiest noisily noisiness noising noisy nomad
        nomadic nomads nomenclature nomenclatures nominal nominally nominate nominated nominates
        nominating nomination nominations nominative nominatives nominee nominees non nonchalance
        nonchalant nonchalantly noncommittal nonconformist nonconformists nondescript none nonentities
        nonentity nonetheless nonfiction nonflammable nonpartisan nonpartisans nonprofit nonprofits
        nonresident nonresidents nonsense nonsensical nonstandard nonstop nontrivial nonviolence noodle
        noodled noodles noodling nook nooks noon noose nooses nor norm normal normality normally norms
        north northeast northeasterly northeastern northerlies northerly northern northward northwest
        northwestern nose nosebleed nosebleeds nosed noses nosier nosiest nosing nostalgia nostalgic
        nostril nostrils nosy not notable notables notably notation notations notch notched notches
        notching note notebook notebooks noted notes noteworthy nothing nothingness nothings notice
        noticeable noticeably noticeboard noticeboards noticed notices noticing notification
        notifications notified notifies notify notifying noting notion notional notions notoriety
        notorious notoriously notwithstanding nougat nougats nought noughts noun nouns nourish nourished
        nourishes nourishing nourishment nova novel novelist novelists novels novelties novelty november
        novembers novice novices now nowadays nowhere noxious nozzle nozzles nuance nuances nuclear
        nuclei nucleus nude nuder nudes nudest nudge nudged nudges nudging nudity nugget nuggets
        nuisance nuisances null nullified nullifies nullify nullifying nulls numb numbed number numbered
        numbering numbers numbest numbing numbness numbs numeral numerals numerate numerator numerators
        numeric numerical numerically numerous nun nuns nuptial nuptials nurse nursed nursemaid
        nursemaids nurseries nursery nurses nursing nurture nurtured nurtures nurturing nut nutcracker
        nutcrackers nutmeg nutmegs nutrient nutrients nutriment nutriments nutrition nutritional
        nutritious nuts nutshell nutshells nutted nuttier nuttiest nutting nutty nuzzle nuzzled nuzzles
        nuzzling nylon nymph nymphs oaf oafs oak oaks oar oared oaring oars oases oasis oath oaths
        oatmeal obedience obedient obediently obelisk obelisks obese obesity obey obeyed obeying obeys
        obfuscation obituaries obituary object objected objecting objection objectionable objections
        objective objectively objectives objectivity objector objectors objects obligate obligated
        obligates obligating obligation obligations obligatory oblige obliged obliges obliging oblique
        obliques obliterate obliterated obliterates obliterating obliteration oblivion oblivious oblong
        oblongs obnoxious oboe oboes obscene obscener obscenest obscenities obscenity obscure obscured
        obscurer obscures obscurest obscuring obscurities obscurity observable observance observances
        observant observation observations observatories observatory observe observed observer observers
        observes observing obsess obsessed obsesses obsessing obsession obsessions obsessive
        obsolescence obsolescent obsolete obsoleted obsoletes obsoleting obstacle obstacles obstetrician
        obstetricians obstetrics obstinacy obstinate obstruct obstructed obstructing obstruction
        obstructions obstructive obstructs obtain obtainable obtained obtaining obtains obtrusive obtuse
        obtuser obtusest obvious obviously occasion occasional occasionally occasioned occasioning
        occasions occupancy occupant occupants occupation occupational occupations occupied occupies
        occupy occupying occur occurred occurrence occurrences occurring occurs ocean oceanic
        oceanography oceans octagon octagonal octagons octal octave octaves october octobers octopus
        octopuses ocular oculars odd odder oddest oddities oddity oddly odds ode odes odious odometer
        odometers odor odors odour odours oesophagi oesophagus off offbeat offbeats offed offence
        offences offend offended offender offenders offending offends offense offenses offensive
        offensiveness offensives offer offered offering offerings offers offhand office officer officers
        offices official officially officials officiate officiated officiates officiating officious
        offing offings offload offs offset offsets offsetting offshoot offshoots offshore offspring
        offstage offstages often oftener oftenest ogle ogled ogles ogling ogre ogres ohm ohms ohs oil
        oiled oilier oiliest oiling oils oily ointment ointments okay okayed okaying okays oked oking
        okra okras oks old olden older oldest olfactories olfactory olive olives omega omelet omelets
        omelette omelettes omen omens ominous ominously omission omissions omit omits omitted omitting
        omnibus omnipotence omnipotent omnipresent omniscient once oncoming one onerous ones oneself
        ongoing onion onions onlooker onlookers only onomatopoeia onrush onrushes onset onsets onslaught
        onslaughts onto onus onuses onward onwards oodles ooze oozed oozes oozing opal opals opaque
        opaqued opaquer opaques opaquest opaquing open opened opener openers openest opening openings
        openly openness opens opera operand operands operas operate operated operates operatic operating
        operation operational operations operative operatives operator operators ophthalmologist
        ophthalmologists ophthalmology opinion opinionated opinions opium opossum opossums opponent
        opponents opportune opportunist opportunists opportunities opportunity oppose opposed opposes
        opposing opposite opposites opposition oppress oppressed oppresses oppressing oppression
        oppressive oppressor oppressors opt opted optic optical optician opticians optics optima optimal
        optimisation optimise optimised optimises optimising optimism optimist optimistic optimists
        optimization optimize optimized optimizes optimizing optimum optimums opting option optional
        optionally optioned optioning options optometrist optometrists opts opulent opus opuses oracle
        oracles oral orals orange oranges orangutan orangutans oration orations orator oratories orators
        oratory orbit orbital orbitals orbited orbiting orbits orchard orchards orchestra orchestral
        orchestras orchestrate orchestrated orchestrates orchestrating orchestration orchestrations
        orchid orchids ordain ordained ordaining ordains ordeal ordeals order ordered ordering orderlies
        orderly orders ordinance ordinances ordinaries ordinarily ordinary ordination ordinations ore
        ores organ organic organics organisation organisational organisations organise organised
        organiser organisers organises organising organism organisms organist organists organization
        organizational organizations organize organized organizer organizers organizes organizing organs
        orgasm orgies orgy orient oriental orientate orientated orientates orientating orientation
        orientations oriented orienting orients orifice origin original originality originally originals
        originate originated originates originating originator originators origins ornament ornamental
        ornamented ornamenting ornaments ornate ornately ornithologist ornithologists ornithology orphan
        orphanage orphanages orphaned orphaning orphans orthodontist orthodontists orthodox orthogonal
        orthogonality orthography orthopaedics orthopedics oscillate oscillated oscillates oscillating
        oscillation oscillations oscilloscope osmosis ostensible ostensibly ostentation ostentatious
        ostracise ostracised ostracises ostracising ostracize ostracized ostracizes ostracizing ostrich
        ostriches other others otherwise otter otters ouch ought ounce ounces our ours ourselves oust
        ousted ouster ousters ousting ousts out outbound outbreak outbreaks outburst outbursts outcast
        outcasts outclass outclassed outclasses outclassing outcome outcomes outcries outcry outdated
        outdid outdistance outdistanced outdistances outdistancing outdo outdoes outdoing outdone
        outdoor outdoors outed outer outermost outfield outfields outfit outfits outfitted outfitting
        outgoing outgrew outgrow outgrowing outgrown outgrows outgrowth outgrowths outhouse outhouses
        outing outings outlaid outlandish outlast outlasted outlasting outlasts outlaw outlawed
        outlawing outlaws outlay outlaying outlays outlet outlets outline outlined outlines outlining
        outlive outlived outlives outliving outlook outlooks outlying outmoded outnumber outnumbered
        outnumbering outnumbers outpatient outpatients outpost outposts output outputs outputted
        outputting outrage outraged outrageous outrageously outrages outraging outran outright outrun
        outrunning outruns outs outset outsets outshine outshines outshining outshone outside outsider
        outsiders outsides outskirt outskirts outsmart outsmarted outsmarting outsmarts outspoken
        outstanding outstandingly outstation outstations outstrip outstripped outstripping outstrips
        outward outwardly outwards outweigh outweighed outweighing outweighs outwit outwits outwitted
        outwitting ova oval ovals ovaries ovary ovation ovations oven ovens over overall overalls
        overate overbear overbearing overbears overblown overboard overbore overborne overburden
        overburdened overburdening overburdens overcame overcast overcasting overcasts overcharge
        overcharged overcharges overcharging overcoat overcoats overcome overcomes overcoming overcrowd
        overcrowded overcrowding overcrowds overdid overdo overdoes overdoing overdone overdose
        overdosed overdoses overdosing overdraft overdraw overdrawing overdrawn overdraws overdrew
        overdue overeat overeaten overeating overeats overestimate overestimated overestimates
        overestimating overflow overflowed overflowing overflows overgrew overgrow overgrowing overgrown
        overgrows overhand overhands overhang overhanging overhangs overhaul overhauled overhauling
        overhauls overhead overheads overhear overheard overhearing overhears overheat overheated
        overheating overheats overhung overkill overlaid overlain overland overlap overlapped
        overlapping overlaps overlay overlaying overlays overlie overlies overload overloaded
        overloading overloads overlong overlook overlooked overlooking overlooks overly overlying
        overnight overnights overpass overpasses overpopulation overpower overpowered overpowering
        overpowers overprice overpriced overprices overpricing overprint overprinted overprinting
        overprints overran overrate overrated overrates overrating overreact overreacted overreacting
        overreacts overridden override overrides overriding overrode overrule overruled overrules
        overruling overrun overrunning overruns overs oversampling oversaw overseas oversee overseeing
        overseen overseer overseers oversees overshadow overshadowed overshadowing overshadows overshoot
        overshooting overshoots overshot oversight oversights oversimplification oversleep oversleeping
        oversleeps overslept overstate overstated overstates overstating overstep overstepped
        overstepping oversteps overt overtake overtaken overtakes overtaking overthrew overthrow
        overthrowing overthrown overthrows overtime overtimes overtly overtone overtones overtook
        overture overtures overturn overturned overturning overturns overuse overused overuses overusing
        overview overweight overwhelm overwhelmed overwhelming overwhelmingly overwhelms overwork
        overworked overworking overworks overwrite overwrites overwriting overwritten overwrought ovum
        owe owed owes owing owl owls own owned owner owners ownership owning owns oxen oxidation oxide
        oxides oxidise oxidised oxidises oxidising oxidize oxidized oxidizes oxidizing oxygen oyster
        oysters ozone pace paced pacemaker pacemakers paces pacific pacified pacifier pacifiers pacifies
        pacifism pacifist pacifists pacify pacifying pacing pack package packaged packages packaging
        packed packer packers packet packets packing packs pact pacts pad padded paddies padding paddle
        paddled paddles paddling paddock paddocked paddocking paddocks paddy padlock padlocked
        padlocking padlocks pads paediatrician paediatricians paediatrics pagan pagans page pageant
        pageantry pageants paged pager pages pagination paging pagoda pagodas paid pail pails pain
        pained painful painfuller painfullest painfully paining painless painlessly pains painstaking
        paint painted painter painting paintings paints pair paired pairing pairs pajamas pal palace
        palaces palaeontologist palaeontologists palaeontology palatable palate palates palatial pale
        paled paleontologist paleontologists paleontology paler pales palest palette palettes paling
        pall pallbearer pallbearers palled pallid palling pallor palls palm palmed palming palms
        palomino palominos palpable palpably pals paltrier paltriest paltry pamper pampered pampering
        pampers pamphlet pamphlets pan panacea panaceas pancake pancaked pancakes pancaking pancreas
        pancreases pancreatic panda pandas pandemonium pander pandered pandering panders pane panel
        paneled paneling panelled panelling panellings panels panes pang pangs panhandle panhandled
        panhandler panhandlers panhandles panhandling panic panicked panicking panicky panics panned
        panning panorama panoramas panoramic pans pansies pansy pant panted panther panthers pantie
        panties panting pantomime pantomimed pantomimes pantomiming pantries pantry pants pap papa
        papacies papacy papal papas papaya papayas paper paperback paperbacks papered papering papers
        paperweight paperweights paperwork paprika papyri papyrus par parable parables parachute
        parachuted parachutes parachuting parade paraded parades paradigm parading paradise paradises
        paradox paradoxes paradoxical paradoxically paraffin paragon paragons paragraph paragraphed
        paragraphing paragraphs parakeet parakeets parallel paralleled paralleling parallels paralyse
        paralysed paralyses paralysing paralysis paralytic paralytics paralyze paralyzed paralyzes
        paralyzing parameter parameters paramount paranoia paranoid paranoids paraphernalia paraphrase
        paraphrased paraphrases paraphrasing paraplegic paraplegics parasite parasites parasitic parasol
        parasols paratrooper paratroopers parcel parceled parceling parcelled parcelling parcels parch
        parched parches parching parchment parchments pardon pardonable pardoned pardoning pardons pare
        pared parent parentage parental parented parentheses parenthesis parenthetical parenthood
        parenting parents pares paring parish parishes parishioner parishioners parity park parka parkas
        parked parking parks parkway parkways parliament parliamentary parliaments parlor parlors
        parlour parlours parochial parodied parodies parody parodying parole paroled paroles paroling
        parred parring parrot parroted parroting parrots pars parse parsec parsecs parsed parser parses
        parsing parsley parsnip parsnips parson parsonage parsonages parsons part partake partaken
        partakes partaking parted partial partiality partially partials participant participants
        participate participated participates participating participation participle participles
        particle particles particular particularly particulars partied parties parting partings partisan
        partisans partition partitioned partitioning partitions partly partner partnered partnering
        partners partnership partnerships partook partridge partridges parts party partying pas pass
        passable passage passages passageway passageways passbook passbooks passed passenger passengers
        passer passes passing passion passionate passionately passions passive passively passives
        passover passovers passport passports password passwords past pasta pastas paste pasted pastel
        pastels pastes pasteurisation pasteurise pasteurised pasteurises pasteurising pasteurization
        pasteurize pasteurized pasteurizes pasteurizing pastiche pastier pasties pastiest pastime
        pastimes pasting pastor pastoral pastorals pastors pastries pastry pasts pasture pastured
        pastures pasturing pasty pat patch patched patches patching patchwork patchworks patchy pate
        patent patented patenting patently patents paternal paternalism paternity pates path pathetic
        pathetically pathological pathologist pathologists pathology pathos paths pathway pathways
        patience patient patienter patientest patiently patients patio patios patriarch patriarchal
        patriarchs patrimonies patrimony patriot patriotic patriotism patriots patrol patrolled
        patrolling patrols patron patronage patronages patronise patronised patronises patronising
        patronize patronized patronizes patronizing patrons pats patted patter pattered pattering
        pattern patterned patterning patterns patters patties patting patty paucity paunch paunches
        paunchier paunchiest paunchy pauper paupers pause paused pauses pausing pave paved pavement
        pavements paves pavilion pavilions paving paw pawed pawing pawn pawnbroker pawnbrokers pawned
        pawning pawns paws pay payable payed payer payers paying payload payment payments payoff payoffs
        payroll payrolls pays pea peace peaceable peaceful peacefully peacemaker peacemakers peaces
        peach peaches peacock peacocks peak peaked peaking peaks peal pealed pealing peals peanut
        peanuts pear pearl pearled pearling pearls pears peas peasant peasants peat pebble pebbled
        pebbles pebbling pecan pecans peck pecked pecking pecks peculiar peculiarities peculiarity
        peculiarly pedagogy pedal pedaled pedaling pedalled pedalling pedals pedant pedantic pedantry
        pedants peddle peddled peddler peddlers peddles peddling pedestal pedestals pedestrian
        pedestrians pediatrician pediatricians pediatrics pedigree pedigrees pedlar pedlars peek peeked
        peeking peeks peel peeled peeling peels peep peeped peeping peeps peer peered peering peerless
        peers peeve peeved peeves peeving peevish peg pegged pegging pegs pelican pelicans pellet
        pelleted pelleting pellets pelt pelted pelting pelts pelvic pelvis pelvises pen penal penalise
        penalised penalises penalising penalize penalized penalizes penalizing penalties penalty penance
        penances pence penchant pencil penciled penciling pencilled pencilling pencillings pencils pend
        pendant pendants pended pending pends pendulum pendulums penetrate penetrated penetrates
        penetrating penetration penetrations penguin penguins penicillin peninsula peninsulas penis
        penises penitence penitent penitentiaries penitentiary penitents penknife penknives penmanship
        pennant pennants penned pennies penniless penning penny pens pension pensioned pensioner
        pensioners pensioning pensions pensive pensively pentagon pentagonal pentagons penthouse
        penthouses penultimate peon peonies peons peony people peopled peoples peopling pep pepped
        pepper peppered peppering peppermint peppermints peppers pepping peps per perceive perceived
        perceives perceiving percent percentage percentages percents perceptible perception perceptions
        perceptive perch perchance perched perches perching percolate percolated percolates percolating
        percolation percolator percolators percussion peremptory perennial perennials perfect perfected
        perfecter perfectest perfecting perfection perfectionist perfectionists perfections perfectly
        perfects perforate perforated perforates perforating perforation perforations perform
        performance performances performed performer performers performing performs perfume perfumed
        perfumes perfuming perfunctorily perfunctory perhaps peril periled periling perilled perilling
        perilous perilously perils perimeter perimeters period periodic periodical periodically
        periodicals periods peripheral peripherals peripheries periphery periscope periscopes perish
        perishable perishables perished perishes perishing perjure perjured perjures perjuries perjuring
        perjury perk perked perkier perkiest perking perks perky permanence permanent permanently
        permanents permeate permeated permeates permeating permissible permission permissions permissive
        permit permits permitted permitting permutation permutations pernicious peroxide peroxided
        peroxides peroxiding perpendicular perpendiculars perpetrate perpetrated perpetrates
        perpetrating perpetrator perpetrators perpetual perpetually perpetuals perpetuate perpetuated
        perpetuates perpetuating perplex perplexed perplexes perplexing perplexities perplexity
        persecute persecuted persecutes persecuting persecution persecutions persecutor persecutors
        perseverance persevere persevered perseveres persevering persist persisted persistence
        persistent persistently persisting persists person persona personable personal personalise
        personalised personalises personalising personalities personality personalize personalized
        personalizes personalizing personally personals personification personifications personified
        personifies personify personifying personnel persons perspective perspectives perspiration
        perspire perspired perspires perspiring persuade persuaded persuades persuading persuasion
        persuasions persuasive persuasively pert pertain pertained pertaining pertains perter pertest
        pertinent perturb perturbed perturbing perturbs perusal perusals peruse perused peruses perusing
        pervade pervaded pervades pervading pervasive perverse perversion perversions pervert perverted
        perverting perverts peskier peskiest pesky pessimism pessimist pessimistic pessimists pest
        pester pestered pestering pesters pesticide pesticides pestilence pestilences pests pet petal
        petals peter petered petering peters petite petites petition petitioned petitioning petitions
        petrified petrifies petrify petrifying petrol petroleum pets petted petticoat petticoats pettier
        pettiest pettiness petting petty petulant petunia petunias pew pews pewter pewters phantom
        phantoms pharmaceutical pharmaceuticals pharmacies pharmacist pharmacists pharmacy phase phased
        phases phasing pheasant pheasants phenomena phenomenal phenomenally phenomenon phenomenons
        philanthropic philanthropies philanthropist philanthropists philanthropy philosopher
        philosophers philosophical philosophies philosophise philosophised philosophises philosophising
        philosophize philosophized philosophizes philosophizing philosophy phlegm phlegmatic phobia
        phobias phoenix phone phoned phones phonetic phonetics phoney phoneys phonics phonied phonier
        phonies phoniest phoning phonograph phonographs phony phonying phosphor phosphorescence
        phosphorescent phosphorus photo photocopied photocopier photocopiers photocopies photocopy
        photocopying photoed photogenic photograph photographed photographer photographers photographic
        photographing photographs photography photoing photon photons photos photosynthesis
        phototypesetter phrase phrased phraseology phrases phrasing physic physical physically physicals
        physician physicians physicist physicists physics physiological physiology physique physiques
        pianist pianists piano pianos piccolo piccolos pick pickax pickaxed pickaxes pickaxing picked
        picket picketed picketing pickets pickier pickiest picking pickle pickled pickles pickling
        pickpocket pickpockets picks pickup pickups picky picnic picnicked picnicking picnics pictorial
        pictorials picture pictured pictures picturesque picturing piddle piddled piddles piddling pie
        piece pieced piecemeal pieces piecework piecing pier pierce pierced pierces piercing piers pies
        piety pig pigeon pigeonhole pigeonholed pigeonholes pigeonholing pigeons pigged pigging piggish
        piggyback piggybacked piggybacking piggybacks pigheaded pigment pigments pigpen pigpens pigs
        pigtail pigtails pike piked pikes piking pile piled piles pilfer pilfered pilfering pilfers
        pilgrim pilgrimage pilgrimages pilgrims piling pill pillage pillaged pillages pillaging pillar
        pillars pilled pilling pillow pillowcase pillowcases pillowed pillowing pillows pills pilot
        piloted piloting pilots pimple pimples pimplier pimpliest pimply pin pinch pinched pinches
        pinching pincushion pincushions pine pineapple pineapples pined pines pining pinion pinioned
        pinioning pinions pink pinked pinker pinkest pinking pinks pinnacle pinnacles pinned pinning
        pinpoint pinpointed pinpointing pinpoints pins pint pints pioneer pioneered pioneering pioneers
        pious pipe piped pipeline pipelines pipes piping pique piqued piques piquing piracy piranha
        piranhas pirate pirated pirates pirating pirouette pirouetted pirouettes pirouetting pis
        pistachio pistachios pistol pistols piston pistons pit pitch pitched pitcher pitchers pitches
        pitchfork pitchforked pitchforking pitchforks pitching piteous piteously pitfall pitfalls
        pithier pithiest pithy pitied pities pitiful pitifully pitiless pits pittance pittances pitted
        pitting pity pitying pivot pivotal pivoted pivoting pivots pixie pixies pizza pizzas placard
        placarded placarding placards placate placated placates placating place placed placement
        placenta placentas places placid placidly placing plagiarise plagiarised plagiarises
        plagiarising plagiarism plagiarisms plagiarist plagiarists plagiarize plagiarized plagiarizes
        plagiarizing plague plagued plagues plaguing plaice plaid plaids plain plainer plainest plainly
        plains plaintiff plaintiffs plaintive plan planar plane planed planes planet planetarium
        planetariums planetary planets planing plank planked planking planks plankton planned planner
        planners planning plans plant plantain plantains plantation plantations planted planter planters
        planting plants plaque plaques plasma plaster plastered plastering plasters plastic plastics
        plate plateau plateaued plateauing plateaus plated plates platform platformed platforming
        platforms plating platinum platitude platitudes platoon platooned platooning platoons platter
        platters plausibility plausible plausibly play playable playback played player players playful
        playfully playfulness playground playgrounds playhouse playhouses playing playmate playmates
        playpen playpens plays plaything playthings playwright playwrights plaza plazas plea plead
        pleaded pleading pleads pleas pleasant pleasanter pleasantest pleasantly pleasantries pleasantry
        please pleased pleases pleasing pleasings pleasurable pleasure pleasured pleasures pleasuring
        pleat pleated pleating pleats pledge pledged pledges pledging plentiful plentifully plenty
        plethora pliable pliant plied pliers plies plight plighted plighting plights plod plodded
        plodding plods plop plopped plopping plops plot plots plotted plotter plotters plotting plough
        ploughed ploughing ploughs plow plowed plowing plows ploy ploys pluck plucked plucking plucks
        plucky plug plugged plugging plugs plum plumage plumb plumbed plumber plumbers plumbing plumbs
        plume plumed plumes pluming plummet plummeted plummeting plummets plump plumped plumper plumpest
        plumping plumps plums plunder plundered plundering plunders plunge plunged plunger plungers
        plunges plunging plural plurality plurals plus pluses plush plusher plushest plutonium ply
        plying plywood pneumatic pneumonia poach poached poacher poachers poaches poaching pocket
        pocketbook pocketbooks pocketed pocketing pockets pockmark pockmarked pockmarking pockmarks pod
        podded podding podium podiums pods poem poems poet poetic poetical poetry poets poignancy
        poignant poinsettia poinsettias point pointed pointedly pointer pointers pointing pointless
        pointlessly points poise poised poises poising poison poisoned poisoning poisonous poisons poke
        poked poker pokers pokes pokey pokier pokiest poking poky polar polarisation polarise polarised
        polarises polarising polarity polarization polarize polarized polarizes polarizing pole poled
        polemic polemics poles police policed policeman policemen polices policewoman policewomen
        policies policing policy poling polio polios polish polished polishes polishing polite politely
        politeness politer politest political politically politician politicians politics polka polkaed
        polkaing polkas poll polled pollen pollinate pollinated pollinates pollinating pollination
        polling polls pollster pollsters pollutant pollutants pollute polluted pollutes polluting
        pollution polo polygamous polygamy polygon polygons polynomial polynomials polyp polyps
        polytechnic pomegranate pomegranates pomp pompous poncho ponchos pond ponder pondered pondering
        ponderous ponders ponds ponies pontoon pontoons pony poodle poodles pool pooled pooling pools
        poop pooped pooping poops poor poorer poorest poorly pop popcorn pope poplar poplars popped
        poppies popping poppy pops populace populaces popular popularise popularised popularises
        popularising popularity popularize popularized popularizes popularizing popularly populate
        populated populates populating population populations populous porcelain porch porches porcupine
        porcupines pore pored pores poring pork pornographic pornography porous porpoise porpoised
        porpoises porpoising porridge port portability portable portables portal portals ported portend
        portended portending portends portent portents porter porters portfolio portfolios porthole
        portholes portico porticoes porting portion portioned portioning portions portlier portliest
        portly portrait portraits portray portrayal portrayals portrayed portraying portrays ports pose
        posed poses posies posing position positional positioned positioning positions positive
        positively positives positivism possess possessed possesses possessing possession possessions
        possessive possessives possessor possessors possibilities possibility possible possibles
        possibly possum possums post postage postal postbox postcard postcards postcode posted poster
        posterior posteriors posterity posters postgraduate postgraduates posthumous posthumously
        posting postman postmark postmarked postmarking postmarks postmaster postmasters postmen
        postpone postponed postponement postponements postpones postponing posts postscript postscripts
        postulate postulated postulates postulating posture postured postures posturing posy pot
        potassium potato potatoes potency potent potential potentially pothole potholes potion potions
        pots potted potter pottered potteries pottering potters pottery potting pouch pouched pouches
        pouching poultry pounce pounced pounces pouncing pound pounded pounding pounds pour poured
        pouring pours pout pouted pouting pouts poverty powder powdered powdering powders powdery power
        powered powerful powerfully powerhouse powerhouses powering powerless powers powwow powwowed
        powwowing powwows practicable practical practicalities practicality practically practicals
        practice practiced practices practicing practise practised practises practising practitioner
        practitioners pragmatic pragmatics pragmatism prairie prairies praise praised praises
        praiseworthy praising pram prance pranced prances prancing prank pranks prattle prattled
        prattles prattling prawn prawned prawning prawns pray prayed prayer prayers praying prays preach
        preached preacher preachers preaches preaching preamble preambled preambles preambling
        precarious precariously precaution precautionary precautions precede preceded precedence
        precedent precedents precedes preceding precinct precincts precious precipice precipices
        precipitate precipitated precipitates precipitating precipitation precipitations precipitous
        precise precisely preciser precisest precision preclude precluded precludes precluding
        precocious preconceive preconceived preconceives preconceiving preconception preconceptions
        precursor precursors predator predators predatory predecessor predecessors predefined
        predestination predicament predicaments predicate predicated predicates predicating predict
        predictable predictably predicted predicting prediction predictions predictor predicts
        predisposition predispositions predominance predominant predominantly predominate predominated
        predominates predominating preeminence preeminent preempt preempted preempting preempts preen
        preened preening preens prefab prefabbed prefabbing prefabs preface prefaced prefaces prefacing
        prefect prefer preferable preferably preference preferences preferential preferred preferring
        prefers prefix prefixed prefixes prefixing pregnancies pregnancy pregnant prehistoric prejudice
        prejudiced prejudices prejudicial prejudicing preliminaries preliminary prelude preludes
        premature prematurely premeditation premier premiere premiered premieres premiering premiers
        premise premised premises premising premium premiums premonition premonitions prenatal
        preoccupation preoccupations preoccupied preoccupies preoccupy preoccupying prepaid preparation
        preparations preparatory prepare prepared prepares preparing prepay prepaying prepays
        preponderance preponderances preposition prepositional prepositions preposterous prerequisite
        prerequisites prerogative prerogatives prescribe prescribed prescribes prescribing prescription
        prescriptions presence presences present presentable presentation presentations presented
        presenter presenting presently presents preservation preservative preservatives preserve
        preserved preserves preserving preside presided presidencies presidency president presidential
        presidents presides presiding press pressed presses pressing pressings pressure pressured
        pressures pressuring prestige prestigious presto presumably presume presumed presumes presuming
        presumption presumptions presumptuous presuppose presupposed presupposes presupposing pretence
        pretences pretend pretended pretender pretenders pretending pretends pretense pretenses
        pretension pretensions pretentious pretentiously pretentiousness pretext pretexts prettied
        prettier pretties prettiest pretty prettying pretzel pretzels prevail prevailed prevailing
        prevails prevalence prevalent prevent preventable prevented preventing prevention preventive
        preventives prevents preview previewed previewer previewers previewing previews previous
        previously prey preyed preying preys price priced priceless prices pricing prick pricked
        pricking prickle prickled prickles pricklier prickliest prickling prickly pricks pride prided
        prides priding pried pries priest priestess priestesses priesthood priesthoods priests prim
        primal primaries primarily primary primate primates prime primed primer primers primes primeval
        priming primitive primitives primly primmer primmest primp primped primping primps primrose
        primroses prince princes princess princesses principal principalities principality principally
        principals principle principles print printable printed printer printers printing printings
        printout printouts prints prior priorities priority priors prise prised prises prising prism
        prisms prison prisoner prisoners prisons privacy private privately privater privates privatest
        privation privations privatisation privatise privatised privatises privatising privatization
        privatize privatized privatizes privatizing privier privies priviest privilege privileged
        privileges privileging privy prize prized prizes prizing pro probabilistic probabilities
        probability probable probables probably probation probe probed probes probing problem
        problematic problems procedural procedure procedures proceed proceeded proceeding proceedings
        proceeds process processed processes processing procession processional processionals
        processioned processioning processions processor processors proclaim proclaimed proclaiming
        proclaims proclamation proclamations procrastinate procrastinated procrastinates procrastinating
        procrastination procure procured procurement procures procuring prod prodded prodding prodigal
        prodigals prodigies prodigious prodigy prods produce produced producer producers produces
        producing product production productions productive productivity products profane profaned
        profanes profaning profanities profanity profess professed professes professing profession
        professional professionally professionals professions professor professors proffer proffered
        proffering proffers proficiency proficient proficiently proficients profile profiled profiles
        profiling profit profitable profited profiteer profiteered profiteering profiteers profiting
        profits profound profounder profoundest profoundly profundities profundity profuse profusely
        profusion profusions progeny prognoses prognosis program programmable programme programmed
        programmer programmers programmes programming programs progress progressed progresses
        progressing progression progressions progressive progressively progressives prohibit prohibited
        prohibiting prohibition prohibitions prohibitive prohibitively prohibits project projected
        projectile projectiles projecting projection projections projector projectors projects
        proletarian proletarians proletariat proliferate proliferated proliferates proliferating
        proliferation prolific prologue prologues prolong prolonged prolonging prolongs prom promenade
        promenaded promenades promenading prominence prominent prominently promiscuity promiscuous
        promise promised promises promising promontories promontory promote promoted promotes promoting
        promotion promotions prompt prompted prompter promptest prompting promptly promptness prompts
        proms promulgate promulgated promulgates promulgating prone prong prongs pronoun pronounce
        pronounced pronouncement pronouncements pronounces pronouncing pronouns pronunciation
        pronunciations proof proofed proofing proofread proofreading proofreads proofs prop propaganda
        propagate propagated propagates propagating propagation propel propelled propeller propellers
        propelling propels propensities propensity proper properer properest properly properties
        property prophecies prophecy prophesied prophesies prophesy prophesying prophet prophetic
        prophets proponent proponents proportion proportional proportionality proportionally
        proportionals proportionate proportioned proportioning proportions proposal proposals propose
        proposed proposes proposing proposition propositional propositioned propositioning propositions
        propped propping proprietaries proprietary proprietor proprietors propriety props propulsion
        pros prose prosecute prosecuted prosecutes prosecuting prosecution prosecutions prosecutor
        prosecutors prospect prospected prospecting prospective prospector prospectors prospects
        prospectus prospectuses prosper prospered prospering prosperity prosperous prospers prostitute
        prostituted prostitutes prostituting prostitution prostrate prostrated prostrates prostrating
        protagonist protagonists protect protected protecting protection protections protective
        protector protectors protects protein proteins protest protestant protestants protested
        protesting protests protocol protocols proton protons prototype prototypes protract protracted
        protracting protractor protractors protracts protrude protruded protrudes protruding protrusion
        protrusions proud prouder proudest proudly provable provably prove proved proven provenance
        proverb proverbial proverbs proves provide provided providence provider provides providing
        province provinces provincial provincials proving provision provisional provisionally
        provisioned provisioning provisions proviso provisos provocation provocations provocative
        provoke provoked provokes provoking prow prowess prowl prowled prowler prowlers prowling prowls
        prows proxies proximity proxy prude prudence prudent prudes prudish prune pruned prunes pruning
        pry prying psalm psalms pseudo pseudonym pseudonyms psych psyche psyched psychedelic
        psychedelics psyches psychiatric psychiatrist psychiatrists psychiatry psychic psychics psyching
        psychoanalysis psychoanalyst psychoanalysts psychological psychologically psychologies
        psychologist psychologists psychology psychopath psychopaths psychoses psychosis psychotherapies
        psychotherapy psychotic psychs pub puberty public publication publications publicise publicised
        publicises publicising publicity publicize publicized publicizes publicizing publicly publish
        published publisher publishers publishes publishing puck pucker puckered puckering puckers pucks
        pudding puddings puddle puddled puddles puddling pudgier pudgiest pudgy pueblo pueblos puff
        puffed puffer puffier puffiest puffing puffs puffy pugnacious puke puked pukes puking pull
        pulled pulley pulleys pulling pullover pullovers pulls pulmonary pulp pulped pulping pulpit
        pulpits pulps pulsate pulsated pulsates pulsating pulsation pulsations pulse pulsed pulses
        pulsing pulverise pulverised pulverises pulverising pulverize pulverized pulverizes pulverizing
        puma pumas pumice pumices pummel pummeled pummeling pummelled pummelling pummels pump pumped
        pumpernickel pumping pumpkin pumpkins pumps pun punch punched punches punching punchline
        punctual punctuality punctuate punctuated punctuates punctuating punctuation puncture punctured
        punctures puncturing pundit pundits pungent punier puniest punish punishable punished punishes
        punishing punishment punishments punitive punk punker punkest punks punned punning puns punt
        punted punter punters punting punts puny pup pupil pupils pupped puppet puppets puppies pupping
        puppy pups purchase purchased purchaser purchasers purchases purchasing pure puree pureed
        pureeing purees purely purer purest purgatory purge purged purges purging purification purified
        purifies purify purifying puritanical purity purple purpler purples purplest purport purported
        purporting purports purpose purposed purposeful purposes purposing purr purred purring purrs
        purse pursed purses pursing pursue pursued pursues pursuing pursuit pursuits purveyor pus push
        pushed pusher pushers pushes pushier pushiest pushing pushover pushovers pushy puss pusses
        pussier pussies pussiest pussy put putative putrid puts putt putted putter puttered puttering
        putters puttied putties putting putts putty puttying puzzle puzzled puzzles puzzling pyjamas
        pyramid pyramided pyramiding pyramids pyre pyres python pythons qua quack quacked quacking
        quacks quadrangle quadrangles quadrant quadrants quadratic quadrilateral quadrilaterals
        quadruped quadrupeds quadruple quadrupled quadruples quadruplet quadruplets quadrupling quagmire
        quagmires quail quailed quailing quails quaint quainter quaintest quake quaked quakes quaking
        qualification qualifications qualified qualifier qualifiers qualifies qualify qualifying
        qualitative qualities quality qualm qualms quandaries quandary quantifier quantify quantitative
        quantities quantity quantum quarantine quarantined quarantines quarantining quark quarrel
        quarreled quarreling quarrelled quarrelling quarrels quarrelsome quarried quarries quarry
        quarrying quart quarter quarterback quarterbacked quarterbacking quarterbacks quartered
        quartering quarterlies quarterly quarters quartet quartets quarts quartz quash quashed quashes
        quashing quaver quavered quavering quavers quay quays queasier queasiest queasy queen queened
        queening queenlier queenliest queenly queens queer queered queerer queerest queering queers
        quell quelled quelling quells quench quenched quenches quenching queried queries query querying
        quest quested questing question questionable questioned questioning questionnaire questionnaires
        questions quests queue queued queues queuing quibble quibbled quibbles quibbling quiche quick
        quicken quickened quickening quickens quicker quickest quickly quicksand quicksands quiet
        quieted quieter quietest quieting quietly quiets quill quills quilt quilted quilting quilts
        quinine quintessence quintessences quintet quintets quintuplet quintuplets quip quipped quipping
        quips quirk quirked quirking quirks quirky quit quite quits quitter quitters quitting quiver
        quivered quivering quivers quiz quizzed quizzes quizzical quizzing quorum quorums quota quotas
        quotation quotations quote quoted quotes quotient quotients quoting quran rabbi rabbis rabbit
        rabbited rabbiting rabbits rabble rabbles rabid rabies raccoon raccoons race raced racer races
        racetrack racetracks racial racially racier raciest racing racism racist racists rack racked
        racket racketed racketeer racketeered racketeering racketeers racketing rackets racking racks
        racy radar radars radial radials radiance radiant radiate radiated radiates radiating radiation
        radiations radiator radiators radical radically radicals radii radio radioactive radioactivity
        radioed radioing radios radish radishes radium radius raffle raffled raffles raffling raft
        rafted rafter rafters rafting rafts rag ragamuffin ragamuffins rage raged rages ragged raggeder
        raggedest ragging raging rags ragtime raid raided raider raiders raiding raids rail railed
        railing railings railroad railroaded railroading railroads rails railway railways rain rainbow
        rainbows raincoat raincoats raindrop raindrops rained rainfall rainfalls rainier rainiest
        raining rains rainstorm rainstorms rainwater rainy raise raised raises raisin raising raisins
        rake raked rakes raking rallied rallies rally rallying ram ramble rambled rambler ramblers
        rambles rambling ramification ramifications rammed ramming ramp rampage rampaged rampages
        rampaging rampant ramps ramrod ramrodded ramrodding ramrods rams ramshackle ran ranch ranched
        rancher ranchers ranches ranching rancid rancor rancorous rancour random randomly randomness
        rang range ranged ranger rangers ranges ranging rank ranked ranker rankest ranking rankle
        rankled rankles rankling ranks ransack ransacked ransacking ransacks ransom ransomed ransoming
        ransoms rant ranted ranting rants rap rape raped rapes rapid rapider rapidest rapidity rapidly
        rapids raping rapist rapists rapped rapping rapport rapports raps rapt rapture raptures
        rapturous rare rared rarely rarer rares rarest raring rarities rarity rascal rascals rash rasher
        rashes rashest rashly rasp raspberries raspberry rasped rasping rasps raster rat rate rated
        rates rather ratification ratified ratifies ratify ratifying rating ratings ratio ration
        rational rationale rationales rationalisation rationalise rationalised rationalises
        rationalising rationality rationalization rationalize rationalized rationalizes rationalizing
        rationally rationals rationed rationing rations ratios rats ratted ratting rattle rattled
        rattler rattlers rattles rattlesnake rattlesnakes rattling ratty raucous raucously ravage
        ravaged ravages ravaging rave raved ravel raveled raveling ravelled ravelling ravellings ravels
        raven ravened ravening ravenous ravenously ravens raves ravine ravines raving ravings ravish
        ravished ravishes ravishing raw rawer rawest ray rayon rays raze razed razes razing razor razors
        reach reached reaches reaching react reacted reacting reaction reactionaries reactionary
        reactions reactive reactor reactors reacts read readability readable reader readers readership
        readied readier readies readiest readily readiness reading readings readjust readjusted
        readjusting readjusts reads ready readying real realer realest realisation realise realised
        realises realising realism realist realistic realistically realists realities reality
        realization realize realized realizes realizing reallocate reallocated reallocates reallocating
        really realm realms reals realty ream reamed reaming reams reap reaped reaper reapers reaping
        reappear reappeared reappearing reappears reaps rear reared rearing rearrange rearranged
        rearrangement rearrangements rearranges rearranging rears reason reasonable reasonably reasoned
        reasoning reasons reassurance reassurances reassure reassured reassures reassuring rebate
        rebated rebates rebating rebel rebelled rebelling rebellion rebellions rebellious rebels rebind
        rebinding rebinds rebirth rebirths reborn rebound rebounded rebounding rebounds rebuff rebuffed
        rebuffing rebuffs rebuild rebuilding rebuilds rebuilt rebuke rebuked rebukes rebuking rebut
        rebuts rebuttal rebuttals rebutted rebutting recalcitrant recall recalled recalling recalls
        recant recanted recanting recants recap recapped recapping recaps recapture recaptured
        recaptures recapturing recede receded recedes receding receipt receipted receipting receipts
        receive received receiver receivers receives receiving recent recenter recentest recently
        receptacle receptacles reception receptionist receptionists receptions receptive recess recessed
        recesses recessing recession recessions recharge rechargeable recharged recharges recharging
        recipe recipes recipient recipients reciprocal reciprocals reciprocate reciprocated reciprocates
        reciprocating recital recitals recitation recitations recite recited recites reciting reckless
        recklessly recklessness reckon reckoned reckoning reckons reclaim reclaimed reclaiming reclaims
        reclamation recline reclined reclines reclining recluse recluses recognisable recognise
        recognised recognises recognising recognition recognizable recognize recognized recognizes
        recognizing recoil recoiled recoiling recoils recollect recollected recollecting recollection
        recollections recollects recommend recommendation recommendations recommended recommending
        recommends recompense recompensed recompenses recompensing recompile recompiled recompiling
        reconcile reconciled reconciles reconciliation reconciliations reconciling recondition
        reconditioned reconditioning reconditions reconfigure reconfigured reconnaissance
        reconnaissances reconnect reconnected reconnecting reconnects reconsider reconsidered
        reconsidering reconsiders reconstruct reconstructed reconstructing reconstruction
        reconstructions reconstructs record recorded recorder recorders recording recordings records
        recount recounted recounting recounts recoup recouped recouping recoups recourse recover
        recoverable recovered recoveries recovering recovers recovery recreate recreated recreates
        recreating recreation recreational recreations recruit recruited recruiting recruitment recruits
        rectal rectangle rectangles rectangular rectified rectifies rectify rectifying rector rectors
        rectum rectums recuperate recuperated recuperates recuperating recuperation recur recurred
        recurrence recurrences recurrent recurring recurs recursion recursive recursively recycle
        recycled recycles recycling red redden reddened reddening reddens redder reddest redeem
        redeemable redeemed redeeming redeems redefine redefined redefines redefining redefinition
        redemption redesign redesigned redesigning redesigns redhead redheads redid redirect redirected
        redirecting redirection redirects rediscover rediscovered rediscovering rediscovers redistribute
        redistributed redistributes redistributing redistribution redo redoes redoing redone redraft
        redraw redress redressed redresses redressing reds reduce reduced reduces reducing reduction
        reductions redundancies redundancy redundant reed reeds reef reefed reefing reefs reek reeked
        reeking reeks reel reelect reelected reelecting reelects reeled reeling reels refer referee
        refereed refereeing referees reference referenced references referencing referendum referendums
        referred referring refers refill refilled refilling refills refine refined refinement
        refinements refineries refinery refines refining reflect reflected reflecting reflection
        reflections reflective reflector reflectors reflects reflex reflexes reflexive reflexives reform
        reformat reformation reformations reformatted reformatting reformed reformer reformers reforming
        reforms refraction refrain refrained refraining refrains refresh refreshed refreshes refreshing
        refreshment refreshments refrigerate refrigerated refrigerates refrigerating refrigeration
        refrigerator refrigerators refuel refueled refueling refuelled refuelling refuels refuge refugee
        refugees refuges refund refunded refunding refunds refurbish refurbished refurbishes
        refurbishing refurbishment refusal refusals refuse refused refuses refusing refutation refute
        refuted refutes refuting regain regained regaining regains regal regale regaled regales regalia
        regaling regard regarded regarding regardless regards regatta regattas regenerate regenerated
        regenerates regenerating regeneration regent regents regime regimen regimens regiment regimental
        regimented regimenting regiments regimes region regional regions register registered registering
        registers registrar registrars registration registrations registries registry regress regressed
        regresses regressing regression regressions regret regretful regrets regrettable regrettably
        regretted regretting regular regularity regularly regulars regulate regulated regulates
        regulating regulation regulations regurgitate regurgitated regurgitates regurgitating
        rehabilitate rehabilitated rehabilitates rehabilitating rehabilitation rehash rehashed rehashes
        rehashing rehearsal rehearsals rehearse rehearsed rehearses rehearsing reign reigned reigning
        reigns reimburse reimbursed reimbursement reimbursements reimburses reimbursing rein reincarnate
        reincarnated reincarnates reincarnating reincarnation reincarnations reindeer reined reinforce
        reinforced reinforcement reinforcements reinforces reinforcing reining reins reinstate
        reinstated reinstatement reinstates reinstating reiterate reiterated reiterates reiterating
        reiteration reiterations reject rejected rejecting rejection rejections rejects rejoice rejoiced
        rejoices rejoicing rejoin rejoinder rejoinders rejoined rejoining rejoins rejuvenate rejuvenated
        rejuvenates rejuvenating rejuvenation relaid relapse relapsed relapses relapsing relate related
        relates relating relation relational relations relationship relationships relative relatively
        relatives relativistic relativity relax relaxation relaxations relaxed relaxes relaxing relay
        relayed relaying relays releasable release released releases releasing relegate relegated
        relegates relegating relent relented relenting relentless relentlessly relents relevance
        relevant reliability reliable reliably reliance reliant relic relics relied relief reliefs
        relies relieve relieved relieves relieving religion religions religious religiously relinquish
        relinquished relinquishes relinquishing relish relished relishes relishing relive relived
        relives reliving reload reloaded reloading reloads relocatable relocate relocated relocates
        relocating relocation reluctance reluctant reluctantly rely relying remade remain remainder
        remainders remained remaining remains remake remakes remaking remark remarkable remarkably
        remarked remarking remarks remedial remedied remedies remedy remedying remember remembered
        remembering remembers remembrance remembrances remind reminded reminder reminders reminding
        reminds reminisce reminisced reminiscence reminiscences reminiscent reminisces reminiscing
        remiss remission remissions remit remits remittance remittances remitted remitting remnant
        remnants remodel remodeled remodeling remodelled remodelling remodels remorse remorseful
        remorseless remote remotely remoter remotes remotest removable removal removals remove removed
        removes removing remunerate remunerated remunerates remunerating remuneration remunerations
        renaissance rename renamed renames renaming rend render rendered rendering renders rendezvous
        rendezvoused rendezvouses rendezvousing rending rendition renditions rends renegade renegaded
        renegades renegading renege reneged reneges reneging renew renewable renewal renewals renewed
        renewing renews renounce renounced renounces renouncing renovate renovated renovates renovating
        renovation renovations renown renowned rent rental rentals rented renting rents renunciation
        renunciations reopen reopened reopening reopens reorganisation reorganise reorganised
        reorganises reorganising reorganization reorganize reorganized reorganizes reorganizing repaid
        repair repaired repairing repairs reparation repatriate repatriated repatriates repatriating
        repay repaying repayment repayments repays repeal repealed repealing repeals repeat repeatable
        repeated repeatedly repeating repeats repel repelled repellent repellents repelling repels
        repent repentance repentant repented repenting repents repercussion repercussions repertoire
        repertoires repetition repetitions repetitious repetitive rephrase replace replaced replacement
        replacements replaces replacing replay replenish replenished replenishes replenishing replete
        repleted repletes repleting replica replicas replicate replicated replicates replicating
        replication replied replies reply replying report reported reportedly reporter reporters
        reporting reports repose reposed reposes reposing repositories repository reprehensible
        represent representation representations representative representatives represented representing
        represents repress repressed represses repressing repression repressions repressive reprieve
        reprieved reprieves reprieving reprimand reprimanded reprimanding reprimands reprint reprinted
        reprinting reprints reprisal reprisals reproach reproached reproaches reproaching reproduce
        reproduced reproduces reproducing reproduction reproductions reproductive reprogram reprogrammed
        reprogramming reprograms reprove reproved reproves reproving reptile reptiles republic
        republican republicans republics repudiate repudiated repudiates repudiating repudiation
        repudiations repugnance repugnant repulse repulsed repulses repulsing repulsion repulsive
        reputable reputation reputations repute reputed reputedly reputes reputing request requested
        requesting requests requiem require required requirement requirements requires requiring
        requisite requisites requisition requisitioned requisitioning requisitions reread rereading
        rereads reroute rerouted reroutes rerouting resale reschedule rescheduled reschedules
        rescheduling rescind rescinded rescinding rescinds rescue rescued rescuer rescuers rescues
        rescuing research researched researcher researchers researches researching resemblance
        resemblances resemble resembled resembles resembling resent resented resentful resenting
        resentment resentments resents reservation reservations reserve reserved reserves reserving
        reservoir reservoirs reset resets resetting reshuffle reside resided residence residences
        resident residential residents resides residing residual residuals residue residues resign
        resignation resignations resigned resigning resigns resilience resilient resin resins resist
        resistance resistances resistant resisted resisting resistor resistors resists resolute
        resolutely resolution resolutions resolve resolved resolver resolves resolving resonance
        resonances resonant resort resorted resorting resorts resound resounded resounding resounds
        resource resourceful resourcefulness resources respect respectability respectable respectably
        respected respectful respectfully respecting respective respectively respects respiration
        respirator respirators respiratory respite respites resplendent respond responded responding
        responds response responses responsibilities responsibility responsible responsibly responsive
        rest restart restarted restarting restarts restaurant restaurants rested restful restfuller
        restfullest resting restitution restive restless restlessly restlessness restoration
        restorations restore restored restores restoring restrain restrained restraining restrains
        restraint restraints restrict restricted restricting restriction restrictions restrictive
        restricts restructure restructured restructures restructuring rests resubmit resubmits
        resubmitted resubmitting result resultant resultants resulted resulting results resume resumed
        resumes resuming resumption resumptions resurface resurfaced resurfaces resurfacing resurgence
        resurgences resurrect resurrected resurrecting resurrection resurrections resurrects resuscitate
        resuscitated resuscitates resuscitating resuscitation retail retailed retailer retailers
        retailing retails retain retained retainer retainers retaining retains retaliate retaliated
        retaliates retaliating retaliation retaliations retard retarded retarding retards retch retched
        retches retching retention rethink reticence reticent retina retinas retire retired retirement
        retirements retires retiring retort retorted retorting retorts retrace retraced retraces
        retracing retract retracted retracting retraction retractions retracts retreat retreated
        retreating retreats retribution retributions retries retrieval retrievals retrieve retrieved
        retriever retrievers retrieves retrieving retroactive retrograde retrospect retrospected
        retrospecting retrospective retrospectively retrospectives retrospects retry return returnable
        returnables returned returning returns retype reunion reunions reunite reunited reunites
        reuniting reuse reused reuses reusing rev revamp revamped revamping revamps reveal revealed
        revealing reveals revel revelation revelations reveled reveler revelers reveling revelled
        reveller revellers revelling revellings revelries revelry revels revenge revenged revengeful
        revenges revenging revenue revenues reverberate reverberated reverberates reverberating
        reverberation reverberations revere revered reverence reverenced reverences reverencing reverent
        reverently reveres reverie reveries revering reversal reversals reverse reversed reverses
        reversible reversing reversion revert reverted reverting reverts review reviewed reviewer
        reviewers reviewing reviews revile reviled reviles reviling revise revised revises revising
        revision revisions revisit revisited revisiting revisits revival revivals revive revived revives
        reviving revoke revoked revokes revoking revolt revolted revolting revolts revolution
        revolutionaries revolutionary revolutionise revolutionised revolutionises revolutionising
        revolutionize revolutionized revolutionizes revolutionizing revolutions revolve revolved
        revolver revolvers revolves revolving revs revue revues revulsion revved revving reward rewarded
        rewarding rewards rewind rework rewrite rewrites rewriting rewritten rewrote rhapsodies rhapsody
        rhetoric rhetorical rheumatism rhino rhinoceros rhinoceroses rhinos rhododendron rhododendrons
        rhubarb rhubarbs rhyme rhymed rhymes rhyming rhythm rhythmic rhythms rib ribbed ribbing ribbon
        ribbons ribs rice riced rices rich richer riches richest richly richness ricing ricketier
        ricketiest rickety rickshaw rickshaws ricochet ricocheted ricocheting ricochets rid riddance
        ridden ridding riddle riddled riddles riddling ride rider riders rides ridge ridged ridges
        ridging ridicule ridiculed ridicules ridiculing ridiculous ridiculously riding rids rife rifer
        rifest rifle rifled rifles rifling rift rifted rifting rifts rig rigged rigging right righted
        righteous righteously righteousness righter rightest rightful rightfully righting rightly
        rightmost rightness rights rigid rigidity rigidly rigor rigorous rigorously rigors rigour
        rigours rigs rile riled riles riling rim rimmed rimming rims rind rinds ring ringed ringing
        ringleader ringleaders ringlet ringlets rings ringworm rink rinks rinse rinsed rinses rinsing
        riot rioted rioter rioters rioting riotous riots rip ripe ripen ripened ripeness ripening ripens
        riper ripest riposte ripped ripping ripple rippled ripples rippling rips rise risen riser risers
        rises rising risk risked riskier riskiest risking risks risky rite rites ritual rituals rival
        rivaled rivaling rivalled rivalling rivalries rivalry rivals river rivers rivet riveted riveting
        rivets roach roaches road roadblock roadblocked roadblocking roadblocks roads roadside roadsides
        roam roamed roaming roams roar roared roaring roars roast roasted roasting roasts rob robbed
        robber robberies robbers robbery robbing robe robed robes robin robing robins robot robots robs
        robust robuster robustest robustness rock rocked rocker rockers rocket rocketed rocketing
        rockets rockier rockiest rocking rocks rocky rod rode rodent rodents rodeo rodeos rods roe roes
        rogue rogues roguish role roles roll rolled roller rollers rolling rolls roman romance romanced
        romances romancing romantic romantically romantics romp romped romping romps roof roofed roofing
        roofs rook rooked rookie rookies rooking rooks room roomed roomier roomiest rooming roommate
        roommates rooms roomy roost roosted rooster roosters roosting roosts root rooted rooter rooting
        roots rope roped ropes roping rosaries rosary rose rosemary roses rosier rosiest roster rosters
        rostrum rostrums rosy rot rotaries rotary rotate rotated rotates rotating rotation rotations
        rote rotisserie rotisseries rotor rotors rots rotted rotten rottener rottenest rotting rotund
        rotunda rotundas rouge rouged rouges rough roughage roughed roughen roughened roughening
        roughens rougher roughest roughhouse roughhoused roughhouses roughhousing roughing roughly
        roughness roughs rouging roulette round roundabout roundabouts rounded rounder roundest rounding
        roundness rounds rouse roused rouses rousing rout route routed routeing router routes routine
        routinely routines routing routs row rowboat rowboats rowdier rowdies rowdiest rowdiness rowdy
        rowed rowing rows royal royally royals royalties royalty rpm rub rubbed rubber rubbers rubbing
        rubbish rubbished rubbishes rubbishing rubble rubier rubies rubiest rubric rubs ruby rucksack
        ruckus ruckuses rudder rudders ruddier ruddiest ruddy rude rudely rudeness ruder rudest
        rudimentary rue rued rueful rues ruff ruffed ruffian ruffians ruffing ruffle ruffled ruffles
        ruffling ruffs rug rugby rugged ruggeder ruggedest rugs ruin ruined ruing ruining ruinous ruins
        rule ruled ruler rulers rules ruling rulings rum rumble rumbled rumbles rumbling ruminate
        ruminated ruminates ruminating rummage rummaged rummages rummaging rummer rummest rummy rumor
        rumored rumoring rumors rumour rumoured rumouring rumours rump rumple rumpled rumples rumpling
        rumps rums run runaway runaways rundown rundowns rune runes rung rungs runner runners runnier
        runniest running runny runs runt runts runway runways rupture ruptured ruptures rupturing rural
        ruse ruses rush rushed rushes rushing rust rusted rustic rustics rustier rustiest rusting rustle
        rustled rustler rustlers rustles rustling rusts rusty rut ruthless ruthlessly ruthlessness ruts
        rutted rutting rye sabbath sabbaths sabbatical saber sabers sabotage sabotaged sabotages
        sabotaging saboteur saboteurs sabre sabres sac sack sacked sacking sacks sacrament sacraments
        sacred sacrifice sacrificed sacrifices sacrificial sacrificing sacrilege sacrileges sacrilegious
        sacs sad sadden saddened saddening saddens sadder saddest saddle saddled saddles saddling sades
        sadism sadist sadistic sadists sadly sadness safari safaried safariing safaris safe safeguard
        safeguarded safeguarding safeguards safekeeping safely safer safes safest safeties safety
        saffron saffrons sag saga sagas sage sagebrush sager sages sagest sagged sagging sags said sail
        sailboat sailboats sailed sailing sailor sailors sails saint saintlier saintliest saintly saints
        sake saki salable salad salads salami salamis salaries salary sale saleable sales salesman
        salesmen salespeople salesperson salespersons saleswoman saleswomen salient salients saliva
        salivate salivated salivates salivating sallow sallower sallowest sally salmon salmons salon
        salons saloon saloons salt salted salter saltest saltier saltiest salting salts salty salutation
        salutations salute saluted salutes saluting salvage salvaged salvages salvaging salvation salve
        salved salves salving same sameness sames sample sampled sampler samples sampling sanatorium
        sanatoriums sanctified sanctifies sanctify sanctifying sanctimonious sanction sanctioned
        sanctioning sanctions sanctity sanctuaries sanctuary sand sandal sandals sandbag sandbagged
        sandbagging sandbags sanded sandier sandiest sanding sandman sandmen sandpaper sandpapered
        sandpapering sandpapers sands sandstone sandstorm sandstorms sandwich sandwiched sandwiches
        sandwiching sandy sane saner sanest sang sangs sanitarium sanitariums sanitary sanitation sanity
        sank sanserif sap sapling saplings sapped sapphire sapphires sapping saps sarcasm sarcasms
        sarcastic sarcastically sardine sardines sari saris sash sashes sassier sassiest sassy sat satan
        satanic satchel satchels satellite satellited satellites satelliting satin satire satires
        satirical satirise satirised satirises satirising satirist satirists satirize satirized
        satirizes satirizing satisfaction satisfactions satisfactorily satisfactory satisfied satisfies
        satisfy satisfying saturate saturated saturates saturating saturation saturday saturdays sauce
        sauced saucepan saucepans saucer saucers sauces saucier sauciest saucing saucy sauerkraut sauna
        saunaed saunaing saunas saunter sauntered sauntering saunters sausage sausages savage savaged
        savagely savager savageries savagery savages savagest savaging save saved saver saves saving
        savings savior saviors saviour saviours savor savored savorier savories savoriest savoring
        savors savory savour savoured savourier savouries savouriest savouring savours savoury savvied
        savvier savvies savviest savvy savvying saw sawdust sawed sawing saws saxophone saxophones say
        saying sayings says scab scabbed scabbing scabs scaffold scaffolding scaffolds scalar scalars
        scald scalded scalding scalds scale scaled scales scalier scaliest scaling scallop scalloped
        scalloping scallops scalp scalped scalpel scalpels scalping scalps scaly scamper scampered
        scampering scampers scan scandal scandalise scandalised scandalises scandalising scandalize
        scandalized scandalizes scandalizing scandalous scandals scanned scanner scanners scanning scans
        scant scanted scanter scantest scantier scanties scantiest scanting scants scanty scapegoat
        scapegoated scapegoating scapegoats scar scarce scarcely scarcer scarcest scarcity scare
        scarecrow scarecrows scared scares scarf scarfed scarfing scarfs scarier scariest scaring
        scarlet scarred scarring scars scarves scary scathing scatter scatterbrain scatterbrained
        scatterbrains scattered scattering scatters scavenger scavengers scenario scenarios scene
        scenery scenes scenic scent scented scenting scents scepter scepters sceptic sceptical
        scepticism sceptics sceptre sceptres schedule scheduled scheduler schedules scheduling scheme
        schemed schemer schemers schemes scheming schizophrenia schizophrenic scholar scholarly scholars
        scholarship scholarships scholastic school schoolboy schoolboys schoolchild schoolchildren
        schooled schooling schools schoolteacher schoolteachers schooner schooners science sciences
        scientific scientifically scientist scientists scissor scissors scoff scoffed scoffing scoffs
        scold scolded scolding scolds scoop scooped scooping scoops scoot scooted scooter scooters
        scooting scoots scope scoped scopes scoping scorch scorched scorches scorching score scored
        scorer scores scoring scorn scorned scornful scorning scorns scorpion scorpions scotch scotches
        scotchs scoundrel scoundrels scour scoured scourge scourged scourges scourging scouring scours
        scout scouted scouting scouts scowl scowled scowling scowls scrabble scram scramble scrambled
        scrambles scrambling scrammed scramming scrams scrap scrapbook scrapbooks scrape scraped scrapes
        scraping scrapped scrapping scraps scratch scratched scratches scratchier scratchiest scratching
        scratchy scrawl scrawled scrawling scrawls scrawnier scrawniest scrawny scream screamed
        screaming screams screech screeched screeches screeching screen screened screening screens screw
        screwdriver screwdrivers screwed screwier screwiest screwing screws screwy scribble scribbled
        scribbles scribbling scribe scribes script scripted scripting scripts scripture scriptures
        scriptwriter scriptwriters scroll scrolled scrolling scrolls scrounge scrounged scrounges
        scrounging scrub scrubbed scrubbing scrubs scruff scruffier scruffiest scruffs scruffy scruple
        scrupled scruples scrupling scrupulous scrupulously scrutinise scrutinised scrutinises
        scrutinising scrutinize scrutinized scrutinizes scrutinizing scrutiny scuff scuffed scuffing
        scuffle scuffled scuffles scuffling scuffs sculptor sculptors sculpture sculptured sculptures
        sculpturing scum scummed scumming scums scurried scurries scurrilous scurry scurrying scuttle
        scuttled scuttles scuttling scythe scythed scythes scything sea seafaring seafood seal sealed
        sealing seals seam seaman seamed seamen seaming seams seamstress seamstresses seaport seaports
        sear search searched searches searching searchlight searchlights seared searing sears seas
        seashell seashells seashore seashores seasick seasickness seaside seasides season seasonable
        seasonal seasoned seasoning seasonings seasons seat seated seating seats seaweed sec secede
        seceded secedes seceding secession seclude secluded secludes secluding seclusion second
        secondaries secondarily secondary seconded seconding secondly seconds secrecy secret secretarial
        secretaries secretary secrete secreted secretes secreting secretion secretions secretive
        secretly secrets sect section sectioned sectioning sections sector sectors sects secular secure
        secured securely securer secures securest securing securities security sedan sedans sedate
        sedated sedater sedates sedatest sedating sedative sedatives sedentary sediment sedimentary
        sediments seduce seduced seduces seducing seduction seductions seductive see seed seeded seedier
        seediest seeding seedling seedlings seeds seedy seeing seek seeking seeks seem seemed seeming
        seemingly seems seen seep seepage seeped seeping seeps seer sees seesaw seesawed seesawing
        seesaws seethe seethed seethes seething segment segmentation segmented segmenting segments
        segregate segregated segregates segregating segregation seize seized seizes seizing seizure
        seizures seldom select selected selecting selection selections selective selectively selector
        selectors selects self selfish selfishness sell seller sellers selling sells selves semantic
        semantically semantics semblance semblances semen semester semesters semicircle semicircles
        semicolon semicolons semiconductor semiconductors semifinal semifinals seminar seminaries
        seminars seminary senate senates senator senators send sender sending sends senile senility
        senior seniority seniors sensation sensational sensationalism sensations sense sensed senseless
        senses sensibilities sensibility sensible sensibly sensing sensitive sensitives sensitivities
        sensitivity sensor sensors sensory sensual sensuality sensuous sent sentence sentenced sentences
        sentencing sentience sentient sentiment sentimental sentimentality sentiments sentries sentry
        separate separated separately separates separating separation separations separator separators
        september septembers sepulcher sepulchered sepulchering sepulchers sepulchre sepulchred
        sepulchres sepulchring sequel sequels sequence sequenced sequencer sequences sequencing
        sequential sequentially sequin sequins serenade serenaded serenades serenading serene serener
        serenest serenity sergeant sergeants serial serials series serious seriously seriousness sermon
        sermons serpent serpents serum serums servant servants serve served server servers serves
        service serviceable serviced serviceman servicemen services servicing serviette serviettes
        servile serving servitude session sessions set setback setbacks sets settable setter setters
        setting settings settle settled settlement settlements settler settlers settles settling seven
        sevens seventeen seventeens seventeenth seventeenths seventh sevenths seventies seventy sever
        several severance severances severe severed severely severer severest severing severity severs
        sew sewage sewed sewer sewers sewing sewn sews sex sexed sexes sexing sexism sexist sexual
        sexuality sexually sexy shabbier shabbiest shabbily shabby shack shackle shackled shackles
        shackling shacks shade shaded shades shadier shadiest shading shadow shadowed shadowier
        shadowiest shadowing shadows shadowy shady shaft shafted shafting shafts shaggier shaggiest
        shaggy shake shaken shakes shakier shakiest shaking shaky shall shallow shallower shallowest
        shallows sham shamble shambles shame shamed shameful shamefully shameless shames shaming shammed
        shamming shampoo shampooed shampooing shampoos shamrock shamrocks shams shanties shanty shape
        shaped shapelier shapeliest shapely shapes shaping share shared shareholder shareholders shares
        sharing shark sharked sharking sharks sharp sharped sharpen sharpened sharpener sharpeners
        sharpening sharpens sharper sharpest sharping sharply sharpness sharps shatter shattered
        shattering shatters shave shaved shaven shaver shavers shaves shaving shawl shawls she sheaf
        shear sheared shearing shears sheath sheathe sheathed sheathes sheathing sheaths sheave sheaves
        shed shedding sheds sheen sheep sheepish sheepishly sheer sheered sheerer sheerest sheering
        sheers sheet sheets sheikh sheikhs shelf shell shelled sheller shellfish shellfishes shelling
        shells shelter sheltered sheltering shelters shelve shelved shelves shelving shepherd shepherded
        shepherding shepherds sherbet sherbets sheriff sheriffs sherries sherry shes shied shield
        shielded shielding shields shies shift shifted shiftier shiftiest shifting shiftless shifts
        shifty shimmer shimmered shimmering shimmers shin shine shined shines shingle shingled shingles
        shingling shinier shiniest shining shinned shinning shins shiny ship shipment shipments shipped
        shipping ships shipshape shipwreck shipwrecked shipwrecking shipwrecks shire shirk shirked
        shirking shirks shirt shirted shirting shirts shiver shivered shivering shivers shoal shoaled
        shoaling shoals shock shocked shocking shocks shod shoddier shoddiest shoddy shoe shoeing
        shoelace shoelaces shoes shoestring shoestrings shone shoo shooed shooing shook shoos shoot
        shooting shoots shop shopkeeper shopkeepers shoplifter shoplifters shopped shopper shoppers
        shopping shops shore shored shores shoring short shortage shortages shortcoming shortcomings
        shorted shorten shortened shortening shortenings shortens shorter shortest shortfall shorthand
        shorting shortlist shortly shortness shorts shot shotgun shotgunned shotgunning shotguns shots
        should shoulder shouldered shouldering shoulders shout shouted shouting shouts shove shoved
        shovel shoveled shoveling shovelled shovelling shovels shoves shoving show showcase showcased
        showcases showcasing showdown showdowns showed shower showered showering showers showier
        showiest showing showings showman showmen shown shows showy shrank shrapnel shred shredded
        shredding shreds shrew shrewd shrewder shrewdest shrewdness shrews shriek shrieked shrieking
        shrieks shrill shrilled shriller shrillest shrilling shrills shrimp shrimped shrimping shrimps
        shrine shrines shrink shrinkage shrinking shrinks shrivel shriveled shriveling shrivelled
        shrivelling shrivels shroud shrouded shrouding shrouds shrub shrubberies shrubbery shrubs shrug
        shrugged shrugging shrugs shrunk shrunken shuck shucked shucking shucks shudder shuddered
        shuddering shudders shuffle shuffled shuffles shuffling shun shunned shunning shuns shunt
        shunted shunting shunts shut shutdown shuts shutter shuttered shuttering shutters shutting
        shuttle shuttled shuttles shuttling shy shyer shyest shying shyness sibling siblings sic sick
        sicked sicken sickened sickening sickens sicker sickest sicking sickle sickles sicklier
        sickliest sickly sickness sicknesses sicks sics side sided sideline sidelined sidelines
        sidelining sidelong sides sideshow sideshows sidestep sidestepped sidestepping sidesteps
        sidetrack sidetracked sidetracking sidetracks sidewalk sidewalks sideways siding sidings sidle
        sidled sidles sidling siege sieges sierra siesta siestas sieve sieved sieves sieving sift sifted
        sifting sifts sigh sighed sighing sighs sight sighted sighting sightless sights sigma sign
        signal signaled signaling signalled signalling signals signature signatures signed signer
        significance significant significantly signified signifies signify signifying signing signpost
        signposted signposting signposts signs silence silenced silences silencing silent silenter
        silentest silently silents silhouette silhouetted silhouettes silhouetting silicon silk silken
        silks sill sillier sillies silliest silliness sills silly silo silos silt silted silting silts
        silver silvered silvering silvers silversmith silversmiths silverware silvery similar
        similarities similarity similarly simile similes simmer simmered simmering simmers simple
        simpler simplest simplex simplicity simplification simplified simplifies simplify simplifying
        simplistic simply simulate simulated simulates simulating simulation simulations simulator
        simultaneous simultaneously sin since sincere sincerely sincerer sincerest sincerity sine sinew
        sinews sinewy sinful sing singe singed singeing singer singers singes singing single singled
        singles singling singly sings singular singularity singularly singulars sinister sink sinking
        sinks sinned sinner sinners sinning sins sinus sinuses sip siphon siphoned siphoning siphons
        sipped sipping sips sir sire sired siren sirens sires siring sirloin sirloins sirs sissier
        sissies sissiest sissy sister sisterhood sisterhoods sisterly sisters sit site sited sites
        siting sits sitter sitters sitting situate situated situates situating situation situations six
        sixes sixpence sixpences sixteen sixteens sixteenth sixteenths sixth sixths sixties sixtieth
        sixtieths sixty sizable size sizeable sized sizer sizes sizing sizzle sizzled sizzles sizzling
        skate skateboard skateboarded skateboarding skateboards skated skater skaters skates skating
        skein skeins skeleton skeletons skeptic skeptical skepticism skeptics sketch sketched sketches
        sketchier sketchiest sketching sketchy skew skewed skewer skewered skewering skewers skewing
        skews ski skid skidded skidding skids skied skies skiing skilful skill skilled skillet skillets
        skillful skills skim skimmed skimming skimp skimped skimpier skimpiest skimping skimps skimpy
        skims skin skinflint skinflints skinned skinnier skinniest skinning skinny skins skip skipped
        skipper skippered skippering skippers skipping skips skirmish skirmished skirmishes skirmishing
        skirt skirted skirting skirts skis skit skits skittish skulk skulked skulking skulks skull
        skulls skunk skunked skunking skunks sky skying skylight skylights skyline skylines skyrocket
        skyrocketed skyrocketing skyrockets skyscraper skyscrapers slab slabbed slabbing slabs slack
        slacked slacken slackened slackening slackens slacker slackest slacking slacks slag slain slake
        slaked slakes slaking slam slammed slamming slams slander slandered slandering slanders slang
        slant slanted slanting slants slap slapped slapping slaps slapstick slash slashed slashes
        slashing slat slate slated slates slating slats slaughter slaughtered slaughtering slaughters
        slave slaved slavery slaves slaving slavish slay slaying slays sleazier sleaziest sleazy sled
        sledded sledding sledgehammer sleds sleek sleeked sleeker sleekest sleeking sleeks sleep sleeper
        sleepers sleepier sleepiest sleeping sleepless sleeps sleepy sleet sleeted sleeting sleets
        sleeve sleeveless sleeves sleigh sleighed sleighing sleighs slender slenderer slenderest slept
        slew slewed slewing slews slice sliced slices slicing slick slicked slicker slickest slicking
        slicks slid slide slides sliding slier sliest slight slighted slighter slightest slighting
        slightly slights slim slime slimier slimiest slimmed slimmer slimmest slimming slims slimy sling
        slinging slings slingshot slingshots slink slinking slinks slip slipped slipper slipperier
        slipperiest slippers slippery slipping slips slipshod slit slither slithered slithering slithers
        slits slitter slitting sliver slivered slivering slivers slob slobber slobbered slobbering
        slobbers slobs slog slogan slogans slogged slogging slogs slop slope sloped slopes sloping
        slopped sloppier sloppiest slopping sloppy slops slosh sloshed sloshes sloshing slot sloth
        slothful sloths slots slotted slotting slouch slouched slouches slouching slovenlier slovenliest
        slovenly slow slowed slower slowest slowing slowly slowness slows sludge slug slugged slugging
        sluggish slugs sluice sluiced sluices sluicing slum slumber slumbered slumbering slumbers
        slummed slummer slumming slump slumped slumping slumps slums slung slunk slur slurred slurring
        slurs slush slut sluts sly slyer slyest slyly slyness smack smacked smacking smacks small
        smaller smallest smallish smallpox smalls smart smarted smarter smartest smarting smartly smarts
        smash smashed smashes smashing smattering smatterings smear smeared smearing smears smell
        smelled smellier smelliest smelling smells smelly smelt smelted smelting smelts smidgen smidgens
        smile smiled smiles smiling smirk smirked smirking smirks smite smites smith smithereens smiths
        smiting smitten smock smocked smocking smocks smog smoke smoked smoker smokers smokes smokestack
        smokestacks smokier smokiest smoking smoky smolder smoldered smoldering smolders smooth smoothed
        smoother smoothest smoothing smoothly smoothness smooths smote smother smothered smothering
        smothers smoulder smouldered smouldering smoulders smudge smudged smudges smudging smug smugger
        smuggest smuggle smuggled smuggler smugglers smuggles smuggling smugly smut smuts snack snacked
        snacking snacks snag snagged snagging snags snail snailed snailing snails snake snaked snakes
        snaking snap snapped snappier snappiest snapping snappy snaps snapshot snapshots snare snared
        snares snaring snarl snarled snarling snarls snatch snatched snatches snatching sneak sneaked
        sneaker sneakers sneakier sneakiest sneaking sneaks sneaky sneer sneered sneering sneers sneeze
        sneezed sneezes sneezing snicker snickered snickering snickers snide snider snidest sniff
        sniffed sniffing sniffle sniffled sniffles sniffling sniffs snip snipe sniped sniper snipers
        snipes sniping snipped snippet snippets snipping snips snitch snitched snitches snitching snob
        snobbery snobbish snobs snooker snoop snooped snooping snoops snootier snootiest snooty snooze
        snoozed snoozes snoozing snore snored snores snoring snorkel snorkeled snorkeling snorkelled
        snorkelling snorkels snort snorted snorting snorts snot snots snout snouts snow snowball
        snowballed snowballing snowballs snowdrift snowdrifts snowed snowfall snowfalls snowflake
        snowflakes snowier snowiest snowing snowplough snowploughs snowplow snowplowed snowplowing
        snowplows snows snowstorm snowstorms snowy snub snubbed snubbing snubs snuff snuffed snuffer
        snuffing snuffs snug snugged snugger snuggest snugging snuggle snuggled snuggles snuggling
        snugly snugs soak soaked soaking soaks soap soaped soapier soapiest soaping soaps soapy soar
        soared soaring soars sob sobbed sobbing sober sobered soberer soberest sobering sobers sobriety
        sobs soccer sociable sociables social socialise socialised socialises socialising socialism
        socialist socialists socialize socialized socializes socializing socially socials societies
        society sociological sociologist sociologists sociology sock socked socket sockets socking socks
        sod soda sodas sodded sodden sodding sodium sodomy sods sofa sofas soft softball softballs
        soften softened softening softens softer softest softly softness software soggier soggiest soggy
        soil soiled soiling soils sojourn sojourned sojourning sojourns solace solaced solaces solacing
        solar sold solder soldered soldering solders soldier soldiered soldiering soldiers sole soled
        solely solemn solemner solemnest solemnity solemnly soles solicit solicited soliciting solicitor
        solicitors solicitous solicits solid solidarity solider solidest solidified solidifies solidify
        solidifying solidity solidly solids soling solitaire solitaires solitaries solitary solitude
        solo soloed soloing soloist soloists solos soluble solubles solution solutions solve solved
        solvent solvents solves solving somber sombre some somebodies somebody someday somehow someone
        someones someplace somersault somersaulted somersaulting somersaults something somethings
        sometime sometimes somewhat somewhats somewhere son sonata sonatas song songs sonic sonnet
        sonnets sonorous sons soon sooner soonest soot soothe soothed soothes soothing sootier sootiest
        sooty sop sophisticate sophisticated sophisticates sophisticating sophistication sophistry
        sophomore sophomores sopped sopping soprano sopranos sops sorcerer sorcerers sorceress
        sorceresses sorcery sordid sore sorely sorer sores sorest sororities sorority sorrier sorriest
        sorrow sorrowed sorrowful sorrowing sorrows sorry sort sorta sorted sorting sorts sos sought
        soul souls sound sounded sounder soundest sounding soundly soundproof soundproofed soundproofing
        soundproofs sounds soundtrack soup souped souping soups sour source sourced sources sourcing
        soured sourer sourest souring sours south southeast southeastern southerlies southerly southern
        southerner southerners southerns southpaw southpaws southward southwest southwestern souvenir
        souvenirs sovereign sovereigns sovereignty sow sowed sowing sown sows spa space spacecraft
        spacecrafts spaced spaces spaceship spaceships spacial spacing spacious spade spaded spades
        spading spaghetti span spangle spangled spangles spangling spaniel spaniels spank spanked
        spanking spankings spanks spanned spanner spanners spanning spans spar spare spared sparer
        spares sparest sparing spark sparked sparking sparkle sparkled sparkler sparklers sparkles
        sparkling sparks sparred sparring sparrow sparrows spars sparse sparsely sparser sparsest spas
        spasm spasmodic spasms spat spate spatial spats spatted spatter spattered spattering spatters
        spatting spatula spatulas spawn spawned spawning spawns spay spayed spaying spays speak speaker
        speakers speaking speaks spear speared spearhead spearheaded spearheading spearheads spearing
        spearmint spears special specialisation specialisations specialise specialised specialises
        specialising specialist specialists specialities speciality specialization specializations
        specialize specialized specializes specializing specially specials specialties specialty species
        specific specifically specification specifications specifics specified specifier specifies
        specify specifying specimen specimens specious speck specked specking specks spectacle
        spectacles spectacular spectacularly spectaculars spectator spectators specter specters spectra
        spectre spectres spectrum speculate speculated speculates speculating speculation speculations
        speculative speculator speculators sped speech speeches speechless speed speedboat speedboats
        speedier speediest speeding speedometer speedometers speeds speedy spell spellbind spellbinding
        spellbinds spellbound spelled speller spelling spellings spells spelt spend spending spends
        spendthrift spendthrifts spent sperm sperms spew spewed spewing spews sphere spheres spherical
        sphinx sphinxes spice spiced spices spicier spiciest spicing spicy spider spiders spied spies
        spigot spigots spike spiked spikes spiking spill spilled spilling spills spilt spin spinach
        spinal spinals spindlier spindliest spindly spine spineless spines spinning spins spinster
        spinsters spiral spiraled spiraling spiralled spiralling spirals spire spires spirit spirited
        spiriting spirits spiritual spiritually spirituals spit spite spited spiteful spitefuller
        spitefullest spites spiting spits spitted spitting spittle splash splashed splashes splashing
        splat splatter splattered splattering splatters spleen spleens splendid splendider splendidest
        splendidly splendor splendour splice spliced splices splicing splint splinted splinter
        splintered splintering splinters splinting splints split splits splitting splurge splurged
        splurges splurging spoil spoiled spoiling spoils spoilt spoke spoken spokes spokesman spokesmen
        spokespeople spokesperson spokespersons spokeswoman spokeswomen sponge sponged sponges spongier
        spongiest sponging spongy sponsor sponsored sponsoring sponsors sponsorship spontaneity
        spontaneous spontaneously spoof spoofed spoofing spoofs spook spooked spookier spookiest
        spooking spooks spooky spool spooled spooling spools spoon spooned spoonful spoonfuls spooning
        spoons sporadic spore spores sporran sport sported sporting sports sportsmanship spot spotless
        spotlight spotlighted spotlighting spotlights spots spotted spottier spottiest spotting spotty
        spouse spouses spout spouted spouting spouts sprain sprained spraining sprains sprang sprawl
        sprawled sprawling sprawls spray sprayed spraying sprays spread spreading spreads spreadsheet
        spreadsheets spree spreed spreeing sprees sprier spriest sprig sprigs spring springboard
        springboards springier springiest springing springs springtime springy sprinkle sprinkled
        sprinkler sprinklers sprinkles sprinkling sprinklings sprint sprinted sprinter sprinters
        sprinting sprints sprout sprouted sprouting sprouts spruce spruced sprucer spruces sprucest
        sprucing sprung spry spud spuds spun spunk spur spurious spurn spurned spurning spurns spurred
        spurring spurs spurt spurted spurting spurts sputter sputtered sputtering sputters spy spying
        squabble squabbled squabbles squabbling squad squadron squadrons squads squalid squalider
        squalidest squall squalled squalling squalls squalor squander squandered squandering squanders
        square squared squarely squarer squares squarest squaring squash squashed squashes squashing
        squat squats squatted squatter squattest squatting squawk squawked squawking squawks squeak
        squeaked squeakier squeakiest squeaking squeaks squeaky squeal squealed squealing squeals
        squeamish squeeze squeezed squeezes squeezing squelch squelched squelches squelching squid
        squids squint squinted squinter squintest squinting squints squire squired squires squiring
        squirm squirmed squirming squirms squirrel squirreled squirreling squirrelled squirrelling
        squirrels squirt squirted squirting squirts stab stabbed stabbing stabilise stabilised
        stabilises stabilising stability stabilize stabilized stabilizes stabilizing stable stabled
        stabler stables stablest stabling stabs stack stacked stacking stacks stadium stadiums staff
        staffed staffing staffs stag stage stagecoach stagecoaches staged stages stagger staggered
        staggering staggers staging stagnant stagnate stagnated stagnates stagnating stagnation stags
        staid staider staidest stain stained staining stains stair staircase staircases stairs stairway
        stairways stake staked stakes staking stale staled stalemate stalemated stalemates stalemating
        staler stales stalest staling stalk stalked stalking stalks stall stalled stalling stallion
        stallions stalls stalwart stalwarts stamina stammer stammered stammering stammers stamp stamped
        stampede stampeded stampedes stampeding stamping stamps stance stances stanch stanched stancher
        stanches stanchest stanching stand standard standardisation standardise standardised
        standardises standardising standardization standardize standardized standardizes standardizing
        standards standby standbys standing standings standoff standoffs standpoint standpoints stands
        standstill standstills stank stanza stanzas staple stapled stapler staplers staples stapling
        star starboard starch starched starches starchier starchiest starching starchy stardom stare
        stared stares starfish starfishes staring stark starker starkest starlight starred starrier
        starriest starring starry stars start started starter starters starting startle startled
        startles startling startlingly starts starvation starve starved starves starving state stated
        statelier stateliest stately statement statements stater states statesman statesmanship
        statesmen static stating station stationary stationed stationery stationing stations statistic
        statistical statistically statistician statisticians statistics statue statues stature statures
        status statuses statute statutes statutory staunch staunched stauncher staunches staunchest
        staunching staunchly stave staved staves staving stay stayed staying stays steadfast steadied
        steadier steadies steadiest steadily steady steadying steak steaks steal stealing steals stealth
        stealthier stealthiest stealthily stealthy steam steamed steamier steamiest steaming steamroller
        steamrollered steamrollering steamrollers steams steamy steel steeled steeling steels steep
        steeped steeper steepest steeping steeple steeples steeps steer steered steering steers stellar
        stem stemmed stemming stems stench stenches stencil stenciled stenciling stencilled stencilling
        stencils stenographer stenographers stenography step stepladder stepladders stepped stepping
        steps stereo stereos stereotype stereotyped stereotypes stereotyping sterile sterilisation
        sterilise sterilised sterilises sterilising sterilization sterilize sterilized sterilizes
        sterilizing sterling stern sterner sternest sternly sternness sterns stethoscope stethoscopes
        stew steward stewarded stewardess stewardesses stewarding stewards stewed stewing stews stick
        sticker stickers stickier stickies stickiest sticking stickler sticklers sticks sticky stiff
        stiffed stiffen stiffened stiffening stiffens stiffer stiffest stiffing stiffly stiffness stiffs
        stifle stifled stifles stifling stigma stigmas stigmata still stillborn stilled stiller stillest
        stilling stillness stills stilted stimulant stimulants stimulate stimulated stimulates
        stimulating stimulation stimuli stimulus sting stinger stingers stingier stingiest stinginess
        stinging stings stingy stink stinking stinks stint stinted stinting stints stipulate stipulated
        stipulates stipulating stipulation stipulations stir stirred stirring stirrup stirrups stirs
        stitch stitched stitches stitching stock stockade stockaded stockades stockading stockbroker
        stockbrokers stocked stockholder stockholders stockier stockiest stocking stockings stockpile
        stockpiled stockpiles stockpiling stocks stocky stockyard stockyards stodgier stodgiest stodgy
        stoical stoke stoked stokes stoking stole stolen stoles stolid stolider stolidest stolidly
        stomach stomached stomaching stomachs stomp stomped stomping stomps stone stoned stones stonier
        stoniest stoning stony stood stool stools stoop stooped stooping stoops stop stopgap stopgaps
        stopover stopovers stoppage stoppages stopped stopper stoppered stoppering stoppers stopping
        stops stopwatch stopwatches storage store stored storehouse storehouses storekeeper storekeepers
        storeroom storerooms stores storey storeys stories storing stork storks storm stormed stormier
        stormiest storming storms stormy story stout stouter stoutest stove stoves stow stowaway
        stowaways stowed stowing stows straddle straddled straddles straddling straggle straggled
        straggler stragglers straggles straggling straight straighten straightened straightening
        straightens straighter straightest straightforward straightforwardly straights strain strained
        strainer strainers straining strains strait straitjacket straitjacketed straitjacketing
        straitjackets straits strand stranded stranding strands strange strangely strangeness stranger
        strangers strangest strangle strangled strangles strangling strangulation strap strapped
        strapping straps strata stratagem stratagems strategic strategies strategy stratified stratifies
        stratify stratifying stratosphere stratospheres stratum straw strawberries strawberry strawed
        strawing straws stray strayed straying strays streak streaked streaking streaks stream streamed
        streamer streamers streaming streamline streamlined streamlines streamlining streams street
        streetcar streetcars streets strength strengthen strengthened strengthening strengthens
        strengths strenuous strenuously stress stressed stresses stressful stressing stretch stretched
        stretcher stretchers stretches stretching strew strewed strewing strewn strews stricken strict
        stricter strictest strictly strictness stridden stride strides striding strife strike striker
        strikers strikes striking strikings string stringent stringier stringiest stringing strings
        stringy strip stripe striped stripes striping stripped stripper stripping strips strive striven
        strives striving strode stroke stroked strokes stroking stroll strolled stroller strollers
        strolling strolls strong stronger strongest stronghold strongholds strongly strove struck
        structural structuralist structure structured structures structuring struggle struggled
        struggles struggling strum strummed strumming strums strung strut struts strutted strutting stub
        stubbed stubbier stubbiest stubbing stubble stubborn stubborner stubbornest stubby stubs stuck
        stud studded studding student students studentship studied studies studio studios studious studs
        study studying stuff stuffed stuffier stuffiest stuffing stuffings stuffs stuffy stumble
        stumbled stumbles stumbling stump stumped stumping stumps stun stung stunk stunned stunning
        stuns stunt stunted stunting stunts stupefied stupefies stupefy stupefying stupendous stupid
        stupider stupidest stupidities stupidity stupidly stupids stupor stupors sturdier sturdiest
        sturdy stutter stuttered stuttering stutters style styled styles styling stylish stylistic
        stylus suave suaver suavest sub subbed subbing subcommittee subcommittees subconscious
        subconsciously subdivide subdivided subdivides subdividing subdivision subdivisions subdue
        subdued subdues subduing subgroup subject subjected subjecting subjective subjects subjugate
        subjugated subjugates subjugating subjunctive sublet sublets subletting sublime sublimed
        sublimer sublimes sublimest subliming submarine submarines submerge submerged submerges
        submerging submersion submission submissions submissive submit submits submitted submitting
        subnormal subordinate subordinated subordinates subordinating subprogram subroutine subroutines
        subs subscribe subscribed subscriber subscribers subscribes subscribing subscript subscription
        subscriptions subscripts subsection subsections subsequent subsequently subservient subset
        subsets subside subsided subsides subsidiaries subsidiary subsidies subsiding subsidise
        subsidised subsidises subsidising subsidize subsidized subsidizes subsidizing subsidy subsist
        subsisted subsistence subsisting subsists substance substances substandard substantial
        substantially substantiate substantiated substantiates substantiating substitute substituted
        substitutes substituting substitution substitutions subsystem subterfuge subterfuges
        subterranean subtle subtler subtlest subtleties subtlety subtly subtract subtracted subtracting
        subtraction subtractions subtracts suburb suburban suburbans suburbs subversive subversives
        subvert subverted subverting subverts subway subways succeed succeeded succeeding succeeds
        success successes successful successfully succession successions successive successively
        successor successors succinct succincter succinctest succinctly succor succored succoring
        succors succour succoured succouring succours succulent succulents succumb succumbed succumbing
        succumbs such suck sucked sucker suckered suckering suckers sucking suckle suckled suckles
        suckling sucks suction suctioned suctioning suctions sudden suddenly suds sue sued suede sues
        suffer suffered sufferer sufferers suffering sufferings suffers suffice sufficed suffices
        sufficient sufficiently sufficing suffix suffixed suffixes suffixing suffocate suffocated
        suffocates suffocating suffocation suffrage sugar sugared sugarier sugariest sugaring sugars
        sugary suggest suggested suggester suggesting suggestion suggestions suggestive suggests
        suicidal suicide suicides suing suit suitability suitable suitably suitcase suitcases suite
        suited suites suiting suitor suitors suits sulfur sulk sulked sulkier sulkies sulkiest sulking
        sulks sulky sullen sullener sullenest sulphur sultan sultans sultrier sultriest sultry sum
        summaries summarily summarise summarised summarises summarising summarize summarized summarizes
        summarizing summary summed summer summered summering summers summing summit summits summon
        summoned summoning summons summonsed summonses summonsing sumptuous sums sun sunbathe sunbathed
        sunbathes sunbathing sunburn sunburned sunburning sunburns sundae sundaes sunday sundays sundial
        sundials sundown sundowns sundries sundry sunflower sunflowers sung sunglasses sunk sunken
        sunlight sunlit sunned sunnier sunniest sunning sunny sunrise sunrises suns sunscreen sunscreens
        sunset sunsets sunshine suntan suntanned suntanning suntans sunup sup super superb superber
        superbest superbly supercomputer supercomputers superficial superficially superfluous superhuman
        superimpose superimposed superimposes superimposing superintendent superintendents superior
        superiority superiors superlative superlatives supermarket supermarkets supernatural
        supernaturals supers superscript superscripts supersede superseded supersedes superseding
        supersonic superstar superstars superstition superstitions superstitious superstructure
        superstructures supervise supervised supervises supervising supervision supervisions supervisor
        supervisors supervisory supper suppers supplant supplanted supplanting supplants supple
        supplement supplementary supplemented supplementing supplements suppler supplest supplied
        supplier suppliers supplies supply supplying support supported supporter supporters supporting
        supportive supports suppose supposed supposedly supposes supposing supposition suppositions
        suppress suppressed suppresses suppressing suppression supremacy supreme supremely surcharge
        surcharged surcharges surcharging sure surely surer surest surf surface surfaced surfaces
        surfacing surfboard surfboarded surfboarding surfboards surfed surfing surfs surge surged
        surgeon surgeons surgeries surgery surges surgical surging surlier surliest surly surmise
        surmised surmises surmising surmount surmounted surmounting surmounts surname surnames surpass
        surpassed surpasses surpassing surplus surpluses surplussed surplussing surprise surprised
        surprises surprising surprisingly surreal surrender surrendered surrendering surrenders
        surreptitious surround surrounded surrounding surroundings surrounds surveillance survey
        surveyed surveying surveyor surveyors surveys survival survivals survive survived survives
        surviving survivor survivors susceptible suspect suspected suspecting suspects suspend suspended
        suspender suspenders suspending suspends suspense suspension suspensions suspicion suspicions
        suspicious suspiciously sustain sustainable sustained sustaining sustains sustenance swab
        swabbed swabbing swabs swagger swaggered swaggerer swaggering swaggers swallow swallowed
        swallowing swallows swam swamp swamped swampier swampiest swamping swamps swampy swan swans swap
        swapped swapping swaps swarm swarmed swarming swarms swarthier swarthiest swarthy swat swathe
        swathed swathes swathing swats swatted swatting sway swayed swaying sways swear swearing swears
        sweat sweater sweaters sweating sweats sweaty sweep sweeper sweepers sweeping sweepings sweeps
        sweepstake sweepstakes sweet sweeten sweetened sweetening sweetens sweeter sweetest sweetheart
        sweethearts sweetly sweetness sweets swell swelled sweller swellest swelling swellings swells
        swept swerve swerved swerves swerving swift swifter swiftest swiftly swifts swig swigged
        swigging swigs swill swilled swilling swills swim swimming swims swindle swindled swindler
        swindlers swindles swindling swine swines swing swinging swings swipe swiped swipes swiping
        swirl swirled swirling swirls swish swished swisher swishes swishest swishing switch switchable
        switchboard switchboards switched switcher switches switching swivel swiveled swiveling
        swivelled swivelling swivels swollen swoon swooned swooning swoons swoop swooped swooping swoops
        sword swordfish swordfishes swords swore sworn swum swung syllable syllables syllabus syllabuses
        symbol symbolic symbolise symbolised symbolises symbolising symbolism symbolize symbolized
        symbolizes symbolizing symbols symmetric symmetrical symmetry sympathetic sympathetically
        sympathies sympathise sympathised sympathises sympathising sympathize sympathized sympathizes
        sympathizing sympathy symphonic symphonies symphony symptom symptomatic symptoms synagogue
        synagogues synapse synapses synchronisation synchronise synchronised synchronises synchronising
        synchronization synchronize synchronized synchronizes synchronizing synchronous syndicate
        syndicated syndicates syndicating syndrome syndromes synonym synonymous synonyms synopses
        synopsis syntactic syntactically syntax syntheses synthesis synthesise synthesised synthesises
        synthesising synthesize synthesized synthesizer synthesizers synthesizes synthesizing synthetic
        synthetics syphilis syringe syringed syringes syringing syrup syrups system systematic
        systematically systems tab tabbed tabbies tabbing tabby tabernacle tabernacles table tablecloth
        tablecloths tabled tables tablespoon tablespoonful tablespoonfuls tablespoons tablet tablets
        tabling tabloid tabloids taboo tabooed tabooing taboos tabs tabulate tabulated tabulates
        tabulating tabulation tacit tacitly taciturn tack tacked tackier tackiest tacking tackle tackled
        tackles tackling tacks tacky taco tacos tact tactful tactfully tactic tactical tactics tactless
        tactlessly tadpole tadpoles tag tagged tagging tags tail tailed tailgate tailgated tailgates
        tailgating tailing taillight taillights tailor tailored tailoring tailors tails tailspin
        tailspins taint tainted tainting taints take taken takeoff takeoffs takeover taker takers takes
        taking talc tale talent talented talents tales talisman talismans talk talkative talked talker
        talkers talking talks tall taller tallest tallied tallies tallow tally tallying talon talons
        tambourine tambourines tame tamed tamely tameness tamer tames tamest taming tamper tampered
        tampering tampers tan tandem tandems tang tangent tangential tangents tangerine tangerines
        tangible tangibles tangle tangled tangles tangling tango tangoed tangoing tangos tangs tank
        tankard tankards tanked tanker tankers tanking tanks tanned tanner tannest tanning tans
        tantalise tantalised tantalises tantalising tantalize tantalized tantalizes tantalizing
        tantamount tantrum tantrums tap tape taped taper tapered tapering tapers tapes tapestries
        tapestry taping tapped tapping taps tar tarantula tarantulas tardier tardiest tardiness tardy
        target targeted targeting targets tariff tariffs tarnish tarnished tarnishes tarnishing
        tarpaulin tarpaulins tarred tarried tarrier tarries tarriest tarring tarry tarrying tars tart
        tartan tartans tartar tartars tarter tartest tarts task tasked tasking tasks tassel tasseled
        tasseling tasselled tasselling tassels taste tasted tasteful tastefully tasteless tastes tastier
        tastiest tasting tasty tattle tattled tattles tattling tattoo tattooed tattooing tattoos tatty
        taught taunt taunted taunting taunts taurus tauruses taut tauter tautest tautology tavern
        taverns tawdrier tawdriest tawdry tawnier tawniest tawny tax taxable taxation taxed taxes taxi
        taxicab taxicabs taxied taxiing taxing taxis taxpayer taxpayers tea teach teacher teachers
        teaches teaching teachings teacup teacups teak teaks team teamed teaming teammate teammates
        teams teamster teamsters teamwork teapot teapots tear teardrop teardrops teared tearful tearing
        tears teas tease teased teases teasing teaspoon teaspoons teat teats technical technicalities
        technicality technically technician technicians technique techniques technological
        technologically technologies technology tedious tediously tedium tee teed teeing teem teemed
        teeming teems teen teenage teenager teenagers teens tees teeter teetered teetering teeters teeth
        teethe teethed teethes teething teetotal teetotaler teetotalers teetotaller teetotallers
        telecommunications telegram telegrams telegraph telegraphed telegraphing telegraphs telepathic
        telepathy telephone telephoned telephones telephoning telescope telescoped telescopes
        telescoping teletype televise televised televises televising television televisions tell teller
        tellers telling tells telltale telltales temper temperament temperamental temperaments
        temperance temperate temperature temperatures tempered tempering tempers tempest tempests
        tempestuous template temple temples tempo temporal temporaries temporarily temporary tempos
        tempt temptation temptations tempted tempting tempts ten tenable tenacious tenacity tenancies
        tenancy tenant tenanted tenanting tenants tend tended tendencies tendency tender tendered
        tenderer tenderest tendering tenderise tenderised tenderises tenderising tenderize tenderized
        tenderizes tenderizing tenderly tenderness tenders tending tendon tendons tendril tendrils tends
        tenement tenements tenet tenets tennis tenor tenors tens tense tensed tenser tenses tensest
        tensing tension tensions tensors tent tentacle tentacles tentative tentatively tented tenth
        tenths tenting tents tenuous tenure tenured tenures tenuring tepee tepees tepid term termed
        terminal terminally terminals terminate terminated terminates terminating termination terminator
        terminators terming termini terminologies terminology terminus termite termites termly terms
        terrace terraced terraces terracing terrain terrains terrestrial terrestrials terrible terribly
        terrier terriers terrific terrified terrifies terrify terrifying territorial territorials
        territories territory terror terrorise terrorised terrorises terrorising terrorism terrorist
        terrorists terrorize terrorized terrorizes terrorizing terrors terse tersely terseness terser
        tersest test testable testament testaments tested tester testers testes testicle testicles
        testified testifies testify testifying testimonial testimonials testimonies testimony testing
        testis tests tetanus tether tethered tethering tethers text textbook textbooks textile textiles
        texts textual textually texture textured textures texturing than thank thanked thankful
        thankfully thanking thankless thanks that thatch thatched thatcher thatches thatching thaw
        thawed thawing thaws the theater theaters theatre theatres theatrical thee theft thefts their
        theirs theist theists them theme themes themselves then thence theologian theologians
        theological theologies theology theorem theorems theoretic theoretical theoretically theories
        theorise theorised theorises theorising theorist theorists theorize theorized theorizes
        theorizing theory therapeutic therapies therapist therapists therapy there thereabouts
        thereafter thereby therefore therein thereof thereon thereupon thermal thermals thermodynamics
        thermometer thermometers thermostat thermostats thesauri thesaurus thesauruses these theses
        thesis theta they thick thicken thickened thickening thickens thicker thickest thicket thickets
        thickly thickness thicknesses thief thieve thieves thigh thighs thimble thimbles thin thing
        things think thinker thinkers thinking thinks thinly thinned thinner thinnest thinning thins
        third thirds thirst thirsted thirstier thirstiest thirsting thirsts thirsty thirteen thirteens
        thirteenth thirteenths thirties thirtieth thirtieths thirty this thistle thistles thong thongs
        thorn thornier thorniest thorns thorny thorough thoroughbred thoroughbreds thorougher
        thoroughest thoroughfare thoroughfares thoroughly those thou though thought thoughtful
        thoughtfully thoughtfulness thoughtless thoughtlessly thoughts thous thousand thousands
        thousandth thousandths thrash thrashed thrashes thrashing thread threadbare threaded threading
        threads threat threaten threatened threatening threatens threats three threes thresh threshed
        thresher threshers threshes threshing threshold thresholds threw thrice thrift thriftier
        thriftiest thrifts thrifty thrill thrilled thriller thrillers thrilling thrills thrive thrived
        thrives thriving throat throats throb throbbed throbbing throbs throne thrones throng thronged
        thronging throngs throttle throttled throttles throttling through throughout throughput throw
        throwaway throwback throwbacks throwing thrown throws thrust thrusting thrusts thud thudded
        thudding thuds thug thugs thumb thumbed thumbing thumbs thumbtack thumbtacks thump thumped
        thumping thumps thunder thunderbolt thunderbolts thundered thundering thunderous thunders
        thunderstorm thunderstorms thunderstruck thursday thursdays thus thwart thwarted thwarting
        thwarts thy thyme thyroid thyroids tiara tiaras tick ticked ticket ticketed ticketing tickets
        ticking tickle tickled tickles tickling ticklish ticks tidal tidbit tidbits tide tided tides
        tidied tidier tidies tidiest tiding tidy tidying tie tied tier tiers ties tiff tiffed tiffing
        tiffs tiger tigers tight tighten tightened tightening tightens tighter tightest tightly
        tightness tightrope tightropes tights tightwad tightwads tilde tile tiled tiles tiling till
        tilled tilling tills tilt tilted tilting tilts timber timbered timbering timbers time timed
        timekeeper timekeepers timeless timelier timeliest timely timer timers times timescale
        timescales timetable timetables timezone timid timider timidest timidity timidly timing timings
        tin tinder ting tinge tinged tingeing tinges tinging tingle tingled tingles tingling tings
        tinier tiniest tinker tinkered tinkering tinkers tinkle tinkled tinkles tinkling tinned tinnier
        tinniest tinning tinny tins tinsel tinseled tinseling tinselled tinselling tinsels tint tinted
        tinting tints tiny tip tipped tipping tips tipsier tipsiest tipsy tiptoe tiptoed tiptoeing
        tiptoes tirade tirades tire tired tireder tiredest tireless tires tiresome tiring tissue tissues
        tit titbit titbits titillate titillated titillates titillating title titled titles titling tits
        titter tittered tittering titters tnt toad toads toadstool toadstools toast toasted toaster
        toasters toasting toasts tobacco tobaccos toboggan tobogganed tobogganing toboggans today toddle
        toddled toddler toddlers toddles toddling toe toed toeing toenail toenails toes toffee toffees
        toga togas together toggle toil toiled toilet toileted toileting toilets toiling toils token
        tokens told tolerable tolerably tolerance tolerances tolerant tolerate tolerated tolerates
        tolerating toll tolled tolling tolls tomahawk tomahawked tomahawking tomahawks tomato tomatoes
        tomb tombed tombing tomboy tomboys tombs tombstone tombstones tomcat tomcats tome tomes tomorrow
        tomorrows ton tonal tone toned tones tong tongs tongue tongued tongues tonguing tonic tonics
        tonight toning tonnage tonnages tonne tonnes tons tonsil tonsillitis tonsils too took tool
        tooled tooling toolkit tools toot tooted tooth toothache toothaches toothbrush toothbrushes
        toothpaste toothpastes toothpick toothpicks tooting toots top topaz topazes topic topical topics
        topographies topography topology topped topping topple toppled topples toppling tops torch
        torched torches torching tore torment tormented tormenting tormentor tormentors torments torn
        tornado tornadoes torpedo torpedoed torpedoes torpedoing torque torrent torrential torrents
        torrid torso torsos tortilla tortillas tortoise tortoises tortuous torture tortured tortures
        torturing toss tossed tosses tossing tot total totaled totaling totalitarian totalitarianism
        totalitarians totalities totality totalled totalling totally totals tote toted totem totems
        totes toting tots totted totter tottered tottering totters totting toucan toucans touch
        touchdown touchdowns touched touches touchier touchiest touching touchings touchy tough toughen
        toughened toughening toughens tougher toughest toughness toughs toupee toupees tour toured
        touring tourist tourists tournament tournaments tourniquet tourniquets tours tousle tousled
        tousles tousling tout touted touting touts tow toward towards towed towel toweled toweling
        towelled towelling towellings towels tower towered towering towers towing town towns townspeople
        tows toxic toxin toxins toy toyed toying toys trace traced traces tracing track tracked tracking
        tracks tract traction tractor tractors tracts trade traded trademark trademarked trademarking
        trademarks trader traders trades trading tradition traditional traditionalist traditionally
        traditions traffic trafficked trafficking traffics tragedies tragedy tragic tragically trail
        trailed trailer trailers trailing trails train trained trainee trainees trainer trainers
        training trains trait traitor traitorous traitors traits tramp tramped tramping trample trampled
        tramples trampling trampoline trampolines tramps trance trances tranquil tranquiler tranquilest
        tranquility tranquilize tranquilized tranquilizer tranquilizers tranquilizes tranquilizing
        tranquillise tranquillised tranquilliser tranquillisers tranquillises tranquillising
        tranquillity transact transacted transacting transaction transactions transacts transatlantic
        transcend transcended transcending transcends transcontinental transcribe transcribed
        transcribes transcribing transcript transcription transcriptions transcripts transfer
        transferable transferred transferring transfers transform transformation transformations
        transformed transformer transformers transforming transforms transfusion transfusions transgress
        transgressed transgresses transgressing transgression transgressions transient transients
        transistor transistors transit transited transiting transition transitional transitioned
        transitioning transitions transitive transitives transitory transits translate translated
        translates translating translation translations translator translators transliteration
        translucent transmission transmissions transmit transmits transmitted transmitter transmitters
        transmitting transparencies transparency transparent transparently transpire transpired
        transpires transpiring transplant transplanted transplanting transplants transport transportable
        transportation transported transporting transports transpose transposed transposes transposing
        transverse transverses trap trapdoor trapeze trapezes trapezoid trapezoids trapped trapper
        trappers trapping trappings traps trash trashcan trashed trashes trashier trashiest trashing
        trashy trauma traumas traumatic traumatise traumatised traumatises traumatising traumatize
        traumatized traumatizes traumatizing travel traveled traveler travelers traveling travelings
        travelled traveller travellers travelling travellings travels traverse traversed traverses
        traversing travestied travesties travesty travestying trawl trawled trawler trawlers trawling
        trawls tray trays treacheries treacherous treachery treacle tread treading treadmill treadmills
        treads treason treasure treasured treasurer treasurers treasures treasuries treasuring treasury
        treat treated treaties treating treatise treatises treatment treatments treats treaty treble
        trebled trebles trebling tree treed treeing trees trek trekked trekking treks trellis trellised
        trellises trellising tremble trembled trembles trembling tremendous tremendously tremor tremors
        trench trenched trenches trenching trend trended trendier trendies trendiest trending trends
        trendy trepidation trespass trespassed trespasser trespassers trespasses trespassing trestle
        trestles trial trialed trialing trialled trialling trials triangle triangles triangular tribal
        tribe tribes tribulation tribulations tribunal tribunals tributaries tributary tribute tributes
        trick tricked trickery trickier trickiest tricking trickle trickled trickles trickling tricks
        trickster tricksters tricky tricycle tricycles tried tries trifle trifled trifles trifling
        trigger triggered triggering triggers trigonometry trill trilled trilling trillion trillions
        trills trilogies trilogy trim trimester trimesters trimmed trimmer trimmest trimming trims
        trinity trinket trinkets trio trios trip tripe triple tripled triples triplet triplets
        triplicate triplicated triplicates triplicating tripling tripod tripods tripos tripped tripping
        trips trite triter tritest triumph triumphant triumphed triumphing triumphs trivia trivial
        triviality trivially trod trodden troll trolled trolley trolleys trolling trolls trombone
        trombones troop trooped trooper troopers trooping troops trophies trophy tropical trot trots
        trotted trotting trouble troubled troublemaker troublemakers troubles troublesome troubling
        trough troughs trounce trounced trounces trouncing troupe trouped troupes trouping trouser
        trousers trout trouts trowel troweled troweling trowelled trowelling trowels truancy truant
        truanted truanting truants truce truces truck trucked trucking trucks trudge trudged trudges
        trudging true trued truer trues truest truffle truffles truing truism truisms truly trump
        trumped trumpet trumpeted trumpeting trumpets trumping trumps truncate truncated truncates
        truncating truncation trunk trunking trunks trust trusted trustee trustees trustful trustier
        trusties trustiest trusting trusts trustworthier trustworthiest trustworthy trusty truth
        truthful truthfully truthfulness truths try trying tryout tryouts tsar tsars tub tuba tubas tube
        tubed tuberculosis tubes tubing tubs tubular tuck tucked tucking tucks tuesday tuesdays tuft
        tufted tufting tufts tug tugged tugging tugs tuition tulip tulips tumble tumbled tumbler
        tumblers tumbles tumbling tummies tummy tumor tumors tumour tumours tumult tumults tumultuous
        tuna tunas tundra tundras tune tuned tuneful tuner tuners tunes tunic tunics tuning tunnel
        tunneled tunneling tunnelings tunnelled tunnelling tunnellings tunnels turban turbans turbine
        turbines turbulence turbulent tureen tureens turf turfed turfing turfs turgid turkey turkeys
        turmoil turmoils turn turnaround turned turner turning turnip turnips turnout turnouts turnover
        turnovers turnpike turnpikes turns turnstile turnstiles turntable turntables turpentine
        turquoise turquoises turret turrets turtle turtleneck turtlenecks turtles tusk tusks tussle
        tussled tussles tussling tutor tutored tutorial tutorials tutoring tutors tuxedo tuxedos tvs
        twang twanged twanging twangs tweak tweaked tweaking tweaks twee tweed tweet tweeted tweeting
        tweets tweezers twelfth twelfths twelve twelves twenties twentieth twentieths twenty twice
        twiddle twiddled twiddles twiddling twig twigged twigging twigs twilight twin twine twined
        twines twinge twinged twinges twinging twining twinkle twinkled twinkles twinkling twinned
        twinning twins twirl twirled twirling twirls twist twisted twister twisters twisting twists
        twitch twitched twitches twitching twitter twittered twittering twitters two twos tycoon tycoons
        tying type typed typeface types typescript typeset typesets typesetter typesetting typewriter
        typewriters typhoid typhoon typhoons typhus typical typically typified typifies typify typifying
        typing typist typists typographic typographical tyrannical tyrannies tyrannise tyrannised
        tyrannises tyrannising tyrannize tyrannized tyrannizes tyrannizing tyranny tyrant tyrants tyre
        tyres ubiquitous udder udders ufo ufos ugh uglier ugliest ugliness ugly ulcer ulcers ulterior
        ultimate ultimately ultimatum ultimatums ultra ultrasonic ultraviolet umbrella umbrellas umpire
        umpired umpires umpiring umpteen unable unacceptable unacceptably unaccepted unaccountable
        unaccountably unadulterated unaffected unaltered unambiguous unambiguously unanimity unanimous
        unanimously unanswerable unanswered unarmed unassigned unassuming unattached unattainable
        unattended unattractive unauthorised unauthorized unavailable unavoidable unaware unawares
        unbalanced unbearable unbearably unbeatable unbecoming unbelievable unbelievably unbeliever
        unbelievers unbiased unblock unblocked unblocking unblocks unborn unbreakable unbroken unburden
        unburdened unburdening unburdens uncannier uncanniest uncanny unceasing uncertain uncertainties
        uncertainty unchallenged unchanged uncharitable unchristian uncle unclean uncleaner uncleanest
        unclear uncles uncomfortable uncomfortably uncommon uncommoner uncommonest uncompromising
        unconcerned unconditional unconditionally unconfirmed unconnected unconscious unconsciously
        unconstitutional uncontrollable uncontrolled uncontroversial unconventional unconvinced
        unconvincing uncountable uncouth uncover uncovered uncovering uncovers uncultured uncut
        undamaged undaunted undecidable undecided undecideds undefined undemocratic undeniable
        undeniably under underbrush undercover undercurrent undercurrents undercut undercuts
        undercutting underdog underdogs underestimate underestimated underestimates underestimating
        underflow underfoot undergarment undergarments undergo undergoes undergoing undergone
        undergraduate undergraduates underground undergrounds undergrowth underhanded underlain underlay
        underlays underlie underlies underline underlined underlines underlining underlying undermine
        undermined undermines undermining underneath underneaths undernourished underpants underpass
        underpasses underprivileged underrate underrated underrates underrating underscore underscored
        underscores underscoring undershirt undershirts underside undersides understand understandable
        understandably understanding understandings understands understate understated understatement
        understatements understates understating understood understudied understudies understudy
        understudying undertake undertaken undertaker undertakers undertakes undertaking undertakings
        undertone undertones undertook undertow undertows underwater underwear underweight underwent
        underworld underworlds underwrite underwrites underwriting underwritten underwrote undeserved
        undesirable undesirables undetected undeveloped undid undisturbed undo undocumented undoes
        undoing undoings undone undoubted undoubtedly undress undressed undresses undressing undue
        unduly undying unearth unearthed unearthing unearthly unearths uneasier uneasiest uneasily
        uneasiness uneasy uneconomic uneconomical uneducated unemployable unemployed unemployment
        unenlightened unequal unequaled unequalled unequivocal unerring unethical uneven unevenly
        uneventful unexpected unexpectedly unexplained unfailing unfair unfairer unfairest unfairly
        unfaithful unfamiliar unfasten unfastened unfastening unfastens unfavorable unfavourable
        unfeasible unfeeling unfilled unfinished unfit unfits unfitted unfitting unfold unfolded
        unfolding unfolds unforeseen unforgettable unforgivable unfortunate unfortunately unfortunates
        unfounded unfriendlier unfriendliest unfriendly unfunny unfurl unfurled unfurling unfurls
        ungainlier ungainliest ungainly ungodlier ungodliest ungodly ungrammatical ungrateful unhappier
        unhappiest unhappily unhappiness unhappy unhealthier unhealthiest unhealthy unheard unhelpful
        unhook unhooked unhooking unhooks unicorn unicorns unicycle unidentified unification unified
        unifies uniform uniformed uniforming uniformity uniformly uniforms unify unifying unilateral
        unilaterally unimaginative unimportant unimpressed uninformative uninformed uninhibited
        uninitiated uninspired uninspiring unintelligent unintelligible unintended unintentional
        unintentionally uninterested uninteresting union unionise unionised unionises unionising
        unionize unionized unionizes unionizing unions unique uniquely uniqueness uniquer uniquest
        unison unit unite united unites unities uniting units unity universal universally universals
        universe universes universities university unjust unjustifiable unjustified unjustly unkempt
        unkind unkinder unkindest unkindlier unkindliest unkindly unknown unknowns unlabeled unlabelled
        unlawful unleash unleashed unleashes unleashing unless unlike unlikelier unlikeliest unlikely
        unlimited unload unloaded unloading unloads unlock unlocked unlocking unlocks unluckier
        unluckiest unlucky unman unmanned unmanning unmans unmarked unmarried unmask unmasked unmasking
        unmasks unmistakable unmistakably unmitigated unmodified unmoved unnamed unnatural unnecessarily
        unnecessary unnerve unnerved unnerves unnerving unnoticed unobtainable unoccupied unofficial
        unoriginal unorthodox unpack unpacked unpacking unpacks unpaid unparalleled unpick unpleasant
        unpleasantly unpleasantness unpopular unpopularity unprecedented unpredictable unprepared
        unprincipled unprintable unprivileged unprotected unproven unprovoked unpublished unqualified
        unquestionable unquestionably unravel unraveled unraveling unravelled unravelling unravels
        unread unreadable unreal unrealistic unreasonable unreasonably unrecognised unrecognized
        unrelated unrelenting unreliability unreliable unremarkable unrepeatable unrepresentative
        unreservedly unresolved unrest unrestricted unrivaled unrivalled unruffled unrulier unruliest
        unruly unsafe unsafer unsafest unsaid unsanitary unsatisfactory unsatisfied unsavory unsavoury
        unsay unsaying unsays unscathed unscheduled unscientific unscrew unscrewed unscrewing unscrews
        unscrupulous unseasonable unseat unseated unseating unseats unseemlier unseemliest unseemly
        unseen unset unsettle unsettled unsettles unsettling unsightlier unsightliest unsightly unsigned
        unskilled unsolicited unsolved unsophisticated unsound unsounder unsoundest unspeakable
        unspecified unstable unstructured unstuck unsubstantiated unsuccessful unsuccessfully unsuitable
        unsuited unsung unsupportable unsupported unsure unsuspecting untangle untangled untangles
        untangling untenable unthinkable untidier untidiest untidy untie untied unties until untiring
        unto untold untouched untrained untrue untruer untruest untrustworthy untying unusable unused
        unusual unusually unveil unveiled unveiling unveils unwanted unwarranted unwary unwashed
        unwelcome unwell unwieldier unwieldiest unwieldy unwilling unwillingness unwind unwinding
        unwinds unwise unwiser unwisest unwittingly unworkable unworthy unwound unwrap unwrapped
        unwrapping unwraps unwritten upbeat upbeats upbringing upbringings update updated updates
        updating upend upended upending upends upgrade upgraded upgrades upgrading upheaval upheavals
        upheld uphill uphills uphold upholding upholds upholster upholstered upholsterer upholsterers
        upholstering upholsters upholstery upkeep uplift uplifted uplifting uplifts upload upon upped
        upper uppermost uppers upping upright uprights uprising uprisings uproar uproars uproot uprooted
        uprooting uproots ups upset upsets upsetting upshot upshots upside upstairs upstanding upstart
        upstarted upstarting upstarts upstream uptake uptight uptown upturn upturned upturning upturns
        upward upwardly upwards uranium urban urbane urbaner urbanest urchin urchins urge urged urgency
        urgent urgently urges urging urinate urinated urinates urinating urine urn urns usable usage
        usages use used useful usefully usefulness useless uselessly uselessness user users uses usher
        ushered ushering ushers using usual usually usurp usurped usurping usurps utensil utensils uteri
        uterus utilisation utilise utilised utilises utilising utilitarian utilitarianism utilities
        utility utilization utilize utilized utilizes utilizing utmost utter utterance utterances
        uttered uttering utterly utters vacancies vacancy vacant vacate vacated vacates vacating
        vacation vacationed vacationing vacations vaccinate vaccinated vaccinates vaccinating
        vaccination vaccinations vaccine vaccines vacillate vacillated vacillates vacillating vacuous
        vacuum vacuumed vacuuming vacuums vagabond vagabonded vagabonding vagabonds vagaries vagary
        vagina vaginae vaginal vagrant vagrants vague vaguely vagueness vaguer vaguest vain vainer
        vainest valentine valentines valet valeted valeting valets valiant valid validate validated
        validates validating validation validity validly valise valises valley valleys valor valour
        valuable valuables value valued valueless values valuing valve valved valves valving vampire
        vampires van vandal vandalise vandalised vandalises vandalising vandalism vandalize vandalized
        vandalizes vandalizing vandals vane vanes vanguard vanguards vanilla vanillas vanish vanished
        vanishes vanishing vanities vanity vanned vanning vanquish vanquished vanquishes vanquishing
        vans vapor vaporise vaporised vaporises vaporising vaporize vaporized vaporizes vaporizing
        vapors vapour vapours variable variables variance variant variants variation variations varied
        varies varieties variety various variously varnish varnished varnishes varnishing varsities
        varsity vary varying vase vases vast vaster vastest vastly vastness vasts vat vats vatted
        vatting vault vaulted vaulting vaults vcr veal vector vectors veer veered veering veers
        vegetable vegetables vegetarian vegetarianism vegetarians vegetation vehement vehemently vehicle
        vehicles veil veiled veiling veils vein veined veining veins velocities velocity velour velvet
        velvety vend vended vending vendor vendors vends veneer veneered veneering veneers venerable
        venerate venerated venerates venerating veneration vengeance vengeful venison venom venomous
        vent vented ventilate ventilated ventilates ventilating ventilation ventilator ventilators
        venting ventricle ventricles ventriloquist ventriloquists vents venture ventured ventures
        venturing venue venues veracity veranda verandas verb verbal verbally verbals verbatim verbiage
        verbose verbosity verbs verdict verdicts verge verged verges verging verier veriest verification
        verified verifies verify verifying veritable vermin vernacular vernaculars versatile versatility
        verse versed verses versing version versions versus vertebra vertebrae vertebrate vertebrates
        vertical vertically verticals vertices vertigo verve very vessel vessels vest vested vestibule
        vestibules vestige vestiges vesting vestment vestments vests vet veteran veterans veterinarian
        veterinarians veterinaries veterinary veto vetoed vetoes vetoing vets vetted vetting vex
        vexation vexations vexed vexes vexing via viability viable viaduct viaducts vial vials vibrant
        vibrate vibrated vibrates vibrating vibration vibrations vicar vicarious vicariously vicars vice
        viced vices vicing vicinity vicious viciously victim victimise victimised victimises victimising
        victimize victimized victimizes victimizing victims victor victories victorious victors victory
        video videos videotape videotaped videotapes videotaping vie vied vies view viewed viewer
        viewers viewing viewpoint viewpoints views vigil vigilance vigilant vigilante vigilantes vigils
        vigor vigorous vigorously vigour vii viii vile viler vilest vilified vilifies vilify vilifying
        villa village villager villagers villages villain villainies villainous villains villainy villas
        vindicate vindicated vindicates vindicating vindictive vine vinegar vines vineyard vineyards
        vintage vintages vinyl vinyls viola violas violate violated violates violating violation
        violations violence violent violently violet violets violin violins vip viper vipers vips viral
        virgin virginity virgins virile virility virtual virtually virtue virtues virtuoso virtuous
        virtuously virulent virus viruses visa visaed visaing visas vise vised vises visibility visible
        visibly vising vision visionaries visionary visioned visioning visions visit visitation
        visitations visited visiting visitor visitors visits visor visors vista vistas visual visualise
        visualised visualises visualising visualize visualized visualizes visualizing visually visuals
        vital vitality vitally vitamin vitamins vitriolic vivacious vivaciously vivacity vivid vivider
        vividest vividly vivisection vocabularies vocabulary vocal vocalist vocalists vocals vocation
        vocational vocations vociferous vociferously vodka vogue vogues voice voiced voices voicing void
        voided voiding voids volatile volcanic volcano volcanoes volition volley volleyball volleyballs
        volleyed volleying volleys volt voltage voltages volts volume volumes voluminous voluntaries
        voluntarily voluntary volunteer volunteered volunteering volunteers voluptuous vomit vomited
        vomiting vomits voodoo voodooed voodooing voodoos voracious vortex vortexes vote voted voter
        voters votes voting vouch vouched voucher vouchers vouches vouching vow vowed vowel vowels
        vowing vows voyage voyaged voyager voyagers voyages voyaging vulgar vulgarer vulgarest
        vulgarities vulgarity vulnerabilities vulnerability vulnerable vulture vultures vying wad wadded
        wadding waddle waddled waddles waddling wade waded wades wading wads wafer wafers waffle waffled
        waffles waffling waft wafted wafting wafts wag wage waged wager wagered wagering wagers wages
        wagged wagging waging wagon wagons wags waif waifs wail wailed wailing wails waist waistline
        waistlines waists wait waited waiter waiters waiting waitress waitresses waits waive waived
        waiver waivers waives waiving wake waked waken wakened wakening wakens wakes waking walk walked
        walker walkers walking walkout walkouts walks wall walled wallet wallets walling wallop walloped
        walloping wallops wallow wallowed wallowing wallows wallpaper wallpapered wallpapering
        wallpapers walls walnut walnuts walrus walruses waltz waltzed waltzes waltzing wan wand wander
        wandered wanderer wanderers wandering wanders wands wane waned wanes waning wanna wanner wannest
        want wanted wanting wanton wantoned wantoning wantons wants war warble warbled warbles warbling
        ward warded warden wardens warding wardrobe wardrobes wards warehouse warehoused warehouses
        warehousing warfare warhead warheads warier wariest warlike warm warmed warmer warmest warming
        warmly warms warmth warn warned warning warnings warns warp warpath warpaths warped warping
        warps warrant warranted warrantied warranties warranting warrants warranty warrantying warred
        warren warrens warring warrior warriors wars wart wartime warts wary was wash washable washables
        washcloth washcloths washed washer washers washes washing washings washout washouts washroom
        washrooms wasp wasps wastage waste wastebasket wastebaskets wasted wasteful wastefully wasteland
        wastelands wastes wasting watch watchdog watchdogs watched watches watchful watching watchman
        watchmen watchword watchwords water watercolor watercolors watercolour watercolours watered
        waterfall waterfalls waterfront waterfronts waterier wateriest watering waterlogged watermark
        watermarked watermarking watermarks watermelon watermelons waterproof waterproofed waterproofing
        waterproofs waters watershed watersheds watertight waterway waterways waterworks watery watt
        watts wave waved waveform wavelength wavelengths waver wavered wavering wavers waves wavier
        waviest waving wavy wax waxed waxes waxier waxiest waxing waxy way waylaid waylay waylaying
        waylays ways wayside waysides wayward weak weaken weakened weakening weakens weaker weakest
        weakling weaklings weakly weakness weaknesses wealth wealthier wealthiest wealthy wean weaned
        weaning weans weapon weaponry weapons wear wearied wearier wearies weariest wearily weariness
        wearing wearisome wears weary wearying weasel weaseled weaseling weaselled weaselling weasels
        weather weathered weathering weathers weave weaved weaver weavers weaves weaving web webbed
        webbing webs wed wedded wedder wedding weddings wedge wedged wedges wedging wedlock wednesday
        wednesdays weds wee weed weeded weedier weediest weeding weeds weedy weeing week weekday
        weekdays weekend weekended weekending weekends weeklies weekly weeks weep weeping weeps weer
        wees weest weigh weighed weighing weighs weight weighted weightier weightiest weighting weights
        weighty weird weirder weirdest weirdness weirdo weirdos welcome welcomed welcomes welcoming weld
        welded welder welders welding welds welfare well welled welling wellington wells welt welted
        welter weltered weltering welters welting welts went wept were werewolf werewolves west
        westerlies westerly western westerns westward wet wets wetter wettest wetting whack whacked
        whacking whacks whale whaled whaler whalers whales whaling wharf wharves what whatever whats
        whatsoever wheat wheedle wheedled wheedles wheedling wheel wheelbarrow wheelbarrows wheelchair
        wheelchairs wheeled wheeling wheels wheeze wheezed wheezes wheezing when whence whenever whens
        where whereabouts whereas whereby wherein wheres whereupon wherever wherewithal whet whether
        whets whetted whetting whew which whichever whiff whiffed whiffing whiffs while whiled whiles
        whiling whilst whim whimper whimpered whimpering whimpers whims whimsical whine whined whines
        whining whinnied whinnies whinny whinnying whip whipped whipping whips whir whirl whirled
        whirling whirlpool whirlpools whirls whirlwind whirlwinds whirr whirred whirring whirrs whirs
        whisk whisked whisker whiskered whiskers whiskey whiskeys whiskies whisking whisks whisky
        whiskys whisper whispered whispering whispers whistle whistled whistles whistling white whiten
        whitened whiteness whitening whitens whiter whites whitest whitewash whitewashed whitewashes
        whitewashing whittle whittled whittles whittling whiz whizz whizzed whizzes whizzing who whoa
        whoever whole wholehearted wholeheartedly wholes wholesale wholesaled wholesaler wholesalers
        wholesales wholesaling wholesome wholly whom whoop whooped whooping whoops whopper whoppers
        whore whores whose why whys wick wicked wickeder wickedest wickedly wickedness wicker wickers
        wicket wickets wicks wide widely widen widened widening widens wider widespread widest widow
        widowed widower widowers widowing widows width widths wield wielded wielding wields wife wig
        wigged wigging wiggle wiggled wiggles wiggling wigs wigwam wigwams wild wildcat wildcats
        wildcatted wildcatting wilder wilderness wildernesses wildest wildfire wildfires wildlife wildly
        wildness wilds wilful wilfully wilier wiliest will willed willful willfully willing willingly
        willingness willow willows willpower wills wilt wilted wilting wilts wily win wince winced
        winces winch winched winches winching wincing wind winded windfall windfalls windier windiest
        winding windmill windmilled windmilling windmills window windowing windowpane windowpanes
        windows windpipe windpipes winds windscreen windscreens windshield windshields windy wine wined
        wines wing winged wingers winging wings wining wink winked winking winks winner winners winning
        winnings wins winsome winsomer winsomest winter wintered wintering winters wintertime wintrier
        wintriest wintry wipe wiped wiper wipers wipes wiping wire wired wires wirier wiriest wiring
        wiry wisdom wise wisecrack wisecracked wisecracking wisecracks wisely wiser wises wisest wish
        wishbone wishbones wished wishes wishful wishing wisp wispier wispiest wisps wispy wist wistful
        wistfully wit witch witchcraft witched witches witching with withdraw withdrawal withdrawals
        withdrawing withdrawn withdraws withdrew wither withered withering withers withheld withhold
        withholding withholds within without withstand withstanding withstands withstood witless witness
        witnessed witnesses witnessing wits witticism witticisms wittier wittiest witting witty wive
        wives wiz wizard wizards wizened wobble wobbled wobbles wobblier wobbliest wobbling wobbly woe
        woes wok woke woken woks wolf wolfed wolfing wolfs wolves woman womanhood womankind womb wombat
        wombats wombs women won wonder wondered wonderful wonderfully wondering wonderland wonderlands
        wonders wondrous wont woo wood woodchuck woodchucks wooded wooden woodener woodenest woodier
        woodies woodiest wooding woodland woodlands woodpecker woodpeckers woods woodsman woodsmen
        woodwind woodwinds woodwork woody wooed woof woofed woofing woofs wooing wool woolen woolens
        woollen woollens woollier woollies woolliest woolly woos word worded wordier wordiest wording
        wordings words wordy wore work workable workbench workbenches workbook workbooks worked worker
        workers workforce working workings workload workman workmanship workmen workout workouts
        workplace works workshop workshops workstation workstations world worldlier worldliest worldly
        worlds worldwide worm wormed wormhole wormholes worming worms worn worried worries worrisome
        worry worrying worse worsen worsened worsening worsens worship worshiped worshiper worshipers
        worshiping worshipped worshipper worshippers worshipping worships worst worsted worsting worsts
        worth worthier worthies worthiest worthless worthwhile worthy wot would woulds wound wounded
        wounder wounding wounds wove woven wow wowed wowing wows wrangle wrangled wrangler wranglers
        wrangles wrangling wrap wrapped wrapper wrappers wrapping wrappings wraps wrath wreak wreaked
        wreaking wreaks wreath wreathe wreathed wreathes wreathing wreaths wreck wreckage wrecked
        wrecker wrecking wrecks wren wrench wrenched wrenches wrenching wrens wrest wrested wresting
        wrestle wrestled wrestler wrestlers wrestles wrestling wrests wretch wretched wretcheder
        wretchedest wretches wriggle wriggled wriggles wriggling wright wring wringer wringers wringing
        wrings wrinkle wrinkled wrinkles wrinkling wrist wrists wristwatch wristwatches writ writable
        write writer writers writes writhe writhed writhes writhing writing writings writs written wrong
        wrongdoer wrongdoers wrongdoing wrongdoings wronged wronger wrongest wronging wrongly wrongs
        wrote wrought wrung wry wryer wryest xci xcii xciv xcix xcvi xcvii xenophobia xii xiii xiv xix
        xmas xmases xvi xvii xviii xxi xxii xxiii xxiv xxix xxv xxvi xxvii xxviii xxx xxxi xxxii xxxiii
        xxxiv xxxix xxxv xxxvi xxxvii xxxviii xylophone xylophones yacht yachted yachting yachts yak
        yakked yakking yaks yam yams yank yanked yankee yankees yanking yanks yap yapped yapping yaps
        yard yards yardstick yardsticks yarn yarns yawn yawned yawning yawns year yearlies yearling
        yearlings yearly yearn yearned yearning yearnings yearns years yeast yeasts yell yelled yelling
        yellow yellowed yellower yellowest yellowing yellows yells yelp yelped yelping yelps yen yens
        yes yeses yessed yessing yesterday yesterdays yet yeti yew yews yiddish yield yielded yielding
        yields ymca yodel yodeled yodeling yodelled yodelling yodels yoga yogurt yogurts yoke yoked
        yokel yokels yokes yoking yolk yolks yonder you young younger youngest youngster youngsters your
        yours yourself yourselves yous youth youthful youths yowl yowled yowling yowls yuck ywca zanier
        zanies zaniest zany zeal zealous zebra zebras zenith zeniths zero zeroed zeroing zeros zest
        zests zeta zigzag zigzagged zigzagging zigzags zillion zillions zinc zincked zincking zincs zip
        zipped zipper zippered zippering zippers zipping zips zodiac zodiacs zombie zombies zone zoned
        zones zoning zoo zoological zoologist zoologists zoology zoom zoomed zooming zooms zoos zucchini
        zucchinis
    `.trim().split(/\s+/);
    for (const word of MAGIC_SCOWL_WORDS) MAGIC_COMMON_WORDS.add(word);
    // The two-letter function words a sentence cannot avoid. They are too short to count as
    // word evidence (knownWords starts at three letters), but leaving them out makes a short
    // natural sentence fail the ratio that decides whether it reads: "Café au lait is ready at
    // nine" looked like 3/7 because "is" and "at" were absent.
    for (const word of "is at of in it to as by or be we he me my so no up do if go an am us on".split(" ")) {
        MAGIC_COMMON_WORDS.add(word);
    }
    // Carrier and decode words that are ordinary English but were missing from the prose list.
    // "DECODINGBACONWORKS" has to split into three real words for a Bacon Case carrier to be
    // recognised, and "decoding" stems to "decode" below.
    for (const word of "bacon decode".split(" ")) MAGIC_COMMON_WORDS.add(word);

    // Words that describe an operation rather than a message: a result built out of these is
    // a warning or a parameter list, not the plaintext a sweep is looking for.
    const MAGIC_TECH_WORDS = new Set("key keys byte bytes header headers input output data file files operation operations valid invalid character characters check checks error errors unsupported requires required expected parameter parameters argument arguments format formats decode encode cipher ciphers sample samples modify setting settings option options type types length size mode padding alphabet stream block blocks offset range bit bits row rows column columns index indices parse parsed delimiter separator terminator encoding".split(/\s+/));
    const MAGIC_BIGRAMS = ["th", "he", "in", "er", "an", "re", "on", "at", "en", "nd", "ti", "es", "or", "te", "of", "ed", "is", "it", "al", "ar", "st", "to", "nt", "ng", "se", "ha", "as", "ou", "io", "le", "ve", "co", "me", "de"];
    const EN_FREQ = {A: 8.167, B: 1.492, C: 2.782, D: 4.253, E: 12.702, F: 2.228, G: 2.015, H: 6.094, I: 6.966, J: 0.153, K: 0.772, L: 4.025, M: 2.406, N: 6.749, O: 7.507, P: 1.929, Q: 0.095, R: 5.987, S: 6.327, T: 9.056, U: 2.758, V: 0.978, W: 2.360, X: 0.150, Y: 1.974, Z: 0.074};

    /* How English a letter mix is, as 0-1. This is the mean surprise of the letters actually
     * present, measured against English frequencies — not a cosine of two histograms. A cosine
     * flatters short strings (a run that happens to avoid rare letters looks close to English),
     * while surprise charges for every rare letter: real prose costs about 4.2 bits per letter,
     * J/Q/X/Z-heavy ciphertext costs far more. */
    function monogramScore(text) {
        const counts = Object.create(null);
        let letters = 0;
        for (const ch of text.toUpperCase()) {
            if (ch >= "A" && ch <= "Z") {
                counts[ch] = (counts[ch] || 0) + 1;
                letters++;
            }
        }
        if (letters < 3) return 0;
        let bits = 0;
        for (let i = 0; i < 26; i++) {
            const ch = String.fromCharCode(65 + i);
            const seen = counts[ch] || 0;
            if (!seen) continue;
            bits -= (seen / letters) * Math.log2(EN_FREQ[ch] / 100);
        }
        // Prose averages 4.0-4.5 bits per letter over a paragraph, but a short sentence that
        // mentions a quiet fox costs 5.2, and a Caesar shift of the same sentence costs 6.1. So
        // this stays a corroborating signal with a low weight, mapped over the range that
        // actually shows up in results rather than trusted as a discriminator on its own.
        return clamp(1 - (bits - 4.4) / 1.4, 0, 1);
    }

    // Words as a reader would see them: runs of letters, so a cipher string is one "word".
    // Latin letters with diacritics belong in the run: splitting "Café" at the é leaves a
    // three-letter fragment that reads as a failed word and caps an otherwise correct decode.
    const MAGIC_WORD = /[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F']*/g;
    // A decoded message may be in any script, not only English. The probe sends this much text
    // home; the card keeps a longer preview than the old 120-character stub.
    const MAGIC_RESULT_CHARS = 8192;
    const MAGIC_PREVIEW_CHARS = 400;

    /* The scripts a decoded message can arrive in. This is a range table, not a language
     * detector: Magic only needs to know whether one script dominates and whether its letters
     * hold together, never which language the text is. Han and the Japanese kana share one
     * family because a Japanese sentence mixes them without a break a reader would notice. */
    const MAGIC_SCRIPT_RANGES = [
        ["Latin", [[0x0041, 0x005a], [0x0061, 0x007a], [0x00c0, 0x024f], [0x1e00, 0x1eff]]],
        ["Greek", [[0x0370, 0x03ff], [0x1f00, 0x1fff]]],
        ["Cyrillic", [[0x0400, 0x052f]]],
        ["Armenian", [[0x0530, 0x058f]]],
        ["Hebrew", [[0x0590, 0x05ff]]],
        ["Arabic", [[0x0600, 0x06ff], [0x0750, 0x077f], [0x08a0, 0x08ff], [0xfb50, 0xfdff], [0xfe70, 0xfeff]]],
        ["Devanagari", [[0x0900, 0x097f]]],
        ["Thai", [[0x0e00, 0x0e7f]]],
        ["Georgian", [[0x10a0, 0x10ff]]],
        ["Hangul", [[0x1100, 0x11ff], [0xac00, 0xd7af]]],
        // Han, Hiragana, Katakana and the CJK radicals/symbols. Japanese mixes the first three
        // inside one sentence, so they cannot be counted as separate scripts for coherence.
        ["CJK", [[0x2e80, 0x2eff], [0x3040, 0x30ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xf900, 0xfaff]]]
    ];

    function magicScriptOf(codePoint) {
        for (const [script, ranges] of MAGIC_SCRIPT_RANGES) {
            for (const [low, high] of ranges) {
                if (codePoint >= low && codePoint <= high) return script;
            }
        }
        return "";
    }

    /* Count the letters per script and how often the text switches script. The dominant share
     * alone would call "Привет hello" coherent Cyrillic; the transition count is what notices
     * the Latin interruption. `coherence` is the product, not a weighted guess. */
    function scriptProfile(text) {
        const counts = Object.create(null);
        const chars = [...String(text || "")];
        const total = chars.length;
        let letters = 0, printable = 0, controls = 0, spaces = 0, digits = 0, punctuation = 0;
        let replacement = 0, cjkLow = Infinity, cjkHigh = -1;
        let transitions = 0, previous = "";
        for (const ch of chars) {
            const code = ch.codePointAt(0);
            if (code === 9 || code === 10 || code === 13) {
                printable++;
                spaces++;
                previous = "";
                continue;
            }
            if (code >= 32 && code !== 127) printable++;
            if (code < 32) controls++;
            if (ch === "\uFFFD") replacement++;
            if (/\p{L}/u.test(ch)) {
                letters++;
                const script = magicScriptOf(code);
                if (script === "CJK") {
                    cjkLow = Math.min(cjkLow, code);
                    cjkHigh = Math.max(cjkHigh, code);
                }
                if (!script) {
                    previous = "";
                    continue;
                }
                counts[script] = (counts[script] || 0) + 1;
                if (previous && previous !== script) transitions++;
                previous = script;
            } else {
                previous = "";
                if (/\s/.test(ch)) spaces++;
                else if (/\p{N}/u.test(ch)) digits++;
                else if (code >= 32 && code !== 127) punctuation++;
            }
        }
        let dominant = "", dominantCount = 0;
        for (const [script, count] of Object.entries(counts)) {
            if (count > dominantCount) {
                dominant = script;
                dominantCount = count;
            }
        }
        const dominantShare = letters ? dominantCount / letters : 0;
        const coherence = dominantShare * clamp(1 - transitions / Math.max(1, letters) * 3, 0, 1);
        return {total, letters, printable, controls, spaces, digits, punctuation,
            replacement, cjkLow, cjkHigh, dominant, dominantShare, coherence, counts};
    }

    function scriptCoherence(profile) {
        return clamp(profile && profile.coherence || 0, 0, 1);
    }

    // Ranking asks the same input's script profile once per candidate row; a one-entry cache
    // keeps the CJK guard from re-scanning the ciphertext hundreds of times per sweep.
    let magicInputScriptCache = {text: null, profile: null};
    function magicInputScriptProfile(inputText) {
        if (magicInputScriptCache.text === inputText) return magicInputScriptCache.profile;
        const profile = scriptProfile(inputText);
        magicInputScriptCache = {text: inputText, profile};
        return profile;
    }

    // Unicode words, including combining marks: a decomposed accent is part of the letter, not
    // a separator. The English path uses MAGIC_WORD, which covers the Latin blocks, so an
    // accented Latin word is one token too.
    const MAGIC_UNICODE_WORD = /[\p{L}\p{M}][\p{L}\p{M}'\u2019\-]*/gu;

    /* Word shape for a non-Latin result. CJK has no inter-word spaces, so its shape comes from
     * punctuation and line breaks; the alphabetic scripts get the same length/spacing test as
     * English with a target length near five letters. */
    function scriptShapeScore(profile, tokens, spaces) {
        if (!profile || !profile.letters) return 0;
        if (profile.dominant === "CJK") {
            const breaks = (profile.spaces + profile.punctuation) / Math.max(1, profile.total);
            return clamp(0.4 + breaks * 5, 0, 1);
        }
        if (!tokens.length) return 0;
        const letters = tokens.reduce((sum, token) => sum + [...token].length, 0);
        const average = letters / tokens.length;
        const lengthFit = clamp(1 - Math.abs(average - 5.2) / 7, 0, 1);
        const boundary = tokens.length >= 2
            ? clamp((spaces / Math.max(1, profile.total)) / 0.09, 0, 1)
            : (profile.total <= 10 ? 0.6 : 0.2);
        return clamp(lengthFit * (0.45 + 0.55 * boundary), 0, 1);
    }

    /* Whether letters are grouped the way language groups them. English words average about
     * 4.7 letters and are separated by spaces; a 16-letter run with no break is ciphertext or
     * an encoded blob, whatever its letters look like. This is the signal a histogram cannot
     * give, and it is what separates a decoded sentence from random-looking encoder output. */
    function wordShapeScore(tokens, spaces, total) {
        if (!tokens.length) return 0;
        const letters = tokens.reduce((sum, token) => sum + token.length, 0);
        const average = letters / tokens.length;
        const lengthFit = clamp(1 - Math.abs(average - 4.7) / 6.5, 0, 1);
        const longRuns = tokens.filter(token => token.length > 13).length;
        // One word carries no boundary evidence at all: fine for a short answer, weak for a long one.
        const boundary = tokens.length >= 2
            ? clamp((spaces / Math.max(1, total)) / 0.09, 0, 1)
            : (total <= 10 ? 0.6 : 0.2);
        return clamp(lengthFit * (0.45 + 0.55 * boundary) - longRuns * 0.3, 0, 1);
    }

    /* A decoded phrase can arrive as one long run of letters: Triliteral's named tables have
     * no space, and a Polybius or Tap decode drops the separators it was given, so a correct
     * decode can be a single unrecognizable token. Find the dictionary words hidden in the run
     * and space them for scoring only — the raw text is still what the row previews and the
     * node outputs. Two words covering at least 40% of the run is enough evidence to try; a
     * lone accidental "THE" in a scramble is not. Eight letters is the shortest run that can
     * still hold two ordinary words, and a run that short has to tile completely: one
     * accidental dictionary word inside random letters must not turn a scramble into a
     * reading. Longer runs need 60% coverage: two short words in a 12-letter scramble used to
     * clear the old 40% bar and outrank a real decode. */
    function magicSpacedRun(text) {
        let run = String(text || "").trim();
        // A block decode pads its tail with one repeated letter: Bacon's case translation writes
        // an A for every non-letter in the cover, so a correct message can arrive with a long
        // run of A's attached. Padding is not part of the message and must not count against
        // the tiling coverage. A real word almost never ends in four of the same letter.
        run = run.replace(/([A-Za-z])\1{3,}$/, "");
        if (!/^[A-Za-z]{8,80}$/.test(run)) return null;
        const lower = run.toLowerCase();
        if (run.length < 12) return magicShortSpacedRun(run, lower);
        const chunks = [];
        let i = 0, words = 0, covered = 0;
        const knownAt = at => {
            for (let len = Math.min(10, lower.length - at); len >= 3; len--) {
                // Require a real stem here: a short fragment must not count as a word plus its
                // plural and cut a correct reading apart.
                if (magicKnownWord(lower.slice(at, at + len), 3)) return len;
            }
            return 0;
        };
        while (i < lower.length) {
            const hit = knownAt(i);
            if (hit) {
                chunks.push(run.slice(i, i + hit));
                words++;
                covered += hit;
                i += hit;
                continue;
            }
            const start = i++;
            // Collect the unknown letters up to the next known word, keeping a leading proper
            // noun in one piece ahead of the words that follow it.
            while (i < lower.length && !knownAt(i)) i++;
            chunks.push(run.slice(start, i));
        }
        return words >= 2 && covered / run.length >= 0.6 ? chunks.join(" ") : null;
    }

    /* A short run has no room for a proper noun or a fragment, so every letter must belong to a
     * known word. Longest-match greedy can also eat a letter that belongs to the next word,
     * because the stem rule accepts forms that are not words on their own, so the split comes
     * from a tiny exhaustive tiling instead: exact coverage first, then the fewest pieces. */
    function magicShortSpacedRun(run, lower) {
        const n = lower.length;
        const best = new Array(n + 1).fill(null);
        best[n] = {pieces: 0, split: []};
        for (let at = n - 1; at >= 0; at--) {
            for (let len = Math.min(10, n - at); len >= 3; len--) {
                if (!magicKnownWord(lower.slice(at, at + len), 3)) continue;
                const rest = best[at + len];
                if (!rest) continue;
                const pieces = rest.pieces + 1;
                if (!best[at] || pieces < best[at].pieces) {
                    best[at] = {pieces, split: [run.slice(at, at + len), ...rest.split]};
                }
            }
        }
        return best[0] && best[0].pieces >= 2 ? best[0].split.join(" ") : null;
    }

    /* Leet (1337) spelling swaps letters for lookalike digits and symbols:
     * "h3ll0 w0rld" is "hello world", and a cipher whose answer arrives in leet
     * should rank like the sentence it spells. The raw text is still what the row
     * previews and the node outputs; this returns a letters-only copy for scoring
     * only, or null when the raw text already reads or the copy does not. */
    const MAGIC_LEET_PAIRS = [
        ["|-|", "h"], ["|_|", "u"], ["|\\|", "n"], ["/\\/\\", "m"], ["/\\", "m"], ["\\X/", "w"],
        ["|)", "d"], ["|=", "f"], ["|<", "k"], ["|*", "p"], ["|_", "l"], ["_/", "j"],
        ["><", "x"], ["}{", "x"], ["\u042F", "r"], ["\u04B0", "y"], ["(", "c"],
        ["@", "a"], ["$", "s"], ["!", "i"], ["+", "t"], ["|", "i"], ["{", "c"],
        ["0", "o"], ["1", "i"], ["2", "z"], ["3", "e"], ["4", "a"], ["5", "s"],
        ["6", "g"], ["7", "t"], ["8", "b"], ["9", "g"]
    ];
    // A leet run: letters, digits and the symbols the table uses. Spaces and ordinary
    // sentence punctuation stay outside so the replacement keeps the text's layout.
    const MAGIC_LEET_RUN = /[A-Za-z0-9@$!|(){}\[\]<>*\/\\+_^~=-]+/g;

    function magicLeetToken(token, oneAsL) {
        let out = "", changed = false;
        for (let i = 0; i < token.length;) {
            let hit = null;
            for (const [symbol, letter] of MAGIC_LEET_PAIRS) {
                if (token.startsWith(symbol, i)) {
                    hit = {
                        symbol,
                        replacement: oneAsL && (symbol === "1" || symbol === "|") ? "l" : letter
                    };
                    break;
                }
            }
            if (!hit) { out += token[i++]; continue; }
            out += hit.replacement;
            if (!/^[A-Za-z]$/.test(hit.symbol)) changed = true;
            i += hit.symbol.length;
        }
        return changed ? out : null;
    }

    function magicLeetReading(text, inputText = "") {
        const source = String(text || "");
        let changed = false;
        const normalized = source.replace(MAGIC_LEET_RUN, token => {
            if (!/[^A-Za-z]/.test(token)) return token;
            // A bare symbol run is Morse or a table border, not a word, and a longer
            // run of digits is a number: decimal bytes such as "83 97 109" must not
            // read as "be ...". Only one- and two-digit leet ("15" for "is") pass.
            if (!/[A-Za-z0-9]/.test(token)) return token;
            const pureDigits = /^[0-9]+$/.test(token);
            if (pureDigits && token.length !== 2 && token !== "1337") return token;
            // A trailing "!" is usually the sentence mark, not an I: try the whole
            // token first, then the stem with the mark put back.
            const forms = token.endsWith("!")
                ? [[token, ""], [token.slice(0, -1), "!"]]
                : [[token, ""]];
            for (const [form, suffix] of forms) {
                for (const oneAsL of [false, true]) {
                    const read = magicLeetToken(form, oneAsL);
                    if (!read) continue;
                    const clean = read.replace(/[^A-Za-z]/g, "");
                    // One letter is a symbol misread ("|" for "i"); real leet words
                    // are at least two letters ("0f" for "of").
                    if (clean.length < 2) continue;
                    if (magicKnownWord(clean)) {
                        changed = true;
                        return read + suffix;
                    }
                    const split = magicSpacedRun(clean);
                    if (split) {
                        changed = true;
                        return split + suffix;
                    }
                }
            }
            return token;
        });
        if (!changed) return null;
        // A repeated-letter result such as "III5IIIIIIIIIS" can split into dictionary
        // Roman numerals ("iiis iii iii iiis"); two distinct letters are not spelled text.
        const distinct = new Set((normalized.match(/[A-Za-z]/g) || []).map(ch => ch.toLowerCase()));
        if (distinct.size < 3) return null;
        const tokensOf = value => String(value || "").match(MAGIC_WORD) || [];
        const rawTokens = tokensOf(source);
        const normTokens = tokensOf(normalized);
        const knownCount = tokens => tokens.filter(token => magicKnownWord(token)).length;
        const rawKnown = knownCount(rawTokens);
        const normKnown = knownCount(normTokens);
        const rawRatio = rawTokens.length ? rawKnown / rawTokens.length : 0;
        const normRatio = normTokens.length ? normKnown / normTokens.length : 0;
        const longKnown = normTokens.filter(token => token.length >= 3 && magicKnownWord(token)).length;
        // Raw text that already reads is not leet just because it holds a number.
        if (rawRatio >= 0.75) return null;
        // Converting readable prose to leet spelling ("Convert Leet Speak") changes the
        // characters, not the message. When the input already reads and the normalized
        // text is made of the same letters, reject the reading as a presentation change.
        if (inputText) {
            const inputRaw = String(inputText);
            const inputTokens = tokensOf(inputRaw);
            const inputKnown = knownCount(inputTokens);
            const inputRatio = inputTokens.length ? inputKnown / inputTokens.length : 0;
            if (inputTokens.length && inputRatio >= 0.75) {
                const bag = value => {
                    const out = new Map();
                    for (const ch of String(value).toLowerCase()) {
                        if (ch >= "a" && ch <= "z") out.set(ch, (out.get(ch) || 0) + 1);
                    }
                    return out;
                };
                const inputBag = bag(inputRaw);
                const normBag = bag(normalized);
                let inputLetters = 0, normLetters = 0, matched = 0;
                for (const [ch, count] of inputBag) {
                    inputLetters += count;
                    matched += Math.min(count, normBag.get(ch) || 0);
                }
                for (const count of normBag.values()) normLetters += count;
                if (inputLetters >= 4 && matched >= inputLetters * 0.9
                    && normLetters >= inputLetters * 0.75) {
                    return null;
                }
            }
        }
        const reads = longKnown >= 1 && (
            (normTokens.length >= 2 && normKnown >= 2 && normRatio >= 0.55) ||
            (normTokens.length === 1 && normKnown === 1 && normTokens[0].length >= 5)
        );
        if (!reads) return null;
        // The reading has to improve on the raw text, not just differ from it.
        if (normKnown <= rawKnown && normRatio <= rawRatio + 0.15) return null;
        return normalized;
    }

    /* Morse and some other encoders drop punctuation, so a contraction can arrive without its
     * apostrophe ("youre"). These are the forms a reader still recognizes; ambiguous spellings
     * that are already dictionary words ("well", "were", "wed") are left to the dictionary. */
    /* Puzzle plaintexts often name the cipher itself ("GRONSFELD", "DCODE MORSE"). Those
     * names are not in SCOWL, so without this set a correct decode of a cipher name is treated
     * as a scramble and loses to a wrong row that happens to tile into short English words. */
    const MAGIC_CIPHER_WORDS = new Set([
        "dcode", "morse", "gronsfeld", "vigenere", "caesar", "atbash", "bacon",
        "polybius", "playfair", "bifid", "trifid", "enigma", "scytale", "columnar",
        "railfence", "affine", "beaufort", "porta", "hill", "a1z26", "adfgvx", "adfgx",
        "trithemius", "rot13", "rot47", "rot18", "leet", "leetspeak"
    ]);

    const MAGIC_CONTRACTIONS = new Map(Object.entries({
        youre: "you", youve: "you", youll: "you", youd: "you",
        theyre: "they", theyve: "they", theyll: "they", theyd: "they",
        ive: "i", im: "i",
        dont: "do", cant: "can", wont: "will", shant: "shall", aint: "is",
        isnt: "is", arent: "are", wasnt: "was", werent: "were",
        didnt: "did", doesnt: "does", hadnt: "had", hasnt: "has", havent: "have",
        couldnt: "could", wouldnt: "would", shouldnt: "should", mustnt: "must", neednt: "need",
        couldve: "could", wouldve: "would", shouldve: "should", mightve: "might", mustve: "must",
        thats: "that", whats: "what", hes: "he", shes: "she",
        heres: "here", theres: "there", wheres: "where", lets: "let"
    }));

    /* Whether a token is a word a reader would know. A dictionary of base forms still has to
     * recognise the inflections that carry a sentence — "dogs", "jumped", "quickly" — or a
     * perfectly good decode gets dismissed as gibberish for no reason but a missing "s". */
    function magicKnownWord(token, minStem = 2) {
        // Fold a diacritic before the lookup: "café" has to answer to "cafe" for the same reason
        // "dogs" answers to "dog". The raw token is still what the row previews.
        const word = String(token).toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "")
            .replace(/['\u2019]s$/, "");
        // The single-letter words are real words, and a short decode often turns on them.
        if (word === "a" || word === "i") return true;
        if (word.length < 2) return false;
        const forms = [word];
        // A contraction is still the word it is built from: "you're" reads as "you" and
        // "don't" as "do". Without this, a perfect decode of a short phrase is dismissed for
        // a dictionary entry it never needed.
        const expanded = word.replace(/n['\u2019]t$/, "").replace(/['\u2019](?:re|ve|ll|d|m)$/, "");
        if (expanded !== word) {
            const irregular = {ca: "can", wo: "will", sha: "shall", ai: "is"};
            forms.push(irregular[expanded] || expanded);
        }
        const bare = MAGIC_CONTRACTIONS.get(word);
        if (bare === "a" || bare === "i") return true;
        if (bare) forms.push(bare);
        const knownForm = form => {
            if (MAGIC_CIPHER_WORDS.has(form)) return true;
            if (MAGIC_COMMON_WORDS.has(form)) return true;
            const stems = [
                form.replace(/ies$/, "y"),
                form.replace(/es$/, ""), form.replace(/s$/, ""),
                form.replace(/ed$/, ""), form.replace(/ed$/, "e"),
                form.replace(/ing$/, ""), form.replace(/ing$/, "e"),
                form.replace(/ly$/, ""), form.replace(/er$/, ""), form.replace(/est$/, ""),
                form.replace(/([b-df-hj-np-tv-z])\1(?:ed|ing|er|est)$/, "$1")
            ];
            return stems.some(stem => stem.length >= minStem && MAGIC_COMMON_WORDS.has(stem));
        };
        return forms.some(form => form.length >= minStem && knownForm(form));
    }

    // The share of words that are real English. This is the strongest single signal there is.
    function wordEvidenceScore(tokens) {
        if (!tokens.length) return 0;
        let evidence = 0;
        for (const token of tokens) {
            if (magicKnownWord(token)) evidence += token.length >= 4 ? 1 : 0.75;
            else if (MAGIC_TECH_WORDS.has(token.toLowerCase())) evidence += 0.05;
            // A run of letters that is not a word anywhere is not neutral: "Hello, Puwld!" is a
            // substitution that half worked, and it has to read worse than "Hello, World!"
            // rather than the same. Proper nouns pay this too, so it stays small.
            else if (token.length >= 3) evidence -= 0.35;
        }
        return clamp(evidence / tokens.length, 0, 1);
    }

    function legacyEntry(name) {
        return config.legacy && Object.prototype.hasOwnProperty.call(config.legacy, String(name)) ? config.legacy[String(name)] : null;
    }
    function legacyAliasesFor(name) {
        return config.legacyAliases && config.legacyAliases.get(name) || [];
    }
    function magicDirectionInfo(meta) {
        return meta && (meta.directions || meta.targets) || null;
    }
    function magicDirectionValues(meta) {
        const args = meta && meta.args || [];
        const idx = args.findIndex(arg => arg && arg.name === "Direction");
        if (idx < 0) return null;
        return {index: idx, values: Array.isArray(args[idx].value) ? args[idx].value : []};
    }
    function magicDirectionOf(meta, args) {
        if (!meta) return "";
        const info = magicDirectionValues(meta);
        if (!info) return "";
        let raw = Array.isArray(args) ? args[info.index] : undefined;
        if (raw === undefined || raw === null) {
            raw = meta.defaultDirection;
            if (!raw) raw = (meta.defaults || [])[info.index];
            if (!raw) raw = info.values[0];
        }
        if (raw && typeof raw === "object") raw = raw.value ?? raw.name;
        return String(raw == null ? "" : raw);
    }
    function magicDirectionClass(direction) {
        const value = String(direction || "");
        if (value === "Encode" || value === "Hide" || value === "To") return "encode";
        if (value === "Decode" || value === "Extract" || value === "From") return "decode";
        return "";
    }
    function magicSetHas(set, name) {
        if (set.has(name)) return true;
        for (const oldName of legacyAliasesFor(name)) if (set.has(oldName)) return true;
        return false;
    }
    function magicSkipped(name) {
        return magicSetHas(MAGIC_SKIP, name);
    }
    function magicModuleListFor(name) {
        const meta = ops()[name];
        if (!meta) return [];
        const out = [];
        if (meta.module && meta.module !== "Default") out.push(meta.module);
        for (const extra of meta.requires || []) if (extra && extra !== "Default" && !out.includes(extra)) out.push(extra);
        return out;
    }
    function magicModulesFor(candidates) {
        const out = new Set();
        for (const c of candidates || []) for (const name of magicModuleListFor(c.op)) out.add(name);
        return [...out];
    }

    // What an operation does to its input: reveals it, presents it another way, or neither.
    // A sweep hunting for a hidden message should rank a decoder over an encoder, because an
    // encoder can only ever show the same bytes spelled differently.
    function magicOpClass(name, args) {
        const meta = ops()[name];
        if (meta && magicDirectionInfo(meta)) {
            const cls = magicDirectionClass(magicDirectionOf(meta, args));
            if (cls) return cls;
        }
        const op = String(name || "");
        if (/^(from|un|de)/i.test(op) || /(decod|decrypt|decompress|unescape|extract|brute)/i.test(op)) return "decode";
        if (/^(to |convert to )/i.test(op) || /(encod|encrypt|compress|escape)/i.test(op) || /^generate /i.test(op)) return "encode";
        return "other";
    }

    // Does a JSON document carry data, or only the numbers and hex a parser reports back?
    // `{ "marker": 85 }` is a parser talking about its input, not a message behind it. A
    // config with one real string (a hostname, a name, a path) is data; a document made only
    // of numbers, flags and long hex identifiers is a report. JWT Decode prints its header and
    // payload as two objects, so it is accepted by shape rather than by a single JSON.parse.
    function jsonCarriesData(text, opName = "") {
        if (opName === "JWT Decode") return /\{[\s\S]*\}/.test(text) && /[A-Za-z]/.test(text);
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch {
            return false;
        }
        const strings = [];
        const walk = value => {
            if (typeof value === "string") strings.push(value);
            else if (Array.isArray(value)) value.forEach(walk);
            else if (value && typeof value === "object") Object.values(value).forEach(walk);
        };
        walk(parsed);
        return strings.some(str => {
            if ((str.match(/[A-Za-z]/g) || []).length < 3) return false;
            // A long run of hex digits is an identifier or a hash, not prose.
            return !/^[0-9a-f]{8,}$/i.test(str.trim());
        });
    }

    /* Code and configuration are data even when they contain no English prose. Two independent
     * signals are required, so a single "key: value" line or one brace is not enough: a decode
     * that merely reports a field must not become a finding. The message and tech-word tests in
     * scoreMagicResult run before this, so an operation's complaint cannot use code shape to
     * sneak past them. */
    function looksLikeCode(text) {
        const value = String(text || "");
        if (value.length < 8 || value.length > MAGIC_RESULT_CHARS) return false;
        const signals = new Set();
        if (/^(?:#!|#include\b|<\?php|\$ )/m.test(value)) signals.add("shebang");
        if (/\b(?:function|const|let|var|def|class|import|from|return|public|private|async|await|SELECT|FROM|INSERT|UPDATE|DELETE|echo|curl|sudo|package|namespace|interface|struct|enum)\b/.test(value)) signals.add("keyword");
        if (/[{}[\]();]/.test(value) && /[\n;]/.test(value)) signals.add("syntax");
        const keyValues = value.match(/(?:^|\n)\s*[\w.-]+\s*[:=]\s*\S+/g) || [];
        if (keyValues.length >= 2) signals.add("config");
        if (/(?:^|\n)[ \t]{2,}\S/.test(value) && /(?:^|\n)\s*[\w.-]+\s*[:=]/.test(value)) signals.add("indent");
        if (/(?:^|\n)\s*\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)
            && /\b(?:INFO|WARN|ERROR|DEBUG|TRACE)\b/.test(value)) signals.add("log");
        return signals.size >= 2;
    }

    function shannonEntropy(text) {
        const counts = Object.create(null);
        for (const ch of text) counts[ch] = (counts[ch] || 0) + 1;
        let bits = 0;
        for (const count of Object.values(counts)) {
            const p = count / text.length;
            bits -= p * Math.log2(p);
        }
        return bits;
    }

    // Warnings and instructions that operations print instead of data. They are full English
    // sentences, so the statistics alone would rank them highly.
    // Only openings that are unambiguously a tool's complaint. Ordinary prose opens with
    // "Please", "Not", "The input" or "Missing" often enough that treating those as a
    // warning rejected real decodes (a base64 sentence saying "do not be late", a Bifid
    // message beginning "Please deliver…"). The narrower refusal test below handles the
    // short, punctuation-free forms those words usually take.
    const MAGIC_MESSAGE_START = /^(error|exception|invalid|unsupported|malformed|cannot|can't|could not|couldn't|unable|failed|no valid|no matches|you can only|you need|you must|must supply|this operation|incorrect hash|key should)\b/i;
    // Phrasing that is only ever an operation talking, so it is rejected at any length — a unit
    // list can run to a thousand characters of perfectly good English and still be a complaint.
    const MAGIC_MESSAGE_ANY = /\b(one of the following|must be one of|is not a valid|not a valid|does not appear to be|must in the format|invalid key length|invalid nonce length|no key (entered|provided)|exceeds the maximum|must be at least|must be at most|must be less than|is not supported|could not be decoded|cannot be decoded|failed to decode|cannot appear in (?:the )?alphabet|not in (?:the )?encoding scheme)\b/i;
    // The phrases a validation failure uses and a sentence almost never does. Bare "do not",
    // "is not", "missing", "invalid" and "unknown" are ordinary English and must not be
    // here: they were rejecting whole decoded messages before a word of prose could be read.
    const MAGIC_MESSAGE_PHRASE = /\b(one of the following|must be one of|is not a valid|not a valid|does not appear to be|must in the format|invalid (?:key|nonce|iv|salt|length|character|byte|hex|base64)|no key (?:entered|provided)|exceeds the maximum|must be (?:at least|at most|less than|greater than|a multiple of|exactly|specified|supplied|present)|must contain only|must match (?:the|this|that)\b|must supply|must use|each row|out of range|please (?:enter|provide|specify|supply)|is unsupported|not supported|could not be decoded|cannot be decoded|failed to decode|need at least|need \d+ (?:bytes|bits|characters|arguments?)|0 bytes|\d+ bytes long|(?:the )?(?:values?|keys?|arguments?|parameters?|inputs?|outputs?) must be (?:numbers?|numeric|integers?|a number|an integer|specified|supplied|present|unique|valid)|cannot be empty)\b/i;

    // A labelled record ("Date: …", "Path name: …", "Textual representation: …") is a
    // parser's report about the input, not a message behind it.
    const MAGIC_LABEL_PREFIX = /^([A-Z][A-Za-z0-9 _-]{1,28}):\s/;
    const MAGIC_LABEL_WORDS = /\b(date|time|browser|version|path|name|source|destination|type|length|size|checksum|mode|encoding|format|representation|marker|offset|address|protocol|port|flags|status|user|host|scheme|query|fragment|header|score|scores|keyword|keywords|index|position|count|result|results|output|input|line|column|key|value|values|number|numbers)\b/i;

    /* How good a result looks. The score is a 0-100 quality measure instead of a pile of
     * bonuses, so a short clean sentence can beat a long artefact: 38% of it is legibility
     * (how much of the text is letters and spaces) and 62% is how English it reads (letter
     * frequencies, common bigrams, dictionary words). */
    // Encoders restate the input in another notation instead of revealing anything, so their
    // score is capped well below the decode findings. This is the one place the cap is set.
    const MAGIC_ENCODER_CAP = 20;
    // Conversions that name their direction ("To Base64", "To Hex", "To Morse Code" and the
    // rest) restate the input too, so they sit lower than the other encoders. They are almost
    // all encode-class already; this is the one place their ceiling is set.
    const MAGIC_TO_CAP = 15;
    // A result much larger than its input is a listing or an expansion, not a message that was
    // hiding in it, so the score falls as the output grows. The cap keeps a genuinely expanded
    // decompression from being buried outright.
    const MAGIC_EXPANSION_PENALTY = {threshold: 1.25, scale: 20, cap: 45};

    /* How much each piece of evidence counts, in one place so the ranking can be read and
     * adjusted as a whole instead of hunting numbers through the function below. */
    const MAGIC_WEIGHTS = {
        readable: 0.14,   // share of characters a reader can see
        monogram: 0.08,   // letter mix against English frequencies
        bigram: 0.18,     // density of common English letter pairs
        words: 0.34,      // share of tokens that are real words
        shape: 0.20,      // letters grouped into word-sized runs with spaces between
        structure: 0.06   // sentence punctuation and capitalisation
    };

    // The non-Latin path cannot use an English dictionary, monogram or bigram table. Its
    // strongest evidence is that one script dominates without interruption; shape and sentence
    // structure corroborate it, and entropy keeps a pile of random glyphs from scoring like a
    // sentence. These weights sum to one, like the English table.
    const MAGIC_SCRIPT_WEIGHTS = {
        readable: 0.18,
        script: 0.42,
        shape: 0.20,
        structure: 0.12,
        entropy: 0.08
    };

    /* Small, explicit nudges for single operations, applied once after scoring and before the
     * caps are re-applied — never instead of them. A positive prior adds points: operations that
     * reveal a message by construction. A negative prior is a percentage reduction rather than a
     * flat subtraction, so -5 multiplies the score by 0.95. Operations that describe, list or
     * draw their input use MAGIC_REPORT_PRIOR, which marks them as reports; the report flag, not
     * the size of the reduction, keeps them off the list. */
    const MAGIC_REPORT_PRIOR = -20;
    const MAGIC_OP_PRIOR = new Map([
        ["Spelling Alphabet Decode", 4],   // one word per letter: a readable result is a decode
        ["A1Z26 Cipher Decode", 3],         // numbers to letters, nothing else to explain
        ["Vigenère Decode", 3],             // a keyed decode that only lands on text when it worked
        ["Fractionated Morse Decode", 2],   // deterministic table decode
        ["From Morse Code", 2],             // deterministic table decode
        ["UnMorse Decode", 2],              // same, from the alternate Morse table
        ["Morse Decode", 2],                // same, CacheSleuth spelling of the table
        ["Bacon Cipher Decode", 2],         // five-bit groups to letters, no presentation tricks
        ["Baudot Decode", 2],               // deterministic five-bit table decode
        ["Atbash Cipher", 1],               // always yields letters; only text should survive
        ["ROT13", 1],                       // the shift sweep is the point; ties go to the decode
        ["ROT47", -10],                     // ninety-four amounts, so a plain (amount 47) row is a
                                            // coincidence far more often than a finding
        ["Affine Cipher Decode", -10],      // 286 key pairs make a coincidental reading cheap
        ["Affine Cipher Encode", -10],      // its encode twin is capped at 20 as well
        ["Change IP format", -10],          // the same address in another notation, not a message
        ["SIGABA", -5],                     // a default rotor run reads as text more often than it
                                            // should, so it sits just behind the decodes above
        ["Book Cipher Decode", -25],        // its default book is a sample paragraph, so any input
                                            // with a stray number can "read" by accident
        ["Decode text", -25],               // a generic text decoder reads almost anything, so its
                                            // rows sit at 0.75× until the text itself earns more
        ["Strings", -75],                  // it prints a "Total found" line over any input, which
                                            // the scorer reads as words; keep it at 0.25×
        ["ROT18", 2],                       // restores digits as well as letters; beats its ROT13 twin
        ["JWT Decode", 12],                 // refuses anything that is not a JWT; its claims are data
        ["Parse UDP", MAGIC_REPORT_PRIOR],                  // a packet-field table, not a message
        ["Parse UNIX file permissions", MAGIC_REPORT_PRIOR], // a permissions table, not a message
        ["Extract URLs", MAGIC_REPORT_PRIOR],               // a list of what the input already contains
        ["Extract domains", MAGIC_REPORT_PRIOR],            // same, one field out of the input
        ["Extract email addresses", MAGIC_REPORT_PRIOR],    // same
        ["Extract IP addresses", MAGIC_REPORT_PRIOR],       // same
        ["Extract hashes", MAGIC_REPORT_PRIOR],             // same
        ["Extract MAC addresses", MAGIC_REPORT_PRIOR],      // same
        ["Extract dates", MAGIC_REPORT_PRIOR],              // same
        ["Extract file paths", MAGIC_REPORT_PRIOR],         // same
        ["Extract EXIF", MAGIC_REPORT_PRIOR],               // metadata dump
        ["Extract Audio Metadata", MAGIC_REPORT_PRIOR],     // metadata dump
        ["Extract ID3", MAGIC_REPORT_PRIOR],                // metadata dump
        ["Parse PGP Key", MAGIC_REPORT_PRIOR],              // a key dump, not a message
        ["Parse X.509 CRL", MAGIC_REPORT_PRIOR],            // a certificate report
        ["Parse ASN.1 hex string", MAGIC_REPORT_PRIOR],     // an identifier table
        ["Parse URI", MAGIC_REPORT_PRIOR],                  // a breakdown of the input
        ["Parse User Agent", MAGIC_REPORT_PRIOR],           // a breakdown of the input
        ["Show on map", MAGIC_REPORT_PRIOR],                // draws the input
        ["Generate all checksums", MAGIC_REPORT_PRIOR],     // a listing of derived values
        ["Generate all hashes", MAGIC_REPORT_PRIOR],        // a listing of derived values
        ["Hex to PEM", MAGIC_REPORT_PRIOR]                  // wraps bytes in a PEM header, not a decode
    ]);

    /* How often a cipher is the answer, most common first. This list is a tie-breaker only:
     * score stays the ordering, and commonness is consulted only when two rows land on exactly
     * the same score. Unlisted operations sit after every listed one. */
    const MAGIC_COMMON_CIPHERS = [
        // The encodings and trivial transforms most inputs turn out to be.
        "From Base64",
        "From Morse Code",
        "Morse Decode",
        "UnMorse Decode",
        "ROT13",
        "From Hex",
        "From Binary",
        "URL Decode",
        "From HTML Entity",
        "From Decimal",
        "From Base32",
        "From Base58",
        "From Base62",
        "From Base85",
        "From Braille",
        "From Modhex",
        "From Hexdump",
        // The classical hand ciphers, in rough order of how often they are the answer.
        "Atbash Cipher",
        "Vigenère Decode",
        "Affine Cipher Decode",
        "Rail Fence Cipher Decode",
        "Columnar Transposition Decode (padded)",
        "Columnar Transposition Decode (irregular)",
        "Bacon Cipher Decode",
        "A1Z26 Cipher Decode",
        "Tap Code Decode",
        "Bifid Cipher Decode",
        "Fractionated Morse Decode",
        "Triliteral Cipher Decode",
        "Caesar Box Cipher",
        "Keyed Caesar Cipher Decode",
        "Progressive Caesar Cipher Decode",
        "ROT18",
        "ROT47",
        "ROT8000",
        "Rot Special Decode",
        // Keyed and modern ciphers: common, but only an answer once their key is known.
        "JWT Decode",
        "AES Decrypt",
        "DES Decrypt",
        "Triple DES Decrypt",
        "Blowfish Decrypt",
        "RC4",
        "RC4 Drop",
        "XOR",
        "XOR Brute Force",
        "RSA Decrypt",
        "ChaCha",
        "Salsa20",
        "SM4 Decrypt"
    ];
    const MAGIC_COMMON_RANK = new Map(MAGIC_COMMON_CIPHERS.map((name, index) => [name, index]));

    function magicCommonRank(opName) {
        const rank = MAGIC_COMMON_RANK.get(opName);
        if (rank !== undefined) return rank;
        let best = MAGIC_COMMON_CIPHERS.length;
        for (const oldName of legacyAliasesFor(opName)) {
            const oldRank = MAGIC_COMMON_RANK.get(oldName);
            if (oldRank !== undefined && oldRank < best) best = oldRank;
        }
        return best;
    }
    function magicOpPriorFor(name, args) {
        if (MAGIC_OP_PRIOR.has(name)) return MAGIC_OP_PRIOR.get(name) || 0;
        const meta = ops()[name];
        const direction = meta ? magicDirectionOf(meta, args) : "";
        const aliases = legacyAliasesFor(name);
        for (const oldName of aliases) {
            const leg = legacyEntry(oldName);
            if (leg && leg.direction === direction && MAGIC_OP_PRIOR.has(oldName)) return MAGIC_OP_PRIOR.get(oldName) || 0;
        }
        for (const oldName of aliases) {
            if (MAGIC_OP_PRIOR.has(oldName)) return MAGIC_OP_PRIOR.get(oldName) || 0;
        }
        return 0;
    }

    // Within one operation the default configuration is the spelling people mean. The deep
    // pass's inversions, alternate tables and non-default delimiters follow it on a tie.
    const MAGIC_VARIANT_DEMERITS = [
        [/reverse and swap/i, 4],
        [/swap dots and dashes/i, 3],
        [/\binverted\b/i, 3],
        [/reverse sequence/i, 2],
        [/(column first|column then row)/i, 2],
        [/irregular/i, 2],
        [/\bcomplete\b/i, 1],
        [/no j\b/i, 1],
        // Scytale exposes the same key two ways; prefer "letters per turn", the spelling the
        // operation documents, when both variants land on identical text.
        [/\bturns?\)$/i, 1]
    ];

    function magicVariantCommonness(row) {
        const meta = ops()[row.op];
        const defaults = meta && meta.defaults;
        const args = row.args || [];
        let rank = defaults && JSON.stringify(args) !== JSON.stringify(defaults) ? 1 : 0;
        const label = String(row.label || "");
        for (const [pattern, demerit] of MAGIC_VARIANT_DEMERITS) {
            if (pattern.test(label)) rank += demerit;
        }
        return rank;
    }

    // The tie-break order: the more common operation, then (within one operation) its more
    // common spelling, then the name, so equal scores always have a stable order.
    function magicTieBreak(a, b) {
        const common = magicCommonRank(a.op) - magicCommonRank(b.op);
        if (common) return common;
        if (a.op === b.op) {
            const variant = magicVariantCommonness(a) - magicVariantCommonness(b);
            if (variant) return variant;
        }
        const aName = String(a.op === b.op ? a.label : a.op);
        const bName = String(b.op === a.op ? b.label : b.op);
        return aName === bName ? 0 : (aName < bName ? -1 : 1);
    }

    // Apply an operation prior: lifts add points, while a negative prior scales the score down
    // by that percentage. Scaling keeps the nudge proportional to how well the row already reads.
    function magicApplyPrior(score, prior) {
        if (!prior) return score;
        if (prior < 0) return score * Math.max(0, 1 + prior / 100);
        return score + prior;
    }

    // One definition of each cap. scoreMagicResult applies them at the points where a bonus
    // must or must not cross them; magicApplyCaps re-applies the same rules after a prior.
    function magicCap(score, rule, {opName, opArgs, text, knownWords, knownRatio, tokens, scriptFinding}) {
        if (rule === "encoder") return magicOpClass(opName, opArgs) === "encode" ? Math.min(score, MAGIC_ENCODER_CAP) : score;
        if (rule === "to") return /^To\s/.test(opName) ? Math.min(score, MAGIC_TO_CAP) : score;
        if (rule === "noWords") {
            if (knownWords) return score;
            const letters = (text.match(/[A-Za-z]/g) || []).length;
            return Math.min(score, letters >= 12 ? 45 : 35);
        }
        if (rule === "ratio") {
            if (tokens >= 3 && knownRatio < 0.55) return Math.min(score, 45);
            if (tokens === 2 && knownRatio < 0.6) return Math.min(score, 52);
            return score;
        }
        if (rule === "short") {
            const floor = scriptFinding ? 4 : 8;
            const trimmed = text.trim();
            if (trimmed.length >= floor) return score;
            // A single real word of five letters or more is a reading, not a fragment. The
            // short cap exists so "NaN" and "08:30" cannot outrank a decoded sentence on
            // legibility alone; it was also pinning HELLO and CIPHER from one-word Bacon, hex,
            // A1Z26 and Polybius puzzles below every piece of ROT noise. Digits, punctuation
            // and shorter words keep the cap.
            if (knownWords >= 1 && /^[A-Za-z]{5,}$/.test(trimmed)) return score;
            return Math.min(score, 20);
        }
        return score;
    }
    // The caps a prior is not allowed to lift, re-applied after the nudge.
    function magicApplyCaps(score, evidence) {
        score = magicCap(score, "encoder", evidence);
        score = magicCap(score, "to", evidence);
        // A document's shape is evidence even when its words are keys rather than prose: the
        // word caps exist to catch scrambles, not a JSON config or a PEM key.
        if (!evidence.structural && !evidence.scriptFinding) {
            score = magicCap(score, "noWords", evidence);
            score = magicCap(score, "ratio", evidence);
        }
        return magicCap(score, "short", evidence);
    }

    // Probe results map one file byte to one Latin-1 character. A stego payload or a decoded
    // file can therefore open with a recognised binary header (PNG's 0x89, JPEG's 0xFF, null
    // bytes in a ZIP header) that the text scorer would reject as control characters. Reuse
    // Magic's carrier signatures to identify those files before text scoring.
    function magicBinaryFileKind(value) {
        const text = String(value == null ? "" : value);
        if (text.length < 12) return "";
        const size = Math.min(64, text.length);
        const bytes = new Uint8Array(size);
        for (let i = 0; i < size; i++) bytes[i] = text.charCodeAt(i) & 0xff;
        const kind = magicCarrierKind(bytes);
        return kind === "text" || kind === "other" ? "" : kind;
    }

    function scoreMagicResult(text, inputText, opName = "", opArgs = null) {
        const notes = [];
        if (!text) return {score: -999, notes: ["empty"]};
        if (text === inputText) return {score: -500, notes: ["unchanged"]};
        // A recognised file header is a document in its own right. Its bytes after the header
        // are binary, so do not run them through the text scorer's control-character rejection.
        const fileKind = magicBinaryFileKind(text);
        if (fileKind) {
            return {
                score: 30,
                notes: ["file signature"],
                knownWords: 0,
                knownRatio: 0,
                structural: true,
                scriptFinding: false,
                reads: true
            };
        }
        // U+FFFD is a decoding failure marker, not a character in the message, and a C0/C1
        // control in a text result means the tool handed back undecodable bytes. Ranking the
        // surviving fragments is how a wrong stego guess used to beat the real decode.
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uE000-\uF8FF\uFFFC-\uFFFF]/.test(text)) {
            return {score: -999, notes: ["replacement characters"]};
        }
        // A case change, an added line number, a stripped punctuation mark: the same letters,
        // rearranged by presentation rather than revealed. Scoring those as findings is how a
        // sweep ends up recommending "To Upper case".
        if (inputText) {
            // Entity names are spelling, not letters: "&period" must not make the encoded copy of
            // a sentence look different from the sentence it came from.
            const bare = value => value.toLowerCase()
                .replace(/&[a-z#0-9]{1,10};?/g, "")
                .replace(/[^a-z]/g, "");
            const mine = bare(text), theirs = bare(inputText);
            // A decoder that only changes punctuation or spacing is still a decode: URL Decode
            // turns %20 into a space and From HTML Entity turns &comma; into a comma, and both
            // have the same letters as their input. The presentation guard is for encoders and
            // formatters (To Upper case, Add line numbers), not for these decoders.
            if (mine.length >= 4 && mine === theirs && magicOpClass(opName) !== "decode") {
                return {score: -500, notes: ["same letters"]};
            }
            // Repeats, power sets and "wrap the input" operations hand back what came in with
            // extra words around it. Seeing the whole input inside the result is not a decode.
            const flat = value => value.replace(/\s+/g, " ").trim().toLowerCase();
            const inFlat = flat(inputText), outFlat = flat(text);
            if (inFlat.length >= 8 && outFlat.length > inFlat.length && outFlat.includes(inFlat)) {
                return {score: -500, notes: ["contains the input"]};
            }
            // Transposing already-readable prose can put the same words into another readable
            // order. That is the input rearranged, not a message behind it. The discriminator is
            // the input, not word boundaries: an input that already reads as prose has nothing
            // to hide from a letter-preserving transposition. A real transposition ciphertext is
            // letter soup, so this gate never opens for it, and a hidden Bacon message has a
            // different letter multiset entirely. Filler X's may be added, but every input letter
            // survives a transposition.
            const inputBagWords = String(inputText).toLowerCase().match(/[a-z]{2,}/g) || [];
            // An encoding escape is a container, not a rearrangement. Quoted-printable turns
            // every space into `=20`, and a soft line break is `=` plus the newline; its
            // letters survive, so the bag test alone called the decoded sentence a
            // transposition of its own encoded form. URL escapes and entities do the same.
            const escapedInput = /(?:=[0-9A-F]{2}|=\r?\n|%[0-9A-F]{2}|&#\d+;|&[a-z]+;|\\u[0-9a-f]{4})/i.test(inputText);
            if (inputBagWords.length >= 12 && !escapedInput) {
                const knownInput = inputBagWords.filter(word => magicKnownWord(word)).length;
                if (knownInput / inputBagWords.length >= 0.5) {
                    const letters = value => {
                        const bag = new Map();
                        for (const ch of String(value).toLowerCase()) {
                            if (ch >= "a" && ch <= "z") bag.set(ch, (bag.get(ch) || 0) + 1);
                        }
                        return bag;
                    };
                    const inputBag = letters(inputText);
                    const outputBag = letters(text);
                    let inputLetters = 0, outputLetters = 0, matched = 0;
                    for (const [ch, count] of inputBag) {
                        inputLetters += count;
                        matched += Math.min(count, outputBag.get(ch) || 0);
                    }
                    for (const count of outputBag.values()) outputLetters += count;
                    if (inputLetters >= 40 && outputLetters >= inputLetters
                        && matched >= inputLetters * 0.98) {
                        return {score: -500, notes: ["rearrangement of the input"]};
                    }
                }
            }
        }
        const total = text.length;
        let letters = 0;
        let spaces = 0;
        let printable = 0;
        let control = 0;
        let digits = 0;
        for (const ch of text) {
            const code = ch.codePointAt(0);
            if (code === 9 || code === 10 || code === 13) {
                printable++;
                spaces++;
                continue;
            }
            if (code >= 32 && code !== 127) printable++;
            if (code < 32) control++;
            if (/[A-Za-z]/.test(ch)) letters++;
            else if (/\s/.test(ch)) spaces++;
            else if (/[0-9]/.test(ch)) digits++;
        }

        // Markup, envelopes, warnings and parameter lists are what an operation says about
        // its input, never the plaintext behind it.
        const trimmed = text.trim();
        // Code and configuration can look like a labelled record to the prefix test below, so
        // ask the structural detector first and let it excuse that one rejection.
        const codeish = looksLikeCode(trimmed);
        // A decoded page, XML document, SVG or PEM envelope is data, not presentation: it is
        // what the hidden bytes actually are. Presentation markup scores as a report, and the
        // structural bonus is only for a document that starts with its own declaration.
        // A full declaration or a closed HTML fragment is a document, even when it is only a
        // decoded tag pair such as <a href="#">…</a>; that shape is the answer, not a guess.
        const documentMarkup = /^(?:<!doctype\b|<html\b|<\?xml\b|<svg\b)/i.test(trimmed)
            || /^<[a-z][a-z0-9]*(?:\s[^>]*)?>[\s\S]*<\/[a-z][a-z0-9]*>$/i.test(trimmed);
        const pemEnvelope = /^-----BEGIN [A-Z ]+-----/.test(trimmed);
        // An operation's complaint ("Invalid key length: 0 bytes. AES uses a key of …") is a
        // full English sentence, so the statistics alone would rank it highly. The tell is how it
        // opens — an error names the thing it is objecting to — plus the stock phrasing of a
        // validation failure. Only short results get the phrase test, so a long decoded message
        // that happens to say "there is no key" is not mistaken for a warning.
        if (MAGIC_MESSAGE_START.test(trimmed) || MAGIC_MESSAGE_ANY.test(trimmed)
            || (trimmed.length < 600 && MAGIC_MESSAGE_PHRASE.test(trimmed.slice(0, 400)))) {
            return {score: -999, notes: ["message, not data"]};
        }
        // A thrown exception is never output: "BSONError: buffer length 88 must === bson size 123"
        // is a full legible sentence starting with a class name, so the patterns above miss it.
        if (/\b[A-Za-z]*Error\b|\bException\b|\bstack trace\b/i.test(trimmed.slice(0, 200))) {
            return {score: -999, notes: ["message, not data"]};
        }
        // A slice of the input is not a finding: "Take bytes", "Strip IPv4 header", "Head" all
        // hand back a piece of what came in, and a piece of a cipher is still a cipher.
        if (inputText && text.length >= 2 && text.length < inputText.length && inputText.includes(text)) {
            return {score: -500, notes: ["slice of the input"]};
        }
        const label = MAGIC_LABEL_PREFIX.exec(trimmed);
        if (label && MAGIC_LABEL_WORDS.test(label[1]) && !codeish) {
            return {score: -999, notes: ["parsed record, not data"]};
        }
        // The script path is only for a result whose letters are mostly one non-Latin script.
        // A Latin-dominant result keeps the English path even when it contains a Greek name.
        const profile = scriptProfile(text);
        const scriptPath = profile.letters >= 4 && profile.dominant !== "Latin"
            && profile.dominantShare >= 0.6;
        // A byte rotation (ROT8000) or a Punycode expansion of ASCII lands on CJK code points,
        // and CJK has no case or word spaces for the coherence test to reject. When the input
        // had no CJK at all, that output is the artefact rather than a decode, so it is dropped
        // instead of surfacing as a runner-up.
        if (scriptPath && profile.dominant === "CJK" && inputText && !magicInputScriptProfile(inputText).counts.CJK) {
            return {score: -999, notes: ["CJK from a non-CJK input"]};
        }
        // A UTF-16 reinterpretation of ASCII bytes turns every pair into one CJK code unit —
        // "AB" becomes U+4241 — so both bytes of each glyph are printable ASCII. A real CJK
        // sentence does not look like that. Such a run is a byte remap, not a script.
        let asciiBytePairs = false;
        if (scriptPath) {
            let wide = 0, paired = 0;
            for (const ch of text) {
                const cp = ch.codePointAt(0);
                if (cp < 0x80) continue;
                wide++;
                if (cp < 0x10000) {
                    const high = cp >> 8, low = cp & 0xff;
                    if (high >= 0x20 && high <= 0x7e && low >= 0x20 && low <= 0x7e) paired++;
                }
            }
            asciiBytePairs = wide >= 4 && paired / wide >= 0.9;
        }
        // An unspaced decode has no tokens to recognize. When the run hides at least two
        // dictionary words, score the spaced form; everything else keeps the raw text.
        const spaced = scriptPath ? null : magicSpacedRun(text);
        // Leet output ("h3ll0 w0rld") is a sentence spelled with digits and symbols.
        // Score the letters-only reading when it clearly beats the raw text; the raw
        // text is still what the row previews and the node outputs.
        const leet = scriptPath || spaced ? null : magicLeetReading(text, inputText);
        const analysis = spaced || leet || text;
        const wordSpaces = scriptPath ? profile.spaces
            : (spaced || leet ? (analysis.match(/\s/g) || []).length : spaces);
        const tokens = scriptPath ? (analysis.match(MAGIC_UNICODE_WORD) || []) : (analysis.match(MAGIC_WORD) || []);
        const techWords = scriptPath ? 0 : tokens.filter(word => MAGIC_TECH_WORDS.has(word.toLowerCase())).length;
        if (techWords >= 3 || (techWords >= 2 && techWords / Math.max(1, tokens.length) >= 0.4)) {
            return {score: -999, notes: ["message, not data"]};
        }
        if (spaced) notes.push("hidden word breaks");
        if (leet) notes.push("leetspeak");
        const knownWords = scriptPath ? 0 : tokens.filter(token => token.length >= 3 && magicKnownWord(token)).length;
        const knownRatio = scriptPath ? 0 : (tokens.length ? tokens.filter(token => magicKnownWord(token)).length / tokens.length : 0);
        // A short sentence can carry a name or a noun the built-in dictionary does not have
        // ("I drink Pizza, I eat Soda") and still be a perfectly good decode. Two real words
        // in a short, spaced message are enough evidence to keep it out of the no-word cap;
        // longer results still have to meet the ordinary word-ratio bar.
        const shortWords = scriptPath ? 0 : tokens.filter(token => magicKnownWord(token)).length;
        const shortReading = !scriptPath && tokens.length >= 3 && tokens.length <= 8
            && shortWords >= 2 && shortWords / tokens.length >= 0.3 && wordSpaces >= tokens.length - 2;
        let scriptFinding = false;
        const magicEvidence = {opName, opArgs, text: leet ? analysis : text, knownWords, knownRatio, tokens: tokens.length, scriptFinding};

        // The scorer's inputs, kept so a learned model can see the same evidence the hand-tuned
        // weights use. This is diagnostic data only; it never feeds back into the score here.
        let branchFeatures = null;

        let score = 0;
        if (scriptPath) {
            // No English dictionary is available here; the evidence is that one script holds
            // together, with word shape, punctuation and a sane entropy as corroboration.
            const readable = clamp(profile.printable / Math.max(1, profile.total), 0, 1);
            const coherence = scriptCoherence(profile);
            const shape = scriptShapeScore(profile, tokens, wordSpaces);
            const structure = clamp(
                (tokens.length >= 2 ? 0.3 : 0) +
                (wordSpaces >= 2 ? 0.2 : 0) +
                (/[.!?。！？]/.test(trimmed) ? 0.2 : 0) +
                (/^\p{Lu}/u.test(trimmed) ? 0.2 : 0) +
                (/[,:;]/.test(trimmed) ? 0.1 : 0), 0, 1);
            const digitPenalty = clamp(1 - (profile.digits / Math.max(1, profile.total)) * 1.8, 0, 1);
            const entropy = shannonEntropy(text.slice(0, 400));
            const entropyFit = clamp(1 - Math.abs(entropy - 4.2) / 3.2, 0, 1);
            score = 100 * (
                MAGIC_SCRIPT_WEIGHTS.readable * readable +
                MAGIC_SCRIPT_WEIGHTS.script * coherence +
                MAGIC_SCRIPT_WEIGHTS.shape * shape +
                MAGIC_SCRIPT_WEIGHTS.structure * structure +
                MAGIC_SCRIPT_WEIGHTS.entropy * entropyFit
            ) * digitPenalty;
            // A real non-Latin sentence has word boundaries (or CJK punctuation) and a script
            // that does not jump. Without this guard a byte rotation that turns ASCII into a
            // run of unrelated CJK glyphs would look like a coherent script. The score threshold
            // and entropy term keep a shorter random run below the finding line too.
            const boundaries = profile.dominant === "CJK"
                ? profile.spaces + profile.punctuation >= 1
                : tokens.length >= 2 && profile.spaces >= 1;
            // ROT8000 maps ASCII to U+7C00 + byte: a real script uses a broad range, while that
            // rotation packs every glyph into one tiny band. The band is 0x100 wide, because a
            // byte above 0x7F reaches U+7CFF; an input with “é” or “½” widens the span past
            // 0x80, so the narrow test alone let the rotation score as a real CJK sentence.
            const byteRemap = asciiBytePairs || (profile.dominant === "CJK" && (
                profile.cjkHigh - profile.cjkLow <= 0x80 ||
                (profile.cjkLow >= 0x7c00 && profile.cjkHigh <= 0x7cff)
            ));
            scriptFinding = boundaries && !byteRemap && profile.replacement === 0
                && profile.controls <= profile.total * 0.05
                && profile.printable / Math.max(1, profile.total) >= 0.75
                && profile.coherence >= 0.55 && score >= 70;
            notes.push(scriptFinding ? "consistent script" : "weak script mix");
            if (control > total * 0.1) score -= 60;
            if (printable / total < 0.75) score -= 120;
            branchFeatures = {
                readable, scriptCoherence: coherence, shape, structure, entropy, digitPenalty,
                monogram: 0, bigram: 0, words: 0, longWords: 0, uppercase: false
            };
        } else {
            const lower = analysis.toLowerCase();
            let bigramHits = 0;
            for (const bigram of MAGIC_BIGRAMS) {
                let at = -1;
                while ((at = lower.indexOf(bigram, at + 1)) >= 0) bigramHits++;
            }

            // Six independent signals, weighted, so no single lucky measurement can carry a result:
            // readable characters, an English letter mix, common letter pairs, real words, letters
            // grouped into words at all, and sentence shape.
            const readable = clamp(printable / total, 0, 1);
            const monogram = monogramScore(analysis);
            const analysisLetters = leet ? (analysis.match(/[A-Za-z]/g) || []).length : letters;
            const bigramDensity = clamp(bigramHits / Math.max(6, analysisLetters) / 0.32, 0, 1);
            const words = wordEvidenceScore(tokens);
            const shapeTotal = leet ? Math.max(1, analysis.length) : total;
            const shape = wordShapeScore(tokens, wordSpaces, shapeTotal);
            // The normalised reading supplies the sentence shape when it is the one being read.
            const scoringTrimmed = leet ? analysis.trim() : trimmed;
            const structure = clamp(
                (tokens.length >= 2 ? 0.4 : 0) +
                (tokens.length >= 2 && wordSpaces >= tokens.length - 1 ? 0.2 : 0) +
                (/[.!?]/.test(scoringTrimmed) ? 0.2 : 0) +
                (/^[A-Z][a-z]/.test(scoringTrimmed) || /[.!?]\s+[A-Z]/.test(scoringTrimmed) ? 0.2 : 0), 0, 1);
            const analysisDigits = leet ? (analysis.match(/[0-9]/g) || []).length : digits;
            const digitPenalty = clamp(1 - (analysisDigits / Math.max(1, leet ? analysis.length : total)) * 1.8, 0, 1);

            score = 100 * (
                MAGIC_WEIGHTS.readable * readable +
                MAGIC_WEIGHTS.monogram * monogram +
                MAGIC_WEIGHTS.bigram * bigramDensity +
                MAGIC_WEIGHTS.words * words +
                MAGIC_WEIGHTS.shape * shape +
                MAGIC_WEIGHTS.structure * structure
            ) * digitPenalty;

            // Real words are the strongest evidence, so longer dictionary words count more.
            const longWords = tokens.filter(word => word.length >= 4 && magicKnownWord(word)).length;
            score += Math.min(longWords * 4, 10);
            // Shouting is evidence only when it is several words: one long run of capitals is a
            // cipher string, not a headline.
            if (/^[A-Z ]{8,}$/.test(scoringTrimmed) && tokens.length >= 2) {
                score += 3;
                notes.push("uppercase text");
            }
            if (control > total * 0.1) score -= 60;
            if (printable / total < 0.75) score -= 120;
            // Random-looking bytes carry no message even when every character is printable.
            const entropy = shannonEntropy((leet ? analysis : text).slice(0, 400));
            if (entropy > 4.5) score -= (entropy - 4.5) * 12;
            branchFeatures = {
                readable, scriptCoherence: 0, shape, structure, entropy, digitPenalty,
                monogram, bigram: bigramDensity, words, longWords,
                uppercase: /^[A-Z ]{8,}$/.test(scoringTrimmed)
            };
        }
        magicEvidence.scriptFinding = scriptFinding;

        // A JSON document is worth suggesting when it carries data. One built only from
        // numbers, flags and hex is a parser reporting on its input, which is noise here.
        // A recognisable structure counts as evidence in its own right: a URL or a timestamp is
        // often the answer even when it holds no English word.
        let structural = false;
        if (trimmed.length >= 8 && /^[[{]/.test(trimmed)) {
            if (!jsonCarriesData(text, opName)) return {score: -999, notes: ["parsed record, not data"]};
            score += 8;
            structural = true;
            notes.push("JSON");
        }
        if (codeish && !structural) { score += 8; structural = true; notes.push("code/config"); }
        if (documentMarkup) { score += 8; structural = true; notes.push("document"); }
        if (pemEnvelope) { score += 10; structural = true; notes.push("PEM envelope"); }
        // A decoded file header is evidence in its own right: the bytes are a document, an
        // archive, an image or a key, not a guess that happened to be legible.
        const startsWith = bytes => {
            for (let i = 0; i < bytes.length; i++) if (text.charCodeAt(i) !== bytes[i]) return false;
            return true;
        };
        if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])   // %PDF-
            || startsWith([0x50, 0x4b, 0x03, 0x04])      // PK\x03\x04
            || startsWith([0x89, 0x50, 0x4e, 0x47])      // \x89PNG
            || startsWith([0x47, 0x49, 0x46, 0x38])      // GIF8
            || startsWith([0xff, 0xd8, 0xff])) {         // \xFF\xD8\xFF
            score += 10;
            structural = true;
            notes.push("file signature");
        }
        // An operation that turns a transposition into the complete A-Z alphabet has exposed its
        // ordering key, not produced a scramble. The alphabet has no dictionary words, so without
        // this the correct row loses to any wrong row that happens to look like text.
        // A decoder that hands back the whole alphabet or code table has exposed the
        // table itself, not produced a scramble. The plain A-Z case is the Keyed Caesar
        // ordering; the alphanumeric and telephone tables are what Decabit, Quadoo and
        // DTMF decode to. They carry no dictionary words, so without this the correct row
        // loses to any short ROT noise.
        const alphabetTable = trimmed.replace(/\s+/g, "").toUpperCase();
        if (alphabetTable === "ABCDEFGHIJKLMNOPQRSTUVWXYZ" ||
            alphabetTable === "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789" ||
            alphabetTable === "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ" ||
            alphabetTable === "0123456789ABCD*#") {
            score = Math.max(score, 60);
            structural = true;
            notes.push("complete alphabet");
        }
        if (/^https?:\/\/[^\s]+$/i.test(trimmed)) { score += 10; structural = true; notes.push("URL"); }
        // The old pattern accepted any run of punctuation, so a ROT47 scramble containing one
        // @ and ending in .xx was a "valid email" and therefore a Confirmed finding. Require
        // ordinary address characters on both sides and a dotted domain.
        if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(trimmed)) {
            score += 10;
            structural = true;
            notes.push("email");
        }
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(trimmed)) { score += 10; structural = true; notes.push("IPv4 address"); }
        if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?Z?$/.test(trimmed)) { score += 10; structural = true; notes.push("timestamp"); }

        // A result much longer than the input is usually a listing or an expansion — NATO
        // spelling, a brute-force table, an escaped dump — rather than a message that was
        // hiding in it. Scaled and capped by MAGIC_EXPANSION_PENALTY, so a genuinely expanded
        // decompression still ranks while a heavy dump is pushed down.
        if (inputText) {
            const expansion = total / Math.max(1, inputText.length);
            const {threshold, scale, cap} = MAGIC_EXPANSION_PENALTY;
            if (expansion > threshold) score -= Math.min(cap, scale * Math.log2(expansion / threshold));
        }
        // Encoders present the same bytes another way and can never reveal a message, so a sweep
        // that hunts for one keeps them below every real decode. "To HTML Entity" on plain text
        // used to outrank everything simply because the output is legible English-like symbols.
        if (magicOpClass(opName, opArgs) === "encode") {
            score = magicCap(score, "encoder", magicEvidence);
            notes.push("encoder, not a decode");
        }

        // Real words are what makes a result worth offering. Letters that contain not one English
        // word of three letters or more are a shape, not a message: "Rntsu, Bsune!" has perfect
        // word structure and letter frequencies and says nothing. Such a result cannot outrank
        // text that actually reads.
        if (scriptPath) {
            if (!scriptFinding && !structural) score = Math.min(score, 45);
        } else if (!knownWords && !structural) {
            score = magicCap(score, "noWords", magicEvidence);
            notes.push("no real words");
        } else if (knownWords >= 2) {
            notes.push(`${knownWords} real words`);
        }
        // Words are what separates a decode from a scrambler's near-miss: "Her Wlldolo!" has the
        // letter statistics of English but half its words are not words at all, so it cannot
        // outrank text that reads. One proper noun in a sentence is fine; a majority is not.
        if (!scriptPath && !structural && tokens.length >= 3 && knownRatio < 0.55) {
            if (shortReading) {
                // Keep the result below a full confident answer but above the no-word cap: a
                // short message with names is a strong reading, not a verified sentence. The
                // small lift puts it over the Likely bar, where it clears the warning.
                score = Math.min(65, score + 3);
                notes.push("short message, names allowed");
            } else {
                score = magicCap(score, "ratio", magicEvidence);
                notes.push("words do not read");
            }
        } else if (!scriptPath && !structural && tokens.length === 2 && knownRatio < 0.6) {
            score = magicCap(score, "ratio", magicEvidence);
            notes.push("words do not read");
        } else if (!scriptPath && tokens.length >= 2 && knownRatio >= 0.85) {
            score += 4;
            notes.push("every word reads");
        }
        // A handful of characters cannot be a hidden message, whatever it happens to spell;
        // "NaN" and "08:30" were outranking real decodes on nothing but legibility.
        score = magicCap(score, "short", magicEvidence);
        // The caps are re-applied after the bonuses above, so an encoder can never climb back up.
        score = magicCap(score, "encoder", magicEvidence);
        score = magicCap(score, "to", magicEvidence);
        // "Solid" is not the same as "reads": a permissions table can contain five dictionary
        // words and still be a description of the input. A result is fit to stand beside a
        // confident answer only when its words mostly read, or it has a real structure.
        // A single dictionary word is a reading in its own right: a one-word answer such as
        // PATIENCE has no second word to corroborate it, but it is still real text, not a
        // scramble. Five letters is the shortest answer the short-result cap now admits
        // (HELLO); anything shorter is an article-sized fragment.
        const singleReading = !scriptPath && tokens.length === 1 && knownWords === 1
            && (leet ? analysis.trim() : trimmed).length >= 5;
        const reads = structural || scriptFinding || shortReading || singleReading
            || (knownWords >= 2 && knownRatio >= 0.55);
        const features = {
            ...branchFeatures,
            total, letters, spaces, digits, printable, control,
            tokens: tokens.length, knownWords, knownRatio, shortWords, shortReading, scriptPath,
            structural, codeish, documentMarkup, pemEnvelope, scriptFinding,
            expansion: inputText ? total / Math.max(1, inputText.length) : 1
        };
        return {
            score, notes, knownWords, knownRatio, structural, scriptFinding, reads, features,
            // Leet results are scored on their letters-only reading; later caps must judge
            // the same text, not the digits and symbols the row still previews.
            scoringText: leet ? analysis : null
        };
    }

    // ROT13 with another amount is a Caesar shift, and the amount is exactly the part its author
    // picks. Sweeping 1-25 as well as the default is what lets Magic actually crack one, instead
    // of only ever trying the 13 that happens to be the default.
    function magicShiftVariants(name, meta) {
        if (name !== "ROT13") return [];
        const defaults = meta.defaults || [];
        const out = [];
        for (let amount = 1; amount <= 25; amount++) {
            if (amount === Number(defaults[3])) continue;
            out.push({op: name, args: [defaults[0], defaults[1], defaults[2], amount], label: `${name} (shift ${amount})`});
        }
        return out;
    }

    // The Affine decode's key is a pair: `a` must be coprime with 26, and `b` is any shift.
    // The default a=1 is an ordinary Caesar shift, already covered by ROT13; sweep the 11
    // invertible multipliers and all 26 shifts so a real ciphertext can find its pair.
    function magicAffineVariants(name, meta) {
        if (name !== "Affine Cipher (Encode/Decode)") return [];
        const defaults = (meta && meta.defaults || [1, 0, "Decode"]).slice();
        const dirIdx = (meta && meta.args || []).findIndex(arg => arg.name === "Direction");
        const out = [];
        for (const a of [3, 5, 7, 9, 11, 15, 17, 19, 21, 23, 25]) {
            for (let b = 0; b <= 25; b++) {
                const args = defaults.slice();
                args[0] = a;
                args[1] = b;
                if (dirIdx >= 0) args[dirIdx] = "Decode";
                out.push({op: name, args, label: `${name} (Decode, a ${a}, b ${b})`});
            }
        }
        return out;
    }

    // Rail Fence has no key crib, but its rail count is a small number: 2 is the default and
    // the Caesar sweep's territory; try 3..12 at offset 0. A key longer than the input is an
    // ordinary failed bake and is dropped by the probe's error check.
    function magicRailFenceVariants(name, meta) {
        if (name !== "Rail Fence Cipher (Encode/Decode)") return [];
        const defaults = (meta && meta.defaults || [2, 0, "Decode"]).slice();
        const dirIdx = (meta && meta.args || []).findIndex(arg => arg.name === "Direction");
        const out = [];
        for (let key = 3; key <= 12; key++) {
            const args = defaults.slice();
            args[0] = key;
            args[1] = 0;
            if (dirIdx >= 0) args[dirIdx] = "Decode";
            out.push({op: name, args, label: `${name} (Decode, key ${key})`});
        }
        return out;
    }

    // Triliteral Decode's default is Automatic detection, so one candidate has to stand for
    // six tables and six symbol orders. Probing the named tables individually both lets the
    // row say which table read the input ("Cardan") and keeps a bad automatic pick from
    // hiding a correct manual one. The auto candidate still runs, after these.
    const MAGIC_TRILITERAL_VARIANTS = ["Base 3 (space=CCC)", "Base 3 (space=AAA)", "Frederici", "Cardan", "Vigenere", "Wilkins"];
    function magicTriliteralVariants(name, meta) {
        if (name !== "Triliteral Cipher (Encode/Decode)") return [];
        const defaults = (meta.defaults || []).slice();
        const argsMeta = meta.args || [];
        const variantAt = argsMeta.findIndex(arg => arg.name === "Alphabet/Variant");
        const dirIdx = argsMeta.findIndex(arg => arg.name === "Direction");
        return MAGIC_TRILITERAL_VARIANTS.map(variant => {
            const args = defaults.slice();
            if (variantAt >= 0) args[variantAt] = variant;
            if (dirIdx >= 0) args[dirIdx] = "Decode";
            return {op: name, args, label: `${name} (Decode, ${variant})`};
        });
    }

    // The argument of an operation that takes a key: "Key", "Keyword", "Numeric key",
    // "Initial key", "One-time key", "Passphrase", "Password", "Secret". A crib is left out on
    // purpose — it is known plaintext, not a key, and the brute-force operations are never
    // probed anyway.
    function magicKeyArgIndex(meta) {
        return (meta.args || []).findIndex(arg => arg && arg.type === "string" &&
            (/\bkey(?:word)?$/i.test(String(arg.name || "")) || /passphrase|password|secret/i.test(String(arg.name || ""))));
    }

    /* Several keys are a list, never a second sweep: the keyed ciphers run once per key while
     * the unkeyed pass stays a single try. Trimmed, empty entries dropped, exact repeats gone,
     * order kept, so the first key stays the primary one the rest of the page passes on. */
    function magicKeyList(value) {
        const list = Array.isArray(value) ? value : [value];
        const out = [];
        for (const entry of list) {
            const key = typeof entry === "string" ? entry.trim() : "";
            if (key && !out.includes(key)) out.push(key);
        }
        return out;
    }

    // With a key in hand the keyed ciphers stop being unguessable: a Vigenère or Beaufort decode
    // with the right key lands on text, which is exactly the evidence the scorer looks for. The
    // keyed pass is added beside the ordinary one rather than replacing it, so a cryptogram that
    // never needed a key still finds its answer, and both fill one ranking. A second key adds a
    // second keyed row, labelled with the key it used, and nothing else runs again.
    function magicKeyedVariants(name, meta, key) {
        const keys = magicKeyList(key);
        if (!keys.length) return [];
        const index = magicKeyArgIndex(meta);
        if (index < 0) return [];
        return keys.map((value, i) => {
            const args = (meta.defaults || []).slice();
            args[index] = value;
            return {op: name, args, label: `${name} (key${i ? ` ${i + 1}` : ""})`, keyed: true};
        });
    }

    /* Polyalphabetic key recovery ----------------------------------------------- */
    // The 48 keys a puzzle author is most likely to pick. Short and all-uppercase so the built-in
    // Vigenère and the dCode Beaufort operations take them unchanged.
    const MAGIC_COMMON_POLY_KEYS = (
        "KEY SECRET CIPHER LEMON PASSWORD ATTACK DAWN BRIDGE GARDEN DRAGON EAGLE CASTLE " +
        "KNIGHT WIZARD MAGIC PUZZLE TREASURE SILVER GOLDEN RIVER MOUNTAIN FOREST WINTER SUMMER " +
        "MORNING EVENING MIDNIGHT SHADOW THUNDER STORM ISLAND CAPTAIN SOLDIER HUNTER FATHER " +
        "MOTHER BROTHER SISTER FRIEND FAMILY SCHOOL WINDOW MARKET DOCTOR LAWYER POLICE HARBOR ENGINE"
    ).split(/\s+/).filter(Boolean);

    /* Recover the likely Vigenère keys from the ciphertext itself. The letters are split into
     * `length` columns, one per key letter, and each column is shifted until its letter
     * frequencies are closest to English. The key's distance is the sum of its columns'
     * chi-squared distances; the three shortest win. Only a letter-only ciphertext with a real
     * sample can support this, so anything else returns no keys. */
    function magicRecoverVigenereKeys(text) {
        const source = String(text == null ? "" : text);
        if (source.length > 8 * 1024) return [];
        if (!/^[A-Za-z\s]+$/.test(source)) return [];
        const letters = source.toUpperCase().replace(/[^A-Z]/g, "");
        if (letters.length < 24) return [];
        const results = [];
        for (let length = 1; length <= Math.min(12, letters.length); length++) {
            const columns = Array.from({length}, () => []);
            for (let i = 0; i < letters.length; i++) columns[i % length].push(letters.charCodeAt(i) - 65);
            let distance = 0;
            let key = "";
            for (const column of columns) {
                let bestShift = 0;
                let bestDistance = Infinity;
                for (let shift = 0; shift < 26; shift++) {
                    const counts = new Array(26).fill(0);
                    for (const letter of column) counts[(letter - shift + 26) % 26]++;
                    let columnDistance = 0;
                    for (let i = 0; i < 26; i++) {
                        const expected = EN_FREQ[String.fromCharCode(65 + i)] / 100 * column.length;
                        if (expected > 0) columnDistance += (counts[i] - expected) ** 2 / expected;
                    }
                    if (columnDistance < bestDistance) {
                        bestDistance = columnDistance;
                        bestShift = shift;
                    }
                }
                distance += bestDistance;
                key += String.fromCharCode(65 + bestShift);
            }
            if (!results.some(result => result.key === key)) results.push({key, distance, length});
        }
        results.sort((a, b) => a.distance - b.distance || a.length - b.length);
        return results.slice(0, 3).map(result => result.key);
    }

    /* The three polyalphabetic decoders share a key alphabet. A common key is a guess from a
     * short word list; a recovered key is a claim backed by the frequency analysis above, so it
     * carries `recoveredKey` and gets the keyed prior in the ranker. Gronsfeld's key is digits
     * 1-99, its whole finite space. The user's own Key is already in the base pass, so it is
     * never repeated here. */
    const MAGIC_POLY_FAMILIES = ["Vigenère Decode", "Beaufort Cipher Decode", "Variant Beaufort Cipher Decode"];
    function magicPolyalphabeticVariants(inputText, userKey = "") {
        const own = magicKeyList(userKey).map(key => key.toUpperCase());
        const out = [];
        const add = (name, key, label, recovered = false) => {
            const legacy = legacyEntry(name);
            const opName = legacy ? legacy.op : name;
            const meta = ops()[opName];
            if (!meta || !Array.isArray(meta.defaults)) return;
            if (own.includes(String(key).toUpperCase())) return;
            if (legacy) {
                out.push(normalizeLegacyCandidate({
                    op: name, args: [key], label: `${name} (${label})`, family: "Polyalphabetic",
                    ...(recovered ? {recoveredKey: true} : {})
                }));
                return;
            }
            const args = meta.defaults.slice();
            args[0] = key;
            out.push({op: name, args, label: `${name} (${label})`, family: "Polyalphabetic",
                ...(recovered ? {recoveredKey: true} : {})});
        };
        for (const key of magicRecoverVigenereKeys(inputText)) {
            for (const name of MAGIC_POLY_FAMILIES) add(name, key, `key ${key}`, true);
        }
        for (const key of MAGIC_COMMON_POLY_KEYS) {
            for (const name of MAGIC_POLY_FAMILIES) add(name, key, "common key");
        }
        for (let n = 1; n <= 99; n++) add("Gronsfeld Cipher Decode", String(n), `numeric key ${n}`);
        return out;
    }

    // Every steganography decoder reads one family of carriers. Asking a JPEG decoder about a WAV
    // can only produce a refusal, so Magic asks each one only when the input opens as something it
    // can read; a carrier that matches nothing in this table (a raw StegFS volume) still reaches
    // StegFS, which is the one decoder that has no signature to look for. Extractions without a
    // signature requirement are the whole point of the sweep, so these are the only gates.
    // Entries are grouped by Magic's extractor tiers, S through D, alphabetical inside each tier.
    // This insertion order is the order Magic tries the stego tools.
    const MAGIC_STEG_CARRIERS = new Map([
        // S tier
        ["DeepSound Extract", ["wav", "flac", "ape"]],
        ["JPHide / JPSeek Extract", ["jpeg"]],
        ["OpenPuff Extract", ["png", "zip", "jpeg", "mp4", "aiff", "bmp", "flv", "mp3", "mpg", "au", "pcx", "pdf", "swf", "tga", "wav"]],
        ["OpenStego Extract", ["png", "jpeg", "gif", "bmp"]],
        ["OutGuess Extract", ["jpeg"]],
        ["Outguess Rebirth Extract", ["jpeg"]],
        ["SilentEye Extract", ["bmp", "wav", "jpeg"]],
        // A tier
        ["F5 Extract", ["jpeg"]],
        ["Steghide Extract", ["jpeg", "bmp", "wav", "au"]],
        ["StegoSuite Extract", ["bmp", "png", "gif", "jpeg"]],
        ["StegX Extract", ["bmp", "png", "wav", "avi", "flv", "mp3"]],
        ["StegX (Delta-Sec) Extract", ["png"]],
        // B tier
        ["Gifshuffle Extract", ["gif"]],
        ["JSteg Extract", ["jpeg"]],
        ["MP3Stego Extract", ["mp3"]],
        ["Steg Extract", ["text"]],
        ["Stegpy Extract", ["png", "bmp", "webp", "wav", "jpeg", "mp4"]],
        // C tier
        ["Hide4PGP Extract", ["bmp", "wav", "voc"]],
        ["pdf_hide Extract", ["pdf"]],
        ["PDFStego Extract", ["pdf"]],
        ["Stegify/CloackedPixel/LSBSteg Extract", ["png", "bmp"]],
        ["StegoLSB Image Extract", ["png", "bmp"]],
        ["WavSteg Extract", ["wav"]],
        // D tier
        ["DIIT Extract", ["png"]],
        ["HiddenWave Extract", ["wav"]],
        ["Hide In Picture Extract", ["bmp", "gif"]],
        ["QuickStego Extract", ["bmp"]],
        ["HStego Extract", ["png", "pgm", "tiff", "jpeg"]],
        ["JSteg-Shell Extract", ["jpeg"]],
        ["MobiStego Extract", ["png", "bmp", "gif", "jpeg"]],
        ["SNOW Extract", ["text"]],
        ["Stegano Extract", ["png"]],
        ["StegCloak Extract", ["text"]],
        ["StegFS Extract", []],
        ["StegoShare Extract", ["png", "gif", "bmp", "jpeg", "zip"]],
        ["wbStego4open Extract", ["bmp", "text", "pdf"]],
        ["zwsp-steg Extract", ["text"]]
    ]);
    const MAGIC_STEG_ORDER = new Map([...MAGIC_STEG_CARRIERS.keys()].map((name, index) => [name, index]));
    // Base58 and Base62 turn the whole input into one big integer, so their cost grows far
    // faster than the input. A 94 KB PNG spent the whole 120-second probe budget inside To
    // Base62 and the sweep never finished, so those converters are left out of a large-input
    // sweep. Ordinary inputs still test them.
    const MAGIC_BIG_INTEGER_OPS = new Set(["To Base58", "From Base58", "To Base62", "From Base62"]);
    const MAGIC_BIG_INTEGER_LIMIT = 8 * 1024;
    // PDF content recognition, matching OpenPuff's Step 2 rules: ASCII "%PDF-" anywhere, or a
    // headerless indirect-object header plus endobj/endstream, while strong non-PDF carrier
    // magics keep their own kinds. Extensions are never used.
    function magicPdfAsciiUpper(bytes, offset, text) {
        if (offset < 0 || offset + text.length > bytes.length) return false;
        for (let i = 0; i < text.length; i++) {
            let c = bytes[offset + i];
            if (c >= 0x61 && c <= 0x7a) c -= 32;
            if (c !== text.charCodeAt(i)) return false;
        }
        return true;
    }
    function magicPdfContainsAscii(bytes, text) {
        const n = bytes.length, len = text.length;
        if (len === 0 || n < len) return false;
        const first = text.charCodeAt(0);
        let pos = 0;
        while (pos <= n - len) {
            const idx = bytes.indexOf(first, pos);
            if (idx < 0 || idx > n - len) return false;
            let match = true;
            for (let j = 0; j < len; j++) {
                if (bytes[idx + j] !== text.charCodeAt(j)) { match = false; break; }
            }
            if (match) return true;
            pos = idx + 1;
        }
        return false;
    }
    function magicPdfWhitespace(c) {
        return c === 0x00 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20;
    }
    function magicPdfHasHeaderlessObject(bytes) {
        const n = bytes.length;
        let pos = 0;
        while (pos + 3 < n) {
            const idx = bytes.indexOf(0x6f, pos);
            if (idx < 0 || idx + 3 >= n) return false;
            if (bytes[idx + 1] === 0x62 && bytes[idx + 2] === 0x6a) {
                const after = bytes[idx + 3];
                if (magicPdfWhitespace(after) || after === 0x3c) {
                    let q = idx - 1;
                    if (q >= 0 && magicPdfWhitespace(bytes[q])) {
                        while (q >= 0 && magicPdfWhitespace(bytes[q])) q--;
                        const d2end = q;
                        while (q >= 0 && bytes[q] >= 0x30 && bytes[q] <= 0x39) q--;
                        const d2start = q + 1;
                        if (d2start <= d2end && q >= 0 && magicPdfWhitespace(bytes[q])) {
                            while (q >= 0 && magicPdfWhitespace(bytes[q])) q--;
                            const d1end = q;
                            while (q >= 0 && bytes[q] >= 0x30 && bytes[q] <= 0x39) q--;
                            if (q + 1 <= d1end) return true;
                        }
                    }
                }
            }
            pos = idx + 1;
        }
        return false;
    }
    // SWF content recognition, matching OpenPuff's Step 2 rule: an exact FWS, CWS or ZWS
    // signature at offset 0, with no extension or leading scan. Short or mismatched headers
    // still route to the SWF parser; only 1-2 byte prefixes are not recognised.
    function magicBytesAreSwf(bytes) {
        if (!bytes || bytes.length < 3 || bytes[1] !== 0x57 || bytes[2] !== 0x53) return false;
        return bytes[0] === 0x46 || bytes[0] === 0x43 || bytes[0] === 0x5a;
    }
    // TGA content recognition, matching OpenPuff's Step 2 header-only rule: 18+ bytes,
    // image type 2/3/10/11 and compatible depth (24/32 for types 2/10, 8 for types 3/11).
    // Color-map fields, origins, dimensions, descriptor, image ID and body/trailing
    // bytes are not part of the predicate; extensions are never used.
    function magicBytesAreTga(bytes) {
        if (!bytes || bytes.length < 18) return false;
        const imageType = bytes[2];
        const depth = bytes[16];
        if (imageType === 2 || imageType === 10) return depth === 24 || depth === 32;
        if (imageType === 3 || imageType === 11) return depth === 8;
        return false;
    }
    function magicBytesArePdf(bytes) {
        const n = bytes.length;
        if (n === 0) return false;
        if (n >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
            ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6))) return false;
        if (n >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
            bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return false;
        if (n >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return false;
        if (n >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return false;
        if (n >= 4 && magicPdfAsciiUpper(bytes, 0, "FORM")) return false;
        if (n >= 4 && magicPdfAsciiUpper(bytes, 0, ".SND")) return false;
        if (n >= 4 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return false;
        if (n >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return false;
        if (n >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return false;
        if (n >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) return false;
        if (n >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return false;
        if (n >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return false;
        if (n >= 4 && bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 &&
            (bytes[3] === 0xba || bytes[3] === 0xb3)) return false;
        if (bytes[0] === 0x0a) return false;
        if (magicPdfContainsAscii(bytes, "%PDF-")) return true;
        return magicPdfHasHeaderlessObject(bytes) &&
            (magicPdfContainsAscii(bytes, "endobj") || magicPdfContainsAscii(bytes, "endstream"));
    }

    /* What kind of carrier these bytes open as, by signature. "text" means mostly printable, and
     * "other" is anything Magic cannot name — which is exactly where a raw StegFS volume lands. */
    function magicCarrierKind(bytes) {
        if (!bytes || bytes.length === 0) return "text";
        if (bytes.length < 12) {
            if (magicBytesAreSwf(bytes)) return "swf";
            return magicBytesArePdf(bytes) ? "pdf" : "text";
        }
        // SWF starts at offset 0 and is a strong carrier magic: check it before the bounded
        // MP3/MPG leading scans so MP3 audio inside DefineSound cannot claim an SWF fixture.
        if (magicBytesAreSwf(bytes)) return "swf";
        const at = (offset, text) => {
            for (let i = 0; i < text.length; i++) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
            return true;
        };
        if (bytes[0] === 0x89 && at(1, "PNG")) return "png";
        if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
        if (at(0, "GIF8")) return "gif";
        if (at(0, "BM") && bytes[6] === 0 && bytes[7] === 0 && bytes[8] === 0 && bytes[9] === 0) return "bmp";
        // ZSoft PCX header: manufacturer 0x0A, version 0..5, encoding 0 or 1, positive
        // inclusive dimensions and even-rounded BytesPerLine matching the width.
        if (bytes.length >= 128 && bytes[0] === 0x0a) {
            const u16 = offset => bytes[offset] | (bytes[offset + 1] << 8);
            const version = bytes[1], encoding = bytes[2];
            const width = u16(8) - u16(4) + 1;
            const height = u16(10) - u16(6) + 1;
            if (version <= 5 && (encoding === 0 || encoding === 1) &&
                width > 0 && height > 0 && u16(66) === ((width + 1) & ~1)) return "pcx";
        }
        if (at(0, "II*\0") || at(0, "MM\0*")) return "tiff";
        if (at(0, "P5") || at(0, "P2")) return "pgm";
        const atUpper = (offset, text) => {
            for (let i = 0; i < text.length; i++) {
                const code = bytes[offset + i];
                if (code == null) return false;
                const upper = code >= 0x61 && code <= 0x7a ? code - 0x20 : code;
                if (upper !== text.charCodeAt(i)) return false;
            }
            return true;
        };
        if (atUpper(0, "RIFF") && atUpper(8, "WAVE")) return "wav";
        if (at(0, "RIFF")) {
            if (at(8, "AVI ")) return "avi";
            if (at(8, "WEBP")) return "webp";
        }
        if (at(0, "FORM") && at(8, "AIFF")) return "aiff";
        if (at(0, "fLaC")) return "flac";
        if (at(0, "MAC ")) return "ape";
        // Next/Sun magic is case-insensitive ".snd" at bytes 0..3.
        if (bytes[0] === 0x2e &&
            (bytes[1] === 0x73 || bytes[1] === 0x53) &&
            (bytes[2] === 0x6e || bytes[2] === 0x4e) &&
            (bytes[3] === 0x64 || bytes[3] === 0x44)) return "au";
        if (at(0, "Creative Voice File")) return "voc";
        if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5 || bytes[2] === 7)) return "zip";
        if (at(0, "FLV")) return "flv";
        if (at(4, "ftyp")) return "mp4";
        // TGA is recognized by its 18-byte header only and has no fixed signature; it runs
        // after the strong magics above and before the bounded MPG/MP3/PDF scans, so a TGA
        // with image ID length 0x0A is not shadowed by PCX and embedded MPEG/MP3/PDF markers
        // do not claim it.
        if (magicBytesAreTga(bytes)) return "tga";
        // MPEG-1/2 Program Stream signature: a leading Program Stream block start code,
        // or a valid pack header after a bounded leading scan (matching OpenPuff's MPG
        // content recognition). Raw video, transport streams and audio frames do not match.
        if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1) {
            const id = bytes[3];
            if (id === 0xba || id === 0xbb || id === 0xbc || id === 0xbd || id === 0xbe ||
                (id >= 0xc0 && id <= 0xef) || id === 0xff) return "mpg";
        }
        for (let i = 1, limit = Math.min(bytes.length - 5, 128); i <= limit; i++) {
            if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1 && bytes[i + 3] === 0xba) {
                const b4 = bytes[i + 4];
                if ((b4 >>> 6) === 1 || (b4 >>> 4) === 2) return "mpg";
            }
        }
        if (at(0, "ID3")) return "mp3";
        if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && ((bytes[1] >>> 1) & 3) !== 0) return "mp3";
        // Match OpenPuff's bounded leading scan for a complete unprotected Layer III frame.
        const mpeg1Bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
        const mpeg2Bitrates = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
        const sampleRates = [[11025, 12000, 8000, 0], null, [22050, 24000, 16000, 0], [44100, 48000, 32000, 0]];
        for (let i = 0, limit = Math.min(bytes.length, 256); i < limit && i + 4 <= bytes.length; i++) {
            if (bytes[i] !== 0xff || (bytes[i + 1] & 0xe0) !== 0xe0) continue;
            const version = (bytes[i + 1] >>> 3) & 3;
            const layer = (bytes[i + 1] >>> 1) & 3;
            if (version === 1 || layer !== 1 || (bytes[i + 1] & 1) !== 1) continue;
            const bitrateIndex = (bytes[i + 2] >>> 4) & 15;
            const sampleIndex = (bytes[i + 2] >>> 2) & 3;
            if (bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) continue;
            const sampleRate = sampleRates[version][sampleIndex];
            const bitrate = (version === 3 ? mpeg1Bitrates : mpeg2Bitrates)[bitrateIndex];
            if (!sampleRate || !bitrate) continue;
            const frameLen = Math.floor((version === 3 ? 144 : 72) * bitrate * 1000 / sampleRate) + ((bytes[i + 2] >>> 1) & 1);
            const mode = (bytes[i + 3] >>> 6) & 3;
            const sideLen = version === 3 ? (mode === 3 ? 17 : 32) : (mode === 3 ? 9 : 17);
            if (frameLen >= 4 && 4 + sideLen <= frameLen && i + frameLen <= bytes.length) return "mp3";
        }
        if (magicBytesArePdf(bytes)) return "pdf";
        // Text can be invisible: zwsp-steg and StegCloak hide a payload in zero-width characters,
        // and Steg in trailing spaces. Decode as UTF-8 and count every printable character, not
        // just ASCII, so those carriers are not mistaken for unknown binary.
        const decoded = new TextDecoder("utf-8", {fatal: false}).decode(bytes.subarray(0, 4096));
        let printable = 0, total = 0;
        for (const char of decoded) {
            const point = char.codePointAt(0);
            total++;
            if (point === 9 || point === 10 || point === 13 || point === 0xfeff) printable++;
            else if (point >= 32 && point !== 0x7f && point !== 0xfffd) printable++;
        }
        return total > 0 && printable / total > 0.92 ? "text" : "other";
    }

    /* The candidates for one steganography decoder. A field like SilentEye's bit depth, DIIT's
     * algorithm or WavSteg's LSB count is part of the hiding, not a guess about the ciphertext, so
     * Magic sweeps the few choices the vendor tool offers instead of trying only the defaults. The
     * Key is written into whichever field the operation calls Password, Passphrase or Key, and the
     * unkeyed pass stays beside it: a key typed for another carrier must not hide an unprotected
     * payload. Returns null for every operation that is not a stego decoder. */
    function magicStegoCandidates(name, meta, key, carrier) {
        if (meta.module !== "CipherFlowStego") return null;
        const carriers = MAGIC_STEG_CARRIERS.get(name) || [];
        if (carrier === "other") {
            // The raw StegFS volume is the one carrier with no signature at all.
            if (name !== "StegFS Extract") return [];
        } else if (!carriers.includes(carrier)) {
            return [];
        }
        const defaults = (meta.defaults || []).slice();
        if (name === "OpenPuff Extract") {
            // OpenPuff has no unkeyed path: Password A is required and its key list maps
            // to Password A, B and C in order, with extra keys ignored.
            const keys = magicKeyList(key);
            const passwordA = keys[0] || "";
            if (!keys.length || passwordA.length < 8 || passwordA.length > 32 || !/^[\x20-\x7e]+$/.test(passwordA)) return [];
            const args = defaults.slice();
            args[0] = passwordA;
            args[1] = keys[1] || "";
            args[2] = keys[2] || "";
            return [{op: name, args, label: "OpenPuff Extract"}];
        }
        const keyAt = magicKeyArgIndex(meta);
        const variants = [defaults];
        const add = args => {
            if (JSON.stringify(args) !== JSON.stringify(defaults)) variants.push(args);
        };
        if (name === "SNOW Extract") {
            add([defaults[0], true]);
        } else if (name === "Gifshuffle Extract") {
            add([defaults[0], true, defaults[2]]);
            add([defaults[0], defaults[1], true]);
            add([defaults[0], true, true]);
        } else if (name === "StegoLSB Image Extract") {
            for (const bits of ["1", "3", "4", "5", "6", "7", "8"]) add([bits]);
        } else if (name === "DIIT Extract") {
            for (const algorithm of ["BlindHide", "DynamicBattleSteg", "DynamicFilterFirst", "FilterFirst", "HideSeek"]) {
                add([algorithm, ...defaults.slice(1)]);
            }
        } else if (name === "Hide In Picture Extract") {
            add([defaults[0], defaults[1], "00"]);
        } else if (name === "pdf_hide Extract") {
            add([defaults[0], defaults[1], defaults[2], true, defaults[4]]);
            add([defaults[0], "6", defaults[2], true, true]);
        } else if (name === "OutGuess Extract") {
            add([defaults[0], true]);
        } else if (name === "WavSteg Extract") {
            for (const bits of ["1", "3", "4"]) add([bits, defaults[1]]);
        } else if (name === "Stegify/CloackedPixel/LSBSteg Extract") {
            add(["Cloacked Pixel", defaults[1]]);
            add(["LSBSteg", defaults[1]]);
        } else if (name === "StegX (Delta-Sec) Extract") {
            add([defaults[0], true]);
        } else if (name === "SilentEye Extract") {
            // SilentEye's bit count, header position and distribution are part of the hiding:
            // the same bits read inline and spread by EQUI are different bytes, and the header
            // can sit at the top, at the bottom or behind a signature. The vendor example uses
            // two of these combinations, so Magic sweeps the common ones.
            for (const bits of ["2", "3", "4"]) {
                for (const header of ["Top / beginning", "Bottom / ending", "Signature (BMP/JPEG)"]) {
                    for (const distribution of ["Equidistribution (EQUI)", "Inline (INLINE)"]) {
                        add([defaults[0], bits, header, distribution, ...defaults.slice(4)]);
                    }
                }
            }
        }
        const out = [];
        const keys = magicKeyList(key);
        for (const args of variants) {
            out.push({op: name, args: args.slice()});
            if (keyAt < 0) continue;
            keys.forEach((value, i) => {
                const withKey = args.slice();
                withKey[keyAt] = value;
                out.push({op: name, args: withKey, label: `${name} (key${i ? ` ${i + 1}` : ""})`, keyed: true});
            });
        }
        return out;
    }

    function normalizeLegacyCandidate(candidate) {
        if (!candidate) return null;
        const leg = legacyEntry(candidate.op);
        if (!leg) return candidate;
        const meta = ops()[leg.op];
        if (!meta) return null;
        const argsMeta = meta.args || [];
        const values = (meta.defaults || []).slice();
        const dirs = magicDirectionInfo(meta) || {};
        const info = dirs[leg.direction];
        if (info) {
            for (let j = 0; j < (info.args || []).length; j++) {
                const idx = argsMeta.findIndex(arg => arg.name === info.args[j]);
                if (idx >= 0 && info.defaults && info.defaults[j] !== undefined) values[idx] = info.defaults[j];
            }
        }
        const oldNames = leg.args || [];
        const oldArgs = Array.isArray(candidate.args) ? candidate.args : [];
        for (let i = 0; i < oldNames.length && i < oldArgs.length; i++) {
            const idx = argsMeta.findIndex(arg => arg.name === oldNames[i]);
            if (idx >= 0) values[idx] = oldArgs[i];
        }
        const dirIdx = argsMeta.findIndex(arg => arg.name === "Direction");
        if (dirIdx >= 0) values[dirIdx] = leg.direction;
        let detail = "";
        const rawLabel = candidate.label == null ? "" : String(candidate.label);
        if (rawLabel && rawLabel !== candidate.op) {
            if (rawLabel.startsWith(candidate.op)) detail = rawLabel.slice(candidate.op.length).trim();
            else detail = rawLabel;
            if (detail.startsWith("(")) {
                const close = detail.indexOf(")");
                if (close >= 0) {
                    const inside = detail.slice(1, close).trim();
                    const rest = detail.slice(close + 1).replace(/^\s*,\s*/, "").trim();
                    detail = rest ? `${inside}, ${rest}` : inside;
                } else {
                    detail = detail.slice(1).trim();
                }
            } else if (detail.endsWith(")")) {
                detail = detail.slice(0, -1).trim();
            }
            detail = detail.trim();
        }
        const label = detail ? `${leg.op} (${leg.direction}, ${detail})` : `${leg.op} (${leg.direction})`;
        return {...candidate, op: leg.op, args: values, label};
    }

    function magicBaseCandidates(scope, includeSlow = true, keys = "", carrier = "other", inputSize = 0, fileInput = false, includeEncoders = true, includeStego = true) {
        const textFile = fileInput && carrier === "text";
        const loaded = loadedModuleSet();
        const out = [];
        const stegoOut = [];
        for (const [name, meta] of Object.entries(ops())) {
            if (meta.flowControl) continue;
            // Magic must not sweep itself: it is this wrapper, not a decode of the input.
            if (name === "Magic") continue;
            if (magicSweepExcluded(name)) continue;
            // Every operation is a candidate. The two include toggles are the only opt-outs:
            // slow/network operations and encoders, both on by default.
            if (!includeSlow && magicSkipped(name)) continue;
            if (scope === "Core module only" && meta.module !== "Default") continue;
            if (scope === "Loaded modules only" && !loaded.has(meta.module)) continue;
            const stego = magicStegoCandidates(name, meta, keys, carrier);
            if (stego) {
                // A file is the carrier a stego extractor was built for, and a typed or computed
                // value is not one. A text file is still text, so it also goes on to the cipher
                // sweep below; a binary file is only asked about steganography.
                if (includeStego && fileInput) stegoOut.push(...stego);
                continue;
            }
            if (fileInput && !textFile) continue;
            // Encoders are part of the sweep by default. Turning the toggle off removes them
            // before they run; when they do run they stay capped below the decodes.
            if (!includeEncoders && magicOpClass(name) === "encode") continue;
            // Keyed first, so a keyed decode and its unkeyed twin landing on the same text keep
            // the keyed row, which is the one that says what was done to get there. The named
            // Triliteral tables come before its automatic candidate for the same reason: the
            // duplicate row should name the table that actually reads the input.
            out.push(...magicKeyedVariants(name, meta, keys));
            out.push(...magicTriliteralVariants(name, meta));
            out.push({op: name, args: meta.defaults || []});
            if (includeEncoders && meta.directions && meta.module !== "CipherFlowStego") {
                const dirInfo = magicDirectionValues(meta);
                if (dirInfo) {
                    for (const rawValue of dirInfo.values) {
                        const value = rawValue && typeof rawValue === "object" ? (rawValue.value ?? rawValue.name) : rawValue;
                        if (magicDirectionClass(value) !== "encode") continue;
                        const args = (meta.defaults || []).slice();
                        args[dirInfo.index] = value;
                        out.push({op: name, args, label: `${name} (${value})`});
                    }
                }
            }
            out.push(...magicAffineVariants(name, meta));
            out.push(...magicRailFenceVariants(name, meta));
            out.push(...magicShiftVariants(name, meta));
        }
        if (stegoOut.length) {
            // Try extractors in the tier order set on MAGIC_STEG_CARRIERS. A stable sort keeps
            // each tool's variants together in the order magicStegoCandidates returned them.
            stegoOut.sort((a, b) => {
                const aRank = MAGIC_STEG_ORDER.get(a.op);
                const bRank = MAGIC_STEG_ORDER.get(b.op);
                if (aRank == null && bRank == null) return 0;
                if (aRank == null) return 1;
                if (bRank == null) return -1;
                return aRank - bRank;
            });
            out.push(...stegoOut);
        }
        return out;
    }

    // ROT47's amount is its whole key, and 47 is only its default. The other 93 amounts are a
    // finite, cheap sweep on printable text. ROT13's amounts, ROT18 and ROT8000 are already
    // default-argument or variant candidates in the base pass; they are listed here too so the
    // family is complete, and the stage dedupe drops the copies.
    function magicRotVariants(inputText) {
        if (!/[\u0021-\u007e]/.test(inputText)) return [];
        const out = [];
        for (let amount = 1; amount <= 93; amount++) {
            if (amount === 47) continue;
            out.push({op: "ROT47", args: [amount], label: `ROT47 (amount ${amount})`, family: "ROT"});
        }
        out.push({op: "ROT18", args: [], label: "ROT18", family: "ROT"});
        out.push({op: "ROT8000", args: [], label: "ROT8000", family: "ROT"});
        return out;
    }

    /* Base64 is one notation with many alphabets. The default table is already in the base pass;
     * a ciphertext spelled with another table decodes to noise unless the matching table is tried.
     * Each variant carries the alphabet only for its gate; the decoding arguments come from the
     * operation's own presets. */
    const MAGIC_BASE_ALPHABET_VARIANTS = [
        ["From Base64", "URL safe", "A-Za-z0-9-_", ["A-Za-z0-9-_", true, false]],
        ["From Base64", "Filename safe", "A-Za-z0-9+\\-=", ["A-Za-z0-9+\\-=", true, false]],
        ["From Base64", "itoa64", "./0-9A-Za-z=", ["./0-9A-Za-z=", true, false]],
        ["From Base64", "XML", "A-Za-z0-9_.", ["A-Za-z0-9_.", true, false]],
        ["From Base64", "y64", "A-Za-z0-9._-", ["A-Za-z0-9._-", true, false]],
        ["From Base64", "z64", "0-9a-zA-Z+/=", ["0-9a-zA-Z+/=", true, false]],
        ["From Base64", "Radix-64", "0-9A-Za-z+/=", ["0-9A-Za-z+/=", true, false]],
        ["From Base64", "uuencoding", " -_", [" -_", true, false]],
        ["From Base64", "xxencoding", "+\\-0-9A-Za-z", ["+\\-0-9A-Za-z", true, false]],
        ["From Base64", "BinHex", "!-,-0-689@A-NP-VX-Z[`a-fh-mp-r", ["!-,-0-689@A-NP-VX-Z[`a-fh-mp-r", true, false]],
        ["From Base64", "ROT13", "N-ZA-Mn-za-m0-9+/=", ["N-ZA-Mn-za-m0-9+/=", true, false]],
        ["From Base64", "UNIX crypt", "./0-9A-Za-z", ["./0-9A-Za-z", true, false]],
        ["From Base64", "Atom128", "/128GhIoPQROSTeUbADfgHijKLM+n0pFWXY456xyzB7=39VaqrstJklmNuZvwcdEC", ["/128GhIoPQROSTeUbADfgHijKLM+n0pFWXY456xyzB7=39VaqrstJklmNuZvwcdEC", true, false]],
        ["From Base64", "Megan35", "3GHIJKLMNOPQRSTUb=cdefghijklmnopWXYZ/12+406789VaqrstuvwxyzABCDEF5", ["3GHIJKLMNOPQRSTUb=cdefghijklmnopWXYZ/12+406789VaqrstuvwxyzABCDEF5", true, false]],
        ["From Base64", "Zong22", "ZKj9n+yf0wDVX1s/5YbdxSo=ILaUpPBCHg8uvNO4klm6iJGhQ7eFrWczAMEq3RTt2", ["ZKj9n+yf0wDVX1s/5YbdxSo=ILaUpPBCHg8uvNO4klm6iJGhQ7eFrWczAMEq3RTt2", true, false]],
        ["From Base64", "Hazz15", "HNO4klm6ij9n+J2hyf0gzA8uvwDEq3X1Q7ZKeFrWcVTts/MRGYbdxSo=ILaUpPBC5", ["HNO4klm6ij9n+J2hyf0gzA8uvwDEq3X1Q7ZKeFrWcVTts/MRGYbdxSo=ILaUpPBC5", true, false]],
        ["From Base32", "hex extended", "0-9A-V=", ["0-9A-V=", true]],
        ["From Base85", "Z85 (ZeroMQ)", "0-9a-zA-Z.\\-:+=^!/*?&<>()[]{}@%$#", ["0-9a-zA-Z.\\-:+=^!/*?&<>()[]{}@%$#", true, ""]],
        ["From Base85", "IPv6", "0-9A-Za-z!#$%&()*+\\-;<=>?@^_`{|}~", ["0-9A-Za-z!#$%&()*+\\-;<=>?@^_`{|}~", true, ""]],
        ["From Base58", "Ripple", "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz", ["rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz", true]],
        ["From Base62", "standard", "0-9A-Za-z", ["0-9A-Za-z"]]
    ];

    // Expand an alphabet the way the operations do: `a-z`, a literal character, and `\-` for a
    // dash that is data rather than a range marker.
    function magicAlphabetSet(spec) {
        const set = new Set();
        const text = String(spec || "");
        for (let i = 0; i < text.length; i++) {
            if (i < text.length - 2 && text[i + 1] === "-" && text[i] !== "\\") {
                const start = text.charCodeAt(i);
                const end = text.charCodeAt(i + 2);
                for (let code = start; code <= end; code++) set.add(String.fromCharCode(code));
                i += 2;
            } else if (i < text.length - 2 && text[i] === "\\" && text[i + 1] === "-") {
                set.add("-");
                i++;
            } else {
                set.add(text[i]);
            }
        }
        return set;
    }

    // An alphabet is worth trying only when the input is spelled with it and carries enough
    // characters to decode. This keeps an ordinary sentence from becoming twenty Base64 attempts.
    function magicAlphabetFits(text, spec) {
        const set = magicAlphabetSet(spec);
        // Ascii85/Z85 input may carry the optional <~ ~> envelope, which is framing rather
        // than alphabet. From Base85 removes it itself, so leave it out of the gate too.
        let value = String(text).trim();
        if (value.startsWith("<~") && value.endsWith("~>")) value = value.slice(2, -2);
        let significant = 0;
        for (const ch of value) {
            if (/\s/.test(ch)) continue;
            if (!set.has(ch)) return false;
            significant++;
        }
        return significant >= 8;
    }

    function magicBaseEncodingVariants(inputText) {
        const out = [];
        for (const [op, name, alphabet, args] of MAGIC_BASE_ALPHABET_VARIANTS) {
            if (!magicAlphabetFits(inputText, alphabet)) continue;
            out.push({op, args: args.slice(), label: `${op} (${name})`, family: "Base encodings"});
        }
        return out;
    }

    /* The dictionary pass's key space: everyday words a puzzle author actually picks. The four
     * cipher words at the front (SECRET, CIPHER, CODE, COL) are the keys CTF authors use most.
     * Every entry is 3-10 letters and comes from the same English list the scorer reads. */
    const MAGIC_DICTIONARY_KEYS = (
        "SECRET CIPHER CODE COL KEY PASSWORD ATTACK DAWN BRIDGE GARDEN DRAGON EAGLE CASTLE " +
        "KNIGHT WIZARD MAGIC PUZZLE TREASURE SILVER GOLDEN RIVER MOUNTAIN FOREST WINTER SUMMER " +
        "MORNING EVENING MIDNIGHT SHADOW THUNDER STORM ISLAND CAPTAIN SOLDIER HUNTER FATHER " +
        "MOTHER BROTHER SISTER FRIEND FAMILY SCHOOL WINDOW MARKET DOCTOR LAWYER POLICE LANTERN " +
        "HARBOR ENGINE PLANET ROCKET SIGNAL ORANGE PURPLE YELLOW COPPER DIAMOND CRYSTAL FREEDOM " +
        "JUSTICE FORTUNE MYSTERY MESSAGE"
    ).split(/\s+/).filter(Boolean);
    // Bifid's keyword builds one 25-letter square from its distinct letters, so a short
    // everyday word is enough; half the columnar list keeps that pass small.
    const MAGIC_BIFID_KEYS = MAGIC_DICTIONARY_KEYS.slice(0, 32);

    const MAGIC_ROUTE_WRITE_MODES = [
        ["Horizontal Lines from top-left", "horizontal"],
        ["Vertical Lines from top-left", "vertical"]
    ];
    // The four canonical paths: straight route reads from the two top corners.
    const MAGIC_ROUTE_READ_MODES = [
        ["Horizontal Route from top-left", "horizontal top-left"],
        ["Vertical Route from top-left", "vertical top-left"],
        ["Horizontal Route from top-right", "horizontal top-right"],
        ["Vertical Route from top-right", "vertical top-right"]
    ];
    const MAGIC_COLUMNAR_MODES = [
        ["Write by rows, read by columns (by default)", ""],
        ["Write by rows, read by rows", "rows to rows"],
        ["Write by columns, read by rows", "columns to rows"],
        ["Write by columns, read by columns", "columns to columns"]
    ];

    /* The finite transposition key spaces. A rail, route, scytale or columnar ciphertext has no
     * word-shaped key to recover: its key is a small rail count or width, or one everyday word.
     * That is extra work, so these live in the deep stage. Each family is bounded by what the
     * cipher can actually use — a rail must be shorter than the message, a route grid divides
     * it, and a columnar key twice its length must fit — so the pass does not spend probes on
     * candidates that can only refuse the input. Bifid has no period argument, so this is a
     * keyword sweep only, not a periodic one. */
    function magicTranspositionVariants(inputText) {
        const text = String(inputText);
        const letters = (text.match(/[A-Za-z]/g) || []).length;
        if (letters < 8) return [];
        const length = text.length;
        const family = "Transposition";
        const out = [];
        for (let key = 2; key <= Math.min(24, letters - 1); key++) {
            out.push({op: "Rail Fence Cipher Decode", args: [key, 0], label: `Rail Fence Cipher Decode (key ${key})`, family});
        }
        // Route needs the grid height. Rows = 0 is documented as "as many as needed", but the
        // decoder resolves that to one row, so Magic supplies the height the ciphertext implies.
        for (let columns = 2; columns <= Math.min(16, length); columns++) {
            if (length % columns) continue;
            const rows = length / columns;
            for (const [write, writeName] of MAGIC_ROUTE_WRITE_MODES) {
                for (const [read, readName] of MAGIC_ROUTE_READ_MODES) {
                    out.push({op: "Route Cipher Decode", args: [columns, rows, ".", write, read],
                        label: `Route Cipher Decode (${columns} columns, ${writeName} write, ${readName} route)`, family});
                }
            }
        }
        // Scytale's size argument can count either the letters per turn or the turns.
        for (let width = 2; width <= Math.min(24, letters); width++) {
            out.push({op: "Scytale Cipher Decode", args: [width, "_", true, "Number of letters per turn of band"],
                label: `Scytale Cipher Decode (width ${width})`, family});
            out.push({op: "Scytale Cipher Decode", args: [width, "_", true, "Number of turns of the band"],
                label: `Scytale Cipher Decode (${width} turns)`, family});
        }
        for (const key of MAGIC_DICTIONARY_KEYS) {
            if (key.length * 2 > letters) continue;
            for (const [mode, modeName] of MAGIC_COLUMNAR_MODES) {
                out.push({op: "Columnar Transposition Decode (padded)", args: [key, "X", true, mode],
                    label: `Columnar Transposition Decode (padded) (key ${key})${modeName ? `, ${modeName}` : ""}`, family});
            }
            out.push({op: "Columnar Transposition Decode (irregular)", args: [key, true],
                label: `Columnar Transposition Decode (irregular) (key ${key})`, family});
        }
        for (const key of MAGIC_BIFID_KEYS) {
            out.push({op: "Bifid Cipher Decode", args: [key], label: `Bifid Cipher Decode (key ${key})`, family});
        }
        return out;
    }

    /* The symbol tables. Morse, Bacon and Tap are deterministic once the spelling of the table
     * is known, so the deep pass enumerates the spellings rather than the ciphers: which
     * delimiter pair, which Morse variant, which five-bit translation, which tap square. Each
     * family is gated on the shape it can read, so a normal sentence is never swept for Morse
     * delimiters it does not contain. The two Bacon translations that hide a message in prose
     * (letter case, and the first letter of each word) are the only prose-shaped candidates. */
    const MAGIC_MORSE_LETTER_DELIMS = ["Space", "Line feed", "CRLF", "Forward slash", "Backslash", "Comma", "Semi-colon", "Colon"];
    const MAGIC_MORSE_WORD_DELIMS = ["Line feed", "CRLF", "Forward slash", "Backslash", "Comma", "Semi-colon", "Colon"];
    const MAGIC_MORSE_VARIANTS = ["Standard", "Reverse sequence", "Swap dots and dashes", "Reverse and swap"];
    const MAGIC_MORSE_SEPARATORS = [["/", "/"], [" ", "space"], ["|", "|"], ["\n", "newline"]];
    // The two 5x5 squares in common use: one drops K, the other drops J.
    const MAGIC_TAP_ALPHABETS = [
        ["ABCDEFGHIJLMNOPQRSTUVWXYZ", "no K"],
        ["ABCDEFGHIKLMNOPQRSTUVWXYZ", "no J"]
    ];

    function magicMorseVariants(inputText) {
        // Morse is dots and dashes with separators; anything with ordinary letters or digits in
        // it is not a Morse carrier, and the base pass has already read the plain form.
        if (!/^[\s.\-*\u00b7\u2022_\u2013\u2014/\\|,;:]+$/.test(inputText)) return [];
        if ((inputText.match(/[.\-*\u00b7\u2022_\u2013\u2014]/g) || []).length < 6) return [];
        const out = [];
        for (const letter of MAGIC_MORSE_LETTER_DELIMS) {
            for (const word of MAGIC_MORSE_WORD_DELIMS) {
                // A letter and word delimiter that spell the same character cannot separate the
                // groups, and Space / Line feed is the base pass's own candidate.
                if (letter === word) continue;
                if (letter === "Space" && word === "Line feed") continue;
                out.push({op: "From Morse Code", args: [letter, word],
                    label: `From Morse Code (${letter} / ${word})`, family: "Morse"});
            }
        }
        for (const [separator, name] of MAGIC_MORSE_SEPARATORS) {
            for (const variant of MAGIC_MORSE_VARIANTS) {
                if (variant === "Standard" && separator === "/") continue;
                out.push({op: "Morse Decode", args: [variant, separator],
                    label: `Morse Decode (${variant}, separator ${name})`, family: "Morse"});
            }
        }
        // Run-on Morse has no group separators at all; UnMorse segments the stream itself and
        // returns only its best reading, so one row per bias is the whole candidate. A stream
        // that already has spaces or line breaks is not run-on: segmenting it again throws the
        // real letter gaps away and invents a second, gibberish reading.
        const runOn = inputText.replace(/\s+/g, "");
        if (!/\s/.test(inputText) && /^[.\-*\u00b7\u2022_\u2013\u2014]+$/.test(runOn) && runOn.length >= 6) {
            for (const bias of ["English", "Digits"]) {
                out.push({op: "UnMorse Decode", args: [10, "Best only", bias],
                    label: `UnMorse Decode (${bias} bias)`, family: "Morse"});
            }
        }
        return out;
    }

    function magicBaconVariants(inputText) {
        const compact = inputText.replace(/\s+/g, "");
        const translations = [];
        if (/^[01]+$/.test(compact) && compact.length >= 10) {
            translations.push("0/1");
        } else if (/^[ABab]+$/.test(compact) && compact.length >= 10) {
            translations.push("A/B");
        }
        // The prose-shaped translations carry their bits in presentation, so they are the only
        // ones a normal sentence can be a carrier for. Case needs an irregular pattern of
        // capitals, not just a capital at the start of the sentence; the word-initial table
        // needs a sentence long enough to hold two letters.
        const letters = (inputText.match(/[A-Za-z]/g) || []).length;
        if (letters >= 10) {
            const upper = (inputText.match(/[A-Z]/g) || []).length;
            const lower = (inputText.match(/[a-z]/g) || []).length;
            if (upper >= 3 && lower >= 3 && Math.min(upper, lower) / letters >= 0.15) translations.push("Case");
            const words = inputText.trim().split(/\s+/).filter(word => /^[A-Za-z]/.test(word));
            if (words.length >= 10) translations.push("A-M/N-Z first letter");
        }
        if (!translations.length) return [];
        const out = [];
        for (const alphabet of ["Standard (I=J and U=V)", "Complete"]) {
            for (const translation of translations) {
                for (const invert of [false, true]) {
                    // Standard / 0-1 / not inverted is the base pass's candidate.
                    if (alphabet === "Standard (I=J and U=V)" && translation === "0/1" && !invert) continue;
                    out.push({op: "Bacon Cipher Decode", args: [alphabet, translation, invert],
                        label: `Bacon Cipher Decode (${alphabet === "Complete" ? "Complete" : "Standard"}, ${translation}${invert ? ", inverted" : ""})`,
                        family: "Bacon"});
                }
            }
        }
        return out;
    }

    // A1Z26's delimiter is part of how the puzzle is written, not a cipher choice. The base
    // pass runs the default Space form, so a comma- or colon-separated message used to need the
    // depth-6 configuration sweep. The operation's six delimiters are its whole format space;
    // the deep pass tries the five the base candidate does not.
    const MAGIC_A1Z26_DELIMITERS = ["Comma", "Semi-colon", "Colon", "Line feed", "CRLF"];
    function magicA1Z26Variants(inputText) {
        if (!/[\s,;:]/.test(inputText)) return [];
        if (!/^[\s,;:0-9]+$/.test(inputText)) return [];
        if ((inputText.match(/[0-9]/g) || []).length < 2) return [];
        return MAGIC_A1Z26_DELIMITERS.map(delimiter => ({
            op: "A1Z26 Cipher Decode",
            args: [delimiter],
            label: `A1Z26 Cipher Decode (${delimiter})`,
            family: "A1Z26"
        }));
    }

    function magicTapVariants(inputText) {
        const compact = inputText.replace(/\s+/g, "");
        let format = "";
        if (/^\.+$/.test(compact)) format = "Dots";
        else if (/^[0-9]+$/.test(compact)) format = "Digits";
        if (!format) return [];
        // A tap letter is two counts; four groups is the shortest readable payload. In dots
        // form the counts are runs, in digits form they are single digits written in pairs.
        const groups = format === "Dots" ? inputText.trim().split(/\s+/).filter(Boolean) : (compact.match(/../g) || []);
        if (groups.length < 4) return [];
        const out = [];
        for (const [alphabet, name] of MAGIC_TAP_ALPHABETS) {
            for (const order of ["Row then Column (by default)", "Column then Row"]) {
                // The base pass already runs the default square, dots, row first.
                if (format === "Dots" && alphabet === MAGIC_TAP_ALPHABETS[0][0] && order === "Row then Column (by default)") continue;
                out.push({op: "Tap Code Decode", args: [alphabet, format, " ", order],
                    label: `Tap Code Decode (${format.toLowerCase()}, ${order === "Column then Row" ? "column first" : "row first"}, ${name})`,
                    family: "Tap"});
            }
        }
        return out;
    }

    /* A symbol cipher spells each letter as a fixed-width group over a tiny alphabet (Abaddon
     * uses three symbols). Typed puzzles mix lookalikes: a capital thorn for þ, a Greek mu for
     * the micro sign. NFKC folds the mu forms together and case folding folds the capitals, so
     * the alphabet the cipher was written with comes back. Only the symbol-fingerprint
     * candidates ask for this; every other operation still sees the user's exact bytes. */
    function magicFoldLookalikes(text) {
        return String(text == null ? "" : text).normalize("NFKC").toLowerCase();
    }

    // The shape, not a guess: four or more whitespace-separated groups, every group three
    // characters wide, exactly three distinct characters across the message, and at least one
    // of them a symbol rather than a letter or digit. Prose cannot pass that; a run of
    // three-letter words is separated by the symbol test.
    function magicSymbolFingerprint(inputText) {
        const folded = magicFoldLookalikes(inputText).trim();
        if (!folded) return null;
        const groups = folded.split(/\s+/);
        if (groups.length < 4) return null;
        if (groups.some(group => [...group].length !== 3)) return null;
        const chars = [...groups.join("")];
        const alphabet = [...new Set(chars)];
        if (alphabet.length !== 3) return null;
        if (!chars.some(ch => !/[\p{L}\p{N}]/u.test(ch))) return null;
        return {alphabet};
    }

    // Abaddon's table is fixed but its carrier is not: the three symbols stand for A/B/C in some
    // order the puzzle author chose. Six permutations is the whole search space, and the folded
    // input makes the lookalike spellings line up with it. The candidates carry `fold` so the
    // probe and the later bake apply the same normalization.
    function magicSymbolCipherVariants(inputText) {
        const fingerprint = magicSymbolFingerprint(inputText);
        if (!fingerprint) return [];
        const [a, b, c] = fingerprint.alphabet;
        const out = [];
        for (const order of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]) {
            const carrier = order.join("");
            out.push({
                op: "Abaddon Code Decode",
                args: [carrier],
                label: `Abaddon Code Decode (carrier ${carrier})`,
                family: "Symbol",
                fold: true
            });
        }
        return out;
    }

    function magicSymbolVariants(inputText) {
        return [
            ...magicMorseVariants(inputText),
            ...magicBaconVariants(inputText),
            ...magicA1Z26Variants(inputText),
            ...magicTapVariants(inputText)
        ];
    }

    /* Stage 2: the finite, shape-gated families that only run when the shallow pass is weak (or
     * at search depth 3 and above). It never re-runs a base candidate; the caller dedupes. */
    function magicDeepCandidates(inputBytes, carrier, key, fileInput, scope, includeSlow = true, includeStego = true, includeEncoders = true) {
        // The deep pass only widens the cipher sweep. A picture, a sound or a binary file is not
        // ciphertext and is left to its extractors, so there is nothing to add for them.
        if (carrier !== "text" && carrier !== "other") return [];
        if (fileInput && carrier !== "text") return [];
        const inputText = magicInputText(inputBytes);
        if (!inputText) return [];
        const loaded = loadedModuleSet();
        const allowed = candidate => {
            const meta = ops()[candidate.op];
            if (!meta || meta.flowControl) return false;
            if (magicSweepExcluded(candidate.op)) return false;
            if (!includeSlow && magicSkipped(candidate.op)) return false;
            if (!includeEncoders && magicOpClass(candidate.op, candidate.args) === "encode") return false;
            if (scope === "Core module only" && meta.module !== "Default") return false;
            if (scope === "Loaded modules only" && !loaded.has(meta.module)) return false;
            return true;
        };
        return [
            ...magicRotVariants(inputText),
            ...magicBaseEncodingVariants(inputText),
            ...magicTranspositionVariants(inputText),
            ...magicPolyalphabeticVariants(inputText, key),
            ...magicSymbolVariants(inputText),
            ...magicSymbolCipherVariants(inputText)
        ].map(normalizeLegacyCandidate).filter(Boolean).filter(allowed);
    }

    /* The search-depth slider is the user-facing control for how far a sweep goes. Older graphs
     * stored the three-value effort option, so those spellings migrate here rather than becoming
     * invalid: Auto was the weak-result trigger, Shallow only was the base pass, and Deep only
     * was the full deep stage. The new default, 5, always runs the deep families. */
    function magicSearchDepth(value) {
        if (value === "Shallow only") return 1;
        if (value === "Auto") return 2;
        if (value === "Deep only") return 5;
        const depth = Math.round(Number(value));
        return Number.isFinite(depth) ? clamp(depth, 1, 10) : 5;
    }

    // Operation arguments that carry a finite list of choices. A text or number argument has no
    // finite space Magic can claim to exhaust; these are the dropdowns, pickers and toggles.
    const MAGIC_CONFIG_TYPES = new Set(["option", "argSelector", "editableOption", "editableOptionShort", "populateOption"]);
    function magicConfigChoices(arg) {
        if (!arg) return null;
        if (arg.type === "boolean") {
            return [{value: false, label: "off"}, {value: true, label: "on"}];
        }
        if (!MAGIC_CONFIG_TYPES.has(arg.type) || !Array.isArray(arg.value)) return null;
        return arg.value.map(choice => {
            if (choice && typeof choice === "object") {
                return {value: choice.value ?? choice.name, label: choice.name ?? choice.value};
            }
            return {value: choice, label: choice};
        }).filter(choice => choice.value != null);
    }

    /* Stage 3: the exhaustive configuration pass. It is finite by construction: only arguments
     * with an explicit choice list are varied, every text or numeric argument keeps its default,
     * and the node's Key is handled by the ordinary keyed pass. At depth 10 every value of every
     * such argument is tried, and operations with at most 256 combinations are tried in every
     * combination. A larger space is covered one argument at a time instead of materialising its
     * full Cartesian product (SIGABA alone has more than 10^22 combinations). Lower depths 6–9
     * only sweep operations whose complete combination count fits 8/16/32/64 respectively. */
    const MAGIC_CONFIG_COMBO_CAP = 256;
    function magicConfigCandidates(depth, carrier, fileInput, scope, includeSlow, includeEncoders) {
        if (depth < 6) return [];
        // A binary carrier is an extractor problem, not a general operation-config problem; the
        // base pass already asks each applicable extractor with its own choices.
        if (carrier !== "text" && carrier !== "other") return [];
        if (fileInput && carrier !== "text") return [];
        const loaded = loadedModuleSet();
        const levelCap = depth >= 10 ? MAGIC_CONFIG_COMBO_CAP : (8 << Math.min(3, depth - 6));
        const out = [];
        for (const [name, meta] of Object.entries(ops())) {
            if (!meta || meta.flowControl) continue;
            if (magicSweepExcluded(name)) continue;
            if (!includeSlow && magicSkipped(name)) continue;
            if (scope === "Core module only" && meta.module !== "Default") continue;
            if (scope === "Loaded modules only" && !loaded.has(meta.module)) continue;
            if (!includeEncoders && magicOpClass(name) === "encode") continue;
            // Text stego operations are fair game on a text carrier; binary extractors are
            // handled by the carrier-gated base pass and have no useful configs here.
            if (meta.module === "CipherFlowStego" && meta.inputType !== "string") continue;
            const defaults = (meta.defaults || []).slice();
            const slots = [];
            for (let i = 0; i < (meta.args || []).length; i++) {
                // Direction defaults to Extract; a Magic candidate must never flip a stego
                // operation into its Hide direction and feed a carrier to the payload path.
                if (meta.args[i] && meta.args[i].name === "Direction") continue;
                const choices = magicConfigChoices(meta.args[i]);
                if (choices && choices.length > 1) slots.push({index: i, name: meta.args[i].name, choices});
            }
            if (!slots.length) continue;
            const combos = slots.reduce((count, slot) => count * slot.choices.length, 1);
            if (depth < 10 && combos > levelCap) continue;
            const add = (args, label) => out.push({op: name, args, label, family: "configs"});
            if (combos > levelCap) {
                // Every value of every dropdown/toggle, one at a time, with the rest at defaults.
                for (const slot of slots) {
                    for (const choice of slot.choices) {
                        const args = defaults.slice();
                        args[slot.index] = choice.value;
                        add(args, `${name} (${slot.name}: ${choice.label})`);
                    }
                }
                continue;
            }
            const walk = (slotIndex, args, changed) => {
                if (slotIndex === slots.length) {
                    add(args.slice(), changed.length ? `${name} (${changed.join(", ")})` : name);
                    return;
                }
                const slot = slots[slotIndex];
                for (const choice of slot.choices) {
                    const next = args.slice();
                    next[slot.index] = choice.value;
                    walk(slotIndex + 1, next, [...changed, `${slot.name}: ${choice.label}`]);
                }
            };
            walk(0, defaults, []);
        }
        return out;
    }

    function magicCandidateKey(candidate) {
        return `${candidate.op}\u0000${JSON.stringify(candidate.args || [])}\u0000${candidate.fold ? "fold" : ""}`;
    }

    // A deep candidate must never repeat a base one: the deep stage is extra work, not a second
    // helping of the same operations. Later families append their candidates through this filter.
    function magicDedupeCandidates(candidates, seen = new Set()) {
        const out = [];
        for (const candidate of candidates) {
            const key = magicCandidateKey(candidate);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(candidate);
        }
        return out;
    }

    // Probe rows from the two stages can name the same operation and arguments; keep the first
    // row so the final ranking sees one copy of each candidate, not a base result twice.
    function magicDedupeResults(results) {
        const seen = new Set();
        const out = [];
        for (const result of results) {
            const key = magicCandidateKey(result);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(result);
        }
        return out;
    }

    // A candidate has to read better than the input it came from to count as a find; anything
    // that only presents the same bytes another way scores at or below it.
    const MAGIC_MIN_GAIN = 2;
    // The bar at which the node stops saying "nothing looks convincing". A top finding that
    // clears it and actually reads turns the list into answers rather than guesses.
    const MAGIC_CONFIDENT_SCORE = 55;
    // How far a result from the keyed pass is lifted when a key was supplied. A key is a claim
    // about which cipher this is, so its results are preferred over unkeyed guesses of the same
    // quality — but the lift goes through the caps like every other prior, so it reorders close
    // results and can never make a scrambled one look like an answer.
    const MAGIC_KEYED_PRIOR = 10;

    /* The shallow pass is weak when it has nothing worth calling an answer: no rows, no row that
     * clears the Confirmed bar, a top row that does not read, or a top row that did not gain on
     * its input. A Likely row without a Confirmed one still escalates in Auto mode. */
    function magicRankIsWeak(rows) {
        if (!rows.length) return true;
        const top = rows[0];
        if (!top.reads || top.gain < MAGIC_MIN_GAIN) return true;
        return !rows.some(row => row.score >= MAGIC_CONFIDENT_SCORE
            && row.reads && row.solid && row.gain >= MAGIC_MIN_GAIN);
    }

    // Whether a probed row came from the keyed pass. The worker echoes the candidate's label, so
    // the label is the dependable mark even if a field is dropped on the way back.
    function magicResultIsKeyed(result) {
        return Boolean(result.keyed) || / \(key(?: \d+)?\)$/.test(String(result.label || ""));
    }

    // The input's own quality, measured the same way as a result. An input that is itself noise
    // (a message, markup) scores below zero there, and is treated as zero rather than handing
    // every candidate a free pass.
    function magicInputQuality(inputText) {
        // A binary carrier file is not a decoded message, so its baseline stays at zero even
        // though its header is a recognised file signature.
        if (magicBinaryFileKind(inputText)) return 0;
        const {score} = scoreMagicResult(inputText, "", "");
        return score > -400 ? score : 0;
    }

    /* An operation can refuse the input in its output instead of throwing, and then that refusal
     * comes back from the probe as a perfectly successful result: LS47 answers "Letter H is not
     * included in LS47", and Magic was offering it as a candidate. A complaint about the input is
     * never a decode of it, so it is dropped before scoring. The tests are about the whole line
     * and its shape — a complaint is short, opens with what is wrong and usually has no full
     * stop — so a real message that merely mentions a word such as "invalid" is kept. */
    const MAGIC_REFUSAL = [
        /^(?:error|exception)\b/i,
        /^(?:invalid|unsupported|malformed|truncated|unexpected|unknown|unrecognized|unrecognised|ambiguous|out of range)\b/i,
        // "Missing argument: Key" is a refusal; "missing pieces of the map are in the attic" is a
        // message, so only the message's technical vocabulary counts here.
        /^(?:missing|required) (?:argument|input|option|key|parameter|field|values?|data)\b/i,
        // PGP Decrypt returns this as output instead of throwing: "Enter the private key of
        // the recipie". It is an instruction for help, not a decoded message.
        /^(?:please )?enter\b.{0,40}\b(?:key|password|passphrase|address|IPv6|host|domain|URL)\b/i,
        /^incorrect (?:number|amount|length|size|type|format|value|key|input|output|hash|password|sample|argument|parameter|data|file|encoding|character|byte|packet|version|checksum|signature)s?\b/i,
        /^(?:the )?values?\b.{0,40}\bmust be (?:defined|set|specified|supplied|provided|numbers?|numeric|integers?|positive|negative|unique|valid|within)\b/i,
        /^not (?:a valid|valid|enough|supported)\b/i,
        /^not (?:a |an )?(?:valid |supported |recognized |recognised )?(?:handshake|ssh|tls|packet|data|file|format|certificate|image)\b/i,
        /^no (?:valid|matching|suitable|match)\b/i,
        /^triplet too large\b/i,
        /^input length is less than\b/i,
        // Binary decoders label their complaint: "XPRESS: truncated Huffman table".
        /^[A-Z][A-Z0-9 .+\/_-]{1,24}:\s/,
        // "Letter H is not included in LS47", and the same shape from other table ciphers.
        /\b(?:is|are) not (?:included|supported|allowed|recognised|recognized) in\b/i,
        /\b(?:is|are) not in (?:the )?(?:key|alphabet|table|pool)\b/i,
        /\bis not an? base\d+ (?:character|digit|value)\b/i,
        /\bdoes not (?:fit|match|correspond)\b/i,
        // dCode's table ciphers return this as data rather than throwing: "Char 'l' at position
        // 6 not in alphabet". At depth 10, every config is probed, so an uncatalogued complaint
        // must not become a finding. CyberChef likewise writes an OperationError's message into
        // the dish as ordinary string output, so "Value 0110 is not in the encoding scheme" and
        // "The all-zero group char cannot appear in the alphabet" arrive with no error flag.
        /^(?:char(?:acter)?|value|symbol|digit|byte|letter)\b.*\bnot in\b/i,
        /\bnot in (?:the )?alphabet\b/i,
        /\bcannot appear in (?:the )?alphabet\b/i,
        /\b(?:the )?(?:key|alphabet|input|ciphertext|plaintext|password|word|text) must (?:be|contain|consist|have)\b/i,
        /^(?:the )?(?:file|data|input|output) (?:is|was) (?:truncated|corrupt|corrupted|invalid|malformed|unsupported)\b/i
    ];

    function magicIsRefusal(text) {
        const line = String(text || "").trim();
        // A refusal is a line or two, not a document: anything long enough to be a message is
        // left to the scorer even if it contains one of these phrases.
        if (!line || line.length > 200) return false;
        if (MAGIC_REFUSAL.some(pattern => pattern.test(line))) return true;
        // "Cannot decode that" is a refusal; "Cannot wait to see you." is a message.
        return /^(?:cannot|can ?not|unable to)\b/i.test(line) && !/[.!?]$/.test(line);
    }

    // A stego extractor has already checked its own container before it returns anything, so a
    // recovered row with a real word or a recognisable shape is an answer even when the carrier
    // itself reads like English and makes the row's gain negative. Rows with neither are noise
    // from the wrong key or the wrong tool and stay in the ordinary score order.
    function magicStegoFinding(row) {
        return Boolean(row && row.stego && row.solid);
    }

    /* Bacon's Case table hides its message in the capitalisation of a cover that already reads
     * as English. Such a decode cannot gain on its carrier — the cover is the better prose — so
     * gain is the wrong test: the recovered words are the evidence. It leads the list like a
     * stego payload, but only when the message itself reads, so a short accidental word from an
     * ordinary sentence cannot be presented as an answer. */
    function magicResultIsCarrier(result) {
        if (result.op !== "Bacon Cipher Decode") return false;
        return Array.isArray(result.args) && result.args[1] === "Case";
    }
    function magicCarrierFinding(row) {
        return Boolean(row && row.carrier && row.solid && row.reads);
    }

    /* The confidence tiers. They are assigned after the score and its priors, so a keyed or
     * structural decode can reach Confirmed on evidence other than a high raw score. A row with
     * no tier is not worth listing at all: it is either a scramble, a description of the input,
     * or a runner-up too weak to be interesting. Runners-up is the plural label the card uses. */
    const MAGIC_TIER_ORDER = ["Confirmed", "Likely", "Possible", "Runners-up"];
    function magicTierIndex(tier) {
        const at = MAGIC_TIER_ORDER.indexOf(tier);
        return at < 0 ? MAGIC_TIER_ORDER.length : at;
    }
    function magicTier(row) {
        if (!row) return "";
        const gain = Number(row.gain) || 0;
        // A validated stego extraction, or a message carried in a cover that already reads, is
        // an answer on the decoder's own evidence.
        if (magicStegoFinding(row) || magicCarrierFinding(row)) return "Confirmed";
        // Reports and encoders describe or restate the input; they can fill a runner-up slot but
        // never claim an answer. The operation's own prior already marks its reports negative.
        if (row.reportOnly) return "";
        const runnerUp = row.score >= 30 && gain >= MAGIC_MIN_GAIN && row.preview.length >= 10;
        if (magicOpClass(row.op) === "encode") return runnerUp ? "Runners-up" : "";
        const goodGain = gain >= MAGIC_MIN_GAIN;
        if (row.structural && goodGain && row.solid) return "Confirmed";
        if (row.recoveredKey && row.reads && row.score >= MAGIC_CONFIDENT_SCORE && goodGain) return "Confirmed";
        if (row.reads && row.score >= 70 && gain >= 6 && (row.knownWords >= 2 || row.scriptFinding)) return "Confirmed";
        // A signature is input-side evidence, so its decode does not need the word ratio a
        // generic guess does. Without this a correct `SOS` has no tier (3-character previews
        // cannot be runners-up) and is cut from the list by ROT noise below it.
        if (row.signature && row.solid) return "Likely";
        if (row.reads && ((row.score >= MAGIC_CONFIDENT_SCORE && goodGain) || (row.scriptFinding && gain >= 4))) return "Likely";
        if (row.reads && goodGain) return "Possible";
        if (row.solid && row.structural) return "Possible";
        return runnerUp ? "Runners-up" : "";
    }

    /* The learned reranker ------------------------------------------------------
     * A small linear policy over the scorer's own features. It is absent by default: when
     * `global.CipherFlowMagicModel` is not installed, magicModelDelta returns 0 and every score,
     * note and row order is exactly what it was before the model existed. The runtime only
     * nudges the score; the caps, priors and tiers still decide what can become a finding. */
    const MAGIC_MODEL_MAX_DELTA = 8;
    const MAGIC_MODEL_FEATURES = [
        "baseScore", "gain", "inputQuality", "readable", "monogram", "bigram", "words", "shape",
        "structure", "scriptCoherence", "entropy", "knownWords", "knownRatio", "tokens", "reads",
        "structural", "scriptFinding", "shortReading", "isDecode", "opPrior", "keyed", "recovered",
        "stego", "expansion", "knownRatioDecode", "structuralDecode", "wordsDecode", "lettersRatio",
        "digitsRatio", "spacesRatio"
    ];

    // One number per MAGIC_MODEL_FEATURES name, in that order. Missing features read as zero so
    // a rejected or cached score without a bag cannot throw; the delta function rejects those.
    function magicModelVector(scored, context = {}) {
        const f = (scored && scored.features) || {};
        const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
        const total = Math.max(1, num(f.total));
        const isDecode = context.opClass === "decode" ? 1 : 0;
        const knownRatio = num(f.knownRatio);
        const expansion = Math.max(1, num(f.expansion, 1));
        return [
            num(scored && scored.score) / 100,
            num(context.gain) / 100,
            num(context.inputQuality) / 100,
            num(f.readable),
            num(f.monogram),
            num(f.bigram),
            num(f.words),
            num(f.shape),
            num(f.structure),
            num(f.scriptCoherence),
            num(f.entropy) / 8,
            num(f.knownWords) / 10,
            knownRatio,
            num(f.tokens) / 20,
            f.reads ? 1 : 0,
            f.structural ? 1 : 0,
            f.scriptFinding ? 1 : 0,
            f.shortReading ? 1 : 0,
            isDecode,
            num(context.opPrior) / 20,
            context.keyed ? 1 : 0,
            context.recovered ? 1 : 0,
            context.stego ? 1 : 0,
            Math.min(2, Math.max(0, Math.log2(expansion))) / 2,
            knownRatio * isDecode,
            (f.structural ? 1 : 0) * isDecode,
            num(f.words) * isDecode,
            num(f.letters) / total,
            num(f.digits) / total,
            num(f.spaces) / total
        ];
    }

    // The model's contribution to one row's score, clamped to a nudge. A missing, malformed or
    // mismatched model is not an error: it simply contributes nothing.
    function magicModelDelta(scored, context = {}) {
        const model = global.CipherFlowMagicModel;
        if (!scored || !scored.features || !model || model.version !== 1) return 0;
        const features = model.features;
        if (!Array.isArray(features) || features.length !== MAGIC_MODEL_FEATURES.length
            || features.some((name, i) => name !== MAGIC_MODEL_FEATURES[i])) return 0;
        const {weights, mean, scale} = model;
        if (!Array.isArray(weights) || weights.length !== MAGIC_MODEL_FEATURES.length) return 0;
        if (!Array.isArray(mean) || mean.length !== MAGIC_MODEL_FEATURES.length) return 0;
        if (!Array.isArray(scale) || scale.length !== MAGIC_MODEL_FEATURES.length) return 0;
        const outputScale = Number(model.outputScale);
        if (!Number.isFinite(outputScale) || outputScale === 0) return 0;
        const vector = magicModelVector(scored, context);
        let dot = Number(model.bias) || 0;
        for (let i = 0; i < vector.length; i++) {
            const unit = Number(scale[i]);
            const standardized = clamp((vector[i] - (Number(mean[i]) || 0)) / (unit || 1), -4, 4);
            dot += standardized * (Number(weights[i]) || 0);
        }
        const delta = clamp(dot * outputScale, -MAGIC_MODEL_MAX_DELTA, MAGIC_MODEL_MAX_DELTA);
        return Math.round(delta * 10) / 10;
    }

    /* Input-side features for the cipher-family classifier. Unlike magicModelVector, which
     * describes a decoded candidate, these describe the ciphertext itself: hashed character
     * n-grams plus the summary statistics dCode's identifier documents (length, character mix,
     * entropy, index of coincidence). Training and the page share this exact function, so the
     * two cannot drift. */
    const MAGIC_IDENTIFY_BUCKETS = 256;
    function magicIdentifyFeatures(text, buckets = MAGIC_IDENTIFY_BUCKETS) {
        const size = Math.max(1, Math.floor(buckets));
        const value = String(text == null ? "" : text).slice(0, 4000);
        const lower = value.toLowerCase();
        const vector = new Float64Array(size + 8);
        let grams = 0;
        for (let n = 1; n <= 3; n++) {
            for (let i = 0; i + n <= lower.length; i++) {
                let hash = 2166136261;
                for (let j = 0; j < n; j++) {
                    hash ^= lower.charCodeAt(i + j);
                    hash = Math.imul(hash, 16777619);
                }
                vector[(hash >>> 0) % size] += 1;
                grams++;
            }
        }
        if (grams) {
            for (let i = 0; i < size; i++) vector[i] /= grams;
        }
        const length = value.length;
        const divisor = Math.max(1, length);
        let letters = 0;
        let digits = 0;
        let spaces = 0;
        let punctuation = 0;
        const unique = new Set();
        const letterCounts = new Map();
        for (const ch of value) {
            unique.add(ch);
            if (/\s/.test(ch)) spaces++;
            else if (/[0-9]/.test(ch)) digits++;
            else if (/\p{L}/u.test(ch)) {
                letters++;
                const key = ch.toLowerCase();
                letterCounts.set(key, (letterCounts.get(key) || 0) + 1);
            } else punctuation++;
        }
        const letterTotal = [...letterCounts.values()].reduce((sum, n) => sum + n, 0);
        let coincidence = 0;
        if (letterTotal > 1) {
            for (const n of letterCounts.values()) coincidence += n * (n - 1);
            coincidence /= letterTotal * (letterTotal - 1);
        }
        vector[size] = Math.log2(1 + length) / 12;
        vector[size + 1] = letters / divisor;
        vector[size + 2] = digits / divisor;
        vector[size + 3] = punctuation / divisor;
        vector[size + 4] = spaces / divisor;
        vector[size + 5] = shannonEntropy(value) / 8;
        vector[size + 6] = coincidence;
        vector[size + 7] = unique.size / divisor;
        return vector;
    }

    const MAGIC_IDENTIFY_FAMILIES = [
        "rot", "encoding", "polyalphabetic", "transposition", "morse",
        "bacon", "tap", "document", "classical", "symbol", "none"
    ];

    // A fingerprint is evidence about the input, not a lucky score. A correct short decode
    // (`SOS`, `HELLO`) is clamped to 20 by the short cap, which would leave a hint naming a
    // family whose rows are all hidden below the ROT noise. Signature family decoders that
    // decode to fewer than eight characters are lifted to this floor instead.
    const MAGIC_SIGNATURE_FLOOR = 55;

    // Keep these groups in step with familyFor in dev/magic-corpus.mjs. The corpus uses the
    // same mapping to put a case's own family first, so a drift here would rank the right
    // family below the classifier's guess.
    function magicFamilyFor(opName) {
        const op = String(opName || "");
        if (/rot|caesar|atbash/i.test(op)) return "rot";
        if (/base(64|32|85|58|62)|hex|decimal|binary|octal|url|entity|quoted|punycode|charcode/i.test(op)) return "encoding";
        if (/vigen|beaufort|porta|gronsfeld|affine|enigma|playfair|hill|polybius|trifid|fractionated/i.test(op)) return "polyalphabetic";
        if (/rail|route|scytale|columnar|transposition|cipher box/i.test(op)) return "transposition";
        if (/morse/i.test(op)) return "morse";
        if (/bacon/i.test(op)) return "bacon";
        if (/tap code/i.test(op)) return "tap";
        if (/abaddon|backslash code/i.test(op)) return "symbol";
        if (/json|pem|jwt|xml|html|url|uri|asn|bson|cbor|protobuf|exif|metadata|document/i.test(op)) return "document";
        return "classical";
    }

    /* High-precision structural signatures for the families where a shape in the input beats
     * the classifier. These never consult the model: a match is evidence in the text itself.
     * Returns one entry per matching family; two matches mean the caller must not guess. */
    function magicIdentifySignatures(text) {
        const value = String(text == null ? "" : text).trim();
        if (!value) return [];
        const found = [];
        if (magicLooksLikeBase64(value)) found.push({family: "encoding", kind: "base64", confidence: 1});
        if (magicLooksLikeHex(value)) found.push({family: "encoding", kind: "hex", confidence: 1});
        if (magicLooksLikeBinary(value)) found.push({family: "encoding", kind: "binary", confidence: 1});
        if (magicLooksLikeUrlEncoded(value)) found.push({family: "encoding", kind: "url", confidence: 1});
        if (magicLooksLikeMorse(value)) found.push({family: "morse", kind: "morse", confidence: 1});
        if (magicLooksLikeBacon(value)) found.push({family: "bacon", kind: "bacon", confidence: 1});
        if (magicLooksLikeTap(value)) found.push({family: "tap", kind: "tap", confidence: 1});
        if (magicSymbolFingerprint(value)) found.push({family: "symbol", kind: "symbol-groups", confidence: 1});
        return found;
    }

    // Shared printability gate for every byte-oriented signature (Base64, hex, binary): a
    // decode that is not mostly text is another encoding, not a hidden message.
    function magicSignatureText(bytes) {
        let decoded;
        try {
            decoded = new TextDecoder("utf-8", {fatal: false}).decode(bytes);
        } catch {
            return null;
        }
        const chars = [...decoded];
        if (chars.length < 4) return null;
        let printable = 0;
        let letters = 0;
        for (const ch of chars) {
            const code = ch.codePointAt(0);
            if (code === 9 || code === 10 || code === 13) printable++;
            else if (code >= 0x20 && code !== 0x7f && code !== 0xfffd && !(code >= 0x80 && code <= 0x9f)) printable++;
            if (/\p{L}/u.test(ch)) letters++;
        }
        if (!letters) return null;
        return printable / chars.length >= 0.85 ? decoded : null;
    }

    // atob accepts the standard alphabet only, so URL-safe input is translated first.
    function magicLooksLikeBase64(value) {
        const compact = value.replace(/\s+/g, "");
        const standard = /^[A-Za-z0-9+/]+={0,2}$/.test(compact);
        const urlSafe = /^[A-Za-z0-9_-]+={0,2}$/.test(compact);
        if (!standard && !urlSafe) return false;
        if (compact.length % 4 !== 0) return false;
        const padded = compact.endsWith("=");
        if (compact.length < (padded ? 8 : 16)) return false;
        try {
            const body = compact.replace(/-/g, "+").replace(/_/g, "/");
            const bytes = Uint8Array.from(atob(body), ch => ch.charCodeAt(0));
            return magicSignatureText(bytes) !== null;
        } catch {
            return false;
        }
    }

    function magicLooksLikeHex(value) {
        const compact = value.replace(/\s+/g, "");
        if (compact.length < 16 || compact.length % 2 !== 0) return false;
        if (!/^[0-9a-fA-F]+$/.test(compact)) return false;
        const bytes = new Uint8Array(compact.length / 2);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(compact.slice(i * 2, i * 2 + 2), 16);
        return magicSignatureText(bytes) !== null;
    }

    function magicLooksLikeBinary(value) {
        const compact = value.replace(/\s+/g, "");
        if (compact.length < 16 || compact.length % 8 !== 0 || !/^[01]+$/.test(compact)) return false;
        const bytes = new Uint8Array(compact.length / 8);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(compact.slice(i * 8, i * 8 + 8), 2);
        return magicSignatureText(bytes) !== null;
    }

    function magicLooksLikeUrlEncoded(value) {
        const encoded = value.match(/%[0-9a-fA-F]{2}/g) || [];
        if (encoded.length < 4) return false;
        try {
            return decodeURIComponent(value) !== value;
        } catch {
            return false;
        }
    }

    function magicLooksLikeMorse(value) {
        // Typed Morse often arrives with typographic dots and dashes, so map them before the
        // alphabet check instead of refusing the message on a font detail.
        const morse = value.replace(/[·•]/g, ".").replace(/[—–]/g, "-");
        if (!/^[.\-\s/|]+$/.test(morse)) return false;
        const groups = morse.split(/[\s/|]+/).filter(Boolean);
        if (groups.length < 3) return false;
        const symbols = morse.replace(/[^.\-]/g, "");
        if (symbols.length < 5) return false;
        return symbols.includes(".") && symbols.includes("-");
    }

    function magicLooksLikeBacon(value) {
        const compact = value.replace(/\s+/g, "").toUpperCase();
        if (compact.length < 40 || compact.length % 5 !== 0 || !/^[AB]+$/.test(compact)) return false;
        for (let i = 0; i < compact.length; i += 5) {
            let code = 0;
            for (let j = 0; j < 5; j++) code = code * 2 + (compact[i + j] === "B" ? 1 : 0);
            // 26-31 have no letter in the standard 26-letter alphabet.
            if (code > 25) return false;
        }
        return true;
    }

    function magicLooksLikeTap(value) {
        const tokens = value.split(/[\s,;|/\-]+/).filter(Boolean);
        if (tokens.length < 6) return false;
        return tokens.every(token => /^[1-5]{2}$/.test(token));
    }

    // The model is generated and optional. A missing, malformed or mismatched model is not an
    // error; the caller simply gets no identification and Magic behaves exactly as it did.
    function magicIdentify(inputText) {
        // A structural signature is evidence in the text itself, so it needs no model and
        // outranks the classifier. Two matches are ambiguous: return nothing rather than
        // pick one. Model-only results are a silent prior for the ranker, never a hint.
        const signatures = magicIdentifySignatures(inputText);
        if (signatures.length > 1) return null;
        if (signatures.length === 1) {
            const {family, kind, confidence} = signatures[0];
            return {family, confidence, scores: {[family]: confidence}, source: "signature", signature: kind};
        }
        const model = globalThis.CipherFlowMagicIdentifier;
        if (!model || model.version !== 1) return null;
        const buckets = Number(model.buckets);
        const hidden = Number(model.hidden);
        const families = model.families;
        if (buckets !== 256 || !Number.isInteger(hidden) || hidden <= 0) return null;
        if (!Array.isArray(families) || !families.length) return null;
        const width = buckets + 8;
        const classes = families.length;
        const {mean, scale, w1, b1, w2, b2} = model;
        if (!Array.isArray(mean) || mean.length !== width) return null;
        if (!Array.isArray(scale) || scale.length !== width) return null;
        if (!Array.isArray(w1) || w1.length !== width * hidden) return null;
        if (!Array.isArray(b1) || b1.length !== hidden) return null;
        if (!Array.isArray(w2) || w2.length !== hidden * classes) return null;
        if (!Array.isArray(b2) || b2.length !== classes) return null;
        const x = magicIdentifyFeatures(inputText, buckets);
        const z = new Float64Array(width);
        for (let i = 0; i < width; i++) {
            const center = Number(mean[i]);
            const unit = Number(scale[i]);
            z[i] = clamp((x[i] - (Number.isFinite(center) ? center : 0)) / (unit || 1), -4, 4);
        }
        const h = new Float64Array(hidden);
        for (let k = 0; k < hidden; k++) {
            let sum = Number(b1[k]) || 0;
            for (let i = 0; i < width; i++) sum += z[i] * (Number(w1[i * hidden + k]) || 0);
            h[k] = Math.tanh(sum);
        }
        const logits = new Float64Array(classes);
        let max = -Infinity;
        for (let c = 0; c < classes; c++) {
            let sum = Number(b2[c]) || 0;
            for (let k = 0; k < hidden; k++) sum += h[k] * (Number(w2[k * classes + c]) || 0);
            logits[c] = sum;
            if (sum > max) max = sum;
        }
        const probs = new Float64Array(classes);
        let total = 0;
        for (let c = 0; c < classes; c++) {
            probs[c] = Math.exp(logits[c] - max);
            total += probs[c];
        }
        const scores = {};
        let family = families[0];
        let confidence = -1;
        for (let c = 0; c < classes; c++) {
            const probability = total ? probs[c] / total : 0;
            scores[families[c]] = probability;
            if (probability > confidence) {
                confidence = probability;
                family = families[c];
            }
        }
        return {family, confidence, scores, source: "model"};
    }

    function magicFamilyPrior(opName, identification) {
        if (!identification) return 0;
        const family = identification.family;
        if (!MAGIC_IDENTIFY_FAMILIES.includes(family) || family === "none") return 0;
        const confidence = Number(identification.confidence);
        if (!Number.isFinite(confidence) || confidence < 0.5) return 0;
        if (magicFamilyFor(opName) !== family) return 0;
        return Math.min(4, Math.round(4 * confidence));
    }


    /* ---------------------------------------------------------------- Binwalk
     * A fast signature scan in the spirit of binwalk: walk the file once and note every
     * known file magic at the offset where it starts. The scan is bounded to the first
     * 8 MB and 100 findings so a large carrier cannot freeze the page. It is shared by
     * the Simple file inspector's Binwalk button and Magic's file sweeps.
     */
    const BINWALK_MAX_BYTES = 8 * 1024 * 1024;
    const BINWALK_MAX_FINDINGS = 100;
    const BINWALK_SIGNATURES = [
        {name: "PNG image", ext: "png", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]},
        {name: "JPEG image", ext: "jpg", magic: [0xff, 0xd8, 0xff]},
        {name: "GIF image", ext: "gif", magic: "GIF8"},
        {name: "TIFF image (little-endian)", ext: "tif", magic: [0x49, 0x49, 0x2a, 0x00]},
        {name: "TIFF image (big-endian)", ext: "tif", magic: [0x4d, 0x4d, 0x00, 0x2a]},
        {name: "Photoshop document", ext: "psd", magic: "8BPS"},
        {name: "RIFF AVI video", ext: "avi", magic: "RIFF", check: (bytes, at, limit) => binwalkAscii(bytes, at + 8, "AVI ", limit)},
        {name: "RIFF WAV audio", ext: "wav", magic: "RIFF", check: (bytes, at, limit) => binwalkAscii(bytes, at + 8, "WAVE", limit)},
        {name: "RIFF WebP image", ext: "webp", magic: "RIFF", check: (bytes, at, limit) => binwalkAscii(bytes, at + 8, "WEBP", limit)},
        {name: "MP4/MOV video", ext: "mp4", magic: "ftyp", adjust: -4, check: (bytes, at) => at >= 4},
        {name: "Matroska/WebM video", ext: "webm", magic: [0x1a, 0x45, 0xdf, 0xa3]},
        {name: "FLV video", ext: "flv", magic: "FLV\x01"},
        {name: "FLAC audio", ext: "flac", magic: "fLaC"},
        {name: "Ogg audio", ext: "ogg", magic: "OggS"},
        {name: "MP3 audio (ID3)", ext: "mp3", magic: "ID3", check: (bytes, at) => at + 5 < bytes.length && bytes[at + 3] >= 2 && bytes[at + 3] <= 4 && bytes[at + 4] !== 0xff && bytes[at + 5] !== 0xff},
        {name: "MIDI audio", ext: "mid", magic: "MThd"},
        {name: "PDF document", ext: "pdf", magic: "%PDF-"},
        {name: "Zip archive", ext: "zip", magic: [0x50, 0x4b, 0x03, 0x04]},
        {name: "Zip archive (empty)", ext: "zip", magic: [0x50, 0x4b, 0x05, 0x06]},
        {name: "Zip archive (spanned)", ext: "zip", magic: [0x50, 0x4b, 0x07, 0x08]},
        {name: "Gzip archive", ext: "gz", magic: [0x1f, 0x8b, 0x08]},
        {name: "Bzip2 archive", ext: "bz2", magic: "BZh", check: (bytes, at) => bytes[at + 3] >= 0x31 && bytes[at + 3] <= 0x39},
        {name: "XZ archive", ext: "xz", magic: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]},
        {name: "7-Zip archive", ext: "7z", magic: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]},
        {name: "RAR archive", ext: "rar", magic: "Rar!\x1a\x07"},
        {name: "Zstandard archive", ext: "zst", magic: [0x28, 0xb5, 0x2f, 0xfd]},
        {name: "LZ4 frame", ext: "lz4", magic: [0x04, 0x22, 0x4d, 0x18]},
        {name: "LZIP archive", ext: "lz", magic: "LZIP"},
        {name: "Tar archive", ext: "tar", magic: "ustar", adjust: -257, check: (bytes, at) => at >= 257},
        {name: "AR archive", ext: "a", magic: "!<arch>\n"},
        {name: "RPM package", ext: "rpm", magic: [0xed, 0xab, 0xee, 0xdb]},
        {name: "SQLite database", ext: "sqlite", magic: "SQLite format 3\0"},
        {name: "OLE2 compound document", ext: "ole", magic: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]},
        {name: "ELF executable", ext: "elf", magic: [0x7f, 0x45, 0x4c, 0x46]},
        {name: "Java class", ext: "class", magic: [0xca, 0xfe, 0xba, 0xbe]},
        {name: "WebAssembly module", ext: "wasm", magic: [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]},
        {name: "RTF document", ext: "rtf", magic: "{\\rtf"},
        {name: "PCAP capture", ext: "pcap", magic: [0xd4, 0xc3, 0xb2, 0xa1]},
        {name: "PCAP capture (big-endian)", ext: "pcap", magic: [0xa1, 0xb2, 0xc3, 0xd4]},
        {name: "PCAP-NG capture", ext: "pcapng", magic: [0x0a, 0x0d, 0x0d, 0x0a]}
    ];
    let binwalkBuckets = null;

    function binwalkAscii(bytes, at, text, limit) {
        if (at < 0 || at + text.length > limit) return false;
        for (let i = 0; i < text.length; i++) {
            if (bytes[at + i] !== text.charCodeAt(i)) return false;
        }
        return true;
    }

    function binwalkFormatFindings(findings) {
        return findings.map(item => `0x${item.offset.toString(16).toUpperCase().padStart(8, "0")}  ${item.name}`).join("\n");
    }

    function binwalkInputBytes(input) {
        return input instanceof Uint8Array
            ? input
            : input instanceof ArrayBuffer
                ? new Uint8Array(input)
                : ArrayBuffer.isView(input)
                    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
                    : new Uint8Array(0);
    }

    function binwalkScan(input) {
        const bytes = binwalkInputBytes(input);
        if (!binwalkBuckets) {
            binwalkBuckets = new Map();
            for (const sig of BINWALK_SIGNATURES) {
                const magic = typeof sig.magic === "string"
                    ? Array.from(sig.magic, ch => ch.charCodeAt(0) & 0xff)
                    : sig.magic;
                sig.bytes = magic;
                let bucket = binwalkBuckets.get(magic[0]);
                if (!bucket) binwalkBuckets.set(magic[0], bucket = []);
                bucket.push(sig);
            }
        }
        const limit = Math.min(bytes.length, BINWALK_MAX_BYTES);
        const findings = [];
        const seen = new Set();
        let stopped = false;
        for (let i = 0; i < limit && !stopped; i++) {
            const bucket = binwalkBuckets.get(bytes[i]);
            if (!bucket) continue;
            for (const sig of bucket) {
                const pat = sig.bytes;
                if (i + pat.length > limit) continue;
                let match = true;
                for (let k = 1; k < pat.length; k++) {
                    if (bytes[i + k] !== pat[k]) { match = false; break; }
                }
                if (!match) continue;
                if (sig.check && !sig.check(bytes, i, limit)) continue;
                const offset = i + (sig.adjust || 0);
                if (offset < 0) continue;
                const key = `${offset}:${sig.name}`;
                if (seen.has(key)) continue;
                seen.add(key);
                findings.push({offset, name: sig.name, ext: sig.ext || "bin"});
                if (findings.length >= BINWALK_MAX_FINDINGS) { stopped = true; break; }
            }
        }
        findings.sort((a, b) => a.offset - b.offset || a.name.localeCompare(b.name));
        return {
            findings,
            report: binwalkFormatFindings(findings),
            truncated: bytes.length > limit,
            stopped,
            scanned: limit,
            total: bytes.length
        };
    }

    // Exact end of a PNG or ZIP block when its structure gives one; other signatures fall
    // back to the next finding (or end of file) when they are carved for download.
    function binwalkPngEnd(bytes, offset) {
        let pos = offset + 8;
        while (pos + 12 <= bytes.length) {
            const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
            if (len > bytes.length - pos - 12) return -1;
            const end = pos + 12 + len;
            if (bytes[pos + 4] === 0x49 && bytes[pos + 5] === 0x45 && bytes[pos + 6] === 0x4e && bytes[pos + 7] === 0x44) return end;
            pos = end;
        }
        return -1;
    }

    function binwalkZipEnd(bytes, offset) {
        for (let i = offset; i + 22 <= bytes.length; i++) {
            if (bytes[i] !== 0x50 || bytes[i + 1] !== 0x4b || bytes[i + 2] !== 0x05 || bytes[i + 3] !== 0x06) continue;
            const comment = bytes[i + 20] | (bytes[i + 21] << 8);
            const end = i + 22 + comment;
            if (end <= bytes.length) return end;
        }
        return -1;
    }

    function binwalkFormatEnd(bytes, item) {
        if (item.name === "PNG image") return binwalkPngEnd(bytes, item.offset);
        if (String(item.name).startsWith("Zip archive")) return binwalkZipEnd(bytes, item.offset);
        return -1;
    }

    // Carve the embedded findings into named files ready for download. Offset 0 is the
    // carrier itself and is left out. The next finding ends the previous file unless the
    // format has a known end; signatures inside a carved file (inner ZIP headers, a PNG
    // stored in a ZIP) are not offered again as separate files.
    function binwalkCarve(input, findings) {
        const bytes = binwalkInputBytes(input);
        const list = Array.isArray(findings) ? findings : binwalkScan(bytes).findings;
        const embedded = list
            .filter(item => item && item.offset > 0)
            .slice()
            .sort((a, b) => a.offset - b.offset || String(a.name).localeCompare(String(b.name)));
        const files = [];
        const ranges = [];
        for (const item of embedded) {
            if (ranges.some(range => item.offset > range.start && item.offset < range.end)) continue;
            let end = binwalkFormatEnd(bytes, item);
            if (!(end > item.offset)) {
                end = bytes.length;
                for (const other of embedded) {
                    if (other.offset > item.offset) { end = Math.min(end, other.offset); break; }
                }
            }
            end = Math.min(end, bytes.length);
            if (end <= item.offset) continue;
            const ext = item.ext || "bin";
            const name = `binwalk-0x${item.offset.toString(16).toUpperCase().padStart(8, "0")}.${ext}`;
            files.push({
                name,
                filename: name,
                signature: item.name,
                offset: item.offset,
                ext,
                size: end - item.offset,
                bytes: bytes.slice(item.offset, end)
            });
            ranges.push({start: item.offset, end});
        }
        return files;
    }

    function rankMagicResults(results, inputText, limit = Infinity, memo = null, includeEncoders = true, identification = null) {
        const baseline = magicInputQuality(inputText);
        const best = new Map();
        const scanRows = [];
        for (const result of results) {
            if (!result.ok || !result.text) continue;
            if (result.op === "Binwalk") {
                // The embedded-signature report describes the file; it is never scored as a
                // decode and is placed after the best finding so it cannot steal the answer.
                const text = String(result.text);
                const row = {
                    op: "Binwalk", label: "Binwalk", keyed: false, recoveredKey: false,
                    stego: false, carrier: false, args: [], fold: false, score: 30, gain: 0,
                    features: {}, matchKey: `binwalk\u0000${text}`, modelDelta: 0,
                    notes: ["signature scan"], solid: false, signature: false, reportOnly: false,
                    structural: false, scriptFinding: false, reads: false, knownWords: 0, ms: 0,
                    preview: text.replace(/\r/g, "").slice(0, MAGIC_PREVIEW_CHARS)
                };
                row.tier = "Runners-up";
                scanRows.push(row);
                continue;
            }
            // When encoders are turned off, a stale encoder row cannot slip past the
            // candidate filter if one is echoed back anyway.
            if (!includeEncoders && magicOpClass(result.op, result.args) === "encode") continue;
            const text = String(result.text);
            // An operation can succeed and still return nothing. An empty string is skipped
            // above, but a lone newline from a header stripper, a run of spaces or a string of
            // zero-width characters would otherwise become a row with a blank preview. If the
            // text has nothing visible in it, there is no result to show.
            if (!text.replace(/[\s\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "")) continue;
            // The operation refused the input; whatever it said about that is not a decode.
            if (magicIsRefusal(text)) continue;
            // A stego decoder that succeeded has already checked its own header, length or
            // checksum. Its payload can be a picture or a run of bytes, so it is kept even when
            // the text scorer finds nothing to like; the row can still be clicked for the bytes.
            const stego = ops()[result.op]?.module === "CipherFlowStego";
            const carrier = magicResultIsCarrier(result);
            // WavSteg's zero-byte scan and similar recoveries stop at a length the carrier does
            // not store, so the payload is followed by the carrier's unused bits. Score and
            // preview the readable opening, but keep the full bytes for the row's output.
            let scoring = text;
            if (stego && !magicBinaryFileKind(text)) {
                const cut = text.search(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
                if (cut > 0) scoring = text.slice(0, cut);
            }
            // A live card re-ranks the whole pool several times a second. A row's score depends
            // only on its own text, so the sweep can cache it and make later paints cheap;
            // without this the repaints compete with the workers for the main thread.
            let scored = memo ? memo.get(result) : null;
            if (!scored) {
                scored = scoreMagicResult(scoring, inputText, result.op, result.args);
                if (memo) memo.set(result, scored);
            }
            if (scored.score <= -400 && !stego) continue;
            const {knownWords, structural, reads, scriptFinding} = scored;
            const capText = scored.scoringText || text;
            const capTokens = (capText.match(scriptFinding ? MAGIC_UNICODE_WORD : MAGIC_WORD) || []).length;
            // Notes are added to below when a prior applies; the cached copy must not collect
            // the same line again on the next paint.
            const notes = scored.notes.slice();
            // One nudge per operation, then the same caps. A negative prior scales the score
            // down; a positive one adds points. Neither can lift a capped result above its
            // ceiling.
            const opPrior = magicOpPriorFor(result.op, result.args);
            // Only the report penalty marks an operation as a report. Ordinary negative priors
            // (ROT47, Affine) lower a row's score but must still be allowed to become a finding
            // when the decode genuinely reads.
            const reportOnly = opPrior === MAGIC_REPORT_PRIOR;
            // A supplied key is evidence the user already has, not a guess: it says this is one of
            // the keyed ciphers. A recovered key is the same kind of claim, found in the input
            // rather than typed; both are lifted, but through the caps, so a scramble cannot be
            // lifted into a finding. Common dictionary keys get no lift.
            const keyed = magicResultIsKeyed(result);
            const recovered = Boolean(result.recoveredKey);
            const prior = opPrior + (keyed || recovered ? MAGIC_KEYED_PRIOR : 0);
            let score = scored.score;
            if (prior) {
                score = magicApplyPrior(score, opPrior);
                if (keyed || recovered) score += MAGIC_KEYED_PRIOR;
                score = magicApplyCaps(score, {
                    opName: result.op,
                    opArgs: result.args,
                    text: capText,
                    knownWords,
                    knownRatio: scored.knownRatio || 0,
                    tokens: capTokens,
                    structural,
                    scriptFinding
                });
                if (score !== scored.score) {
                    if (opPrior) {
                        notes.push(opPrior < 0
                            ? `prior ×${(1 + opPrior / 100).toFixed(2)}`
                            : `prior +${opPrior}`);
                    }
                    if (keyed) notes.push("run with your key");
                    if (recovered) notes.push("recovered key");
                }
            }
            // The classifier is a second, input-side prior. It only lifts rows whose operation
            // belongs to the family the classifier named with at least 0.5 confidence; a wrong
            // or weak guess leaves every score exactly as it was. Like the operation prior, it
            // goes through the caps, so it can reorder close rows but cannot lift a scramble
            // into a finding.
            const familyPrior = magicFamilyPrior(result.op, identification);
            // A fingerprint names the operation family from the input's shape. Keep the flag on
            // the row: it drives both the short-decode floor here and the row's tier below.
            const signatureMatch = Boolean(identification && identification.source === "signature" &&
                !reportOnly && magicOpClass(result.op, result.args) !== "encode" &&
                magicFamilyFor(result.op) === identification.family);
            let familyApplied = 0;
            if (familyPrior) {
                const adjusted = magicApplyCaps(score + familyPrior, {
                    opName: result.op,
                    opArgs: result.args,
                    text: capText,
                    knownWords,
                    knownRatio: scored.knownRatio || 0,
                    tokens: capTokens,
                    structural,
                    scriptFinding
                });
                const applied = Math.round((adjusted - score) * 10) / 10;
                if (applied > 0) {
                    score = adjusted;
                    familyApplied = applied;
                    notes.push(`family +${applied}`);
                }
            }
            // The signature names the family from the input shape, so a short decode from
            // that family is the answer even when the short cap would hide it. Encoders and
            // report rows are excluded; long decodes already score on their own text.
            // The floor is for a decode that reads, just too briefly to clear the ordinary
            // word-ratio bar. A group-cipher candidate that returns `?????I?` is in the right
            // family and still says nothing, so it must not ride the same lift to a tie.
            if (signatureMatch && (knownWords > 0 || structural || scriptFinding) &&
                text.trim().length < 8 && score < MAGIC_SIGNATURE_FLOOR) {
                const lift = Math.round((MAGIC_SIGNATURE_FLOOR - score) * 10) / 10;
                if (lift > 0) {
                    score = MAGIC_SIGNATURE_FLOOR;
                    notes.push(`signature +${lift}`);
                }
            }
            // The learned policy sees the same evidence as the hand-tuned ranker and adds a
            // small, capped nudge. It runs after the operation prior and goes through the same
            // caps, so it can reorder close rows but cannot lift a scramble into a finding.
            const modelDelta = magicModelDelta(scored, {
                gain: scored.score - baseline,
                inputQuality: baseline,
                opClass: magicOpClass(result.op),
                opPrior,
                keyed,
                recovered,
                stego,
                carrier
            });
            let appliedDelta = 0;
            if (modelDelta) {
                const adjusted = magicApplyCaps(score + modelDelta, {
                    opName: result.op,
                    opArgs: result.args,
                    text: capText,
                    knownWords,
                    knownRatio: scored.knownRatio || 0,
                    tokens: capTokens,
                    structural,
                    scriptFinding
                });
                appliedDelta = Math.round((adjusted - score) * 10) / 10;
                if (appliedDelta) {
                    score = adjusted;
                    notes.push(`model ${appliedDelta > 0 ? "+" : ""}${appliedDelta}`);
                }
            }
            // Different operations routinely land on the same text — two base64 dialects, a decode
            // and its twin. One row per distinct result, keeping whichever scored highest.
            const key = text.trim().replace(/\s+/g, " ").toLowerCase();
            const row = {
                op: result.op,
                label: result.label || result.op,
                keyed,
                recoveredKey: recovered,
                stego,
                carrier,
                args: result.args || ops()[result.op]?.defaults || [],
                fold: Boolean(result.fold),
                score,
                gain: score - baseline,
                features: scored.features,
                matchKey: key,
                modelDelta: appliedDelta,
                ...(familyApplied ? {
                    identification: {
                        family: identification.family,
                        confidence: identification.confidence
                    },
                    familyPrior: familyApplied
                } : {}),
                notes,
                // A result with a real word, or a recognisable shape, is a finding. One with
                // neither is a shape that happens to look like language, so it only fills in
                // when there is nothing better to show. An encoder or a report/extractor is
                // never a finding: it describes the input rather than revealing anything.
                solid: !reportOnly && (knownWords > 0 || structural || scriptFinding) && magicOpClass(result.op, result.args) !== "encode",
                signature: signatureMatch,
                reportOnly,
                structural,
                scriptFinding,
                reads,
                knownWords,
                ms: result.ms,
                // Whitespace is kept: the compact row collapses it back to one line, while the
                // top-preview block uses the line breaks the decode actually produced.
                preview: scoring.replace(/\r/g, "").slice(0, MAGIC_PREVIEW_CHARS)
            };
            row.tier = magicTier(row);
            // One row per text, keeping the highest tier, then the stego lead within that tier,
            // then the score, then the more common operation on an exact tie. A recovered-key
            // row must not lose its tier to a higher-scoring ordinary decode of the same text.
            const seen = best.get(key);
            if (!seen) {
                best.set(key, row);
                continue;
            }
            const seenTier = magicTierIndex(seen.tier);
            const rowTier = magicTierIndex(row.tier);
            const better = rowTier !== seenTier
                ? rowTier < seenTier
                : (Boolean(stego) !== Boolean(seen.stego)
                    ? Boolean(stego)
                    : (seen.score !== score ? seen.score < score : magicTieBreak(row, seen) < 0));
            if (better) best.set(key, row);
        }
        // A payload an extractor actually recovered is an answer, not a guess: the decoder
        // validated its own header, length or checksum. Short payloads name their tool and then
        // say one thing, so they are judged on that evidence rather than on the 55% word ratio
        // prose needs. Strict score order can still put a higher-scoring cipher guess above one.
        // Strictly by score: the tier still labels a row and decides whether the answer clears
        // the warning, but it no longer reorders the list. A validated stego extraction breaks
        // a tie, then the faster operation.
        const byScore = (a, b) => {
            const score = b.score - a.score;
            if (score) return score;
            const aHit = magicStegoFinding(a) || magicCarrierFinding(a);
            const bHit = magicStegoFinding(b) || magicCarrierFinding(b);
            if (aHit !== bHit) return aHit ? -1 : 1;
            const common = magicTieBreak(a, b);
            if (common) return common;
            return a.ms - b.ms;
        };
        const ranked = [...best.values()].sort(byScore);
        // Findings are the rows that read better than their input and carry some evidence of
        // being language, and runners-up are the near misses below them — a list that stops
        // after the two operations that happened to contain a dictionary word tells the user
        // less than one that also shows what came close. Tier is a label, not a grouping: both
        // filters read the score-sorted `ranked`, so the card shows one descending order.
        // A stego extraction is judged on its own text, not against the carrier: invisible
        // characters leave the cover reading like English, so its gain is negative even when
        // the payload is exactly what was hidden.
        const findings = ranked.filter(row => magicTierIndex(row.tier) <= MAGIC_TIER_ORDER.indexOf("Possible"));
        const nearMisses = ranked.filter(row => row.tier === "Runners-up");
        // Show top is the number of rows the card lists, so a confident answer no longer ends
        // the list early: runners-up and then the remaining decodes fill the slots below it.
        // A report is never padding — it describes the input instead of revealing anything.
        // Whether the list is convincing is decided from its first row's tier, in runMagicNode.
        const list = findings.concat(nearMisses);
        // (The benchmark's ranking contract calls this without a limit and keeps the
        // findings/near-miss list, where dropping a no-word scramble is the point. A confident
        // answer ends that list, and its near-miss tail stays at six so one case cannot return
        // a huge list. The node always passes a finite limit, so this path is the contract's.)
        if (!Number.isFinite(limit)) {
            const confident = findings.some(row => row.tier === "Confirmed" || row.tier === "Likely");
            const unlimited = confident ? findings : findings.concat(nearMisses.slice(0, 6));
            const base = unlimited.length ? [...unlimited].sort(byScore) : ranked.slice(0, 6);
            return scanRows.length ? base.concat(scanRows) : base;
        }
        // Encoders are an explicit opt-in: when one exists, keep a slot for it so turning the
        // option on still shows what it added, even when the decodes fill the count.
        const encoders = includeEncoders ? ranked.filter(row => magicOpClass(row.op, row.args) === "encode") : [];
        const reserve = encoders.length && !encoders.some(row => list.includes(row)) ? 1 : 0;
        const out = ranked.filter(row => row.tier || !row.reportOnly)
            .slice(0, Math.max(1, limit - reserve));
        for (const row of encoders) {
            if (out.length >= limit) break;
            if (!out.includes(row)) out.push(row);
        }
        const sorted = out.sort(byScore);
        if (!scanRows.length || limit < 2) return sorted;
        const kept = sorted.slice(0, limit - scanRows.length);
        if (kept.length > 1) kept.splice(1, 0, ...scanRows);
        else kept.push(...scanRows);
        return kept;
    }

    /* ---------------------------------------------------------------- Magic pool
     * A sweep probes hundreds of operations through one worker. Up to three extra engines
     * (four in total, the primary included) run contiguous slices of that list at the same
     * time, so the wall time is roughly a quarter of a serial sweep. They are built from the
     * same inline worker source and kept warm between sweeps, because starting an engine
     * costs more than a slice does; after a minute with no sweep they shut themselves down,
     * and leaving the page never leaves one behind.
     */
    const MAGIC_CHUNKS = 4;
    const MAGIC_CHUNK_MIN = 80;
    const MAGIC_POOL_IDLE_MS = 5 * 60000;
    let magicPool = [];
    let magicPoolTimer = 0;
    // A sweep, or a lab batch, holds the pool open. The idle timer must never stop a worker
    // in the middle of a probe: on a slow machine one sweep can outlive the timer armed by
    // the previous one, and terminating it there forces the rest of the sweep back onto the
    // primary engine and starts the next sweep from cold again.
    let magicPoolHolds = 0;
    let magicRunToken = 0;
    let magicWarmToken = 0;

    // A user stop owns the sweep: bump the token first so every in-flight worker knows its
    // rows are stale, then terminate the workers. The primary engine is reset too; the next
    // run starts a fresh one.
    function cancelMagicSweep() {
        magicRunToken++;
        magicWarmToken++;
        stopMagicPool();
        config.primaryEngine?.cancelProbe();
    }
    function stopMagicPool() {
        magicWarmToken++;
        clearTimeout(magicPoolTimer);
        magicPoolTimer = 0;
        for (const pooled of magicPool) {
            try { pooled.stop(); } catch { /* already gone */ }
        }
        magicPool = [];
    }
    // Hold the warm engines across a whole lab batch, or just one sweep. Nested holds are
    // counted because a batch can wrap several sweeps.
    function holdMagicPool() {
        magicPoolHolds++;
        clearTimeout(magicPoolTimer);
        magicPoolTimer = 0;
    }
    function releaseMagicPool() {
        magicPoolHolds = Math.max(0, magicPoolHolds - 1);
        if (!magicPoolHolds) touchMagicPool();
    }
    function touchMagicPool() {
        clearTimeout(magicPoolTimer);
        magicPoolTimer = magicPoolHolds ? 0 : setTimeout(stopMagicPool, MAGIC_POOL_IDLE_MS);
    }
    async function magicPoolEngine(index, modules) {
        while (magicPool.length <= index) magicPool.push(new ChefEngine());
        const pooled = magicPool[index];
        await pooled.start();
        // Every worker needs the modules its own slice uses; the primary's cache does not help.
        for (const name of modules || []) await pooled.sendModule(name);
        return pooled;
    }
    // Warm all four workers while the page is idle: start the primary and the three extra
    // engines and load every catalogue module, so the first Magic run starts probing instead
    // of paying for startup. A run that begins first shares these same start and module
    // promises. Workers or modules that fail here stay cold and the run retries them.
    async function warmMagicPool() {
        const primary = config.primaryEngine;
        if (!primary) return false;
        const token = ++magicWarmToken;
        const cancelled = () => token !== magicWarmToken;
        const names = [...new Set(Object.values(ops()).flatMap(meta => [
            meta.module,
            ...(meta.requires || [])
        ]))].filter(name => name && name !== "Default");
        holdMagicPool();
        try {
            // Fetch modules beside the worker starts; sendModule below reuses the cached text.
            for (const name of names) moduleSource(name).catch(() => {});
            const starts = [primary.start()];
            for (let i = 0; i < MAGIC_CHUNKS - 1; i++) {
                starts.push((async () => {
                    while (magicPool.length <= i) magicPool.push(new ChefEngine());
                    const pooled = magicPool[i];
                    await pooled.start();
                    return pooled;
                })());
            }
            const started = await Promise.allSettled(starts);
            if (cancelled() || started[0].status !== "fulfilled") return false;
            const engines = [primary, ...started.slice(1).filter(part => part.status === "fulfilled").map(part => part.value)];
            const warm = async engine => {
                for (const name of names) {
                    if (cancelled()) return;
                    try {
                        await engine.sendModule(name);
                    } catch { /* best effort: a run retries anything that failed */ }
                }
            };
            await Promise.allSettled(engines.map(warm));
            return !cancelled();
        } finally {
            releaseMagicPool();
        }
    }
    // Four is only worth its memory when there is enough work to fill it. Below the cut-off
    // the sweep stays on the primary engine, where the fixed cost of starting a worker would
    // be larger than the slice itself.
    function magicChunkCount(count) {
        if (count < MAGIC_CHUNK_MIN) return 1;
        return Math.min(MAGIC_CHUNKS, Math.ceil(count / MAGIC_CHUNK_MIN));
    }
    async function probeMagic(input, candidates, modules, chunks, onProgress) {
        holdMagicPool();
        try {
            return await probeMagicInner(input, candidates, modules, chunks, onProgress);
        } finally {
            releaseMagicPool();
        }
    }
    async function probeMagicInner(input, candidates, modules, chunks, onProgress) {
        const total = candidates.length;
        const size = Math.max(1, Math.ceil(total / chunks));
        const slices = [];
        for (let start = 0; start < total; start += size) {
            slices.push({start, list: candidates.slice(start, start + size)});
        }
        const primary = config.primaryEngine;
        const runToken = ++magicRunToken;
        const collect = (res, start) => (res.results || []).map((row, i) => ({...row, __index: start + i}));
        // Each worker reports its own slice; the node wants one running count for the sweep.
        // Finished rows are collected here as they arrive, in completion order: the live card
        // only needs the set, and the final ranking restores catalogue order below.
        const progress = slices.map(() => ({done: 0, op: ""}));
        const partial = [];
        const tasks = slices.map((slice, sliceIndex) => (async () => {
            const report = next => {
                progress[sliceIndex] = next;
                if (next.row) partial.push({...next.row, __index: slice.start + Math.max(0, next.done - 1)});
                if (!onProgress) return;
                let done = 0;
                for (const part of progress) done += part.done;
                onProgress({done, total, op: next.op || "", rows: partial});
            };
            // Slice zero is the primary worker's, so even a two-slice sweep reuses it.
            if (sliceIndex > 0) {
                try {
                    const pooled = await magicPoolEngine(sliceIndex - 1, modules);
                    return collect(await pooled.probe(input, slice.list, {timeout: 0, onProgress: report}), slice.start);
                } catch (err) {
                    // A stop owns the sweep now; do not restart the primary to finish a slice
                    // the user just cancelled.
                    if (runToken !== magicRunToken) {
                        const stopped = new Error("The Magic sweep was stopped.");
                        stopped.cancelled = true;
                        throw stopped;
                    }
                    // A worker that cannot start, or dies mid-sweep, must not cost the run its
                    // chunk: the primary runs that slice instead. A stall or a timeout is
                    // different — that slice already failed on its own merits, and retrying it
                    // on the primary only doubles the wait before the same answer.
                    if (err?.cancelled || /timed out|stalled/i.test(String((err && err.message) || err))) {
                        stopMagicPool();
                        throw err;
                    }
                    return collect(await primary.probe(input, slice.list, {timeout: 0, onProgress: report}), slice.start);
                }
            }
            return collect(await primary.probe(input, slice.list, {timeout: 0, onProgress: report}), slice.start);
        })());
        const settled = await Promise.allSettled(tasks);
        const cancelled = runToken !== magicRunToken
            || settled.some(part => part.status === "rejected" && part.reason && part.reason.cancelled);
        if (cancelled) {
            // A stop keeps the rows already reported instead of losing the whole sweep. Rows
            // from slices that finished and rows caught by progress can overlap; their original
            // index is the identity.
            stopMagicPool();
            const rows = [];
            for (const part of settled) if (part.status === "fulfilled") rows.push(...part.value);
            rows.push(...partial);
            const byIndex = new Map();
            for (const row of rows) if (!byIndex.has(row.__index)) byIndex.set(row.__index, row);
            const merged = [...byIndex.values()]
                .sort((a, b) => a.__index - b.__index)
                .map(row => {
                    const {__index, ...rest} = row;
                    return rest;
                });
            return {results: merged, cancelled: true};
        }
        const failure = settled.find(part => part.status === "rejected");
        if (failure) {
            stopMagicPool();
            throw failure.reason;
        }
        // A newer sweep would have been caught by the token check above; this one owns the node.
        // The scorer expects catalogue order, so merge the slices back by their original index
        // before ranking. A parallel sweep then produces the same rows, in the same order, as
        // a serial one.
        const parts = settled.map(part => part.value);
        const merged = parts.flat()
            .sort((a, b) => a.__index - b.__index)
            .map(row => {
                const {__index, ...rest} = row;
                return rest;
            });
        return {results: merged};
    }

    const enc = new TextEncoder();
    function latin1ToBytes(text) {
        const out = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
        return out;
    }

    function normalizeEngineResult(result, type) {
        if (result == null) return new Uint8Array(0);
        if (result instanceof Uint8Array) return new Uint8Array(result);
        if (result instanceof ArrayBuffer) return new Uint8Array(result);
        if (ArrayBuffer.isView(result)) return new Uint8Array(result.buffer, result.byteOffset, result.byteLength).slice();
        if (typeof result === "string") return enc.encode(result);
        if (typeof result === "object" && result.value !== undefined) return normalizeEngineResult(result.value, type);
        return new Uint8Array(0);
    }

    /* ---------------------------------------------------------------- dish values
     * CyberChef presents some results for display (image operations return HTML with an
     * embedded data URL, archive operations return a file listing) while the real payload
     * sits in the unpresented dish the engine also sends back. Nodes must flow the raw
     * payload onwards, otherwise a bit-plane image cannot feed the next image operation.
     */
    const DISH_BYTE_ARRAY = 0;
    const DISH_STRING = 1;
    const DISH_ARRAY_BUFFER = 4;
    const DISH_LIST_FILE = 8;

    function dishBytes(dish) {
        const value = dish?.value;
        if (value == null) return null;
        if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
        if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice();
        // Byte arrays travel as one character per byte; true strings are text.
        if (typeof value === "string") return dish.type === DISH_BYTE_ARRAY ? latin1ToBytes(value) : enc.encode(value);
        // A byteArray dish cloned inside the worker (Render Image, Play Media) arrives as a
        // plain Array of 0-255 numbers, not a typed array. It is still the raw payload, and
        // it has to win over the presented HTML in `result` so the next node gets the image.
        if (dish.type === DISH_BYTE_ARRAY && Array.isArray(value)) return Uint8Array.from(value);
        return null;
    }

    async function dishFiles(dish) {
        const value = dish?.value;
        if (dish?.type !== DISH_LIST_FILE || !Array.isArray(value)) return null;
        const files = [];
        for (const entry of value) {
            if (!entry) continue;
            let bytes = null;
            if (typeof entry.arrayBuffer === "function") bytes = new Uint8Array(await entry.arrayBuffer());
            else bytes = dishBytes({value: entry, type: DISH_ARRAY_BUFFER});
            if (!bytes) continue;
            files.push({name: String(entry.name || `file ${files.length + 1}`), size: bytes.length, bytes});
        }
        return files.length ? files : null;
    }

    /* ---------------------------------------------------------------- sweep
     * One Magic sweep, in the three stages the node has always run: the base pass, the deep
     * families when the base ranking is weak or the depth says so, then the operation-config
     * sweep at depth 6 and above. The pool, module loading and the stall watchdog live below;
     * this function owns the decisions, the progress callbacks and cancellation. It returns
     * raw results and leaves ranking to the host, because the editor and Simple show different
     * counts from the same sweep.
     */
    async function runSweep(options = {}) {
        const shouldStop = typeof options.shouldStop === "function" ? options.shouldStop : () => false;
        const onStatus = typeof options.onStatus === "function" ? options.onStatus : () => {};
        const onRows = typeof options.onRows === "function" ? options.onRows : () => {};
        const inputBytes = options.input instanceof Uint8Array ? options.input : new Uint8Array(options.input || 0);
        if (!inputBytes.length) {
            return {results: [], cancelled: false, probed: 0, ran: 0, error: "Magic needs an input"};
        }
        // One key or several: only the keyed candidates multiply, so a second key costs one
        // extra keyed row per keyed cipher rather than a second sweep.
        const keys = magicKeyList(options.key);
        const scope = String(options.scope || "Everything (loads every module)");
        // Every operation is swept by default. The two include options are opt-outs; an
        // omitted option must mean "include", not "skip".
        const includeSlow = options.includeSlow == null ? true : Boolean(options.includeSlow);
        const includeEncoders = options.includeEncoders == null ? true : Boolean(options.includeEncoders);
        const includeStego = options.includeStego == null ? true : Boolean(options.includeStego);
        const fileInput = Boolean(options.fileInput);
        // A large carrier is copied into every pool worker as a slice. Zero (the default)
        // means auto: use the warm pool whenever there is enough work. A host can pass 1 to
        // keep a sweep on the primary engine, for a carrier too large to copy four times.
        const maxChunks = Math.max(0, Math.floor(Number(options.maxChunks) || 0));
        const depth = magicSearchDepth(options.depth == null ? 5 : options.depth);
        const buffer = inputBytes.buffer.slice(inputBytes.byteOffset, inputBytes.byteOffset + inputBytes.byteLength);
        const inputText = magicInputText(inputBytes);
        const carrier = magicCarrierKind(inputBytes);
        const baseCandidates = magicBaseCandidates(scope, includeSlow, keys, carrier, inputBytes.length, fileInput, includeEncoders, includeStego);
        // Magic also runs the binwalk signature scanner on file input, so embedded files
        // (an appended zip, a polyglot, archive entries) show up as a Binwalk row. The file's
        // own signature at offset 0 is left out: it is not embedded content.
        const binwalkRows = [];
        if (fileInput) {
            try {
                const scan = binwalkScan(inputBytes);
                const embedded = scan.findings.filter(item => item.offset > 0);
                if (embedded.length) {
                    const text = binwalkFormatFindings(embedded);
                    binwalkRows.push({
                        op: "Binwalk", args: [], label: "Binwalk", fold: false,
                        ok: true, text, length: text.length, kind: "string", ms: 0
                    });
                }
            } catch { /* the scan is best effort */ }
        }
        if (!baseCandidates.length) {
            if (binwalkRows.length) {
                return {results: binwalkRows, cancelled: false, probed: 0, ran: binwalkRows.length, error: ""};
            }
            return {
                results: [], cancelled: false, probed: 0, ran: 0,
                error: !includeStego && fileInput ? "Steganography is off for this sweep" : "No operations matched that scope"
            };
        }
        let baseResults = [];
        let deepResults = [];
        let configResults = [];
        let deepCandidates = [];
        let configCandidates = [];
        let completed = 0;
        let probed = baseCandidates.length;
        let cancelled = false;
        let lastStatusPaint = 0;
        let lastRowsPaint = 0;

        const modulesFor = candidates => magicModulesFor(candidates);
        const loadModules = async candidates => {
            // Modules have to be in the worker before their operations can run.
            for (const name of modulesFor(candidates)) {
                try {
                    await config.primaryEngine.sendModule(name);
                } catch (err) {
                    onStatus({stage: "moduleError", name, message: err.message});
                }
            }
        };
        const liveRows = rows => magicDedupeResults([...baseResults, ...deepResults, ...configResults, ...(rows || [])]);
        const paintRows = (rows, force) => {
            if (!rows || !rows.length) return;
            const now = Date.now();
            if (!force && now - lastRowsPaint <= 400) return;
            lastRowsPaint = now;
            onRows(liveRows(rows));
        };
        const paintStatus = (event, force) => {
            const now = Date.now();
            if (!force && now - lastStatusPaint <= 250) return;
            lastStatusPaint = now;
            onStatus(event);
        };
        const probeStage = async (candidates, stage, family = "") => {
            if (shouldStop()) return {results: [], cancelled: true};
            await loadModules(candidates);
            const chunks = maxChunks ? Math.min(maxChunks, magicChunkCount(candidates.length)) : magicChunkCount(candidates.length);
            // Only key-filled rows are called out in the status: the Caesar variants carry a
            // label of their own and were not run with any key.
            const keyed = keys.length ? candidates.filter(c => c.keyed).length : 0;
            paintStatus({stage, family, total: candidates.length, chunks, keyed, probed, ran: completed}, true);
            const stageBase = completed;
            const result = await probeMagic(buffer, candidates, modulesFor(candidates), chunks, progress => {
                const ran = stageBase + progress.done;
                paintStatus({stage: "progress", done: progress.done, total: progress.total, op: progress.op, probed, ran}, progress.done === progress.total);
                paintRows(progress.rows, progress.done === progress.total);
            });
            completed += (result.results || []).length;
            if (shouldStop()) return {...result, cancelled: true};
            return result;
        };

        const baseProbe = await probeStage(baseCandidates, "base");
        baseResults = baseProbe.results || [];
        cancelled = Boolean(baseProbe.cancelled);
        if (!cancelled && !shouldStop()) baseResults.push(...binwalkRows);
        const baseRanked = rankMagicResults(baseResults, inputText, Infinity, null, includeEncoders);
        const wantsDeep = !cancelled && depth >= 2 && (depth >= 3 || magicRankIsWeak(baseRanked));
        if (wantsDeep) {
            const baseSeen = new Set(baseCandidates.map(magicCandidateKey));
            deepCandidates = magicDedupeCandidates(
                magicDeepCandidates(buffer, carrier, keys, fileInput, scope, includeSlow, includeStego, includeEncoders),
                baseSeen
            );
            if (deepCandidates.length) {
                probed = baseCandidates.length + deepCandidates.length;
                const family = [...new Set(deepCandidates.map(c => c.family).filter(Boolean))].slice(0, 3).join(", ") || "deep families";
                const deepProbe = await probeStage(deepCandidates, "deep", family);
                deepResults = deepProbe.results || [];
                cancelled = cancelled || Boolean(deepProbe.cancelled);
            }
        }
        // Stage 3 is the exhaustive operation-config sweep. It deliberately runs after the deep
        // families so Stop and the live ranking still show the useful rows first, and it is
        // reached only when the base pass was not cancelled.
        if (!cancelled && depth >= 6) {
            const seen = new Set([...baseCandidates, ...deepCandidates].map(magicCandidateKey));
            configCandidates = magicDedupeCandidates(
                magicConfigCandidates(depth, carrier, fileInput, scope, includeSlow, includeEncoders),
                seen
            );
            if (configCandidates.length) {
                probed += configCandidates.length;
                const configProbe = await probeStage(configCandidates, "config");
                configResults = configProbe.results || [];
                cancelled = cancelled || Boolean(configProbe.cancelled);
            }
        }

        const allResults = magicDedupeResults([...baseResults, ...deepResults, ...configResults]);
        return {results: allResults, cancelled: cancelled || shouldStop(), probed, ran: allResults.length, error: ""};
    }

    /* ---------------------------------------------------------------- answer
     * Run the selected row through the primary engine and hand back the raw payload. The host
     * chooses which file of a List<File> answer to use; Simple takes the first, the editor its
     * preferredFileIndex. A row whose bake fails returns the engine's message instead of
     * throwing, so both pages can show it beside the rows that did work.
     */
    async function bakeRow(row, input, options = {}) {
        const inputBytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
        if (row && row.op === "Binwalk") {
            const scan = binwalkScan(inputBytes);
            const embedded = scan.findings.filter(item => item.offset > 0);
            if (!embedded.length) return {bytes: null, files: null, error: "No embedded file signatures were found."};
            const carved = binwalkCarve(inputBytes, scan.findings);
            if (!carved.length) return {bytes: null, files: null, error: "No embedded files could be carved from this input."};
            const files = carved.map(file => ({name: file.name, size: file.size, bytes: file.bytes}));
            return {bytes: files[0].bytes, files, error: ""};
        }
        const primary = config.primaryEngine;
        if (!primary) return {bytes: null, files: null, error: "The engine is not running"};
        // A fingerprint candidate probed the input with lookalikes folded; the pick has to bake
        // exactly what the probe saw, or the row's preview and its output disagree.
        const source = row.fold
            ? new TextEncoder().encode(magicFoldLookalikes(utf8(inputBytes)))
            : inputBytes;
        const buffer = source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
        const response = await primary.bakeOp(row.op, row.args, buffer, {
            returnType: options.returnType || "ArrayBuffer",
            timeout: options.timeout == null ? 30000 : options.timeout
        });
        if (response?.error) {
            return {bytes: null, files: null, error: response.error.displayStr || String(response.error)};
        }
        const files = await dishFiles(response?.dish);
        const bytes = dishBytes(response?.dish) || normalizeEngineResult(response?.result, response?.type);
        return {bytes, files, error: ""};
    }

    /* ---------------------------------------------------------------- encode
     * Simple's Encode direction asks the reverse question: what does this text turn into?
     * The set is the catalogue's encode class minus the operations that ignore their input
     * (generators), describe it instead of transforming it, or need the network. Every
     * survivor runs once with its defaults; a key fills the operation's key argument when it
     * has one. There is no ranking: the results are a reference, not a judgment.
     */
    const MAGIC_COMMON_ENCODERS = [
        "Base64 (To/From)", "Base32 (To/From)", "Hex (To/From)", "Decimal (To/From)",
        "Binary (To/From)", "Octal (To/From)", "Charcode (To/From)", "URL (Encode/Decode)",
        "HTML Entity (To/From)", "Quoted Printable (To/From)", "Base58 (To/From)", "Morse Code (To/From)"
    ];

    function encoderCandidates(options = {}) {
        const key = typeof options.key === "string" ? options.key.trim() : "";
        const out = [];
        for (const [name, meta] of Object.entries(ops())) {
            if (!meta || meta.host || meta.flowControl) continue;
            if (magicSetHas(MAGIC_SKIP, name) || magicSetHas(MAGIC_NOISE, name)) continue;
            // A generator has nothing to encode: its output is the same whatever the input.
            if (/^Generate\b/i.test(name)) continue;
            const args = (meta.defaults || []).slice();
            let direction = "";
            if (magicDirectionInfo(meta) && meta.module !== "CipherFlowStego") {
                const dirInfo = magicDirectionValues(meta);
                if (dirInfo) {
                    for (const rawValue of dirInfo.values) {
                        const value = rawValue && typeof rawValue === "object" ? (rawValue.value ?? rawValue.name) : rawValue;
                        if (magicDirectionClass(value) === "encode") {
                            direction = value;
                            args[dirInfo.index] = value;
                            break;
                        }
                    }
                }
            }
            if (magicOpClass(name, args) !== "encode") continue;
            const dirs = magicDirectionInfo(meta);
            const typeInfo = direction && dirs && dirs[direction] || meta;
            const inputType = typeInfo.inputType || meta.inputType;
            const outputType = typeInfo.outputType || meta.outputType;
            // Only text in, text out can be an encoding of the input. The engine calls text
            // handed in as bytes "byteArray"; it is still text (URL Encode, To Octal).
            // Binary transforms (compression, archive writers) are dropped before the probe.
            if (!["string", "ArrayBuffer", "byteArray"].includes(inputType)) continue;
            if (outputType && outputType !== "string") continue;
            // An argument without a default has no safe value to probe with.
            if ((meta.args || []).length && args.length < meta.args.length) continue;
            const keyAt = key ? magicKeyArgIndex(meta) : -1;
            if (keyAt >= 0) args[keyAt] = key;
            out.push({op: name, args, label: direction ? `${name} (${direction})` : name, keyed: keyAt >= 0});
        }
        return out;
    }

    // Is a probe's output text a person could read, rather than mojibake or bytes? The bar
    // is deliberately the same shape as the carrier classifier: at least 90% printable and
    // under 1% control characters. Newlines and tabs count as printable whitespace.
    function encoderTextIsUsable(text) {
        if (typeof text !== "string" || !text) return false;
        const chars = [...text];
        let printable = 0;
        let controls = 0;
        for (const char of chars) {
            const code = char.codePointAt(0);
            if (code === 9 || code === 10 || code === 13) {
                printable++;
            } else if (code < 32 || (code >= 0x7f && code <= 0x9f)) {
                controls++;
            } else if (code !== 0xfffd && code >= 32) {
                printable++;
            }
        }
        return controls / chars.length < 0.01 && printable / chars.length >= 0.9;
    }

    async function runEncoderSweep(options = {}) {
        const shouldStop = typeof options.shouldStop === "function" ? options.shouldStop : () => false;
        const onStatus = typeof options.onStatus === "function" ? options.onStatus : () => {};
        const onRows = typeof options.onRows === "function" ? options.onRows : () => {};
        const inputBytes = options.input instanceof Uint8Array ? options.input : new Uint8Array(options.input || 0);
        if (!inputBytes.length) {
            return {rows: [], cancelled: false, probed: 0, ran: 0, error: "Encode needs some text"};
        }
        if (!config.primaryEngine) {
            return {rows: [], cancelled: false, probed: 0, ran: 0, error: "The engine is not running"};
        }
        const key = typeof options.key === "string" ? options.key.trim() : "";
        const inputText = magicInputText(inputBytes);
        const candidates = encoderCandidates({key});
        const modules = magicModulesFor(candidates);
        for (const name of modules) {
            if (shouldStop()) return {rows: [], cancelled: true, probed: candidates.length, ran: 0, error: ""};
            try {
                await config.primaryEngine.sendModule(name);
            } catch (err) {
                onStatus({stage: "moduleError", name, message: err.message});
            }
        }
        // A row is kept only when the operation succeeded, produced something, changed the
        // input, and returned text. Failures and identity results are not encodings.
        const keep = rows => (rows || []).filter(row => {
            if (!row || row.ok === false) return false;
            if (typeof row.text !== "string" || !row.text.length) return false;
            if (row.text === inputText) return false;
            return encoderTextIsUsable(row.text);
        }).map(row => ({
            op: row.op,
            args: row.args || [],
            label: row.label || row.op,
            text: row.text,
            length: Number(row.length) || row.text.length
        }));
        const buffer = inputBytes.buffer.slice(inputBytes.byteOffset, inputBytes.byteOffset + inputBytes.byteLength);
        onStatus({
            stage: "base", total: candidates.length, chunks: 1,
            keyed: key ? candidates.filter(c => c.keyed).length : 0,
            probed: candidates.length, ran: 0
        });
        let result;
        try {
            result = await probeMagic(buffer, candidates, modules, 1, progress => {
                onStatus({
                    stage: "progress", done: progress.done, total: progress.total,
                    op: progress.op, probed: candidates.length, ran: progress.done
                });
                if (progress.rows && progress.rows.length) onRows(keep(progress.rows));
            });
        } catch (err) {
            if (err?.cancelled) return {rows: [], cancelled: true, probed: candidates.length, ran: 0, error: ""};
            return {rows: [], cancelled: false, probed: candidates.length, ran: 0, error: err?.message || String(err)};
        }
        const rows = keep(result.results);
        return {
            rows,
            cancelled: Boolean(result.cancelled) || shouldStop(),
            probed: candidates.length,
            ran: rows.length,
            error: ""
        };
    }

    function createEngine() {
        const engine = new ChefEngine();
        if (config.onEngineStatus) engine.onStatus = config.onEngineStatus;
        // The primary engine answers the planners' "Loaded modules only" question.
        config.primaryEngine = engine;
        return engine;
    }

    global.CipherFlowMagic = {
        version: 1,
        configure,
        createEngine,
        ChefEngine,
        // Magic core (moved from app.js in Step 2)
        MAGIC_SKIP,
        MAGIC_NOISE,
        MAGIC_COMMON_WORDS,
        MAGIC_MORE_WORDS,
        MAGIC_TECH_WORDS,
        MAGIC_BIGRAMS,
        EN_FREQ,
        monogramScore,
        MAGIC_WORD,
        MAGIC_RESULT_CHARS,
        MAGIC_PREVIEW_CHARS,
        MAGIC_SCRIPT_RANGES,
        magicScriptOf,
        scriptProfile,
        scriptCoherence,
        MAGIC_UNICODE_WORD,
        scriptShapeScore,
        wordShapeScore,
        magicSpacedRun,
        magicLeetReading,
        magicKnownWord,
        wordEvidenceScore,
        magicOpClass,
        jsonCarriesData,
        looksLikeCode,
        shannonEntropy,
        MAGIC_MESSAGE_START,
        MAGIC_MESSAGE_ANY,
        MAGIC_MESSAGE_PHRASE,
        MAGIC_LABEL_PREFIX,
        MAGIC_LABEL_WORDS,
        MAGIC_WEIGHTS,
        MAGIC_SCRIPT_WEIGHTS,
        MAGIC_REPORT_PRIOR,
        MAGIC_OP_PRIOR,
        MAGIC_COMMON_CIPHERS,
        magicCommonRank,
        magicVariantCommonness,
        magicTieBreak,
        magicApplyPrior,
        magicCap,
        magicApplyCaps,
        scoreMagicResult,
        magicShiftVariants,
        magicAffineVariants,
        magicRailFenceVariants,
        MAGIC_TRILITERAL_VARIANTS,
        magicTriliteralVariants,
        magicKeyArgIndex,
        magicKeyList,
        magicKeyedVariants,
        MAGIC_COMMON_POLY_KEYS,
        magicRecoverVigenereKeys,
        MAGIC_POLY_FAMILIES,
        magicPolyalphabeticVariants,
        MAGIC_STEG_CARRIERS,
        MAGIC_BIG_INTEGER_OPS,
        MAGIC_BIG_INTEGER_LIMIT,
        magicInputText,
        magicCarrierKind,
        binwalkScan,
        binwalkCarve,
        magicStegoCandidates,
        magicBaseCandidates,
        magicRotVariants,
        MAGIC_BASE_ALPHABET_VARIANTS,
        magicAlphabetSet,
        magicAlphabetFits,
        magicBaseEncodingVariants,
        MAGIC_DICTIONARY_KEYS,
        MAGIC_BIFID_KEYS,
        MAGIC_ROUTE_WRITE_MODES,
        MAGIC_ROUTE_READ_MODES,
        MAGIC_COLUMNAR_MODES,
        magicTranspositionVariants,
        MAGIC_MORSE_LETTER_DELIMS,
        MAGIC_MORSE_WORD_DELIMS,
        MAGIC_MORSE_VARIANTS,
        MAGIC_MORSE_SEPARATORS,
        MAGIC_TAP_ALPHABETS,
        magicMorseVariants,
        magicBaconVariants,
        MAGIC_A1Z26_DELIMITERS,
        magicA1Z26Variants,
        magicTapVariants,
        magicSymbolVariants,
        magicDeepCandidates,
        magicSearchDepth,
        MAGIC_CONFIG_TYPES,
        magicConfigChoices,
        MAGIC_CONFIG_COMBO_CAP,
        magicConfigCandidates,
        magicCandidateKey,
        magicDedupeCandidates,
        magicDedupeResults,
        MAGIC_MIN_GAIN,
        MAGIC_CONFIDENT_SCORE,
        MAGIC_KEYED_PRIOR,
        magicRankIsWeak,
        magicResultIsKeyed,
        magicInputQuality,
        MAGIC_REFUSAL,
        magicIsRefusal,
        magicStegoFinding,
        magicResultIsCarrier,
        magicCarrierFinding,
        MAGIC_TIER_ORDER,
        magicTierIndex,
        magicTier,
        MAGIC_MODEL_FEATURES,
        MAGIC_MODEL_MAX_DELTA,
        magicModelVector,
        magicModelDelta,
        MAGIC_IDENTIFY_BUCKETS,
        magicIdentifyFeatures,
        MAGIC_IDENTIFY_FAMILIES,
        magicFamilyFor,
        magicIdentify,
        magicIdentifySignatures,
        magicFamilyPrior,
        rankMagicResults,
        // Sweeps and dish values (Step 3)
        runSweep,
        bakeRow,
        MAGIC_COMMON_ENCODERS,
        encoderCandidates,
        encoderTextIsUsable,
        runEncoderSweep,
        cancel: cancelMagicSweep,
        cancelMagicSweep,
        stopMagicPool,
        holdMagicPool,
        releaseMagicPool,
        warmMagicPool,
        normalizeEngineResult,
        dishBytes,
        dishFiles,
        UNPACK_SHARE,
        MAGIC_STALL_MS
    };
})(typeof window !== "undefined" ? window : globalThis);
