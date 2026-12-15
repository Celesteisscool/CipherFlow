/* Build the Magic regression corpus from the library -------------------------------
 *   node dev/magic-corpus.mjs
 *
 * The corpus is positive-only: every case is a single-step decode that Magic should
 * find. Sources are the CyberChef known-answer suite, the recreated dCode/CacheSleuth
 * checks and roundtrip pairs, the text roundtrips in dev/testplan.json, and a fixed
 * set of non-default keyspace cases. The output is assets/magic-corpus.json, fetched
 * only by the ?magicbench=1 lab check.
 *
 * This script is a development tool. It writes generated data; it does not change the
 * page or any operation.
 */
import fs from "node:fs";
import {bake} from "cyberchef";
import {allOps, allChecks, allPairs, renderModule, MODULE_NAME} from "./dcode/payload.mjs";

const META = JSON.parse(fs.readFileSync(new URL("./meta.json", import.meta.url), "utf8"));
const OPS = META.ops;
const TESTPLAN = JSON.parse(fs.readFileSync(new URL("./testplan.json", import.meta.url), "utf8"));
const CC_TESTS = JSON.parse(fs.readFileSync(new URL("./cc-tests.json", import.meta.url), "utf8"));
const OUT = new URL("../assets/magic-corpus.json", import.meta.url);
const SAMPLE = "Attack at dawn. Meet me by the old bridge.";
// Sentence samples for the cipher coverage rows. They are letters and spaces so the code
// tables and keyboard ciphers can carry a real message, not their own alphabet or name.
const COVERAGE_SAMPLES = [
    "ATTACKATDAWNMEETMEBYTHEOLDBRIDGE",
    "ATTACK AT DAWN AND WAIT FOR THE SIGNAL",
    "ATTACK AT DAWN. MEET ME BY THE OLD BRIDGE.",
    "HELLO WORLD",
    "HELLO",
    "THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG"
];
// Every keyspace case is critical (it is the only case for its arguments), so the pool is
// kept whole instead of sampled: dropping one would leave that keyspace unmeasured.
const TARGETS = {cc: 80, dcode: 90, roundtrip: 30, keyspace: 60};

// The dCode operations are serialised into the worker; evaluate the same source here so
// the generator can run their encoders and decoders in Node.
globalThis.self = {OperationConfig: {}, OpModules: {}, postMessage() {}};
(0, eval)(renderModule());
const dcodeRegistry = globalThis.self.OpModules[MODULE_NAME];
const dcodeSpecs = new Map(allOps().map(spec => [spec.name, spec]));

const warnings = [];
const warn = message => warnings.push(message);
const cases = [];
const seen = new Set();
// Every eligible case, before the corpus sample: the Magic tab turns this into one
// check per cipher operation, so a family the 120-case benchmark samples lightly is
// still represented by its own row.
const coverage = [];
const coverageSeen = new Set();

function slug(value) {
    return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "case";
}
function looksText(value, max) {
    return typeof value === "string" && value.length > 0 && value.length <= max &&
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);
}
// A known-answer test is not automatically a Magic case. Many of them supply a key, an IV
// or a mode inside the operation's arguments; Magic only has the node's Key and its finite
// variant sweeps, so such a case can never be found by the feature under test. The same is
// true of tests whose expected output is an error message or a result shorter than Magic's
// eight-character floor. Those are filtered here rather than counted as failures.
const ANSWER_ERROR = /^(?:invalid|incorrect|error|failed|cannot|can't|could not|unable|no valid|no key|not a valid|key should|must be|unsupported|malformed|unknown|expected|the key|the value|the values|offset|the input|the output|the data|the file)\b|\binvalid character\b|\bis not a [a-z0-9-]+ character\b|\bmust consist\b|\bcould not be decoded\b|\bis not a valid\b|\bhas to be\b/i;
function looksLikeAnswer(value) {
    if (!looksText(value, 1200)) return false;
    const trimmed = String(value).trim();
    if ([...trimmed].length < 8) return false;
    if (ANSWER_ERROR.test(trimmed)) return false;
    // Magic's evidence classes are language, code/config and structured addresses, not a
    // bare number. A decode that is only digits has nothing for the scorer to rank.
    return /\p{L}/u.test(trimmed);
}
const stableArgs = value => Array.isArray(value) ? value.map(stableArgs)
    : value && typeof value === "object"
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stableArgs(value[key])]))
        : value;
const sameArgs = (a, b) => JSON.stringify(stableArgs(a || [])) === JSON.stringify(stableArgs(b || []));
// The operations whose non-default arguments the deep planner actually enumerates. A test
// for one of these may still be reachable; every other non-default argument set is not.
// The revamp targets these families (section 3.1, questions 6 and 7). Other classical
// ciphers are still probed by the base pass, but they are not what this corpus measures;
// their own operation tests already cover them. Keyspace cases are purpose-built targets
// and stay regardless of their family label.
const SELECTED_FAMILIES = new Set(["rot", "encoding", "transposition", "polyalphabetic", "morse", "bacon", "tap", "document"]);
// These are decoders, but they are not ciphers and their outputs are utilities, email
// headers or analysis reports rather than a message Magic can rank. The cipher list leaves
// them out instead of counting their non-message output as a failed identification.
const COVERAGE_EXCLUDE = new Set([
    "Defang IP Addresses",
    "MIME Decoding",
    "From Case Insensitive Regex",
    "MIC Yellow Dots Decode"
]);
const DEEP_OPS = new Set([
    "Affine Cipher Decode", "Rail Fence Cipher Decode", "ROT13", "ROT47", "ROT8000", "ROT18",
    "From Base64", "From Base32", "From Base85", "From Base58", "From Base62",
    "From Morse Code", "Morse Decode", "UnMorse Decode",
    "Bacon Cipher Decode", "Tap Code Decode"
]);
function addCoverageCase(item) {
    if (!item.op || !OPS[item.op] || COVERAGE_EXCLUDE.has(item.op)) return false;
    if (!looksText(item.input, 4000) || !looksText(item.expect, 1200)) return false;
    if (item.input === item.expect || !/[A-Za-z]/.test(item.expect)) return false;
    const entry = {
        id: item.id || slug(`${item.source}-${item.op}-${coverage.length}`),
        name: item.name || item.id || item.op,
        family: item.family || familyFor(item.op),
        source: item.source,
        input: item.input,
        expect: item.expect,
        op: item.op,
        args: item.args || [],
        critical: Boolean(item.critical),
        coverageRank: Number.isFinite(item.coverageRank) ? item.coverageRank : undefined
    };
    const coverageKey = entry.op + "\u0000" + entry.input + "\u0000" + entry.expect;
    if (coverageSeen.has(coverageKey)) return false;
    coverageSeen.add(coverageKey);
    coverage.push(entry);
    return true;
}
function addCase(item, force = false) {
    if (!item.op || COVERAGE_EXCLUDE.has(item.op)) return false;
    if (!looksText(item.input, 4000) || !looksLikeAnswer(item.expect)) return false;
    if (!OPS[item.op]) return false;
    // An operation that hands its input back unchanged is not a decode at all.
    if (item.input === item.expect) return false;
    const family = item.family || familyFor(item.op);
    const args = item.args || [];
    if (item.source !== "keyspace" && args.length
        && !sameArgs(args, OPS[item.op].defaults || []) && !DEEP_OPS.has(item.op)) return false;
    const entry = {
        id: item.id || slug(`${item.source}-${item.op}-${cases.length}`),
        name: item.name || item.id || item.op,
        family: item.family || familyFor(item.op),
        source: item.source,
        input: item.input,
        expect: item.expect,
        op: item.op,
        args: item.args || [],
        critical: Boolean(item.critical)
    };
    // The sampled benchmark keeps its own family filter; the coverage list keeps every
    // accepted case so one cipher cannot disappear because the sample skipped it.
    if (item.source === "keyspace" || SELECTED_FAMILIES.has(family)) {
        const key = item.input + "\u0000" + item.expect;
        // A keyspace case is the only case for its arguments and is marked critical, so it
        // may claim a pair an earlier source already holds: the selection step prefers it
        // and drops the duplicate, instead of losing the keyspace case before it can be
        // sampled.
        if (force || !seen.has(key)) {
            seen.add(key);
            cases.push(entry);
        }
    }
    addCoverageCase(entry);
    return true;
}

function isDecoder(name) {
    const op = String(name || "");
    if (/^(to |convert to |generate )/i.test(op)) return false;
    if (/(encod|encrypt|compress|escape)/i.test(op)) return false;
    return /^(from|un|de)/i.test(op) || /(decod|decrypt|decompress|unescape|extract|brute)/i.test(op);
}
function isReport(name) {
    return /^(parse|analyse|analyze|extract|show|detect|scan|generate all|hex to pem|entropy|index of coincidence|frequency distribution|scatter chart|hex density chart|numberwang|hamming distance|render image|play media|syntax highlighter|magic)\b/i.test(name) ||
        /brute.?force|substitute|power set|get all casings|raw inflate|http request|dns over https|sleep|get time|generate uuid|pseudo-random|bcrypt|scrypt|argon2|bombe|colossus|yara|optical character|extract files|scan for embedded files/i.test(name);
}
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

function dcodeArgs(spec, overrides) {
    if (Array.isArray(overrides)) return overrides.slice();
    return (spec.args || []).map(arg =>
        overrides && Object.prototype.hasOwnProperty.call(overrides, arg.name) ? overrides[arg.name] : arg.value);
}
function dcodeCall(name, input, overrides) {
    const spec = dcodeSpecs.get(name);
    if (!spec || !dcodeRegistry[name]) throw new Error(`no dCode operation ${name}`);
    return new dcodeRegistry[name]().run(String(input), dcodeArgs(spec, overrides));
}
async function builtinCall(op, input, args) {
    const dish = await bake(input, [{op, args: args || []}]);
    return String(dish);
}
async function callAny(op, input, args) {
    return dcodeSpecs.has(op) ? dcodeCall(op, input, args) : builtinCall(op, input, args);
}

/* ------------------------------------------------------------ CyberChef tests */
let ccIndex = 0;
for (const test of CC_TESTS) {
    if (!Array.isArray(test.recipeConfig) || test.recipeConfig.length !== 1) continue;
    const step = test.recipeConfig[0] || {};
    const op = step.op;
    if (!op || !OPS[op] || OPS[op].flowControl) continue;
    if (!isDecoder(op) || isReport(op)) continue;
    if (!looksText(test.input, 4000) || !looksText(test.expectedOutput, 1200)) continue;
    addCase({
        id: `cc-${slug(test.name)}-${ccIndex++}`,
        name: test.name,
        family: familyFor(op),
        source: "cc",
        input: test.input,
        expect: test.expectedOutput,
        op,
        args: step.args || []
    });
}

/* ------------------------------------------------------------ dCode checks */
let dcodeCheckIndex = 0;
for (const check of allChecks()) {
    const op = check.name;
    if (!dcodeSpecs.has(op) || !isDecoder(op) || isReport(op)) continue;
    if (!looksText(check.input, 4000) || !looksText(check.expected, 1200)) continue;
    let actual;
    try {
        actual = dcodeCall(op, check.input, check.args);
    } catch (err) {
        warn(`dcode check ${op} threw: ${err.message}`);
        continue;
    }
    if (actual !== check.expected) {
        warn(`dcode check ${op} did not match its own expected output`);
        continue;
    }
    addCase({
        id: `dcode-check-${slug(op)}-${dcodeCheckIndex++}`,
        name: `${op}: ${check.input.slice(0, 36)}`,
        family: familyFor(op),
        source: "dcode",
        input: check.input,
        expect: check.expected,
        op,
        args: dcodeArgs(dcodeSpecs.get(op), check.args)
    });
}

/* ------------------------------------------------------------ dCode pairs */
for (const pair of allPairs()) {
    if (!dcodeSpecs.has(pair.encode) || !dcodeSpecs.has(pair.decode)) continue;
    if (!isDecoder(pair.decode) || isReport(pair.decode)) continue;
    const sample = pair.sample || SAMPLE;
    if (!looksText(sample, 4000)) continue;
    let encoded;
    let decoded;
    try {
        encoded = dcodeCall(pair.encode, sample, pair.args);
        decoded = dcodeCall(pair.decode, encoded, pair.args);
    } catch (err) {
        warn(`dcode pair ${pair.id} threw: ${err.message}`);
        continue;
    }
    // The pair's own sample is sometimes only an alphabet or the cipher's name. A sentence
    // roundtrip gives the ranking a real message to find and is the case the tab prefers.
    // The samples are tried in the pairs' own argument configuration; a pair that cannot
    // encode a phrase simply contributes none of these.
    // Magic runs each operation with its defaults (plus the key and the finite deep
    // keyspaces). A message generated with a different table, separator or layout cannot
    // be reproduced by that sweep, so it is not a fair cipher row.
    const sampleArgs = dcodeArgs(dcodeSpecs.get(pair.decode), pair.args);
    if (!sameArgs(sampleArgs, OPS[pair.decode]?.defaults || [])) continue;
    for (let sampleIndex = 0; sampleIndex < COVERAGE_SAMPLES.length; sampleIndex++) {
        const sample = COVERAGE_SAMPLES[sampleIndex];
        try {
            const encodedSample = dcodeCall(pair.encode, sample, pair.args);
            const decodedSample = dcodeCall(pair.decode, encodedSample, pair.args);
            if (decodedSample !== sample) continue;
            addCoverageCase({
                id: `dcode-pair-message-${slug(pair.id)}-${slug(sample)}`,
                name: `${pair.encode} → ${pair.decode}: ${sample}`,
                family: familyFor(pair.decode),
                source: "coverage",
                input: encodedSample,
                expect: sample,
                op: pair.decode,
                args: sampleArgs,
                coverageRank: sampleIndex
            });
        } catch { /* this phrase is outside the pair's alphabet */ }
    }
    if (pair.expected && decoded !== pair.expected) {
        warn(`dcode pair ${pair.id} decoded to a different value than its expected output`);
        continue;
    }
    addCase({
        id: `dcode-pair-${slug(pair.id)}`,
        name: `${pair.encode} → ${pair.decode}`,
        family: familyFor(pair.decode),
        source: "dcode",
        input: encoded,
        expect: decoded,
        op: pair.decode,
        args: dcodeArgs(dcodeSpecs.get(pair.decode), pair.args)
    });
}

/* ------------------------------------------------------------ text roundtrips */
let roundtripIndex = 0;
for (const trip of TESTPLAN.textRoundtrips || []) {
    if (!Array.isArray(trip.steps) || trip.steps.length !== 2) continue;
    const [encoder, decoder] = trip.steps;
    if (!encoder?.op || !decoder?.op || !OPS[encoder.op] || !OPS[decoder.op]) continue;
    if (isDecoder(encoder.op) || !isDecoder(decoder.op) || isReport(decoder.op)) continue;
    if (!looksText(trip.sample, 4000)) continue;
    let encoded;
    let decoded;
    try {
        encoded = await callAny(encoder.op, trip.sample, encoder.args);
        decoded = await callAny(decoder.op, encoded, decoder.args);
    } catch (err) {
        warn(`roundtrip ${trip.id} threw: ${err.message}`);
        continue;
    }
    if (decoded !== trip.sample) {
        warn(`roundtrip ${trip.id} did not return its sample`);
        continue;
    }
    addCase({
        id: `roundtrip-${slug(trip.id)}-${roundtripIndex++}`,
        name: trip.label || `${encoder.op} → ${decoder.op}`,
        family: familyFor(decoder.op),
        source: "roundtrip",
        input: encoded,
        expect: trip.sample,
        op: decoder.op,
        args: decoder.args || []
    });
}

/* ------------------------------------------------------------ keyspace cases */
async function keyBuiltin(id, family, encode, decode, encodeArgs, decodeArgs, sample = SAMPLE) {
    let encoded;
    let decoded;
    try {
        encoded = await builtinCall(encode, sample, encodeArgs);
        decoded = await builtinCall(decode, encoded, decodeArgs);
    } catch (err) {
        warn(`keyspace ${id} threw: ${err.message}`);
        return;
    }
    if (!looksText(encoded, 4000) || !looksText(decoded, 1200) || encoded === sample) {
        warn(`keyspace ${id} did not produce a usable text pair`);
        return;
    }
    addCase({
        id: `keyspace-${slug(id)}`,
        name: id,
        family,
        source: "keyspace",
        input: encoded,
        expect: decoded,
        op: decode,
        args: decodeArgs,
        critical: true
    }, true);
}
async function keyDcode(id, family, encode, decode, overrides = {}, sample = SAMPLE) {
    let encoded;
    let decoded;
    try {
        encoded = dcodeCall(encode, sample, overrides);
        decoded = dcodeCall(decode, encoded, overrides);
    } catch (err) {
        warn(`keyspace ${id} threw: ${err.message}`);
        return;
    }
    if (!looksText(encoded, 4000) || !looksText(decoded, 1200) || encoded === sample) {
        warn(`keyspace ${id} did not produce a usable text pair`);
        return;
    }
    addCase({
        id: `keyspace-${slug(id)}`,
        name: id,
        family,
        source: "keyspace",
        input: encoded,
        expect: decoded,
        op: decode,
        args: dcodeArgs(dcodeSpecs.get(decode), overrides),
        critical: true
    }, true);
}

for (const amount of [3, 5, 7, 9, 13, 15, 19, 21, 25]) {
    // ROT13 is a one-way rotation, not an involution unless the amount is 13.
    // The decode uses the complement amount, which is the label Magic reports.
    await keyBuiltin(`ROT13 shift ${amount}`, "rot", "ROT13", "ROT13",
        [true, true, false, amount], [true, true, false, (26 - amount) % 26]);
}
for (const amount of [13, 20, 30, 40, 47, 60, 70]) {
    // ROT47 rotates the 94 printable characters; the complement undoes it.
    await keyBuiltin(`ROT47 amount ${amount}`, "rot", "ROT47", "ROT47",
        [amount], [94 - amount]);
}
await keyBuiltin("ROT8000", "rot", "ROT8000", "ROT8000", [], []);
// ROT18 needs a sample with digits, or its output is ROT13's and the corpus dedupe drops it.
await keyDcode("ROT18", "rot", "ROT18", "ROT18", {}, "Attack at dawn 13 times. Meet me by the old bridge.");
await keyBuiltin("Base64 standard", "encoding", "To Base64", "From Base64",
    ["A-Za-z0-9+/="], ["A-Za-z0-9+/=", true, false]);
// The URL-safe table only differs from standard when the bytes hit the +/ and -_ slots, so
// the sample carries "???": its standard encoding uses '/', its URL-safe encoding '_'.
await keyBuiltin("Base64 URL safe", "encoding", "To Base64", "From Base64",
    ["A-Za-z0-9-_"], ["A-Za-z0-9-_", true, false], "Attack at dawn??? Meet me by the old bridge.");
await keyBuiltin("Base32 standard", "encoding", "To Base32", "From Base32",
    ["A-Z2-7="], ["A-Z2-7=", true]);
await keyBuiltin("Base32 hex", "encoding", "To Base32", "From Base32",
    ["0-9A-V="], ["0-9A-V=", true]);
await keyBuiltin("Base85 standard", "encoding", "To Base85", "From Base85",
    ["!-u"], ["!-u", true, "z"]);
await keyBuiltin("Base85 Z85", "encoding", "To Base85", "From Base85",
    ["0-9a-zA-Z.\\-:+=^!/*?&<>()[]{}@%$#"], ["0-9a-zA-Z.\\-:+=^!/*?&<>()[]{}@%$#", true, ""]);
await keyBuiltin("Base58 Bitcoin", "encoding", "To Base58", "From Base58",
    ["123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"], ["123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", true]);
await keyBuiltin("Base58 Ripple", "encoding", "To Base58", "From Base58",
    ["rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz"], ["rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz", true]);
for (const [a, b] of [[5, 8], [7, 3], [11, 6], [17, 20]]) {
    await keyBuiltin(`Affine a ${a} b ${b}`, "classical", "Affine Cipher Encode", "Affine Cipher Decode",
        [a, b], [a, b]);
}
for (const key of [4, 7, 11]) {
    await keyBuiltin(`Rail Fence key ${key}`, "transposition", "Rail Fence Cipher Encode", "Rail Fence Cipher Decode",
        [key, 0], [key, 0]);
}
for (const key of ["LEMON", "SECRET", "CIPHER"]) {
    await keyBuiltin(`Vigenere ${key}`, "polyalphabetic", "Vigenère Encode", "Vigenère Decode",
        [key], [key]);
}
for (const key of ["KEY", "SECRET"]) {
    await keyBuiltin(`Bifid ${key}`, "polyalphabetic", "Bifid Cipher Encode", "Bifid Cipher Decode",
        [key], [key]);
}
await keyBuiltin("Bacon A/B", "bacon", "Bacon Cipher Encode", "Bacon Cipher Decode",
    ["Standard (I=J and U=V)", "A/B", false, false], ["Standard (I=J and U=V)", "A/B", false]);
await keyBuiltin("Bacon invert", "bacon", "Bacon Cipher Encode", "Bacon Cipher Decode",
    ["Standard (I=J and U=V)", "A/B", false, true], ["Standard (I=J and U=V)", "A/B", true]);
// Bacon's Case translation has no encoder (the operation writes only 0/1 and A/B), so the
// cover sentence is cased here: an upper-case letter is a 1 bit, a lower-case letter a 0.
// The decoder drops everything but letters, so spaces and punctuation carry nothing.
function baconCaseCover(plain, cover) {
    const alphabet = "ABCDEFGHIKLMNOPQRSTUWXYZ";
    const bits = [];
    for (const ch of String(plain).toUpperCase()) {
        const index = alphabet.indexOf(ch);
        if (index < 0) continue;
        for (let bit = 4; bit >= 0; bit--) bits.push((index >> bit) & 1);
    }
    let out = "";
    let next = 0;
    for (const ch of String(cover)) {
        if (!/[A-Za-z]/.test(ch)) { out += ch; continue; }
        out += next < bits.length && bits[next++] ? ch.toUpperCase() : ch.toLowerCase();
    }
    return out;
}
addCase({
    id: "keyspace-bacon-case",
    name: "Bacon Case",
    family: "bacon",
    source: "keyspace",
    input: baconCaseCover(SAMPLE, "The old bridge is quiet tonight and the water moves slowly under the lantern light. The village sleeps while the river carries the last of the autumn leaves past the mill and into the dark. A single boat waits by the near bank, its rope loose and its sail folded, and nobody comes down the road before morning."),
    expect: SAMPLE.toUpperCase().replace(/[^A-Z]/g, ""),
    op: "Bacon Cipher Decode",
    args: ["Standard (I=J and U=V)", "Case", false],
    critical: true
}, true);

await keyDcode("Beaufort SECRET", "polyalphabetic", "Beaufort Cipher Encode", "Beaufort Cipher Decode",
    {Key: "SECRET"});
await keyDcode("Variant Beaufort SECRET", "polyalphabetic", "Variant Beaufort Cipher Encode", "Variant Beaufort Cipher Decode",
    {Key: "SECRET"});
await keyDcode("Porta PORTA", "polyalphabetic", "Porta Cipher Encode", "Porta Cipher Decode",
    {Key: "PORTA"});
// The deep planner enumerates Gronsfeld numeric keys 1-99. A four-digit key is not in
// that sweep, so the keyspace case uses the documented range rather than an impossible
// target.
await keyDcode("Gronsfeld 42", "polyalphabetic", "Gronsfeld Cipher Encode", "Gronsfeld Cipher Decode",
    {"Numeric key": "42"});
await keyDcode("Columnar padded SECRET", "transposition", "Columnar Transposition Encode (padded)", "Columnar Transposition Decode (padded)",
    {Key: "SECRET"});
await keyDcode("Columnar irregular CODE", "transposition", "Columnar Transposition Encode (irregular)", "Columnar Transposition Decode (irregular)",
    {Key: "CODE"});
await keyDcode("Scytale 6", "transposition", "Scytale Cipher Encode", "Scytale Cipher Decode",
    {"Letters per turn": 6});
await keyDcode("Tap digits column", "tap", "Tap Code Encode", "Tap Code Decode",
    {Format: "Digits", Order: "Column then Row"});
await keyDcode("Morse reverse", "morse", "Morse Encode", "Morse Decode",
    {Variant: "Reverse sequence", Separator: "/"});
await keyDcode("Morse standard", "morse", "Morse Encode", "Morse Decode",
    {Variant: "Standard", Separator: "/"});
// The delimiters are another spelling of the same table: slash between letters and a line
// feed between words for CyberChef's decoder, a pipe for the dcode one.
{
    const encoded = await builtinCall("To Morse Code", SAMPLE, ["-/.", "Forward slash", "Line feed"]);
    const decoded = await builtinCall("From Morse Code", encoded, ["Forward slash", "Line feed"]);
    addCase({
        id: "keyspace-morse-slash-and-line",
        name: "Morse slash and line feed",
        family: "morse",
        source: "keyspace",
        input: encoded,
        expect: decoded,
        op: "From Morse Code",
        args: ["Forward slash", "Line feed"],
        critical: true
    }, true);
}
await keyDcode("Morse pipe", "morse", "Morse Encode", "Morse Decode",
    {Variant: "Standard", Separator: "|"});
await keyDcode("Tap dots row", "tap", "Tap Code Encode", "Tap Code Decode",
    {Format: "Dots", Order: "Row then Column (by default)"});
await keyDcode("Scytale 8", "transposition", "Scytale Cipher Encode", "Scytale Cipher Decode",
    {"Letters per turn": 8});
await keyDcode("Columnar padded COL", "transposition", "Columnar Transposition Encode (padded)", "Columnar Transposition Decode (padded)",
    {Key: "COL"});
// The route decoder needs the height; Rows = 0 only resolves to one row there. The sample
// fills a 5 x 9 grid to its 45 cells, so the encode and decode agree on the same grid.
await keyDcode("Route columns 5", "transposition", "Route Cipher Encode", "Route Cipher Decode",
    {Columns: 5, "Rows (0 = as many as needed)": 9});

/* ------------------------------------------------------------ selection */
function pickEven(list, count) {
    const sorted = list.slice().sort((a, b) => a.id.localeCompare(b.id));
    if (sorted.length <= count) return sorted;
    const out = [];
    for (let i = 0; i < count; i++) out.push(sorted[Math.floor(i * sorted.length / count)]);
    return out;
}

const bySource = source => cases.filter(item => item.source === source);
const selected = [
    ...pickEven(bySource("keyspace"), TARGETS.keyspace),
    ...pickEven(bySource("cc"), TARGETS.cc),
    ...pickEven(bySource("dcode"), TARGETS.dcode),
    ...pickEven(bySource("roundtrip"), TARGETS.roundtrip)
];

/* One representative case per cipher operation, for the Magic tab. The benchmark samples
 * families so one run stays under half an hour; the tab is the complete list, so every
 * operation the corpus can produce a text vector for appears once. */
function cipherCaseScore(item) {
    const words = (String(item.expect).match(/[A-Za-z][A-Za-z'’-]{2,}/g) || []).length;
    const defaults = OPS[item.op]?.defaults || [];
    return (item.critical ? 12 : 0) +
        (sameArgs(item.args || [], defaults) ? 4 : 0) +
        (item.source === "keyspace" ? 2 : 0) +
        (Number.isFinite(item.coverageRank) ? 10 - item.coverageRank : 0) +
        Math.min(6, words) +
        (/\s/.test(String(item.expect).trim()) ? 1 : 0) -
        Math.max(0, String(item.input).length - 1200) / 1000;
}
const cipherGroups = new Map();
for (const item of coverage) {
    const list = cipherGroups.get(item.op) || [];
    list.push(item);
    cipherGroups.set(item.op, list);
}
const ciphers = [];
for (const [op, list] of cipherGroups) {
    list.sort((a, b) => cipherCaseScore(b) - cipherCaseScore(a) ||
        String(a.input).length - String(b.input).length ||
        String(a.id).localeCompare(String(b.id)));
    const pick = list[0];
    ciphers.push({
        ...pick,
        // A base64 or JWT reads on the shallow pass, so Auto stays there. The classical
        // ciphers need the deep families; the benchmark already proves depth 5 finds them.
        depth: pick.family === "encoding" || pick.family === "document" ? 2 : 5
    });
}
ciphers.sort((a, b) => a.family.localeCompare(b.family) || a.op.localeCompare(b.op));
const final = [];
const finalSeen = new Set();
for (const item of selected) {
    const key = item.input + "\u0000" + item.expect;
    if (finalSeen.has(key)) continue;
    finalSeen.add(key);
    final.push(item);
}
final.sort((a, b) => (b.critical ? 1 : 0) - (a.critical ? 1 : 0) ||
    a.family.localeCompare(b.family) || a.id.localeCompare(b.id));

fs.mkdirSync(new URL("../assets/", import.meta.url), {recursive: true});
fs.writeFileSync(OUT, JSON.stringify({
    version: 2,
    generated: new Date().toISOString(),
    sample: SAMPLE,
    cases: final,
    ciphers
}, null, 2) + "\n");

const countBy = key => final.reduce((map, item) => {
    map[item[key]] = (map[item[key]] || 0) + 1;
    return map;
}, {});
console.log(`wrote ${final.length} cases to assets/magic-corpus.json`);
console.log(`  ciphers: ${ciphers.length} operations across ${new Set(ciphers.map(item => item.family)).size} families`);
console.log(`  sources: ${JSON.stringify(countBy("source"))}`);
console.log(`  families: ${JSON.stringify(countBy("family"))}`);
console.log(`  keyspace critical: ${final.filter(item => item.critical).length}`);
if (warnings.length) {
    console.log(`  ${warnings.length} warning(s):`);
    for (const message of warnings.slice(0, 20)) console.log(`    - ${message}`);
    if (warnings.length > 20) console.log(`    ... and ${warnings.length - 20} more`);
}
