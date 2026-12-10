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
        assetBase: "assets/",
        onEngineStatus: null
    };

    function configure(options = {}) {
        if (options.ops && typeof options.ops === "object") config.ops = options.ops;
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
                const mod = ops[step.op]?.module;
                if (mod && mod !== "Default") needed.add(mod);
            }
            for (const name of needed) {
                if (this.modulesSent.has(name)) continue;
                await this.sendModule(name);
            }
        }

        async sendModule(name) {
            if (this.modulesSent.has(name)) return;
            if (this.modulePromises.has(name)) return this.modulePromises.get(name);
            const task = (async () => {
                await this.start();
                let source;
                try {
                    source = await moduleSource(name);
                } catch (err) {
                    throw new Error(`The ${name} module could not be loaded: ${err.message || err}`);
                }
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
                this.modulePromises.delete(name);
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
        "Magic",
        // A raw deflate stream has no header or checksum, so arbitrary text can inflate into an
        // unbounded buffer. On the 24-byte hex input this one never returned inside the probe's
        // 120 s budget and cost a sweep 331 of its 666 candidates; a decoder that can consume the
        // whole sweep is not safe to offer as a guess.
        "Raw Inflate"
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
        "Syntax highlighter",
        "ROT47 Brute Force",
        "Convert to NATO alphabet",
        "To HTML Entity",
        "Generate Lorem Ipsum",
        "Numberwang",
        "From UNIX Timestamp",
        "Convert data units",
        "CSV to JSON",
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
        return MAGIC_SWEEP_EXCLUDE.has(name) || MAGIC_NONDETERMINISTIC.has(name) || MAGIC_CHECKSUM.has(name);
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
        "name nation national natural nature near nearly necessary need network never news newspaper next nice night nine node none north note nothing notice number occur offer office officer official often once only open operation opportunity option order organization other outside owner page pain painting paper parent part particular partner party pass past patient pattern pay peace people perfect perform perhaps period person personal phone physical pick picture piece place plan plant play player point police policy political poor popular population position possible power practice prepare present president pressure pretty prevent price private probably problem process produce product program project property protect prove provide public pull purpose push put quality question quickly quite race radio raise range rate rather reach ready real reality realize reason receive recent recently recognize record reduce reflect region relate relationship religious remain remember remove report represent require research resource respond response rest result return reveal rich right rise risk road rock role room rule safe same save scene school science score sea season seat second section security seek seem sell send senior sense series serious serve service set seven several shake share she shoot short shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin small smile social society soldier somebody someone something sometimes son song soon sort sound source south space speak special specific speech spend sport spring staff stage stand standard star start state statement station stay step still stock stop store story strategy street strong structure student study stuff style subject success such suddenly suffer suggest summer support sure surface system",
        "table take talk task tax teach teacher team technology television tell ten tend term test than thank themselves theory there these they thing think third those though thought thousand threat three through throughout throw thus time today together tonight too top total tough toward town trade traditional training travel treat treatment tree trial trip trouble true truth try turn two type under understand unit until upon us usually value various very victim view violence visit voice vote wait walk wall want war watch water way weapon wear week weight well west whatever when where whether which while white whole whom whose why wide wife win wind window wish within without woman wonder word work worker world worry would write writer wrong yard year yes yet young yourself",
        "quick brown fox jumps lazy cat hat bat rat sat ran sun moon sky bird leaf leaves grass hill river ocean stone gold silver copper iron steel sword shield castle king queen prince princess magic spell witch wizard dragon knight horse lock hidden find search look secret message cipher attack dawn midnight eagle lands bridge meet enemy battle fight peace love hate fear hope relax dream night light fire earth air storm rain snow cloud",
        "password passphrase hunter admin administrator login logout account access granted denied allowed forbidden permission privileges root sudo terminal command script payload exploit vulnerability secure insecure encryption decryption encrypted decrypted ciphertext plaintext hash salt digest signature certificate token session cookie server client database query table column record field value buffer overflow stack heap memory pointer address register kernel process thread socket packet protocol header footer checksum verify verified correct incorrect true false hidden visible reveal answer question solve solved puzzle challenge score vault safe code combination unlocked locked sealed welcome goodbye congratulations success failure warning alert notice info debug trace clue hint riddle mystery treasure map compass treasure hunt"
    ].join(" ").split(/\s+/);
    for (const word of MAGIC_MORE_WORDS) MAGIC_COMMON_WORDS.add(word);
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
     * no space, so "KRAMPUSSAYSRELAX" is a correct decode but one unrecognizable token. Find
     * the dictionary words hidden in the run and space them for scoring only — the raw text
     * is still what the row previews and the node outputs. Two words covering at least 40% of
     * the run is enough evidence to try; a lone accidental "THE" in a scramble is not. */
    function magicSpacedRun(text) {
        const run = String(text || "").trim();
        if (!/^[A-Za-z]{12,80}$/.test(run)) return null;
        const lower = run.toLowerCase();
        const chunks = [];
        let i = 0, words = 0, covered = 0;
        const knownAt = at => {
            for (let len = Math.min(10, lower.length - at); len >= 3; len--) {
                // Require a real stem here: "USS" must not count as "us" plus a plural and
                // cut a correct reading into KRAMP / USS / AYS / RELAX.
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
            // Collect the unknown letters up to the next known word, keeping a proper noun
            // such as KRAMPUS in one piece ahead of the words that follow it.
            while (i < lower.length && !knownAt(i)) i++;
            chunks.push(run.slice(start, i));
        }
        return words >= 2 && covered / run.length >= 0.4 ? chunks.join(" ") : null;
    }

    /* Morse and some other encoders drop punctuation, so a contraction can arrive without its
     * apostrophe ("youre"). These are the forms a reader still recognizes; ambiguous spellings
     * that are already dictionary words ("well", "were", "wed") are left to the dictionary. */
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

    // What an operation does to its input: reveals it, presents it another way, or neither.
    // A sweep hunting for a hidden message should rank a decoder over an encoder, because an
    // encoder can only ever show the same bytes spelled differently.
    function magicOpClass(name) {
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
    const MAGIC_MESSAGE_START = /^(error|sorry|invalid|unknown|cannot|can't|could not|couldn't|unable|failed|malformed|unsupported|no valid|no matches|nothing|you can only|you need|you must|must supply|please|enter |insert |try |unexpected|this operation|incorrect|expected|not |requires?|missing|input|output|the input|the output|the key|the values|key should|incorrect hash|the data|the file)\b/i;
    // Phrasing that is only ever an operation talking, so it is rejected at any length — a unit
    // list can run to a thousand characters of perfectly good English and still be a complaint.
    const MAGIC_MESSAGE_ANY = /\b(one of the following|must be one of|is not a valid|not a valid|does not appear to be|must in the format|invalid key length|invalid nonce length|no key (entered|provided)|exceeds the maximum|must be at least|must be at most|must be less than|is not supported|could not be decoded|cannot be decoded|failed to decode)\b/i;
    const MAGIC_MESSAGE_PHRASE = /\b(does not|doesn't|do not|is not in|is not a\b|is not an\b|are not|was not|must be|must in\b|must contain|must match|appear to be|appears to be|not a valid|is not valid|not enough|need at least|need \d+ (bytes|bits|characters|arguments?)|could not|cannot|can't|unable to|failed to|must supply|must use|each row|out of range|too small|too large|please (enter|provide|specify|supply)|is required|are required|is unsupported|not supported|no match|no key|no input|no data|no valid|invalid|unsupported|malformed|truncated|overflow|underflow|ambiguous|not found|unknown|missing|unexpected|0 bytes|\d+ bytes long)\b/i;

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
        return rank === undefined ? MAGIC_COMMON_CIPHERS.length : rank;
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
        [/no j\b/i, 1]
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
    function magicCap(score, rule, {opName, text, knownWords, knownRatio, tokens, scriptFinding}) {
        if (rule === "encoder") return magicOpClass(opName) === "encode" ? Math.min(score, MAGIC_ENCODER_CAP) : score;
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
            return text.trim().length < floor ? Math.min(score, 20) : score;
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

    function scoreMagicResult(text, inputText, opName = "") {
        const notes = [];
        if (!text) return {score: -999, notes: ["empty"]};
        if (text === inputText) return {score: -500, notes: ["unchanged"]};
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
        const analysis = spaced || text;
        const wordSpaces = scriptPath ? profile.spaces : (spaced ? (spaced.match(/\s/g) || []).length : spaces);
        const tokens = scriptPath ? (analysis.match(MAGIC_UNICODE_WORD) || []) : (analysis.match(MAGIC_WORD) || []);
        const techWords = scriptPath ? 0 : tokens.filter(word => MAGIC_TECH_WORDS.has(word.toLowerCase())).length;
        if (techWords >= 3 || (techWords >= 2 && techWords / Math.max(1, tokens.length) >= 0.4)) {
            return {score: -999, notes: ["message, not data"]};
        }
        if (spaced) notes.push("hidden word breaks");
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
        const magicEvidence = {opName, text, knownWords, knownRatio, tokens: tokens.length, scriptFinding};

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
            const lower = text.toLowerCase();
            let bigramHits = 0;
            for (const bigram of MAGIC_BIGRAMS) {
                let at = -1;
                while ((at = lower.indexOf(bigram, at + 1)) >= 0) bigramHits++;
            }

            // Six independent signals, weighted, so no single lucky measurement can carry a result:
            // readable characters, an English letter mix, common letter pairs, real words, letters
            // grouped into words at all, and sentence shape.
            const readable = clamp(printable / total, 0, 1);
            const monogram = monogramScore(text);
            const bigramDensity = clamp(bigramHits / Math.max(6, letters) / 0.32, 0, 1);
            const words = wordEvidenceScore(tokens);
            const shape = wordShapeScore(tokens, wordSpaces, total);
            const structure = clamp(
                (tokens.length >= 2 ? 0.4 : 0) +
                (tokens.length >= 2 && wordSpaces >= tokens.length - 1 ? 0.2 : 0) +
                (/[.!?]/.test(trimmed) ? 0.2 : 0) +
                (/^[A-Z][a-z]/.test(trimmed) || /[.!?]\s+[A-Z]/.test(trimmed) ? 0.2 : 0), 0, 1);
            const digitPenalty = clamp(1 - (digits / Math.max(1, total)) * 1.8, 0, 1);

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
            if (/^[A-Z ]{8,}$/.test(trimmed) && tokens.length >= 2) {
                score += 3;
                notes.push("uppercase text");
            }
            if (control > total * 0.1) score -= 60;
            if (printable / total < 0.75) score -= 120;
            // Random-looking bytes carry no message even when every character is printable.
            const entropy = shannonEntropy(text.slice(0, 400));
            if (entropy > 4.5) score -= (entropy - 4.5) * 12;
            branchFeatures = {
                readable, scriptCoherence: 0, shape, structure, entropy, digitPenalty,
                monogram, bigram: bigramDensity, words, longWords,
                uppercase: /^[A-Z ]{8,}$/.test(trimmed)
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
        if (magicOpClass(opName) === "encode") {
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
        const reads = structural || scriptFinding || shortReading || (knownWords >= 2 && knownRatio >= 0.55);
        const features = {
            ...branchFeatures,
            total, letters, spaces, digits, printable, control,
            tokens: tokens.length, knownWords, knownRatio, shortWords, shortReading, scriptPath,
            structural, codeish, documentMarkup, pemEnvelope, scriptFinding,
            expansion: inputText ? total / Math.max(1, inputText.length) : 1
        };
        return {score, notes, knownWords, knownRatio, structural, scriptFinding, reads, features};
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
    function magicAffineVariants(name) {
        if (name !== "Affine Cipher Decode") return [];
        const out = [];
        for (const a of [3, 5, 7, 9, 11, 15, 17, 19, 21, 23, 25]) {
            for (let b = 0; b <= 25; b++) {
                out.push({op: name, args: [a, b], label: `${name} (a ${a}, b ${b})`});
            }
        }
        return out;
    }

    // Rail Fence has no key crib, but its rail count is a small number: 2 is the default and
    // the Caesar sweep's territory; try 3..12 at offset 0. A key longer than the input is an
    // ordinary failed bake and is dropped by the probe's error check.
    function magicRailFenceVariants(name) {
        if (name !== "Rail Fence Cipher Decode") return [];
        const out = [];
        for (let key = 3; key <= 12; key++) {
            out.push({op: name, args: [key, 0], label: `${name} (key ${key})`});
        }
        return out;
    }

    // Triliteral Decode's default is Automatic detection, so one candidate has to stand for
    // six tables and six symbol orders. Probing the named tables individually both lets the
    // row say which table read the input ("Cardan") and keeps a bad automatic pick from
    // hiding a correct manual one. The auto candidate still runs, after these.
    const MAGIC_TRILITERAL_VARIANTS = ["Base 3 (space=CCC)", "Base 3 (space=AAA)", "Frederici", "Cardan", "Vigenere", "Wilkins"];
    function magicTriliteralVariants(name, meta) {
        if (name !== "Triliteral Cipher Decode") return [];
        const defaults = meta.defaults || [];
        return MAGIC_TRILITERAL_VARIANTS.map(variant => {
            const args = defaults.slice();
            args[2] = variant;
            return {op: name, args, label: `${name} (${variant})`};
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

    // With a key in hand the keyed ciphers stop being unguessable: a Vigenère or Beaufort decode
    // with the right key lands on text, which is exactly the evidence the scorer looks for. The
    // keyed pass is added beside the ordinary one rather than replacing it, so a cryptogram that
    // never needed a key still finds its answer, and both fill one ranking.
    function magicKeyedVariants(name, meta, key) {
        if (!key) return [];
        const index = magicKeyArgIndex(meta);
        if (index < 0) return [];
        const args = (meta.defaults || []).slice();
        args[index] = key;
        return [{op: name, args, label: `${name} (key)`, keyed: true}];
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
        const own = String(userKey || "").trim().toUpperCase();
        const out = [];
        const add = (name, key, label, recovered = false) => {
            const meta = ops()[name];
            if (!meta || !Array.isArray(meta.defaults)) return;
            if (own && String(key).toUpperCase() === own) return;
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
    const MAGIC_STEG_CARRIERS = new Map([
        ["OpenStego Extract", ["png", "jpeg", "gif", "bmp"]],
        ["JPHide / JPSeek Extract", ["jpeg"]],
        ["JSteg Extract", ["jpeg"]],
        ["JSteg-Shell Extract", ["jpeg"]],
        ["F5 Extract", ["jpeg"]],
        ["SilentEye Extract", ["bmp", "wav", "jpeg"]],
        ["Stegpy Extract", ["png", "bmp", "webp", "wav", "jpeg", "mp4"]],
        ["SNOW Extract", ["text"]],
        ["Gifshuffle Extract", ["gif"]],
        ["StegoLSB Image Extract", ["png", "bmp"]],
        ["Hide4PGP Extract", ["bmp", "wav", "voc"]],
        ["DIIT Extract", ["png"]],
        ["Hide In Picture Extract", ["bmp", "gif"]],
        ["zwsp-steg Extract", ["text"]],
        ["PDFStego Extract", ["pdf"]],
        ["pdf_hide Extract", ["pdf"]],
        ["Steg Extract", ["text"]],
        ["StegFS Extract", []],
        ["OutGuess Extract", ["jpeg"]],
        ["StegoShare Extract", ["png", "gif", "bmp", "jpeg", "zip"]],
        ["HiddenWave Extract", ["wav"]],
        ["Stegano Extract", ["png"]],
        ["wbStego4open Extract", ["bmp", "text", "pdf"]],
        ["StegCloak Extract", ["text"]],
        ["WavSteg Extract", ["wav"]],
        ["DeepSound Extract", ["wav", "flac", "ape"]],
        ["Steghide Extract", ["jpeg", "bmp", "wav", "au"]],
        ["Stegify/CloackedPixel/LSBSteg Extract", ["png", "bmp"]],
        ["StegoSuite Extract", ["bmp", "png", "gif", "jpeg"]],
        ["HStego Extract", ["png", "pgm", "tiff", "jpeg"]],
        ["MP3Stego Extract", ["mp3"]],
        ["StegX Extract", ["bmp", "png", "wav", "avi", "flv", "mp3"]],
        ["StegX (Delta-Sec) Extract", ["png"]],
        ["MobiStego Extract", ["png", "bmp", "gif", "jpeg"]]
    ]);
    // Base58 and Base62 turn the whole input into one big integer, so their cost grows far
    // faster than the input. A 94 KB PNG spent the whole 120-second probe budget inside To
    // Base62 and the sweep never finished, so those converters are left out of a large-input
    // sweep. Ordinary inputs still test them.
    const MAGIC_BIG_INTEGER_OPS = new Set(["To Base58", "From Base58", "To Base62", "From Base62"]);
    const MAGIC_BIG_INTEGER_LIMIT = 8 * 1024;
    /* What kind of carrier these bytes open as, by signature. "text" means mostly printable, and
     * "other" is anything Magic cannot name — which is exactly where a raw StegFS volume lands. */
    function magicCarrierKind(bytes) {
        if (!bytes || bytes.length < 12) return "text";
        const at = (offset, text) => {
            for (let i = 0; i < text.length; i++) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
            return true;
        };
        if (bytes[0] === 0x89 && at(1, "PNG")) return "png";
        if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
        if (at(0, "GIF8")) return "gif";
        if (at(0, "BM") && bytes[6] === 0 && bytes[7] === 0 && bytes[8] === 0 && bytes[9] === 0) return "bmp";
        if (at(0, "II*\0") || at(0, "MM\0*")) return "tiff";
        if (at(0, "P5") || at(0, "P2")) return "pgm";
        if (at(0, "RIFF")) {
            if (at(8, "WAVE")) return "wav";
            if (at(8, "AVI ")) return "avi";
            if (at(8, "WEBP")) return "webp";
        }
        if (at(0, "fLaC")) return "flac";
        if (at(0, "MAC ")) return "ape";
        if (at(0, ".snd")) return "au";
        if (at(0, "Creative Voice File")) return "voc";
        if (at(0, "%PDF")) return "pdf";
        if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5 || bytes[2] === 7)) return "zip";
        if (at(0, "FLV")) return "flv";
        if (at(4, "ftyp")) return "mp4";
        if (at(0, "ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return "mp3";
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
        for (const args of variants) {
            out.push({op: name, args: args.slice()});
            if (key && keyAt >= 0) {
                const withKey = args.slice();
                withKey[keyAt] = key;
                out.push({op: name, args: withKey, label: `${name} (key)`, keyed: true});
            }
        }
        return out;
    }

    function magicBaseCandidates(scope, includeSlow = true, key = "", carrier = "other", inputSize = 0, fileInput = false, includeEncoders = true, includeStego = true) {
        const textFile = fileInput && carrier === "text";
        const loaded = loadedModuleSet();
        const out = [];
        for (const [name, meta] of Object.entries(ops())) {
            if (meta.flowControl) continue;
            // Magic must not sweep itself: it is this wrapper, not a decode of the input.
            if (name === "Magic") continue;
            if (magicSweepExcluded(name)) continue;
            // Every operation is a candidate. The two include toggles are the only opt-outs:
            // slow/network operations and encoders, both on by default.
            if (!includeSlow && MAGIC_SKIP.has(name)) continue;
            if (scope === "Core module only" && meta.module !== "Default") continue;
            if (scope === "Loaded modules only" && !loaded.has(meta.module)) continue;
            const stego = magicStegoCandidates(name, meta, key, carrier);
            if (stego) {
                // A file is the carrier a stego extractor was built for, and a typed or computed
                // value is not one. A text file is still text, so it also goes on to the cipher
                // sweep below; a binary file is only asked about steganography.
                if (includeStego && fileInput) out.push(...stego);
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
            out.push(...magicKeyedVariants(name, meta, key));
            out.push(...magicTriliteralVariants(name, meta));
            out.push({op: name, args: meta.defaults || []});
            out.push(...magicAffineVariants(name));
            out.push(...magicRailFenceVariants(name));
            out.push(...magicShiftVariants(name, meta));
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
        let significant = 0;
        for (const ch of text) {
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

    function magicSymbolVariants(inputText) {
        return [
            ...magicMorseVariants(inputText),
            ...magicBaconVariants(inputText),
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
        const inputText = utf8(inputBytes).slice(0, 4000);
        if (!inputText) return [];
        const loaded = loadedModuleSet();
        const allowed = candidate => {
            const meta = ops()[candidate.op];
            if (!meta || meta.flowControl) return false;
            if (magicSweepExcluded(candidate.op)) return false;
            if (!includeSlow && MAGIC_SKIP.has(candidate.op)) return false;
            if (!includeEncoders && magicOpClass(candidate.op) === "encode") return false;
            if (scope === "Core module only" && meta.module !== "Default") return false;
            if (scope === "Loaded modules only" && !loaded.has(meta.module)) return false;
            return true;
        };
        return [
            ...magicRotVariants(inputText),
            ...magicBaseEncodingVariants(inputText),
            ...magicTranspositionVariants(inputText),
            ...magicPolyalphabeticVariants(inputText, key),
            ...magicSymbolVariants(inputText)
        ].filter(allowed);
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
            if (!includeSlow && MAGIC_SKIP.has(name)) continue;
            if (scope === "Core module only" && meta.module !== "Default") continue;
            if (scope === "Loaded modules only" && !loaded.has(meta.module)) continue;
            if (!includeEncoders && magicOpClass(name) === "encode") continue;
            // Text stego operations are fair game on a text carrier; binary extractors are
            // handled by the carrier-gated base pass and have no useful configs here.
            if (meta.module === "CipherFlowStego" && meta.inputType !== "string") continue;
            const defaults = (meta.defaults || []).slice();
            const slots = [];
            for (let i = 0; i < (meta.args || []).length; i++) {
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
        return `${candidate.op}\u0000${JSON.stringify(candidate.args || [])}`;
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
        return Boolean(result.keyed) || / \(key\)$/.test(String(result.label || ""));
    }

    // The input's own quality, measured the same way as a result. An input that is itself noise
    // (a message, markup) scores below zero there, and is treated as zero rather than handing
    // every candidate a free pass.
    function magicInputQuality(inputText) {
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
        /^(?:invalid|unsupported|malformed|truncated|unexpected)\b/i,
        // "Missing argument: Key" is a refusal; "missing pieces of the map are in the attic" is a
        // message, so only the message's technical vocabulary counts here.
        /^(?:missing|required) (?:argument|input|option|key|parameter|field|value|data)\b/i,
        /^not (?:a valid|valid|enough|supported)\b/i,
        /^no (?:valid|matching|suitable)\b/i,
        // "Letter H is not included in LS47", and the same shape from other table ciphers.
        /\b(?:is|are) not (?:included|supported|allowed|recognised|recognized) in\b/i,
        /\bdoes not (?:fit|match|correspond)\b/i,
        // dCode's table ciphers return this as data rather than throwing: "Char 'l' at position
        // 6 not in alphabet". At depth 10, every config is probed, so an uncatalogued complaint
        // must not become a finding.
        /^char(?:acter)?\b.*\bnot in\b/i,
        /\bnot in (?:the )?alphabet\b/i,
        /\b(?:the )?(?:key|alphabet|input|ciphertext|plaintext|password|word|text) must (?:be|contain|have)\b/i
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
        "bacon", "tap", "document", "classical", "none"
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


    function rankMagicResults(results, inputText, limit = Infinity, memo = null, includeEncoders = true, identification = null) {
        const baseline = magicInputQuality(inputText);
        const best = new Map();
        for (const result of results) {
            if (!result.ok || !result.text) continue;
            // When encoders are turned off, a stale encoder row cannot slip past the
            // candidate filter if one is echoed back anyway.
            if (!includeEncoders && magicOpClass(result.op) === "encode") continue;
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
            if (stego) {
                const cut = text.search(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
                if (cut > 0) scoring = text.slice(0, cut);
            }
            // A live card re-ranks the whole pool several times a second. A row's score depends
            // only on its own text, so the sweep can cache it and make later paints cheap;
            // without this the repaints compete with the workers for the main thread.
            let scored = memo ? memo.get(result) : null;
            if (!scored) {
                scored = scoreMagicResult(scoring, inputText, result.op);
                if (memo) memo.set(result, scored);
            }
            if (scored.score <= -400 && !stego) continue;
            const {knownWords, structural, reads, scriptFinding} = scored;
            // Notes are added to below when a prior applies; the cached copy must not collect
            // the same line again on the next paint.
            const notes = scored.notes.slice();
            // One nudge per operation, then the same caps. A negative prior scales the score
            // down; a positive one adds points. Neither can lift a capped result above its
            // ceiling.
            const opPrior = MAGIC_OP_PRIOR.get(result.op) || 0;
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
                    text,
                    knownWords,
                    knownRatio: scored.knownRatio || 0,
                    tokens: (text.match(scriptFinding ? MAGIC_UNICODE_WORD : MAGIC_WORD) || []).length,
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
                !reportOnly && magicOpClass(result.op) !== "encode" &&
                magicFamilyFor(result.op) === identification.family);
            let familyApplied = 0;
            if (familyPrior) {
                const adjusted = magicApplyCaps(score + familyPrior, {
                    opName: result.op,
                    text,
                    knownWords,
                    knownRatio: scored.knownRatio || 0,
                    tokens: (text.match(scriptFinding ? MAGIC_UNICODE_WORD : MAGIC_WORD) || []).length,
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
            if (signatureMatch && text.trim().length < 8 && score < MAGIC_SIGNATURE_FLOOR) {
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
                    text,
                    knownWords,
                    knownRatio: scored.knownRatio || 0,
                    tokens: (text.match(scriptFinding ? MAGIC_UNICODE_WORD : MAGIC_WORD) || []).length,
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
                solid: !reportOnly && (knownWords > 0 || structural || scriptFinding) && magicOpClass(result.op) !== "encode",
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
            return unlimited.length ? [...unlimited].sort(byScore) : ranked.slice(0, 6);
        }
        // Encoders are an explicit opt-in: when one exists, keep a slot for it so turning the
        // option on still shows what it added, even when the decodes fill the count.
        const encoders = includeEncoders ? ranked.filter(row => magicOpClass(row.op) === "encode") : [];
        const reserve = encoders.length && !encoders.some(row => list.includes(row)) ? 1 : 0;
        const out = ranked.filter(row => row.tier || !row.reportOnly)
            .slice(0, Math.max(1, limit - reserve));
        for (const row of encoders) {
            if (out.length >= limit) break;
            if (!out.includes(row)) out.push(row);
        }
        return out.sort(byScore);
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
    const MAGIC_POOL_IDLE_MS = 60000;
    let magicPool = [];
    let magicPoolTimer = 0;
    let magicRunToken = 0;

    // A user stop owns the sweep: bump the token first so every in-flight worker knows its
    // rows are stale, then terminate the workers. The primary engine is reset too; the next
    // run starts a fresh one.
    function cancelMagicSweep() {
        magicRunToken++;
        stopMagicPool();
        config.primaryEngine?.cancelProbe();
    }
    function stopMagicPool() {
        clearTimeout(magicPoolTimer);
        magicPoolTimer = 0;
        for (const pooled of magicPool) {
            try { pooled.stop(); } catch { /* already gone */ }
        }
        magicPool = [];
    }
    function touchMagicPool() {
        clearTimeout(magicPoolTimer);
        magicPoolTimer = setTimeout(stopMagicPool, MAGIC_POOL_IDLE_MS);
    }
    async function magicPoolEngine(index, modules) {
        while (magicPool.length <= index) magicPool.push(new ChefEngine());
        const pooled = magicPool[index];
        await pooled.start();
        // Every worker needs the modules its own slice uses; the primary's cache does not help.
        for (const name of modules || []) await pooled.sendModule(name);
        return pooled;
    }
    // Four is only worth its memory when there is enough work to fill it. Below the cut-off
    // the sweep stays on the primary engine, where the fixed cost of starting a worker would
    // be larger than the slice itself.
    function magicChunkCount(count) {
        if (count < MAGIC_CHUNK_MIN) return 1;
        return Math.min(MAGIC_CHUNKS, Math.ceil(count / MAGIC_CHUNK_MIN));
    }
    async function probeMagic(input, candidates, modules, chunks, onProgress) {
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
        touchMagicPool();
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
        const key = typeof options.key === "string" ? options.key.trim() : "";
        const scope = String(options.scope || "Everything (loads every module)");
        // Every operation is swept by default. The two include options are opt-outs; an
        // omitted option must mean "include", not "skip".
        const includeSlow = options.includeSlow == null ? true : Boolean(options.includeSlow);
        const includeEncoders = options.includeEncoders == null ? true : Boolean(options.includeEncoders);
        const includeStego = options.includeStego == null ? true : Boolean(options.includeStego);
        const fileInput = Boolean(options.fileInput);
        // A large carrier is copied into every pool worker as a slice. When the host asks for
        // one chunk, the whole sweep stays on the primary engine and the carrier is copied once.
        const maxChunks = Math.max(1, Math.floor(Number(options.maxChunks) || 0));
        const depth = magicSearchDepth(options.depth == null ? 5 : options.depth);
        const buffer = inputBytes.buffer.slice(inputBytes.byteOffset, inputBytes.byteOffset + inputBytes.byteLength);
        const inputText = utf8(inputBytes).slice(0, 4000);
        const carrier = magicCarrierKind(inputBytes);
        const baseCandidates = magicBaseCandidates(scope, includeSlow, key, carrier, inputBytes.length, fileInput, includeEncoders, includeStego);
        if (!baseCandidates.length) {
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

        const modulesFor = candidates => [...new Set(candidates.map(c => ops()[c.op]?.module).filter(m => m && m !== "Default"))];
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
            const keyed = key ? candidates.filter(c => c.keyed).length : 0;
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
        const baseRanked = rankMagicResults(baseResults, inputText, Infinity, null, includeEncoders);
        const wantsDeep = !cancelled && depth >= 2 && (depth >= 3 || magicRankIsWeak(baseRanked));
        if (wantsDeep) {
            const baseSeen = new Set(baseCandidates.map(magicCandidateKey));
            deepCandidates = magicDedupeCandidates(
                magicDeepCandidates(buffer, carrier, key, fileInput, scope, includeSlow, includeStego, includeEncoders),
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
        const primary = config.primaryEngine;
        if (!primary) return {bytes: null, files: null, error: "The engine is not running"};
        const inputBytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
        const buffer = inputBytes.buffer.slice(inputBytes.byteOffset, inputBytes.byteOffset + inputBytes.byteLength);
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
        "To Base64", "To Base32", "To Hex", "To Decimal", "To Binary", "To Octal",
        "To Charcode", "URL Encode", "To HTML Entity", "To Quoted Printable",
        "To Base58", "To Morse Code"
    ];

    function encoderCandidates(options = {}) {
        const key = typeof options.key === "string" ? options.key.trim() : "";
        const out = [];
        for (const [name, meta] of Object.entries(ops())) {
            if (!meta || magicOpClass(name) !== "encode") continue;
            if (meta.host || meta.flowControl) continue;
            if (MAGIC_SKIP.has(name) || MAGIC_NOISE.has(name)) continue;
            // A generator has nothing to encode: its output is the same whatever the input.
            if (/^Generate\b/i.test(name)) continue;
            // Only text in, text out can be an encoding of the input. The engine calls text
            // handed in as bytes "byteArray"; it is still text (URL Encode, To Octal).
            // Binary transforms (compression, archive writers) are dropped before the probe.
            if (!["string", "ArrayBuffer", "byteArray"].includes(meta.inputType)) continue;
            if (meta.outputType && meta.outputType !== "string") continue;
            const args = (meta.defaults || []).slice();
            // An argument without a default has no safe value to probe with.
            if ((meta.args || []).length && args.length < meta.args.length) continue;
            const keyAt = key ? magicKeyArgIndex(meta) : -1;
            if (keyAt >= 0) args[keyAt] = key;
            out.push({op: name, args, label: name, keyed: keyAt >= 0});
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
        const inputText = utf8(inputBytes).slice(0, 4000);
        const candidates = encoderCandidates({key});
        const modules = [...new Set(candidates.map(c => ops()[c.op]?.module).filter(m => m && m !== "Default"))];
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
        magicKeyedVariants,
        MAGIC_COMMON_POLY_KEYS,
        magicRecoverVigenereKeys,
        MAGIC_POLY_FAMILIES,
        magicPolyalphabeticVariants,
        MAGIC_STEG_CARRIERS,
        MAGIC_BIG_INTEGER_OPS,
        MAGIC_BIG_INTEGER_LIMIT,
        magicCarrierKind,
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
        normalizeEngineResult,
        dishBytes,
        dishFiles,
        UNPACK_SHARE,
        MAGIC_STALL_MS
    };
})(typeof window !== "undefined" ? window : globalThis);
