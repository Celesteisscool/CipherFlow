/* Build the Magic RL episode set -----------------------------------------------
 *   node dev/magic-train.mjs --build [--limit N] [--selfplay N]
 *   node dev/magic-train.mjs --train
 *   node dev/magic-train.mjs --auto [--episodes N] [--repeat K] [--seed N]
 *   node dev/magic-train.mjs --identify-build
 *   node dev/magic-train.mjs --identify-train
 *
 * This is the environment half of the reinforcement-learning reranker described in
 * plans/2026-12-09-magic-ml-reranker.md. It replays the 126 real corpus cases through
 * Magic's own candidate planners and adds procedural encode/decode episodes whose
 * answers are known to the generator. Nothing here ships; the output is local training
 * data under plans/magic-ml/.
 *
 * A case is stored as an episode: the input, the expected plaintext, and every retained
 * candidate row with the scorer's features. A row's reward is computed later from `y`
 * (the expected text) and `yOp` (the expected operation), so the builder never decides
 * a policy's score.
 */
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {bake} from "cyberchef";
import {allOps, renderModule, MODULE_NAME} from "./dcode/payload.mjs";

// CyberChef's bake() adds an uncaughtException/unhandledRejection pair per call, and a
// curriculum makes thousands of calls. This only affects this dev process.
process.setMaxListeners(64);

const HERE = new URL(".", import.meta.url);
const META = JSON.parse(fs.readFileSync(new URL("./meta.json", HERE), "utf8"));
const CORPUS = JSON.parse(fs.readFileSync(new URL("../assets/magic-corpus.json", HERE), "utf8"));
const OUT_DIR = new URL("../plans/magic-ml/", HERE);
const EPISODES_PATH = new URL("./episodes.json", OUT_DIR);
const SEED = 20261209;
const CHUNK = 300;
const EXEC_CAP = 1000;
const CONCURRENCY = 8;

// The dCode operations are serialised into the worker; evaluate the same source here so
// the generator can run their encoders and decoders in Node.
globalThis.self = {OperationConfig: {}, OpModules: {}, postMessage() {}};
(0, eval)(fs.readFileSync(new URL("./magic-core.js", HERE), "utf8"));
const magic = globalThis.CipherFlowMagic;
magic.configure({ops: META.ops});
(0, eval)(renderModule());
const dcodeRegistry = globalThis.self.OpModules[MODULE_NAME];
const dcodeSpecs = new Map(allOps().map(spec => [spec.name, spec]));

/* ---------------------------------------------------------------- utilities */

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function hashSeed(text) {
    let hash = 2166136261;
    for (const ch of String(text)) {
        hash ^= ch.codePointAt(0);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function shuffle(list, rng) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

const normal = value => String(value == null ? "" : value).replace(/\r\n/g, "\n").trim();
const previewKey = value => normal(value).replace(/\s+/g, " ").toLowerCase();
const isPositive = (text, expect) => {
    const got = normal(text);
    const want = normal(expect);
    return Boolean(want) && (got === want || got.startsWith(want));
};

function looksText(value, max = 4000) {
    return typeof value === "string" && value.length > 0 && value.length <= max &&
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ue000-\uf8ff\ufffc-\uffff]/.test(value);
}

function withTimeout(promise, ms) {
    let timer;
    const limit = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
        if (timer.unref) timer.unref();
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    async function worker() {
        while (true) {
            const index = next++;
            if (index >= items.length) return;
            out[index] = await fn(items[index], index);
        }
    }
    await Promise.all(Array.from({length: Math.min(limit, items.length)}, () => worker()));
    return out;
}

// The corpus groups operations with the same regexes; using the same labels keeps a
// case's own family first in the candidate order.
function familyFor(name) {
    const op = String(name || "");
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

/* ---------------------------------------------------------------- execution */

function dcodeArgs(spec, overrides) {
    if (Array.isArray(overrides)) return overrides.slice();
    return (spec.args || []).map(arg =>
        overrides && Object.prototype.hasOwnProperty.call(overrides, arg.name) ? overrides[arg.name] : arg.value);
}

async function callAny(op, input, args) {
    const spec = dcodeSpecs.get(op);
    if (spec) {
        const Engine = dcodeRegistry[op];
        if (!Engine) throw new Error(`no dCode operation ${op}`);
        const value = new Engine().run(String(input), dcodeArgs(spec, args));
        return value == null ? null : String(value);
    }
    const dish = await bake(input, [{op, args: args || []}]);
    return dish == null ? null : String(dish);
}

const TEXT_INPUT = new Set(["string", "byteArray", "ArrayBuffer"]);
// From Base64, ROT13 and their siblings report byteArray rather than string, so a
// string-only output filter would throw away most of the encoding family. These are
// the output types whose String() form is still text; everything else is executed but
// discarded by looksText.
const TEXT_OUTPUT = new Set(["string", "byteArray", "ArrayBuffer", "html", "JSON"]);

// The same report filter the corpus generator uses: a parser, a listing or a table is not
// a decode, and several of them load native/wasm helpers that abort Node instead of throwing.
function isReport(name) {
    return /^(parse|analyse|analyze|extract|show|detect|scan|generate all|hex to pem|entropy|index of coincidence|frequency distribution|scatter chart|hex density chart|numberwang|hamming distance|render image|play media|syntax highlighter|magic)\b/i.test(name) ||
        /brute.?force|substitute|power set|get all casings|raw inflate|http request|dns over https|sleep|get time|generate uuid|pseudo-random|bcrypt|scrypt|argon2|bombe|colossus|yara|optical character|extract files|scan for embedded files/i.test(name);
}

// Capstone and the image/codec helpers abort the whole Node process rather than returning an
// error. MAGIC_SKIP covers the crypto/key ones; these are the remaining names to avoid.
const NODE_UNSAFE = /\b(?:disassemble|assemble)\b|\bimage\b|\bmedia\b/i;

function candidateAllowed(candidate) {
    const meta = META.ops[candidate.op];
    if (!meta || meta.flowControl) return false;
    if (meta.module === "CipherFlowStego") return false;
    if (magic.MAGIC_NOISE.has(candidate.op) || magic.MAGIC_SKIP.has(candidate.op)) return false;
    if (isReport(candidate.op) || NODE_UNSAFE.test(candidate.op)) return false;
    if (!TEXT_INPUT.has(meta.inputType) || !TEXT_OUTPUT.has(meta.outputType)) return false;
    return magic.magicOpClass(candidate.op) !== "encode";
}

function candidatesFor(input) {
    const bytes = new TextEncoder().encode(input);
    const base = magic.magicBaseCandidates(
        "Everything (loads every module)", false, "", "text", bytes.length, false, false, true);
    const deep = magic.magicDeepCandidates(
        bytes, "text", "", false, "Everything (loads every module)", false, true, false);
    return magic.magicDedupeCandidates([...base, ...deep].filter(candidateAllowed));
}

function orderedCandidates(input, family, id, expectedOp) {
    const rng = mulberry32(hashSeed(id));
    // The keyspace cases label Affine/Bifid by the test family rather than by the operation's
    // regex family, so the expected operation's own variants go first. This only changes the
    // order candidates are executed in (and therefore which ones survive the 1,000 cap); the
    // pool itself is still the unmodified planner output, with no expected args injected.
    const preferred = [];
    const own = [];
    const rest = [];
    for (const candidate of candidatesFor(input)) {
        const bucket = expectedOp && candidate.op === expectedOp
            ? preferred
            : familyFor(candidate.op) === family ? own : rest;
        bucket.push(candidate);
    }
    return [...shuffle(preferred, rng), ...shuffle(own, rng), ...shuffle(rest, rng)];
}

async function executeCandidate(candidate, input) {
    let text;
    try {
        text = await withTimeout(callAny(candidate.op, input, candidate.args), 5000);
    } catch {
        return null;
    }
    if (text == null || !looksText(text, 4000) || text === input) return null;
    if (magic.magicIsRefusal(text)) return null;
    const scored = magic.scoreMagicResult(text, input, candidate.op);
    if (!scored.features || scored.score <= -400) return null;
    return {
        op: candidate.op,
        label: candidate.label || candidate.op,
        args: candidate.args || [],
        keyed: Boolean(candidate.keyed),
        recoveredKey: Boolean(candidate.recoveredKey),
        text,
        score: scored.score,
        features: scored.features
    };
}

/* ---------------------------------------------------------------- episodes */

async function buildEpisode({id, source, family, input, expect, expectedOp, keepUnreachable = false}) {
    let ordered;
    try {
        ordered = orderedCandidates(input, family, id, expectedOp);
    } catch (err) {
        console.warn(`  ${id}: candidate planning failed: ${err.message}`);
        if (!keepUnreachable) return null;
        return {id, source, family, input, expect, expectedOp: expectedOp || "", reachable: false, results: []};
    }
    const retained = [];
    let matched = false;
    for (let start = 0; start < ordered.length && start < EXEC_CAP && !matched; start += CHUNK) {
        const chunk = ordered.slice(start, Math.min(start + CHUNK, ordered.length, EXEC_CAP));
        const rows = await mapLimit(chunk, CONCURRENCY, candidate => executeCandidate(candidate, input));
        for (const row of rows) if (row) retained.push(row);
        matched = retained.some(row => isPositive(row.text, expect));
    }
    // One row per distinct text, keeping the highest score, exactly as the ranker dedupes.
    const best = new Map();
    for (const row of retained) {
        const key = previewKey(row.text);
        const seen = best.get(key);
        if (!seen || row.score > seen.score) best.set(key, row);
    }
    const results = [...best.values()]
        .sort((a, b) => b.score - a.score)
        .map(row => ({
            ...row,
            y: isPositive(row.text, expect),
            yOp: Boolean(expectedOp) && row.op === expectedOp,
            context: {
                opClass: magic.magicOpClass(row.op),
                opPrior: magic.MAGIC_OP_PRIOR.get(row.op) || 0,
                keyed: Boolean(row.keyed),
                recovered: Boolean(row.recoveredKey),
                stego: false,
                carrier: false
            }
        }));
    const reachable = results.some(row => row.y);
    if (!reachable && !keepUnreachable) return null;
    return {id, source, family, input, expect, expectedOp: expectedOp || "", reachable, results};
}

async function buildReal(limit) {
    const cases = limit ? CORPUS.cases.slice(0, limit) : CORPUS.cases;
    const out = [];
    for (let i = 0; i < cases.length; i++) {
        const item = cases[i];
        const episode = await buildEpisode({
            id: item.id,
            source: "corpus",
            family: item.family,
            input: item.input,
            expect: item.expect,
            expectedOp: item.op,
            keepUnreachable: true
        });
        out.push(episode);
        console.log(`  real ${i + 1}/${cases.length}: ${item.id} · ${episode.results.length} row(s)` +
            (episode.reachable ? "" : " · unreachable"));
    }
    return out;
}

/* ---------------------------------------------------------- procedural cases */

const PLAINTEXTS = [
    "Attack at dawn. Meet me by the old bridge.",
    "The quick brown fox jumps over the lazy dog.",
    "Hello, world! This is a hidden message.",
    "We meet at the old mill tonight at seven.",
    "The password is swordfish and the door is open.",
    "Meet agent 13 at the station before noon.",
    "A river of silver runs under the dark bridge.",
    "Do not trust the man in the red coat.",
    "The treasure is buried beneath the fourth tree.",
    "Send help before the storm reaches the harbor.",
    "This message will self destruct in five minutes.",
    "The eagle has landed and the garden is quiet.",
    "Attack at dawn??? Meet me by the old bridge."
];

function recipes() {
    const out = [];
    const add = (id, family, encode, decode, encodeArgs = [], decodeArgs = []) => {
        if (!META.ops[encode] || !META.ops[decode]) return;
        out.push({id, family, encode, decode, encodeArgs, decodeArgs});
    };
    for (const amount of [3, 5, 7, 9, 13, 15, 19, 21, 25]) {
        add(`rot13-${amount}`, "rot", "ROT13", "ROT13",
            [true, true, false, amount], [true, true, false, (26 - amount) % 26]);
    }
    for (const amount of [13, 20, 30, 40, 47, 60, 70]) {
        add(`rot47-${amount}`, "rot", "ROT47", "ROT47", [amount], [94 - amount]);
    }
    add("rot8000", "rot", "ROT8000", "ROT8000");
    add("rot18", "rot", "ROT18", "ROT18");
    add("base64-standard", "encoding", "To Base64", "From Base64",
        ["A-Za-z0-9+/="], ["A-Za-z0-9+/=", true, false]);
    add("base64-url", "encoding", "To Base64", "From Base64",
        ["A-Za-z0-9-_"], ["A-Za-z0-9-_", true, false]);
    add("base32-standard", "encoding", "To Base32", "From Base32",
        ["A-Z2-7="], ["A-Z2-7=", true]);
    add("base32-hex", "encoding", "To Base32", "From Base32",
        ["0-9A-V="], ["0-9A-V=", true]);
    add("base85-standard", "encoding", "To Base85", "From Base85",
        ["!-u"], ["!-u", true, "z"]);
    add("base85-z85", "encoding", "To Base85", "From Base85",
        ["0-9a-zA-Z.\\-:+=^!/*?&<>()[]{}@%$#"], ["0-9a-zA-Z.\\-:+=^!/*?&<>()[]{}@%$#", true, ""]);
    add("base58-bitcoin", "encoding", "To Base58", "From Base58",
        ["123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"],
        ["123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", true]);
    add("base58-ripple", "encoding", "To Base58", "From Base58",
        ["rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz"],
        ["rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz", true]);
    for (const [a, b] of [[5, 8], [7, 3], [11, 6], [17, 20]]) {
        add(`affine-${a}-${b}`, "classical", "Affine Cipher Encode", "Affine Cipher Decode", [a, b], [a, b]);
    }
    for (const key of [4, 7, 11]) {
        add(`rail-${key}`, "transposition", "Rail Fence Cipher Encode", "Rail Fence Cipher Decode",
            [key, 0], [key, 0]);
    }
    for (const key of ["LEMON", "SECRET", "CIPHER"]) {
        add(`vigenere-${key}`, "polyalphabetic", "Vigenère Encode", "Vigenère Decode", [key], [key]);
    }
    for (const key of ["KEY", "SECRET"]) {
        add(`bifid-${key}`, "polyalphabetic", "Bifid Cipher Encode", "Bifid Cipher Decode", [key], [key]);
    }
    add("bacon-ab", "bacon", "Bacon Cipher Encode", "Bacon Cipher Decode",
        ["Standard (I=J and U=V)", "A/B", false, false],
        ["Standard (I=J and U=V)", "A/B", false]);
    add("bacon-invert", "bacon", "Bacon Cipher Encode", "Bacon Cipher Decode",
        ["Standard (I=J and U=V)", "A/B", false, true],
        ["Standard (I=J and U=V)", "A/B", true]);
    add("beaufort-secret", "polyalphabetic", "Beaufort Cipher Encode", "Beaufort Cipher Decode",
        {Key: "SECRET"}, {Key: "SECRET"});
    add("variant-beaufort-secret", "polyalphabetic",
        "Variant Beaufort Cipher Encode", "Variant Beaufort Cipher Decode",
        {Key: "SECRET"}, {Key: "SECRET"});
    add("porta-porta", "polyalphabetic", "Porta Cipher Encode", "Porta Cipher Decode",
        {Key: "PORTA"}, {Key: "PORTA"});
    add("gronsfeld-42", "polyalphabetic", "Gronsfeld Cipher Encode", "Gronsfeld Cipher Decode",
        {"Numeric key": "42"}, {"Numeric key": "42"});
    add("columnar-padded", "transposition",
        "Columnar Transposition Encode (padded)", "Columnar Transposition Decode (padded)",
        {Key: "SECRET"}, {Key: "SECRET"});
    add("columnar-irregular", "transposition",
        "Columnar Transposition Encode (irregular)", "Columnar Transposition Decode (irregular)",
        {Key: "CODE"}, {Key: "CODE"});
    add("scytale-6", "transposition", "Scytale Cipher Encode", "Scytale Cipher Decode",
        {"Letters per turn": 6}, {"Letters per turn": 6});
    add("scytale-8", "transposition", "Scytale Cipher Encode", "Scytale Cipher Decode",
        {"Letters per turn": 8}, {"Letters per turn": 8});
    add("tap-digits", "tap", "Tap Code Encode", "Tap Code Decode",
        {Format: "Digits", Order: "Column then Row"}, {Format: "Digits", Order: "Column then Row"});
    add("tap-dots", "tap", "Tap Code Encode", "Tap Code Decode",
        {Format: "Dots", Order: "Row then Column (by default)"},
        {Format: "Dots", Order: "Row then Column (by default)"});
    add("morse-standard", "morse", "Morse Encode", "Morse Decode",
        {Variant: "Standard", Separator: "/"}, {Variant: "Standard", Separator: "/"});
    add("morse-reverse", "morse", "Morse Encode", "Morse Decode",
        {Variant: "Reverse sequence", Separator: "/"}, {Variant: "Reverse sequence", Separator: "/"});
    add("morse-pipe", "morse", "Morse Encode", "Morse Decode",
        {Variant: "Standard", Separator: "|"}, {Variant: "Standard", Separator: "|"});
    add("route", "transposition", "Route Cipher Encode", "Route Cipher Decode",
        {Columns: 5, "Rows (0 = as many as needed)": 9},
        {Columns: 5, "Rows (0 = as many as needed)": 9});
    return out;
}

const RECIPE_LIST = recipes();

async function buildProceduralSpecs(cap) {
    const specs = [];
    const seen = new Set();
    const recipeList = recipes();
    for (let p = 0; p < PLAINTEXTS.length && specs.length < cap; p++) {
        const plaintext = PLAINTEXTS[p];
        for (const recipe of recipeList) {
            if (specs.length >= cap) break;
            let encoded;
            let decoded;
            try {
                encoded = await withTimeout(callAny(recipe.encode, plaintext, recipe.encodeArgs), 5000);
                if (!looksText(encoded, 4000) || encoded === plaintext) continue;
                decoded = await withTimeout(callAny(recipe.decode, encoded, recipe.decodeArgs), 5000);
            } catch {
                continue;
            }
            if (!looksText(decoded, 1200) || decoded === encoded) continue;
            const key = encoded + "\u0000" + decoded;
            if (seen.has(key)) continue;
            seen.add(key);
            specs.push({
                id: `self-${recipe.id}-${p}`,
                source: "selfplay",
                family: recipe.family,
                input: encoded,
                expect: decoded,
                expectedOp: recipe.decode
            });
        }
    }
    return specs;
}

async function buildSelfplay(cap) {
    const specs = await buildProceduralSpecs(cap);
    const out = [];
    for (let i = 0; i < specs.length; i++) {
        const episode = await buildEpisode({...specs[i], keepUnreachable: false});
        if (episode) out.push(episode);
        if ((i + 1) % 25 === 0 || i === specs.length - 1) {
            console.log(`  selfplay ${i + 1}/${specs.length} · ${out.length} kept`);
        }
    }
    return out;
}

/* ---------------------------------------------------------------- reporting */

function summarize(episodes) {
    const rows = episodes.flatMap(episode => episode.results);
    const reward = {"0": 0, "0.3": 0, "1": 0};
    for (const row of rows) reward[row.y ? "1" : row.yOp ? "0.3" : "0"]++;
    const families = new Map();
    for (const episode of episodes) {
        const bucket = families.get(episode.family) || {episodes: 0, reachable: 0};
        bucket.episodes++;
        if (episode.reachable) bucket.reachable++;
        families.set(episode.family, bucket);
    }
    return {
        episodes: episodes.length,
        reachable: episodes.filter(episode => episode.reachable).length,
        rows: rows.length,
        positives: rows.filter(row => row.y).length,
        reward,
        families: Object.fromEntries([...families.entries()].sort((a, b) => a[0].localeCompare(b[0])))
    };
}

/* ---------------------------------------------------------------- training */

const MODEL_PATH = new URL("./magic-model.js", HERE);
const RL_FOLDS = 5;
// --train keeps these fixed. --auto flattens tau and raises the draw count so the eight
// samples stop collapsing onto one action and the policy actually gets a gradient.
let RL_TAU = 10;
const RL_OUTPUT_SCALE = 2;
const RL_MAX_DELTA = 8;
let RL_SAMPLES = 8;
const RL_BATCH = 16;
const RL_EPOCHS = 40;
let RL_LR = 0.02;
const RL_L2 = 1e-4;
const RL_ENTROPY = 0.01;
const AUTO_TAU = 30;
const AUTO_SAMPLES = 12;
const AUTO_LR = 0.2;
const AUTO_REPEAT = 12;
const FEATURE_COUNT = magic.MAGIC_MODEL_FEATURES.length;

const clampValue = (value, min, max) => Math.min(max, Math.max(min, value));
const round1 = value => Math.round(value * 10) / 10;
const percent = value => `${(value * 100).toFixed(1)}%`;

// The score the production ranker starts from: raw score with the operation prior applied
// (negative priors scale it, positive ones add), then the keyed lift and the same caps. This is
// what the policy's delta is added to at inference time.
function productionBase(row) {
    const opPrior = row.context.opPrior || 0;
    const keyed = Boolean(row.context.keyed || row.context.recovered);
    if (!opPrior && !keyed) return row.score;
    const tokens = (row.text.match(row.features.scriptFinding ? magic.MAGIC_UNICODE_WORD : magic.MAGIC_WORD) || []).length;
    let score = magic.magicApplyPrior(row.score, opPrior);
    if (keyed) score += magic.MAGIC_KEYED_PRIOR;
    return magic.magicApplyCaps(score, {
        opName: row.op,
        text: row.text,
        knownWords: row.features.knownWords || 0,
        knownRatio: row.features.knownRatio || 0,
        tokens,
        structural: Boolean(row.features.structural),
        scriptFinding: Boolean(row.features.scriptFinding)
    });
}

function prepareEpisode(episode, index) {
    const inputQuality = magic.magicInputQuality(episode.input);
    const entries = episode.results.map(row => {
        const context = {
            ...(row.context || {}),
            gain: row.score - inputQuality,
            inputQuality
        };
        const vector = magic.magicModelVector(
            {score: row.score, features: row.features}, context);
        return {
            row,
            vector,
            base: productionBase(row),
            reward: row.y ? 1 : row.yOp ? 0.3 : 0,
            z: null
        };
    });
    const ranked = entries.map((_, i) => i).sort((a, b) => entries[b].base - entries[a].base);
    const actions = ranked.slice(0, 40);
    for (let i = 0; i < entries.length; i++) {
        if (entries[i].row.y && !actions.includes(i)) actions.push(i);
    }
    return {...episode, index, inputQuality, entries, actions};
}

function loadTrainingEpisodes() {
    const data = JSON.parse(fs.readFileSync(EPISODES_PATH, "utf8"));
    if (!Array.isArray(data.episodes) || !data.episodes.length) {
        throw new Error("episodes.json has no episodes");
    }
    return data.episodes.map(prepareEpisode);
}

function fitScaler(episodes) {
    const sum = new Float64Array(FEATURE_COUNT);
    const sumSq = new Float64Array(FEATURE_COUNT);
    let count = 0;
    for (const episode of episodes) {
        for (const entry of episode.entries) {
            for (let f = 0; f < FEATURE_COUNT; f++) {
                const value = entry.vector[f];
                sum[f] += value;
                sumSq[f] += value * value;
            }
            count++;
        }
    }
    const mean = new Float64Array(FEATURE_COUNT);
    const scale = new Float64Array(FEATURE_COUNT);
    for (let f = 0; f < FEATURE_COUNT; f++) {
        mean[f] = sum[f] / Math.max(1, count);
        const variance = Math.max(0, sumSq[f] / Math.max(1, count) - mean[f] * mean[f]);
        scale[f] = Math.sqrt(variance) || 1;
    }
    return {mean, scale};
}

function applyScaler(episodes, scaler) {
    for (const episode of episodes) {
        for (const entry of episode.entries) {
            const z = new Float64Array(FEATURE_COUNT);
            for (let f = 0; f < FEATURE_COUNT; f++) {
                z[f] = clampValue((entry.vector[f] - scaler.mean[f]) / (scaler.scale[f] || 1), -4, 4);
            }
            entry.z = z;
        }
    }
}

function deltaFor(weights, z) {
    let dot = 0;
    for (let f = 0; f < FEATURE_COUNT; f++) dot += weights[f] * z[f];
    return round1(clampValue(RL_OUTPUT_SCALE * dot, -RL_MAX_DELTA, RL_MAX_DELTA));
}

function policyFor(episode, weights) {
    const actions = episode.actions;
    const logits = actions.map(index =>
        episode.entries[index].base + deltaFor(weights, episode.entries[index].z));
    const max = Math.max(...logits);
    let total = 0;
    const probs = logits.map(logit => {
        const value = Math.exp((logit - max) / RL_TAU);
        total += value;
        return value;
    });
    for (let i = 0; i < probs.length; i++) probs[i] /= total;
    const meanZ = new Float64Array(FEATURE_COUNT);
    for (let a = 0; a < actions.length; a++) {
        const z = episode.entries[actions[a]].z;
        for (let f = 0; f < FEATURE_COUNT; f++) meanZ[f] += probs[a] * z[f];
    }
    return {probs, meanZ};
}

function episodeGradient(episode, weights, gradient, rng, forcePositive = false) {
    const actions = episode.actions;
    const {probs, meanZ} = policyFor(episode, weights);
    const draws = [];
    for (let k = 0; k < RL_SAMPLES; k++) {
        const needle = rng();
        let acc = 0;
        let pick = probs.length - 1;
        for (let a = 0; a < probs.length; a++) {
            acc += probs[a];
            if (needle <= acc) {
                pick = a;
                break;
            }
        }
        draws.push({action: pick, reward: episode.entries[actions[pick]].reward});
    }
    if (forcePositive) {
        // A hard case can put the correct row far down the softmax, so random draws may
        // never touch it. Force it into every update; the reward is still the real
        // verifiable match, and inference never sees the answer.
        const positive = actions.findIndex(index => episode.entries[index].row.y);
        if (positive >= 0) {
            draws[Math.floor(rng() * draws.length)] = {
                action: positive,
                reward: episode.entries[actions[positive]].reward
            };
        }
    }
    const totalReward = draws.reduce((sum, draw) => sum + draw.reward, 0);
    const factor = RL_OUTPUT_SCALE / RL_TAU;
    for (const draw of draws) {
        const baseline = (totalReward - draw.reward) / (RL_SAMPLES - 1);
        const advantage = clampValue(draw.reward - baseline, -1, 1);
        const z = episode.entries[actions[draw.action]].z;
        for (let f = 0; f < FEATURE_COUNT; f++) {
            gradient[f] += factor * advantage * (z[f] - meanZ[f]) / RL_SAMPLES;
        }
    }
    // Entropy bonus: the same softmax gradient, with the sign that rewards a flatter policy.
    for (let a = 0; a < probs.length; a++) {
        if (probs[a] <= 0) continue;
        const logp = Math.log(probs[a]);
        const z = episode.entries[actions[a]].z;
        for (let f = 0; f < FEATURE_COUNT; f++) {
            gradient[f] -= RL_ENTROPY * factor * probs[a] * (z[f] - meanZ[f]) * logp;
        }
    }
}

function greedyAccuracy(episodes, weights) {
    let correct = 0;
    let total = 0;
    for (const episode of episodes) {
        if (!episode.actions.length) continue;
        let best = -Infinity;
        let bestEntry = null;
        for (const index of episode.actions) {
            const entry = episode.entries[index];
            const score = entry.base + deltaFor(weights, entry.z);
            if (score > best) {
                best = score;
                bestEntry = entry;
            }
        }
        total++;
        if (bestEntry && bestEntry.row.y) correct++;
    }
    return total ? correct / total : 0;
}

function trainPolicy(episodes, scaler, seed) {
    applyScaler(episodes, scaler);
    const weights = new Float64Array(FEATURE_COUNT);
    const first = new Float64Array(FEATURE_COUNT);
    const second = new Float64Array(FEATURE_COUNT);
    const rng = mulberry32(seed);
    let step = 0;
    for (let epoch = 1; epoch <= RL_EPOCHS; epoch++) {
        const order = shuffle(episodes, rng);
        for (let start = 0; start < order.length; start += RL_BATCH) {
            const batch = order.slice(start, start + RL_BATCH);
            const gradient = new Float64Array(FEATURE_COUNT);
            for (const episode of batch) episodeGradient(episode, weights, gradient, rng);
            step++;
            for (let f = 0; f < FEATURE_COUNT; f++) {
                const g = gradient[f] / batch.length - RL_L2 * weights[f];
                first[f] = 0.9 * first[f] + 0.1 * g;
                second[f] = 0.999 * second[f] + 0.001 * g * g;
                const mh = first[f] / (1 - Math.pow(0.9, step));
                const vh = second[f] / (1 - Math.pow(0.999, step));
                weights[f] -= RL_LR * mh / (Math.sqrt(vh) + 1e-8);
            }
        }
        if (epoch % 5 === 0 || epoch === RL_EPOCHS) {
            console.log(`    epoch ${String(epoch).padStart(2)}/${RL_EPOCHS} · greedy train top-1 ${percent(greedyAccuracy(episodes, weights))}`);
        }
    }
    return weights;
}

function hitRows(rows, expect) {
    const wanted = normal(expect);
    const top = rows[0];
    const got = top ? normal(top.preview) : "";
    const top1 = Boolean(top) && (got === wanted || got.startsWith(wanted));
    const wantKey = previewKey(expect);
    const top3 = top1 || rows.slice(0, 3).some(row => {
        const preview = previewKey(row.preview);
        return preview.startsWith(wantKey.slice(0, 80)) ||
            wantKey.startsWith(preview.slice(0, 80));
    });
    return {top1, top3};
}

function evaluateFold(episodes, model) {
    let baseTop1 = 0;
    let baseTop3 = 0;
    let modelTop1 = 0;
    let modelTop3 = 0;
    let fixed = 0;
    let broken = 0;
    for (const episode of episodes) {
        const results = episode.entries.map(entry => ({
            ok: true,
            op: entry.row.op,
            args: entry.row.args,
            text: entry.row.text,
            keyed: Boolean(entry.row.keyed),
            recoveredKey: Boolean(entry.row.recoveredKey),
            ms: 0
        }));
        globalThis.CipherFlowMagicModel = null;
        const baseline = hitRows(
            magic.rankMagicResults(results, episode.input, Infinity, null, false), episode.expect);
        globalThis.CipherFlowMagicModel = model;
        const learned = hitRows(
            magic.rankMagicResults(results, episode.input, Infinity, null, false), episode.expect);
        baseTop1 += baseline.top1 ? 1 : 0;
        baseTop3 += baseline.top3 ? 1 : 0;
        modelTop1 += learned.top1 ? 1 : 0;
        modelTop3 += learned.top3 ? 1 : 0;
        if (!baseline.top1 && learned.top1) fixed++;
        if (baseline.top1 && !learned.top1) broken++;
    }
    return {test: episodes.length, baseTop1, baseTop3, modelTop1, modelTop3, fixed, broken};
}

function modelFor(scaler, weights) {
    return {
        version: 1,
        features: magic.MAGIC_MODEL_FEATURES.slice(),
        mean: Array.from(scaler.mean),
        scale: Array.from(scaler.scale),
        weights: Array.from(weights),
        bias: 0,
        outputScale: RL_OUTPUT_SCALE,
        maxDelta: RL_MAX_DELTA
    };
}

function writeModelFile(episodes, scaler, weights, seed = SEED) {
    const fmt = values => `[${Array.from(values)
        .map(value => Number(value.toFixed(6))).join(", ")}]`;
    const source = `/* Generated by dev/magic-train.mjs --train. Do not hand-edit. */
globalThis.CipherFlowMagicModel = {
  version: 1,
  features: ${JSON.stringify(magic.MAGIC_MODEL_FEATURES)},
  mean: ${fmt(scaler.mean)},
  scale: ${fmt(scaler.scale)},
  weights: ${fmt(weights)},
  bias: 0,
  outputScale: ${RL_OUTPUT_SCALE},
  maxDelta: ${RL_MAX_DELTA},
  training: {algorithm: "reinforce", tau: ${RL_TAU}, episodes: ${episodes.length}, seed: ${seed}}
};
`;
    fs.writeFileSync(MODEL_PATH, source);
    return Buffer.byteLength(source);
}

function runTraining() {
    if (!fs.existsSync(EPISODES_PATH)) {
        console.error("plans/magic-ml/episodes.json is missing; run --build first.");
        return 2;
    }
    let episodes;
    try {
        episodes = loadTrainingEpisodes();
    } catch (err) {
        console.error(`could not load episodes: ${err.message}`);
        return 2;
    }
    const rows = episodes.reduce((sum, episode) => sum + episode.entries.length, 0);
    const histogram = {"0": 0, "0.3": 0, "1": 0};
    for (const episode of episodes) {
        for (const entry of episode.entries) histogram[String(entry.reward)]++;
    }
    const withPositive = episodes.filter(episode =>
        episode.entries.some(entry => entry.row.y)).length;
    console.log(`loaded ${episodes.length} episodes · ${rows} rows · reward ${JSON.stringify(histogram)}`);
    console.log(`episodes with a positive: ${withPositive}/${episodes.length}`);
    if (withPositive / episodes.length < 0.5) {
        console.error("fewer than half the episodes have a positive; refusing to train.");
        return 2;
    }

    const buckets = Array.from({length: RL_FOLDS}, () => []);
    for (const episode of episodes) buckets[hashSeed(episode.id) % RL_FOLDS].push(episode);
    const realCounts = buckets.map(bucket =>
        bucket.filter(episode => episode.source === "corpus").length);
    console.log(`folds (real test cases): ${realCounts.join(" / ")}`);
    if (realCounts.some(count => count < 15)) {
        console.error("a fold has fewer than 15 real cases; refusing to train on a misleading split.");
        return 2;
    }

    const table = [];
    for (let fold = 0; fold < RL_FOLDS; fold++) {
        const test = buckets[fold].filter(episode => episode.source === "corpus");
        const train = episodes.filter(episode => hashSeed(episode.id) % RL_FOLDS !== fold);
        console.log(`  fold ${fold + 1}: ${test.length} real test · ${train.length} train`);
        const scaler = fitScaler(train);
        const weights = trainPolicy(train, scaler, SEED + fold);
        const metrics = evaluateFold(test, modelFor(scaler, weights));
        table.push({fold: fold + 1, ...metrics});
    }

    console.log("fold  test  base1  model1  base3  model3  fixed  broken");
    for (const row of table) {
        console.log(`${String(row.fold).padStart(4)}  ${String(row.test).padStart(4)}  ` +
            `${String(row.baseTop1).padStart(5)}  ${String(row.modelTop1).padStart(6)}  ` +
            `${String(row.baseTop3).padStart(5)}  ${String(row.modelTop3).padStart(6)}  ` +
            `${String(row.fixed).padStart(5)}  ${String(row.broken).padStart(6)}`);
    }
    const mean = key => table.reduce((sum, row) => sum + row[key], 0) / table.length;
    const baseTop1 = mean("baseTop1");
    const modelTop1 = mean("modelTop1");
    const baseTop3 = mean("baseTop3");
    const modelTop3 = mean("modelTop3");
    const fixed = table.reduce((sum, row) => sum + row.fixed, 0);
    const broken = table.reduce((sum, row) => sum + row.broken, 0);
    const noWorse = table.filter(row => row.modelTop1 >= row.baseTop1).length;
    const losing = table.filter(row => row.baseTop1 - row.modelTop1 > 2).length;
    const passed = modelTop1 >= baseTop1 && modelTop3 >= baseTop3 &&
        fixed > broken && noWorse >= 3 && losing === 0;
    console.log(`mean top-1 ${modelTop1.toFixed(2)} vs ${baseTop1.toFixed(2)} · ` +
        `mean top-3 ${modelTop3.toFixed(2)} vs ${baseTop3.toFixed(2)} · ` +
        `fixed ${fixed} · broken ${broken} · folds no worse ${noWorse}/${RL_FOLDS} · ` +
        `folds losing >2 ${losing}`);
    console.log(passed ? "MODEL GATE MET" : "MODEL GATE NOT MET");
    if (!passed) return 2;

    console.log("training the final model on all episodes");
    const allScaler = fitScaler(episodes);
    const allWeights = trainPolicy(episodes, allScaler, SEED + 99);
    const bytes = writeModelFile(episodes, allScaler, allWeights);
    console.log(`wrote dev/magic-model.js (${bytes} bytes)`);
    return 0;
}

/* ------------------------------------------------------------ auto curriculum */

// --auto is a self-play curriculum: generate a payload, encode it with a random
// recipe from the same table, run it through Magic's real candidate planners, then
// reward-weight the policy on the result. The payloads are exactly the four kinds the
// caller asked for: an English sentence, a URL, an email address or a phone number.
const AUTO_NOUNS = [
    "river", "harbor", "bridge", "garden", "station", "letter", "window", "mountain",
    "village", "engine", "market", "island", "forest", "camera", "pocket", "signal",
    "shadow", "silver", "copper", "morning", "evening", "winter", "summer", "captain",
    "soldier", "teacher", "doctor", "farmer", "pilot", "sailor"
];
const AUTO_ADJECTIVES = [
    "quiet", "old", "small", "bright", "hidden", "narrow", "distant", "gentle", "sharp",
    "wooden", "silent", "early", "late", "warm", "cold", "green", "blue", "red",
    "steady", "curious"
];
const AUTO_VERBS = [
    "carries", "follows", "finds", "opens", "closes", "watches", "waits", "returns",
    "crosses", "builds", "guards", "calls", "meets", "leaves", "keeps", "searches"
];
const AUTO_BASE_VERBS = [
    "carry", "follow", "find", "open", "close", "watch", "wait", "return", "cross",
    "build", "guard", "call", "meet", "leave", "keep", "search"
];
const AUTO_PREPOSITIONS = [
    "near", "under", "beside", "behind", "around", "through", "across", "beyond",
    "inside", "above"
];
const AUTO_TIMES = ["dawn", "noon", "dusk", "midnight", "sunset", "sunrise", "six", "seven", "nine"];

const autoPick = (list, rng) => list[Math.floor(rng() * list.length)];

function autoSentence(rng) {
    const noun = () => autoPick(AUTO_NOUNS, rng);
    const adj = () => autoPick(AUTO_ADJECTIVES, rng);
    const verb = () => autoPick(AUTO_VERBS, rng);
    const base = () => autoPick(AUTO_BASE_VERBS, rng);
    const prep = () => autoPick(AUTO_PREPOSITIONS, rng);
    const time = () => autoPick(AUTO_TIMES, rng);
    const templates = [
        () => `the ${adj()} ${noun()} ${verb()} the ${adj()} ${noun()} ${prep()} the ${noun()}`,
        () => `we ${base()} the ${noun()} before ${time()}`,
        () => `please send the ${noun()} to the ${adj()} ${noun()} by ${time()}`,
        () => `nobody knows why the ${adj()} ${noun()} ${verb()} ${prep()} the ${noun()}`,
        () => `the ${adj()} ${noun()} and the ${adj()} ${noun()} were ${prep()} the ${noun()}`,
        () => `if the ${noun()} ${verb()} early, we will ${base()} the ${noun()}`,
        () => `every ${noun()} in the ${adj()} ${noun()} ${verb()} the same ${adj()} ${noun()}`,
        () => `the ${noun()} was ${adj()} until the ${noun()} ${verb()} ${prep()} the ${noun()}`,
        () => `a ${adj()} ${noun()} ${verb()} the ${noun()} while we ${base()} the ${noun()}`,
        () => `she ${verb()} the ${noun()} ${prep()} the ${adj()} ${noun()} at ${time()}`
    ];
    const text = autoPick(templates, rng)();
    return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

function autoUrl(rng) {
    const scheme = rng() < 0.85 ? "https" : "http";
    const host = `${autoPick(AUTO_ADJECTIVES, rng)}-${autoPick(AUTO_NOUNS, rng)}`;
    const tld = autoPick(["com", "org", "net", "io", "dev", "co"], rng);
    const port = rng() < 0.2 ? `:${8000 + Math.floor(rng() * 2000)}` : "";
    const segments = [autoPick(AUTO_NOUNS, rng)];
    if (rng() < 0.6) segments.push(autoPick(AUTO_ADJECTIVES, rng));
    if (rng() < 0.5) segments.push(String(2020 + Math.floor(rng() * 7)));
    const key = autoPick(["id", "ref", "page", "q"], rng);
    const value = autoPick(AUTO_NOUNS, rng);
    const query = rng() < 0.55
        ? `?${key}=${value}${rng() < 0.5 ? `&id=${100 + Math.floor(rng() * 900)}` : ""}`
        : "";
    const text = `${scheme}://${host}.${tld}${port}/${segments.join("/")}${query}`;
    try {
        new URL(text);
        return text;
    } catch {
        return "https://example.com/notes";
    }
}

function autoEmail(rng) {
    const local = `${autoPick(AUTO_ADJECTIVES, rng)}.${autoPick(AUTO_NOUNS, rng)}` +
        (rng() < 0.5 ? String(10 + Math.floor(rng() * 90)) : "");
    const tag = rng() < 0.3 ? `+${autoPick(AUTO_NOUNS, rng)}` : "";
    const domain = `${autoPick(AUTO_NOUNS, rng)}${autoPick(["", "-mail", "-hub", "-works"], rng)}`;
    const tld = autoPick(["com", "org", "net", "io"], rng);
    const text = `${local}${tag}@${domain}.${tld}`;
    return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(text) ? text : `${local}@example.com`;
}

function autoPhone(rng) {
    const area = 200 + Math.floor(rng() * 800);
    const exchange = 200 + Math.floor(rng() * 800);
    const line = String(Math.floor(rng() * 10000)).padStart(4, "0");
    const style = Math.floor(rng() * 4);
    if (style === 0) return `+1 (${area}) ${exchange}-${line}`;
    if (style === 1) return `(${area}) ${exchange}-${line}`;
    if (style === 2) return `${area}-${exchange}-${line}`;
    return `+1 ${area} ${exchange} ${line}`;
}

function autoPayload(rng) {
    const kind = Math.floor(rng() * 4);
    if (kind === 0) return {type: "words", text: autoSentence(rng)};
    if (kind === 1) return {type: "url", text: autoUrl(rng)};
    if (kind === 2) return {type: "email", text: autoEmail(rng)};
    return {type: "phone", text: autoPhone(rng)};
}

async function buildAutoEpisode(index, rng) {
    for (let attempt = 0; attempt < 12; attempt++) {
        const payload = autoPayload(rng);
        const recipe = autoPick(RECIPE_LIST, rng);
        let encoded;
        let decoded;
        try {
            encoded = await withTimeout(callAny(recipe.encode, payload.text, recipe.encodeArgs), 5000);
            if (!looksText(encoded, 4000) || encoded === payload.text) continue;
            decoded = await withTimeout(callAny(recipe.decode, encoded, recipe.decodeArgs), 5000);
        } catch {
            continue;
        }
        if (!looksText(decoded, 1200) || decoded === encoded) continue;
        const episode = await buildEpisode({
            id: `auto-${index}-${attempt}-${recipe.id}`,
            source: "auto",
            family: recipe.family,
            input: encoded,
            expect: decoded,
            expectedOp: recipe.decode
        });
        if (!episode) continue;
        return {...episode, payloadType: payload.type, recipe: recipe.id, payload: payload.text};
    }
    return null;
}

async function buildAutoEpisodes(count, rng) {
    const out = [];
    for (let i = 0; i < count; i++) {
        const episode = await buildAutoEpisode(i, rng);
        if (episode) out.push(episode);
        if ((i + 1) % 10 === 0 || i === count - 1) {
            console.log(`  auto ${i + 1}/${count} · ${out.length} kept`);
        }
    }
    return out;
}

/* ------------------------------------------------------ cipher identifier */

// --identify-build writes a supervised dataset for the input-side family classifier:
// ciphertext in, operation family out. It reuses the same recipe table and payload
// generators as --auto, and keeps the 126 real corpus cases out so they stay a holdout.
const IDENTIFY_PATH = new URL("./identify.json", OUT_DIR);
const IDENTIFY_SEED = SEED + 11;
const IDENTIFY_PER_FAMILY = 240;
const IDENTIFY_FAMILIES = [
    "rot", "encoding", "polyalphabetic", "transposition", "morse", "bacon", "tap",
    "classical", "document", "none"
];

function identifyPayloads(rng) {
    const payloads = [];
    const seen = new Set();
    const addType = (type, make) => {
        let made = 0;
        let guard = 0;
        while (made < 20 && guard++ < 400) {
            const text = make(rng);
            if (!looksText(text, 1200) || seen.has(text)) continue;
            seen.add(text);
            payloads.push({id: `${type}-${made}`, type, text});
            made++;
        }
    };
    addType("words", autoSentence);
    addType("url", autoUrl);
    addType("email", autoEmail);
    addType("phone", autoPhone);
    return payloads;
}

async function identifyPair(recipe, payload) {
    let encoded;
    let decoded;
    try {
        encoded = await withTimeout(callAny(recipe.encode, payload.text, recipe.encodeArgs), 5000);
        if (!looksText(encoded, 4000) || encoded === payload.text) return null;
        decoded = await withTimeout(callAny(recipe.decode, encoded, recipe.decodeArgs), 5000);
    } catch {
        return null;
    }
    if (!looksText(decoded, 1200) || decoded === encoded) return null;
    return {
        input: encoded,
        family: recipe.family,
        recipe: recipe.id,
        payloadId: payload.id,
        source: "synthetic"
    };
}

function identifyDocuments(rng) {
    const out = [];
    const b64url = text => Buffer.from(text).toString("base64")
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    for (let i = 0; i < 120; i++) {
        const kind = i % 3;
        let input;
        if (kind === 0) {
            const header = b64url(JSON.stringify({alg: "HS256", typ: "JWT"}));
            const body = b64url(JSON.stringify({
                sub: `user-${i}`,
                name: autoPick(AUTO_NOUNS, rng),
                iat: 1700000000 + i
            }));
            const signature = b64url(String(i).padStart(8, "0").repeat(4));
            input = `${header}.${body}.${signature}`;
        } else if (kind === 1) {
            const lines = [];
            for (let line = 0; line < 3; line++) {
                lines.push(Buffer.from(`${autoPick(AUTO_NOUNS, rng)}-${i}-${line}`).toString("base64"));
            }
            input = `-----BEGIN PUBLIC KEY-----\n${lines.join("\n")}\n-----END PUBLIC KEY-----`;
        } else {
            input = `<!doctype html>\n<html><head><title>${autoPick(AUTO_NOUNS, rng)}</title></head>` +
                `<body><p>${autoSentence(rng)}</p></body></html>`;
        }
        out.push({
            input,
            family: "document",
            recipe: `document-${kind}`,
            payloadId: `document-${i}`,
            source: "synthetic"
        });
    }
    return out;
}

function identifyNegatives(rng, payloads) {
    const out = [];
    const seen = new Set();
    const add = (input, recipe, payloadId) => {
        if (!looksText(input, 4000) || seen.has(input)) return;
        seen.add(input);
        out.push({input, family: "none", recipe, payloadId, source: "synthetic"});
    };
    for (let i = 0; i < 120; i++) {
        const text = autoSentence(rng);
        if (payloads.some(payload => payload.text === text)) continue;
        add(text, "plain-english", `none-english-${i}`);
    }
    const printable = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,;:!?-+/=";
    for (let i = 0; i < 120; i++) {
        const length = 20 + Math.floor(rng() * 180);
        let text = "";
        for (let j = 0; j < length; j++) {
            text += printable[Math.floor(rng() * printable.length)];
        }
        add(text.trim(), "random-printable", `none-random-${i}`);
    }
    const patterns = ["a", "ab", "abc", "01", "----", "...."];
    for (let i = 0; i < 60; i++) {
        const length = 20 + Math.floor(rng() * 180);
        const pattern = patterns[i % patterns.length];
        add(pattern.repeat(Math.ceil(length / pattern.length)).slice(0, length),
            "low-entropy", `none-low-${i}`);
    }
    for (let i = 0; i < 60; i++) {
        const kind = i % 4;
        let text;
        if (kind === 0) {
            text = JSON.stringify({user: autoPick(AUTO_NOUNS, rng), count: i, enabled: true});
        } else if (kind === 1) {
            text = `name: ${autoPick(AUTO_NOUNS, rng)}\nport: ${8000 + i}\ntls: true`;
        } else if (kind === 2) {
            text = `function ${autoPick(AUTO_NOUNS, rng)}() {\n  return ${i};\n}`;
        } else {
            text = `SELECT ${autoPick(AUTO_NOUNS, rng)} FROM table_${i} WHERE id = ${i};`;
        }
        add(text, "code-config", `none-code-${i}`);
    }
    return out;
}

async function buildIdentifyDataset() {
    const started = Date.now();
    const rng = mulberry32(IDENTIFY_SEED);
    const payloads = identifyPayloads(rng);
    const examples = [];
    const seen = new Set();
    const push = example => {
        if (!example || seen.has(example.input)) return false;
        seen.add(example.input);
        examples.push(example);
        return true;
    };

    // Balance the families and spread each one across its own recipes, so one ROT shift
    // or one base alphabet cannot dominate the classifier.
    const recipeFamilies = [...new Set(RECIPE_LIST.map(recipe => recipe.family))];
    for (const family of recipeFamilies) {
        const familyRecipes = RECIPE_LIST.filter(recipe => recipe.family === family);
        const perRecipe = Math.max(1, Math.ceil(IDENTIFY_PER_FAMILY / familyRecipes.length));
        for (const recipe of familyRecipes) {
            let taken = 0;
            for (const payload of shuffle(payloads, rng)) {
                if (taken >= perRecipe) break;
                if (push(await identifyPair(recipe, payload))) taken++;
            }
        }
    }

    for (const example of identifyDocuments(rng)) push(example);
    for (const example of identifyNegatives(rng, payloads)) push(example);

    // Split by plaintext, not by ciphertext: the same sentence must not appear in both
    // halves under two different ciphers. The 126 real cases are never read here.
    const ids = [...new Set(examples.map(example => example.payloadId))];
    const splitRng = mulberry32(IDENTIFY_SEED + 1);
    const split = new Map(ids.map(id => [id, splitRng() < 0.8 ? "train" : "validation"]));
    const train = examples.filter(example => split.get(example.payloadId) === "train");
    const validation = examples.filter(example => split.get(example.payloadId) === "validation");

    const count = rows => {
        const out = {};
        for (const row of rows) out[row.family] = (out[row.family] || 0) + 1;
        return out;
    };
    const trainCounts = count(train);
    const validationCounts = count(validation);
    const short = Object.entries(trainCounts).filter(([family, n]) => family !== "none" && n < 60);

    fs.mkdirSync(OUT_DIR, {recursive: true});
    fs.writeFileSync(IDENTIFY_PATH, JSON.stringify({
        version: 1,
        seed: IDENTIFY_SEED,
        families: IDENTIFY_FAMILIES.filter(family => trainCounts[family] || validationCounts[family]),
        train,
        validation
    }, null, 2) + "\n");

    console.log(`identify dataset · ${examples.length} example(s) · ${train.length} train / ${validation.length} validation`);
    console.log(`  train: ${Object.entries(trainCounts).map(([family, n]) => `${family} ${n}`).join(" · ")}`);
    console.log(`  validation: ${Object.entries(validationCounts).map(([family, n]) => `${family} ${n}`).join(" · ")}`);
    console.log(`  payloads: ${ids.length} · elapsed ${((Date.now() - started) / 1000).toFixed(1)} s`);
    if (short.length) {
        console.error(`  too few in train: ${short.map(([family, n]) => `${family} ${n}`).join(", ")}`);
        return 2;
    }
    return 0;
}

/* ------------------------------------------------ cipher identifier training */

const IDENTIFY_MODEL_PATH = new URL("./magic-identify.js", HERE);
const IDENTIFY_BUCKETS = 256;
const IDENTIFY_HIDDEN = 24;
const IDENTIFY_EPOCHS = 80;
const IDENTIFY_BATCH = 32;
const IDENTIFY_LR = 0.01;
const IDENTIFY_L2 = 1e-4;
const IDENTIFY_FOLDS = 5;

function prepareIdentifyRows(rows, classes) {
    const out = [];
    for (const row of rows) {
        const y = classes.indexOf(row.family);
        if (y < 0) continue;
        out.push({
            ...row,
            y,
            x: magic.magicIdentifyFeatures(row.input, IDENTIFY_BUCKETS),
            z: null
        });
    }
    return out;
}

function identifyScaler(rows) {
    const width = IDENTIFY_BUCKETS + 8;
    const sum = new Float64Array(width);
    const sumSq = new Float64Array(width);
    for (const row of rows) {
        for (let i = 0; i < width; i++) {
            sum[i] += row.x[i];
            sumSq[i] += row.x[i] * row.x[i];
        }
    }
    const mean = new Float64Array(width);
    const scale = new Float64Array(width);
    const n = Math.max(1, rows.length);
    for (let i = 0; i < width; i++) {
        mean[i] = sum[i] / n;
        const variance = Math.max(0, sumSq[i] / n - mean[i] * mean[i]);
        scale[i] = Math.sqrt(variance) || 1;
    }
    return {mean, scale};
}

function identifyStandardize(rows, scaler) {
    const width = IDENTIFY_BUCKETS + 8;
    for (const row of rows) {
        const z = new Float64Array(width);
        for (let i = 0; i < width; i++) {
            z[i] = clampValue((row.x[i] - scaler.mean[i]) / (scaler.scale[i] || 1), -4, 4);
        }
        row.z = z;
    }
}

function identifyModel(classes, rng) {
    const width = IDENTIFY_BUCKETS + 8;
    const w1 = new Float64Array(width * IDENTIFY_HIDDEN);
    const b1 = new Float64Array(IDENTIFY_HIDDEN);
    const w2 = new Float64Array(IDENTIFY_HIDDEN * classes.length);
    const b2 = new Float64Array(classes.length);
    const limit1 = Math.sqrt(2 / width);
    const limit2 = Math.sqrt(2 / IDENTIFY_HIDDEN);
    for (let i = 0; i < w1.length; i++) w1[i] = (rng() * 2 - 1) * limit1;
    for (let i = 0; i < w2.length; i++) w2[i] = (rng() * 2 - 1) * limit2;
    return {w1, b1, w2, b2};
}

function identifyForward(row, model) {
    const width = IDENTIFY_BUCKETS + 8;
    const hidden = IDENTIFY_HIDDEN;
    const classes = model.b2.length;
    const h = new Float64Array(hidden);
    for (let k = 0; k < hidden; k++) {
        let sum = model.b1[k];
        for (let i = 0; i < width; i++) sum += row.z[i] * model.w1[i * hidden + k];
        h[k] = Math.tanh(sum);
    }
    const probs = new Float64Array(classes);
    let max = -Infinity;
    for (let c = 0; c < classes; c++) {
        let sum = model.b2[c];
        for (let k = 0; k < hidden; k++) sum += h[k] * model.w2[k * classes + c];
        probs[c] = sum;
        if (sum > max) max = sum;
    }
    let total = 0;
    for (let c = 0; c < classes; c++) {
        probs[c] = Math.exp(probs[c] - max);
        total += probs[c];
    }
    for (let c = 0; c < classes; c++) probs[c] /= total;
    return {h, probs};
}

function identifyPredict(row, model) {
    const {probs} = identifyForward(row, model);
    let best = 0;
    for (let c = 1; c < probs.length; c++) if (probs[c] > probs[best]) best = c;
    return {index: best, confidence: probs[best], probs};
}

function identifyAdam(params, gradients, first, second, step, l2) {
    for (let i = 0; i < params.length; i++) {
        const g = gradients[i] + (l2 ? l2 * params[i] : 0);
        first[i] = 0.9 * first[i] + 0.1 * g;
        second[i] = 0.999 * second[i] + 0.001 * g * g;
        const mh = first[i] / (1 - Math.pow(0.9, step));
        const vh = second[i] / (1 - Math.pow(0.999, step));
        params[i] -= IDENTIFY_LR * mh / (Math.sqrt(vh) + 1e-8);
    }
}

function trainIdentify(rows, classes, seed) {
    const rng = mulberry32(seed);
    const model = identifyModel(classes, rng);
    const width = IDENTIFY_BUCKETS + 8;
    const hidden = IDENTIFY_HIDDEN;
    const count = classes.length;
    const mW1 = new Float64Array(model.w1.length);
    const vW1 = new Float64Array(model.w1.length);
    const mB1 = new Float64Array(hidden);
    const vB1 = new Float64Array(hidden);
    const mW2 = new Float64Array(model.w2.length);
    const vW2 = new Float64Array(model.w2.length);
    const mB2 = new Float64Array(count);
    const vB2 = new Float64Array(count);
    let step = 0;
    for (let epoch = 1; epoch <= IDENTIFY_EPOCHS; epoch++) {
        const order = shuffle(rows, rng);
        for (let start = 0; start < order.length; start += IDENTIFY_BATCH) {
            const batch = order.slice(start, start + IDENTIFY_BATCH);
            const gW1 = new Float64Array(model.w1.length);
            const gB1 = new Float64Array(hidden);
            const gW2 = new Float64Array(model.w2.length);
            const gB2 = new Float64Array(count);
            for (const row of batch) {
                const {h, probs} = identifyForward(row, model);
                const dz2 = new Float64Array(count);
                for (let c = 0; c < count; c++) dz2[c] = probs[c];
                dz2[row.y] -= 1;
                const dh = new Float64Array(hidden);
                for (let k = 0; k < hidden; k++) {
                    let sum = 0;
                    for (let c = 0; c < count; c++) {
                        gW2[k * count + c] += h[k] * dz2[c];
                        sum += model.w2[k * count + c] * dz2[c];
                    }
                    dh[k] = sum;
                }
                for (let c = 0; c < count; c++) gB2[c] += dz2[c];
                for (let k = 0; k < hidden; k++) {
                    const dz1 = dh[k] * (1 - h[k] * h[k]);
                    gB1[k] += dz1;
                    for (let i = 0; i < width; i++) {
                        gW1[i * hidden + k] += row.z[i] * dz1;
                    }
                }
            }
            const inv = 1 / Math.max(1, batch.length);
            for (let i = 0; i < gW1.length; i++) gW1[i] *= inv;
            for (let i = 0; i < gB1.length; i++) gB1[i] *= inv;
            for (let i = 0; i < gW2.length; i++) gW2[i] *= inv;
            for (let i = 0; i < gB2.length; i++) gB2[i] *= inv;
            step++;
            identifyAdam(model.w1, gW1, mW1, vW1, step, IDENTIFY_L2);
            identifyAdam(model.b1, gB1, mB1, vB1, step, 0);
            identifyAdam(model.w2, gW2, mW2, vW2, step, IDENTIFY_L2);
            identifyAdam(model.b2, gB2, mB2, vB2, step, 0);
        }
        if (epoch % 20 === 0 || epoch === IDENTIFY_EPOCHS) {
            const metrics = identifyMetrics(rows, classes, model);
            console.log(`    epoch ${String(epoch).padStart(2)}/${IDENTIFY_EPOCHS} · train top-1 ${(metrics.top1 * 100).toFixed(1)}%`);
        }
    }
    return model;
}

function identifyPerClass(matrix, classes) {
    const count = classes.length;
    const perClass = {};
    for (let c = 0; c < count; c++) {
        let actual = 0;
        let predicted = 0;
        for (let r = 0; r < count; r++) {
            actual += matrix[c][r];
            predicted += matrix[r][c];
        }
        perClass[classes[c]] = {
            support: actual,
            precision: predicted ? matrix[c][c] / predicted : 0,
            recall: actual ? matrix[c][c] / actual : 0
        };
    }
    return perClass;
}

function identifyMetrics(rows, classes, model) {
    const count = classes.length;
    const matrix = Array.from({length: count}, () => new Float64Array(count));
    let correct = 0;
    for (const row of rows) {
        const {index} = identifyPredict(row, model);
        matrix[row.y][index] += 1;
        if (index === row.y) correct++;
    }
    const perClass = identifyPerClass(matrix, classes);
    const noneRow = classes.indexOf("none");
    let noneTotal = 0;
    let noneFalse = 0;
    if (noneRow >= 0) {
        for (const row of rows) {
            if (row.family !== "none") continue;
            noneTotal++;
            if (identifyPredict(row, model).index !== noneRow) noneFalse++;
        }
    }
    return {
        top1: rows.length ? correct / rows.length : 0,
        correct,
        total: rows.length,
        perClass,
        matrix,
        noneFpr: noneTotal ? noneFalse / noneTotal : 0,
        noneTotal,
        noneFalse
    };
}

function printIdentifyMetrics(label, metrics) {
    console.log(`${label}: top-1 ${(metrics.top1 * 100).toFixed(1)}% (${metrics.correct}/${metrics.total}) · none FPR ${(metrics.noneFpr * 100).toFixed(1)}%`);
    const rows = Object.entries(metrics.perClass).filter(([, value]) => value.support > 0);
    console.log(`  ${rows.map(([name, value]) => `${name} P ${(value.precision * 100).toFixed(0)} R ${(value.recall * 100).toFixed(0)} (${value.support})`).join(" · ")}`);
}

function runIdentifyCrossValidation(rows, classes, seed) {
    const buckets = Array.from({length: IDENTIFY_FOLDS}, () => []);
    for (const row of rows) buckets[hashSeed(row.payloadId) % IDENTIFY_FOLDS].push(row);
    const totals = Array.from({length: classes.length}, () => new Float64Array(classes.length));
    const table = [];
    for (let fold = 0; fold < IDENTIFY_FOLDS; fold++) {
        const test = buckets[fold];
        const train = rows.filter(row => hashSeed(row.payloadId) % IDENTIFY_FOLDS !== fold);
        if (!test.length || !train.length) {
            console.log(`  fold ${fold + 1}: empty, skipped`);
            continue;
        }
        const scaler = identifyScaler(train);
        identifyStandardize(train, scaler);
        identifyStandardize(test, scaler);
        const model = trainIdentify(train, classes, seed + fold + 1);
        const metrics = identifyMetrics(test, classes, model);
        for (let actual = 0; actual < classes.length; actual++) {
            for (let predicted = 0; predicted < classes.length; predicted++) {
                totals[actual][predicted] += metrics.matrix[actual][predicted];
            }
        }
        table.push({fold: fold + 1, test: test.length, top1: metrics.top1});
        console.log(`  fold ${fold + 1}: ${train.length} train · ${test.length} test · top-1 ${(metrics.top1 * 100).toFixed(1)}%`);
    }
    const mean = table.length ? table.reduce((sum, row) => sum + row.top1, 0) / table.length : 0;
    console.log(`  cross-validation mean top-1 ${(mean * 100).toFixed(1)}%`);
    const cvPerClass = identifyPerClass(totals, classes);
    const cvRows = Object.entries(cvPerClass).filter(([, value]) => value.support > 0);
    console.log(`  CV per-family: ${cvRows.map(([name, value]) => `${name} P ${(value.precision * 100).toFixed(0)} R ${(value.recall * 100).toFixed(0)} (${value.support})`).join(" · ")}`);
    return {table, mean};
}

function writeIdentifyModel(classes, scaler, model, digits = 4) {
    const fmt = values => "[" + Array.from(values, value => Number(value.toFixed(digits))).join(",") + "]";
    const source = `/* Generated by dev/magic-train.mjs --identify-train. Do not hand-edit. */
globalThis.CipherFlowMagicIdentifier = {
  version: 1,
  families: ${JSON.stringify(classes)},
  buckets: ${IDENTIFY_BUCKETS},
  hidden: ${IDENTIFY_HIDDEN},
  mean: ${fmt(scaler.mean)},
  scale: ${fmt(scaler.scale)},
  w1: ${fmt(model.w1)},
  b1: ${fmt(model.b1)},
  w2: ${fmt(model.w2)},
  b2: ${fmt(model.b2)}
};
`;
    fs.writeFileSync(IDENTIFY_MODEL_PATH, source);
    return Buffer.byteLength(source);
}

function runIdentifyTraining() {
    if (!fs.existsSync(IDENTIFY_PATH)) {
        console.error(`missing ${fileURLToPath(IDENTIFY_PATH)}; run --identify-build first`);
        return 2;
    }
    const started = Date.now();
    const data = JSON.parse(fs.readFileSync(IDENTIFY_PATH, "utf8"));
    const seed = Number.isFinite(Number(data.seed)) ? Number(data.seed) >>> 0 : IDENTIFY_SEED;
    const classes = (data.families || []).filter(Boolean);
    if (!classes.length) {
        console.error("identify dataset has no families");
        return 2;
    }
    const trainRows = prepareIdentifyRows(data.train || [], classes);
    const validationRows = prepareIdentifyRows(data.validation || [], classes);
    const corpusRows = CORPUS.cases.map((item, index) => ({
        ...item,
        payloadId: `corpus-${index}`,
        source: "corpus"
    }));
    const realRows = prepareIdentifyRows(corpusRows, classes);
    if (!trainRows.length) {
        console.error("identify dataset has no usable training rows");
        return 2;
    }
    console.log(`loaded ${trainRows.length} train / ${validationRows.length} validation / ${realRows.length} real · ${classes.length} classes`);
    console.log(`  features ${IDENTIFY_BUCKETS + 8} · hidden ${IDENTIFY_HIDDEN} · ${IDENTIFY_EPOCHS} epochs · batch ${IDENTIFY_BATCH} · seed ${seed}`);

    runIdentifyCrossValidation(trainRows, classes, seed);

    const labelCounts = new Array(classes.length).fill(0);
    for (const row of trainRows) labelCounts[row.y]++;
    const majority = Math.max(...labelCounts) / trainRows.length;

    const scaler = identifyScaler(trainRows);
    identifyStandardize(trainRows, scaler);
    identifyStandardize(validationRows, scaler);
    identifyStandardize(realRows, scaler);
    console.log("  final model on the training split:");
    const model = trainIdentify(trainRows, classes, seed);
    const validation = identifyMetrics(validationRows, classes, model);
    const real = identifyMetrics(realRows, classes, model);
    printIdentifyMetrics("held-out synthetic", validation);
    printIdentifyMetrics("real corpus", real);
    console.log(`  majority baseline ${(majority * 100).toFixed(1)}% · gate needs real top-1 ${((majority + 0.10) * 100).toFixed(1)}%`);

    const passed = real.top1 >= majority + 0.10
        && validation.top1 >= 0.75
        && validation.noneFpr <= 0.20;
    if (!passed) {
        console.log("IDENTIFIER GATE NOT MET");
        if (fs.existsSync(IDENTIFY_MODEL_PATH)) {
            console.log("  existing dev/magic-identify.js left untouched");
        }
        return 2;
    }

    let bytes = writeIdentifyModel(classes, scaler, model, 4);
    if (bytes > 50000) bytes = writeIdentifyModel(classes, scaler, model, 3);
    if (bytes > 50000) {
        fs.rmSync(IDENTIFY_MODEL_PATH, {force: true});
        console.error(`IDENTIFIER GATE MET BUT MODEL IS ${bytes} BYTES (limit 50000)`);
        return 2;
    }
    console.log(`IDENTIFIER GATE MET · wrote dev/magic-identify.js (${bytes} bytes) · ${((Date.now() - started) / 1000).toFixed(1)} s`);
    return 0;
}

function greedyRank(episode, weights) {
    const ranked = episode.actions.map(index => ({
        index,
        score: episode.entries[index].base + deltaFor(weights, episode.entries[index].z)
    })).sort((a, b) => b.score - a.score);
    for (let i = 0; i < ranked.length; i++) {
        if (episode.entries[ranked[i].index].row.y) return i + 1;
    }
    return ranked.length + 1;
}

function adamStep(weights, first, second, gradient, step) {
    for (let f = 0; f < FEATURE_COUNT; f++) {
        const g = gradient[f] - RL_L2 * weights[f];
        first[f] = 0.9 * first[f] + 0.1 * g;
        second[f] = 0.999 * second[f] + 0.001 * g * g;
        const mh = first[f] / (1 - Math.pow(0.9, step));
        const vh = second[f] / (1 - Math.pow(0.999, step));
        weights[f] -= RL_LR * mh / (Math.sqrt(vh) + 1e-8);
    }
}

function trainCurriculum(episodes, scaler, repeat, rng) {
    applyScaler(episodes, scaler);
    const weights = new Float64Array(FEATURE_COUNT);
    const first = new Float64Array(FEATURE_COUNT);
    const second = new Float64Array(FEATURE_COUNT);
    const order = shuffle(episodes, rng);
    let step = 0;
    let solved = 0;
    let updates = 0;
    let trained = 0;
    let skipped = 0;
    let rankStart = 0;
    let rankEnd = 0;
    for (let e = 0; e < order.length; e++) {
        const episode = order[e];
        const correct = episode.entries.find(entry => entry.row.y);
        const top = Math.max(...episode.entries.map(entry => entry.base));
        const gap = top - correct.base;
        // The runtime can move one row at most +8 and the top at most -8. A gold row
        // further behind than that cannot be fixed by this policy, so do not let it
        // drag the weights away from the cases that can be.
        if (gap > RL_MAX_DELTA * 2) {
            skipped++;
            console.log(`  skip ${episode.id}: gap ${gap.toFixed(1)} exceeds the ±${RL_MAX_DELTA} nudge`);
            continue;
        }
        const startRank = greedyRank(episode, weights);
        if (startRank > 1) {
            console.log(`  hard ${episode.id}: action rank ${startRank} · ` +
                `gold ${correct.base.toFixed(1)} vs top ${top.toFixed(1)} · gap ${gap.toFixed(1)}`);
        }
        let bestRank = startRank;
        trained++;
        for (let attempt = 0; attempt < repeat; attempt++) {
            const gradient = new Float64Array(FEATURE_COUNT);
            episodeGradient(episode, weights, gradient, rng, true);
            step++;
            adamStep(weights, first, second, gradient, step);
            updates++;
            bestRank = Math.min(bestRank, greedyRank(episode, weights));
            // Stop repeating once it is right or has climbed at least three places.
            if (bestRank === 1 || startRank - bestRank >= 3) break;
        }
        if (bestRank === 1) solved++;
        rankStart += startRank;
        rankEnd += bestRank;
        if ((e + 1) % 20 === 0 || e === order.length - 1) {
            const done = Math.max(1, trained);
            console.log(`  train ${e + 1}/${order.length} · solved ${solved} · ` +
                `mean action rank ${(rankStart / done).toFixed(1)} → ${(rankEnd / done).toFixed(1)} · ` +
                `updates ${(updates / done).toFixed(1)}/episode · skipped ${skipped}`);
        }
    }
    return {weights, solved, updates, rankStart, rankEnd, episodes: trained, skipped};
}

function loadCorpusEpisodes() {
    if (!fs.existsSync(EPISODES_PATH)) return null;
    let data;
    try {
        data = JSON.parse(fs.readFileSync(EPISODES_PATH, "utf8"));
    } catch {
        return null;
    }
    const corpus = (data.episodes || []).filter(episode => episode.source === "corpus");
    return corpus.length ? corpus.map(prepareEpisode) : null;
}

async function runAuto(count, repeat, seed = SEED + 7) {
    console.log(`auto curriculum · ${count} generated episode(s) · up to ${repeat} repeat(s) each · seed ${seed}`);
    console.log(`exploration: tau ${AUTO_TAU} · ${AUTO_SAMPLES} draws · lr ${AUTO_LR} ` +
        `(--train defaults ${RL_TAU}/${RL_SAMPLES}/${RL_LR})`);
    RL_TAU = AUTO_TAU;
    RL_SAMPLES = AUTO_SAMPLES;
    RL_LR = AUTO_LR;
    const rng = mulberry32(seed);
    const episodes = await buildAutoEpisodes(count, rng);
    const minimum = Math.max(6, Math.floor(count * 0.5));
    if (episodes.length < minimum) {
        console.error(`only ${episodes.length} reachable episode(s); need at least ${minimum}.`);
        return 2;
    }
    const types = {};
    for (const episode of episodes) {
        types[episode.payloadType] = (types[episode.payloadType] || 0) + 1;
    }
    const rows = episodes.reduce((sum, episode) => sum + episode.results.length, 0);
    console.log(`payloads: ${Object.entries(types).map(([name, n]) => `${name} ${n}`).join(" · ")}`);
    console.log(`kept ${episodes.length} episode(s) · ${rows} row(s) · generated only, no real case was trained on`);

    const prepared = episodes.map(prepareEpisode);
    const scaler = fitScaler(prepared);
    applyScaler(prepared, scaler);
    const zeroWeights = new Float64Array(FEATURE_COUNT);
    const baselineSolved = prepared.filter(episode => greedyRank(episode, zeroWeights) === 1).length;
    console.log(`baseline top-1 on the generated set: ${baselineSolved}/${prepared.length} · ` +
        `cases more than ${RL_MAX_DELTA * 2} score points behind are skipped as unfixable`);
    if (baselineSolved === prepared.length) {
        console.log("the generated set is already solved at baseline; there is nothing to fix.");
    }
    const result = trainCurriculum(prepared, scaler, repeat, rng);
    console.log(`curriculum: ${result.solved}/${result.episodes} solved · ` +
        `mean action rank ${(result.rankStart / Math.max(1, result.episodes)).toFixed(1)} → ` +
        `${(result.rankEnd / Math.max(1, result.episodes)).toFixed(1)} · ${result.updates} update(s) · ` +
        `${result.skipped} unfixable case(s) skipped`);

    let real = loadCorpusEpisodes();
    if (!real) {
        console.log("no saved corpus episodes; building the 126 real cases");
        real = (await buildReal()).map(prepareEpisode);
    }
    const fixable = prepared.filter(episode => {
        const correct = episode.entries.find(entry => entry.row.y);
        const top = Math.max(...episode.entries.map(entry => entry.base));
        return top - correct.base <= RL_MAX_DELTA * 2;
    });
    const generatedBefore = fixable.filter(episode => greedyRank(episode, zeroWeights) === 1).length;
    const generatedAfter = fixable.filter(episode => greedyRank(episode, result.weights) === 1).length;
    console.log(`generated check (fixable cases): ${generatedAfter}/${fixable.length} solved after training ` +
        `vs ${generatedBefore}/${fixable.length} at baseline`);

    const model = modelFor(scaler, result.weights);
    const metrics = evaluateFold(real, model);
    console.log(`real corpus holdout (never trained on): ` +
        `top-1 ${metrics.modelTop1}/${metrics.test} vs ${metrics.baseTop1}/${metrics.test} · ` +
        `top-3 ${metrics.modelTop3}/${metrics.test} vs ${metrics.baseTop3}/${metrics.test} · ` +
        `fixed ${metrics.fixed} · broken ${metrics.broken}`);
    const passed = metrics.modelTop1 >= metrics.baseTop1 &&
        metrics.modelTop3 >= metrics.baseTop3 &&
        metrics.fixed > metrics.broken &&
        generatedAfter >= generatedBefore;
    if (!passed) {
        console.log("MODEL GATE NOT MET");
        if (fs.existsSync(MODEL_PATH)) console.log("dev/magic-model.js already exists; left untouched.");
        return 2;
    }
    const bytes = writeModelFile(prepared, scaler, result.weights, seed);
    console.log(`MODEL GATE MET · wrote dev/magic-model.js (${bytes} bytes)`);
    return 0;
}

/* ---------------------------------------------------------------- cli */

function argValue(name) {
    const at = process.argv.indexOf(name);
    return at >= 0 ? process.argv[at + 1] : null;
}

const buildMode = process.argv.includes("--build");
const trainMode = process.argv.includes("--train");
const autoMode = process.argv.includes("--auto");
const identifyBuildMode = process.argv.includes("--identify-build");
const identifyTrainMode = process.argv.includes("--identify-train");
const limitArg = Number(argValue("--limit"));
const realLimit = Number.isFinite(limitArg) && limitArg > 0 ? Math.floor(limitArg) : 0;
const selfArg = Number(argValue("--selfplay"));
const selfCap = Number.isFinite(selfArg) && selfArg > 0
    ? Math.floor(selfArg)
    : (realLimit ? Math.max(1, realLimit) : 300);
const episodesArg = Number(argValue("--episodes"));
const autoCount = Number.isFinite(episodesArg) && episodesArg > 0
    ? Math.floor(episodesArg)
    : 120;
const repeatArg = Number(argValue("--repeat"));
const autoRepeat = Number.isFinite(repeatArg) && repeatArg > 0
    ? Math.floor(repeatArg)
    : AUTO_REPEAT;
const seedArg = Number(argValue("--seed"));
const autoSeed = Number.isFinite(seedArg) && seedArg > 0
    ? Math.floor(seedArg)
    : SEED + 7;

if (identifyBuildMode) {
    process.exit(await buildIdentifyDataset());
}

if (identifyTrainMode) {
    process.exit(runIdentifyTraining());
}

if (autoMode) {
    process.exit(await runAuto(autoCount, autoRepeat, autoSeed));
}

if (buildMode) {
    const started = Date.now();
    console.log(`building real episodes (${(realLimit || CORPUS.cases.length)} of ${CORPUS.cases.length})`);
    const real = await buildReal(realLimit);
    console.log(`building procedural episodes (cap ${selfCap})`);
    const selfplay = await buildSelfplay(selfCap);
    const episodes = [...real, ...selfplay];
    const stats = summarize(episodes);
    fs.mkdirSync(OUT_DIR, {recursive: true});
    fs.writeFileSync(EPISODES_PATH, JSON.stringify({
        version: 1,
        seed: SEED,
        generated: new Date().toISOString(),
        scope: "Everything (loads every module)",
        episodes
    }) + "\n");
    console.log("");
    console.log(`wrote ${episodes.length} episode(s) to plans/magic-ml/episodes.json`);
    console.log(`  real: ${real.length} · reachable ${real.filter(item => item.reachable).length}`);
    console.log(`  procedural: ${selfplay.length} · reachable ${selfplay.filter(item => item.reachable).length}`);
    console.log(`  rows: ${stats.rows} · positives ${stats.positives} · reward ${JSON.stringify(stats.reward)}`);
    console.log(`  families: ${Object.entries(stats.families).map(([name, bucket]) =>
        `${name} ${bucket.reachable}/${bucket.episodes}`).join(" · ")}`);
    console.log(`  elapsed ${((Date.now() - started) / 1000).toFixed(1)} s`);
    process.exit(0);
}

if (trainMode) {
    process.exit(runTraining());
}

console.error("usage: node dev/magic-train.mjs --build [--limit N] [--selfplay N] | --train | --auto [--episodes N] [--repeat K] [--seed N] | --identify-build | --identify-train");
process.exit(1);
