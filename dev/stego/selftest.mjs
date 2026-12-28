/* Runs the steganography module in Node, the same text the worker evaluates ------
 *   node dev/stego/selftest.mjs
 *
 * Checks the primitives against independent vectors (MD5, a DES FIPS vector, Java
 * Random's published seed-0 sequence), then runs the real operation classes over
 * OpenStego fixtures built here, over the committed vendor JPHide 0.3 and 0.51
 * fixtures, over the committed vendor StegoShare 1.01 carriers, over the
 * committed vendor StegFS volumes and OutGuess 0.2 and 0.4 carriers, over Outguess
 * Rebirth (OGR Web) carriers, and over a fresh
 * JPEG hidden by the reference jphide from the original JPHS package when
 * /tmp/jphs-ref is present, over the JSteg fixture written by Upham's own
 * jpeg-jsteg-v4 build, over the plain, compressed and encrypted text
 * carriers written by SNOW 20130616 itself, over 3-symbol and full text
 * carriers written by the zwsp-steg 1.0.1 npm package, over the text carrier
 * written by geezee's Steg 1.0, over the PDF carrier written by aagallag's
 * PDFStego, over PDFs written by pdf_hide's original, improved and custom-range
 * modes, over WAVs written by
 * stego-lsb 1.7.4's WavSteg at 8-bit mono, 16-bit mono, 24-bit stereo and
 * 32-bit stereo, and over BMP, WAV and JPEG carriers written by SilentEye 0.4.3's
 * own plug-ins, including its AES-256 encrypted layout and the JPEG luminance-
 * interval table and block walk, over PNG carriers written by Stegano 3.0.0's
 * stegano-lsb, including its UTF-32LE encoding and a non-default generator
 * order, over PNG, WAV and JPEG carriers written by
 * stegpy 0.2.0, including its Fernet-encrypted layout and JPEG DCT path, and
 * over JPEG, BMP, WAV and AU carriers written by steghide 0.5.1 and 0.6.0,
 * including the default AES-256-CBC layout, -e none -Z, -K -N, all three
 * Rijndael block sizes, every Tier 2 and Tier 3 cipher and every block-cipher
 * mode, plus 24/8/4-bit BMP, 8/16-bit PCM WAV and mu-law/PCM8/PCM16 AU
 * carriers, over BMP, PNG, GIF and JPEG carriers made by a headless harness
 * built from StegoSuite 0.9.4's source, over MPEG-1 Layer III carriers
 * written by the official MP3Stego 1.1.19 encoder, and over OpenPuff 4.01 and
 * 4.00 vendor PNG, JPEG, MP4/M4A, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF,
 * TGA and VOB carriers and ZIP archives (A-only, password-triple, chain, decoy, carrier structural
 * failures, ZIP/CFOP expansion and failure cases, including mixed PNG/JPEG/AIFF+BMP,
 * PNG/3GPP, PNG/BMP+FLV, MPG, VOB, Next/Sun, PNG/BMP/AIFF+PCX, SWF/PNG/JPEG/BMP/AIFF/PCX/PDF/FLV and
 * TGA/PNG, PNG/TGA, TGA/JPEG/BMP/AIFF/PCX/PDF/SWF chains).
 *
 * The OpenStego fixtures are embedded with an independent writer that follows the
 * Java classes, and the encryption branch is produced with Node's OpenSSL 3DES in
 * single-DES mode (K1=K2=K3), not with this runtime. PNG encoding/decoding is the
 * pngjs package the CyberChef build already depends on, and JPEG decoding uses
 * jpeg-js from the same dependency tree.
 *
 * The `OpenPuff` block runs all seven hundred forty-four committed OpenPuff 4.01/4.00 vendor fixtures
 * (ten PNG, ten 3GPP, fourteen JPEG, ten MP4/M4A, twelve AIFF, twelve Bitmap, sixteen
 * FLV, twenty-eight MP3, thirty-six MPG, thirty-two Next/Sun (twelve core and twenty
 * accepted shapes), seventy-eight PCX (fourteen core and sixty-four accepted shapes),
 * eighty-six PDF (twelve core, sixty-four accepted shapes and ten mixed chains),
 * seventy-four SWF (twelve core, forty-six accepted shapes and sixteen mixed chains),
 * one hundred fifty-two TGA (ten core, one hundred twenty-six accepted shapes and sixteen mixed chains),
 * one hundred eight WAVE (twelve core, seventy accepted shapes and twenty-six mixed chains),
 * and sixty-six VOB (ten core, thirty-eight accepted shapes and eighteen mixed chains)),
 * including Auto/explicit version, passwords, bit levels, chain order, decoys,
 * PNG/JPEG/MP4/3GPP/AIFF/Bitmap/FLV/MP3/MPG/VOB/Next/Sun/PCX/PDF/SWF/TGA/WAVE structural failures, ZIP/CFOP
 * envelope handling, mixed chains and the exported size/limit helpers. The `OpenPuff
 * crypto` block exercises the generated libObfuscate WebAssembly bridge: Multi,
 * Scramble and CSPRNG known vectors, 2 MB round-trips, fresh-engine determinism,
 * SKEIN512 determinism and password/length rejection.
 */
import fs from "node:fs";
import zlib from "node:zlib";
import crypto from "node:crypto";
import {execFileSync} from "node:child_process";
import {PNG} from "pngjs";
import jpeg from "jpeg-js";
import {MODULE_NAME, allOps, renderModule} from "./payload.mjs";
import {hideOps} from "./ops-hide.mjs";

globalThis.self = {OperationConfig: {}, OpModules: {}, postMessage() {}};
(0, eval)(renderModule({exposeInternals: true}));
const T = globalThis.self.CipherFlowStegoTest;
const registry = globalThis.self.OpModules[MODULE_NAME];
const config = globalThis.self.OperationConfig;

let failures = 0;
let executed = 0;

function pass(name, detail = "") {
    executed++;
    console.log(`ok    ${name}${detail ? "  " + detail : ""}`);
}

function report(name, detail) {
    failures++;
    console.log(`FAIL  ${name}\n      ${detail}`);
}

function check(name, condition, detail) {
    if (condition) pass(name);
    else report(name, detail || "condition was false");
}

function bytes(name, actual, expected) {
    const a = Buffer.from(actual);
    const e = Buffer.from(expected);
    if (a.equals(e)) {
        pass(name, `${a.length} bytes`);
    } else {
        let at = 0;
        while (at < a.length && at < e.length && a[at] === e[at]) at++;
        report(name, `${a.length} bytes, expected ${e.length}; first difference at ${at}: ${a.subarray(at, at + 8).toString("hex")} vs ${e.subarray(at, at + 8).toString("hex")}`);
    }
}

function throws(name, fn) {
    try {
        const value = fn();
        if (value && typeof value.then === "function") {
            return value.then(
                () => report(name, "did not throw"),
                () => pass(name)
            );
        }
        report(name, "did not throw");
    } catch (err) {
        pass(name);
    }
    return Promise.resolve();
}

// Both formats rely on a padding check or a 24-bit length, not an authentication
// tag, so a wrong password may fail loudly or return different bytes. What it must
// never do is hand back the hidden file.
async function wrongSecret(name, fn, expected) {
    try {
        const got = await fn();
        check(name, !Buffer.from(got).equals(Buffer.from(expected)), "returned the hidden payload");
    } catch (err) {
        pass(name);
    }
}

function arrayBuffer(buf) {
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function toBuffer(value) {
    if (value instanceof ArrayBuffer) return Buffer.from(value);
    if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    if (Array.isArray(value)) return Buffer.from(value);
    return Buffer.from(String(value), "utf8");
}

const specs = new Map(allOps().map(spec => [spec.name, spec]));

/* ------------------------------------------------ fixture manifest schema */
// The browser test reads preview modes and expected-error fixtures directly
// from this manifest. Reject malformed entries here, before a browser run can
// misread a binary payload as an image or try to decode a negative fixture.
{
    const dir = new URL("./fixtures/", import.meta.url);
    const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8"));
    const fixtures = Array.isArray(manifest.fixtures) ? manifest.fixtures : [];
    const seen = new Set();
    const problems = [];
    for (const fixture of fixtures) {
        const label = fixture.id || "(missing id)";
        if (!fixture.id) problems.push(`${label}: missing id`);
        else if (seen.has(fixture.id)) problems.push(`${label}: duplicate id`);
        seen.add(fixture.id);
        if (!fixture.operation || !specs.has(fixture.operation)) {
            problems.push(`${label}: unknown operation ${JSON.stringify(fixture.operation)}`);
        }
        if (!Array.isArray(fixture.values)) problems.push(`${label}: values is not an array`);
        if (!fixture.carrier || !fs.existsSync(new URL(fixture.carrier, dir))) {
            problems.push(`${label}: carrier ${JSON.stringify(fixture.carrier)} is missing`);
        }
        if (fixture.preview !== undefined && fixture.preview !== "hex") {
            problems.push(`${label}: unsupported preview mode ${JSON.stringify(fixture.preview)}`);
        }
        if (fixture.binary !== undefined && typeof fixture.binary !== "boolean") {
            problems.push(`${label}: binary must be a boolean`);
        }
        if (fixture.expectedError !== undefined) {
            if (typeof fixture.expectedError !== "string" || !fixture.expectedError.trim()) {
                problems.push(`${label}: expectedError must be a non-empty string`);
            }
            if (fixture.payload && !fs.existsSync(new URL(fixture.payload, dir))) {
                problems.push(`${label}: payload ${JSON.stringify(fixture.payload)} is missing`);
            }
        } else if (!fixture.payload || !fs.existsSync(new URL(fixture.payload, dir))) {
            problems.push(`${label}: payload ${JSON.stringify(fixture.payload)} is missing (use expectedError for a negative fixture)`);
        }
        if (fixture.preview === "hex" && !fixture.payload) {
            problems.push(`${label}: a hex preview needs a payload`);
        }
        if (fixture.protected && fixture.expectedError === undefined) {
            problems.push(`${label}: a protected fixture must declare expectedError`);
        }
    }
    check("fixture manifest IDs are unique", seen.size === fixtures.length,
        `${seen.size} unique IDs for ${fixtures.length} fixtures`);
    check("fixture manifest preview and expected-error fields are valid", problems.length === 0,
        problems.join("; "));
}

async function runOp(name, input, args) {
    const cls = registry[name];
    if (!cls) throw new Error(`${name} was not registered`);
    const spec = specs.get(name);
    const dish = spec && spec.inputType === "string"
        ? (typeof input === "string" ? input : Buffer.from(input).toString("utf8"))
        : arrayBuffer(Buffer.from(input));
    const raw = await new cls().run(dish, args);
    if (spec && spec.outputType === "string") {
        if (typeof raw !== "string") {
            throw new Error(`${name} returned ${Object.prototype.toString.call(raw)}, not a string`);
        }
        return raw;
    }
    if (spec && spec.outputType === "List<File>") {
        if (!Array.isArray(raw) || !raw.length || typeof raw[0].arrayBuffer !== "function") {
            throw new Error(`${name} returned ${Object.prototype.toString.call(raw)}, not a List<File>`);
        }
        return Buffer.from(await raw[0].arrayBuffer());
    }
    // CyberChef's worker clones a byteArray dish through JSON, so an operation must
    // hand back a plain numeric array: a Uint8Array comes back from the clone as a
    // plain object and the worker rejects it. Catch the boundary here as well as in
    // the browser.
    if (!Array.isArray(raw)) {
        throw new Error(`${name} returned ${Object.prototype.toString.call(raw)}, not a plain byte array`);
    }
    return toBuffer(raw);
}

async function runOpFile(name, input, args) {
    const cls = registry[name];
    if (!cls) throw new Error(`${name} was not registered`);
    const spec = specs.get(name);
    const dish = spec && spec.inputType === "string"
        ? (typeof input === "string" ? input : Buffer.from(input).toString("utf8"))
        : arrayBuffer(Buffer.from(input));
    const raw = await new cls().run(dish, args);
    if (!Array.isArray(raw) || raw.length !== 1 || !raw[0] || typeof raw[0].arrayBuffer !== "function") {
        throw new Error(`${name} returned ${Object.prototype.toString.call(raw)}, not a one-file List<File>`);
    }
    return {name: raw[0].name, bytes: Buffer.from(await raw[0].arrayBuffer())};
}

/* ------------------------------------------------ JPEG coefficient writer */
// Every committed JPEG carrier goes read -> write -> read: the coefficients must come
// back identical and the pixels unchanged. A file that is not touched at all comes back
// byte for byte, except that some encoders pad the last scan byte with zero bits where
// this writer pads with ones (both legal, and no decoder reads them).
{
    const manifest = JSON.parse(fs.readFileSync(new URL("./fixtures/manifest.json", import.meta.url), "utf8"));
    const dir = new URL("./fixtures/", import.meta.url);
    const carriers = [...new Set((manifest.fixtures || []).map(f => f.carrier)
        .filter(name => /\.(jpe?g|jfif)$/i.test(name)))];
    const problems = [];
    let identical = 0, padOnly = 0;
    const blockBytes = block => Buffer.from(block.buffer, block.byteOffset, block.byteLength);
    const sameBlocks = (a, b) => {
        if (a.length !== b.length) return false;
        for (let r = 0; r < a.length; r++) {
            if (!b[r] || a[r].length !== b[r].length) return false;
            for (let c = 0; c < a[r].length; c++) {
                if (!b[r][c] || blockBytes(a[r][c]).compare(blockBytes(b[r][c])) !== 0) return false;
            }
        }
        return true;
    };
    const pixels = bytes => Buffer.from(jpeg.decode(bytes, {useTArray: true, formatAsRGBA: false}).data);
    // The last scan byte before the terminating marker may differ only in its pad bits.
    const padOnlyDifference = (original, written) => {
        if (original.length !== written.length) return false;
        let at = 0;
        while (at < original.length && original[at] === written[at]) at++;
        if (at === original.length) return true;
        if (at + 3 !== original.length) return false;
        const after = original.subarray(original.length - 2);
        if (after[0] !== 0xff || after[1] !== 0xd9) return false;
        return (original[at] & written[at]) === original[at];
    };
    for (const name of carriers) {
        const original = fs.readFileSync(new URL(name, dir));
        let decoded;
        try {
            decoded = T.jpegCoefficients(original);
        } catch (err) {
            problems.push(`${name}: read failed — ${err.message}`);
            continue;
        }
        let written, reread;
        try {
            written = Buffer.from(T.hide.writeJpegCoefficients(decoded, decoded.components));
            reread = T.jpegCoefficients(written);
        } catch (err) {
            problems.push(`${name}: write failed — ${err.message}`);
            continue;
        }
        if (reread.components.length !== decoded.components.length) {
            problems.push(`${name}: the component count changed`);
            continue;
        }
        for (let i = 0; i < decoded.components.length; i++) {
            if (!sameBlocks(decoded.components[i].blocks, reread.components[i].blocks)) {
                problems.push(`${name}: component ${decoded.components[i].id} coefficients changed`);
                break;
            }
        }
        if (!pixels(original).equals(pixels(written))) problems.push(`${name}: the pixels changed`);
        if (written.equals(original)) identical++;
        else if (padOnlyDifference(original, written)) padOnly++;
        else problems.push(`${name}: the untouched file was not reproduced byte for byte`);
    }
    check(`JPEG coefficients survive a write round-trip (${carriers.length} carriers: ${identical} identical, ${padOnly} pad-bit only)`,
        problems.length === 0, problems.join("; "));

    // One changed coefficient has to come back as that coefficient and nothing else.
    const sample = fs.readFileSync(new URL(carriers[0], dir));
    const edited = T.jpegCoefficients(sample);
    const target = edited.components[0].blocks[0][0];
    const before = Array.from(target);
    target[7] = target[7] === 0 ? 1 : target[7] + 1;
    const changed = Buffer.from(T.hide.writeJpegCoefficients(edited, edited.components));
    const back = T.jpegCoefficients(changed);
    const after = Array.from(back.components[0].blocks[0][0]);
    let moved = 0;
    for (let i = 0; i < 64; i++) if (before[i] !== after[i]) moved++;
    check(`${carriers[0]}: a changed coefficient round-trips`, moved === 1 && after[7] === target[7],
        `${moved} coefficients changed: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);

    await throws("JPEG coefficient writer refuses a progressive scan", () => T.hide.writeJpegCoefficients({
        state: {frame: {}, progressive: true, precision: 8, scanComponents: [{}], data: new Uint8Array(4)}
    }, []));
    await throws("JPEG coefficient writer refuses a 12-bit scan", () => T.hide.writeJpegCoefficients({
        state: {frame: {}, progressive: false, precision: 12, scanComponents: [{}], data: new Uint8Array(4)}
    }, []));
}

/* ------------------------------------------------------------ hide contract */
// The Direction argument is the LAST argument of every hider, and a missing value
// means Extract, so the committed fixture `values` arrays keep working.
const HIDER_COUNT = 37;
{
    const directional = allOps().filter(spec => spec.name !== "PNG Palette Index Reveal");
    const problems = [];
    if (directional.length !== HIDER_COUNT) problems.push(`${directional.length} hider specs, expected ${HIDER_COUNT}`);
    for (const spec of directional) {
        const args = spec.args || [];
        const last = args[args.length - 1];
        if (!last || last.name !== "Direction" || last.type !== "option" ||
            JSON.stringify(last.value) !== JSON.stringify(["Extract", "Hide"])) {
            problems.push(`${spec.name}: the last argument is not the Direction option`);
        }
    }
    check("every hider ends with a Direction argument", problems.length === 0, problems.join("; "));
    const plain = allOps().find(spec => spec.name === "PNG Palette Index Reveal");
    check("PNG Palette Index Reveal has no Direction argument",
        Boolean(plain) && plain.args.length === 0, JSON.stringify(plain && plain.args));
}

// Until a hide body exists the dispatcher must fail cleanly, not fall through to the
// extractor with a Direction string sitting in its arguments.
{
    const envelope = T.hide.packCoverPayload(new Uint8Array(0), new Uint8Array(0));
    const problems = [];
    let pending = 0;
    for (const spec of allOps()) {
        if (spec.name === "PNG Palette Index Reveal" || hideOps[spec.name]) continue;
        pending++;
        const dish = spec.inputType === "string" ? T.hide.toLatin1String(envelope) : envelope;
        let message = "(no error)";
        try {
            await runOp(spec.name, dish, directionArgs(spec.name, [], "Hide"));
        } catch (err) {
            message = err.message || String(err);
        }
        const wanted = `${spec.name}: Hide is not implemented yet.`;
        if (message !== wanted) problems.push(`${spec.name}: ${message}`);
    }
    check(`unimplemented Hide directions fail cleanly (${pending} pending)`,
        problems.length === 0, problems.join("; "));
}

// Hide-direction round-trip: pack the cover and payload into the CFHP envelope the
// node editor sends, run the operation with Direction=Hide, then feed the carrier it
// returns to the same operation with Direction=Extract and require the payload back.
// The full argument array for a run: the operation's own defaults, the caller's values
// in their slots, and the Direction value in the last one. The dispatcher reads
// Direction at that fixed position, so a short array would read the wrong slot.
function directionArgs(op, extractArgs = [], direction = "Extract") {
    const spec = specs.get(op);
    const args = (spec.args || []).map(arg => {
        if (Array.isArray(arg.value)) return arg.value[arg.defaultIndex ?? 0];
        return arg.value;
    });
    for (let i = 0; i < extractArgs.length && i < args.length - 1; i++) args[i] = extractArgs[i];
    args[args.length - 1] = direction;
    return args;
}

// A Hide run answers with the carrier, which is bytes even for an extractor whose own
// answer is text, so it is not held to the operation's declared output type.
async function runHideOp(name, dish, args) {
    const cls = registry[name];
    if (!cls) throw new Error(`${name} was not registered`);
    const spec = specs.get(name);
    const input = spec && spec.inputType === "string"
        ? (typeof dish === "string" ? dish : Buffer.from(dish).toString("latin1"))
        : arrayBuffer(Buffer.from(dish));
    return new cls().run(input, args);
}

// Hide-direction round-trip: pack the cover and payload into the CFHP envelope the
// node editor sends, run the operation with Direction=Hide, then feed the carrier it
// returns to the same operation with Direction=Extract and require the payload back.
async function hideRoundTrip(op, cover, payload, extractArgs = []) {
    const spec = specs.get(op);
    if (!spec) throw new Error(`${op} was not registered`);
    const envelope = Buffer.from(T.hide.packCoverPayload(Buffer.from(cover), Buffer.from(payload)));
    const raw = await runHideOp(op, envelope, directionArgs(op, extractArgs, "Hide"));
    // A "List<File>" extractor gets its carrier back as a one-file list; a byteArray
    // output is a plain numeric array, which JSON cloning in the worker can carry.
    const isFileList = Array.isArray(raw) && raw[0] && typeof raw[0].arrayBuffer === "function";
    if (spec.outputType === "byteArray") {
        check(`${op} Hide returns a plain byte array`, Array.isArray(raw),
            Object.prototype.toString.call(raw));
    }
    const hidden = typeof raw === "string"
        ? raw
        : isFileList
            ? Buffer.from(await raw[0].arrayBuffer())
            : Buffer.from(raw);
    const out = await runOp(op, hidden, directionArgs(op, extractArgs, "Extract"));
    const got = typeof out === "string" ? Buffer.from(out, "utf8") : Buffer.from(out);
    const wanted = Buffer.from(payload);
    check(`${op} Hide round-trip`, got.equals(wanted),
        `${got.length} bytes back, expected ${wanted.length}: ${got.subarray(0, 32).toString("hex")} vs ${wanted.subarray(0, 32).toString("hex")}`);
    return hidden;
}

/* ---------------------------------------------------------------- primitives */
check("module registers every operation", Object.keys(registry).length === allOps().length, JSON.stringify(Object.keys(registry)));
for (const spec of allOps()) {
    check(`${spec.name} has operation config`, Boolean(config[spec.name]), "missing from OperationConfig");
    const expectedInput = spec.inputType || "ArrayBuffer";
    const expectedOutput = spec.outputType || "byteArray";
    check(`${spec.name} declares ${expectedInput} input and ${expectedOutput} output`,
        config[spec.name] && config[spec.name].inputType === expectedInput && config[spec.name].outputType === expectedOutput,
        JSON.stringify(config[spec.name] && {input: config[spec.name].inputType, output: config[spec.name].outputType}));
}

const md5 = value => Buffer.from(T.md5(Buffer.from(value))).toString("hex");
check("MD5 empty", md5("") === "d41d8cd98f00b204e9800998ecf8427e", md5(""));
check("MD5 abc", md5("abc") === "900150983cd24fb0d6963f7d28e17f72", md5("abc"));

const sha1 = value => Buffer.from(T.f5Sha1(Buffer.from(value))).toString("hex");
check("SHA-1 empty", sha1("") === "da39a3ee5e6b4b0d3255bfef95601890afd80709", sha1(""));
check("SHA-1 abc", sha1("abc") === "a9993e364706816aba3e25717850c26c9cd0d89d", sha1("abc"));
check("MD5 long", md5("The quick brown fox jumps over the lazy dog") === "9e107d9d372bb6826bd81d3542a419d6");

const desKeys = T.desSubkeys(Buffer.from("133457799BBCDFF1", "hex"));
bytes("DES FIPS 81 decrypt vector",
    T.desDecryptBlock(Buffer.from("85E813540F0AB405", "hex"), desKeys),
    Buffer.from("0123456789ABCDEF", "hex"));

// FIPS-197 appendix C.3: one AES-256 block; then a raw-CBC vector from OpenSSL,
// because StegFS does not use PKCS#7 padding and WebCrypto would add it.
bytes("AES-256 FIPS 197 decrypt vector",
    T.aes256CbcDecrypt(
        Buffer.from("8ea2b7ca516745bfeafc49904b496089", "hex"),
        Buffer.from("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "hex"),
        Buffer.alloc(16)),
    Buffer.from("00112233445566778899aabbccddeeff", "hex"));
{
    const key = crypto.randomBytes(32);
    const iv = crypto.randomBytes(16);
    const plain = crypto.randomBytes(2016);
    const cipher = crypto.createCipheriv("aes-256-cbc", key, iv);
    cipher.setAutoPadding(false);
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    bytes("AES-256 raw CBC decrypt (2016 bytes)", T.aes256CbcDecrypt(encrypted, key, iv), plain);
    await throws("AES-256 CBC rejects a partial block", () => T.aes256CbcDecrypt(Buffer.alloc(15), key, iv));
}

// StegCloak's stream is LZUTF8-compressed UTF-8 text and AES-256-CTR. These
// vectors come from the vendor lzutf8 package and Node's own OpenSSL, not from
// the runtime being checked.
{
    const compressed = Buffer.from("53746567436c6f616b204c5a5554463820636f6d7072657373696f6e20746573742e20df23df23df23cc23636166c3a920e697a5e69cace8aa9e", "hex");
    bytes("LZUTF8 decompression vector", T.lzutf8Decompress(compressed),
        Buffer.from("StegCloak LZUTF8 compression test. ".repeat(4) + "café 日本語", "utf8"));

    const key = crypto.randomBytes(32);
    const iv = crypto.randomBytes(16);
    const plain = crypto.randomBytes(333);
    const cipher = crypto.createCipheriv("aes-256-ctr", key, iv);
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    bytes("AES-256 CTR (333 bytes)", T.stegcloakAesCtr(encrypted, key, iv), plain);

    const salt = Buffer.from("0102030405060708", "hex");
    bytes("PBKDF2-HMAC-SHA512 (10,000 rounds, 48 bytes)",
        await T.pbkdf2Sha512(Buffer.from("stegcloak"), salt, 10000, 48),
        crypto.pbkdf2Sync("stegcloak", salt, 10000, 48, "sha512"));
}

// The B_ (big-endian block) vectors from the bf.c self-test JPHS ships.
for (const vector of [
    {key: "abcdefghijklmnopqrstuvwxyz", plain: "424c4f5746495348", cipher: "324ed0fef413a203"},
    {key: "Who is John Galt?", plain: "fedcba9876543210", cipher: "cc91732b8022f684"}
]) {
    const key = T.bfExpandKey(Buffer.from(vector.key));
    const state = Buffer.from(vector.plain, "hex");
    T.bfEncryptBytes(state, key);
    check(`Blowfish encrypt (${vector.key})`, state.toString("hex") === vector.cipher, state.toString("hex"));
    T.bfDecryptBytes(state, key);
    bytes(`Blowfish decrypt (${vector.key})`, state, Buffer.from(vector.plain, "hex"));
}

check("JPHide 0.51 keeps a 50-byte passphrase",
    Buffer.from(T.jphideV05Pass("a".repeat(50))).equals(Buffer.from("a".repeat(50))));
check("JPHide 0.51 folds a passphrase over 50 bytes",
    Buffer.from(T.jphideV05Pass("0123456789".repeat(6))).equals(
        Buffer.concat([Buffer.alloc(10), Buffer.from("0123456789".repeat(4))])),
    Buffer.from(T.jphideV05Pass("0123456789".repeat(6))).toString("hex"));
check("JPHide 0.51 allows an empty passphrase", T.jphideV05Pass("").length === 0);

check("Java Random seed 0 next()", T.javaRandom(0n).next() === -1155484576, String(T.javaRandom(0n).next()));
const jr = T.javaRandom(0n);
const sequence = [jr.nextInt(100), jr.nextInt(100), jr.nextInt(100), jr.nextInt(100), jr.nextInt(100)];
check("Java Random seed 0 nextInt(100)", sequence.join(",") === "60,48,29,47,15", sequence.join(","));
check("Java Random empty-password seed", T.passwordSeed("") === 98234782n, String(T.passwordSeed("")));

// SNOW's ICE key is one level for a short password. The IV and first CFB
// keystream block come from the vendor ice.c with the same password, so this
// catches a wrong S-box, key schedule or block byte order before any carrier.
{
    const key = T.snowIceKey("snow-pass");
    const iv = T.snowIceEncryptBlock(key, key.material.subarray(0, 8));
    check("SNOW ICE uses one level for a short password", key.rounds === 16, String(key.rounds));
    bytes("SNOW ICE IV", iv, Buffer.from("f842c2eafa58cc5b", "hex"));
    bytes("SNOW ICE first CFB keystream block", T.snowIceEncryptBlock(key, iv), Buffer.from("5531ef2b8cdf99d4", "hex"));
}

/* ------------------------------------------------------------ OpenStego fixtures */
const SALT = Buffer.from([0x28, 0x5f, 0x71, 0xc9, 0x1e, 0x35, 0x0a, 0x62]);

// Node's OpenSSL exposes des-ede3-cbc; K1=K2=K3 is exactly single DES.
function pbeEncrypt(data, password) {
    const pass = Buffer.alloc(password.length);
    for (let i = 0; i < password.length; i++) pass[i] = password.charCodeAt(i) & 0xff;
    let hash = crypto.createHash("md5").update(Buffer.concat([pass, SALT])).digest();
    for (let i = 1; i < 7; i++) hash = crypto.createHash("md5").update(hash).digest();
    const key = Buffer.concat([hash.subarray(0, 8), hash.subarray(0, 8), hash.subarray(0, 8)]);
    const cipher = crypto.createCipheriv("des-ede3-cbc", key, hash.subarray(8, 16));
    cipher.setAutoPadding(true);
    return Buffer.concat([cipher.update(data), cipher.final()]);
}

function makeRgba(width, height) {
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        rgba[i * 4] = (i * 37 + 11) & 0xff;
        rgba[i * 4 + 1] = (i * 73 + 29) & 0xff;
        rgba[i * 4 + 2] = (i * 101 + 7) & 0xff;
        rgba[i * 4 + 3] = 255;
    }
    return rgba;
}

function headerFor(dataLength, channelBits, fileName, compression, encryption) {
    const name = Buffer.from(fileName, "utf8");
    const out = Buffer.alloc(18 + name.length);
    out.write("OPENSTEGO", 0, "ascii");
    out[9] = 1;
    out[10] = dataLength & 0xff;
    out[11] = (dataLength >> 8) & 0xff;
    out[12] = (dataLength >> 16) & 0xff;
    out[13] = 0; // OpenStego's byteToInt(...) << 32 is a shift by 0, so this byte is written as 0
    out[14] = channelBits;
    out[15] = name.length;
    out[16] = compression ? 1 : 0;
    out[17] = encryption ? 1 : 0;
    name.copy(out, 18);
    return out;
}

function channelBitsFor(width, height, headerSize, dataLength) {
    let channelBits = 1;
    while ((width * height * 3 * channelBits) / 8 < headerSize + dataLength) {
        channelBits++;
        if (channelBits > 8) throw new Error("fixture image is too small");
    }
    return channelBits;
}

function prepare(width, height, payload, fileName, password, compression, encryption) {
    let data = Buffer.from(payload);
    if (compression) data = zlib.gzipSync(data);
    if (encryption) data = pbeEncrypt(data, password);
    const headerSize = 18 + Buffer.byteLength(fileName, "utf8");
    const channelBits = channelBitsFor(width, height, headerSize, data.length);
    return {
        header: headerFor(data.length, channelBits, fileName, compression, encryption),
        data,
        channelBits
    };
}

function embedSequential(rgba, width, height, fixture) {
    let x = 0, y = 0, currBit = 0, channelBits = 1;

    function putByte(byte) {
        for (let i = 0; i < 8; i++) {
            const bit = (byte >> (7 - i)) & 1;
            const pixel = (y * width + x) * 4;
            const group = Math.floor(currBit / channelBits);
            const groupBit = currBit % channelBits;
            const shift = channelBits - groupBit - 1;
            rgba[pixel + group] = (rgba[pixel + group] & ~(1 << shift)) | (bit << shift);
            currBit++;
            if (currBit === 3 * channelBits) {
                currBit = 0;
                x++;
                if (x === width) {
                    x = 0;
                    y++;
                    if (y === height) throw new Error("fixture overflow");
                }
            }
        }
    }

    for (const byte of fixture.header) putByte(byte);
    if (currBit !== 0) {
        currBit = 0;
        x++;
        if (x === width) { x = 0; y++; }
    }
    channelBits = fixture.channelBits;
    for (const byte of fixture.data) putByte(byte);
}

function embedRandom(rgba, width, height, fixture, password) {
    const rand = T.javaRandom(T.passwordSeed(password));
    const used = new Uint8Array(width * height * 3); // bitset: eight bit slots per RGB channel
    let channelBits = 1;

    function putBit(bit) {
        for (;;) {
            const x = rand.nextInt(width);
            const y = rand.nextInt(height);
            const channel = rand.nextInt(3);
            const slot = rand.nextInt(channelBits);
            const index = ((y * width + x) * 3 + channel) * 8 + slot;
            if ((used[index >> 3] >>> (index & 7)) & 1) continue;
            used[index >> 3] |= 1 << (index & 7);
            const offset = (y * width + x) * 4 + [2, 1, 0][channel];
            rgba[offset] = (rgba[offset] & ~(1 << slot)) | (bit << slot);
            return;
        }
    }

    for (const byte of fixture.header) {
        for (let i = 0; i < 8; i++) putBit((byte >> (7 - i)) & 1);
    }
    channelBits = fixture.channelBits;
    for (const byte of fixture.data) {
        for (let i = 0; i < 8; i++) putBit((byte >> (7 - i)) & 1);
    }
}

function pngOf(rgba, width, height) {
    return PNG.sync.write({width, height, data: rgba}, {colorType: 6});
}

globalThis.cfStegoDecodeImage = bytes => {
    if (bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
        const image = jpeg.decode(Buffer.from(bytes), {useTArray: true, formatAsRGBA: true});
        return {width: image.width, height: image.height, data: image.data};
    }
    const png = PNG.sync.read(Buffer.from(bytes));
    return {width: png.width, height: png.height, data: png.data};
};

/* ------------------------------------------------------- Hide round-trips */
// QuickStego and MobiStego: the covers are built here, so nothing is committed.
{
    const bmpCover = Buffer.from(T.hide.writeBmp24(120, 90, new Uint8Array(120 * 90 * 3).fill(0x5a)));
    await hideRoundTrip("QuickStego Extract", bmpCover, Buffer.from("QuickStego hides this note.", "utf8"));
    await hideRoundTrip("QuickStego Extract", bmpCover, Buffer.from("Q".repeat(3400), "utf8"));
    {
        const envelope = T.hide.packCoverPayload(bmpCover, Buffer.from("x".repeat(4000), "utf8"));
        let message = "";
        try {
            await runHideOp("QuickStego Extract", envelope, directionArgs("QuickStego Extract", [], "Hide"));
        } catch (err) {
            message = err.message;
        }
        check("QuickStego Hide refuses a payload larger than the cover", message.includes("too small"), message);
    }

    const rgba = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = 90;
        rgba[i + 1] = 140;
        rgba[i + 2] = 200;
        rgba[i + 3] = 255;
    }
    const pngCover = Buffer.from(await T.hide.writePng(64, 64, rgba));
    await hideRoundTrip("MobiStego Extract", pngCover, Buffer.from("MobiStego hides this note.", "utf8"));
    await hideRoundTrip("MobiStego Extract", pngCover, Buffer.from("M".repeat(1200), "utf8"));
    const protectedCarrier = await hideRoundTrip("MobiStego Extract", pngCover, Buffer.from("secret message", "utf8"), ["s3cret"]);
    {
        let message = "";
        try {
            const got = await runOp("MobiStego Extract", Buffer.from(protectedCarrier), directionArgs("MobiStego Extract", ["wrong"], "Extract"));
            message = "returned " + JSON.stringify(got);
        } catch (err) {
            message = err.message;
        }
        check("MobiStego Hide round-trip rejects a wrong password", !message.includes("returned"), message);
    }
}

// Pixel-LSB hiders: OpenStego, StegoLSB, Stegano and the Stegify / Cloacked Pixel / LSBSteg
// trio. Covers are generated here, so nothing new is committed.
{
    const width = 120, height = 90;
    const rgba = new Uint8Array(width * height * 4);
    let seed = 12345;
    for (let i = 0; i < rgba.length; i += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        rgba[i] = (seed >>> 16) & 0xff;
        rgba[i + 1] = (seed >>> 8) & 0xff;
        rgba[i + 2] = seed & 0xff;
        rgba[i + 3] = 255;
    }
    const pngCover = Buffer.from(await T.hide.writePng(width, height, rgba));
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
        rgb[j++] = rgba[i];
        rgb[j++] = rgba[i + 1];
        rgb[j++] = rgba[i + 2];
    }
    const bmpCover = Buffer.from(T.hide.writeBmp24(width, height, rgb));
    const note = Buffer.from("the quick brown fox hides in an image", "utf8");
    const binary = Buffer.from(Array.from({length: 220}, (_, i) => (i * 37) & 0xff));

    await hideRoundTrip("OpenStego Extract", pngCover, note, ["LSB", ""]);
    await hideRoundTrip("OpenStego Extract", pngCover, binary, ["LSB", ""]);
    await hideRoundTrip("OpenStego Extract", pngCover, note, ["RandomLSB", ""]);
    await hideRoundTrip("OpenStego Extract", pngCover, binary, ["RandomLSB", ""]);
    await hideRoundTrip("OpenStego Extract", pngCover, note, ["LSB", "hunter2"]);
    await hideRoundTrip("OpenStego Extract", pngCover, note, ["RandomLSB", "hunter2"]);
    await hideRoundTrip("OpenStego Extract", pngCover, note, ["Auto", ""]);

    await hideRoundTrip("StegoLSB Image Extract", pngCover, note, ["1"]);
    await hideRoundTrip("StegoLSB Image Extract", pngCover, binary, ["3"]);
    await hideRoundTrip("StegoLSB Image Extract", bmpCover, binary, ["2"]);
    {
        const envelope = T.hide.packCoverPayload(pngCover, Buffer.alloc(width * height * 4, 7));
        let message = "";
        try {
            await runHideOp("StegoLSB Image Extract", envelope, directionArgs("StegoLSB Image Extract", ["1"], "Hide"));
        } catch (err) {
            message = err.message;
        }
        check("StegoLSB Image Hide refuses a payload larger than the cover", message.includes("too small"), message);
    }

    await hideRoundTrip("Stegano Extract", pngCover, note, ["Default (identity)", 0, "UTF-8"]);
    await hideRoundTrip("Stegano Extract", pngCover, Buffer.from("Stegano text with accents", "utf8"), ["Default (identity)", 0, "UTF-32LE"]);
    await hideRoundTrip("Stegano Extract", pngCover, note, ["Triangular numbers", 3, "UTF-8"]);
    await hideRoundTrip("Stegano Extract", pngCover, note, ["LFSR", 0, "UTF-8"]);
    await hideRoundTrip("Stegano Extract", pngCover, note, ["Eratosthenes (primes)", 0, "UTF-8"]);

    await hideRoundTrip("Stegify/CloackedPixel/LSBSteg Extract", pngCover, binary, ["Stegify", ""]);
    await hideRoundTrip("Stegify/CloackedPixel/LSBSteg Extract", pngCover, note, ["Stegify", ""]);
    await hideRoundTrip("Stegify/CloackedPixel/LSBSteg Extract", pngCover, binary, ["Cloacked Pixel", "s3cret"]);
    await hideRoundTrip("Stegify/CloackedPixel/LSBSteg Extract", pngCover, binary, ["LSBSteg", ""]);
    {
        // A Hide result named by the node keeps the carrier's own extension, not .bin.
        const envelope = T.hide.packCoverPayload(pngCover, note);
        const result = await runHideOp("OpenStego Extract", envelope, directionArgs("OpenStego Extract", ["LSB", ""], "Hide"));
        const name = Array.isArray(result) && result[0] ? result[0].name : String(result);
        check("a Hide result keeps the carrier's extension", /\.png$/.test(name), name);
    }
}

// DeepSound 2.1+ (DSC2): a PCM WAV whose low nibbles carry the header and the file.
{
    const note = Buffer.from("DeepSound keeps this note in the PCM nibbles", "utf8");
    const pcm = new Uint8Array(2 * 6000);
    for (let i = 0; i < pcm.length; i++) pcm[i] = (i * 31) & 0xff;
    const wav = Buffer.from(T.hide.writeWavPcm16(pcm, 1, 44100));
    await hideRoundTrip("DeepSound Extract", wav, note, ["deepsound-pass", ""]);
}

// StegFS 2015.08: a volume whose inode block carries a small inline file.
{
    const note = Buffer.from("StegFS keeps this note in an encrypted inode", "utf8");
    // The superblock: 2048 bytes with the tag list in its data area.
    const block = 2048;
    const blocks = 6;
    const volume = Buffer.alloc(block * blocks);
    const magic0 = 0x5287505e71e039dfn;
    const magic1 = 0xebccb02ab09ba26fn;
    const magic2 = 0x8c9b291a9e55c137n;
    const writeU64 = (buf, at, value) => {
        for (let i = 7; i >= 0; i--) { buf[at + i] = Number(value & 0xffn); value >>= 8n; }
    };
    writeU64(volume, 32 + 1976, magic0);
    writeU64(volume, 32 + 1976 + 8, magic1);
    writeU64(volume, 32 + 1976 + 16, magic2);
    writeU64(volume, block - 8, BigInt(blocks));
    let at = 32;
    const tag = (id, text) => {
        volume[at++] = id;
        const bytes = Buffer.from(text, "latin1");
        volume[at++] = (bytes.length >> 8) & 0xff;
        volume[at++] = bytes.length & 0xff;
        bytes.copy(volume, at);
        at += bytes.length;
    };
    const tagBytes = (id, bytes) => {
        volume[at++] = id;
        volume[at++] = (bytes.length >> 8) & 0xff;
        volume[at++] = bytes.length & 0xff;
        Buffer.from(bytes).copy(volume, at);
        at += bytes.length;
    };
    tag(0, "stegfs");
    tag(1, "2015.08");
    tag(2, "RIJNDAEL256");
    tag(3, "SHA256");
    tag(4, "CBC");
    const size = Buffer.alloc(4); size.writeUInt32BE(2048, 0);
    tagBytes(5, size);
    const head = Buffer.alloc(4); head.writeUInt32BE(104, 0);
    tagBytes(6, head);
    const copies = Buffer.alloc(4); copies.writeUInt32BE(8, 0);
    tagBytes(7, copies);
    await hideRoundTrip("StegFS Extract", volume, note, ["/note.txt", "stegfs-pass"]);
}

// wbStego4open: the BMP carrier only (the text and PDF carriers are read only for now).
{
    const note = Buffer.from("wbStego4open hides this note in a bitmap", "utf8");
    const width = 120, height = 90;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 11) & 0xff;
    const bmp = Buffer.from(T.hide.writeBmp24(width, height, rgb));
    await hideRoundTrip("wbStego4open Extract", bmp, note, ["BMP"]);
    // The compatible text/HTML carrier: eight tabs and spaces before each line ending.
    let lines = "";
    for (let i = 0; i < 200; i++) lines += `line ${i} of the cover text\n`;
    const txt = Buffer.from(lines, "latin1");
    await hideRoundTrip("wbStego4open Extract", txt, note, ["Text/HTML (compatible)"]);
}

// StegoShare: a PNG share carrying the name block and the payload.
{
    const note = Buffer.from("StegoShare hides this note in the pixels", "utf8");
    const width = 60, height = 40;
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = (i * 3) & 0xff;
        rgba[i + 1] = (i * 5) & 0xff;
        rgba[i + 2] = (i * 7) & 0xff;
        rgba[i + 3] = 255;
    }
    const cover = Buffer.from(await T.hide.writePng(width, height, rgba));
    await hideRoundTrip("StegoShare Extract", cover, note, [""]);
    await hideRoundTrip("StegoShare Extract", cover, note, ["share-pass"]);
}

// Gifshuffle: a GIF whose colour table is permuted to carry the payload.
{
    const note = Buffer.from("Gifshuffle permutes this palette", "utf8");
    // A tiny GIF with a 256-colour global table of distinct colours and no pixels.
    const size = 256;
    const gif = Buffer.alloc(13 + size * 3 + 2);
    gif.write("GIF89a", 0, "latin1");
    gif.writeUInt16LE(16, 6);
    gif.writeUInt16LE(16, 8);
    gif[10] = 0x80 | 0x07;
    gif[11] = 0;
    gif[12] = 0;
    for (let i = 0; i < size; i++) {
        const at = 13 + i * 3;
        gif[at] = i & 0xff;
        gif[at + 1] = (i * 7) & 0xff;
        gif[at + 2] = (i * 29) & 0xff;
    }
    gif[13 + size * 3] = 0x3b;
    await hideRoundTrip("Gifshuffle Extract", gif, note, ["", false, false]);
    await hideRoundTrip("Gifshuffle Extract", gif, note, ["gifshuffle-pass", false, false]);
}

// StegCloak: a zero-width stream wrapped around a literals-only LZUTF8 message.
{
    const note = Buffer.from("StegCloak hides this note with zero-width characters", "utf8");
    const cover = Buffer.from("a cover sentence that carries the invisible stream", "utf8");
    await hideRoundTrip("StegCloak Extract", cover, note, [""]);
    await hideRoundTrip("StegCloak Extract", cover, note, ["stegcloak-pass"]);
}

// pdf_hide: a content stream whose TJ kerning numbers carry the payload.
{
    const note = Buffer.from("pdf_hide carries this note in the TJ numbers", "utf8");
    const nums = [];
    for (let i = 0; i < 140; i++) nums.push(`${i % 2 ? "-" : ""}${(i % 15) + 1}`);
    const content = "BT /F1 12 Tf [(A)" + nums.join("(B)") + "(C)] TJ ET\n";
    const pdf = Buffer.from([
        "%PDF-1.4",
        "1 0 obj",
        "<</Type/Catalog/Pages 2 0 R>>",
        "endobj",
        "2 0 obj",
        "<</Type/Pages/Kids[3 0 R]/Count 1>>",
        "endobj",
        "3 0 obj",
        "<</Type/Page/Parent 2 0 R/Contents 4 0 R/MediaBox[0 0 200 200]>>",
        "endobj",
        "4 0 obj",
        "<</Length " + content.length + ">>",
        "stream",
        content + "endstream",
        "endobj",
        "trailer",
        "<</Size 5/Root 1 0 R>>",
        "startxref",
        "0",
        "%%EOF",
        ""
    ].join("\n"), "latin1");
    await hideRoundTrip("pdf_hide Extract", pdf, note, ["hide-key", "4", 0.1, false, false]);
    await hideRoundTrip("pdf_hide Extract", pdf, note, ["hide-key", "4", 0.1, true, false]);
}

// PDFStego: a minimal PDF cover with the payload appended as a content stream.
{
    const note = Buffer.from("PDFStego hides this note in a PDF stream", "utf8");
    const pdf = Buffer.from([
        "%PDF-1.4",
        "1 0 obj",
        "<</Type/Catalog/Pages 2 0 R>>",
        "endobj",
        "2 0 obj",
        "<</Type/Pages/Kids[3 0 R]/Count 1>>",
        "endobj",
        "3 0 obj",
        "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>",
        "endobj",
        "xref",
        "0 4",
        "0000000000 65535 f ",
        "trailer",
        "<</Size 4/Root 1 0 R>>",
        "startxref",
        "0",
        "%%EOF",
        ""
    ].join("\n"), "latin1");
    await hideRoundTrip("PDFStego Extract", pdf, note, ["pdfstego-pass"]);
    await hideRoundTrip("PDFStego Extract", pdf, note, [""]);
}

// Text carriers: Steg, zwsp-steg and SNOW (the uncompressed, unencrypted paths).
{
    const note = Buffer.from("Steg zwsp-steg and SNOW hide this note", "utf8");
    const textCover = Buffer.from("a plain text cover\n", "utf8");
    await hideRoundTrip("Steg Extract", textCover, note);
    await hideRoundTrip("zwsp-steg Extract", textCover, note, ["Auto"]);
    await hideRoundTrip("zwsp-steg Extract", textCover, note, ["5-symbol (full)"]);
    await hideRoundTrip("SNOW Extract", textCover, note, ["", false]);
    await hideRoundTrip("SNOW Extract", textCover, note, ["snow-pass", false]);
}

// The JPEG DCT hiders: JSteg, JSteg-Shell and F5 over a committed JPEG cover.
{
    const cover = fs.readFileSync(new URL("./fixtures/f5.jpg", import.meta.url));
    const note = Buffer.from("JSteg hides this note in the coefficients", "utf8");
    await hideRoundTrip("JSteg Extract", cover, note);
    await hideRoundTrip("JSteg-Shell Extract", cover, note, [""]);
    await hideRoundTrip("JSteg-Shell Extract", cover, note, ["shell-pass"]);
    await hideRoundTrip("F5 Extract", cover, note, ["abc123"]);
    await hideRoundTrip("F5 Extract", cover, note, ["different-pass"]);
    await hideRoundTrip("JPHide / JPSeek Extract", cover, note, ["jphide-pass"]);
    await hideRoundTrip("JPHide / JPSeek Extract", cover, note, [""]);
    await hideRoundTrip("OutGuess Extract", cover, note, ["", false]);
    await hideRoundTrip("OutGuess Extract", cover, note, ["outguess-key", false]);
    await hideRoundTrip("OutGuess Extract", cover, note, ["outguess-key", true]);
    await hideRoundTrip("Outguess Rebirth Extract", cover, note, ["ogr-pass"]);
    {
        const hidden = await hideRoundTrip("Outguess Rebirth Extract", cover, note, ["ogr-pass", "named-note.bin", 85, "Off"]);
        const out = await runOpFile("Outguess Rebirth Extract", hidden, directionArgs("Outguess Rebirth Extract", ["ogr-pass"], "Extract"));
        check("Outguess Rebirth Hide stores the embedded filename", out.name === "named-note.bin", out.name);
        await throws("Outguess Rebirth Hide carrier rejects a wrong password",
            () => runOpFile("Outguess Rebirth Extract", hidden, directionArgs("Outguess Rebirth Extract", ["wrong-pass"], "Extract")));
    }
    await hideRoundTrip("Outguess Rebirth Extract", cover,
        Buffer.from("Outguess Rebirth compresses repeated text. ".repeat(12), "utf8"),
        ["ogr-pass", "compressed.txt", 75, "On"]);
    await hideRoundTrip("Steghide Extract", cover, note, ["steghide-pass"]);
    await hideRoundTrip("Steghide Extract", cover, note, [""]);
    // BMP, WAV and AU carriers: the same embedder over other sample sources.
    {
        const width = 120, height = 90;
        const rgb = new Uint8Array(width * height * 3);
        for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 11) & 0xff;
        const bmpCover = Buffer.from(T.hide.writeBmp24(width, height, rgb));
        const pcm = new Uint8Array(2 * 8000);
        for (let i = 0; i < pcm.length; i++) pcm[i] = (i * 43) & 0xff;
        const wavCover = Buffer.from(T.hide.writeWavPcm16(pcm, 1, 44100));
        const auSamples = 8000;
        const au = Buffer.alloc(24 + auSamples);
        au.write(".snd", 0, "latin1");
        au.writeUInt32BE(24, 4);
        au.writeUInt32BE(auSamples, 8);
        au.writeUInt32BE(2, 12);
        au.writeUInt32BE(8000, 16);
        au.writeUInt32BE(1, 20);
        for (let i = 0; i < auSamples; i++) au[24 + i] = (i * 19) & 0xff;
        await hideRoundTrip("Steghide Extract", bmpCover, note, ["steghide-pass"]);
        await hideRoundTrip("Steghide Extract", wavCover, note, ["steghide-pass"]);
        await hideRoundTrip("Steghide Extract", au, note, ["steghide-pass"]);
    }
    // The matrix parameter is fixed at 0 by the node, so k=1 and k=3 are exercised
    // through the encoder directly and read back with the operation.
    for (const k of [1, 3]) {
        const decoded = T.jpegCoefficients(cover);
        T.stego.f5Encode(decoded, "abc123", k, note);
        const carrier = Buffer.from(T.hide.writeJpegCoefficients(decoded, decoded.components));
        const out = await runOp("F5 Extract", carrier, ["abc123", "Extract"]);
        check(`F5 Hide with matrix k=${k} round-trips`, Buffer.from(out).equals(note));
    }
    {
        const envelope = T.hide.packCoverPayload(cover, Buffer.alloc(4000000, 1));
        let message = "";
        try {
            await runHideOp("F5 Extract", envelope, directionArgs("F5 Extract", ["abc123"], "Hide"));
        } catch (err) {
            message = err.message;
        }
        check("F5 Hide refuses a payload larger than the JPEG", message.includes("too few usable coefficients"), message);
    }
}

// StegX 2.x (Delta-Sec): v3 and legacy v1 carriers in a PNG cover.
{
    const width = 120, height = 90;
    const rgba = new Uint8Array(width * height * 4);
    let seed = 8642;
    for (let i = 0; i < rgba.length; i += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        rgba[i] = (seed >>> 16) & 0xff;
        rgba[i + 1] = (seed >>> 8) & 0xff;
        rgba[i + 2] = seed & 0xff;
        rgba[i + 3] = 255;
    }
    const pngCover = Buffer.from(await T.hide.writePng(width, height, rgba));
    const note = Buffer.from("StegX Delta-Sec hides this note with AES-256-GCM", "utf8");
    await hideRoundTrip("StegX (Delta-Sec) Extract", pngCover, note, ["stegx2-pass", false]);
    await hideRoundTrip("StegX (Delta-Sec) Extract", pngCover, note, ["stegx2-pass", true]);
}

// HStego 0.6.1: a PNG cover, the scrypt session, and the STC embed.
{
    const width = 200, height = 150;
    const rgba = new Uint8Array(width * height * 4);
    let seed = 5150;
    for (let i = 0; i < rgba.length; i += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        rgba[i] = (seed >>> 16) & 0xff;
        rgba[i + 1] = (seed >>> 8) & 0xff;
        rgba[i + 2] = seed & 0xff;
        rgba[i + 3] = 255;
    }
    const pngCover = Buffer.from(await T.hide.writePng(width, height, rgba));
    const note = Buffer.from("HStego hides this note with a scrypt key", "utf8");
    await hideRoundTrip("HStego Extract", pngCover, note, ["PNG", "hstego-pass"]);
    await hideRoundTrip("HStego Extract", pngCover, note, ["Auto", ""]);
    {
        // The other carriers are read-only in the Hide direction for now.
        const envelope = T.hide.packCoverPayload(Buffer.from("II*\0" + "\0".repeat(20), "latin1"), note);
        let message = "";
        try {
            await runHideOp("HStego Extract", envelope, directionArgs("HStego Extract", ["TIFF", "pw"], "Hide"));
        } catch (err) {
            message = err.message;
        }
        check("HStego Hide refuses the TIFF carrier for now", message.includes("only the PNG carrier is written"), message);
    }
}

// OpenPuff 4.01/4.00 Hide: PNG and Bitmap carrier chains through libObfuscate WASM.
{
    function opCoverPixels(width, height, seed) {
        const rgba = new Uint8Array(width * height * 4);
        let state = seed;
        for (let i = 0; i < rgba.length; i += 4) {
            state = (state * 1103515245 + 12345) & 0x7fffffff;
            rgba[i] = 8 + ((state >>> 16) % 240);
            rgba[i + 1] = 8 + ((state >>> 8) % 240);
            rgba[i + 2] = 8 + (state % 240);
            rgba[i + 3] = 255;
        }
        return rgba;
    }
    function opCoverBmp(width, height, seed) {
        const rgb = new Uint8Array(width * height * 3);
        let state = seed;
        for (let i = 0; i < rgb.length; i++) {
            state = (state * 1103515245 + 12345) & 0x7fffffff;
            rgb[i] = 8 + ((state >>> 16) % 240);
        }
        return Buffer.from(T.hide.writeBmp24(width, height, rgb));
    }
    const png1 = Buffer.from(await T.hide.writePng(160, 120, opCoverPixels(160, 120, 1234)));
    const png2 = Buffer.from(await T.hide.writePng(150, 110, opCoverPixels(150, 110, 5678)));
    const bmp1 = opCoverBmp(160, 120, 4321);
    const bmp2 = opCoverBmp(150, 110, 8765);
    const pngChain = Buffer.from(T.openpuff.packCarriers([png1, png2]));
    const bmpChain = Buffer.from(T.openpuff.packCarriers([bmp1, bmp2]));
    const note = Buffer.from("OpenPuff hides this note through libObfuscate.", "utf8");
    const A = "OpenPuff-Alpha-71";
    const B = "Zebra$Quartz-92";
    const C = "Mango#Velvet-47";
    await hideRoundTrip("OpenPuff Extract", png1, note, [A, "", "", "Medium", "4.01", "Auto"]);
    await hideRoundTrip("OpenPuff Extract", pngChain, note, [A, B, C, "Medium", "4.01", "Auto"]);
    await hideRoundTrip("OpenPuff Extract", bmpChain, note, [A, "", "", "High", "4.01", "Auto"]);
    await hideRoundTrip("OpenPuff Extract", bmp1, note, [A, B, C, "Medium", "4.00", "Auto"]);
    const tooMany = Buffer.alloc(12);
    tooMany.write("CFOP", 0, "latin1");
    tooMany.writeUInt16LE(1, 4);
    tooMany.writeUInt16LE(17, 6);
    tooMany.writeUInt32LE(0, 8);
    await throws("OpenPuff Hide rejects a CFOP chain over 16 carriers",
        () => runHideOp("OpenPuff Extract", T.hide.packCoverPayload(tooMany, note),
            directionArgs("OpenPuff Extract", [A, "", "", "Medium", "4.01", "Auto"], "Hide")));
    const trailing = Buffer.concat([pngChain, Buffer.from([0])]);
    await throws("OpenPuff Hide rejects a CFOP envelope with trailing bytes",
        () => runHideOp("OpenPuff Extract", T.hide.packCoverPayload(trailing, note),
            directionArgs("OpenPuff Extract", [A, "", "", "Medium", "4.01", "Auto"], "Hide")));
}

// StegX 1.1.0: BMP, PNG, WAV, AVI, FLV and MP3 covers with and without a password.
{
    const note = Buffer.from("StegX 1.1.0 hides this note in its signature block", "utf8");
    const binary = Buffer.from(Array.from({length: 130}, (_, i) => (i * 29) & 0xff));
    const width = 60, height = 40;
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = (i * 7) & 0xff;
        rgba[i + 1] = (i * 11) & 0xff;
        rgba[i + 2] = (i * 13) & 0xff;
        rgba[i + 3] = 255;
    }
    const pngCover = Buffer.from(await T.hide.writePng(width, height, rgba));
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
        rgb[j++] = rgba[i];
        rgb[j++] = rgba[i + 1];
        rgb[j++] = rgba[i + 2];
    }
    const bmpCover = Buffer.from(T.hide.writeBmp24(width, height, rgb));
    const pcm = new Uint8Array(2 * 4000);
    for (let i = 0; i < pcm.length; i++) pcm[i] = (i * 37) & 0xff;
    const wavCover = Buffer.from(T.hide.writeWavPcm16(pcm, 1, 44100));

    // A minimal AVI: a RIFF header, the AVI fourcc and one tiny JUNK chunk.
    const avi = Buffer.alloc(12 + 12);
    avi.write("RIFF", 0, "latin1");
    avi.writeUInt32LE(avi.length - 8, 4);
    avi.write("AVI ", 8, "latin1");
    avi.write("JUNK", 12, "latin1");
    avi.writeUInt32LE(4, 16);
    avi.write("zzzz", 20, "latin1");

    // A minimal FLV: the 9-byte header, PreviousTagSize0, and no tags.
    const flv = Buffer.alloc(13);
    flv.write("FLV", 0, "latin1");
    flv[3] = 1;
    flv[4] = 0;
    flv.writeUInt32BE(9, 5);
    flv.writeUInt32BE(0, 9);

    // A minimal MP3: one 128 kbps 44.1 kHz MPEG-1 Layer III frame.
    const mp3 = Buffer.alloc(417);
    mp3[0] = 0xff;
    mp3[1] = 0xfb;
    mp3[2] = 0x90;
    mp3[3] = 0x00;

    await hideRoundTrip("StegX Extract", bmpCover, note, ["BMP", ""]);
    await hideRoundTrip("StegX Extract", bmpCover, binary, ["BMP", "stegx-pass"]);
    await hideRoundTrip("StegX Extract", pngCover, note, ["PNG", ""]);
    await hideRoundTrip("StegX Extract", pngCover, binary, ["PNG", "stegx-pass"]);
    await hideRoundTrip("StegX Extract", wavCover, note, ["WAV", ""]);
    await hideRoundTrip("StegX Extract", avi, note, ["AVI", ""]);
    await hideRoundTrip("StegX Extract", flv, note, ["FLV", ""]);
    await hideRoundTrip("StegX Extract", mp3, note, ["MP3", "stegx-pass"]);
    await hideRoundTrip("StegX Extract", mp3, note, ["Auto", ""]);
    // Above 50,000 bytes StegX skips the shuffle and only XORs.
    await hideRoundTrip("StegX Extract", bmpCover, Buffer.alloc(60000, 0x5a), ["BMP", "stegx-pass"]);
}

// WavSteg, HiddenWave and StegoSuite: 16- and 8-bit WAV covers and BMP/PNG covers.
{
    const note = Buffer.from("WavSteg HiddenWave and StegoSuite hide notes", "utf8");
    const binary = Buffer.from(Array.from({length: 160}, (_, i) => (i * 23) & 0xff));
    const pcm = new Uint8Array(2 * 6000);
    for (let i = 0; i < pcm.length; i++) pcm[i] = (i * 41) & 0xff;
    const wav16 = Buffer.from(T.hide.writeWavPcm16(pcm, 1, 44100));

    // An 8-bit PCM WAV cover: 44-byte header then one byte per sample.
    const samples8 = 6000;
    const wav8 = Buffer.alloc(44 + samples8);
    wav8.write("RIFF", 0, "latin1");
    wav8.writeUInt32LE(36 + samples8, 4);
    wav8.write("WAVE", 8, "latin1");
    wav8.write("fmt ", 12, "latin1");
    wav8.writeUInt32LE(16, 16);
    wav8.writeUInt16LE(1, 20);
    wav8.writeUInt16LE(1, 22);
    wav8.writeUInt32LE(44100, 24);
    wav8.writeUInt32LE(44100, 28);
    wav8.writeUInt16LE(1, 32);
    wav8.writeUInt16LE(8, 34);
    wav8.write("data", 36, "latin1");
    wav8.writeUInt32LE(samples8, 40);
    for (let i = 0; i < samples8; i++) wav8[44 + i] = (i * 13) & 0xff;

    await hideRoundTrip("WavSteg Extract", wav16, binary, ["1", binary.length]);
    await hideRoundTrip("WavSteg Extract", wav16, binary, ["4", binary.length]);
    await hideRoundTrip("WavSteg Extract", wav8, note, ["2", note.length]);
    await hideRoundTrip("HiddenWave Extract", wav16, note);
    await hideRoundTrip("HiddenWave Extract", wav8, note);

    const width = 120, height = 90;
    const rgba = new Uint8Array(width * height * 4);
    let seed = 13579;
    for (let i = 0; i < rgba.length; i += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        rgba[i] = (seed >>> 16) & 0xff;
        rgba[i + 1] = (seed >>> 8) & 0xff;
        rgba[i + 2] = seed & 0xff;
        rgba[i + 3] = 255;
    }
    const pngCover = Buffer.from(await T.hide.writePng(width, height, rgba));
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
        rgb[j++] = rgba[i];
        rgb[j++] = rgba[i + 1];
        rgb[j++] = rgba[i + 2];
    }
    const bmpCover = Buffer.from(T.hide.writeBmp24(width, height, rgb));

    await hideRoundTrip("StegoSuite Extract", pngCover, note, ["PNG", "stego-suite-pass"]);
    await hideRoundTrip("StegoSuite Extract", pngCover, binary, ["PNG", ""]);
    await hideRoundTrip("StegoSuite Extract", bmpCover, note, ["BMP", "stego-suite-pass"]);
    {
        // stegpy: PNG, BMP (re-emitted as PNG), WAV (after the first 10,000 bytes) and JPEG.
        const width = 120, height = 90;
        const rgba = new Uint8Array(width * height * 4);
        for (let i = 0; i < rgba.length; i += 4) {
            rgba[i] = (i * 3) & 0xff;
            rgba[i + 1] = (i * 5) & 0xff;
            rgba[i + 2] = (i * 7) & 0xff;
            rgba[i + 3] = 255;
        }
        const png = Buffer.from(await T.hide.writePng(width, height, rgba));
        const rgb = new Uint8Array(width * height * 3);
        for (let i = 0, j = 0; i < rgba.length; i += 4) {
            rgb[j++] = rgba[i]; rgb[j++] = rgba[i + 1]; rgb[j++] = rgba[i + 2];
        }
        const bmp = Buffer.from(T.hide.writeBmp24(width, height, rgb));
        // An 8-bit PCM WAV with more than the 10,000 bytes stegpy leaves untouched.
        const pcm8 = 30000;
        const wavBytes = Buffer.alloc(44 + pcm8);
        wavBytes.write("RIFF", 0, "latin1");
        wavBytes.writeUInt32LE(36 + pcm8, 4);
        wavBytes.write("WAVE", 8, "latin1");
        wavBytes.write("fmt ", 12, "latin1");
        wavBytes.writeUInt32LE(16, 16);
        wavBytes.writeUInt16LE(1, 20);
        wavBytes.writeUInt16LE(1, 22);
        wavBytes.writeUInt32LE(8000, 24);
        wavBytes.writeUInt32LE(8000, 28);
        wavBytes.writeUInt16LE(1, 32);
        wavBytes.writeUInt16LE(8, 34);
        wavBytes.write("data", 36, "latin1");
        wavBytes.writeUInt32LE(pcm8, 40);
        for (let i = 0; i < pcm8; i++) wavBytes[44 + i] = (i * 13) & 0xff;
        await hideRoundTrip("Stegpy Extract", png, note, ["PNG", ""]);
        await hideRoundTrip("Stegpy Extract", png, note, ["PNG", "stegpy-pass"]);
        await hideRoundTrip("Stegpy Extract", wavBytes, note, ["WAV", ""]);
        const jpegCover = fs.readFileSync(new URL("./fixtures/f5.jpg", import.meta.url));
        await hideRoundTrip("Stegpy Extract", jpegCover, note, ["JPEG", ""]);
    }
    {
        const envelope = T.hide.packCoverPayload(
            Buffer.from("GIF89a" + "\0".repeat(20), "latin1"), note);
        let message = "";
        try {
            await runHideOp("StegoSuite Extract", envelope, directionArgs("StegoSuite Extract", ["GIF", "pw"], "Hide"));
        } catch (err) {
            message = err.message;
        }
        check("StegoSuite Hide refuses the GIF carrier for now", message.includes("GIF palette carrier is not written yet"), message);
    }
}

// SilentEye: BMP, PNG and WAV covers with the equi and inline distributions, a
// passphrase, and the JPEG carrier refused.
{
    const width = 120, height = 90;
    const rgba = new Uint8Array(width * height * 4);
    let seed = 24680;
    for (let i = 0; i < rgba.length; i += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        rgba[i] = (seed >>> 16) & 0xff;
        rgba[i + 1] = (seed >>> 8) & 0xff;
        rgba[i + 2] = seed & 0xff;
        rgba[i + 3] = 255;
    }
    const pngCover = Buffer.from(await T.hide.writePng(width, height, rgba));
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
        rgb[j++] = rgba[i];
        rgb[j++] = rgba[i + 1];
        rgb[j++] = rgba[i + 2];
    }
    const bmpCover = Buffer.from(T.hide.writeBmp24(width, height, rgb));
    const pcm = new Uint8Array(2 * 12000);
    for (let i = 0; i < pcm.length; i++) pcm[i] = (i * 29) & 0xff;
    const wavCover = Buffer.from(T.hide.writeWavPcm16(pcm, 1, 44100));
    const note = Buffer.from("SilentEye hides this note in the low bits.", "utf8");
    const binary = Buffer.from(Array.from({length: 120}, (_, i) => (i * 17) & 0xff));

    await hideRoundTrip("SilentEye Extract", bmpCover, note,
        ["BMP", "3", "Top / beginning", "Equidistribution (EQUI)", "RGB", "2", "", 5]);
    await hideRoundTrip("SilentEye Extract", bmpCover, binary,
        ["BMP", "3", "Signature (BMP/JPEG)", "Inline (INLINE)", "RGB", "2", "", 5]);
    await hideRoundTrip("SilentEye Extract", bmpCover, note,
        ["Auto", "2", "Auto", "Equidistribution (EQUI)", "RG", "2", "", 5]);
    await hideRoundTrip("SilentEye Extract", pngCover, note,
        ["PNG", "2", "Bottom / ending", "Equidistribution (EQUI)", "RGB", "2", "", 5]);
    await hideRoundTrip("SilentEye Extract", wavCover, note,
        ["WAV", "4", "Top / beginning", "Equidistribution (EQUI)", "RGB", "2", "", 5]);
    await hideRoundTrip("SilentEye Extract", bmpCover, note,
        ["BMP", "3", "Top / beginning", "Equidistribution (EQUI)", "RGB", "2", "silent-eye-pass", 5]);
    {
        // A JPEG cover is refused in the Hide direction until the DCT hiders arrive.
        const envelope = T.hide.packCoverPayload(
            Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
            Buffer.from("x"));
        let message = "";
        try {
            await runHideOp("SilentEye Extract", envelope,
                directionArgs("SilentEye Extract", ["JPEG", "3", "Top / beginning", "Equidistribution (EQUI)", "RGB", "2", "", 5], "Hide"));
        } catch (err) {
            message = err.message;
        }
        check("SilentEye Hide refuses the JPEG carrier for now", message.includes("JPEG carrier is not written yet"), message);
    }
}

// Hide4PGP, DIIT and Hide In Picture: covers are built here (24-bit BMP, 16-bit WAV, a
// minimal 8-bit VOC, PNG) so nothing new is committed.
{
    const width = 160, height = 120;
    const rgba = new Uint8Array(width * height * 4);
    let seed = 987654321;
    for (let i = 0; i < rgba.length; i += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        rgba[i] = (seed >>> 16) & 0xff;
        rgba[i + 1] = (seed >>> 8) & 0xff;
        rgba[i + 2] = seed & 0xff;
        rgba[i + 3] = 255;
    }
    const pngCover = Buffer.from(await T.hide.writePng(width, height, rgba));
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
        rgb[j++] = rgba[i];
        rgb[j++] = rgba[i + 1];
        rgb[j++] = rgba[i + 2];
    }
    const bmpCover = Buffer.from(T.hide.writeBmp24(width, height, rgb));
    const note = Buffer.from("hide4pgp diit and hide in picture round-trip note", "utf8");
    const binary = Buffer.from(Array.from({length: 200}, (_, i) => (i * 53) & 0xff));

    // Hide4PGP: 24-bit BMP, 16-bit WAV and 8-bit VOC covers.
    const pcm = new Uint8Array(2 * 6000);
    for (let i = 0; i < pcm.length; i++) pcm[i] = (i * 31) & 0xff;
    const wavCover = Buffer.from(T.hide.writeWavPcm16(pcm, 1, 44100));
    const vocSamples = 6000;
    const voc = Buffer.alloc(26 + 4 + 2 + vocSamples + 1);
    voc.write("Creative Voice File\x1a", 0, "latin1");
    voc.writeUInt16LE(26, 20);
    voc.writeUInt16LE(0x010a, 22);
    voc.writeUInt16LE(0x1129, 24);
    {
        let at = 26;
        voc[at] = 1;
        const length = 2 + vocSamples;
        voc[at + 1] = length & 0xff;
        voc[at + 2] = (length >> 8) & 0xff;
        voc[at + 3] = (length >> 16) & 0xff;
        voc[at + 4] = 0;
        voc[at + 5] = 0;
        for (let i = 0; i < vocSamples; i++) voc[at + 6 + i] = (i * 7) & 0xff;
        voc[at + 6 + vocSamples] = 0;
    }
    await hideRoundTrip("Hide4PGP Extract", bmpCover, note, ["BMP"]);
    await hideRoundTrip("Hide4PGP Extract", bmpCover, binary, ["Auto"]);
    await hideRoundTrip("Hide4PGP Extract", wavCover, note, ["WAV"]);
    await hideRoundTrip("Hide4PGP Extract", voc, note, ["VOC"]);
    {
        const envelope = T.hide.packCoverPayload(bmpCover, Buffer.alloc(15000, 9));
        let message = "";
        try {
            await runHideOp("Hide4PGP Extract", envelope, directionArgs("Hide4PGP Extract", ["BMP"], "Hide"));
        } catch (err) {
            message = err.message;
        }
        check("Hide4PGP Hide refuses a payload larger than the cover", message.includes("too small"), message);
    }

    // DIIT: PNG cover, every algorithm and one filter each.
    await hideRoundTrip("DIIT Extract", pngCover, note, ["BlindHide", "", 1, 4, "Laplace", false]);
    await hideRoundTrip("DIIT Extract", pngCover, binary, ["BlindHide", "", 2, 5, "Laplace", false]);
    await hideRoundTrip("DIIT Extract", pngCover, note, ["HideSeek", "diit", 1, 4, "Laplace", false]);
    await hideRoundTrip("DIIT Extract", pngCover, note, ["FilterFirst", "", 1, 4, "Laplace", false]);
    await hideRoundTrip("DIIT Extract", pngCover, note, ["DynamicFilterFirst", "", 1, 4, "Sobel", false]);
    await hideRoundTrip("DIIT Extract", pngCover, note, ["BattleSteg", "", 1, 3, "Prewitt", false]);
    await hideRoundTrip("DIIT Extract", pngCover, note, ["DynamicBattleSteg", "", 1, 3, "Laplace", false]);

    // Hide In Picture: 24-bit BMP cover, Blowfish and Rijndael, with and without a password.
    await hideRoundTrip("Hide In Picture Extract", bmpCover, note, ["hip-pass", "Auto", ""]);
    await hideRoundTrip("Hide In Picture Extract", bmpCover, binary, ["hip-pass", "Blowfish", ""]);
    await hideRoundTrip("Hide In Picture Extract", bmpCover, note, ["hip-pass", "Rijndael", ""]);
    await hideRoundTrip("Hide In Picture Extract", bmpCover, note, ["", "Auto", ""]);
}

const SHORT = Buffer.from("OpenStego fixture: the quick brown fox jumps over 13 lazy dogs.\n", "utf8");
// Incompressible on purpose: the GZIP fixture needs to stay large enough to force
// OpenStego past one channel bit even on a small cover image.
const LONG = crypto.randomBytes(9000);

const sequentialSmall = prepare(160, 120, SHORT, "note.txt", "", false, false);
check("sequential fixture uses one channel bit", sequentialSmall.channelBits === 1, String(sequentialSmall.channelBits));
{
    const width = 160, height = 120;
    const rgba = makeRgba(width, height);
    embedSequential(rgba, width, height, sequentialSmall);
    const png = pngOf(rgba, width, height);
    const got = await runOp("OpenStego Extract", png, ["Auto", ""]);
    bytes("OpenStego LSB extract (Auto)", got, SHORT);
    bytes("OpenStego LSB extract (explicit)", await runOp("OpenStego Extract", png, ["LSB", ""]), SHORT);
}

const sequentialBig = prepare(64, 64, LONG, "café.bin", "s3cret", true, true);
check("compressed fixture uses more than one channel bit", sequentialBig.channelBits > 1, String(sequentialBig.channelBits));
{
    const width = 64, height = 64;
    const rgba = makeRgba(width, height);
    embedSequential(rgba, width, height, sequentialBig);
    const png = pngOf(rgba, width, height);
    bytes("OpenStego LSB extract (GZIP + password, multi-bit)", await runOp("OpenStego Extract", png, ["LSB", "s3cret"]), LONG);
    await wrongSecret("OpenStego LSB does not accept a wrong password", () => runOp("OpenStego Extract", png, ["LSB", "wrong"]), LONG);
}

const randomFixture = prepare(96, 96, SHORT, "random.txt", "rand-pass", true, true);
{
    const width = 96, height = 96;
    const rgba = makeRgba(width, height);
    embedRandom(rgba, width, height, randomFixture, "rand-pass");
    const png = pngOf(rgba, width, height);
    bytes("OpenStego RandomLSB extract (Auto)", await runOp("OpenStego Extract", png, ["Auto", "rand-pass"]), SHORT);
    bytes("OpenStego RandomLSB extract (explicit)", await runOp("OpenStego Extract", png, ["RandomLSB", "rand-pass"]), SHORT);
    await wrongSecret("OpenStego RandomLSB does not accept a wrong password", () => runOp("OpenStego Extract", png, ["RandomLSB", "wrong"]), SHORT);
}

{
    const plain = PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6});
    await throws("OpenStego rejects an image with no header", () => runOp("OpenStego Extract", plain, ["Auto", ""]));
}

/* ---------------------------------------------------------------- StegFS */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    for (const fixture of (fixtureManifest.fixtures || []).filter(f => f.operation === "StegFS Extract")) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            await wrongSecret(`${fixture.id} does not accept a wrong password`,
                () => runOp(fixture.operation, carrier, [fixture.values[0], "wrong-" + fixture.id]), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const legacy = fs.readFileSync(new URL("stegfs-legacy.img", fixtureDir));
    const legacyPayload = fs.readFileSync(new URL("stegfs-legacy.payload.txt", fixtureDir));
    const current = fs.readFileSync(new URL("stegfs-current.img", fixtureDir));
    bytes("StegFS reads a multi-block 2015.08 file",
        await runOp("StegFS Extract", legacy, ["/stegfs-notes.txt", "stegfs-pass"]), legacyPayload);
    bytes("StegFS reads a multi-block 202X.XX file with its MAC",
        await runOp("StegFS Extract", current, ["/docs/stegfs-current.txt", "current-pass"]),
        fs.readFileSync(new URL("stegfs-current.payload.txt", fixtureDir)));
    bytes("StegFS accepts a path without its leading slash",
        await runOp("StegFS Extract", legacy, ["stegfs-notes.txt", "stegfs-pass"]), legacyPayload);
    bytes("StegFS reads an empty hidden file",
        await runOp("StegFS Extract", legacy, ["/empty.txt", "empty-pass"]),
        fs.readFileSync(new URL("stegfs-empty.payload.txt", fixtureDir)));
    await throws("StegFS rejects a path whose file is absent",
        () => runOp("StegFS Extract", legacy, ["/not-there.txt", "stegfs-pass"]));
    await throws("StegFS rejects an ordinary file",
        () => runOp("StegFS Extract", Buffer.alloc(4096), ["/notes.txt", ""]));
    const old = Buffer.alloc(4096);
    old.writeBigUInt64BE(0xa157afa602cc9d1bn, 2008);
    old.writeBigUInt64BE(0x33be2b298b76f2acn, 2016);
    old.writeBigUInt64BE(0xc903284d7c593af6n, 2024);
    await throws("StegFS rejects the older 2010.01 format",
        () => runOp("StegFS Extract", old, ["/notes.txt", ""]));
}

/* ------------------------------------------------------- OutGuess 0.2 / 0.4 */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    for (const fixture of (fixtureManifest.fixtures || []).filter(f => f.operation === "OutGuess Extract")) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            const wrong = fixture.values.slice();
            wrong[0] = "wrong-" + fixture.id;
            await wrongSecret(`${fixture.id} does not accept a wrong key`, () => runOp(fixture.operation, carrier, wrong), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const png = PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6});
    await throws("OutGuess rejects a non-JPEG", () => runOp("OutGuess Extract", png, ["", false]));
}

/* ----------------------------------------------------- Outguess Rebirth (OGR) */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "Outguess Rebirth Extract");
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            const got = await runOpFile(fixture.operation, carrier, fixture.values);
            bytes(`${fixture.id} · ${fixture.tool}`, got.bytes, expected);
            check(`${fixture.id} · stored file name`, got.name === fixture.storedName, `got ${got.name}`);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const carrier = fs.readFileSync(new URL("ogr-text.jpg", fixtureDir));
    await throws("Outguess Rebirth rejects a wrong password",
        () => runOpFile("Outguess Rebirth Extract", carrier, ["wrong-password"]));
    await throws("Outguess Rebirth rejects a 3-character password",
        () => runOpFile("Outguess Rebirth Extract", carrier, ["abc"]));
    await throws("Outguess Rebirth rejects a 33-character password",
        () => runOpFile("Outguess Rebirth Extract", carrier, ["a".repeat(33)]));
    await throws("Outguess Rebirth rejects a plain JPEG",
        () => runOpFile("Outguess Rebirth Extract", fs.readFileSync(new URL("jsteg.jpg", fixtureDir)), ["ogr-browser-pass"]));
    await throws("Outguess Rebirth rejects a truncated carrier",
        () => runOpFile("Outguess Rebirth Extract", carrier.subarray(0, Math.floor(carrier.length / 2)), ["ogr-browser-pass"]));
}

/* ----------------------------------------------------------------- OpenPuff */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "OpenPuff Extract");
    const GENERIC = "OpenPuff: no embedded file matched the selected version, mode, passwords, carrier order and bit selection level (or the carriers are damaged).";
    const A = "OpenPuff-Alpha-71";
    const B = "Zebra$Quartz-92";
    const C = "Mango#Velvet-47";
    const DEC = "Cobalt!Lantern-84";
    const FAKE = "Saffron%Harbor-39";
    const W_A = "Wrong-Alpha-99";
    const W_B = "Wrong-Beta-99";
    const W_C = "Wrong-Gamma-99";
    const MP4_A = "OpenPuff-Mp4-Alpha-91";
    const MP4_B = "Quartz$Marlin-27";
    const MP4_C = "Velvet#Comet-53";
    const MP4_DEC = "Cobalt!Lantern-84";
    const MP4_FAKE = "Saffron%Harbor-39";
    const G3_A = "OpenPuff-3gpp-Alpha-92";
    const G3_B = "Jasper$Quartz-64";
    const G3_C = "Onyx#Lantern-47";

    async function expectOpenPuffThrow(label, fn, kind, fragment) {
        let err = null;
        try {
            await fn();
        } catch (e) {
            err = e;
        }
        if (!err) {
            report(label, "did not throw");
            return;
        }
        const msg = String(err && err.message ? err.message : err);
        if (!msg.startsWith("OpenPuff: ")) {
            report(label, `not an OpenPuff error: ${msg}`);
            return;
        }
        if (kind === "generic" && msg !== GENERIC) {
            report(label, `expected the generic OpenPuff error, got: ${msg}`);
            return;
        }
        if (kind === "specific") {
            if (msg === GENERIC) {
                report(label, "expected a specific OpenPuff error, got the generic error");
                return;
            }
            if (fragment && msg.indexOf(fragment) < 0) {
                report(label, `expected "${fragment}" in: ${msg}`);
                return;
            }
        }
        if (kind === "contains" && msg.indexOf(fragment) < 0) {
            report(label, `expected "${fragment}" in: ${msg}`);
            return;
        }
        pass(label);
    }

    function makeOpenPuffZip(entries) {
        const locals = [];
        const centrals = [];
        let offset = 0;
        for (const e of entries) {
            const nameBuf = Buffer.from(e.name, "utf8");
            const raw = Buffer.from(e.data || []);
            const method = e.method == null ? 0 : e.method;
            const stored = method === 0 ? raw : method === 8 ? zlib.deflateRawSync(raw) : raw;
            const flags = e.flags || 0;
            const crc = e.crc == null ? (zlib.crc32(raw) >>> 0) : e.crc;
            const local = Buffer.alloc(30);
            local.writeUInt32LE(0x04034b50, 0);
            local.writeUInt16LE(20, 4);
            local.writeUInt16LE(flags, 6);
            local.writeUInt16LE(method, 8);
            local.writeUInt32LE(0, 10);
            local.writeUInt32LE(crc, 14);
            local.writeUInt32LE(stored.length, 18);
            local.writeUInt32LE(raw.length, 22);
            local.writeUInt16LE(nameBuf.length, 26);
            local.writeUInt16LE(0, 28);
            locals.push(local, nameBuf, stored);
            const central = Buffer.alloc(46);
            central.writeUInt32LE(0x02014b50, 0);
            central.writeUInt16LE(20, 4);
            central.writeUInt16LE(20, 6);
            central.writeUInt16LE(flags, 8);
            central.writeUInt16LE(method, 10);
            central.writeUInt32LE(0, 12);
            central.writeUInt32LE(crc, 16);
            central.writeUInt32LE(stored.length, 20);
            central.writeUInt32LE(raw.length, 24);
            central.writeUInt16LE(nameBuf.length, 28);
            central.writeUInt16LE(0, 30);
            central.writeUInt16LE(0, 32);
            central.writeUInt16LE(0, 34);
            central.writeUInt16LE(0, 36);
            central.writeUInt32LE(0, 38);
            central.writeUInt32LE(offset, 42);
            centrals.push(central, nameBuf);
            offset += local.length + nameBuf.length + stored.length;
        }
        const centralBuf = Buffer.concat(centrals);
        const eocd = Buffer.alloc(22);
        eocd.writeUInt32LE(0x06054b50, 0);
        eocd.writeUInt16LE(0, 4);
        eocd.writeUInt16LE(0, 6);
        eocd.writeUInt16LE(entries.length, 8);
        eocd.writeUInt16LE(entries.length, 10);
        eocd.writeUInt32LE(centralBuf.length, 12);
        eocd.writeUInt32LE(offset, 16);
        eocd.writeUInt16LE(0, 20);
        return Buffer.concat([...locals, centralBuf, eocd]);
    }

    function openpuffCfopHeader(count, reserved = 0, version = 1) {
        const b = Buffer.alloc(12);
        b.write("CFOP", 0, "ascii");
        b.writeUInt16LE(version, 4);
        b.writeUInt16LE(count, 6);
        b.writeUInt32LE(reserved, 8);
        return b;
    }

    function mutateOpenPuffIhdr(pngBytes, mutate) {
        const out = Buffer.from(pngBytes);
        mutate(out, 16);
        out.writeUInt32BE(zlib.crc32(out.subarray(12, 29)) >>> 0, 29);
        return out;
    }

    function makeOpenPuffBox(type, payload = Buffer.alloc(0)) {
        const body = Buffer.from(payload);
        const box = Buffer.alloc(8 + body.length);
        box.writeUInt32BE(box.length, 0);
        box.write(type, 4, "latin1");
        body.copy(box, 8);
        return box;
    }

    // Minimal valid plain MP4 (ftyp + moov/trak/stsz/stsc/stco + mdat) with no
    // hidden payload; it has one usable track and its chunk lies inside mdat.
    function makeOpenPuffPlainMp4(brand = "isom") {
        const ftyp = makeOpenPuffBox("ftyp", Buffer.from(brand + "\0\0\0\0isom", "latin1"));
        const stszPayload = Buffer.alloc(12);
        stszPayload.writeUInt32BE(8, 4);
        stszPayload.writeUInt32BE(2, 8);
        const stsz = makeOpenPuffBox("stsz", stszPayload);
        const stscPayload = Buffer.alloc(20);
        stscPayload.writeUInt32BE(1, 4);
        stscPayload.writeUInt32BE(1, 8);
        stscPayload.writeUInt32BE(2, 12);
        stscPayload.writeUInt32BE(1, 16);
        const stsc = makeOpenPuffBox("stsc", stscPayload);
        const makeStco = offset => {
            const p = Buffer.alloc(12);
            p.writeUInt32BE(1, 4);
            p.writeUInt32BE(offset, 8);
            return makeOpenPuffBox("stco", p);
        };
        const makeMoov = stco => makeOpenPuffBox("moov", makeOpenPuffBox("trak", Buffer.concat([stsz, stsc, stco])));
        let moov = makeMoov(makeStco(0));
        const chunkOffset = ftyp.length + moov.length + 8;
        moov = makeMoov(makeStco(chunkOffset));
        return Buffer.concat([ftyp, moov, makeOpenPuffBox("mdat", Buffer.alloc(32, 0x5a))]);
    }

    function makeOpenPuffOver32Mp4(brand = "isom") {
        const ftyp = makeOpenPuffBox("ftyp", Buffer.from(brand + "\0\0\0\0isom", "latin1"));
        const traks = Buffer.concat(Array.from({length: 33}, () => makeOpenPuffBox("trak")));
        return Buffer.concat([ftyp, makeOpenPuffBox("moov", traks), makeOpenPuffBox("mdat")]);
    }

    function openPuffIsoBoxOffset(buf, type) {
        const idx = buf.indexOf(Buffer.from(type, "latin1"));
        if (idx < 4) throw new Error(`3GPP test setup: missing ${type} box`);
        return idx - 4;
    }

    function setOpenPuffBoxType(buf, type, newType) {
        const out = Buffer.from(buf);
        const at = openPuffIsoBoxOffset(out, type) + 4;
        if (typeof newType === "string") out.write(newType, at, "latin1");
        else Buffer.from(newType).copy(out, at);
        return out;
    }

    function setOpenPuffMajorBrand(buf, brand) {
        const out = Buffer.from(buf);
        out.write(brand, 8, "latin1");
        return out;
    }

    function appendOpenPuffBox(buf, type) {
        return Buffer.concat([buf, makeOpenPuffBox(type, Buffer.alloc(4))]);
    }

    // Step 2 selected-bit map for the 3GPP A carrier: byte 45 carries the first
    // selected metadata bit (mvhd FullBox flags), and bytes 756438/765326/771864
    // are selected gap bits in the active data/decoy region for both versions.
    // The extra active-region flips make the failure generic under 4.00's IV row
    // selection as well as 4.01.
    function damageOpenPuff3gppSelectedBits(buf) {
        const out = Buffer.from(buf);
        out[45] ^= 0x80;
        out[756438] ^= 0x80;
        out[765326] ^= 0x20;
        out[771864] ^= 0x08;
        return out;
    }

    function openPuffJpegMarkerOffset(buf, code) {
        let pos = 2;
        while (pos + 3 < buf.length) {
            if (buf[pos] !== 0xff) throw new Error("bad JPEG marker sync at " + pos);
            const c = buf[pos + 1];
            if (c === code) return pos;
            if (c === 0xd9) break;
            const len = buf.readUInt16BE(pos + 2);
            pos += 2 + len;
            if (c !== 0xda) continue;
            while (pos + 1 < buf.length &&
                !(buf[pos] === 0xff && buf[pos + 1] !== 0x00 &&
                    !(buf[pos + 1] >= 0xd0 && buf[pos + 1] <= 0xd7))) pos++;
        }
        return -1;
    }

    // Flip the raw amplitude LSB of one selected AC coefficient (|v| >= 16) in a
    // scan-coded JPEG copy. The chosen byte is not part of an FF 00 stuffing pair,
    // so the Huffman code length and the byte layout stay valid.
    function flipOpenPuffJpegSelectedBit(input) {
        const b = Buffer.from(input);
        const dcTables = new Map();
        const acTables = new Map();
        let frame = null;
        let scan = null;
        let pos = 2;
        while (pos + 3 < b.length) {
            if (b[pos] !== 0xff) throw new Error("bad JPEG marker sync");
            const code = b[pos + 1];
            if (code === 0xd9) break;
            if (code === 0xd8) { pos += 2; continue; }
            const len = b.readUInt16BE(pos + 2);
            const payload = pos + 4;
            const end = pos + 2 + len;
            if (code === 0xc0) {
                const height = b.readUInt16BE(payload + 1);
                const width = b.readUInt16BE(payload + 3);
                const ncomp = b[payload + 5];
                const components = [];
                for (let i = 0; i < ncomp; i++) {
                    const p = payload + 6 + 3 * i;
                    components.push({id: b[p], h: b[p + 1] >> 4, v: b[p + 1] & 0x0f});
                }
                frame = {width, height, components};
            } else if (code === 0xc4) {
                let o = payload;
                while (o < end) {
                    const spec = b[o];
                    const tableClass = (spec >> 4) & 1;
                    const tableId = spec & 0x0f;
                    const counts = b.subarray(o + 1, o + 17);
                    let sum = 0;
                    for (const n of counts) sum += n;
                    const values = b.subarray(o + 17, o + 17 + sum);
                    const map = new Map();
                    let huffCode = 0;
                    let vi = 0;
                    for (let bits = 1; bits <= 16; bits++) {
                        for (let n = 0; n < counts[bits - 1]; n++) {
                            map.set((bits << 16) | huffCode, values[vi++]);
                            huffCode++;
                        }
                        huffCode <<= 1;
                    }
                    (tableClass === 0 ? dcTables : acTables).set(tableId, map);
                    o += 17 + sum;
                }
            } else if (code === 0xda) {
                const ns = b[payload];
                const scanComponents = [];
                for (let i = 0; i < ns; i++) {
                    const id = b[payload + 1 + 2 * i];
                    const spec = b[payload + 2 + 2 * i];
                    const comp = frame.components.find(c => c.id === id);
                    scanComponents.push({...comp, dc: dcTables.get(spec >> 4), ac: acTables.get(spec & 0x0f)});
                }
                scan = {start: end, scanComponents};
                break;
            }
            pos = end;
        }
        if (!frame || !scan) throw new Error("JPEG fixture header not parsed");
        const data = [];
        const physical = [];
        for (let i = scan.start; i + 1 < b.length;) {
            if (b[i] === 0xff) {
                if (b[i + 1] === 0x00) { data.push(0xff); physical.push(i); i += 2; continue; }
                if (b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7) { i += 2; continue; }
                break;
            }
            data.push(b[i]); physical.push(i); i++;
        }
        let bitPos = 0;
        function readBit() {
            const byteIndex = bitPos >> 3;
            if (byteIndex >= data.length) throw new Error("JPEG scan bits exhausted");
            const bit = (data[byteIndex] >> (7 - (bitPos & 7))) & 1;
            bitPos++;
            return bit;
        }
        function readBits(n) {
            let value = 0;
            for (let i = 0; i < n; i++) value = (value << 1) | readBit();
            return value;
        }
        function decodeHuffman(map) {
            let code = 0;
            for (let bits = 1; bits <= 16; bits++) {
                code = (code << 1) | readBit();
                const symbol = map.get((bits << 16) | code);
                if (symbol !== undefined) return symbol;
            }
            throw new Error("invalid JPEG Huffman code");
        }
        function tryFlip(lsbPos, magnitude, category) {
            const physOffset = physical[lsbPos >> 3];
            const mask = 1 << (7 - (lsbPos & 7));
            const oldByte = b[physOffset];
            const newByte = oldByte ^ mask;
            if (oldByte === 0xff || newByte === 0xff) return null;
            const out = Buffer.from(b);
            out[physOffset] = newByte;
            return {bytes: out, magnitude, category, byteOffset: physOffset, mask};
        }
        const maxH = Math.max(...frame.components.map(c => c.h));
        const maxV = Math.max(...frame.components.map(c => c.v));
        const mcuCols = Math.ceil(frame.width / (8 * maxH));
        const mcuRows = Math.ceil(frame.height / (8 * maxV));
        for (let mr = 0; mr < mcuRows; mr++) {
            for (let mc = 0; mc < mcuCols; mc++) {
                for (const comp of scan.scanComponents) {
                    for (let v = 0; v < comp.v; v++) {
                        for (let h = 0; h < comp.h; h++) {
                            const dcCategory = decodeHuffman(comp.dc);
                            if (dcCategory) readBits(dcCategory);
                            let k = 1;
                            while (k < 64) {
                                const rs = decodeHuffman(comp.ac);
                                const r = rs >> 4;
                                const s = rs & 0x0f;
                                if (s === 0) {
                                    if (r === 15) { k += 16; continue; }
                                    break;
                                }
                                k += r;
                                if (k >= 64) break;
                                const raw = readBits(s);
                                const lsbPos = bitPos - 1;
                                const value = raw < (1 << (s - 1)) ? raw - ((1 << s) - 1) : raw;
                                const magnitude = Math.abs(value);
                                if (magnitude >= 16) {
                                    const flipped = tryFlip(lsbPos, magnitude, s);
                                    if (flipped) return flipped;
                                }
                                k++;
                            }
                        }
                    }
                }
            }
        }
        throw new Error("no safe selected JPEG coefficient bit found");
    }

    function openPuffAiffChunk(id, body, opts = {}) {
        const bytes = Buffer.from(body || []);
        const head = Buffer.alloc(8);
        head.write(id, 0, 4, "latin1");
        head.writeUInt32BE(opts.declaredSize == null ? bytes.length : (opts.declaredSize >>> 0), 4);
        const pad = opts.pad === true && (bytes.length & 1) ? Buffer.from([0]) : Buffer.alloc(0);
        return Buffer.concat([head, bytes, pad]);
    }

    function makeOpenPuffPlainAiff(opts = {}) {
        const channels = opts.channels == null ? 1 : opts.channels;
        const frames = opts.frames == null ? 64 : opts.frames;
        const bits = opts.bits == null ? 16 : opts.bits;
        const dataBytes = opts.ssndDataBytes == null ? channels * frames * 2 : opts.ssndDataBytes;
        const comm = Buffer.alloc(opts.commSize == null ? 18 : opts.commSize);
        comm.writeUInt16BE(opts.commChannels == null ? channels : opts.commChannels, 0);
        comm.writeUInt32BE(opts.commFrames == null ? frames : opts.commFrames, 2);
        comm.writeUInt16BE(bits, 6);
        if (!opts.rateZero && comm.length >= 18) comm.set([0x40, 0x0b, 0xfa, 0, 0, 0, 0, 0, 0, 0], 8);
        const sound = Buffer.alloc(8 + dataBytes);
        sound.writeUInt32BE(opts.offset == null ? 0 : opts.offset, 0);
        sound.writeUInt32BE(opts.blockSize == null ? 0 : opts.blockSize, 4);
        for (let i = 0; i < dataBytes; i += 2) {
            const sample = ((i >> 1) * 4097 + 0x1234) & 0x7fff;
            sound.writeInt16BE(sample, 8 + i);
        }
        const commChunk = openPuffAiffChunk(opts.commId || "COMM", comm);
        const ssndChunk = openPuffAiffChunk(opts.ssndId || "SSND", sound, {declaredSize: opts.ssndDeclaredSize});
        const extraBefore = opts.extraBeforeSsnd || [];
        const extraAfter = opts.extraAfterSsnd || [];
        let chunks;
        if (opts.ssndFirst) {
            chunks = [ssndChunk, commChunk];
        } else {
            chunks = [];
            if (!opts.omitComm) chunks.push(commChunk);
            chunks.push(...extraBefore);
            if (!opts.omitSsnd) chunks.push(ssndChunk);
            chunks.push(...extraAfter);
        }
        if (opts.duplicateComm) chunks.push(commChunk);
        if (opts.duplicateSsnd) chunks.push(ssndChunk);
        const body = Buffer.concat(chunks);
        const formSize = opts.formSize == null ? 4 + body.length : opts.formSize;
        const header = Buffer.alloc(12);
        header.write(opts.magic || "FORM", 0, 4, "latin1");
        header.writeUInt32BE(formSize >>> 0, 4);
        header.write(opts.formType || "AIFF", 8, 4, "latin1");
        return Buffer.concat([header, body, opts.trailing || Buffer.alloc(0)]);
    }

    function addOpenPuffAiffEvenChunk(buf, id = "ANNO", body = Buffer.from("test")) {
        const out = Buffer.from(buf);
        const declaredEnd = out.readUInt32BE(4) + 8;
        let pos = 12;
        while (pos + 8 <= declaredEnd) {
            const chunkId = out.toString("latin1", pos, pos + 4).toUpperCase();
            const size = out.readUInt32BE(pos + 4);
            if (chunkId === "SSND") break;
            pos += 8 + size + (size & 1);
        }
        if (pos + 8 > declaredEnd) throw new Error("AIFF test setup: missing SSND");
        const extra = openPuffAiffChunk(id, body);
        const merged = Buffer.concat([out.subarray(0, pos), extra, out.subarray(pos)]);
        merged.writeUInt32BE((out.readUInt32BE(4) + extra.length) >>> 0, 4);
        return merged;
    }

    // Step 2 predicate: flip selected SSND sample LSBs ((s & 0x7fff) >>> 3 with
    // popcount 1..10) in a derived copy so the payload check fails generically.
    function flipOpenPuffAiffSelectedBits(buf, start = 8000, limit = 512) {
        const out = Buffer.from(buf);
        const declaredEnd = out.readUInt32BE(4) + 8;
        let pos = 12;
        while (pos + 8 <= declaredEnd) {
            const id = out.toString("latin1", pos, pos + 4).toUpperCase();
            const size = out.readUInt32BE(pos + 4);
            if (id === "SSND") {
                const soundStart = pos + 16;
                const end = Math.min(pos + 8 + size, declaredEnd);
                let seen = 0;
                let flipped = 0;
                for (let at = soundStart; at + 1 < end; at += 2) {
                    const s = (out[at] << 8) | out[at + 1];
                    const v = (s & 0x7fff) >>> 3;
                    let ones = 0;
                    for (let x = v; x; x &= x - 1) ones++;
                    if (ones >= 1 && ones <= 10) {
                        if (seen >= start && flipped < limit) {
                            out[at + 1] ^= 0x01;
                            flipped++;
                        }
                        seen++;
                    }
                }
                return {bytes: out, flipped};
            }
            pos += 8 + size + (size & 1);
        }
        throw new Error("AIFF test setup: missing SSND");
    }

    function openPuffBmpRowStride(width, bpp) {
        const rowBytes = Math.ceil(width * (bpp >= 8 ? bpp : 8) / 8);
        return rowBytes + ((4 - (rowBytes % 4)) % 4);
    }

    // Minimal synthetic BMP/DIB writer for plain-carrier and malformed-shape tests.
    // The caller mutates header fields for ignored/faulty declared values.
    function makeOpenPuffBmp(opts = {}) {
        const signature = opts.signature || "BM";
        const bpp = opts.bpp == null ? 24 : opts.bpp;
        const width = opts.width == null ? 16 : opts.width;
        const height = opts.height == null ? 16 : opts.height;
        const dibSize = opts.dibSize == null ? 40 : opts.dibSize;
        const planes = opts.planes == null ? 1 : opts.planes;
        const compression = opts.compression == null ? 0 : opts.compression;
        const headerEnd = 14 + dibSize;
        const pixelOffset = opts.pixelOffset == null ? headerEnd : opts.pixelOffset;
        const absHeight = Math.abs(height);
        const safeBpp = bpp >= 8 ? bpp : 8;
        const bytesPerPixel = Math.ceil(safeBpp / 8);
        const rowBytes = width * bytesPerPixel;
        const stride = rowBytes + ((4 - (rowBytes % 4)) % 4);
        const pixelBytes = opts.noPixels ? 0 : stride * absHeight;
        const total = pixelOffset + pixelBytes;
        const trailing = opts.trailing ? Buffer.from(opts.trailing) : Buffer.alloc(0);
        const out = Buffer.alloc(total + trailing.length);
        out.write(signature, 0, 2, "latin1");
        out.writeUInt32LE(opts.declaredFileSize == null ? out.length : (opts.declaredFileSize >>> 0), 2);
        out.writeUInt32LE(opts.reserved == null ? 0 : (opts.reserved >>> 0), 6);
        out.writeUInt32LE(pixelOffset >>> 0, 10);
        out.writeUInt32LE(dibSize >>> 0, 14);
        if (dibSize === 12) {
            out.writeUInt16LE(width & 0xffff, 18);
            out.writeUInt16LE(height & 0xffff, 20);
            out.writeUInt16LE(planes & 0xffff, 22);
            out.writeUInt16LE(bpp & 0xffff, 24);
        } else if (dibSize >= 40) {
            out.writeInt32LE(width | 0, 18);
            out.writeInt32LE(height | 0, 22);
            out.writeUInt16LE(planes & 0xffff, 26);
            out.writeUInt16LE(bpp & 0xffff, 28);
            out.writeUInt32LE(compression >>> 0, 30);
            out.writeUInt32LE(opts.imageSize == null ? pixelBytes : (opts.imageSize >>> 0), 34);
        }
        if (!opts.noPixels) {
            const mode = opts.pixels || "varied";
            for (let row = 0; row < absHeight; row++) {
                const rowStart = pixelOffset + row * stride;
                for (let x = 0; x < width; x++) {
                    const off = rowStart + x * bytesPerPixel;
                    if (bpp === 24) {
                        let b, g, r;
                        if (mode === "gray") {
                            b = g = r = 8 + ((row * width + x) % 240);
                        } else {
                            b = 8 + ((row * 31 + x * 7 + 3) % 240);
                            g = 8 + ((row * 17 + x * 11 + 5) % 240);
                            r = 8 + ((row * 13 + x * 19 + 7) % 240);
                        }
                        out[off] = b;
                        out[off + 1] = g;
                        out[off + 2] = r;
                    } else if (bpp === 32) {
                        if (mode === "black") {
                            out[off] = 0;
                            out[off + 1] = 0;
                            out[off + 2] = 0;
                        } else {
                            out[off] = 8 + ((row * 29 + x * 5 + 1) % 240);
                            out[off + 1] = 8 + ((row * 23 + x * 7 + 3) % 240);
                            out[off + 2] = 8 + ((row * 19 + x * 11 + 5) % 240);
                        }
                        out[off + 3] = (row * width + x) & 0xff;
                    } else {
                        for (let k = 0; k < bytesPerPixel; k++) {
                            out[off + k] = 8 + ((row * width + x + k) % 240);
                        }
                    }
                }
                for (let p = rowBytes; p < stride; p++) out[rowStart + p] = 0x03;
            }
        }
        trailing.copy(out, total);
        return out;
    }

    // Step 2 predicate walker: flip eligible file-order B/G/R (or Mono B) byte LSBs
    // starting at a selected-bit ordinal so the payload check fails generically.
    function flipOpenPuffBmpSelectedBits(buf, start = 8000, count = 512) {
        const out = Buffer.from(buf);
        const pixelOffset = out.readUInt32LE(10);
        const dibSize = out.readUInt32LE(14);
        let width, height, bpp;
        if (dibSize === 12) {
            width = out.readUInt16LE(18);
            height = out.readUInt16LE(20);
            bpp = out.readUInt16LE(24);
        } else {
            width = out.readInt32LE(18);
            height = out.readInt32LE(22);
            bpp = out.readUInt16LE(28);
        }
        const bytesPerPixel = bpp / 8;
        const stride = openPuffBmpRowStride(width, bpp);
        let mono = true;
        for (let row = 0; row < height && mono; row++) {
            for (let x = 0; x < width; x++) {
                const off = pixelOffset + row * stride + x * bytesPerPixel;
                if (bytesPerPixel === 3) {
                    if (out[off] !== out[off + 1] || out[off] !== out[off + 2]) {
                        mono = false;
                        break;
                    }
                } else if (out[off] !== 0 || out[off + 1] !== 0 || out[off + 2] !== 0) {
                    mono = false;
                    break;
                }
            }
        }
        const channels = mono ? 1 : 3;
        let seen = 0;
        let flipped = 0;
        for (let row = 0; row < height; row++) {
            for (let x = 0; x < width; x++) {
                const off = pixelOffset + row * stride + x * bytesPerPixel;
                for (let ch = 0; ch < channels; ch++) {
                    const v = out[off + ch];
                    if (v >= 8 && v <= 247) {
                        if (seen >= start && flipped < count) {
                            out[off + ch] = v ^ 1;
                            flipped++;
                        }
                        seen++;
                    }
                }
            }
        }
        return {bytes: out, flipped};
    }

    // Minimal synthetic Next/Sun (Sun/NeXT AU/SND) writer for plain-carrier,
    // ignored-header and malformed-shape tests. Tests mutate or slice the
    // returned bytes; no extra cover files are committed.
    function makeOpenPuffAu(opts = {}) {
        const magic = opts.magic == null ? ".snd" : opts.magic;
        const annotation = opts.annotation ? Buffer.from(opts.annotation) : Buffer.alloc(0);
        const data = opts.data ? Buffer.from(opts.data) : Buffer.from([0x11, 0x22, 0x33, 0x44]);
        const dataOffset = opts.dataOffset == null ? 24 + annotation.length : opts.dataOffset;
        const dataSize = opts.dataSize == null ? data.length : opts.dataSize;
        const encoding = opts.encoding == null ? 3 : opts.encoding;
        const sampleRate = opts.sampleRate == null ? 8000 : opts.sampleRate;
        const channels = opts.channels == null ? 1 : opts.channels;
        const trailing = opts.trailing ? Buffer.from(opts.trailing) : Buffer.alloc(0);
        const out = Buffer.alloc(24 + annotation.length + data.length + trailing.length);
        out.write(magic, 0, 4, "latin1");
        out.writeUInt32BE(dataOffset >>> 0, 4);
        out.writeUInt32BE(dataSize >>> 0, 8);
        out.writeUInt32BE(encoding >>> 0, 12);
        out.writeUInt32BE(sampleRate >>> 0, 16);
        out.writeUInt32BE(channels >>> 0, 20);
        annotation.copy(out, 24);
        data.copy(out, 24 + annotation.length);
        trailing.copy(out, 24 + annotation.length + data.length);
        return out;
    }

    // Step 2 predicate walker: selected Next/Sun bit is the sample LSB when
    // popcount((s & 0x7fff) >>> 3) is 1..10; samples are big-endian in file order.
    function openPuffAuSelectedPositions(buf) {
        const out = [];
        if (!buf || buf.length < 24) return out;
        const dataOffset = buf.readUInt32BE(4);
        const sizeWord = buf.readUInt32BE(8);
        if (dataOffset < 24 || dataOffset >= buf.length) return out;
        const end = sizeWord === 0xffffffff ? buf.length : Math.min(buf.length, dataOffset + sizeWord);
        for (let at = dataOffset; at + 1 < end; at += 2) {
            const sample = (buf[at] << 8) | buf[at + 1];
            let x = (sample & 0x7fff) >>> 3;
            let ones = 0;
            while (x) { x &= x - 1; ones++; }
            if (ones >= 1 && ones <= 10) out.push(at + 1);
        }
        return out;
    }

    function flipOpenPuffAuSelectedBits(buf, start = 100, count = 512) {
        const positions = openPuffAuSelectedPositions(buf);
        const out = Buffer.from(buf);
        let flipped = 0;
        for (let i = start; i < positions.length && flipped < count; i++) {
            out[positions[i]] ^= 1;
            flipped++;
        }
        return {bytes: out, flipped, selected: positions.length};
    }

    function mutateOpenPuffZipDeclaredSize(zip, size) {
        const out = Buffer.from(zip);
        const eocd = out.length - 22;
        if (eocd < 0 || out.readUInt32LE(eocd) !== 0x06054b50) throw new Error("test ZIP has no EOCD");
        const central = out.readUInt32LE(eocd + 16);
        if (central + 46 > out.length || out.readUInt32LE(central) !== 0x02014b50) {
            throw new Error("test ZIP has no central directory entry");
        }
        out.writeUInt32LE(size >>> 0, central + 20);
        out.writeUInt32LE(size >>> 0, central + 24);
        return out;
    }

    function openPuffZipEntryNames(buf) {
        const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
        if (eocd < 0) throw new Error("ZIP has no EOCD");
        const count = buf.readUInt16LE(eocd + 10);
        let off = buf.readUInt32LE(eocd + 16);
        const names = [];
        for (let i = 0; i < count; i++) {
            if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) {
                throw new Error("bad ZIP central directory entry");
            }
            const nameLen = buf.readUInt16LE(off + 28);
            const extraLen = buf.readUInt16LE(off + 30);
            const commentLen = buf.readUInt16LE(off + 32);
            names.push(buf.toString("utf8", off + 46, off + 46 + nameLen));
            off += 46 + nameLen + extraLen + commentLen;
        }
        return names;
    }

    check("OpenPuff has seven hundred forty-four vendor fixtures", fixtures.length === 744, JSON.stringify(fixtures.map(f => f.id)));
    const pdfFixtures = fixtures.filter(f => f.id.includes("-pdf-"));
    const pdfCore = ["a", "bcd", "chain", "decoy-data", "decoy-fake", "shape"];
    const pdfShapeFixtures = pdfFixtures.filter(f => f.shape);
    const pdfMixedFixtures = pdfFixtures.filter(f => f.id.includes("-pdf-mixed-"));
    check("OpenPuff has eighty-six PDF fixtures (twelve core, sixty-four accepted shapes and ten mixed chains)",
        pdfFixtures.length === 86 &&
        ["401", "400"].every(prefix => pdfCore.every(suffix => pdfFixtures.some(f => f.id === `openpuff-${prefix}-pdf-${suffix}`))) &&
        pdfShapeFixtures.length === 64 &&
        pdfShapeFixtures.every(f => typeof f.shapeDescription === "string" && f.shapeDescription.length > 0) &&
        pdfMixedFixtures.length === 10,
        `${pdfFixtures.length} PDF fixtures (${pdfShapeFixtures.length} shapes)`);
    const pdfMissingFiles = [];
    for (const fixture of pdfFixtures) {
        for (const rel of [fixture.carrier, fixture.payload, ...(fixture.members || [])]) {
            if (!fs.existsSync(new URL(rel, fixtureDir))) pdfMissingFiles.push(`${fixture.id}: ${rel}`);
        }
    }
    check("OpenPuff PDF fixture carrier, payload and member files exist", pdfMissingFiles.length === 0, pdfMissingFiles.join("; "));
    const swfFixtures = fixtures.filter(f => f.id.includes("-swf-"));
    const swfCore = ["a", "bcd", "chain", "decoy-data", "decoy-fake", "shape"];
    const swfShapeFixtures = swfFixtures.filter(f => f.shape);
    const swfMixedFixtures = swfFixtures.filter(f => f.id.includes("-swf-mixed-"));
    check("OpenPuff has seventy-four SWF fixtures (twelve core, forty-six accepted shapes and sixteen mixed chains)",
        swfFixtures.length === 74 &&
        ["401", "400"].every(prefix => swfCore.every(suffix => swfFixtures.some(f => f.id === `openpuff-${prefix}-swf-${suffix}`))) &&
        swfShapeFixtures.length === 46 &&
        swfShapeFixtures.every(f => typeof f.shapeDescription === "string" && f.shapeDescription.length > 0) &&
        swfMixedFixtures.length === 16,
        `${swfFixtures.length} SWF fixtures (${swfShapeFixtures.length} shapes)`);
    const swfMissingFiles = [];
    for (const fixture of swfFixtures) {
        for (const rel of [fixture.carrier, fixture.payload, ...(fixture.members || [])]) {
            if (!fs.existsSync(new URL(rel, fixtureDir))) swfMissingFiles.push(`${fixture.id}: ${rel}`);
        }
    }
    check("OpenPuff SWF fixture carrier, payload and member files exist", swfMissingFiles.length === 0, swfMissingFiles.join("; "));
    const tgaFixtures = fixtures.filter(f => f.id.includes("-tga-"));
    const tgaCore = ["a", "bcd", "chain", "decoy-data", "decoy-fake"];
    const tgaShapeFixtures = tgaFixtures.filter(f => f.shape);
    const tgaMixedFixtures = tgaFixtures.filter(f => f.id.includes("-tga-mixed-"));
    check("OpenPuff has one hundred fifty-two TGA fixtures (ten core, one hundred twenty-six accepted shapes and sixteen mixed chains)",
        tgaFixtures.length === 152 &&
        ["401", "400"].every(prefix => tgaCore.every(suffix => tgaFixtures.some(f => f.id === `openpuff-${prefix}-tga-${suffix}`))) &&
        tgaShapeFixtures.length === 126 &&
        tgaShapeFixtures.every(f => typeof f.shapeDescription === "string" && f.shapeDescription.length > 0) &&
        tgaMixedFixtures.length === 16,
        `${tgaFixtures.length} TGA fixtures (${tgaShapeFixtures.length} shapes)`);
    const tgaShapeNames = [
        "all-equal-rgb24", "all-equal-rgba32", "alphabits-0", "alphabits-1", "alphabits-10",
        "alphabits-11", "alphabits-12", "alphabits-13", "alphabits-14", "alphabits-15", "alphabits-2",
        "alphabits-3", "alphabits-4", "alphabits-5", "alphabits-6", "alphabits-7", "alphabits-8",
        "alphabits-9", "colormap-type2", "colormap-type3", "colormap-zero-length", "footer-badsig",
        "footer-both", "footer-developer", "footer-extension", "footer-only", "grayscale-rgb24",
        "height-odd", "id-1", "id-10", "id-255", "large-512", "mono8-rle", "mono8-uncompressed",
        "nonzero-origin", "origin-br", "origin-high", "origin-tl", "origin-tr", "reserved-0x40",
        "reserved-0x80", "reserved-0xC0", "rgb24-rle", "rgb24-uncompressed", "rgba32-alpha-max",
        "rgba32-alpha-mid", "rgba32-alpha-zero", "rgba32-alphabits-0", "rgba32-alphabits-8-topleft",
        "rgba32-rle", "rgba32-uncompressed", "rle-extra-packet", "rle-raw-count-1", "rle-raw-count-128",
        "rle-raw-count-64", "rle-raw-count-65", "rle-run-count-1", "rle-run-count-128", "rle-run-count-64",
        "rle-run-count-65", "trailing-16", "uncompressed-extra-pixels", "width-odd"
    ];
    check("OpenPuff TGA has all sixty-three accepted shapes in both versions",
        tgaShapeNames.length === 63 && ["401", "400"].every(prefix =>
            tgaShapeNames.every(shape => tgaFixtures.some(f => f.id === `openpuff-${prefix}-tga-${shape}` && f.shape === shape))),
        JSON.stringify(tgaShapeNames));
    const tgaMissingFiles = [];
    for (const fixture of tgaFixtures) {
        for (const rel of [fixture.carrier, fixture.payload, ...(fixture.members || [])]) {
            if (!fs.existsSync(new URL(rel, fixtureDir))) tgaMissingFiles.push(`${fixture.id}: ${rel}`);
        }
    }
    check("OpenPuff TGA fixture carrier, payload and member files exist", tgaMissingFiles.length === 0, tgaMissingFiles.join("; "));
    const vobFixtures = fixtures.filter(f => f.id.includes("-vob-"));
    const vobCore = ["a", "bcd", "chain", "decoy-data", "decoy-fake"];
    const vobShapeFixtures = vobFixtures.filter(f => f.shape);
    const vobMixedFixtures = vobFixtures.filter(f => f.id.includes("-vob-mixed-"));
    check("OpenPuff has sixty-six VOB fixtures (ten core, thirty-eight accepted shapes and eighteen mixed chains)",
        vobFixtures.length === 66 &&
        ["401", "400"].every(prefix => vobCore.every(suffix => vobFixtures.some(f => f.id === `openpuff-${prefix}-vob-${suffix}`))) &&
        vobShapeFixtures.length === 38 &&
        vobShapeFixtures.every(f => typeof f.shapeDescription === "string" && f.shapeDescription.length > 0) &&
        vobMixedFixtures.length === 18,
        `${vobFixtures.length} VOB fixtures (${vobShapeFixtures.length} shapes)`);
    const vobShapeNames = [
        "mpeg1", "mpeg2", "video-only", "audio-only", "ac3", "mp2", "system", "stuffing",
        "psm", "private", "padding", "private2", "pes-optional", "multistream", "end-trailing",
        "mpeg2-alt", "gop1", "static", "lowrate"
    ];
    check("OpenPuff VOB has all nineteen accepted shapes in both versions",
        vobShapeNames.length === 19 && ["401", "400"].every(prefix =>
            vobShapeNames.every(shape => vobFixtures.some(f => f.id === `openpuff-${prefix}-vob-${shape}` && f.shape === shape))),
        JSON.stringify(vobShapeNames));
    const vobMissingFiles = [];
    for (const fixture of vobFixtures) {
        for (const rel of [fixture.carrier, fixture.payload, ...(fixture.members || [])]) {
            if (!fs.existsSync(new URL(rel, fixtureDir))) vobMissingFiles.push(`${fixture.id}: ${rel}`);
        }
    }
    check("OpenPuff VOB fixture carrier, payload and member files exist", vobMissingFiles.length === 0, vobMissingFiles.join("; "));
    const waveFixtures = fixtures.filter(f => f.id.includes("-wav-"));
    const waveCore = ["a", "bcd", "chain", "decoy-data", "decoy-fake", "multi"];
    const waveShapeFixtures = waveFixtures.filter(f => f.shape);
    const waveMixedFixtures = waveFixtures.filter(f => f.id.includes("-wav-mixed-"));
    check("OpenPuff has one hundred eight WAVE fixtures (twelve core, seventy accepted shapes and twenty-six mixed chains)",
        waveFixtures.length === 108 &&
        ["401", "400"].every(prefix => waveCore.every(suffix => waveFixtures.some(f => f.id === `openpuff-${prefix}-wav-${suffix}`))) &&
        waveShapeFixtures.length === 70 &&
        waveShapeFixtures.every(f => typeof f.shapeDescription === "string" && f.shapeDescription.length > 0) &&
        waveMixedFixtures.length === 26,
        `${waveFixtures.length} WAVE fixtures (${waveShapeFixtures.length} shapes)`);
    const waveShapeNames = [
        "32ch", "33ch", "3ch", "4ch", "8ch", "byterate-wrong", "byterate-zero", "extension-alias",
        "extra-chunk-bext", "extra-chunk-cue", "extra-chunk-junk-after", "extra-chunk-junk-between",
        "extra-chunk-pad", "extra-magic-lower-riff-upper-wave", "extra-magic-wave", "fact-before",
        "fmtsize-14", "fmtsize-18", "fmtsize-20", "junk-before", "list-after", "list-before",
        "list-between", "lowercase-magic", "mixedcase-magic", "mono", "odd-unknown-unpadded",
        "rate-44100", "rate-48000", "rate-ffffffff", "rate-zero", "stereo", "titlecase-chunks",
        "trailing-16", "upper-chunks"
    ];
    check("OpenPuff WAVE has all thirty-five accepted shapes in both versions",
        waveShapeNames.length === 35 && ["401", "400"].every(prefix =>
            waveShapeNames.every(shape => waveFixtures.some(f => f.id === `openpuff-${prefix}-wav-${shape}` && f.shape === shape))),
        JSON.stringify(waveShapeNames));
    const waveMissingFiles = [];
    for (const fixture of waveFixtures) {
        for (const rel of [fixture.carrier, fixture.payload, ...(fixture.members || [])]) {
            if (!fs.existsSync(new URL(rel, fixtureDir))) waveMissingFiles.push(`${fixture.id}: ${rel}`);
        }
    }
    check("OpenPuff WAVE fixture carrier, payload and member files exist", waveMissingFiles.length === 0, waveMissingFiles.join("; "));
    const zipOrderProblems = [];
    for (const fixture of fixtures) {
        if (!fixture.carrier.endsWith(".zip") || !fixture.parameters || !Array.isArray(fixture.parameters.carrierOrder)) continue;
        try {
            const names = openPuffZipEntryNames(fs.readFileSync(new URL(fixture.carrier, fixtureDir)));
            if (names.join("\u0000") !== fixture.parameters.carrierOrder.join("\u0000")) {
                zipOrderProblems.push(`${fixture.id}: ${names.join(",")} != ${fixture.parameters.carrierOrder.join(",")}`);
            }
        } catch (err) {
            zipOrderProblems.push(`${fixture.id}: ${err.message}`);
        }
    }
    check("OpenPuff ZIP fixture member order matches carrierOrder", zipOrderProblems.length === 0, zipOrderProblems.join("; "));
    const pcxFixtures = fixtures.filter(f => f.id.includes("-pcx-"));
    check("OpenPuff has seventy-eight PCX fixtures (fourteen core and sixty-four accepted shapes)",
        pcxFixtures.length === 78 && pcxFixtures.filter(f => f.shape && f.shape !== "uncompressed").length === 64 &&
        pcxFixtures.filter(f => f.shape && typeof f.shapeDescription === "string" && f.shapeDescription.length > 0).length === 66,
        `${pcxFixtures.length} PCX fixtures`);
    const auFixtures = fixtures.filter(f => f.id.includes("-au-"));
    check("OpenPuff has thirty-two Next/Sun fixtures (twelve core and twenty accepted shapes)",
        auFixtures.length === 32 && auFixtures.filter(f => f.shape).length === 20 &&
        auFixtures.filter(f => f.shape && typeof f.shapeDescription === "string" && f.shapeDescription.length > 0).length === 20,
        `${auFixtures.length} Next/Sun fixtures, ${auFixtures.filter(f => f.shape).length} shapes`);
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            const got = await runOpFile(fixture.operation, carrier, fixture.values);
            bytes(`${fixture.id}`, got.bytes, expected);
            check(`${fixture.id} · stored file name`, got.name === fixture.storedName, `got ${got.name}`);
            const autoValues = fixture.values.slice();
            autoValues[4] = "Auto";
            const autoGot = await runOpFile(fixture.operation, carrier, autoValues);
            bytes(`${fixture.id} · Auto version`, autoGot.bytes, expected);
            check(`${fixture.id} · Auto stored file name`, autoGot.name === fixture.storedName, `got ${autoGot.name}`);
        } catch (err) {
            report(fixture.id, String(err && err.message ? err.message : err));
        }
    }

    const a401 = fs.readFileSync(new URL("openpuff-401-a-rgba.png", fixtureDir));
    const a400 = fs.readFileSync(new URL("openpuff-400-a-rgba.png", fixtureDir));
    const bcd401 = fs.readFileSync(new URL("openpuff-401-bcd-rgb.png", fixtureDir));
    const bcd400 = fs.readFileSync(new URL("openpuff-400-bcd-rgb.png", fixtureDir));
    const chain401_1 = fs.readFileSync(new URL("openpuff-401-chain-1.png", fixtureDir));
    const chain401_2 = fs.readFileSync(new URL("openpuff-401-chain-2.png", fixtureDir));
    const decoy401 = fs.readFileSync(new URL("openpuff-401-decoy.png", fixtureDir));
    const decoy400 = fs.readFileSync(new URL("openpuff-400-decoy.png", fixtureDir));
    const chainPayload401 = fs.readFileSync(new URL("openpuff-401-chain.payload.txt", fixtureDir));

    await expectOpenPuffThrow("OpenPuff rejects a 4.01 carrier with explicit Version 4.00",
        () => runOpFile("OpenPuff Extract", a401, [A, "", "", "Medium", "4.00", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a 4.00 carrier with explicit Version 4.01",
        () => runOpFile("OpenPuff Extract", a400, [A, "", "", "Medium", "4.01", "Auto"]), "generic");

    await expectOpenPuffThrow("OpenPuff rejects a wrong A password",
        () => runOpFile("OpenPuff Extract", bcd401, [W_A, B, C, "Maximum", "4.01", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a wrong B password",
        () => runOpFile("OpenPuff Extract", bcd401, [A, W_B, C, "Maximum", "4.01", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a wrong C password",
        () => runOpFile("OpenPuff Extract", bcd401, [A, B, W_C, "Maximum", "4.01", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a wrong B password on the 4.00 carrier",
        () => runOpFile("OpenPuff Extract", bcd400, [A, W_B, "", "Maximum", "4.00", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a wrong C password on the 4.00 carrier",
        () => runOpFile("OpenPuff Extract", bcd400, [A, "", W_C, "Maximum", "4.00", "Auto"]), "generic");

    const badPasswords = [
        ["7 chars", "1234567"],
        ["33 chars", "a".repeat(33)],
        ["non-ASCII", "Pässwörd-123"],
        ["NUL", "OpenPuff-Alpha-71\u0000x"]
    ];
    await expectOpenPuffThrow("OpenPuff rejects an empty Password A",
        () => runOpFile("OpenPuff Extract", a401, ["", "", "", "Medium", "4.01", "Auto"]), "specific", "Password A");
    for (const [tag, value] of badPasswords) {
        await expectOpenPuffThrow(`OpenPuff rejects ${tag} in Password A`,
            () => runOpFile("OpenPuff Extract", a401, [value, "", "", "Medium", "4.01", "Auto"]), "specific", "Password A");
        await expectOpenPuffThrow(`OpenPuff rejects ${tag} in Password B`,
            () => runOpFile("OpenPuff Extract", a401, [A, value, "", "Medium", "4.01", "Auto"]), "specific", "Password B");
        await expectOpenPuffThrow(`OpenPuff rejects ${tag} in Password C`,
            () => runOpFile("OpenPuff Extract", a401, [A, "", value, "Medium", "4.01", "Auto"]), "specific", "Password C");
    }
    await expectOpenPuffThrow("OpenPuff accepts similar valid passwords without a Hamming check",
        () => runOpFile("OpenPuff Extract", bcd401, [A, "OpenPuff-Alpha-72", C, "Maximum", "4.01", "Auto"]), "generic");

    await expectOpenPuffThrow("OpenPuff rejects a wrong bit level on a Medium carrier",
        () => runOpFile("OpenPuff Extract", a401, [A, "", "", "High", "4.01", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a wrong bit level on a Maximum carrier",
        () => runOpFile("OpenPuff Extract", bcd401, [A, B, C, "Medium", "4.01", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a wrong bit level on a 4.00 Medium carrier",
        () => runOpFile("OpenPuff Extract", a400, [A, "", "", "Low", "4.00", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a wrong bit level on a 4.00 Maximum carrier",
        () => runOpFile("OpenPuff Extract", bcd400, [A, "", "", "Medium", "4.00", "Auto"]), "generic");

    const reversedZip = makeOpenPuffZip([
        {name: "openpuff-401-chain-2.png", data: chain401_2},
        {name: "openpuff-401-chain-1.png", data: chain401_1}
    ]);
    await expectOpenPuffThrow("OpenPuff rejects a reversed chain ZIP",
        () => runOpFile("OpenPuff Extract", reversedZip, [A, "", "", "Medium", "4.01", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a single chain carrier",
        () => runOpFile("OpenPuff Extract", chain401_1, [A, "", "", "Medium", "4.01", "Auto"]), "generic");
    const extraCarrierEnvelope = T.openpuff.packCarriers([chain401_1, a401, chain401_2]);
    await expectOpenPuffThrow("OpenPuff rejects an extra middle carrier",
        () => runOpFile("OpenPuff Extract", extraCarrierEnvelope, [A, "", "", "Medium", "4.01", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects an empty carrier",
        () => runOpFile("OpenPuff Extract", Buffer.alloc(0), [A, "", "", "Medium", "4.01", "Auto"]), "specific", "Carrier 1");
    await expectOpenPuffThrow("OpenPuff rejects missing carriers",
        () => T.openpuff.extractCarriers([], {passwordA: A, bitLevel: "Medium", version: "4.01", mode: "Auto"}), "specific", "no carriers");

    const plainPng = PNG.sync.write({width: 64, height: 64, data: makeRgba(64, 64)}, {colorType: 6});
    await expectOpenPuffThrow("OpenPuff rejects a plain PNG",
        () => runOpFile("OpenPuff Extract", plainPng, [A, "", "", "Medium", "4.01", "Auto"]), "generic");
    for (const [tag, mutate] of [
        ["palette", (b, d) => { b[d + 9] = 3; }],
        ["grayscale", (b, d) => { b[d + 9] = 0; }],
        ["16-bit", (b, d) => { b[d + 8] = 16; }],
        ["interlaced", (b, d) => { b[d + 12] = 1; }]
    ]) {
        const bad = mutateOpenPuffIhdr(a401, mutate);
        await expectOpenPuffThrow(`OpenPuff rejects a ${tag} PNG carrier`,
            () => runOpFile("OpenPuff Extract", bad, [A, "", "", "Medium", "4.01", "Auto"]),
            "specific", "this extractor supports only 8-bit non-interlaced RGB or RGBA PNG carriers");
    }
    await expectOpenPuffThrow("OpenPuff rejects a truncated PNG",
        () => runOpFile("OpenPuff Extract", a401.subarray(0, Math.floor(a401.length / 2)), [A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "truncated");
    const decodedCarrier = PNG.sync.read(Buffer.from(a401));
    let flippedSelected = 0;
    for (let i = 0; i < decodedCarrier.data.length && flippedSelected < 1000; i += 4) {
        for (let ch = 0; ch < 3 && flippedSelected < 1000; ch++) {
            const v = decodedCarrier.data[i + ch];
            if (v >= 8 && v <= 247) {
                decodedCarrier.data[i + ch] = v ^ 1;
                flippedSelected++;
            }
        }
    }
    const damagedPng = PNG.sync.write({width: decodedCarrier.width, height: decodedCarrier.height, data: decodedCarrier.data}, {colorType: 6});
    check("OpenPuff damaged-carrier test PNG flips selected LSBs", flippedSelected === 1000, String(flippedSelected));
    await expectOpenPuffThrow("OpenPuff rejects damaged carrier bits",
        () => runOpFile("OpenPuff Extract", damagedPng, [A, "", "", "Medium", "4.01", "Auto"]), "generic");

    for (const [version, prefix, decoy] of [["4.01", "401", decoy401], ["4.00", "400", decoy400]]) {
        const realExpected = fs.readFileSync(new URL(`openpuff-${prefix}-decoy-real.payload.txt`, fixtureDir));
        const fakeExpected = fs.readFileSync(new URL(`openpuff-${prefix}-decoy-fake.payload.txt`, fixtureDir));
        const realAuto = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-decoy-data · Auto`, realAuto.bytes, realExpected);
        check(`openpuff-${prefix}-decoy-data · Auto stored file name`, realAuto.name === "openpuff-real.txt", `got ${realAuto.name}`);
        const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-decoy-data · Data only`, realDataOnly.bytes, realExpected);
        check(`openpuff-${prefix}-decoy-data · Data only stored file name`, realDataOnly.name === "openpuff-real.txt", `got ${realDataOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-decoy-data · Decoy only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Decoy only"]), "generic");
        const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-decoy-fake · Auto`, fakeAuto.bytes, fakeExpected);
        check(`openpuff-${prefix}-decoy-fake · Auto stored file name`, fakeAuto.name === "openpuff-fake.txt", `got ${fakeAuto.name}`);
        const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Decoy only"]);
        bytes(`openpuff-${prefix}-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, fakeExpected);
        check(`openpuff-${prefix}-decoy-fake · Decoy only stored file name`, fakeDecoyOnly.name === "openpuff-fake.txt", `got ${fakeDecoyOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-decoy-fake · Data only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Data only"]), "generic");
    }
    const aDataOnly = await runOpFile("OpenPuff Extract", a401, [A, "", "", "Medium", "4.01", "Data only"]);
    bytes("OpenPuff Data only on a non-decoy carrier", aDataOnly.bytes, fs.readFileSync(new URL("openpuff-401-a-rgba.payload.txt", fixtureDir)));
    check("OpenPuff Data only on a non-decoy carrier stored file name", aDataOnly.name === "openpuff-note.txt", `got ${aDataOnly.name}`);
    await expectOpenPuffThrow("OpenPuff rejects Decoy only on a non-decoy carrier",
        () => runOpFile("OpenPuff Extract", a401, [A, "", "", "Medium", "4.01", "Decoy only"]), "generic");

    // Vendor fixtures do not contain a carrier where both data and decoy validate under
    // the same password set; chooseResults is the unit evidence for that case.
    const dataFile = new File([Buffer.from("data")], "data.txt");
    const decoyFile = new File([Buffer.from("decoy")], "decoy.txt");
    const bothFiles = T.openpuff.chooseResults(dataFile, decoyFile, "Auto");
    check("OpenPuff chooseResults Auto returns data then decoy",
        Array.isArray(bothFiles) && bothFiles.length === 2 && bothFiles[0] === dataFile && bothFiles[1] === decoyFile);
    const oneDataFile = T.openpuff.chooseResults(dataFile, null, "Auto");
    check("OpenPuff chooseResults Auto returns a single data file",
        Array.isArray(oneDataFile) && oneDataFile.length === 1 && oneDataFile[0] === dataFile);
    const oneDecoyFile = T.openpuff.chooseResults(null, decoyFile, "Auto");
    check("OpenPuff chooseResults Auto returns a single decoy file",
        Array.isArray(oneDecoyFile) && oneDecoyFile.length === 1 && oneDecoyFile[0] === decoyFile);
    const onlyDataFile = T.openpuff.chooseResults(dataFile, decoyFile, "Data only");
    check("OpenPuff chooseResults Data only returns only data",
        Array.isArray(onlyDataFile) && onlyDataFile.length === 1 && onlyDataFile[0] === dataFile);
    const onlyDecoyFile = T.openpuff.chooseResults(dataFile, decoyFile, "Decoy only");
    check("OpenPuff chooseResults Decoy only returns only decoy",
        Array.isArray(onlyDecoyFile) && onlyDecoyFile.length === 1 && onlyDecoyFile[0] === decoyFile);
    check("OpenPuff chooseResults empty Auto returns null", T.openpuff.chooseResults(null, null, "Auto") === null);
    check("OpenPuff chooseResults empty stream returns null",
        T.openpuff.chooseResults(null, decoyFile, "Data only") === null &&
        T.openpuff.chooseResults(dataFile, null, "Decoy only") === null);

    const chainValues = [A, "", "", "Medium", "4.01", "Auto"];
    const cfopRowZip = makeOpenPuffZip([
        {name: "note.txt", data: Buffer.from("ignore me")},
        {name: "openpuff-401-chain-2.png", data: chain401_2},
        {name: "dir/", data: Buffer.alloc(0)}
    ]);
    const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain401_1, cfopRowZip]), chainValues);
    bytes("OpenPuff CFOP row-1 PNG and row-2 ZIP expands in place", cfopChain.bytes, chainPayload401);
    check("OpenPuff CFOP row-2 ZIP stored file name", cfopChain.name === "openpuff-chain.txt", `got ${cfopChain.name}`);
    const mixedZip = makeOpenPuffZip([
        {name: "note.txt", data: Buffer.from("ignore me")},
        {name: "openpuff-401-chain-1.png", data: chain401_1},
        {name: "dir/", data: Buffer.alloc(0)},
        {name: "openpuff-401-chain-2.png", data: chain401_2}
    ]);
    const mixedZipResult = await runOpFile("OpenPuff Extract", mixedZip, chainValues);
    bytes("OpenPuff ZIP skips non-PNG entries and folders in entry order", mixedZipResult.bytes, chainPayload401);
    check("OpenPuff ZIP skips non-PNG entries stored file name", mixedZipResult.name === "openpuff-chain.txt", `got ${mixedZipResult.name}`);

    const noCarrierZip = makeOpenPuffZip([
        {name: "folder/", data: Buffer.alloc(0)},
        {name: "notes.txt", data: Buffer.from("hello")},
        {name: "nested/", data: Buffer.alloc(0)}
    ]);
    await expectOpenPuffThrow("OpenPuff rejects a ZIP with only folders and non-carrier entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no PNG entries and no MP4 entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names PNG, MP4 and JPEG entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "ZIP contains no PNG entries and no MP4 entries, and no JPEG entries.");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names 3GPP entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no 3GPP entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names AIFF entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no AIFF entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names Bitmap entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no Bitmap entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names FLV entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no FLV entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names MP3 entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no MP3 entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names MPG entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no MPG entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names Next/Sun entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no Next/Sun entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names PCX entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no PCX entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names PDF entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no PDF entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names SWF entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no SWF entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names TGA entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no TGA entries");
    await expectOpenPuffThrow("OpenPuff ZIP no-entry error names VOB entries",
        () => runOpFile("OpenPuff Extract", noCarrierZip, chainValues),
        "specific", "no VOB entries");
    let noCarrierMsg = "";
    try {
        await runOpFile("OpenPuff Extract", noCarrierZip, chainValues);
    } catch (e) {
        noCarrierMsg = String(e && e.message ? e.message : e);
    }
    check("OpenPuff ZIP no-entry error full message",
        noCarrierMsg === "OpenPuff: Carrier 1 ZIP contains no PNG entries and no MP4 entries, and no JPEG entries. It also contains no 3GPP entries. It also contains no AIFF entries. It also contains no Bitmap entries. It also contains no FLV entries. It also contains no MP3 entries. It also contains no MPG entries. It also contains no Next/Sun entries. It also contains no PCX entries. It also contains no PDF entries. It also contains no SWF entries. It also contains no TGA entries. It also contains no VOB entries. It also contains no WAVE entries.",
        noCarrierMsg);
    const tinyPng = fs.readFileSync(new URL("stegify.png", fixtureDir));
    await expectOpenPuffThrow("OpenPuff rejects an encrypted ZIP entry",
        () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.png", data: tinyPng, flags: 1}]), chainValues),
        "specific", "secret.png");
    await expectOpenPuffThrow("OpenPuff rejects an unsupported ZIP compression method",
        () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.png", data: tinyPng, method: 12}]), chainValues),
        "specific", "weird.png");
    const seventeenEntries = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.png`, data: tinyPng}));
    await expectOpenPuffThrow("OpenPuff rejects a ZIP expanding past 16 carriers",
        () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenEntries), chainValues),
        "specific", "too many carriers");

    for (const [tag, fn, fragment] of [
        ["truncated header", () => T.openpuff.unpackCarriers(openpuffCfopHeader(1).subarray(0, 8)), "truncated"],
        ["bad magic", () => {
            const b = Buffer.from(openpuffCfopHeader(1));
            b[0] = 0x58;
            return T.openpuff.unpackCarriers(b);
        }, "magic"],
        ["version 2", () => T.openpuff.unpackCarriers(openpuffCfopHeader(1, 0, 2)), "version"],
        ["count 0", () => T.openpuff.unpackCarriers(openpuffCfopHeader(0)), "count"],
        ["count 17", () => T.openpuff.unpackCarriers(openpuffCfopHeader(17)), "count"],
        ["reserved field", () => T.openpuff.unpackCarriers(openpuffCfopHeader(1, 1)), "reserved"],
        ["trailing bytes", () => T.openpuff.unpackCarriers(Buffer.concat([Buffer.from(T.openpuff.packCarriers([new Uint8Array([1])])), Buffer.from([0])])), "trailing"],
        ["length mismatch", () => {
            const len = Buffer.alloc(4);
            len.writeUInt32LE(10, 0);
            return T.openpuff.unpackCarriers(Buffer.concat([openpuffCfopHeader(1), len, Buffer.from([1, 2, 3, 4, 5])]));
        }, "truncated"]
    ]) {
        await expectOpenPuffThrow(`OpenPuff rejects CFOP ${tag}`, fn, "specific", fragment);
    }
    await expectOpenPuffThrow("OpenPuff Extract rejects a truncated CFOP input",
        () => runOpFile("OpenPuff Extract", openpuffCfopHeader(1).subarray(0, 8), chainValues), "specific", "truncated");

    const roundOne = T.openpuff.unpackCarriers(T.openpuff.packCarriers([new Uint8Array([1, 2, 3])]));
    check("OpenPuff packCarriers/unpackCarriers round-trip 1 carrier",
        roundOne.length === 1 && Buffer.from(roundOne[0]).equals(Buffer.from([1, 2, 3])));
    const sixteen = Array.from({length: 16}, (_, i) =>
        Uint8Array.from({length: i + 1}, (_, j) => (i * 17 + j) & 0xff));
    const roundSixteen = T.openpuff.unpackCarriers(T.openpuff.packCarriers(sixteen));
    check("OpenPuff packCarriers/unpackCarriers round-trip 16 carriers",
        roundSixteen.length === 16 && sixteen.every((c, i) => Buffer.from(roundSixteen[i]).equals(Buffer.from(c))));

    check("OpenPuff exposes its limits",
        T.openpuff.MAX_CARRIERS === 16 &&
        T.openpuff.MAX_CARRIER_BYTES === 256 * 1024 * 1024 &&
        T.openpuff.MAX_FILE_BYTES === 256 * 1024 * 1024);
    const overCarrier = Buffer.concat([openpuffCfopHeader(1), (() => {
        const len = Buffer.alloc(4);
        len.writeUInt32LE(T.openpuff.MAX_CARRIER_BYTES + 1, 0);
        return len;
    })()]);
    await expectOpenPuffThrow("OpenPuff rejects a CFOP carrier over 256 MB before allocation",
        () => T.openpuff.unpackCarriers(overCarrier), "specific", "256 MB");
    const hugeHeader = Buffer.alloc(10);
    hugeHeader.writeUInt16LE(0, 0);
    hugeHeader.writeUInt32LE(T.openpuff.MAX_FILE_BYTES + 1, 2);
    hugeHeader.writeUInt32LE(0, 6);
    check("OpenPuff rejects an over-256 MB recovered-file header before allocation",
        T.openpuff.parseEmbeddedStream(hugeHeader) === null);

    await expectOpenPuffThrow("OpenPuff rejects an unknown Version option",
        () => runOpFile("OpenPuff Extract", a401, [A, "", "", "Medium", "4.02", "Auto"]), "specific", "version");
    await expectOpenPuffThrow("OpenPuff rejects an unknown bit selection option",
        () => runOpFile("OpenPuff Extract", a401, [A, "", "", "Extreme", "4.01", "Auto"]), "specific", "bit selection");
    await expectOpenPuffThrow("OpenPuff rejects an unknown Mode option",
        () => runOpFile("OpenPuff Extract", a401, [A, "", "", "Medium", "4.01", "Both"]), "specific", "mode");

    // MP4/M4A vendor fixtures, negatives, structural failures and ZIP/CFOP handling.
    const mp4A401 = fs.readFileSync(new URL("openpuff-401-mp4-a.mp4", fixtureDir));
    const mp4A400 = fs.readFileSync(new URL("openpuff-400-mp4-a.mp4", fixtureDir));
    const mp4Bcd401 = fs.readFileSync(new URL("openpuff-401-mp4-bcd.mp4", fixtureDir));
    const mp4Bcd400 = fs.readFileSync(new URL("openpuff-400-mp4-bcd.mp4", fixtureDir));
    const mp4Chain401_1 = fs.readFileSync(new URL("openpuff-401-mp4-chain-1.mp4", fixtureDir));
    const mp4Chain401_2 = fs.readFileSync(new URL("openpuff-401-mp4-chain-2.mp4", fixtureDir));
    const mp4Chain400_1 = fs.readFileSync(new URL("openpuff-400-mp4-chain-1.mp4", fixtureDir));
    const mp4Chain400_2 = fs.readFileSync(new URL("openpuff-400-mp4-chain-2.mp4", fixtureDir));
    const mp4Decoy401 = fs.readFileSync(new URL("openpuff-401-mp4-decoy.m4a", fixtureDir));
    const mp4Decoy400 = fs.readFileSync(new URL("openpuff-400-mp4-decoy.m4a", fixtureDir));
    const mp4ChainPayload401 = fs.readFileSync(new URL("openpuff-401-mp4-chain.payload.txt", fixtureDir));
    const mp4ChainPayload400 = fs.readFileSync(new URL("openpuff-400-mp4-chain.payload.txt", fixtureDir));
    const plainMp4 = makeOpenPuffPlainMp4();

    await expectOpenPuffThrow("OpenPuff rejects a 4.01 MP4 carrier with explicit Version 4.00",
        () => runOpFile("OpenPuff Extract", mp4A401, [MP4_A, "", "", "Medium", "4.00", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a 4.00 MP4 carrier with explicit Version 4.01",
        () => runOpFile("OpenPuff Extract", mp4A400, [MP4_A, "", "", "Medium", "4.01", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a 4.01 MP4 BCD carrier with explicit Version 4.00",
        () => runOpFile("OpenPuff Extract", mp4Bcd401, [MP4_A, MP4_B, MP4_C, "Maximum", "4.00", "Auto"]), "generic");
    await expectOpenPuffThrow("OpenPuff rejects a 4.00 MP4 BCD carrier with explicit Version 4.01",
        () => runOpFile("OpenPuff Extract", mp4Bcd400, [MP4_A, MP4_B, MP4_C, "Maximum", "4.01", "Auto"]), "generic");

    for (const [version, carrier] of [["4.01", mp4Bcd401], ["4.00", mp4Bcd400]]) {
        await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} MP4 BCD carrier`,
            () => runOpFile("OpenPuff Extract", carrier, [W_A, MP4_B, MP4_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} MP4 BCD carrier`,
            () => runOpFile("OpenPuff Extract", carrier, [MP4_A, W_B, MP4_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} MP4 BCD carrier`,
            () => runOpFile("OpenPuff Extract", carrier, [MP4_A, MP4_B, W_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} MP4 Maximum carrier`,
            () => runOpFile("OpenPuff Extract", carrier, [MP4_A, MP4_B, MP4_C, "Medium", version, "Auto"]), "generic");
        const aCarrier = version === "4.01" ? mp4A401 : mp4A400;
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} MP4 Medium carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [MP4_A, "", "", "Maximum", version, "Auto"]), "generic");
    }

    for (const [version, prefix, chain1, chain2, chainPayload] of [
        ["4.01", "401", mp4Chain401_1, mp4Chain401_2, mp4ChainPayload401],
        ["4.00", "400", mp4Chain400_1, mp4Chain400_2, mp4ChainPayload400]
    ]) {
        const reversedZip = makeOpenPuffZip([
            {name: `openpuff-${prefix}-mp4-chain-2.mp4`, data: chain2},
            {name: `openpuff-${prefix}-mp4-chain-1.mp4`, data: chain1}
        ]);
        await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} MP4 chain ZIP`,
            () => runOpFile("OpenPuff Extract", reversedZip, [MP4_A, "", "", "Medium", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a single ${version} MP4 chain carrier`,
            () => runOpFile("OpenPuff Extract", chain1, [MP4_A, "", "", "Medium", version, "Auto"]), "generic");
        const extraCarrierEnvelope = T.openpuff.packCarriers([chain1, version === "4.01" ? mp4A401 : mp4A400, chain2]);
        await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} MP4 carrier`,
            () => runOpFile("OpenPuff Extract", extraCarrierEnvelope, [MP4_A, "", "", "Medium", version, "Auto"]), "generic");

        const cfopRowZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-mp4-chain-2.mp4`, data: chain2}
        ]);
        const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, cfopRowZip]),
            [MP4_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff CFOP row-1 MP4 and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
        check(`OpenPuff CFOP MP4 row-2 ZIP stored file name (${version})`,
            cfopChain.name === "openpuff-mp4-chain.txt", `got ${cfopChain.name}`);

        const mixedMp4Zip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: `openpuff-${prefix}-mp4-chain-1.mp4`, data: chain1},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-mp4-chain-2.mp4`, data: chain2}
        ]);
        const mixedMp4Result = await runOpFile("OpenPuff Extract", mixedMp4Zip,
            [MP4_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff ZIP skips non-carrier entries and folders for MP4 in entry order (${version})`,
            mixedMp4Result.bytes, chainPayload);
        check(`OpenPuff MP4 ZIP order stored file name (${version})`,
            mixedMp4Result.name === "openpuff-mp4-chain.txt", `got ${mixedMp4Result.name}`);
    }

    for (const [version, prefix, carrier] of [["4.01", "401", mp4Decoy401], ["4.00", "400", mp4Decoy400]]) {
        const realExpected = fs.readFileSync(new URL(`openpuff-${prefix}-mp4-decoy-real.payload.txt`, fixtureDir));
        const fakeExpected = fs.readFileSync(new URL(`openpuff-${prefix}-mp4-decoy-fake.payload.txt`, fixtureDir));
        const realAuto = await runOpFile("OpenPuff Extract", carrier, [MP4_DEC, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-mp4-decoy-data · Auto`, realAuto.bytes, realExpected);
        check(`openpuff-${prefix}-mp4-decoy-data · Auto stored file name`,
            realAuto.name === "openpuff-mp4-real.txt", `got ${realAuto.name}`);
        const realDataOnly = await runOpFile("OpenPuff Extract", carrier, [MP4_DEC, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-mp4-decoy-data · Data only`, realDataOnly.bytes, realExpected);
        check(`openpuff-${prefix}-mp4-decoy-data · Data only stored file name`,
            realDataOnly.name === "openpuff-mp4-real.txt", `got ${realDataOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-mp4-decoy-data · Decoy only fails generic`,
            () => runOpFile("OpenPuff Extract", carrier, [MP4_DEC, "", "", "Medium", version, "Decoy only"]), "generic");
        const fakeAuto = await runOpFile("OpenPuff Extract", carrier, [MP4_FAKE, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-mp4-decoy-fake · Auto`, fakeAuto.bytes, fakeExpected);
        check(`openpuff-${prefix}-mp4-decoy-fake · Auto stored file name`,
            fakeAuto.name === "openpuff-mp4-fake.txt", `got ${fakeAuto.name}`);
        const fakeDecoyOnly = await runOpFile("OpenPuff Extract", carrier, [MP4_FAKE, "", "", "Medium", version, "Decoy only"]);
        bytes(`openpuff-${prefix}-mp4-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, fakeExpected);
        check(`openpuff-${prefix}-mp4-decoy-fake · Decoy only stored file name`,
            fakeDecoyOnly.name === "openpuff-mp4-fake.txt", `got ${fakeDecoyOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-mp4-decoy-fake · Data only fails generic`,
            () => runOpFile("OpenPuff Extract", carrier, [MP4_FAKE, "", "", "Medium", version, "Data only"]), "generic");
    }

    for (const [version, prefix, carrier] of [["4.01", "401", mp4A401], ["4.00", "400", mp4A400]]) {
        const dataOnly = await runOpFile("OpenPuff Extract", carrier, [MP4_A, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-mp4-a · Data only`, dataOnly.bytes,
            fs.readFileSync(new URL(`openpuff-${prefix}-mp4-a.payload.txt`, fixtureDir)));
        check(`openpuff-${prefix}-mp4-a · Data only stored file name`,
            dataOnly.name === "openpuff-mp4-note.txt", `got ${dataOnly.name}`);
        await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only MP4 carrier`,
            () => runOpFile("OpenPuff Extract", carrier, [MP4_A, "", "", "Medium", version, "Decoy only"]), "generic");
    }

    await expectOpenPuffThrow("OpenPuff reaches the generic error for a plain valid MP4",
        () => runOpFile("OpenPuff Extract", plainMp4, [MP4_A, "", "", "Medium", "Auto", "Auto"]), "generic");
    const plainMp4Zip = makeOpenPuffZip([
        {name: "notes.txt", data: Buffer.from("hello")},
        {name: "cover.mp4", data: plainMp4},
        {name: "folder/", data: Buffer.alloc(0)}
    ]);
    await expectOpenPuffThrow("OpenPuff reaches the generic error for a ZIP with a plain MP4 entry",
        () => runOpFile("OpenPuff Extract", plainMp4Zip, [MP4_A, "", "", "Medium", "4.01", "Auto"]), "generic");

    await expectOpenPuffThrow("OpenPuff rejects a truncated MP4 carrier",
        () => runOpFile("OpenPuff Extract", mp4A401.subarray(0, Math.floor(mp4A401.length / 2)),
            [MP4_A, "", "", "Medium", "4.01", "Auto"]), "specific", "Carrier 1: MP4");
    const badMp4Size = Buffer.from(mp4A401);
    const mp4MvhdType = badMp4Size.indexOf(Buffer.from("mvhd"));
    badMp4Size.writeUInt32BE(4, mp4MvhdType - 4);
    await expectOpenPuffThrow("OpenPuff rejects an MP4 with an invalid box size",
        () => runOpFile("OpenPuff Extract", badMp4Size, [MP4_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "Carrier 1: MP4");
    const missingMoovMp4 = Buffer.from(mp4A401);
    const mp4MoovType = missingMoovMp4.indexOf(Buffer.from("moov"));
    missingMoovMp4.write("free", mp4MoovType, "latin1");
    await expectOpenPuffThrow("OpenPuff rejects an MP4 missing its required moov box",
        () => runOpFile("OpenPuff Extract", missingMoovMp4, [MP4_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "missing its required moov");
    await expectOpenPuffThrow("OpenPuff rejects an MP4 with more than 32 tracks",
        () => runOpFile("OpenPuff Extract", makeOpenPuffOver32Mp4(), [MP4_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "32 tracks");

    // Step 2 rule: byte 45 is the first selected metadata byte (mvhd payload word
    // byte 1), and byte 31899 is the inserted gap byte after chunk 0 for this carrier.
    // Flip both without changing any box header or length.
    const damagedMp4 = Buffer.from(mp4A401);
    damagedMp4[mp4MvhdType + 5] ^= 0x80;
    damagedMp4[31899] ^= 0x01;
    await expectOpenPuffThrow("OpenPuff rejects an MP4 with flipped selected metadata and gap bits",
        () => runOpFile("OpenPuff Extract", damagedMp4, [MP4_A, "", "", "Medium", "4.01", "Auto"]), "generic");

    await expectOpenPuffThrow("OpenPuff rejects an encrypted ZIP entry containing an MP4 carrier",
        () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.mp4", data: mp4A401, flags: 1}]),
            [MP4_A, "", "", "Medium", "4.01", "Auto"]), "specific", "secret.mp4");
    await expectOpenPuffThrow("OpenPuff rejects an unsupported ZIP compression method for an MP4 carrier",
        () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.mp4", data: mp4A401, method: 12}]),
            [MP4_A, "", "", "Medium", "4.01", "Auto"]), "specific", "weird.mp4");
    const seventeenMp4 = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.mp4`, data: mp4Decoy401}));
    await expectOpenPuffThrow("OpenPuff rejects a ZIP expanding past 16 MP4 carriers",
        () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenMp4),
            [MP4_A, "", "", "Medium", "4.01", "Auto"]), "specific", "too many carriers");

    // JPEG vendor fixtures, negatives, structural failures and ZIP/CFOP handling.
    const JPEG_A = "OpenPuff-Jpeg-Alpha-93";
    const JPEG_B = "Amber$Quartz-58";
    const JPEG_C = "Cedar#Lantern-41";
    const jpegA401 = fs.readFileSync(new URL("openpuff-401-jpeg-a.jpg", fixtureDir));
    const jpegA400 = fs.readFileSync(new URL("openpuff-400-jpeg-a.jpg", fixtureDir));
    const plainJpeg = fs.readFileSync(new URL("jsteg.jpg", fixtureDir));

    for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
        const aCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-a.jpg`, fixtureDir));
        const bcdCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-bcd.jpg`, fixtureDir));
        const chain1 = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-chain-1.jpg`, fixtureDir));
        const chain2 = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-chain-2.jpg`, fixtureDir));
        const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-chain.payload.txt`, fixtureDir));
        const decoy = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-decoy.jpg`, fixtureDir));
        const gray = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-gray.jpg`, fixtureDir));
        const cmyk = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-cmyk.jpg`, fixtureDir));
        const wrongVersion = version === "4.01" ? "4.00" : "4.01";
        const expectedA = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-a.payload.txt`, fixtureDir));
        const expectedBcd = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-bcd.payload.bin`, fixtureDir));

        const aAuto = await runOpFile("OpenPuff Extract", aCarrier, [JPEG_A, "", "", "Medium", "Auto", "Auto"]);
        bytes(`openpuff-${prefix}-jpeg-a · Auto version`, aAuto.bytes, expectedA);
        check(`openpuff-${prefix}-jpeg-a · Auto stored file name`, aAuto.name === "openpuff-jpeg-note.txt", `got ${aAuto.name}`);
        const bcdAuto = await runOpFile("OpenPuff Extract", bcdCarrier, [JPEG_A, JPEG_B, JPEG_C, "Maximum", "Auto", "Auto"]);
        bytes(`openpuff-${prefix}-jpeg-bcd · Auto version`, bcdAuto.bytes, expectedBcd);
        check(`openpuff-${prefix}-jpeg-bcd · Auto stored file name`, bcdAuto.name === "openpuff-jpeg-data.bin", `got ${bcdAuto.name}`);
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} JPEG A carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", aCarrier, [JPEG_A, "", "", "Medium", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} JPEG BCD carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [JPEG_A, JPEG_B, JPEG_C, "Maximum", wrongVersion, "Auto"]), "generic");

        await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} JPEG BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [W_A, JPEG_B, JPEG_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} JPEG BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [JPEG_A, W_B, JPEG_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} JPEG BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [JPEG_A, JPEG_B, W_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} JPEG Maximum carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [JPEG_A, JPEG_B, JPEG_C, "Medium", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} JPEG Medium carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [JPEG_A, "", "", "Maximum", version, "Auto"]), "generic");

        const rawChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]),
            [JPEG_A, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-jpeg-chain · raw carrier order (${version})`, rawChain.bytes, chainPayload);
        check(`openpuff-${prefix}-jpeg-chain · raw stored file name`, rawChain.name === "openpuff-jpeg-chain.txt", `got ${rawChain.name}`);
        const reversedJpegZip = makeOpenPuffZip([
            {name: `openpuff-${prefix}-jpeg-chain-2.jpg`, data: chain2},
            {name: `openpuff-${prefix}-jpeg-chain-1.jpg`, data: chain1}
        ]);
        await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} JPEG chain ZIP`,
            () => runOpFile("OpenPuff Extract", reversedJpegZip, [JPEG_A, "", "", "Medium", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a single ${version} JPEG chain carrier`,
            () => runOpFile("OpenPuff Extract", chain1, [JPEG_A, "", "", "Medium", version, "Auto"]), "generic");
        const extraJpegEnvelope = T.openpuff.packCarriers([chain1, aCarrier, chain2]);
        await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} JPEG carrier`,
            () => runOpFile("OpenPuff Extract", extraJpegEnvelope, [JPEG_A, "", "", "Medium", version, "Auto"]), "generic");

        const jpegCfopRowZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-jpeg-chain-2.jpg`, data: chain2}
        ]);
        const jpegCfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, jpegCfopRowZip]),
            [JPEG_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff CFOP row-1 JPEG and row-2 ZIP expands in place (${version})`, jpegCfopChain.bytes, chainPayload);
        check(`OpenPuff CFOP JPEG row-2 ZIP stored file name (${version})`,
            jpegCfopChain.name === "openpuff-jpeg-chain.txt", `got ${jpegCfopChain.name}`);
        const mixedJpegZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: `openpuff-${prefix}-jpeg-chain-1.jpg`, data: chain1},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-jpeg-chain-2.jpg`, data: chain2}
        ]);
        const mixedJpegResult = await runOpFile("OpenPuff Extract", mixedJpegZip,
            [JPEG_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff ZIP skips non-JPEG entries and folders in entry order (${version})`,
            mixedJpegResult.bytes, chainPayload);
        check(`OpenPuff JPEG ZIP order stored file name (${version})`,
            mixedJpegResult.name === "openpuff-jpeg-chain.txt", `got ${mixedJpegResult.name}`);

        const realExpected = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-decoy-real.payload.txt`, fixtureDir));
        const fakeExpected = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-decoy-fake.payload.txt`, fixtureDir));
        const realAuto = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-jpeg-decoy-data · Auto`, realAuto.bytes, realExpected);
        check(`openpuff-${prefix}-jpeg-decoy-data · Auto stored file name`, realAuto.name === "openpuff-jpeg-real.txt", `got ${realAuto.name}`);
        const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-jpeg-decoy-data · Data only`, realDataOnly.bytes, realExpected);
        check(`openpuff-${prefix}-jpeg-decoy-data · Data only stored file name`, realDataOnly.name === "openpuff-jpeg-real.txt", `got ${realDataOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-jpeg-decoy-data · Decoy only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Decoy only"]), "generic");
        const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-jpeg-decoy-fake · Auto`, fakeAuto.bytes, fakeExpected);
        check(`openpuff-${prefix}-jpeg-decoy-fake · Auto stored file name`, fakeAuto.name === "openpuff-jpeg-fake.txt", `got ${fakeAuto.name}`);
        const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Decoy only"]);
        bytes(`openpuff-${prefix}-jpeg-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, fakeExpected);
        check(`openpuff-${prefix}-jpeg-decoy-fake · Decoy only stored file name`, fakeDecoyOnly.name === "openpuff-jpeg-fake.txt", `got ${fakeDecoyOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-jpeg-decoy-fake · Data only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Data only"]), "generic");

        const aDataOnly = await runOpFile("OpenPuff Extract", aCarrier, [JPEG_A, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-jpeg-a · Data only`, aDataOnly.bytes, expectedA);
        check(`openpuff-${prefix}-jpeg-a · Data only stored file name`, aDataOnly.name === "openpuff-jpeg-note.txt", `got ${aDataOnly.name}`);
        await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only JPEG carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [JPEG_A, "", "", "Medium", version, "Decoy only"]), "generic");

        for (const [kind, carrier, stored] of [["gray", gray, "openpuff-jpeg-gray.txt"], ["cmyk", cmyk, "openpuff-jpeg-cmyk.txt"]]) {
            const expected = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-${kind}.payload.txt`, fixtureDir));
            for (const [tag, versionArg] of [["explicit", version], ["Auto", "Auto"]]) {
                const got = await runOpFile("OpenPuff Extract", carrier, [JPEG_A, "", "", "Medium", versionArg, "Auto"]);
                bytes(`openpuff-${prefix}-jpeg-${kind} · ${tag}`, got.bytes, expected);
                check(`openpuff-${prefix}-jpeg-${kind} · ${tag} stored file name`, got.name === stored, `got ${got.name}`);
            }
        }

        await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} JPEG carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.jpg", data: aCarrier, flags: 1}]),
                [JPEG_A, "", "", "Medium", version, "Auto"]), "specific", "secret.jpg");
        await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} JPEG carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.jpg", data: aCarrier, method: 12}]),
                [JPEG_A, "", "", "Medium", version, "Auto"]), "specific", "weird.jpg");
        const seventeenJpeg = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.jpg`, data: jpegA401}));
        await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} JPEG carriers`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenJpeg),
                [JPEG_A, "", "", "Medium", version, "Auto"]), "specific", "too many carriers");
    }

    await expectOpenPuffThrow("OpenPuff reaches the generic error for a plain valid baseline JPEG",
        () => runOpFile("OpenPuff Extract", plainJpeg, [JPEG_A, "", "", "Medium", "Auto", "Auto"]), "generic");
    const plainJpegZip = makeOpenPuffZip([
        {name: "notes.txt", data: Buffer.from("hello")},
        {name: "cover.jpg", data: plainJpeg},
        {name: "folder/", data: Buffer.alloc(0)}
    ]);
    await expectOpenPuffThrow("OpenPuff reaches the generic error for a ZIP with a plain JPEG entry",
        () => runOpFile("OpenPuff Extract", plainJpegZip, [JPEG_A, "", "", "Medium", "4.01", "Auto"]), "generic");

    await expectOpenPuffThrow("OpenPuff rejects a truncated JPEG carrier",
        () => runOpFile("OpenPuff Extract", jpegA401.subarray(0, 5000), [JPEG_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "Carrier 1: JPEG");
    const badJpegLength = Buffer.from(jpegA401);
    badJpegLength.writeUInt16BE(1, 4);
    await expectOpenPuffThrow("OpenPuff rejects a JPEG with an invalid segment length",
        () => runOpFile("OpenPuff Extract", badJpegLength, [JPEG_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "Carrier 1: JPEG APP0 segment at offset 2 has invalid marker length 1.");
    const jpegSof = openPuffJpegMarkerOffset(jpegA401, 0xc0);
    check("OpenPuff JPEG test locates the SOF0 marker", jpegSof > 0 && jpegSof < jpegA401.length, String(jpegSof));
    const missingSofJpeg = Buffer.from(jpegA401);
    missingSofJpeg[jpegSof + 1] = 0xfe;
    await expectOpenPuffThrow("OpenPuff rejects a JPEG missing its required SOF0 marker",
        () => runOpFile("OpenPuff Extract", missingSofJpeg, [JPEG_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "SOS appears before any SOF0 frame");
    const progressiveJpeg = Buffer.from(jpegA401);
    progressiveJpeg[jpegSof + 1] = 0xc2;
    await expectOpenPuffThrow("OpenPuff rejects a progressive SOF2 JPEG",
        () => runOpFile("OpenPuff Extract", progressiveJpeg, [JPEG_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "SOF2 progressive");
    const twelveBitJpeg = Buffer.from(jpegA401);
    twelveBitJpeg[jpegSof + 4] = 12;
    await expectOpenPuffThrow("OpenPuff rejects a 12-bit JPEG",
        () => runOpFile("OpenPuff Extract", twelveBitJpeg, [JPEG_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "precision is 12 bits");
    const fiveComponentJpeg = Buffer.from(jpegA401);
    fiveComponentJpeg[jpegSof + 9] = 5;
    await expectOpenPuffThrow("OpenPuff rejects a five-component JPEG",
        () => runOpFile("OpenPuff Extract", fiveComponentJpeg, [JPEG_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "5 components");
    const badSamplingJpeg = Buffer.from(jpegA401);
    badSamplingJpeg[jpegSof + 11] = 0x32;
    await expectOpenPuffThrow("OpenPuff rejects an unsupported JPEG sampling factor",
        () => runOpFile("OpenPuff Extract", badSamplingJpeg, [JPEG_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "unsupported sampling 3x2");
    const overLimitJpeg = Buffer.from(jpegA401);
    overLimitJpeg.writeUInt16BE(20000, jpegSof + 5);
    overLimitJpeg.writeUInt16BE(20000, jpegSof + 7);
    await expectOpenPuffThrow("OpenPuff rejects an over-limit JPEG dimension header",
        () => runOpFile("OpenPuff Extract", overLimitJpeg, [JPEG_A, "", "", "Medium", "4.01", "Auto"]),
        "specific", "100 megapixel decode limit");
    const damagedJpeg = flipOpenPuffJpegSelectedBit(jpegA401);
    check("OpenPuff damaged-carrier test JPEG flips one selected amplitude LSB",
        damagedJpeg.magnitude >= 16 && damagedJpeg.category >= 2 && !damagedJpeg.bytes.equals(jpegA401),
        JSON.stringify({magnitude: damagedJpeg.magnitude, category: damagedJpeg.category, byteOffset: damagedJpeg.byteOffset, mask: damagedJpeg.mask}));
    await expectOpenPuffThrow("OpenPuff rejects a damaged JPEG selected coefficient bit",
        () => runOpFile("OpenPuff Extract", damagedJpeg.bytes, [JPEG_A, "", "", "Medium", "4.01", "Auto"]), "generic");

    for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
        const mixedPng = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-mixed-1.png`, fixtureDir));
        const mixedJpeg = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-mixed-2.jpg`, fixtureDir));
        const mixedPayload = fs.readFileSync(new URL(`openpuff-${prefix}-jpeg-mixed.payload.txt`, fixtureDir));
        const mixedGot = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([mixedPng, mixedJpeg]),
            [JPEG_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff mixed PNG/JPEG CFOP chain (${version})`, mixedGot.bytes, mixedPayload);
        check(`OpenPuff mixed PNG/JPEG CFOP chain stored file name (${version})`,
            mixedGot.name === "openpuff-mixed-note.txt", `got ${mixedGot.name}`);
    }

    // 3GPP vendor fixtures, negatives, structural failures and ZIP/CFOP handling.
    const plain3gpp = makeOpenPuffPlainMp4("3gp4");
    await expectOpenPuffThrow("OpenPuff reaches the generic error for a plain valid synthetic 3GPP",
        () => runOpFile("OpenPuff Extract", plain3gpp, [G3_A, "", "", "Medium", "Auto", "Auto"]), "generic");

    for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
        const aCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-a.3gp`, fixtureDir));
        const aPayload = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-a.payload.txt`, fixtureDir));
        const bcdCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-bcd.3gp`, fixtureDir));
        const bcdPayload = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-bcd.payload.bin`, fixtureDir));
        const chain1 = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-chain-1.3gp`, fixtureDir));
        const chain2 = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-chain-2.3gp`, fixtureDir));
        const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-chain.payload.txt`, fixtureDir));
        const decoy = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-decoy.3gp`, fixtureDir));
        const decoyReal = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-decoy-real.payload.txt`, fixtureDir));
        const decoyFake = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-decoy-fake.payload.txt`, fixtureDir));
        const wrongVersion = version === "4.01" ? "4.00" : "4.01";
        const mp4Carrier = version === "4.01" ? mp4A401 : mp4A400;
        const mp4Payload = fs.readFileSync(new URL(`openpuff-${prefix}-mp4-a.payload.txt`, fixtureDir));

        const autoA = await runOpFile("OpenPuff Extract", aCarrier, [G3_A, "", "", "Medium", "Auto", "Auto"]);
        bytes(`openpuff-${prefix}-3gpp-a · auto-detected 3GPP path`, autoA.bytes, aPayload);
        check(`openpuff-${prefix}-3gpp-a · auto-detected stored file name`,
            autoA.name === "openpuff-3gpp-note.txt", `got ${autoA.name}`);

        for (const [shape, carrier, values, expectedName, expected] of [
            ["multi-track BCD", bcdCarrier, [G3_A, G3_B, G3_C, "Maximum", version, "Auto"], "openpuff-3gpp-data.bin", bcdPayload],
            ["audio-only decoy data", decoy, [DEC, "", "", "Medium", version, "Auto"], "openpuff-3gpp-real.txt", decoyReal]
        ]) {
            for (const [tag, versionArg] of [["explicit", version], ["Auto", "Auto"]]) {
                const testValues = values.slice();
                testValues[4] = versionArg;
                const got = await runOpFile("OpenPuff Extract", carrier, testValues);
                bytes(`OpenPuff ${version} 3GPP ${shape} · ${tag} version`, got.bytes, expected);
                check(`OpenPuff ${version} 3GPP ${shape} · ${tag} stored file name`,
                    got.name === expectedName, `got ${got.name}`);
            }
        }

        await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} 3GPP BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [W_A, G3_B, G3_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} 3GPP BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [G3_A, W_B, G3_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} 3GPP BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [G3_A, G3_B, W_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} 3GPP A carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", aCarrier, [G3_A, "", "", "Medium", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} 3GPP BCD carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [G3_A, G3_B, G3_C, "Maximum", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} 3GPP Maximum carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [G3_A, G3_B, G3_C, "Medium", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} 3GPP Medium carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [G3_A, "", "", "Maximum", version, "Auto"]), "generic");

        const reversed3gppZip = makeOpenPuffZip([
            {name: `openpuff-${prefix}-3gpp-chain-2.3gp`, data: chain2},
            {name: `openpuff-${prefix}-3gpp-chain-1.3gp`, data: chain1}
        ]);
        await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} 3GPP chain ZIP`,
            () => runOpFile("OpenPuff Extract", reversed3gppZip, [G3_A, "", "", "Medium", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a single ${version} 3GPP chain carrier`,
            () => runOpFile("OpenPuff Extract", chain1, [G3_A, "", "", "Medium", version, "Auto"]), "generic");
        const extra3gppEnvelope = T.openpuff.packCarriers([chain1, aCarrier, chain2]);
        await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} 3GPP carrier`,
            () => runOpFile("OpenPuff Extract", extra3gppEnvelope, [G3_A, "", "", "Medium", version, "Auto"]), "generic");

        const realAuto = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-3gpp-decoy-data · Auto`, realAuto.bytes, decoyReal);
        check(`openpuff-${prefix}-3gpp-decoy-data · Auto stored file name`,
            realAuto.name === "openpuff-3gpp-real.txt", `got ${realAuto.name}`);
        const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-3gpp-decoy-data · Data only`, realDataOnly.bytes, decoyReal);
        check(`openpuff-${prefix}-3gpp-decoy-data · Data only stored file name`,
            realDataOnly.name === "openpuff-3gpp-real.txt", `got ${realDataOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-3gpp-decoy-data · Decoy only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Decoy only"]), "generic");
        const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-3gpp-decoy-fake · Auto`, fakeAuto.bytes, decoyFake);
        check(`openpuff-${prefix}-3gpp-decoy-fake · Auto stored file name`,
            fakeAuto.name === "openpuff-3gpp-fake.txt", `got ${fakeAuto.name}`);
        const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Decoy only"]);
        bytes(`openpuff-${prefix}-3gpp-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, decoyFake);
        check(`openpuff-${prefix}-3gpp-decoy-fake · Decoy only stored file name`,
            fakeDecoyOnly.name === "openpuff-3gpp-fake.txt", `got ${fakeDecoyOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-3gpp-decoy-fake · Data only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Data only"]), "generic");

        const aDataOnly = await runOpFile("OpenPuff Extract", aCarrier, [G3_A, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-3gpp-a · Data only`, aDataOnly.bytes, aPayload);
        check(`openpuff-${prefix}-3gpp-a · Data only stored file name`,
            aDataOnly.name === "openpuff-3gpp-note.txt", `got ${aDataOnly.name}`);
        await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only 3GPP carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [G3_A, "", "", "Medium", version, "Decoy only"]), "generic");

        // Classification: MP4/M4A stays on the MP4 path; brand swaps follow content
        // (Step 2's shared rule cross-decodes both families); a missing ftyp is an
        // invalid carrier specific error.
        const mp4Got = await runOpFile("OpenPuff Extract", mp4Carrier, [MP4_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff MP4/M4A path unchanged for the ${version} fixture`, mp4Got.bytes, mp4Payload);
        check(`OpenPuff MP4/M4A path stored file name (${version})`,
            mp4Got.name === "openpuff-mp4-note.txt", `got ${mp4Got.name}`);
        const mp4Branded3gpp = setOpenPuffMajorBrand(aCarrier, "mp42");
        const mp4BrandGot = await runOpFile("OpenPuff Extract", mp4Branded3gpp, [G3_A, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-3gpp-a · mp42 brand takes the MP4 content path`, mp4BrandGot.bytes, aPayload);
        check(`openpuff-${prefix}-3gpp-a · mp42 brand stored file name`,
            mp4BrandGot.name === "openpuff-3gpp-note.txt", `got ${mp4BrandGot.name}`);
        const g3BrandedMp4 = setOpenPuffMajorBrand(mp4Carrier, "3gp4");
        const g3BrandGot = await runOpFile("OpenPuff Extract", g3BrandedMp4, [MP4_A, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-mp4-a · 3gp4 brand takes the 3GPP content path`, g3BrandGot.bytes, mp4Payload);
        check(`openpuff-${prefix}-mp4-a · 3gp4 brand stored file name`,
            g3BrandGot.name === "openpuff-mp4-note.txt", `got ${g3BrandGot.name}`);
        const noFtyp = setOpenPuffBoxType(aCarrier, "ftyp", "free");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} 3GPP fixture with its ftyp removed as a specific invalid carrier`,
            () => runOpFile("OpenPuff Extract", noFtyp, [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file");

        await expectOpenPuffThrow(`OpenPuff reaches the generic error for a plain valid 3GPP (${version})`,
            () => runOpFile("OpenPuff Extract", plain3gpp, [G3_A, "", "", "Medium", version, "Auto"]), "generic");

        const cfopRowZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-3gpp-chain-2.3gp`, data: chain2}
        ]);
        const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, cfopRowZip]),
            [G3_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff CFOP row-1 3GPP and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
        check(`OpenPuff CFOP 3GPP row-2 ZIP stored file name (${version})`,
            cfopChain.name === "openpuff-3gpp-chain.txt", `got ${cfopChain.name}`);

        const mixed3gppZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: `openpuff-${prefix}-3gpp-chain-1.3gp`, data: chain1},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-3gpp-chain-2.3gp`, data: chain2}
        ]);
        const mixed3gppResult = await runOpFile("OpenPuff Extract", mixed3gppZip,
            [G3_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff ZIP skips non-carrier entries and folders for 3GPP in entry order (${version})`,
            mixed3gppResult.bytes, chainPayload);
        check(`OpenPuff 3GPP ZIP order stored file name (${version})`,
            mixed3gppResult.name === "openpuff-3gpp-chain.txt", `got ${mixed3gppResult.name}`);

        await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} 3GPP carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.3gp", data: aCarrier, flags: 1}]),
                [G3_A, "", "", "Medium", version, "Auto"]), "specific", "secret.3gp");
        await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} 3GPP carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.3gp", data: aCarrier, method: 12}]),
                [G3_A, "", "", "Medium", version, "Auto"]), "specific", "weird.3gp");
        const seventeen3gpp = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.3gp`, data: aCarrier}));
        await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} 3GPP carriers`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeen3gpp),
                [G3_A, "", "", "Medium", version, "Auto"]), "specific", "too many carriers");
        const plain3gppZip = makeOpenPuffZip([
            {name: "notes.txt", data: Buffer.from("hello")},
            {name: "cover.3gp", data: plain3gpp},
            {name: "folder/", data: Buffer.alloc(0)}
        ]);
        await expectOpenPuffThrow(`OpenPuff reaches the generic error for a ZIP with a plain 3GPP entry (${version})`,
            () => runOpFile("OpenPuff Extract", plain3gppZip, [G3_A, "", "", "Medium", version, "Auto"]), "generic");

        await expectOpenPuffThrow(`OpenPuff rejects a truncated ${version} 3GPP carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier.subarray(0, Math.floor(aCarrier.length * 0.6)),
                [G3_A, "", "", "Medium", version, "Auto"]), "specific", "Carrier 1: 3GPP");
        const badSize = Buffer.from(aCarrier);
        const mvhdOffset = openPuffIsoBoxOffset(badSize, "mvhd");
        badSize.writeUInt32BE(4, mvhdOffset);
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP carrier with an invalid box size`,
            () => runOpFile("OpenPuff Extract", badSize, [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "Carrier 1: 3GPP");
        const badLength = Buffer.from(aCarrier);
        badLength.writeUInt32BE(badLength.readUInt32BE(mvhdOffset) + 0x100000, mvhdOffset);
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP carrier with an invalid box length`,
            () => runOpFile("OpenPuff Extract", badLength, [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "Carrier 1: 3GPP");
        const missingMoov = setOpenPuffBoxType(aCarrier, "moov", "free");
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP carrier missing its required moov box`,
            () => runOpFile("OpenPuff Extract", missingMoov, [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "missing its required moov");
        const missingMdat = setOpenPuffBoxType(aCarrier, "mdat", "free");
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP carrier missing its required mdat box`,
            () => runOpFile("OpenPuff Extract", missingMdat, [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "missing its required mdat");
        const missingTable = setOpenPuffBoxType(aCarrier, "stsz", "free");
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP carrier missing its sample table`,
            () => runOpFile("OpenPuff Extract", missingTable, [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "no usable sample table/chunks");
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP carrier with more than 32 tracks`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffOver32Mp4("3gp4"), [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "more than 32 tracks");
        for (const kind of ["co64", "iloc", "stz2"]) {
            await expectOpenPuffThrow(`OpenPuff rejects the unsupported ${kind} 3GPP box (${version})`,
                () => runOpFile("OpenPuff Extract", appendOpenPuffBox(aCarrier, kind),
                    [G3_A, "", "", "Medium", version, "Auto"]), "specific", `${kind} box is not supported`);
        }
        const badRange = Buffer.from(aCarrier);
        const stcoOffset = openPuffIsoBoxOffset(badRange, "stco");
        badRange.writeUInt32BE(badRange.length + 0x10000, stcoOffset + 16);
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP sample range outside mdat`,
            () => runOpFile("OpenPuff Extract", badRange, [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "sample range is outside mdat");
        const badStsc = Buffer.from(aCarrier);
        const stscOffset = openPuffIsoBoxOffset(badStsc, "stsc");
        badStsc.writeUInt32BE(2, stscOffset + 16);
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP with an unsupported stsc sample layout`,
            () => runOpFile("OpenPuff Extract", badStsc, [G3_A, "", "", "Medium", version, "Auto"]),
            "specific", "no usable sample table/chunks");
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} 3GPP carrier with flipped selected metadata and gap bits`,
            () => runOpFile("OpenPuff Extract", damageOpenPuff3gppSelectedBits(aCarrier),
                [G3_A, "", "", "Medium", version, "Auto"]), "generic");
    }

    for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
        const mixedPng = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-mixed-1.png`, fixtureDir));
        const mixed3gpp = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-mixed-2.3gp`, fixtureDir));
        const mixedPayload = fs.readFileSync(new URL(`openpuff-${prefix}-3gpp-mixed.payload.txt`, fixtureDir));
        const mixedGot = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([mixedPng, mixed3gpp]),
            [G3_A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff mixed PNG/3GPP CFOP chain (${version})`, mixedGot.bytes, mixedPayload);
        check(`OpenPuff mixed PNG/3GPP CFOP chain stored file name (${version})`,
            mixedGot.name === "openpuff-mixed-3gpp.txt", `got ${mixedGot.name}`);
    }

    // AIFF vendor fixtures, negatives, structural failures and ZIP/CFOP handling.
    const AIFF_A = "OpenPuff-Aiff-Alpha-94";
    const AIFF_B = "Amber$Falcon-58";
    const AIFF_C = "Jasper#Lantern-47";
    const plainAiff = makeOpenPuffPlainAiff();
    const plainAiffValues = [AIFF_A, "", "", "Medium", "4.01", "Auto"];
    await expectOpenPuffThrow("OpenPuff reaches the generic error for a plain valid synthetic AIFF",
        () => runOpFile("OpenPuff Extract", plainAiff, [AIFF_A, "", "", "Medium", "Auto", "Auto"]), "generic");
    for (const [tag, make] of [
        ["trailing bytes after FORM end", () => makeOpenPuffPlainAiff({trailing: Buffer.from("ignored trailing bytes")})],
        ["even optional ANNO chunk before SSND", () => makeOpenPuffPlainAiff({extraBeforeSsnd: [openPuffAiffChunk("ANNO", Buffer.from("test"))]})],
        ["lowercase form/aiff/comm/ssnd", () => makeOpenPuffPlainAiff({magic: "form", formType: "aiff", commId: "comm", ssndId: "ssnd"})],
        ["SSND offset=2 field with unchanged size", () => makeOpenPuffPlainAiff({offset: 2})],
        ["SSND blockSize=2 field", () => makeOpenPuffPlainAiff({blockSize: 2})],
        ["zero COMM sampleRate field", () => makeOpenPuffPlainAiff({rateZero: true})]
    ]) {
        await expectOpenPuffThrow(`OpenPuff reaches generic for accepted plain AIFF shape: ${tag}`,
            () => runOpFile("OpenPuff Extract", make(), plainAiffValues), "generic");
    }
    for (const [tag, bad, fragment] of [
        ["truncated 11-byte header", plainAiff.subarray(0, 11), "truncated header"],
        ["FORM size high bit", makeOpenPuffPlainAiff({formSize: 0x80000000}), "high bit"],
        ["FORM size below 12", makeOpenPuffPlainAiff({formSize: 2}), "smaller than the 12-byte header"],
        ["FORM size beyond file", makeOpenPuffPlainAiff({formSize: 0x10000000}), "exceeds file length"],
        ["FORM type not AIFF", makeOpenPuffPlainAiff({formType: "AIFX"}), "FORM type is not AIFF"],
        ["AIFF-C uncompressed 16-bit", makeOpenPuffPlainAiff({formType: "AIFC"}), "AIFF-C"],
        ["missing COMM (SSND present)", makeOpenPuffPlainAiff({omitComm: true}), "before COMM"],
        ["missing SSND", makeOpenPuffPlainAiff({omitSsnd: true}), "missing required SSND"],
        ["empty FORM/AIFF", makeOpenPuffPlainAiff({omitComm: true, omitSsnd: true}), "missing required COMM"],
        ["duplicate COMM", makeOpenPuffPlainAiff({duplicateComm: true}), "duplicate COMM"],
        ["duplicate SSND", makeOpenPuffPlainAiff({duplicateSsnd: true}), "duplicate SSND"],
        ["SSND before COMM", makeOpenPuffPlainAiff({ssndFirst: true}), "before COMM"],
        ["COMM size 20", makeOpenPuffPlainAiff({commSize: 20}), "COMM chunk size 20"],
        ["COMM size 10", makeOpenPuffPlainAiff({commSize: 10}), "COMM chunk size 10"],
        ["8-bit sampleSize", makeOpenPuffPlainAiff({bits: 8}), "sampleSize 8"],
        ["24-bit sampleSize", makeOpenPuffPlainAiff({bits: 24}), "sampleSize 24"],
        ["zero channels", makeOpenPuffPlainAiff({commChannels: 0}), "channels is 0"],
        ["zero sampleFrames", makeOpenPuffPlainAiff({commFrames: 0}), "sampleFrames is 0"],
        ["COMM frames vs SSND size mismatch", makeOpenPuffPlainAiff({commFrames: 65}), "does not match COMM"],
        ["SSND empty sound data", makeOpenPuffPlainAiff({ssndDataBytes: 0}), "does not match COMM"],
        ["SSND size +2 mismatch", makeOpenPuffPlainAiff({ssndDataBytes: 130}), "does not match COMM"],
        ["SSND declared size 4", makeOpenPuffPlainAiff({ssndDeclaredSize: 4}), "smaller than 8"],
        ["unknown chunk size high bit", makeOpenPuffPlainAiff({extraBeforeSsnd: [openPuffAiffChunk("JUNK", Buffer.alloc(4), {declaredSize: 0x80000000})]}), "high-bit size"],
        ["unknown chunk extends past FORM", makeOpenPuffPlainAiff({extraBeforeSsnd: [openPuffAiffChunk("JUNK", Buffer.alloc(4), {declaredSize: 1000})]}), "extends past FORM end"],
        ["odd optional JUNK:5 with IFF pad", makeOpenPuffPlainAiff({extraBeforeSsnd: [openPuffAiffChunk("JUNK", Buffer.from("12345"), {pad: true})]}), "odd-sized unknown chunk"],
        ["over-limit COMM channels*frames", makeOpenPuffPlainAiff({frames: 0x20000001, ssndDataBytes: 0}), "sample limit"]
    ]) {
        await expectOpenPuffThrow(`OpenPuff rejects malformed AIFF (${tag})`,
            () => runOpFile("OpenPuff Extract", bad, plainAiffValues), "specific", fragment);
    }
    await expectOpenPuffThrow("OpenPuff rejects a non-carrier binary input as a specific invalid carrier",
        () => runOpFile("OpenPuff Extract", Buffer.from("not a carrier"), plainAiffValues),
        "specific", "must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.");
    await expectOpenPuffThrow("OpenPuff rejects a non-binary carrier and names AIFF and Bitmap in its stream error",
        () => T.openpuff.extractCarriers(["not a binary stream"], {passwordA: AIFF_A, bitLevel: "Medium", version: "Auto", mode: "Auto"}),
        "specific", "must be a binary PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP stream.");
    const plainWav = Buffer.concat([
        Buffer.from("RIFF"), Buffer.from([0x28, 0, 0, 0]), Buffer.from("WAVEfmt "),
        Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x40, 0x1f, 0, 0, 0x80, 0x3e, 0, 0, 2, 0, 16, 0]),
        Buffer.from("data"), Buffer.from([4, 0, 0, 0, 0, 0, 0, 0])
    ]);
    await expectOpenPuffThrow("OpenPuff routes WAV bytes away from the AIFF parser",
        () => runOpFile("OpenPuff Extract", plainWav, plainAiffValues),
        "specific", "Carrier 1: WAVE");
    const wavInAifZip = makeOpenPuffZip([
        {name: "notes.txt", data: Buffer.from("hello")},
        {name: "mismatch.aif", data: plainWav},
        {name: "folder/", data: Buffer.alloc(0)}
    ]);
    await expectOpenPuffThrow("OpenPuff ZIP content check treats WAV bytes named .aif as WAVE, not AIFF",
        () => runOpFile("OpenPuff Extract", wavInAifZip, plainAiffValues),
        "specific", "WAVE");
    const plainAiffZip = makeOpenPuffZip([
        {name: "notes.txt", data: Buffer.from("hello")},
        {name: "cover.aif", data: plainAiff},
        {name: "folder/", data: Buffer.alloc(0)}
    ]);
    await expectOpenPuffThrow("OpenPuff reaches the generic error for a ZIP with a plain AIFF entry",
        () => runOpFile("OpenPuff Extract", plainAiffZip, plainAiffValues), "generic");

    for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
        const wrongVersion = version === "4.01" ? "4.00" : "4.01";
        const aCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-a.aif`, fixtureDir));
        const aPayload = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-a.payload.txt`, fixtureDir));
        const bcdCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-bcd.aif`, fixtureDir));
        const chain1 = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-chain-1.aif`, fixtureDir));
        const chain2 = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-chain-2.aif`, fixtureDir));
        const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-chain.payload.txt`, fixtureDir));
        const decoy = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-decoy.aif`, fixtureDir));
        const decoyReal = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-decoy-real.payload.txt`, fixtureDir));
        const decoyFake = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-decoy-fake.payload.txt`, fixtureDir));
        const multiCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-multi.aif`, fixtureDir));
        const multiPayload = fs.readFileSync(new URL(`openpuff-${prefix}-aiff-multi.payload.txt`, fixtureDir));
        const valuesA = [AIFF_A, "", "", "Medium", version, "Auto"];
        const valuesBcd = [AIFF_A, AIFF_B, AIFF_C, "Maximum", version, "Auto"];
        const valuesChain = [AIFF_A, "", "", "Medium", version, "Auto"];

        const autoA = await runOpFile("OpenPuff Extract", aCarrier, [AIFF_A, "", "", "Medium", "Auto", "Auto"]);
        bytes(`openpuff-${prefix}-aiff-a · auto-detected AIFF path`, autoA.bytes, aPayload);
        check(`openpuff-${prefix}-aiff-a · auto-detected stored file name`,
            autoA.name === "openpuff-aiff-note.txt", `got ${autoA.name}`);

        await expectOpenPuffThrow(`OpenPuff rejects the ${version} AIFF A carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", aCarrier, [AIFF_A, "", "", "Medium", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} AIFF BCD carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [AIFF_A, AIFF_B, AIFF_C, "Maximum", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} AIFF BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [W_A, AIFF_B, AIFF_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} AIFF BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [AIFF_A, W_B, AIFF_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} AIFF BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [AIFF_A, AIFF_B, W_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} AIFF Maximum carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [AIFF_A, AIFF_B, AIFF_C, "Medium", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} AIFF Medium carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [AIFF_A, "", "", "Maximum", version, "Auto"]), "generic");

        const rawChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]), valuesChain);
        bytes(`openpuff-${prefix}-aiff-chain · raw carrier order (${version})`, rawChain.bytes, chainPayload);
        check(`openpuff-${prefix}-aiff-chain · raw stored file name`, rawChain.name === "openpuff-aiff-chain.txt", `got ${rawChain.name}`);
        const reversedZip = makeOpenPuffZip([
            {name: `openpuff-${prefix}-aiff-chain-2.aif`, data: chain2},
            {name: `openpuff-${prefix}-aiff-chain-1.aif`, data: chain1}
        ]);
        await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} AIFF chain ZIP`,
            () => runOpFile("OpenPuff Extract", reversedZip, valuesChain), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a single ${version} AIFF chain carrier`,
            () => runOpFile("OpenPuff Extract", chain1, valuesChain), "generic");
        const extraEnvelope = T.openpuff.packCarriers([chain1, aCarrier, chain2]);
        await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} AIFF carrier`,
            () => runOpFile("OpenPuff Extract", extraEnvelope, valuesChain), "generic");

        const realAuto = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-aiff-decoy-data · Auto`, realAuto.bytes, decoyReal);
        check(`openpuff-${prefix}-aiff-decoy-data · Auto stored file name`,
            realAuto.name === "openpuff-aiff-real.txt", `got ${realAuto.name}`);
        const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-aiff-decoy-data · Data only`, realDataOnly.bytes, decoyReal);
        check(`openpuff-${prefix}-aiff-decoy-data · Data only stored file name`,
            realDataOnly.name === "openpuff-aiff-real.txt", `got ${realDataOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-aiff-decoy-data · Decoy only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Decoy only"]), "generic");
        const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-aiff-decoy-fake · Auto`, fakeAuto.bytes, decoyFake);
        check(`openpuff-${prefix}-aiff-decoy-fake · Auto stored file name`,
            fakeAuto.name === "openpuff-aiff-fake.txt", `got ${fakeAuto.name}`);
        const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Decoy only"]);
        bytes(`openpuff-${prefix}-aiff-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, decoyFake);
        check(`openpuff-${prefix}-aiff-decoy-fake · Decoy only stored file name`,
            fakeDecoyOnly.name === "openpuff-aiff-fake.txt", `got ${fakeDecoyOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-aiff-decoy-fake · Data only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Data only"]), "generic");

        const aDataOnly = await runOpFile("OpenPuff Extract", aCarrier, [AIFF_A, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-aiff-a · Data only`, aDataOnly.bytes, aPayload);
        check(`openpuff-${prefix}-aiff-a · Data only stored file name`,
            aDataOnly.name === "openpuff-aiff-note.txt", `got ${aDataOnly.name}`);
        await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only AIFF carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [AIFF_A, "", "", "Medium", version, "Decoy only"]), "generic");

        for (const [tag, versionArg] of [["explicit", version], ["Auto", "Auto"]]) {
            const testValues = valuesA.slice();
            testValues[4] = versionArg;
            const got = await runOpFile("OpenPuff Extract", multiCarrier, testValues);
            bytes(`OpenPuff ${version} AIFF multi-channel CHAN shape · ${tag} version`, got.bytes, multiPayload);
            check(`OpenPuff ${version} AIFF multi-channel CHAN shape · ${tag} stored file name`,
                got.name === "openpuff-aiff-multi.txt", `got ${got.name}`);
        }

        const withAnno = addOpenPuffAiffEvenChunk(aCarrier, "ANNO", Buffer.from("test"));
        const annoGot = await runOpFile("OpenPuff Extract", withAnno, valuesA);
        bytes(`OpenPuff ${version} AIFF carrier with even ANNO chunk still extracts`, annoGot.bytes, aPayload);
        check(`OpenPuff ${version} AIFF even ANNO stored file name`,
            annoGot.name === "openpuff-aiff-note.txt", `got ${annoGot.name}`);
        const withTrailing = Buffer.concat([aCarrier, Buffer.from("ignored trailing bytes")]);
        const trailingGot = await runOpFile("OpenPuff Extract", withTrailing, valuesA);
        bytes(`OpenPuff ${version} AIFF carrier with trailing bytes still extracts`, trailingGot.bytes, aPayload);
        check(`OpenPuff ${version} AIFF trailing bytes stored file name`,
            trailingGot.name === "openpuff-aiff-note.txt", `got ${trailingGot.name}`);

        const damagedAiff = flipOpenPuffAiffSelectedBits(aCarrier, 8000, 512);
        check(`OpenPuff damaged-carrier test AIFF flips 512 selected LSBs (${version})`,
            damagedAiff.flipped === 512, String(damagedAiff.flipped));
        await expectOpenPuffThrow(`OpenPuff rejects a ${version} AIFF carrier with flipped selected sample bits`,
            () => runOpFile("OpenPuff Extract", damagedAiff.bytes, valuesA), "generic");

        const cfopRowZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-aiff-chain-2.aif`, data: chain2}
        ]);
        const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, cfopRowZip]), valuesChain);
        bytes(`OpenPuff CFOP row-1 AIFF and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
        check(`OpenPuff CFOP AIFF row-2 ZIP stored file name (${version})`,
            cfopChain.name === "openpuff-aiff-chain.txt", `got ${cfopChain.name}`);
        const mixedAiffZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: `openpuff-${prefix}-aiff-chain-1.aif`, data: chain1},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-aiff-chain-2.aif`, data: chain2}
        ]);
        const mixedAiffResult = await runOpFile("OpenPuff Extract", mixedAiffZip, valuesChain);
        bytes(`OpenPuff ZIP skips non-AIFF entries and folders in entry order (${version})`,
            mixedAiffResult.bytes, chainPayload);
        check(`OpenPuff AIFF ZIP order stored file name (${version})`,
            mixedAiffResult.name === "openpuff-aiff-chain.txt", `got ${mixedAiffResult.name}`);
        const renamedAiffZip = makeOpenPuffZip([
            {name: "renamed-1.wav", data: chain1},
            {name: "renamed-2.wav", data: chain2}
        ]);
        const renamedGot = await runOpFile("OpenPuff Extract", renamedAiffZip, valuesChain);
        bytes(`OpenPuff AIFF ZIP content detection ignores .wav entry names (${version})`, renamedGot.bytes, chainPayload);
        check(`OpenPuff renamed AIFF entry stored file name (${version})`,
            renamedGot.name === "openpuff-aiff-chain.txt", `got ${renamedGot.name}`);

        await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} AIFF carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.aif", data: aCarrier, flags: 1}]), valuesA),
            "specific", "secret.aif");
        await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} AIFF carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.aif", data: aCarrier, method: 12}]), valuesA),
            "specific", "weird.aif");
        const seventeenAiff = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.aif`, data: aCarrier}));
        await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} AIFF carriers`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenAiff), valuesA),
            "specific", "too many carriers");

        // Step 1 proved mixed PNG+AIFF chains with local uncommitted carriers; the
        // committed rows here confirm mixed CFOP rows reach both format adapters.
        const pngCarrier = version === "4.01" ? a401 : a400;
        await expectOpenPuffThrow(`OpenPuff mixed PNG/AIFF CFOP rows decode through their own adapters (${version})`,
            () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([pngCarrier, chain1]), valuesChain), "generic");
        await expectOpenPuffThrow(`OpenPuff mixed AIFF/PNG CFOP rows decode through their own adapters (${version})`,
            () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, pngCarrier]), valuesChain), "generic");
    }

    // Bitmap vendor fixtures, negatives, structural failures and ZIP/CFOP handling.
    const BMP_A = "OpenPuff-Bmp-Alpha-95";
    const BMP_B = "Quartz$Harbor-58";
    const BMP_C = "Jade#Lantern-41";
    const plainBmp = makeOpenPuffBmp();
    const plainBmpValues = [BMP_A, "", "", "Medium", "4.01", "Auto"];
    const bmpWithField = (offset, value) => {
        const out = Buffer.from(plainBmp);
        out.writeUInt32LE(value >>> 0, offset);
        return out;
    };
    await expectOpenPuffThrow("OpenPuff reaches the generic error for a plain valid synthetic 24-bit BMP",
        () => runOpFile("OpenPuff Extract", plainBmp, [BMP_A, "", "", "Medium", "Auto", "Auto"]), "generic");
    for (const [tag, make] of [
        ["trailing bytes after pixel rows", () => makeOpenPuffBmp({trailing: Buffer.from("ignored trailing bytes")})],
        ["nonzero reserved fields", () => makeOpenPuffBmp({reserved: 0x12345678})],
        ["declared file size 0", () => bmpWithField(2, 0)],
        ["declared file size +4", () => bmpWithField(2, plainBmp.length + 4)],
        ["declared file size -4", () => bmpWithField(2, plainBmp.length - 4)],
        ["biSizeImage 0", () => bmpWithField(34, 0)],
        ["biSizeImage 0x7fffffff", () => bmpWithField(34, 0x7fffffff)],
        ["16-byte gap before pixel rows", () => makeOpenPuffBmp({pixelOffset: 54 + 16})],
        ["width 15 with 3-byte row padding", () => makeOpenPuffBmp({width: 15, height: 15})],
        ["32-bit RGBA BMP", () => makeOpenPuffBmp({bpp: 32})],
        ["24-bit grayscale Mono BMP", () => makeOpenPuffBmp({pixels: "gray"})],
        ["24-bit 108-byte V4 BI_RGB BMP", () => makeOpenPuffBmp({dibSize: 108})],
        ["24-bit 124-byte V5 BI_RGB BMP", () => makeOpenPuffBmp({dibSize: 124})],
        ["32-bit 108-byte V4 BI_RGB BMP", () => makeOpenPuffBmp({bpp: 32, dibSize: 108})],
        ["32-bit 124-byte V5 BI_RGB BMP", () => makeOpenPuffBmp({bpp: 32, dibSize: 124})],
        ["12-byte BITMAPCOREHEADER 24-bit BMP", () => makeOpenPuffBmp({dibSize: 12})],
        ["24-bit 40-byte BI_BITFIELDS with masks ignored", () => makeOpenPuffBmp({compression: 3, pixelOffset: 66})]
    ]) {
        await expectOpenPuffThrow(`OpenPuff reaches generic for accepted plain BMP shape: ${tag}`,
            () => runOpFile("OpenPuff Extract", make(), plainBmpValues), "generic");
    }
    for (const [tag, bad, fragment] of [
        ["11-byte truncated header", plainBmp.subarray(0, 11), "shorter than 14-byte BM file header"],
        ["BM prefix only", Buffer.from("BM"), "shorter than 14-byte BM file header"],
        ["truncated DIB size", plainBmp.subarray(0, 16), "truncated DIB header size"],
        ["truncated 40-byte DIB header", plainBmp.subarray(0, 40), "truncated 40-byte DIB header"],
        ["unsupported header size 41", makeOpenPuffBmp({dibSize: 41}), "unsupported DIB header size 41"],
        ["V2 52-byte header", makeOpenPuffBmp({dibSize: 52}), "unsupported DIB header size 52"],
        ["V3 56-byte header", makeOpenPuffBmp({dibSize: 56}), "unsupported DIB header size 56"],
        ["width 0", makeOpenPuffBmp({width: 0}), "width 0 is not positive"],
        ["height 0", makeOpenPuffBmp({height: 0}), "height 0 is not positive"],
        ["24-bit top-down negative height", makeOpenPuffBmp({height: -16}), "negative/top-down height -16"],
        ["planes 2", makeOpenPuffBmp({planes: 2}), "planes 2 is not 1"],
        ["1-bit bpp", makeOpenPuffBmp({bpp: 1}), "bpp 1 is not 24 or 32"],
        ["8-bit bpp", makeOpenPuffBmp({bpp: 8}), "bpp 8 is not 24 or 32"],
        ["16-bit bpp", makeOpenPuffBmp({bpp: 16}), "bpp 16 is not 24 or 32"],
        ["7-bit bpp", makeOpenPuffBmp({bpp: 7}), "bpp 7 is not 24 or 32"],
        ["12-byte core with 32-bit bpp", makeOpenPuffBmp({dibSize: 12, bpp: 32}), "BITMAPCOREHEADER requires 24-bit bpp"],
        ["RLE8 compression", makeOpenPuffBmp({compression: 1}), "unsupported compression"],
        ["RLE4 compression", makeOpenPuffBmp({compression: 2}), "unsupported compression"],
        ["32-bit BI_BITFIELDS compression", makeOpenPuffBmp({bpp: 32, compression: 3}), "BI_BITFIELDS"],
        ["32-bit BI_ALPHABITFIELDS compression", makeOpenPuffBmp({bpp: 32, compression: 6}), "BI_ALPHABITFIELDS"],
        ["pixel offset 0 overlap", bmpWithField(10, 0), "pixel offset 0 overlaps headers"],
        ["pixel offset 20 overlap", bmpWithField(10, 20), "pixel offset 20 overlaps headers"],
        ["pixel offset past EOF", bmpWithField(10, plainBmp.length + 16), "past file length"],
        ["half-cut pixel rows", plainBmp.subarray(0, Math.floor(plainBmp.length / 2)), "past file length"],
        ["over-limit pixel dimensions", makeOpenPuffBmp({width: 20000, height: 10000, noPixels: true}), "exceed the local pixel limit"],
        ["unsafe pixel dimensions", makeOpenPuffBmp({width: 0x7fffffff, height: 0x7fffffff, noPixels: true}), "exceed the local pixel limit"],
        ["32-bit all-black BGR zero capacity", makeOpenPuffBmp({bpp: 32, pixels: "black"}), "no eligible pixel values"]
    ]) {
        await expectOpenPuffThrow(`OpenPuff rejects malformed/unsupported Bitmap (${tag})`,
            () => runOpFile("OpenPuff Extract", bad, plainBmpValues), "specific", fragment);
    }
    const noBm = Buffer.from(plainBmp);
    noBm[0] = 0x58;
    noBm[1] = 0x58;
    await expectOpenPuffThrow("OpenPuff rejects a non-BM BMP-prefixed input as a specific invalid carrier",
        () => runOpFile("OpenPuff Extract", noBm, plainBmpValues),
        "specific", "must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.");
    await expectOpenPuffThrow("OpenPuff rejects a headerless DIB as a specific invalid carrier, not Bitmap",
        () => runOpFile("OpenPuff Extract", plainBmp.subarray(14), plainBmpValues),
        "specific", "must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.");
    await expectOpenPuffThrow("OpenPuff zero-capacity Mono error names Bitmap",
        () => runOpFile("OpenPuff Extract", makeOpenPuffBmp({bpp: 32, pixels: "black"}), plainBmpValues),
        "specific", "Bitmap no eligible pixel values (zero-capacity bitmap).");

    for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
        const wrongVersion = version === "4.01" ? "4.00" : "4.01";
        const aCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-a.bmp`, fixtureDir));
        const aPayload = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-a.payload.txt`, fixtureDir));
        const bcdCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-bcd.bmp`, fixtureDir));
        const bcdPayload = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-bcd.payload.bin`, fixtureDir));
        const chain1 = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-chain-1.bmp`, fixtureDir));
        const chain2 = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-chain-2.bmp`, fixtureDir));
        const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-chain.payload.txt`, fixtureDir));
        const decoy = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-decoy.bmp`, fixtureDir));
        const decoyReal = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-decoy-real.payload.txt`, fixtureDir));
        const decoyFake = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-decoy-fake.payload.txt`, fixtureDir));
        const dibCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-dib.dib`, fixtureDir));
        const dibPayload = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-dib.payload.txt`, fixtureDir));
        const valuesA = [BMP_A, "", "", "Medium", version, "Auto"];
        const valuesBcd = [BMP_A, BMP_B, BMP_C, "Maximum", version, "Auto"];
        const valuesChain = [BMP_A, "", "", "Medium", version, "Auto"];

        const autoA = await runOpFile("OpenPuff Extract", aCarrier, [BMP_A, "", "", "Medium", "Auto", "Auto"]);
        bytes(`openpuff-${prefix}-bmp-a · auto-detected Bitmap path`, autoA.bytes, aPayload);
        check(`openpuff-${prefix}-bmp-a · auto-detected stored file name`,
            autoA.name === "openpuff-bmp-note.txt", `got ${autoA.name}`);
        const dibAuto = await runOpFile("OpenPuff Extract", dibCarrier, [BMP_A, "", "", "Medium", "Auto", "Auto"]);
        bytes(`openpuff-${prefix}-bmp-dib · auto-detected Bitmap path`, dibAuto.bytes, dibPayload);
        check(`openpuff-${prefix}-bmp-dib · auto-detected stored file name`,
            dibAuto.name === "openpuff-bmp-dib.txt", `got ${dibAuto.name}`);

        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Bitmap A carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", aCarrier, [BMP_A, "", "", "Medium", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Bitmap BCD carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [BMP_A, BMP_B, BMP_C, "Maximum", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Bitmap DIB carrier with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", dibCarrier, [BMP_A, "", "", "Medium", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Bitmap chain ZIP with explicit wrong Version ${wrongVersion}`,
            () => runOpFile("OpenPuff Extract", fs.readFileSync(new URL(`openpuff-${prefix}-bmp-chain.zip`, fixtureDir)),
                [BMP_A, "", "", "Medium", wrongVersion, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} Bitmap BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [W_A, BMP_B, BMP_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} Bitmap BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [BMP_A, W_B, BMP_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} Bitmap BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [BMP_A, BMP_B, W_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} Bitmap Maximum carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [BMP_A, BMP_B, BMP_C, "Medium", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} Bitmap Medium carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [BMP_A, "", "", "Maximum", version, "Auto"]), "generic");

        const rawChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]), valuesChain);
        bytes(`openpuff-${prefix}-bmp-chain · raw carrier order (${version})`, rawChain.bytes, chainPayload);
        check(`openpuff-${prefix}-bmp-chain · raw stored file name`, rawChain.name === "openpuff-bmp-chain.txt", `got ${rawChain.name}`);
        const reversedZip = makeOpenPuffZip([
            {name: `openpuff-${prefix}-bmp-chain-2.bmp`, data: chain2},
            {name: `openpuff-${prefix}-bmp-chain-1.bmp`, data: chain1}
        ]);
        await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} Bitmap chain ZIP`,
            () => runOpFile("OpenPuff Extract", reversedZip, valuesChain), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a single ${version} Bitmap chain carrier`,
            () => runOpFile("OpenPuff Extract", chain1, valuesChain), "generic");
        const extraEnvelope = T.openpuff.packCarriers([chain1, aCarrier, chain2]);
        await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} Bitmap carrier`,
            () => runOpFile("OpenPuff Extract", extraEnvelope, valuesChain), "generic");

        const realAuto = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-bmp-decoy-data · Auto`, realAuto.bytes, decoyReal);
        check(`openpuff-${prefix}-bmp-decoy-data · Auto stored file name`,
            realAuto.name === "openpuff-bmp-real.txt", `got ${realAuto.name}`);
        const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-bmp-decoy-data · Data only`, realDataOnly.bytes, decoyReal);
        check(`openpuff-${prefix}-bmp-decoy-data · Data only stored file name`,
            realDataOnly.name === "openpuff-bmp-real.txt", `got ${realDataOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-bmp-decoy-data · Decoy only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Decoy only"]), "generic");
        const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-bmp-decoy-fake · Auto`, fakeAuto.bytes, decoyFake);
        check(`openpuff-${prefix}-bmp-decoy-fake · Auto stored file name`,
            fakeAuto.name === "openpuff-bmp-fake.txt", `got ${fakeAuto.name}`);
        const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Decoy only"]);
        bytes(`openpuff-${prefix}-bmp-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, decoyFake);
        check(`openpuff-${prefix}-bmp-decoy-fake · Decoy only stored file name`,
            fakeDecoyOnly.name === "openpuff-bmp-fake.txt", `got ${fakeDecoyOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-bmp-decoy-fake · Data only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Data only"]), "generic");

        const aDataOnly = await runOpFile("OpenPuff Extract", aCarrier, [BMP_A, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-bmp-a · Data only`, aDataOnly.bytes, aPayload);
        check(`openpuff-${prefix}-bmp-a · Data only stored file name`,
            aDataOnly.name === "openpuff-bmp-note.txt", `got ${aDataOnly.name}`);
        await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only Bitmap carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [BMP_A, "", "", "Medium", version, "Decoy only"]), "generic");

        const padFlip = Buffer.from(aCarrier);
        padFlip[54 + 641 * 3] ^= 1;
        const padGot = await runOpFile("OpenPuff Extract", padFlip, valuesA);
        bytes(`OpenPuff ${version} Bitmap row padding byte flip is ignored`, padGot.bytes, aPayload);
        check(`OpenPuff ${version} Bitmap row padding stored file name`,
            padGot.name === "openpuff-bmp-note.txt", `got ${padGot.name}`);
        const alphaFlip = Buffer.from(bcdCarrier);
        alphaFlip[54 + 3] ^= 1;
        const alphaGot = await runOpFile("OpenPuff Extract", alphaFlip, valuesBcd);
        bytes(`OpenPuff ${version} Bitmap 32-bit alpha byte flip is ignored`, alphaGot.bytes, bcdPayload);
        check(`OpenPuff ${version} Bitmap alpha stored file name`,
            alphaGot.name === "openpuff-bmp-data.bin", `got ${alphaGot.name}`);
        const withTrailing = Buffer.concat([aCarrier, Buffer.from("ignored trailing bytes")]);
        const trailingGot = await runOpFile("OpenPuff Extract", withTrailing, valuesA);
        bytes(`OpenPuff ${version} Bitmap carrier with trailing bytes still extracts`, trailingGot.bytes, aPayload);
        check(`OpenPuff ${version} Bitmap trailing bytes stored file name`,
            trailingGot.name === "openpuff-bmp-note.txt", `got ${trailingGot.name}`);
        const withGap = Buffer.alloc(aCarrier.length + 16);
        aCarrier.copy(withGap, 0, 0, 54);
        withGap.fill(0x5a, 54, 70);
        aCarrier.copy(withGap, 70, 54);
        withGap.writeUInt32LE(70, 10);
        const gapGot = await runOpFile("OpenPuff Extract", withGap, valuesA);
        bytes(`OpenPuff ${version} Bitmap carrier with a 16-byte pixel gap still extracts`, gapGot.bytes, aPayload);
        check(`OpenPuff ${version} Bitmap gap stored file name`,
            gapGot.name === "openpuff-bmp-note.txt", `got ${gapGot.name}`);

        const sanitized32 = Buffer.from(bcdCarrier);
        const pixelStart = sanitized32.readUInt32LE(10);
        for (let i = 0; i < 512 * 512; i++) {
            const off = pixelStart + i * 4;
            sanitized32[off + 1] = (i & 1) ? 0 : 255;
            sanitized32[off + 2] = (i & 2) ? 7 : 248;
        }
        const sanitizedGot = await runOpFile("OpenPuff Extract", sanitized32, valuesBcd);
        bytes(`OpenPuff ${version} 32-bit Bitmap B-only workaround ignores replaced G/R bytes`, sanitizedGot.bytes, bcdPayload);
        check(`OpenPuff ${version} 32-bit workaround stored file name`,
            sanitizedGot.name === "openpuff-bmp-data.bin", `got ${sanitizedGot.name}`);
        const eligibleGR = Buffer.from(bcdCarrier);
        for (let i = 0; i < 512 * 512; i++) {
            const off = pixelStart + i * 4;
            eligibleGR[off + 1] = 128;
            eligibleGR[off + 2] = 128;
        }
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} 32-bit Bitmap when G/R bytes become eligible`,
            () => runOpFile("OpenPuff Extract", eligibleGR, valuesBcd), "generic");

        const damagedA = flipOpenPuffBmpSelectedBits(aCarrier, 8000, 512);
        check(`OpenPuff damaged-carrier test Bitmap flips 512 selected A bits (${version})`, damagedA.flipped === 512);
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Bitmap A carrier with flipped selected bits`,
            () => runOpFile("OpenPuff Extract", damagedA.bytes, valuesA), "generic");
        const damagedBcd = flipOpenPuffBmpSelectedBits(bcdCarrier, 8000, 512);
        check(`OpenPuff damaged-carrier test Bitmap flips 512 selected BCD bits (${version})`, damagedBcd.flipped === 512);
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Bitmap BCD carrier with flipped selected bits`,
            () => runOpFile("OpenPuff Extract", damagedBcd.bytes, valuesBcd), "generic");

        const renamedBmpZip = makeOpenPuffZip([
            {name: "renamed-1.png", data: chain1},
            {name: "renamed-2.jpg", data: chain2}
        ]);
        const renamedGot = await runOpFile("OpenPuff Extract", renamedBmpZip, valuesChain);
        bytes(`OpenPuff ${version} ZIP content detection ignores .png/.jpg names for Bitmap chain`,
            renamedGot.bytes, chainPayload);
        check(`OpenPuff ${version} renamed Bitmap ZIP entry stored file name`,
            renamedGot.name === "openpuff-bmp-chain.txt", `got ${renamedGot.name}`);
        const pngCarrier = version === "4.01" ? a401 : a400;
        const pngRenamedZip = makeOpenPuffZip([{name: "carrier.bmp", data: pngCarrier}]);
        const pngRenamedGot = await runOpFile("OpenPuff Extract", pngRenamedZip, [A, "", "", "Medium", version, "Auto"]);
        bytes(`OpenPuff ${version} ZIP keeps PNG content on the PNG path under a .bmp name`,
            pngRenamedGot.bytes, fs.readFileSync(new URL(`openpuff-${prefix}-a-rgba.payload.txt`, fixtureDir)));

        const cfopRowZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-bmp-chain-2.bmp`, data: chain2}
        ]);
        const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, cfopRowZip]),
            valuesChain);
        bytes(`OpenPuff CFOP row-1 Bitmap and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
        check(`OpenPuff CFOP Bitmap row-2 ZIP stored file name (${version})`,
            cfopChain.name === "openpuff-bmp-chain.txt", `got ${cfopChain.name}`);
        const mixedBmpZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: `openpuff-${prefix}-bmp-chain-1.bmp`, data: chain1},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-bmp-chain-2.bmp`, data: chain2}
        ]);
        const mixedBmpResult = await runOpFile("OpenPuff Extract", mixedBmpZip, valuesChain);
        bytes(`OpenPuff ZIP skips non-Bitmap entries and folders in entry order (${version})`,
            mixedBmpResult.bytes, chainPayload);
        check(`OpenPuff Bitmap ZIP order stored file name (${version})`,
            mixedBmpResult.name === "openpuff-bmp-chain.txt", `got ${mixedBmpResult.name}`);
        const plainBmpZip = makeOpenPuffZip([
            {name: "notes.txt", data: Buffer.from("hello")},
            {name: "cover.bmp", data: plainBmp},
            {name: "folder/", data: Buffer.alloc(0)}
        ]);
        await expectOpenPuffThrow(`OpenPuff reaches the generic error for a ZIP with a plain Bitmap entry (${version})`,
            () => runOpFile("OpenPuff Extract", plainBmpZip, valuesA), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} Bitmap carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.bmp", data: aCarrier, flags: 1}]), valuesA),
            "specific", "secret.bmp");
        await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} Bitmap carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.bmp", data: aCarrier, method: 12}]), valuesA),
            "specific", "weird.bmp");
        const seventeenBmp = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.bmp`, data: plainBmp}));
        await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} Bitmap carriers`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenBmp), valuesA),
            "specific", "too many carriers");

        for (const [kind, ext] of [["png", "png"], ["jpeg", "jpg"], ["aiff", "aif"]]) {
            const first = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-mixed-${kind}-1.${ext}`, fixtureDir));
            const second = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-mixed-${kind}-2.bmp`, fixtureDir));
            const expected = fs.readFileSync(new URL(`openpuff-${prefix}-bmp-mixed-${kind}.payload.txt`, fixtureDir));
            const mixed = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), valuesA);
            bytes(`OpenPuff mixed ${kind.toUpperCase()}/Bitmap CFOP chain (${version})`, mixed.bytes, expected);
            check(`OpenPuff mixed ${kind.toUpperCase()}/Bitmap CFOP chain stored file name (${version})`,
                mixed.name === "openpuff-mixed-bmp.txt", `got ${mixed.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${kind.toUpperCase()}/Bitmap CFOP chain (${version})`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]), valuesA), "generic");
        }
    }

    // FLV vendor fixtures, negatives, structural failures and ZIP/CFOP handling.
    {
        const FLV_A = "OpenPuff-Flv-Alpha-93";
        const FLV_B = "Quartz$Harbor-58";
        const FLV_C = "Jade#Lantern-41";
        const flvAValues = version => [FLV_A, "", "", "Medium", version, "Auto"];
        const flvBcdValues = version => [FLV_A, FLV_B, FLV_C, "Maximum", version, "Auto"];

        function flvHeader({version = 1, flags = 5, dataOffset = 9, previousTagSize0 = 0} = {}) {
            const out = Buffer.alloc(13);
            out.write("FLV", 0, "ascii");
            out[3] = version & 0xff;
            out[4] = flags & 0xff;
            out.writeUInt32BE(dataOffset >>> 0, 5);
            out.writeUInt32BE(previousTagSize0 >>> 0, 9);
            return out;
        }
        function flvTag(type, payload = Buffer.alloc(0), options = {}) {
            const body = Buffer.from(payload);
            const dataSize = options.dataSize == null ? body.length : options.dataSize;
            const out = Buffer.alloc(11 + dataSize + 4);
            out[0] = type & 0xff;
            out.writeUIntBE(dataSize >>> 0, 1, 3);
            out.writeUIntBE((options.timestamp || 0) >>> 0, 4, 3);
            out[7] = (options.extendedTimestamp || 0) & 0xff;
            out.writeUIntBE((options.streamId || 0) >>> 0, 8, 3);
            body.copy(out, 11, 0, Math.min(body.length, dataSize));
            out.writeUInt32BE(options.previousTagSize == null ? dataSize + 11 : options.previousTagSize >>> 0, 11 + dataSize);
            return out;
        }
        function flvFile(tags, headerOptions) {
            return Buffer.concat([flvHeader(headerOptions), ...tags]);
        }
        function openPuffFlvSelectedPositions(bytes) {
            const tags = [];
            for (let off = 13; off < bytes.length;) {
                const type = bytes[off];
                const dataSize = bytes.readUIntBE(off + 1, 3);
                const payloadStart = off + 11;
                const payloadEnd = payloadStart + dataSize;
                tags.push({type, dataSize, payloadStart, payloadEnd, streamIdStart: off + 8});
                off = payloadEnd + 4;
            }
            const positions = [];
            for (const tag of tags) {
                for (let j = 0; j < 3; j++) {
                    for (let lsb = 7; lsb >= 0; lsb--) {
                        positions.push({off: tag.streamIdStart + j, lsb, field: "tag.streamId"});
                    }
                }
            }
            const mp3Parts = [];
            const mp3FileOffsets = [];
            for (const tag of tags) {
                if (tag.type !== 8 || tag.dataSize <= 1 || (bytes[tag.payloadStart] & 0xf0) !== 0x20) continue;
                for (let off = tag.payloadStart + 1; off < tag.payloadEnd; off++) {
                    mp3Parts.push(bytes[off]);
                    mp3FileOffsets.push(off);
                }
            }
            const mp3 = Buffer.from(mp3Parts);
            const bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 192, 224, 256, 320];
            const sampleRates = [44100, 48000, 32000];
            const frames = [];
            let pos = 0;
            let R = 0;
            while (pos + 4 <= mp3.length) {
                const b0 = mp3[pos], b1 = mp3[pos + 1], b2 = mp3[pos + 2], b3 = mp3[pos + 3];
                if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) break;
                const version = (b1 >>> 3) & 3;
                const layer = (b1 >>> 1) & 3;
                const protection = b1 & 1;
                if (version !== 3 || layer !== 1) break;
                const bitrate = bitrates[(b2 >>> 4) & 15];
                const sampleRate = sampleRates[(b2 >>> 2) & 3];
                const padding = (b2 >>> 1) & 1;
                if (!bitrate || sampleRate === undefined) break;
                const frameLen = Math.floor(144 * bitrate * 1000 / sampleRate) + padding;
                if (frameLen < 4 || pos + frameLen > mp3.length) break;
                const crcBytes = protection === 0 ? 2 : 0;
                const mode = (b3 >>> 6) & 3;
                const nch = mode === 3 ? 1 : 2;
                const sideLen = nch === 1 ? 17 : 32;
                const mainDataOffset = 4 + crcBytes + sideLen;
                if (mainDataOffset > frameLen) break;
                const sideStart = pos + 4 + crcBytes;
                let sideBit = 0;
                const readSide = n => {
                    let value = 0;
                    for (let q = 0; q < n; q++) {
                        const p = sideStart + (sideBit >>> 3);
                        value = (value << 1) | ((mp3[p] >>> (7 - (sideBit & 7))) & 1);
                        sideBit++;
                    }
                    return value;
                };
                const mainDataBegin = readSide(9);
                sideBit += nch === 1 ? 5 : 3;
                sideBit += nch * 4;
                let part2_3_length = 0;
                for (let gr = 0; gr < 2; gr++) {
                    for (let ch = 0; ch < nch; ch++) {
                        part2_3_length += readSide(12);
                        sideBit += 47;
                    }
                }
                const L = frameLen - mainDataOffset;
                frames.push({
                    R, L, mainStart: pos + mainDataOffset,
                    usedStart: R * 8 - mainDataBegin * 8,
                    usedEnd: R * 8 - mainDataBegin * 8 + part2_3_length
                });
                R += L;
                pos += frameLen;
            }
            const totalBits = R * 8;
            const endOwners = new Map();
            const splitPoints = [];
            const used = [];
            frames.forEach((f, owner) => {
                const a = Math.max(0, f.usedStart);
                const b = Math.min(totalBits, f.usedEnd);
                if (b > a) {
                    used.push([a, b]);
                    const existing = endOwners.get(b);
                    if (existing === undefined) endOwners.set(b, owner);
                    else if (Array.isArray(existing)) {
                        if (!existing.includes(owner)) existing.push(owner);
                    } else if (existing !== owner) endOwners.set(b, [existing, owner]);
                } else if (a > 0 && a < totalBits) {
                    splitPoints.push(a);
                }
            });
            const frameOfBit = g => {
                let lo = 0, hi = frames.length - 1;
                while (lo < hi) {
                    const mid = (lo + hi + 1) >> 1;
                    if (frames[mid].R * 8 <= g) lo = mid;
                    else hi = mid - 1;
                }
                return lo;
            };
            const isBoundaryBit = g => {
                if (g % 8 !== 0) return false;
                const byte = g / 8;
                if (byte === R) return true;
                let lo = 0, hi = frames.length - 1;
                while (lo <= hi) {
                    const mid = (lo + hi) >> 1;
                    const r = frames[mid].R;
                    if (r === byte) return true;
                    if (r < byte) lo = mid + 1;
                    else hi = mid - 1;
                }
                return false;
            };
            const hasEndOwner = (bit, owner) => {
                const existing = endOwners.get(bit);
                if (existing === undefined) return false;
                return Array.isArray(existing) ? existing.includes(owner) : existing === owner;
            };
            used.sort((a, b) => a[0] - b[0]);
            const merged = [];
            for (const [a, b] of used) {
                if (!merged.length || a > merged[merged.length - 1][1]) merged.push([a, b]);
                else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], b);
            }
            let rawGaps = [];
            let cur = 0;
            for (const [a, b] of merged) {
                if (a > cur) rawGaps.push([cur, a]);
                if (b > cur) cur = b;
            }
            if (cur < totalBits) rawGaps.push([cur, totalBits]);
            for (const x of splitPoints) {
                const next = [];
                for (const [ga, gb] of rawGaps) {
                    if (x > ga && x < gb) next.push([ga, x], [x, gb]);
                    else next.push([ga, gb]);
                }
                rawGaps = next;
            }
            const cutoff = frames.length >= 1 ? frames[frames.length - 1].R * 8 : 0;
            const gaps = [];
            for (const [ga0, gb] of rawGaps) {
                let ga = ga0;
                if (!(gb > ga) || gb > cutoff) continue;
                const gapFrame = frameOfBit(ga);
                if (gapFrame !== frameOfBit(gb - 1)) continue;
                if (ga !== 0 && gb !== totalBits && isBoundaryBit(gb) && !hasEndOwner(ga, gapFrame)) continue;
                if (isBoundaryBit(ga)) ga += 8;
                if (gb > ga) gaps.push([ga, gb]);
            }
            let frameIndex = 0;
            for (const [ga, gb] of gaps) {
                for (let g = ga; g < gb; g++) {
                    const byteIndex = Math.floor(g / 8);
                    while (frameIndex + 1 < frames.length && byteIndex >= frames[frameIndex + 1].R) frameIndex++;
                    const frameDataByte = byteIndex - frames[frameIndex].R;
                    const mp3Pos = frames[frameIndex].mainStart + frameDataByte;
                    const fileOff = mp3FileOffsets[mp3Pos];
                    if (fileOff === undefined) throw new Error("FLV selected-bit map escaped MP3 chunks at bit " + g);
                    positions.push({off: fileOff, lsb: 7 - (g & 7), field: "mp3.mainData"});
                }
            }
            return positions;
        }
        function flipOpenPuffFlvSelectedBits(bytes, count) {
            const positions = openPuffFlvSelectedPositions(bytes);
            if (positions.length < count) throw new Error("FLV fixture has fewer selected bits than " + count);
            const out = Buffer.from(bytes);
            const picked = new Set();
            const fields = new Set();
            for (let i = 0; i < count; i++) {
                const idx = Math.floor(i * positions.length / count);
                const p = positions[idx];
                out[p.off] ^= 1 << p.lsb;
                picked.add(p.off + ":" + p.lsb);
                fields.add(p.field);
            }
            return {bytes: out, flipped: picked.size, fields: [...fields]};
        }

        const flvFixtures = fixtures.filter(f => f.id.startsWith("openpuff-") && f.id.includes("-flv-"));
        check("OpenPuff has sixteen FLV fixtures (ten core and six accepted shapes)", flvFixtures.length === 16,
            JSON.stringify(flvFixtures.map(f => f.id)));
        const flvRequired = ["a", "bcd", "chain", "decoy-data", "decoy-fake", "audio-only", "aac", "f4v"];
        const flvShapesOk = ["401", "400"].every(prefix =>
            flvRequired.every(kind => flvFixtures.some(f => f.id === `openpuff-${prefix}-flv-${kind}`)) &&
            !flvFixtures.some(f => f.id === `openpuff-${prefix}-flv-video-only`));
        check("OpenPuff FLV fixtures cover both versions, core shapes and accepted shapes without fabricating video-only",
            flvShapesOk);
        const flvById = new Map(flvFixtures.map(f => [f.id, f]));
        const flvManifestOk = ["401", "400"].every(prefix => {
            const a = flvById.get(`openpuff-${prefix}-flv-a`);
            const bcd = flvById.get(`openpuff-${prefix}-flv-bcd`);
            const chain = flvById.get(`openpuff-${prefix}-flv-chain`);
            const decData = flvById.get(`openpuff-${prefix}-flv-decoy-data`);
            const decFake = flvById.get(`openpuff-${prefix}-flv-decoy-fake`);
            const audio = flvById.get(`openpuff-${prefix}-flv-audio-only`);
            const aac = flvById.get(`openpuff-${prefix}-flv-aac`);
            const f4v = flvById.get(`openpuff-${prefix}-flv-f4v`);
            return a && bcd && chain && decData && decFake && audio && aac && f4v &&
                a.mime === "video/x-flv" && bcd.mime === "video/x-flv" &&
                chain.mime === "application/zip" &&
                chain.members.join(",") === `openpuff-${prefix}-flv-chain-1.flv,openpuff-${prefix}-flv-chain-2.flv` &&
                decData.mime === "video/x-flv" && decFake.mime === "video/x-flv" &&
                audio.mime === "video/x-flv" && aac.mime === "video/x-flv" && f4v.mime === "video/x-flv" &&
                a.storedName === "openpuff-flv-note.txt" && bcd.storedName === "openpuff-flv-data.bin" &&
                chain.storedName === "openpuff-flv-chain.txt" && decData.storedName === "openpuff-flv-real.txt" &&
                decFake.storedName === "openpuff-flv-fake.txt" &&
                audio.storedName === "openpuff-flv-shape.txt" && aac.storedName === "openpuff-flv-shape.txt" &&
                f4v.storedName === "openpuff-flv-shape.txt";
        });
        check("OpenPuff FLV manifest mime types, stored names and chain member order match accepted shapes", flvManifestOk);

        const plainFlv = flvFile([
            flvTag(18, Buffer.from([2, 0, 10, 0x6f, 0x6e]), {streamId: 0}),
            flvTag(9, Buffer.from([0x17, 0, 0, 0, 0, 1, 0x64]), {streamId: 1, timestamp: 10, extendedTimestamp: 2}),
            flvTag(8, Buffer.alloc(0), {streamId: 2, timestamp: 5}),
            flvTag(0, Buffer.alloc(0), {streamId: 3}),
            flvTag(0xff, Buffer.from([1, 2, 3]), {streamId: 4, timestamp: 0xabcdef, extendedTimestamp: 0x7f}),
            flvTag(18, Buffer.alloc(0), {streamId: 4})
        ]);
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a structurally valid plain synthetic FLV",
            () => runOpFile("OpenPuff Extract", plainFlv, flvAValues("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a valid zero-tag FLV",
            () => runOpFile("OpenPuff Extract", flvHeader(), flvAValues("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a ZIP with a plain FLV entry",
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([
                {name: "notes.txt", data: Buffer.from("hello")},
                {name: "cover.flv", data: plainFlv},
                {name: "folder/", data: Buffer.alloc(0)}
            ]), flvAValues("Auto")), "generic");

        for (const [tag, opts] of [
            ["version 2", {version: 2}], ["version 255", {version: 255}],
            ["flags 0x00", {flags: 0x00}], ["flags 0x01", {flags: 0x01}],
            ["flags 0x04", {flags: 0x04}], ["flags 0x05", {flags: 0x05}],
            ["flags 0x06", {flags: 0x06}], ["flags 0x07", {flags: 0x07}],
            ["flags 0x85", {flags: 0x85}],
            ["ignored dataOffset 0", {dataOffset: 0}], ["ignored dataOffset 8", {dataOffset: 8}],
            ["ignored dataOffset 10", {dataOffset: 10}], ["ignored dataOffset 100", {dataOffset: 100}],
            ["ignored dataOffset 0xffffffff", {dataOffset: 0xffffffff}]
        ]) {
            await expectOpenPuffThrow(`OpenPuff FLV parser accepts header variant (${tag}) as structurally valid`,
                () => runOpFile("OpenPuff Extract", flvHeader(opts), flvAValues("Auto")), "generic");
        }
        for (const [tag, carrier] of [
            ["empty/zero-size tags", flvFile([flvTag(18), flvTag(9), flvTag(8)])],
            ["duplicate tags", flvFile([flvTag(9, Buffer.from([0x17, 0, 0, 0])), flvTag(9, Buffer.from([0x17, 0, 0, 0]))])],
            ["unknown and filter-bit tag types", flvFile([flvTag(0, Buffer.from([1, 2])), flvTag(0x8a, Buffer.from("codec")), flvTag(0xff)])],
            ["nonzero timestamp, extended timestamp and StreamID", flvFile([flvTag(8, Buffer.from([0xaf, 0, 0]), {timestamp: 0x123456, extendedTimestamp: 0x78, streamId: 0xabcdef})])],
            ["video-only track shape (vendor Add refused hiding; no fixture)", flvFile([flvTag(9, Buffer.from([0x17, 0, 0, 0, 0])), flvTag(9, Buffer.from([0x27, 1]))])],
            ["arbitrary codec nibble and script metadata", flvFile([flvTag(9, Buffer.from([0x14, 0xaa])), flvTag(18, Buffer.from("not AMF0"))])],
            ["AAC audio tags", flvFile([flvTag(8, Buffer.from([0xaf, 0x00, 1, 2, 3]))])]
        ]) {
            await expectOpenPuffThrow(`OpenPuff FLV parser structurally accepts tag shape: ${tag}`,
                () => runOpFile("OpenPuff Extract", carrier, flvAValues("Auto")), "generic");
        }

        const flvBase401 = fs.readFileSync(new URL("openpuff-401-flv-a.flv", fixtureDir));
        const flvBase400 = fs.readFileSync(new URL("openpuff-400-flv-a.flv", fixtureDir));
        const flvVersion0 = Buffer.from(flvBase401);
        flvVersion0[3] = 0;
        const flvPrevZero = Buffer.from(flvBase401);
        flvPrevZero.writeUInt32BE(1, 9);
        const flvHugeSize = Buffer.from(flvBase401);
        flvHugeSize.writeUIntBE(0xffffff, 14, 3);
        const flvTrailing = Buffer.concat([flvBase401, Buffer.from([0])]);
        const flvExtraHeader = Buffer.concat([flvBase401.subarray(0, 9), Buffer.from([0]), flvBase401.subarray(9)]);
        flvExtraHeader.writeUInt32BE(10, 5);
        const flvTruncatedPayload = flvFile([flvTag(18, Buffer.alloc(10))]).subarray(0, 30);
        const flvTruncatedPrev = flvFile([flvTag(18, Buffer.alloc(0)).subarray(0, 13)]);
        const flvBadPrev = flvFile([flvTag(18, Buffer.alloc(4), {previousTagSize: 14})]);
        for (const [tag, carrier, fragment] of [
            ["short 8-byte header", flvBase401.subarray(0, 8), "file shorter than 9-byte FLV header (8 bytes)."],
            ["truncated 12-byte header/PreviousTagSize0", flvBase401.subarray(0, 12), "truncated FLV header/PreviousTagSize0 (12 bytes)."],
            ["version 0", flvVersion0, "version 0 is not supported."],
            ["nonzero PreviousTagSize0", flvPrevZero, "PreviousTagSize0 at bytes 9..12 must be zero (got 1)."],
            ["truncated tag header", Buffer.concat([flvHeader(), Buffer.from([0x12, 0, 0])]), "truncated tag header at offset 13."],
            ["truncated tag payload", flvTruncatedPayload, "tag 0 data size 10 overruns file."],
            ["over-limit synthetic DataSize 0xFFFFFF", flvHugeSize, "tag 0 data size 16777215 overruns file."],
            ["truncated PreviousTagSize", flvTruncatedPrev, "truncated PreviousTagSize after tag 0."],
            ["bad PreviousTagSize", flvBadPrev, "tag 0 PreviousTagSize 14 != DataSize+11 (15)."],
            ["trailing bytes after last tag", flvTrailing, `truncated tag header at offset ${flvBase401.length}.`],
            ["extra header byte with dataOffset 10", flvExtraHeader, "Carrier 1: FLV "]
        ]) {
            await expectOpenPuffThrow(`OpenPuff rejects malformed FLV (${tag}) as a specific error`,
                () => runOpFile("OpenPuff Extract", carrier, flvAValues("Auto")), "specific", fragment);
        }
        const flv400Version0 = Buffer.from(flvBase400);
        flv400Version0[3] = 0;
        const flv400PrevZero = Buffer.from(flvBase400);
        flv400PrevZero.writeUInt32BE(7, 9);
        const flv400HugeSize = Buffer.from(flvBase400);
        flv400HugeSize.writeUIntBE(0xffffff, 14, 3);
        for (const [tag, carrier, fragment] of [
            ["short 8-byte header", flvBase400.subarray(0, 8), "file shorter than 9-byte FLV header (8 bytes)."],
            ["version 0", flv400Version0, "version 0 is not supported."],
            ["nonzero PreviousTagSize0", flv400PrevZero, "PreviousTagSize0 at bytes 9..12 must be zero (got 7)."],
            ["over-limit synthetic DataSize 0xFFFFFF", flv400HugeSize, "tag 0 data size 16777215 overruns file."]
        ]) {
            await expectOpenPuffThrow(`OpenPuff rejects malformed 4.00 FLV (${tag}) as a specific error`,
                () => runOpFile("OpenPuff Extract", carrier, flvAValues("Auto")), "specific", fragment);
        }
        await expectOpenPuffThrow("OpenPuff classifies a non-FLV signature as an invalid carrier, not FLV",
            () => runOpFile("OpenPuff Extract", Buffer.from([0x46, 0x4c, 0x58, 1, 5, 0, 0, 0, 9, 0, 0, 0, 0]), flvAValues("Auto")),
            "specific", "Carrier 1 must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.");

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            const aCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-flv-a.flv`, fixtureDir));
            const aPayload = fs.readFileSync(new URL(`openpuff-${prefix}-flv-a.payload.txt`, fixtureDir));
            const bcdCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-flv-bcd.flv`, fixtureDir));
            const chainZip = fs.readFileSync(new URL(`openpuff-${prefix}-flv-chain.zip`, fixtureDir));
            const chain1 = fs.readFileSync(new URL(`openpuff-${prefix}-flv-chain-1.flv`, fixtureDir));
            const chain2 = fs.readFileSync(new URL(`openpuff-${prefix}-flv-chain-2.flv`, fixtureDir));
            const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-flv-chain.payload.txt`, fixtureDir));
            const decoy = fs.readFileSync(new URL(`openpuff-${prefix}-flv-decoy.flv`, fixtureDir));
            const decoyReal = fs.readFileSync(new URL(`openpuff-${prefix}-flv-decoy-real.payload.txt`, fixtureDir));
            const decoyFake = fs.readFileSync(new URL(`openpuff-${prefix}-flv-decoy-fake.payload.txt`, fixtureDir));
            const shapePayload = fs.readFileSync(new URL(`openpuff-${prefix}-flv-shape.payload.txt`, fixtureDir));
            const valuesA = flvAValues(version);
            const valuesBcd = flvBcdValues(version);
            const valuesChain = flvAValues(version);

            for (const [tag, opts] of [
                ["version 2, flags 0x85, dataOffset 0", {version: 2, flags: 0x85, dataOffset: 0}],
                ["version 255, flags 0x00, dataOffset 0xffffffff", {version: 255, flags: 0x00, dataOffset: 0xffffffff}]
            ]) {
                const patched = Buffer.from(aCarrier);
                patched[3] = opts.version;
                patched[4] = opts.flags;
                patched.writeUInt32BE(opts.dataOffset, 5);
                const got = await runOpFile("OpenPuff Extract", patched, valuesA);
                bytes(`OpenPuff FLV header variant extracts (${tag}, ${version})`, got.bytes, aPayload);
                check(`OpenPuff FLV header variant stored file name (${tag}, ${version})`,
                    got.name === "openpuff-flv-note.txt", `got ${got.name}`);
            }
            const metaChanged = Buffer.from(aCarrier);
            metaChanged[13] = 0;
            metaChanged[17] ^= 0x55;
            metaChanged[20] ^= 0x33;
            metaChanged[24] ^= 0x55;
            const metaGot = await runOpFile("OpenPuff Extract", metaChanged, valuesA);
            bytes(`OpenPuff FLV ignores script type/timestamp/extended/metadata mutations (${version})`, metaGot.bytes, aPayload);
            check(`OpenPuff FLV metadata mutation stored file name (${version})`,
                metaGot.name === "openpuff-flv-note.txt", `got ${metaGot.name}`);
            const codecChanged = Buffer.from(aCarrier);
            codecChanged[307] = 0x14;
            const codecGot = await runOpFile("OpenPuff Extract", codecChanged, valuesA);
            bytes(`OpenPuff FLV ignores the video codec nibble (VP6 in H.264 cover, ${version})`, codecGot.bytes, aPayload);
            check(`OpenPuff FLV codec mutation stored file name (${version})`,
                codecGot.name === "openpuff-flv-note.txt", `got ${codecGot.name}`);

            const dataOnly = await runOpFile("OpenPuff Extract", aCarrier, [FLV_A, "", "", "Medium", version, "Data only"]);
            bytes(`openpuff-${prefix}-flv-a · Data only`, dataOnly.bytes, aPayload);
            check(`openpuff-${prefix}-flv-a · Data only stored file name`,
                dataOnly.name === "openpuff-flv-note.txt", `got ${dataOnly.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only FLV carrier`,
                () => runOpFile("OpenPuff Extract", aCarrier, [FLV_A, "", "", "Medium", version, "Decoy only"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} FLV A carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", aCarrier, [FLV_A, "", "", "Medium", other, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} FLV Medium carrier`,
                () => runOpFile("OpenPuff Extract", aCarrier, [FLV_A, "", "", "Maximum", version, "Auto"]), "generic");

            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} FLV BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, [W_A, FLV_B, FLV_C, "Maximum", version, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} FLV BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, [FLV_A, W_B, FLV_C, "Maximum", version, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} FLV BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, [FLV_A, FLV_B, W_C, "Maximum", version, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} FLV Maximum carrier`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, [FLV_A, FLV_B, FLV_C, "Medium", version, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} FLV BCD carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, [FLV_A, FLV_B, FLV_C, "Maximum", other, "Auto"]), "generic");

            const reversedFlvZip = makeOpenPuffZip([
                {name: `openpuff-${prefix}-flv-chain-2.flv`, data: chain2},
                {name: `openpuff-${prefix}-flv-chain-1.flv`, data: chain1}
            ]);
            await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} FLV chain ZIP`,
                () => runOpFile("OpenPuff Extract", reversedFlvZip, valuesChain), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a single ${version} FLV chain carrier`,
                () => runOpFile("OpenPuff Extract", chain1, valuesChain), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} FLV carrier`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, aCarrier, chain2]), valuesChain), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} FLV chain ZIP with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", chainZip, flvAValues(other)), "generic");
            const rawChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]), valuesChain);
            bytes(`openpuff-${prefix}-flv-chain · raw carrier order`, rawChain.bytes, chainPayload);
            check(`openpuff-${prefix}-flv-chain · raw stored file name`,
                rawChain.name === "openpuff-flv-chain.txt", `got ${rawChain.name}`);
            const cfopRowZip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignore me")},
                {name: "dir/", data: Buffer.alloc(0)},
                {name: `openpuff-${prefix}-flv-chain-2.flv`, data: chain2}
            ]);
            const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, cfopRowZip]), valuesChain);
            bytes(`OpenPuff CFOP row-1 FLV and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
            check(`OpenPuff CFOP FLV row-2 ZIP stored file name (${version})`,
                cfopChain.name === "openpuff-flv-chain.txt", `got ${cfopChain.name}`);
            const mixedFlvZip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignore me")},
                {name: `openpuff-${prefix}-flv-chain-1.flv`, data: chain1},
                {name: "dir/", data: Buffer.alloc(0)},
                {name: `openpuff-${prefix}-flv-chain-2.flv`, data: chain2}
            ]);
            const mixedFlvResult = await runOpFile("OpenPuff Extract", mixedFlvZip, valuesChain);
            bytes(`OpenPuff ZIP skips non-FLV entries and folders in entry order (${version})`, mixedFlvResult.bytes, chainPayload);
            check(`OpenPuff FLV ZIP order stored file name (${version})`,
                mixedFlvResult.name === "openpuff-flv-chain.txt", `got ${mixedFlvResult.name}`);
            const renamedFlvZip = makeOpenPuffZip([
                {name: "renamed-1.mp4", data: chain1},
                {name: "renamed-2.jpg", data: chain2}
            ]);
            const renamedFlvResult = await runOpFile("OpenPuff Extract", renamedFlvZip, valuesChain);
            bytes(`OpenPuff ${version} ZIP content detection ignores .mp4/.jpg names for FLV chain`, renamedFlvResult.bytes, chainPayload);
            check(`OpenPuff ${version} renamed FLV chain stored file name`,
                renamedFlvResult.name === "openpuff-flv-chain.txt", `got ${renamedFlvResult.name}`);
            const renamedSingleZip = makeOpenPuffZip([{name: "carrier.png", data: aCarrier}]);
            const renamedSingle = await runOpFile("OpenPuff Extract", renamedSingleZip, valuesA);
            bytes(`OpenPuff ${version} ZIP keeps FLV content on the FLV path under a .png name`, renamedSingle.bytes, aPayload);
            check(`OpenPuff ${version} renamed FLV single carrier stored file name`,
                renamedSingle.name === "openpuff-flv-note.txt", `got ${renamedSingle.name}`);

            const realAuto = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Auto"]);
            bytes(`openpuff-${prefix}-flv-decoy-data · Auto`, realAuto.bytes, decoyReal);
            check(`openpuff-${prefix}-flv-decoy-data · Auto stored file name`,
                realAuto.name === "openpuff-flv-real.txt", `got ${realAuto.name}`);
            const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Data only"]);
            bytes(`openpuff-${prefix}-flv-decoy-data · Data only`, realDataOnly.bytes, decoyReal);
            check(`openpuff-${prefix}-flv-decoy-data · Data only stored file name`,
                realDataOnly.name === "openpuff-flv-real.txt", `got ${realDataOnly.name}`);
            await expectOpenPuffThrow(`openpuff-${prefix}-flv-decoy-data · Decoy only fails generic`,
                () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Decoy only"]), "generic");
            const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Auto"]);
            bytes(`openpuff-${prefix}-flv-decoy-fake · Auto`, fakeAuto.bytes, decoyFake);
            check(`openpuff-${prefix}-flv-decoy-fake · Auto stored file name`,
                fakeAuto.name === "openpuff-flv-fake.txt", `got ${fakeAuto.name}`);
            const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Decoy only"]);
            bytes(`openpuff-${prefix}-flv-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, decoyFake);
            check(`openpuff-${prefix}-flv-decoy-fake · Decoy only stored file name`,
                fakeDecoyOnly.name === "openpuff-flv-fake.txt", `got ${fakeDecoyOnly.name}`);
            await expectOpenPuffThrow(`openpuff-${prefix}-flv-decoy-fake · Data only fails generic`,
                () => runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Data only"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} FLV decoy with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", other, "Auto"]), "generic");

            for (const [shape, ext, wrongLevel] of [
                ["audio-only", "flv", "Maximum"], ["aac", "flv", "Medium"], ["f4v", "f4v", "Maximum"]
            ]) {
                const carrier = fs.readFileSync(new URL(`openpuff-${prefix}-flv-${shape}.${ext}`, fixtureDir));
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} FLV ${shape} shape with wrong bit level ${wrongLevel}`,
                    () => runOpFile("OpenPuff Extract", carrier, [FLV_A, "", "", wrongLevel, version, "Auto"]), "generic");
            }
            const f4vCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-flv-f4v.f4v`, fixtureDir));
            const f4vAsMp4Zip = makeOpenPuffZip([{name: "renamed.mp4", data: f4vCarrier}]);
            const f4vAsMp4 = await runOpFile("OpenPuff Extract", f4vAsMp4Zip, valuesA);
            bytes(`OpenPuff ${version} FLV content named .mp4 in a ZIP still uses the FLV path`, f4vAsMp4.bytes, shapePayload);
            check(`OpenPuff ${version} renamed .f4v content stored file name`,
                f4vAsMp4.name === "openpuff-flv-shape.txt", `got ${f4vAsMp4.name}`);
            const isoF4v = makeOpenPuffPlainMp4("f4v");
            await expectOpenPuffThrow(`OpenPuff treats genuine ISO BMFF f4v brand content as MP4, not FLV (${version})`,
                () => runOpFile("OpenPuff Extract", isoF4v, valuesA), "generic");
            await expectOpenPuffThrow(`OpenPuff ZIP routes ISO BMFF f4v content named .flv through the MP4 path (${version})`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "cover.flv", data: isoF4v}]), valuesA), "generic");

            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} FLV carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.flv", data: aCarrier, flags: 1}]), valuesA),
                "specific", "secret.flv");
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} FLV carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.flv", data: aCarrier, method: 12}]), valuesA),
                "specific", "weird.flv");
            const seventeenFlv = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.flv`, data: plainFlv}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} FLV carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenFlv), valuesA),
                "specific", "too many carriers");

            const selectedPositions = openPuffFlvSelectedPositions(aCarrier);
            check(`OpenPuff ${version} FLV A selected-bit map has 90001 StreamID and MP3-gap bits`,
                selectedPositions.length === 90001 &&
                selectedPositions.some(p => p.field === "tag.streamId") &&
                selectedPositions.some(p => p.field === "mp3.mainData") &&
                selectedPositions.length % 13 === 2,
                JSON.stringify({length: selectedPositions.length}));
            const damagedFlv = flipOpenPuffFlvSelectedBits(aCarrier, 512);
            check(`OpenPuff damaged-carrier test FLV flips 512 selected bits (${version})`,
                damagedFlv.flipped === 512 && damagedFlv.fields.includes("tag.streamId") && damagedFlv.fields.includes("mp3.mainData"),
                JSON.stringify({flipped: damagedFlv.flipped, fields: damagedFlv.fields}));
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} FLV carrier with flipped selected StreamID/MP3-gap bits`,
                () => runOpFile("OpenPuff Extract", damagedFlv.bytes, valuesA), "generic");
            const trailingFlv = Buffer.from(aCarrier);
            for (const p of selectedPositions.slice(-2)) trailingFlv[p.off] ^= 1 << p.lsb;
            const trailingGot = await runOpFile("OpenPuff Extract", trailingFlv, valuesA);
            bytes(`OpenPuff ${version} FLV ignores the trailing S%13 selected bits`, trailingGot.bytes, aPayload);
            check(`OpenPuff ${version} FLV trailing-bit stored file name`,
                trailingGot.name === "openpuff-flv-note.txt", `got ${trailingGot.name}`);

            for (const kind of ["png", "bmp"]) {
                const first = fs.readFileSync(new URL(`openpuff-${prefix}-flv-mixed-${kind}-1.${kind}`, fixtureDir));
                const second = fs.readFileSync(new URL(`openpuff-${prefix}-flv-mixed-${kind}-2.flv`, fixtureDir));
                const expected = fs.readFileSync(new URL(`openpuff-${prefix}-flv-mixed-${kind}.payload.txt`, fixtureDir));
                for (const selected of [version, "Auto"]) {
                    const mixed = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]),
                        [FLV_A, "", "", "Medium", selected, "Auto"]);
                    bytes(`OpenPuff mixed ${kind.toUpperCase()}/FLV CFOP chain (${version}, ${selected})`, mixed.bytes, expected);
                    check(`OpenPuff mixed ${kind.toUpperCase()}/FLV CFOP chain stored file name (${version}, ${selected})`,
                        mixed.name === `openpuff-flv-mixed-${kind}.txt`, `got ${mixed.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${kind.toUpperCase()}/FLV CFOP chain (${version})`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]), valuesA), "generic");
            }
        }
    // MP3 vendor fixtures, negatives, structural failures and ZIP/CFOP handling.
    {
        const MP3_A = "OpenPuff-Mp3-Alpha-94";
        const MP3_B = "Quartz$Harbor-58";
        const MP3_C = "Jade#Lantern-41";
        const mp3AValues = version => [MP3_A, "", "", "Medium", version, "Auto"];
        const mp3BcdValues = version => [MP3_A, MP3_B, MP3_C, "Maximum", version, "Auto"];

        const mp3Bitrates1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
        const mp3Bitrates2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
        const mp3SampleRates = [
            [11025, 12000, 8000],
            null,
            [22050, 24000, 16000],
            [44100, 48000, 32000]
        ];
        function openPuffMp3FrameHeaderAt(bytes, pos, requireProtection = true) {
            if (pos < 0 || pos + 4 > bytes.length) return null;
            const b0 = bytes[pos], b1 = bytes[pos + 1], b2 = bytes[pos + 2], b3 = bytes[pos + 3];
            if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
            const version = (b1 >>> 3) & 3;
            const layer = (b1 >>> 1) & 3;
            const protection = b1 & 1;
            if (version === 1 || layer !== 1) return null;
            if (requireProtection && protection !== 1) return null;
            const bitrateIndex = (b2 >>> 4) & 15;
            const sampleIndex = (b2 >>> 2) & 3;
            if (bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) return null;
            const sampleRate = mp3SampleRates[version][sampleIndex];
            const bitrate = (version === 3 ? mp3Bitrates1 : mp3Bitrates2)[bitrateIndex];
            if (!sampleRate || !bitrate) return null;
            const padding = (b2 >>> 1) & 1;
            const frameLen = Math.floor((version === 3 ? 144 : 72) * bitrate * 1000 / sampleRate) + padding;
            if (frameLen < 4) return null;
            const mode = (b3 >>> 6) & 3;
            const sideLen = version === 3 ? (mode === 3 ? 17 : 32) : (mode === 3 ? 9 : 17);
            const mainDataOffset = 4 + sideLen;
            if (mainDataOffset > frameLen) return null;
            return {version, layer, protection, mode, sampleRate, bitrate, padding, frameLen, sideLen, mainDataOffset};
        }
        // Step 2 selected-bit map: optional leading ID3v2 tags, bounded sync scan,
        // MPEG1/2/2.5 frames/side info, merged used intervals, last-frame cutoff,
        // whole-frame-only cross-boundary gaps and the global 0..7 bit skip.
        function openPuffMp3SelectedPositions(bytes) {
            let pos = 0;
            while (pos + 3 <= bytes.length && bytes[pos] === 0x49 && bytes[pos + 1] === 0x44 && bytes[pos + 2] === 0x33) {
                if (pos + 10 > bytes.length) throw new Error("MP3 fixture has a truncated ID3v2 header");
                const ver = bytes[pos + 3];
                const flags = bytes[pos + 5];
                const size = ((bytes[pos + 6] & 0x7f) << 21) | ((bytes[pos + 7] & 0x7f) << 14) |
                    ((bytes[pos + 8] & 0x7f) << 7) | (bytes[pos + 9] & 0x7f);
                const footer = ver === 4 && (flags & 0x10) ? 10 : 0;
                pos += 10 + size + footer;
                if (pos > bytes.length) throw new Error("MP3 fixture ID3v2 size overruns file");
            }
            let framePos = -1;
            for (let i = pos; i + 4 <= bytes.length && i < pos + 256; i++) {
                const h = openPuffMp3FrameHeaderAt(bytes, i, true);
                if (h && i + h.frameLen <= bytes.length) { framePos = i; break; }
            }
            if (framePos < 0) throw new Error("MP3 fixture has no complete Layer III frame");
            const frames = [];
            let R = 0;
            let firstVersion = -1;
            let firstSideLen = -1;
            while (framePos + 4 <= bytes.length) {
                const h = openPuffMp3FrameHeaderAt(bytes, framePos, true);
                if (!h) break;
                if (framePos + h.frameLen > bytes.length) break;
                if (firstVersion < 0) { firstVersion = h.version; firstSideLen = h.sideLen; }
                else if (h.version !== firstVersion || h.sideLen !== firstSideLen) {
                    throw new Error("MP3 fixture changes version or channel layout");
                }
                const sideStart = framePos + 4;
                let sideBit = 0;
                const readSide = n => {
                    let value = 0;
                    for (let q = 0; q < n; q++) {
                        const sv = bytes[sideStart + (sideBit >>> 3)];
                        value = (value << 1) | ((sv >>> (7 - (sideBit & 7))) & 1);
                        sideBit++;
                    }
                    return value;
                };
                const nch = h.mode === 3 ? 1 : 2;
                const lsf = h.version !== 3;
                const mdb = readSide(lsf ? 8 : 9);
                let sum = 0;
                if (lsf) {
                    sideBit += nch === 1 ? 1 : 2;
                    for (let ch = 0; ch < nch; ch++) { sum += readSide(12); sideBit += 51; }
                } else {
                    sideBit += nch === 1 ? 5 : 3;
                    sideBit += nch * 4;
                    for (let gr = 0; gr < 2; gr++) {
                        for (let ch = 0; ch < nch; ch++) { sum += readSide(12); sideBit += 47; }
                    }
                }
                const L = h.frameLen - h.mainDataOffset;
                frames.push({R, L, mainStart: framePos + h.mainDataOffset, mdb, sum});
                R += L;
                framePos += h.frameLen;
            }
            if (!frames.length) throw new Error("MP3 fixture has zero frames");
            const totalBits = R * 8;
            const used = frames
                .map(f => [Math.max(0, f.R * 8 - f.mdb * 8), Math.min(totalBits, f.R * 8 - f.mdb * 8 + f.sum)])
                .filter(([a, b]) => b > a)
                .sort((a, b) => a[0] - b[0]);
            const merged = [];
            for (const [a, b] of used) {
                if (!merged.length || a > merged[merged.length - 1][1]) merged.push([a, b]);
                else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], b);
            }
            const frameIndexForByte = byte => {
                let lo = 0, hi = frames.length;
                while (lo + 1 < hi) {
                    const mid = (lo + hi) >> 1;
                    if (frames[mid].R <= byte) lo = mid;
                    else hi = mid;
                }
                return lo;
            };
            const cutoff1 = frames[frames.length - 1].R * 8;
            const gaps = [];
            const consider = (ga, gb) => {
                if (gb <= ga || gb > cutoff1) return;
                const f0idx = frameIndexForByte(ga >>> 3);
                const fEndIdx = frameIndexForByte(gb >>> 3);
                const f0 = frames[f0idx];
                const wholeFrameUnused = ga === f0.R * 8 && gb === (f0.R + f0.L) * 8;
                if (f0idx !== fEndIdx && !wholeFrameUnused) return;
                if (ga < 8) ga = Math.min(8, gb);
                if (ga < gb) gaps.push([ga, gb]);
            };
            let cur = 0;
            for (const [a, b] of merged) {
                if (a > cur) consider(cur, a);
                if (b > cur) cur = b;
            }
            if (cur < totalBits) consider(cur, totalBits);
            const positions = [];
            let frameIndex = 0;
            for (const [ga, gb] of gaps) {
                for (let g = ga; g < gb; g++) {
                    const byteIndex = g >>> 3;
                    while (frameIndex + 1 < frames.length && byteIndex >= frames[frameIndex + 1].R) frameIndex++;
                    const f = frames[frameIndex];
                    positions.push({off: f.mainStart + (byteIndex - f.R), lsb: 7 - (g & 7)});
                }
            }
            return positions;
        }
        function flipOpenPuffMp3SelectedBits(bytes, count) {
            const positions = openPuffMp3SelectedPositions(bytes);
            if (positions.length < count) throw new Error("MP3 fixture has fewer selected bits than " + count);
            const out = Buffer.from(bytes);
            const picked = new Set();
            for (let i = 0; i < count; i++) {
                const p = positions[Math.floor(i * positions.length / count)];
                out[p.off] ^= 1 << p.lsb;
                picked.add(p.off + ":" + p.lsb);
            }
            return {bytes: out, flipped: picked.size};
        }
        function writeMp3SideBits(frame, sideStart, bitPos, n, value) {
            for (let i = 0; i < n; i++) {
                if ((value >>> (n - 1 - i)) & 1) {
                    const p = bitPos + i;
                    frame[sideStart + (p >> 3)] |= 1 << (7 - (p & 7));
                }
            }
        }
        function makePlainMp3() {
            const frameLen = 417;
            const build = (mdb, part2) => {
                const b = Buffer.alloc(frameLen);
                b[0] = 0xff; b[1] = 0xfb; b[2] = 0x90; b[3] = 0x04;
                writeMp3SideBits(b, 4, 0, 9, mdb);
                writeMp3SideBits(b, 4, 20, 12, part2);
                return b;
            };
            // Frame 0 uses [0,100); frame 1 uses [2000,3000), leaving a kept in-frame
            // gap [8,2000) and no embedded header (generic, not structural).
            return Buffer.concat([build(0, 100), build(131, 1000)]);
        }
        const emptyId3 = Buffer.from("ID3\x03\x00\x00\x00\x00\x00\x00", "latin1");
        const withId3 = payload => Buffer.concat([emptyId3, payload]);

        const mp3Fixtures = fixtures.filter(f => f.id.startsWith("openpuff-") && f.id.includes("-mp3-"));
        check("OpenPuff has twenty-eight MP3 fixtures (ten core and eighteen accepted shapes)", mp3Fixtures.length === 28,
            JSON.stringify(mp3Fixtures.map(f => f.id)));
        const mp3CoreKinds = ["a", "bcd", "chain", "decoy-data", "decoy-fake"];
        const mp3ShapeKinds = ["joint", "dual", "mono", "vbr", "mpeg2", "mpeg25", "id3v1", "id3v2", "id3both"];
        const mp3ShapesOk = ["401", "400"].every(prefix =>
            mp3CoreKinds.every(kind => mp3Fixtures.some(f => f.id === `openpuff-${prefix}-mp3-${kind}`)) &&
            mp3ShapeKinds.every(shape => mp3Fixtures.some(f => f.id === `openpuff-${prefix}-mp3-${shape}`)) &&
            !mp3Fixtures.some(f => f.id === `openpuff-${prefix}-mp3-crc`));
        check("OpenPuff MP3 fixtures cover both versions, core shapes and nine accepted shapes without fabricating CRC",
            mp3ShapesOk);
        const mp3ById = new Map(mp3Fixtures.map(f => [f.id, f]));
        const mp3ManifestOk = ["401", "400"].every(prefix => {
            const a = mp3ById.get(`openpuff-${prefix}-mp3-a`);
            const bcd = mp3ById.get(`openpuff-${prefix}-mp3-bcd`);
            const chain = mp3ById.get(`openpuff-${prefix}-mp3-chain`);
            const decData = mp3ById.get(`openpuff-${prefix}-mp3-decoy-data`);
            const decFake = mp3ById.get(`openpuff-${prefix}-mp3-decoy-fake`);
            const mp3Shapes = mp3ShapeKinds.map(kind => mp3ById.get(`openpuff-${prefix}-mp3-${kind}`));
            const version = prefix === "401" ? "4.01" : "4.00";
            return a && bcd && chain && decData && decFake && mp3Shapes.every(Boolean) &&
                a.mime === "audio/mpeg" && bcd.mime === "audio/mpeg" && chain.mime === "application/zip" &&
                decData.mime === "audio/mpeg" && decFake.mime === "audio/mpeg" &&
                chain.members.join(",") === `openpuff-${prefix}-mp3-chain-1.mp3,openpuff-${prefix}-mp3-chain-2.mp3` &&
                a.storedName === "openpuff-mp3-note.txt" && bcd.storedName === "openpuff-mp3-data.bin" &&
                chain.storedName === "openpuff-mp3-chain.txt" && decData.storedName === "openpuff-mp3-real.txt" &&
                decFake.storedName === "openpuff-mp3-fake.txt" &&
                mp3Shapes.every(shape => shape.mime === "audio/mpeg" && shape.storedName === "openpuff-mp3-shape.txt") &&
                [a, bcd, chain, decData, decFake, ...mp3Shapes].every(f => f.values[4] === version && f.values[5] === "Auto");
        });
        check("OpenPuff MP3 manifest mime types, stored names and chain member order match accepted shapes", mp3ManifestOk);

        // Plain and malformed synthetic MP3 inputs (never committed as cover files).
        const plainMp3 = makePlainMp3();
        const plainMp3Positions = openPuffMp3SelectedPositions(plainMp3);
        check("OpenPuff synthetic plain MP3 has the predicted in-frame gap bits", plainMp3Positions.length === 1900,
            String(plainMp3Positions.length));
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a structurally valid plain synthetic MP3",
            () => runOpFile("OpenPuff Extract", plainMp3, mp3AValues("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a plain MP3 with 45 bytes of leading garbage",
            () => runOpFile("OpenPuff Extract", Buffer.concat([Buffer.alloc(45, 0x55), plainMp3]), mp3AValues("Auto")), "generic");
        const xingPlain = Buffer.from(plainMp3);
        xingPlain.write("Xing", 36, "latin1");
        xingPlain.writeUInt32BE(0xffffffff, 40);
        const vbriPlain = Buffer.from(plainMp3);
        vbriPlain.write("VBRI", 36, "latin1");
        for (const [tag, carrier] of [["Xing with implausible fields", xingPlain], ["VBRI frame", vbriPlain], ["Xing-only plain frame", xingPlain]]) {
            await expectOpenPuffThrow(`OpenPuff treats an MP3 ${tag} as valid plain content (generic)`,
                () => runOpFile("OpenPuff Extract", carrier, mp3AValues("Auto")), "generic");
        }
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a ZIP with a plain MP3 entry",
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([
                {name: "notes.txt", data: Buffer.from("hello")},
                {name: "cover.mp3", data: plainMp3},
                {name: "folder/", data: Buffer.alloc(0)}
            ]), mp3AValues("Auto")), "generic");
        const crcOnly = Buffer.alloc(420);
        crcOnly[0] = 0xff; crcOnly[1] = 0xfa; crcOnly[2] = 0x90; crcOnly[3] = 0x04;
        await expectOpenPuffThrow("OpenPuff rejects a protection-bit-0 CRC MP3 frame as a specific MP3 error",
            () => runOpFile("OpenPuff Extract", crcOnly, mp3AValues("Auto")), "specific", "Carrier 1: MP3 ");
        const adts = Buffer.from([0xff, 0xf1, 0x50, 0x80, 0x02, 0x1f, 0xfc, 0x21, 0x10, 0x04, 0x60, 0x8c, 0x1c]);
        const invalidCarrierMsg = "Carrier 1 must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.";
        await expectOpenPuffThrow("OpenPuff classifies ADTS/AAC bytes as a non-carrier, not MP3",
            () => runOpFile("OpenPuff Extract", adts, mp3AValues("Auto")), "specific", invalidCarrierMsg);
        await expectOpenPuffThrow("OpenPuff classifies ADTS/AAC bytes named .mp3 in a ZIP as non-carrier content",
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "audio.mp3", data: adts}]), mp3AValues("Auto")),
            "specific", "no MP3 entries");
        await expectOpenPuffThrow("OpenPuff classifies ID3v1-only content as a non-carrier, not MP3",
            () => runOpFile("OpenPuff Extract", Buffer.concat([Buffer.from("TAG", "latin1"), Buffer.alloc(125, 0x41)]), mp3AValues("Auto")),
            "specific", invalidCarrierMsg);
        await expectOpenPuffThrow("OpenPuff rejects a short ID3v2 header as a specific MP3 error",
            () => runOpFile("OpenPuff Extract", Buffer.from("ID3\x03\x00", "latin1"), mp3AValues("Auto")),
            "specific", "Carrier 1: MP3 truncated ID3v2 header");
        await expectOpenPuffThrow("OpenPuff rejects an unsupported ID3v2 version as a specific MP3 error",
            () => runOpFile("OpenPuff Extract", Buffer.from("ID3\x05\x00\x00\x00\x00\x00\x00", "latin1"), mp3AValues("Auto")),
            "specific", "Carrier 1: MP3 unsupported ID3v2 version 5");
        await expectOpenPuffThrow("OpenPuff rejects a truncated ID3v2 body/declared size past EOF as a specific MP3 error",
            () => runOpFile("OpenPuff Extract", Buffer.concat([Buffer.from("ID3\x03\x00\x00\x00\x00\x04\x00", "latin1"), Buffer.alloc(100)]), mp3AValues("Auto")),
            "specific", "Carrier 1: MP3 ID3v2 tag at offset 0 declares");
        await expectOpenPuffThrow("OpenPuff rejects an ID3v2-only file as a specific MP3 error",
            () => runOpFile("OpenPuff Extract", emptyId3, mp3AValues("Auto")),
            "specific", "Carrier 1: MP3 no valid MPEG Layer III frame header found");
        const manyId3 = Buffer.alloc(65537 * 10);
        for (let i = 0; i < 65537; i++) manyId3.set(emptyId3, i * 10);
        await expectOpenPuffThrow("OpenPuff rejects over-limit synthetic MP3 with too many ID3v2 tags as a specific error",
            () => runOpFile("OpenPuff Extract", manyId3, mp3AValues("Auto")),
            "specific", "Carrier 1: MP3 has too many ID3v2 tags (local limit 65536).");

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            const aCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-a.mp3`, fixtureDir));
            const aPayload = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-a.payload.txt`, fixtureDir));
            const bcdCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-bcd.mp3`, fixtureDir));
            const chainZip = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-chain.zip`, fixtureDir));
            const chain1 = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-chain-1.mp3`, fixtureDir));
            const chain2 = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-chain-2.mp3`, fixtureDir));
            const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-chain.payload.txt`, fixtureDir));
            const decoy = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-decoy.mp3`, fixtureDir));
            const decoyReal = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-decoy-real.payload.txt`, fixtureDir));
            const decoyFake = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-decoy-fake.payload.txt`, fixtureDir));
            const shapePayload = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-shape.payload.txt`, fixtureDir));
            const valuesA = mp3AValues(version);
            const valuesBcd = mp3BcdValues(version);

            const dataOnly = await runOpFile("OpenPuff Extract", aCarrier, [MP3_A, "", "", "Medium", version, "Data only"]);
            bytes(`openpuff-${prefix}-mp3-a · Data only`, dataOnly.bytes, aPayload);
            check(`openpuff-${prefix}-mp3-a · Data only stored file name`,
                dataOnly.name === "openpuff-mp3-note.txt", `got ${dataOnly.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only MP3 carrier`,
                () => runOpFile("OpenPuff Extract", aCarrier, [MP3_A, "", "", "Medium", version, "Decoy only"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} MP3 A carrier`,
                () => runOpFile("OpenPuff Extract", aCarrier, [W_A, "", "", "Medium", version, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MP3 A carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", aCarrier, [MP3_A, "", "", "Medium", other, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} MP3 Medium carrier`,
                () => runOpFile("OpenPuff Extract", aCarrier, [MP3_A, "", "", "Maximum", version, "Auto"]), "generic");

            const trailingA = Buffer.concat([aCarrier, Buffer.from("TAGshorttrailing-garbage", "latin1")]);
            const trailingGot = await runOpFile("OpenPuff Extract", trailingA, valuesA);
            bytes(`OpenPuff ${version} MP3 ignores a short ID3v1-shaped trailing tag and garbage`, trailingGot.bytes, aPayload);
            check(`OpenPuff ${version} MP3 trailing ID3v1-shaped bytes stored file name`,
                trailingGot.name === "openpuff-mp3-note.txt", `got ${trailingGot.name}`);

            for (const [tag, fn] of [
                ["wrong A password", [W_A, "", "", "Medium"]],
                ["wrong B password", [MP3_A, W_B, MP3_C, "Maximum"]],
                ["wrong C password", [MP3_A, MP3_B, W_C, "Maximum"]],
                ["wrong bit level Medium on Maximum carrier", [MP3_A, MP3_B, MP3_C, "Medium"]]
            ]) {
                await expectOpenPuffThrow(`OpenPuff rejects ${tag} on the ${version} MP3 BCD carrier`,
                    () => runOpFile("OpenPuff Extract", bcdCarrier, [...fn, version, "Auto"]), "generic");
            }
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MP3 BCD carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, [MP3_A, MP3_B, MP3_C, "Maximum", other, "Auto"]), "generic");

            const reversedMp3Zip = makeOpenPuffZip([
                {name: `openpuff-${prefix}-mp3-chain-2.mp3`, data: chain2},
                {name: `openpuff-${prefix}-mp3-chain-1.mp3`, data: chain1}
            ]);
            await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} MP3 chain ZIP`,
                () => runOpFile("OpenPuff Extract", reversedMp3Zip, valuesA), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a single ${version} MP3 chain carrier`,
                () => runOpFile("OpenPuff Extract", chain1, valuesA), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} MP3 carrier`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, aCarrier, chain2]), valuesA), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MP3 chain ZIP with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", chainZip, mp3AValues(other)), "generic");
            const rawChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]), valuesA);
            bytes(`openpuff-${prefix}-mp3-chain · raw carrier order`, rawChain.bytes, chainPayload);
            check(`openpuff-${prefix}-mp3-chain · raw stored file name`,
                rawChain.name === "openpuff-mp3-chain.txt", `got ${rawChain.name}`);
            const mp3RowZip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignore me")},
                {name: "dir/", data: Buffer.alloc(0)},
                {name: `openpuff-${prefix}-mp3-chain-2.mp3`, data: chain2}
            ]);
            const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, mp3RowZip]), valuesA);
            bytes(`OpenPuff CFOP row-1 MP3 and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
            check(`OpenPuff CFOP MP3 row-2 ZIP stored file name (${version})`,
                cfopChain.name === "openpuff-mp3-chain.txt", `got ${cfopChain.name}`);
            const mixedMp3Zip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignore me")},
                {name: `openpuff-${prefix}-mp3-chain-1.mp3`, data: chain1},
                {name: "dir/", data: Buffer.alloc(0)},
                {name: `openpuff-${prefix}-mp3-chain-2.mp3`, data: chain2}
            ]);
            const mixedMp3Result = await runOpFile("OpenPuff Extract", mixedMp3Zip, valuesA);
            bytes(`OpenPuff ZIP skips non-MP3 entries and folders in entry order (${version})`, mixedMp3Result.bytes, chainPayload);
            check(`OpenPuff MP3 ZIP order stored file name (${version})`,
                mixedMp3Result.name === "openpuff-mp3-chain.txt", `got ${mixedMp3Result.name}`);

            const realAuto = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Auto"]);
            bytes(`openpuff-${prefix}-mp3-decoy-data · Auto`, realAuto.bytes, decoyReal);
            check(`openpuff-${prefix}-mp3-decoy-data · Auto stored file name`,
                realAuto.name === "openpuff-mp3-real.txt", `got ${realAuto.name}`);
            const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Data only"]);
            bytes(`openpuff-${prefix}-mp3-decoy-data · Data only`, realDataOnly.bytes, decoyReal);
            check(`openpuff-${prefix}-mp3-decoy-data · Data only stored file name`,
                realDataOnly.name === "openpuff-mp3-real.txt", `got ${realDataOnly.name}`);
            await expectOpenPuffThrow(`openpuff-${prefix}-mp3-decoy-data · Decoy only fails generic`,
                () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Decoy only"]), "generic");
            const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Auto"]);
            bytes(`openpuff-${prefix}-mp3-decoy-fake · Auto`, fakeAuto.bytes, decoyFake);
            check(`openpuff-${prefix}-mp3-decoy-fake · Auto stored file name`,
                fakeAuto.name === "openpuff-mp3-fake.txt", `got ${fakeAuto.name}`);
            const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Decoy only"]);
            bytes(`openpuff-${prefix}-mp3-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, decoyFake);
            check(`openpuff-${prefix}-mp3-decoy-fake · Decoy only stored file name`,
                fakeDecoyOnly.name === "openpuff-mp3-fake.txt", `got ${fakeDecoyOnly.name}`);
            await expectOpenPuffThrow(`openpuff-${prefix}-mp3-decoy-fake · Data only fails generic`,
                () => runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Data only"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MP3 decoy with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", other, "Auto"]), "generic");

            for (const shape of mp3ShapeKinds) {
                const carrier = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-${shape}.mp3`, fixtureDir));
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", carrier, [MP3_A, "", "", "Medium", selected, "Auto"]);
                    bytes(`OpenPuff MP3 shape ${shape} (${version}, ${selected})`, got.bytes, shapePayload);
                    check(`OpenPuff MP3 shape ${shape} stored file name (${version}, ${selected})`,
                        got.name === "openpuff-mp3-shape.txt", `got ${got.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} MP3 ${shape} shape with a wrong password`,
                    () => runOpFile("OpenPuff Extract", carrier, [W_A, "", "", "Medium", version, "Auto"]), "generic");
            }
            const vbrCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-vbr.mp3`, fixtureDir));
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MP3 VBR shape with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", vbrCarrier, [MP3_A, "", "", "Medium", other, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MP3 VBR shape with wrong bit level Maximum`,
                () => runOpFile("OpenPuff Extract", vbrCarrier, [MP3_A, "", "", "Maximum", version, "Auto"]), "generic");

            for (const ext of ["wav", "aiff", "flv", "png", "jpg"]) {
                const renamedZip = makeOpenPuffZip([{name: `renamed.${ext}`, data: aCarrier}]);
                const renamed = await runOpFile("OpenPuff Extract", renamedZip, valuesA);
                bytes(`OpenPuff ${version} ZIP content detection ignores .${ext} name for MP3 carrier`, renamed.bytes, aPayload);
                check(`OpenPuff ${version} renamed .${ext} MP3 carrier stored file name`,
                    renamed.name === "openpuff-mp3-note.txt", `got ${renamed.name}`);
            }
            const flvNamedMp3 = fs.readFileSync(new URL(`openpuff-${prefix}-flv-a.flv`, fixtureDir));
            const flvNamedMp3Payload = fs.readFileSync(new URL(`openpuff-${prefix}-flv-a.payload.txt`, fixtureDir));
            const renamedFlv = await runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "cover.mp3", data: flvNamedMp3}]),
                ["OpenPuff-Flv-Alpha-93", "", "", "Medium", version, "Auto"]);
            bytes(`OpenPuff ${version} FLV content named .mp3 in a ZIP stays on the FLV path`, renamedFlv.bytes, flvNamedMp3Payload);
            check(`OpenPuff ${version} FLV content named .mp3 stored file name`,
                renamedFlv.name === "openpuff-flv-note.txt", `got ${renamedFlv.name}`);
            const pngNamedMp3 = await runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "image.mp3", data: plainPng}]),
                valuesA).then(() => null, err => err);
            check(`OpenPuff ${version} plain PNG content named .mp3 is not misclassified as MP3`,
                pngNamedMp3 && String(pngNamedMp3.message) === GENERIC, pngNamedMp3 && pngNamedMp3.message);

            const positions = openPuffMp3SelectedPositions(aCarrier);
            check(`OpenPuff ${version} MP3 A selected-bit map has 117562 main-data gap bits and S%13=3`,
                positions.length === 117562 && positions.length % 13 === 3 &&
                positions.every(p => p.off >= 36 && p.off < aCarrier.length),
                JSON.stringify({length: positions.length}));
            const damagedMp3 = flipOpenPuffMp3SelectedBits(aCarrier, 512);
            check(`OpenPuff damaged-carrier test MP3 flips 512 selected bits (${version})`,
                damagedMp3.flipped === 512, String(damagedMp3.flipped));
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MP3 carrier with flipped selected gap bits`,
                () => runOpFile("OpenPuff Extract", damagedMp3.bytes, valuesA), "generic");
            const trailingMp3 = Buffer.from(aCarrier);
            for (const p of positions.slice(-3)) trailingMp3[p.off] ^= 1 << p.lsb;
            const trailingMp3Got = await runOpFile("OpenPuff Extract", trailingMp3, valuesA);
            bytes(`OpenPuff ${version} MP3 ignores the trailing S%13 selected bits`, trailingMp3Got.bytes, aPayload);
            check(`OpenPuff ${version} MP3 trailing-bit stored file name`,
                trailingMp3Got.name === "openpuff-mp3-note.txt", `got ${trailingMp3Got.name}`);

            // Structural MP3 failures and recovered unsupported shapes.
            const short900 = Buffer.from(aCarrier.subarray(0, 900));
            const mutateFirst = fn => { const b = Buffer.from(short900); fn(b); return b; };
            for (const [tag, carrier, fragment] of [
                ["truncated 50-byte carrier", aCarrier.subarray(0, 50), "Carrier 1: MP3 no valid MPEG Layer III frame header found"],
                ["4-byte MP3 header", aCarrier.subarray(0, 4), "Carrier 1: MP3 no valid MPEG Layer III frame header found"],
                ["reserved version bits", mutateFirst(b => { b[1] = (b[1] & 0xe7) | (1 << 3); }), "Carrier 1: MP3"],
                ["Layer I", mutateFirst(b => { b[1] = (b[1] & 0xf9) | (3 << 1); }), "Carrier 1: MP3"],
                ["Layer II", mutateFirst(b => { b[1] = (b[1] & 0xf9) | (2 << 1); }), "Carrier 1: MP3"],
                ["reserved layer", withId3(mutateFirst(b => { b[1] &= 0xf9; })), "Carrier 1: MP3"],
                ["free bitrate 0", mutateFirst(b => { b[2] &= 0x0f; }), "Carrier 1: MP3"],
                ["bitrate index 15", mutateFirst(b => { b[2] = (b[2] & 0x0f) | 0xf0; }), "Carrier 1: MP3"],
                ["sample-rate index 3", mutateFirst(b => { b[2] = (b[2] & 0xf3) | (3 << 2); }), "Carrier 1: MP3"],
                ["protection bit 0/CRC", mutateFirst(b => { b[1] &= 0xfe; }), "Carrier 1: MP3"]
            ]) {
                await expectOpenPuffThrow(`OpenPuff rejects malformed ${version} MP3 (${tag}) as a specific MP3 error`,
                    () => runOpFile("OpenPuff Extract", carrier, valuesA), "specific", fragment);
            }
            const firstHeader = openPuffMp3FrameHeaderAt(aCarrier, 0, true);
            const secondPos = firstHeader.frameLen;
            const versionChange = Buffer.from(aCarrier);
            versionChange[secondPos + 1] = (versionChange[secondPos + 1] & 0xe7) | (2 << 3);
            await expectOpenPuffThrow(`OpenPuff rejects a ${version} MP3 frame version change as a specific MP3 error`,
                () => runOpFile("OpenPuff Extract", versionChange, valuesA), "specific", "Carrier 1: MP3 frame version changes");
            const layoutChange = Buffer.from(aCarrier);
            layoutChange[secondPos + 3] = (layoutChange[secondPos + 3] & 0x3f) | 0xc0;
            await expectOpenPuffThrow(`OpenPuff rejects a ${version} MP3 stereo-to-mono side-layout change as a specific MP3 error`,
                () => runOpFile("OpenPuff Extract", layoutChange, valuesA), "specific", "Carrier 1: MP3 channel side-info layout changes");

            const encryptedMp3Zip = makeOpenPuffZip([{name: "secret.mp3", data: aCarrier, flags: 1}]);
            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} MP3 carrier`,
                () => runOpFile("OpenPuff Extract", encryptedMp3Zip, valuesA), "specific", "secret.mp3");
            const weirdMp3Zip = makeOpenPuffZip([{name: "weird.mp3", data: aCarrier, method: 12}]);
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} MP3 carrier`,
                () => runOpFile("OpenPuff Extract", weirdMp3Zip, valuesA), "specific", "weird.mp3");
            const seventeenMp3 = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.mp3`, data: plainMp3}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} MP3 carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenMp3), valuesA), "specific", "too many carriers");

            for (const kind of ["png", "bmp"]) {
                const first = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-mixed-${kind}-1.${kind}`, fixtureDir));
                const second = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-mixed-${kind}-2.mp3`, fixtureDir));
                const expected = fs.readFileSync(new URL(`openpuff-${prefix}-mp3-mixed-${kind}.payload.txt`, fixtureDir));
                for (const selected of [version, "Auto"]) {
                    const mixed = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]),
                        [MP3_A, "", "", "Medium", selected, "Auto"]);
                    bytes(`OpenPuff mixed ${kind.toUpperCase()}/MP3 CFOP chain (${version}, ${selected})`, mixed.bytes, expected);
                    check(`OpenPuff mixed ${kind.toUpperCase()}/MP3 CFOP chain stored file name (${version}, ${selected})`,
                        mixed.name === `openpuff-mp3-mixed-${kind}.txt`, `got ${mixed.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${kind.toUpperCase()}/MP3 CFOP chain (${version})`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]), valuesA), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects the ${kind.toUpperCase()} first mixed carrier alone with MP3 values (${version})`,
                    () => runOpFile("OpenPuff Extract", first, valuesA), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} mixed ${kind.toUpperCase()}/MP3 chain with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), mp3AValues(other)), "generic");
            }
        }
    }

    }

    // MPG I/II vendor fixtures, negatives, structural failures and ZIP/CFOP handling.
    {
        const MPG_A = "OpenPuff-Mpg-Alpha-95";
        const MPG_B = "Zebra$Quartz-92";
        const MPG_C = "Mango#Velvet-49";
        const mpgAValues = version => [MPG_A, "", "", "Medium", version, "Auto"];
        const mpgBcdValues = version => [MPG_A, MPG_B, MPG_C, "Maximum", version, "Auto"];

        const MPG_PACK1_POS = [[6, 0], [8, 0], [9, 7], [11, 0]];
        const MPG_PACK2_POS = [[6, 2], [8, 2], [9, 0], [12, 1], [12, 0], [13, 7], [13, 6], [13, 5], [13, 4], [13, 3]];
        const MPG_SYS1_POS = [[6, 7], [8, 0], [10, 5], [11, 7], [11, 6], [11, 5], [11, 4], [11, 3], [11, 2], [11, 1], [11, 0]];
        const MPG_SYS2_POS = [[6, 7], [8, 0], [10, 5], [11, 6], [11, 5], [11, 4], [11, 3], [11, 2], [11, 1], [11, 0]];

        // Step 2 selected-bit map, used to build damaged copies in memory.
        function openPuffMpgSelectedPositions(bytes) {
            const positions = [];
            let pos = 0;
            let lastFmt = 1;
            const add = (off, bit) => positions.push({off, bit});
            while (pos < bytes.length) {
                if (pos + 4 > bytes.length || bytes[pos] !== 0 || bytes[pos + 1] !== 0 || bytes[pos + 2] !== 1) {
                    throw new Error("MPG fixture missing start code at " + pos);
                }
                const id = bytes[pos + 3];
                if (id === 0xba) {
                    if (pos + 5 > bytes.length) throw new Error("truncated pack at " + pos);
                    const b4 = bytes[pos + 4];
                    if ((b4 >> 6) === 1) {
                        if (pos + 14 > bytes.length) throw new Error("truncated MPEG-2 pack at " + pos);
                        const stuffing = bytes[pos + 13] & 7;
                        if (pos + 14 + stuffing > bytes.length) throw new Error("truncated stuffing at " + pos);
                        lastFmt = 2;
                        for (const [k, bit] of MPG_PACK2_POS) add(pos + k, bit);
                        for (let j = 0; j < stuffing; j++) {
                            for (let bit = 7; bit >= 0; bit--) add(pos + 14 + j, bit);
                        }
                        pos += 14 + stuffing;
                    } else if ((b4 >> 4) === 2) {
                        if (pos + 12 > bytes.length) throw new Error("truncated MPEG-1 pack at " + pos);
                        lastFmt = 1;
                        for (const [k, bit] of MPG_PACK1_POS) add(pos + k, bit);
                        pos += 12;
                    } else {
                        throw new Error("bad pack format at " + pos);
                    }
                } else if (id === 0xbb) {
                    if (pos + 18 > bytes.length) throw new Error("truncated system header at " + pos);
                    for (const [k, bit] of (lastFmt === 2 ? MPG_SYS2_POS : MPG_SYS1_POS)) add(pos + k, bit);
                    pos += 18;
                } else if (id === 0xb9) {
                    break;
                } else if (id === 0xbf) {
                    throw new Error("BF private_stream_2 at " + pos);
                } else {
                    const allowed = id === 0xbc || id === 0xbd || id === 0xbe || (id >= 0xc0 && id <= 0xef) || id === 0xff;
                    if (!allowed) throw new Error("unsupported stream id at " + pos);
                    if (pos + 6 > bytes.length) throw new Error("truncated packet header at " + pos);
                    pos += 6 + ((bytes[pos + 4] << 8) | bytes[pos + 5]);
                }
            }
            return positions;
        }

        function flipOpenPuffMpgSelectedBits(bytes, count) {
            const positions = openPuffMpgSelectedPositions(bytes);
            if (positions.length < count) throw new Error("MPG fixture has fewer selected bits than " + count);
            const out = Buffer.from(bytes);
            const picked = new Set();
            for (let i = 0; i < count; i++) {
                const p = positions[Math.floor(i * positions.length / count)];
                out[p.off] ^= 1 << p.bit;
                picked.add(p.off + ":" + p.bit);
            }
            return {bytes: out, flipped: picked.size};
        }

        // Minimal valid MPEG-2 Program Stream: 14-byte packs with zero stuffing.
        const mpgPack2 = Buffer.from([0x00, 0x00, 0x01, 0xba, 0x44, 0x00, 0x04, 0x00, 0x04, 0x01, 0x01, 0x89, 0xc3, 0xf8]);
        function makePlainMpg(count = 160, extra = null) {
            const parts = [];
            for (let i = 0; i < count; i++) parts.push(mpgPack2);
            if (extra) parts.push(extra);
            return Buffer.concat(parts);
        }

        const mpgFixtures = fixtures.filter(f => f.id.startsWith("openpuff-") && f.id.includes("-mpg-") && !f.id.includes("-vob-"));
        check("OpenPuff has thirty-six MPG fixtures (ten core and twenty-six accepted shapes)", mpgFixtures.length === 36,
            JSON.stringify(mpgFixtures.map(f => f.id)));
        const mpgCoreKinds = ["a", "bcd", "chain", "decoy-data", "decoy-fake"];
        const mpgShapeKinds = ["mpeg1", "mpeg2", "video-only", "audio-only", "psm", "private", "padding", "system", "stuffing", "pes-optional", "mpeg2-ac3", "multistream", "mpeg2-alt"];
        const mpgShapesOk = ["401", "400"].every(prefix =>
            mpgCoreKinds.every(kind => mpgFixtures.some(f => f.id === `openpuff-${prefix}-mpg-${kind}`)) &&
            mpgShapeKinds.every(shape => mpgFixtures.some(f => f.id === `openpuff-${prefix}-mpg-${shape}`)) &&
            !mpgFixtures.some(f => /-(raw|vob|ts)/.test(f.id)));
        check("OpenPuff MPG fixtures cover both versions, five core shapes and thirteen accepted shapes without raw/VOB/TS fabrications", mpgShapesOk);
        const mpgById = new Map(mpgFixtures.map(f => [f.id, f]));
        const mpgManifestOk = ["401", "400"].every(prefix => {
            const a = mpgById.get(`openpuff-${prefix}-mpg-a`);
            const bcd = mpgById.get(`openpuff-${prefix}-mpg-bcd`);
            const chain = mpgById.get(`openpuff-${prefix}-mpg-chain`);
            const decData = mpgById.get(`openpuff-${prefix}-mpg-decoy-data`);
            const decFake = mpgById.get(`openpuff-${prefix}-mpg-decoy-fake`);
            const shapes = mpgShapeKinds.map(kind => mpgById.get(`openpuff-${prefix}-mpg-${kind}`));
            const version = prefix === "401" ? "4.01" : "4.00";
            return a && bcd && chain && decData && decFake && shapes.every(Boolean) &&
                a.mime === "video/mpeg" && bcd.mime === "video/mpeg" && chain.mime === "application/zip" &&
                decData.mime === "video/mpeg" && decFake.mime === "video/mpeg" &&
                chain.members.join(",") === `openpuff-${prefix}-mpg-chain-1.mpg,openpuff-${prefix}-mpg-chain-2.mpg` &&
                a.storedName === "openpuff-mpg-note.txt" && bcd.storedName === "openpuff-mpg-data.bin" &&
                chain.storedName === "openpuff-mpg-chain.txt" && decData.storedName === "openpuff-mpg-real.txt" &&
                decFake.storedName === "openpuff-mpg-fake.txt" &&
                shapes.every(shape => shape.mime === "video/mpeg" && shape.storedName === "openpuff-mpg-shape.txt") &&
                [a, bcd, chain, decData, decFake, ...shapes].every(f => f.values[4] === version && f.values[5] === "Auto") &&
                chain.parameters.carrierOrder.join(",") === chain.members.join(",");
        });
        check("OpenPuff MPG manifest mime types, stored names and chain member order match accepted shapes", mpgManifestOk);

        // Plain and structurally accepted synthetic MPG content (never committed as covers).
        const plainMpg = makePlainMpg();
        const plainMpgPositions = openPuffMpgSelectedPositions(plainMpg);
        check("OpenPuff synthetic plain MPG has 1600 selected pack bits", plainMpgPositions.length === 1600,
            String(plainMpgPositions.length));
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a structurally valid plain synthetic MPG",
            () => runOpFile("OpenPuff Extract", plainMpg, mpgAValues("Auto")), "generic");
        const psmAccepted = makePlainMpg(160, Buffer.from([0x00, 0x00, 0x01, 0xbc, 0x00, 0x09, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        await expectOpenPuffThrow("OpenPuff treats a PSM block and bad CRC bytes as opaque skipped content (generic)",
            () => runOpFile("OpenPuff Extract", psmAccepted, mpgAValues("Auto")), "generic");
        const optionalPesAccepted = makePlainMpg(160, Buffer.from([0x00, 0x00, 0x01, 0xe0, 0x00, 0x04, 0x80, 0x80, 0x05, 0x21]));
        await expectOpenPuffThrow("OpenPuff treats PES optional fields as opaque skipped content (generic)",
            () => runOpFile("OpenPuff Extract", optionalPesAccepted, mpgAValues("Auto")), "generic");
        const truncatedFinalPacket = makePlainMpg(160, Buffer.from([0x00, 0x00, 0x01, 0xe0, 0xff, 0xff, 0x11]));
        await expectOpenPuffThrow("OpenPuff accepts a final PES packet whose declared length runs past EOF (generic)",
            () => runOpFile("OpenPuff Extract", truncatedFinalPacket, mpgAValues("Auto")), "generic");
        const endTrailing = makePlainMpg(160, Buffer.from([0x00, 0x00, 0x01, 0xb9, 0xde, 0xad, 0xbe, 0xef]));
        await expectOpenPuffThrow("OpenPuff ignores bytes after B9 program_end_code (generic)",
            () => runOpFile("OpenPuff Extract", endTrailing, mpgAValues("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a ZIP with a plain MPG entry and non-carrier entries",
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([
                {name: "notes.txt", data: Buffer.from("hello")},
                {name: "cover.mpg", data: plainMpg},
                {name: "folder/", data: Buffer.alloc(0)}
            ]), mpgAValues("Auto")), "generic");

        // Structural MPG failures and recovered unsupported shapes, all synthetic/in-memory.
        const mpgStructuralCases = [
            ["truncated MPEG-1 pack header", Buffer.from([0x00, 0x00, 0x01, 0xba, 0x21, 0x00, 0x01]), "Carrier 1: MPG truncated MPEG-1 pack header"],
            ["truncated MPEG-2 pack header", Buffer.from([0x00, 0x00, 0x01, 0xba, 0x44, 0x00, 0x04, 0x00, 0x04, 0x01, 0x00]), "Carrier 1: MPG truncated MPEG-2 pack header"],
            ["truncated MPEG-2 pack stuffing", Buffer.from([0x00, 0x00, 0x01, 0xba, 0x44, 0x00, 0x04, 0x00, 0x04, 0x01, 0x01, 0x89, 0xc3, 0x0f]), "Carrier 1: MPG truncated MPEG-2 pack stuffing"],
            ["bad pack header format bits", Buffer.from([0x00, 0x00, 0x01, 0xba, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0]), "Carrier 1: MPG invalid pack header format bits"],
            ["missing start code after pack", Buffer.concat([mpgPack2, Buffer.from([0xde, 0xad, 0xbe, 0xef])]), "Carrier 1: MPG missing 00 00 01 start code"],
            ["leading garbage before MPG", Buffer.concat([Buffer.alloc(64, 0x41), mpgPack2]), "Carrier 1: MPG missing 00 00 01 start code"],
            ["private_stream_2 BF is accepted opaque but the stream is too small", Buffer.concat([mpgPack2, Buffer.from([0x00, 0x00, 0x01, 0xbf, 0, 0])]), "Carrier 1: MPG carrier is too small"],
            ["invalid stream id 00", Buffer.concat([mpgPack2, Buffer.from([0x00, 0x00, 0x01, 0x00, 0, 0])]), "Carrier 1: MPG unsupported stream_id 0x00"],
            ["truncated PES packet header", Buffer.concat([mpgPack2, Buffer.from([0x00, 0x00, 0x01, 0xe0, 0])]), "Carrier 1: MPG truncated packet header"],
            ["PES length lands inside file on non-block", Buffer.concat([mpgPack2, Buffer.from([0x00, 0x00, 0x01, 0xe0, 0, 1, 0xaa, 0xbb])]), "Carrier 1: MPG"],
            ["small VOB-like PS has too little Medium capacity", mpgPack2, "Carrier 1: MPG carrier is too small"],
            ["raw MPEG video elementary stream", Buffer.from([0x00, 0x00, 0x01, 0xb3, 1, 2, 3, 4]), "Carrier 1: MPG raw MPEG elementary video streams are not supported."],
            ["MPEG transport stream bytes", Buffer.alloc(188, 0x47), "MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file"]
        ];
        for (const [tag, carrier, fragment] of mpgStructuralCases) {
            await expectOpenPuffThrow(`OpenPuff rejects malformed/unsupported MPG (${tag}) as a specific error`,
                () => runOpFile("OpenPuff Extract", carrier, mpgAValues("Auto")), "specific", fragment);
        }
        const seventeenMpg = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.mpg`, data: plainMpg}));
        await expectOpenPuffThrow("OpenPuff rejects a ZIP expanding past 16 synthetic MPG carriers",
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenMpg), mpgAValues("Auto")), "specific", "too many carriers");

        // Content-based dispatch ignores a renamed extension; existing formats named .mpg keep their paths.
        for (const id of ["openpuff-401-a-rgba", "openpuff-401-jpeg-a", "openpuff-401-mp4-a", "openpuff-401-3gpp-a",
            "openpuff-401-aiff-a", "openpuff-401-bmp-a", "openpuff-401-flv-a", "openpuff-401-mp3-a"]) {
            const f = fixtures.find(x => x.id === id);
            if (!f) {
                check(`OpenPuff content-path fixture ${id} present`, false, "missing manifest entry");
                continue;
            }
            const carrier = fs.readFileSync(new URL(f.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(f.payload, fixtureDir));
            const got = await runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "renamed.mpg", data: carrier}]), f.values);
            bytes(`OpenPuff content detection keeps ${id} content on its own path when named .mpg`, got.bytes, expected);
            check(`OpenPuff ${id} content named .mpg stored file name`, got.name === f.storedName, `got ${got.name}`);
        }

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            const aCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-a.mpg`, fixtureDir));
            const aPayload = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-a.payload.txt`, fixtureDir));
            const bcdCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-bcd.mpg`, fixtureDir));
            const chainZip = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-chain.zip`, fixtureDir));
            const chain1 = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-chain-1.mpg`, fixtureDir));
            const chain2 = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-chain-2.mpg`, fixtureDir));
            const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-chain.payload.txt`, fixtureDir));
            const decoy = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-decoy.mpg`, fixtureDir));
            const decoyReal = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-decoy-real.payload.txt`, fixtureDir));
            const decoyFake = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-decoy-fake.payload.txt`, fixtureDir));
            const shapePayload = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-shape.payload.txt`, fixtureDir));
            const valuesA = mpgAValues(version);
            const valuesBcd = mpgBcdValues(version);

            const dataOnly = await runOpFile("OpenPuff Extract", aCarrier, [MPG_A, "", "", "Medium", version, "Data only"]);
            bytes(`openpuff-${prefix}-mpg-a · Data only`, dataOnly.bytes, aPayload);
            check(`openpuff-${prefix}-mpg-a · Data only stored file name`,
                dataOnly.name === "openpuff-mpg-note.txt", `got ${dataOnly.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only MPG carrier`,
                () => runOpFile("OpenPuff Extract", aCarrier, [MPG_A, "", "", "Medium", version, "Decoy only"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} MPG A carrier`,
                () => runOpFile("OpenPuff Extract", aCarrier, [W_A, "", "", "Medium", version, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MPG A carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", aCarrier, [MPG_A, "", "", "Medium", other, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} MPG Medium carrier`,
                () => runOpFile("OpenPuff Extract", aCarrier, [MPG_A, "", "", "Maximum", version, "Auto"]), "generic");

            for (const ext of ["mp3", "flv", "png", "jpg", "mp4", "zip", "wav"]) {
                const renamed = await runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: `renamed.${ext}`, data: aCarrier}]), valuesA);
                bytes(`OpenPuff ${version} ZIP content detection ignores .${ext} name for MPG carrier`, renamed.bytes, aPayload);
                check(`OpenPuff ${version} renamed .${ext} MPG carrier stored file name`,
                    renamed.name === "openpuff-mpg-note.txt", `got ${renamed.name}`);
            }

            for (const [tag, fn] of [
                ["wrong A password", [W_A, "", "", "Medium"]],
                ["wrong B password", [MPG_A, W_B, MPG_C, "Maximum"]],
                ["wrong C password", [MPG_A, MPG_B, W_C, "Maximum"]],
                ["wrong bit level Medium on Maximum carrier", [MPG_A, MPG_B, MPG_C, "Medium"]]
            ]) {
                await expectOpenPuffThrow(`OpenPuff rejects ${tag} on the ${version} MPG BCD carrier`,
                    () => runOpFile("OpenPuff Extract", bcdCarrier, [...fn, version, "Auto"]), "generic");
            }
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MPG BCD carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, [MPG_A, MPG_B, MPG_C, "Maximum", other, "Auto"]), "generic");

            const reversedMpgZip = makeOpenPuffZip([
                {name: `openpuff-${prefix}-mpg-chain-2.mpg`, data: chain2},
                {name: `openpuff-${prefix}-mpg-chain-1.mpg`, data: chain1}
            ]);
            await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} MPG chain ZIP`,
                () => runOpFile("OpenPuff Extract", reversedMpgZip, valuesA), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a single ${version} MPG chain carrier`,
                () => runOpFile("OpenPuff Extract", chain1, valuesA), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} MPG carrier`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, aCarrier, chain2]), valuesA), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MPG chain ZIP with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", chainZip, mpgAValues(other)), "generic");
            const rawChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]), valuesA);
            bytes(`openpuff-${prefix}-mpg-chain · raw carrier order`, rawChain.bytes, chainPayload);
            check(`openpuff-${prefix}-mpg-chain · raw stored file name`,
                rawChain.name === "openpuff-mpg-chain.txt", `got ${rawChain.name}`);
            const mpgRowZip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignore me")},
                {name: "dir/", data: Buffer.alloc(0)},
                {name: `openpuff-${prefix}-mpg-chain-2.mpg`, data: chain2}
            ]);
            const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, mpgRowZip]), valuesA);
            bytes(`OpenPuff CFOP row-1 MPG and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
            check(`OpenPuff CFOP MPG row-2 ZIP stored file name (${version})`,
                cfopChain.name === "openpuff-mpg-chain.txt", `got ${cfopChain.name}`);

            const realAuto = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Auto"]);
            bytes(`openpuff-${prefix}-mpg-decoy-data · Auto`, realAuto.bytes, decoyReal);
            check(`openpuff-${prefix}-mpg-decoy-data · Auto stored file name`,
                realAuto.name === "openpuff-mpg-real.txt", `got ${realAuto.name}`);
            const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Data only"]);
            bytes(`openpuff-${prefix}-mpg-decoy-data · Data only`, realDataOnly.bytes, decoyReal);
            check(`openpuff-${prefix}-mpg-decoy-data · Data only stored file name`,
                realDataOnly.name === "openpuff-mpg-real.txt", `got ${realDataOnly.name}`);
            await expectOpenPuffThrow(`openpuff-${prefix}-mpg-decoy-data · Decoy only fails generic`,
                () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", version, "Decoy only"]), "generic");
            const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Auto"]);
            bytes(`openpuff-${prefix}-mpg-decoy-fake · Auto`, fakeAuto.bytes, decoyFake);
            check(`openpuff-${prefix}-mpg-decoy-fake · Auto stored file name`,
                fakeAuto.name === "openpuff-mpg-fake.txt", `got ${fakeAuto.name}`);
            const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Decoy only"]);
            bytes(`openpuff-${prefix}-mpg-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, decoyFake);
            check(`openpuff-${prefix}-mpg-decoy-fake · Decoy only stored file name`,
                fakeDecoyOnly.name === "openpuff-mpg-fake.txt", `got ${fakeDecoyOnly.name}`);
            await expectOpenPuffThrow(`openpuff-${prefix}-mpg-decoy-fake · Data only fails generic`,
                () => runOpFile("OpenPuff Extract", decoy, [FAKE, "", "", "Medium", version, "Data only"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MPG decoy with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", decoy, [DEC, "", "", "Medium", other, "Auto"]), "generic");

            for (const shape of mpgShapeKinds) {
                const carrier = fs.readFileSync(new URL(`openpuff-${prefix}-mpg-${shape}.mpg`, fixtureDir));
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", carrier, [MPG_A, "", "", "Medium", selected, "Auto"]);
                    bytes(`OpenPuff MPG shape ${shape} (${version}, ${selected})`, got.bytes, shapePayload);
                    check(`OpenPuff MPG shape ${shape} stored file name (${version}, ${selected})`,
                        got.name === "openpuff-mpg-shape.txt", `got ${got.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} MPG ${shape} shape with a wrong password`,
                    () => runOpFile("OpenPuff Extract", carrier, [W_A, "", "", "Medium", version, "Auto"]), "generic");
            }

            const positions = openPuffMpgSelectedPositions(aCarrier);
            check(`OpenPuff ${version} MPG A selected-bit map has 65795 bits and S%13=2`,
                positions.length === 65795 && positions.length % 13 === 2,
                JSON.stringify({length: positions.length}));
            const damagedMpg = flipOpenPuffMpgSelectedBits(aCarrier, 512);
            check(`OpenPuff damaged-carrier test MPG flips 512 selected bits (${version})`,
                damagedMpg.flipped === 512, String(damagedMpg.flipped));
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} MPG carrier with flipped selected bits`,
                () => runOpFile("OpenPuff Extract", damagedMpg.bytes, valuesA), "generic");
            const trailingMpg = Buffer.from(aCarrier);
            for (const p of positions.slice(-2)) trailingMpg[p.off] ^= 1 << p.bit;
            const trailingMpgGot = await runOpFile("OpenPuff Extract", trailingMpg, valuesA);
            bytes(`OpenPuff ${version} MPG ignores the trailing S%13 selected bits`, trailingMpgGot.bytes, aPayload);
            check(`OpenPuff ${version} MPG trailing-bit stored file name`,
                trailingMpgGot.name === "openpuff-mpg-note.txt", `got ${trailingMpgGot.name}`);

            const encryptedMpgZip = makeOpenPuffZip([{name: "secret.mpg", data: aCarrier, flags: 1}]);
            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} MPG carrier`,
                () => runOpFile("OpenPuff Extract", encryptedMpgZip, valuesA), "specific", "secret.mpg");
            const weirdMpgZip = makeOpenPuffZip([{name: "weird.mpg", data: aCarrier, method: 12}]);
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} MPG carrier`,
                () => runOpFile("OpenPuff Extract", weirdMpgZip, valuesA), "specific", "weird.mpg");
            const seventeenVersionMpg = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.mpg`, data: plainMpg}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} MPG carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenVersionMpg), valuesA), "specific", "too many carriers");

            for (const mixed of [
                {tag: "PNG/MPG", first: `openpuff-${prefix}-mpg-mixed-png-1.png`, second: `openpuff-${prefix}-mpg-mixed-png-2.mpg`, payload: `openpuff-${prefix}-mpg-mixed-png.payload.txt`, stored: "openpuff-mpg-mixed-png.txt"},
                {tag: "MPG/PNG", first: `openpuff-${prefix}-mpg-mixed-mpgpng-1.mpg`, second: `openpuff-${prefix}-mpg-mixed-mpgpng-2.png`, payload: `openpuff-${prefix}-mpg-mixed-png.payload.txt`, stored: "openpuff-mpg-mixed-png.txt"},
                {tag: "BMP/MPG", first: `openpuff-${prefix}-mpg-mixed-bmp-1.bmp`, second: `openpuff-${prefix}-mpg-mixed-bmp-2.mpg`, payload: `openpuff-${prefix}-mpg-mixed-bmp.payload.txt`, stored: "openpuff-mpg-mixed-bmp.txt"},
                {tag: "MP3/MPG", first: `openpuff-${prefix}-mpg-mixed-mp3-1.mp3`, second: `openpuff-${prefix}-mpg-mixed-mp3-2.mpg`, payload: `openpuff-${prefix}-mpg-mixed-mp3.payload.txt`, stored: "openpuff-mpg-mixed-mp3.txt"}
            ]) {
                const first = fs.readFileSync(new URL(mixed.first, fixtureDir));
                const second = fs.readFileSync(new URL(mixed.second, fixtureDir));
                const expected = fs.readFileSync(new URL(mixed.payload, fixtureDir));
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]),
                        [MPG_A, "", "", "Medium", selected, "Auto"]);
                    bytes(`OpenPuff mixed ${mixed.tag} CFOP chain (${version}, ${selected})`, got.bytes, expected);
                    check(`OpenPuff mixed ${mixed.tag} CFOP chain stored file name (${version}, ${selected})`,
                        got.name === mixed.stored, `got ${got.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${mixed.tag} CFOP chain (${version})`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]), valuesA), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects the first mixed ${mixed.tag} carrier alone with MPG values (${version})`,
                    () => runOpFile("OpenPuff Extract", first, valuesA), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} mixed ${mixed.tag} chain with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), mpgAValues(other)), "generic");
            }
        }
    }

    // Next/Sun (Sun/NeXT AU/SND) vendor fixtures, negatives, structural failures,
    // content recognition and ZIP/CFOP handling.
    const AU_A = "OpenPuff-Aiff-Alpha-94";
    const AU_B = "Amber$Falcon-58";
    const AU_C = "Jasper#Lantern-47";
    const AU_DEC = "Cobalt!Lantern-84";
    const AU_FAKE = "Saffron%Harbor-39";
    const auShapeKinds = [
        "canonical-24", "annotation", "annotation-odd", "declared-smaller", "unknown-size",
        "trailing", "channels-zero", "rate-44100", "magic-uppercase", "snd-ext"
    ];
    const plainAu = makeOpenPuffAu({
        data: Buffer.from(Array.from({length: 256}, (_, i) => (i * 73 + 19) & 0xff))
    });
    for (const [tag, au] of [
        ["canonical 24-byte header", makeOpenPuffAu()],
        ["odd dataOffset with 1-byte annotation", makeOpenPuffAu({annotation: Buffer.from("A")})],
        ["arbitrary annotation bytes", makeOpenPuffAu({annotation: Buffer.from([0x00, 0xff, 0x20, 0x7e, 0x80])})],
        ["trailing bytes", makeOpenPuffAu({trailing: Buffer.from("ignored trailing bytes")})],
        ["declared smaller dataSize", makeOpenPuffAu({data: Buffer.alloc(64, 0x11), dataSize: 62, trailing: Buffer.from([9, 9])})],
        ["unknown-size even data", makeOpenPuffAu({data: Buffer.alloc(64, 0x11), dataSize: 0xffffffff})],
        ["sampleRate 0 and channels 0", makeOpenPuffAu({sampleRate: 0, channels: 0})],
        ["sampleRate 0xffffffff and channels 0xffffffff", makeOpenPuffAu({sampleRate: 0xffffffff, channels: 0xffffffff})],
        ["uppercase .SND magic", makeOpenPuffAu({magic: ".SND"})],
        ["mixed-case .sNd magic", makeOpenPuffAu({magic: ".sNd"})]
    ]) {
        await expectOpenPuffThrow(`OpenPuff accepts plain Next/Sun shape (${tag}) and reaches the generic error`,
            () => runOpFile("OpenPuff Extract", au, [AU_A, "", "", "Medium", "Auto", "Auto"]), "generic");
    }

    const auSyntheticBad = [
        ["truncated .snd magic only", Buffer.from(".snd", "latin1"), "Carrier 1: Next/Sun truncated dataOffset word at offset 4."],
        ["truncated 12-byte header", makeOpenPuffAu().subarray(0, 12), "Carrier 1: Next/Sun dataOffset 24 must be less than file length 12."],
        ["truncated 20-byte header", makeOpenPuffAu().subarray(0, 20), "Carrier 1: Next/Sun dataOffset 24 must be less than file length 20."],
        ["wrong magic .sdn", makeOpenPuffAu({magic: ".sdn"}), "must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file."],
        ["wrong magic .au NUL", makeOpenPuffAu({magic: ".au\u0000"}), "must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file."],
        ["dataOffset 16", makeOpenPuffAu({dataOffset: 16}), "Carrier 1: Next/Sun dataOffset 16 is below the 24-byte header size."],
        ["dataOffset 23", makeOpenPuffAu({dataOffset: 23}), "Carrier 1: Next/Sun dataOffset 23 is below the 24-byte header size."],
        ["dataOffset equals EOF", makeOpenPuffAu({data: Buffer.alloc(0)}), "Carrier 1: Next/Sun dataOffset 24 must be less than file length 24."],
        ["dataOffset beyond EOF", makeOpenPuffAu({dataOffset: 100}), "Carrier 1: Next/Sun dataOffset 100 must be less than file length 28."],
        ["dataSize 0", makeOpenPuffAu({dataSize: 0}), "Carrier 1: Next/Sun dataSize is 0."],
        ["odd dataSize", makeOpenPuffAu({dataSize: 3}), "Carrier 1: Next/Sun dataSize 3 is odd."],
        ["overflowing dataSize", makeOpenPuffAu({dataOffset: 32, annotation: Buffer.alloc(8), dataSize: 0xfffffffe, data: Buffer.from([0, 0])}), "Carrier 1: Next/Sun dataOffset 32 + dataSize 4294967294 exceeds file length 34."],
        ["oversized dataSize", makeOpenPuffAu({dataSize: 64000, data: Buffer.alloc(4)}), "Carrier 1: Next/Sun dataOffset 24 + dataSize 64000 exceeds file length 28."],
        ["truncated data", makeOpenPuffAu({data: Buffer.alloc(64, 0x22)}).subarray(0, 50), "Carrier 1: Next/Sun dataOffset 24 + dataSize 64 exceeds file length 50."],
        ["unknown-size odd remainder", makeOpenPuffAu({annotation: Buffer.from("A"), data: Buffer.alloc(3, 0x11), dataSize: 0xffffffff}), "Carrier 1: Next/Sun unknown dataSize 0xffffffff leaves an odd byte count 3 after dataOffset."]
    ];
    for (const [tag, badAu, fragment] of auSyntheticBad) {
        await expectOpenPuffThrow(`OpenPuff rejects malformed Next/Sun (${tag}) specifically`,
            () => runOpFile("OpenPuff Extract", badAu, [AU_A, "", "", "Medium", "Auto", "Auto"]), "specific", fragment);
    }
    for (const [tag, enc] of [
        ["mu-law", 1], ["8-bit linear", 2], ["24-bit linear", 4], ["32-bit linear", 5],
        ["32-bit float", 6], ["64-bit double", 7], ["ADPCM", 27], ["reserved 0", 0], ["reserved 99", 99]
    ]) {
        await expectOpenPuffThrow(`OpenPuff rejects Next/Sun ${tag} encoding ${enc} specifically`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffAu({encoding: enc}), [AU_A, "", "", "Medium", "Auto", "Auto"]),
            "specific", `Carrier 1: Next/Sun unsupported encoding ${enc} (only 3 = 16-bit linear PCM is accepted).`);
    }
    const overLimitAuZip = mutateOpenPuffZipDeclaredSize(
        makeOpenPuffZip([{name: "huge.au", data: plainAu}]), T.openpuff.MAX_CARRIER_BYTES + 1);
    await expectOpenPuffThrow("OpenPuff rejects an over-256 MB synthetic Next/Sun ZIP entry before allocation",
        () => runOpFile("OpenPuff Extract", overLimitAuZip, [AU_A, "", "", "Medium", "Auto", "Auto"]),
        "specific", "Carrier 1 ZIP: The ZIP entry \"huge.au\" is larger than the 268435456 byte limit.");
    const overLimitAuCfop = Buffer.from(T.openpuff.packCarriers([plainAu]));
    overLimitAuCfop.writeUInt32LE(T.openpuff.MAX_CARRIER_BYTES + 1, 12);
    await expectOpenPuffThrow("OpenPuff rejects an over-256 MB CFOP Next/Sun carrier before allocation",
        () => runOpFile("OpenPuff Extract", overLimitAuCfop, [AU_A, "", "", "Medium", "Auto", "Auto"]),
        "specific", "256 MB");

    for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
        const other = version === "4.01" ? "4.00" : "4.01";
        const aCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-au-a.au`, fixtureDir));
        const aPayload = fs.readFileSync(new URL(`openpuff-${prefix}-au-a.payload.txt`, fixtureDir));
        const bcdCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-au-bcd.au`, fixtureDir));
        const bcdPayload = fs.readFileSync(new URL(`openpuff-${prefix}-au-bcd.payload.bin`, fixtureDir));
        const chain1 = fs.readFileSync(new URL(`openpuff-${prefix}-au-chain-1.au`, fixtureDir));
        const chain2 = fs.readFileSync(new URL(`openpuff-${prefix}-au-chain-2.au`, fixtureDir));
        const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-au-chain.payload.txt`, fixtureDir));
        const decoy = fs.readFileSync(new URL(`openpuff-${prefix}-au-decoy.au`, fixtureDir));
        const decoyReal = fs.readFileSync(new URL(`openpuff-${prefix}-au-decoy-real.payload.txt`, fixtureDir));
        const decoyFake = fs.readFileSync(new URL(`openpuff-${prefix}-au-decoy-fake.payload.txt`, fixtureDir));
        const multiCarrier = fs.readFileSync(new URL(`openpuff-${prefix}-au-multi.au`, fixtureDir));
        const multiPayload = fs.readFileSync(new URL(`openpuff-${prefix}-au-multi.payload.txt`, fixtureDir));
        const shapePayload = fs.readFileSync(new URL(`openpuff-${prefix}-au-shape.payload.txt`, fixtureDir));
        const valuesA = [AU_A, "", "", "Medium", version, "Auto"];
        const valuesBcd = [AU_A, AU_B, AU_C, "Maximum", version, "Auto"];

        const autoA = await runOpFile("OpenPuff Extract", aCarrier, [AU_A, "", "", "Medium", "Auto", "Auto"]);
        bytes(`openpuff-${prefix}-au-a · Auto version`, autoA.bytes, aPayload);
        check(`openpuff-${prefix}-au-a · Auto stored file name`, autoA.name === "openpuff-au-note.txt", `got ${autoA.name}`);
        const bcdGot = await runOpFile("OpenPuff Extract", bcdCarrier, valuesBcd);
        bytes(`openpuff-${prefix}-au-bcd · explicit version`, bcdGot.bytes, bcdPayload);
        check(`openpuff-${prefix}-au-bcd · explicit stored file name`,
            bcdGot.name === "openpuff-au-data.bin", `got ${bcdGot.name}`);
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Next/Sun A carrier with explicit wrong Version ${other}`,
            () => runOpFile("OpenPuff Extract", aCarrier, [AU_A, "", "", "Medium", other, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Next/Sun BCD carrier with explicit wrong Version ${other}`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [AU_A, AU_B, AU_C, "Maximum", other, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} Next/Sun Maximum carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [AU_A, AU_B, AU_C, "Medium", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} Next/Sun Medium carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [AU_A, "", "", "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} Next/Sun BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [W_A, AU_B, AU_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} Next/Sun BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [AU_A, W_B, AU_C, "Maximum", version, "Auto"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} Next/Sun BCD carrier`,
            () => runOpFile("OpenPuff Extract", bcdCarrier, [AU_A, AU_B, W_C, "Maximum", version, "Auto"]), "generic");

        const valuesChain = [AU_A, "", "", "Medium", version, "Auto"];
        const rawChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]), valuesChain);
        bytes(`openpuff-${prefix}-au-chain · raw carrier order (${version})`, rawChain.bytes, chainPayload);
        check(`openpuff-${prefix}-au-chain · raw stored file name`, rawChain.name === "openpuff-au-chain.txt", `got ${rawChain.name}`);
        const reversedZip = makeOpenPuffZip([
            {name: `openpuff-${prefix}-au-chain-2.au`, data: chain2},
            {name: `openpuff-${prefix}-au-chain-1.au`, data: chain1}
        ]);
        await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} Next/Sun chain ZIP`,
            () => runOpFile("OpenPuff Extract", reversedZip, valuesA), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects a single ${version} Next/Sun chain carrier`,
            () => runOpFile("OpenPuff Extract", chain1, valuesA), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects an extra middle ${version} Next/Sun carrier`,
            () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, aCarrier, chain2]), valuesA), "generic");

        const realAuto = await runOpFile("OpenPuff Extract", decoy, [AU_DEC, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-au-decoy-data · Auto`, realAuto.bytes, decoyReal);
        check(`openpuff-${prefix}-au-decoy-data · Auto stored file name`,
            realAuto.name === "openpuff-au-real.txt", `got ${realAuto.name}`);
        const realDataOnly = await runOpFile("OpenPuff Extract", decoy, [AU_DEC, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-au-decoy-data · Data only`, realDataOnly.bytes, decoyReal);
        check(`openpuff-${prefix}-au-decoy-data · Data only stored file name`,
            realDataOnly.name === "openpuff-au-real.txt", `got ${realDataOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-au-decoy-data · Decoy only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [AU_DEC, "", "", "Medium", version, "Decoy only"]), "generic");
        const fakeAuto = await runOpFile("OpenPuff Extract", decoy, [AU_FAKE, "", "", "Medium", version, "Auto"]);
        bytes(`openpuff-${prefix}-au-decoy-fake · Auto`, fakeAuto.bytes, decoyFake);
        check(`openpuff-${prefix}-au-decoy-fake · Auto stored file name`,
            fakeAuto.name === "openpuff-au-fake.txt", `got ${fakeAuto.name}`);
        const fakeDecoyOnly = await runOpFile("OpenPuff Extract", decoy, [AU_FAKE, "", "", "Medium", version, "Decoy only"]);
        bytes(`openpuff-${prefix}-au-decoy-fake · Decoy only`, fakeDecoyOnly.bytes, decoyFake);
        check(`openpuff-${prefix}-au-decoy-fake · Decoy only stored file name`,
            fakeDecoyOnly.name === "openpuff-au-fake.txt", `got ${fakeDecoyOnly.name}`);
        await expectOpenPuffThrow(`openpuff-${prefix}-au-decoy-fake · Data only fails generic`,
            () => runOpFile("OpenPuff Extract", decoy, [AU_FAKE, "", "", "Medium", version, "Data only"]), "generic");
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Next/Sun decoy carrier with a wrong password`,
            () => runOpFile("OpenPuff Extract", decoy, [W_A, "", "", "Medium", version, "Auto"]), "generic");

        const aDataOnly = await runOpFile("OpenPuff Extract", aCarrier, [AU_A, "", "", "Medium", version, "Data only"]);
        bytes(`openpuff-${prefix}-au-a · Data only`, aDataOnly.bytes, aPayload);
        check(`openpuff-${prefix}-au-a · Data only stored file name`,
            aDataOnly.name === "openpuff-au-note.txt", `got ${aDataOnly.name}`);
        await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} A-only Next/Sun carrier`,
            () => runOpFile("OpenPuff Extract", aCarrier, [AU_A, "", "", "Medium", version, "Decoy only"]), "generic");

        for (const selected of [version, "Auto"]) {
            const got = await runOpFile("OpenPuff Extract", multiCarrier, [AU_A, "", "", "Medium", selected, "Auto"]);
            bytes(`OpenPuff ${version} Next/Sun multi-channel · ${selected} version`, got.bytes, multiPayload);
            check(`OpenPuff ${version} Next/Sun multi-channel stored file name (${selected})`,
                got.name === "openpuff-au-multi.txt", `got ${got.name}`);
        }

        for (const shape of auShapeKinds) {
            const ext = shape === "snd-ext" ? ".snd" : ".au";
            const carrier = fs.readFileSync(new URL(`openpuff-${prefix}-au-${shape}${ext}`, fixtureDir));
            for (const selected of [version, "Auto"]) {
                const got = await runOpFile("OpenPuff Extract", carrier, [AU_A, "", "", "Medium", selected, "Auto"]);
                bytes(`OpenPuff Next/Sun shape ${shape} (${version}, ${selected})`, got.bytes, shapePayload);
                check(`OpenPuff Next/Sun shape ${shape} stored file name (${version}, ${selected})`,
                    got.name === "openpuff-au-shape.txt", `got ${got.name}`);
            }
        }

        const ignoredHeader = Buffer.from(aCarrier);
        ignoredHeader.writeUInt32BE(0, 16);
        ignoredHeader.writeUInt32BE(0xffffffff, 20);
        const ignoredGot = await runOpFile("OpenPuff Extract", ignoredHeader, valuesA);
        bytes(`OpenPuff ${version} Next/Sun ignores sampleRate=0 and channels=0xffffffff`, ignoredGot.bytes, aPayload);
        check(`OpenPuff ${version} Next/Sun ignored-rate stored file name`,
            ignoredGot.name === "openpuff-au-note.txt", `got ${ignoredGot.name}`);
        const changedAnnotation = Buffer.from(aCarrier);
        for (let i = 24; i < 32; i++) changedAnnotation[i] = 0xa5;
        const annotationGot = await runOpFile("OpenPuff Extract", changedAnnotation, valuesA);
        bytes(`OpenPuff ${version} Next/Sun ignores arbitrary annotation bytes`, annotationGot.bytes, aPayload);
        check(`OpenPuff ${version} Next/Sun annotation stored file name`,
            annotationGot.name === "openpuff-au-note.txt", `got ${annotationGot.name}`);
        const withTrailing = Buffer.concat([aCarrier, Buffer.from("ignored trailing bytes")]);
        const trailingGot = await runOpFile("OpenPuff Extract", withTrailing, valuesA);
        bytes(`OpenPuff ${version} Next/Sun ignores trailing bytes`, trailingGot.bytes, aPayload);
        check(`OpenPuff ${version} Next/Sun trailing stored file name`,
            trailingGot.name === "openpuff-au-note.txt", `got ${trailingGot.name}`);
        const oddAnnotation = Buffer.concat([aCarrier.subarray(0, 24), aCarrier.subarray(24, 25), aCarrier.subarray(32)]);
        oddAnnotation.writeUInt32BE(25, 4);
        const oddAnnotationGot = await runOpFile("OpenPuff Extract", oddAnnotation, valuesA);
        bytes(`OpenPuff ${version} Next/Sun accepts an odd dataOffset with annotation`, oddAnnotationGot.bytes, aPayload);
        check(`OpenPuff ${version} Next/Sun odd-offset stored file name`,
            oddAnnotationGot.name === "openpuff-au-note.txt", `got ${oddAnnotationGot.name}`);
        const unknownSize = Buffer.from(aCarrier);
        unknownSize.writeUInt32BE(0xffffffff, 8);
        const unknownGot = await runOpFile("OpenPuff Extract", unknownSize, valuesA);
        bytes(`OpenPuff ${version} Next/Sun accepts unknown-size even data`, unknownGot.bytes, aPayload);
        check(`OpenPuff ${version} Next/Sun unknown-size stored file name`,
            unknownGot.name === "openpuff-au-note.txt", `got ${unknownGot.name}`);

        const positions = openPuffAuSelectedPositions(aCarrier);
        check(`OpenPuff ${version} Next/Sun A selected-bit map has 31911 bits and S%13=9`,
            positions.length === 31911 && positions.length % 13 === 9, JSON.stringify({length: positions.length}));
        const damagedAu = flipOpenPuffAuSelectedBits(aCarrier, 100, 512);
        check(`OpenPuff damaged-carrier test Next/Sun flips 512 selected LSBs (${version})`,
            damagedAu.flipped === 512, String(damagedAu.flipped));
        await expectOpenPuffThrow(`OpenPuff rejects the ${version} Next/Sun carrier with flipped selected sample bits`,
            () => runOpFile("OpenPuff Extract", damagedAu.bytes, valuesA), "generic");

        for (const ext of ["au", "snd", "AU", "SND", "wav", "aiff", "mp3", "png", "jpg", "zip", "bin"]) {
            const renamedZip = makeOpenPuffZip([{name: `renamed.${ext}`, data: aCarrier}]);
            const renamedGot = await runOpFile("OpenPuff Extract", renamedZip, valuesA);
            bytes(`OpenPuff ${version} Next/Sun content renamed .${ext} decodes by content`, renamedGot.bytes, aPayload);
            check(`OpenPuff ${version} renamed .${ext} Next/Sun entry stored file name`,
                renamedGot.name === "openpuff-au-note.txt", `got ${renamedGot.name}`);
        }

        for (const [tag, carrierName, zipName] of [
            ["PNG", `openpuff-${prefix}-a-rgba.png`, "mismatch.snd"],
            ["AIFF", `openpuff-${prefix}-aiff-a.aif`, "mismatch.au"],
            ["MP3", `openpuff-${prefix}-mp3-a.mp3`, "mismatch.snd"],
            ["MPG", `openpuff-${prefix}-mpg-a.mpg`, "mismatch.au"],
            ["FLV", `openpuff-${prefix}-flv-a.flv`, "mismatch.snd"],
            ["MP4", `openpuff-${prefix}-mp4-a.mp4`, "mismatch.au"]
        ]) {
            const fixture = fixtures.find(f => f.carrier === carrierName);
            if (!fixture) {
                report(`OpenPuff ${version} ${tag} content named ${zipName} stays on its own path`, `missing fixture ${carrierName}`);
                continue;
            }
            const otherCarrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const otherPayload = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            const mismatchZip = makeOpenPuffZip([{name: zipName, data: otherCarrier}]);
            const mismatchGot = await runOpFile("OpenPuff Extract", mismatchZip, fixture.values);
            bytes(`OpenPuff ${version} ${tag} content named ${zipName} stays on its own path`,
                mismatchGot.bytes, otherPayload);
            check(`OpenPuff ${version} ${tag} content named ${zipName} stored file name`,
                mismatchGot.name === fixture.storedName, `got ${mismatchGot.name}`);
        }
        const wavAsSndZip = makeOpenPuffZip([
            {name: "notes.txt", data: Buffer.from("hello")},
            {name: "wav-as.snd", data: plainWav},
            {name: "folder/", data: Buffer.alloc(0)}
        ]);
        await expectOpenPuffThrow(`OpenPuff ${version} ZIP classifies WAV named .snd as WAVE, not Next/Sun`,
            () => runOpFile("OpenPuff Extract", wavAsSndZip, valuesA), "specific", "WAVE");

        const cfopRowZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-au-chain-2.au`, data: chain2}
        ]);
        const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, cfopRowZip]), valuesA);
        bytes(`OpenPuff CFOP row-1 Next/Sun and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
        check(`OpenPuff CFOP Next/Sun row-2 ZIP stored file name (${version})`,
            cfopChain.name === "openpuff-au-chain.txt", `got ${cfopChain.name}`);
        const entryZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore me")},
            {name: `openpuff-${prefix}-au-chain-1.au`, data: chain1},
            {name: "dir/", data: Buffer.alloc(0)},
            {name: `openpuff-${prefix}-au-chain-2.au`, data: chain2}
        ]);
        const entryZipGot = await runOpFile("OpenPuff Extract", entryZip, valuesA);
        bytes(`OpenPuff ZIP skips non-Next/Sun entries and folders in entry order (${version})`,
            entryZipGot.bytes, chainPayload);
        check(`OpenPuff Next/Sun ZIP order stored file name (${version})`,
            entryZipGot.name === "openpuff-au-chain.txt", `got ${entryZipGot.name}`);

        const plainAuZip = makeOpenPuffZip([
            {name: "notes.txt", data: Buffer.from("hello")},
            {name: "cover.au", data: plainAu},
            {name: "folder/", data: Buffer.alloc(0)}
        ]);
        await expectOpenPuffThrow(`OpenPuff reaches the generic error for a ZIP with a plain Next/Sun entry (${version})`,
            () => runOpFile("OpenPuff Extract", plainAuZip, valuesA), "generic");
        const malformedAuZip = makeOpenPuffZip([
            {name: "note.txt", data: Buffer.from("ignore")},
            {name: "bad.au", data: aCarrier.subarray(0, 100)}
        ]);
        await expectOpenPuffThrow(`OpenPuff rejects a malformed ${version} Next/Sun ZIP entry specifically`,
            () => runOpFile("OpenPuff Extract", malformedAuZip, valuesA), "specific", "ZIP entry \"bad.au\": Next/Sun");
        await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} Next/Sun carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.au", data: aCarrier, flags: 1}]), valuesA),
            "specific", "ZIP: The ZIP entry \"secret.au\" is encrypted.");
        await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} Next/Sun carrier`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.au", data: aCarrier, method: 12}]), valuesA),
            "specific", "ZIP: The ZIP entry \"weird.au\" uses unsupported compression method 12.");
        const seventeenAu = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.au`, data: aCarrier}));
        await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} Next/Sun carriers`,
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenAu), valuesA),
            "specific", "too many carriers");

        for (const mixed of [
            {tag: "PNG/Next/Sun", first: `openpuff-${prefix}-au-mixed-png-1.png`, second: `openpuff-${prefix}-au-mixed-png-2.au`, payload: `openpuff-${prefix}-au-mixed-png.payload.txt`},
            {tag: "Next/Sun/PNG", first: `openpuff-${prefix}-au-mixed-pngrev-1.au`, second: `openpuff-${prefix}-au-mixed-pngrev-2.png`, payload: `openpuff-${prefix}-au-mixed-png.payload.txt`},
            {tag: "AIFF/Next/Sun", first: `openpuff-${prefix}-au-mixed-aiff-1.aif`, second: `openpuff-${prefix}-au-mixed-aiff-2.au`, payload: `openpuff-${prefix}-au-mixed-aiff.payload.txt`},
            {tag: "Bitmap/Next/Sun", first: `openpuff-${prefix}-au-mixed-bmp-1.bmp`, second: `openpuff-${prefix}-au-mixed-bmp-2.au`, payload: `openpuff-${prefix}-au-mixed-bmp.payload.txt`}
        ]) {
            const first = fs.readFileSync(new URL(mixed.first, fixtureDir));
            const second = fs.readFileSync(new URL(mixed.second, fixtureDir));
            const expected = fs.readFileSync(new URL(mixed.payload, fixtureDir));
            for (const selected of [version, "Auto"]) {
                const got = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]),
                    [AU_A, "", "", "Medium", selected, "Auto"]);
                bytes(`OpenPuff mixed ${mixed.tag} CFOP chain (${version}, ${selected})`, got.bytes, expected);
                check(`OpenPuff mixed ${mixed.tag} CFOP chain stored file name (${version}, ${selected})`,
                    got.name === "openpuff-mixed-au.txt", `got ${got.name}`);
            }
            await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${mixed.tag} CFOP chain (${version})`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]),
                    [AU_A, "", "", "Medium", version, "Auto"]), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} mixed ${mixed.tag} chain with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]),
                    [AU_A, "", "", "Medium", other, "Auto"]), "generic");
        }
    }

    // PCX (ZSoft) vendor fixtures, content recognition, parser boundaries, ZIP/CFOP and mixed chains.
    {
        const PCX_A = "OpenPuff-Aiff-Alpha-94";
        const PCX_B = "Amber$Falcon-58";
        const PCX_C = "Jasper#Lantern-47";
        const PCX_DEC = "Cobalt!Lantern-84";
        const PCX_FAKE = "Saffron%Harbor-39";
        const PCX_W_A = "OpenPuff-Aiff-Alpha-95";
        const PCX_W_B = "Amber$Falcon-59";
        const PCX_W_C = "Jasper#Lantern-48";
        const PCX_W_DEC = "Cobalt!Lantern-85";
        const PCX_W_FAKE = "Saffron%Harbor-38";
        const readFixture = (name) => fs.readFileSync(new URL(name, fixtureDir));
        const pcxArgs = (version, p = {A: PCX_A}, level = "Medium", mode = "Auto") =>
            [p.A || "", p.B || "", p.C || "", level, version, mode];
        const pcxInvalid = "Carrier 1 must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.";

        function makePcxHeader(o = {}) {
            const width = o.width == null ? 2 : o.width;
            const height = o.height == null ? 1 : o.height;
            const xMin = o.xMin == null ? 0 : o.xMin;
            const yMin = o.yMin == null ? 0 : o.yMin;
            const h = Buffer.alloc(128);
            h[0] = o.manufacturer == null ? 0x0a : o.manufacturer;
            h[1] = o.version == null ? 5 : o.version;
            h[2] = o.encoding == null ? 0 : o.encoding;
            h[3] = o.bpp == null ? 8 : o.bpp;
            h.writeUInt16LE(xMin, 4);
            h.writeUInt16LE(yMin, 6);
            h.writeUInt16LE(o.xMax == null ? xMin + width - 1 : o.xMax, 8);
            h.writeUInt16LE(o.yMax == null ? yMin + height - 1 : o.yMax, 10);
            h[65] = o.planes == null ? 3 : o.planes;
            h.writeUInt16LE(o.bpl == null ? ((width + 1) & ~1) : o.bpl, 66);
            return h;
        }
        function makePlainUncompressedPcx(width, height) {
            const bpl = (width + 1) & ~1;
            const body = Buffer.alloc(height * 3 * bpl);
            for (let i = 0; i < body.length; i++) body[i] = [0x20, 0x21, 0x22][i % 3];
            return Buffer.concat([makePcxHeader({width, height, bpl, encoding: 0}), body]);
        }

        for (const fixture of pcxFixtures) {
            if (!fixture.shape) continue;
            const wrong = fixture.values[4] === "4.01" ? "4.00" : "4.01";
            const wrongValues = fixture.values.slice();
            wrongValues[4] = wrong;
            await expectOpenPuffThrow(`OpenPuff rejects ${fixture.id} with explicit wrong Version ${wrong}`,
                () => runOpFile(fixture.operation, readFixture(fixture.carrier), wrongValues), "generic");
        }

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            const a = readFixture(`openpuff-${prefix}-pcx-a.pcx`);
            const aPayload = readFixture(`openpuff-${prefix}-pcx-a.payload.txt`);
            const bcd = readFixture(`openpuff-${prefix}-pcx-bcd.pcx`);
            const bcdPayload = readFixture(`openpuff-${prefix}-pcx-bcd.payload.bin`);
            const chain1 = readFixture(`openpuff-${prefix}-pcx-chain-1.pcx`);
            const chain2 = readFixture(`openpuff-${prefix}-pcx-chain-2.pcx`);
            const chainZip = readFixture(`openpuff-${prefix}-pcx-chain.zip`);
            const chainPayload = readFixture(`openpuff-${prefix}-pcx-chain.payload.txt`);
            const decoy = readFixture(`openpuff-${prefix}-pcx-decoy.pcx`);
            const decoyRealPayload = readFixture(`openpuff-${prefix}-pcx-decoy-real.payload.txt`);
            const decoyFakePayload = readFixture(`openpuff-${prefix}-pcx-decoy-fake.payload.txt`);
            const uncompressed = readFixture(`openpuff-${prefix}-pcx-uncompressed.pcx`);
            const mono = readFixture(`openpuff-${prefix}-pcx-mono.pcx`);
            const shapePayload = readFixture(`openpuff-${prefix}-pcx-shape.payload.txt`);

            const aData = await runOpFile("OpenPuff Extract", a, pcxArgs(version, {A: PCX_A}, "Medium", "Data only"));
            bytes(`OpenPuff ${version} PCX A Data only`, aData.bytes, aPayload);
            check(`OpenPuff ${version} PCX A Data only stored file name`, aData.name === "openpuff-pcx-note.txt", `got ${aData.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} PCX A carrier`,
                () => runOpFile("OpenPuff Extract", a, pcxArgs(version, {A: PCX_A}, "Medium", "Decoy only")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} PCX A carrier`,
                () => runOpFile("OpenPuff Extract", a, pcxArgs(version, {A: PCX_W_A})), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} PCX Medium carrier`,
                () => runOpFile("OpenPuff Extract", a, pcxArgs(version, {A: PCX_A}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PCX A carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", a, pcxArgs(other, {A: PCX_A})), "generic");

            const bcdGot = await runOpFile("OpenPuff Extract", bcd, pcxArgs(version, {A: PCX_A, B: PCX_B, C: PCX_C}, "Maximum"));
            bytes(`OpenPuff ${version} PCX BCD Maximum`, bcdGot.bytes, bcdPayload);
            check(`OpenPuff ${version} PCX BCD stored file name`, bcdGot.name === "openpuff-pcx-data.bin", `got ${bcdGot.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} PCX BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcd, pcxArgs(version, {A: PCX_W_A, B: PCX_B, C: PCX_C}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} PCX BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcd, pcxArgs(version, {A: PCX_A, B: PCX_W_B, C: PCX_C}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} PCX BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcd, pcxArgs(version, {A: PCX_A, B: PCX_B, C: PCX_W_C}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} PCX Maximum carrier`,
                () => runOpFile("OpenPuff Extract", bcd, pcxArgs(version, {A: PCX_A, B: PCX_B, C: PCX_C}, "Medium")), "generic");

            const reversedZip = makeOpenPuffZip([
                {name: `openpuff-${prefix}-pcx-chain-2.pcx`, data: chain2},
                {name: `openpuff-${prefix}-pcx-chain-1.pcx`, data: chain1}
            ]);
            await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} PCX chain ZIP`,
                () => runOpFile("OpenPuff Extract", reversedZip, pcxArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a single ${version} PCX chain carrier`,
                () => runOpFile("OpenPuff Extract", chain1, pcxArgs(version)), "generic");
            const extraMiddle = T.openpuff.packCarriers([chain1, a, chain2]);
            await expectOpenPuffThrow(`OpenPuff rejects an extra middle carrier in the ${version} PCX chain`,
                () => runOpFile("OpenPuff Extract", extraMiddle, pcxArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PCX chain with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", chainZip, pcxArgs(other)), "generic");

            for (const [tag, p, payload, stored, modes] of [
                ["decoy data", {A: PCX_DEC}, decoyRealPayload, "openpuff-pcx-real.txt", ["Auto", "Data only"]],
                ["decoy fake", {A: PCX_FAKE}, decoyFakePayload, "openpuff-pcx-fake.txt", ["Auto", "Decoy only"]]
            ]) {
                for (const mode of modes) {
                    const got = await runOpFile("OpenPuff Extract", decoy, pcxArgs(version, p, "Medium", mode));
                    bytes(`OpenPuff ${version} PCX ${tag} ${mode}`, got.bytes, payload);
                    check(`OpenPuff ${version} PCX ${tag} ${mode} stored file name`, got.name === stored, `got ${got.name}`);
                }
                const wrongMode = tag === "decoy data" ? "Decoy only" : "Data only";
                await expectOpenPuffThrow(`OpenPuff rejects ${version} PCX ${tag} in ${wrongMode} mode`,
                    () => runOpFile("OpenPuff Extract", decoy, pcxArgs(version, p, "Medium", wrongMode)), "generic");
                const wrongPwd = {A: tag === "decoy data" ? PCX_W_DEC : PCX_W_FAKE};
                await expectOpenPuffThrow(`OpenPuff rejects ${version} PCX ${tag} with a wrong password`,
                    () => runOpFile("OpenPuff Extract", decoy, pcxArgs(version, wrongPwd)), "generic");
                const otherPwd = {A: tag === "decoy data" ? PCX_FAKE : PCX_DEC};
                const streamMode = tag === "decoy data" ? "Data only" : "Decoy only";
                await expectOpenPuffThrow(`OpenPuff rejects ${version} PCX ${tag} with the other password in ${streamMode}`,
                    () => runOpFile("OpenPuff Extract", decoy, pcxArgs(version, otherPwd, "Medium", streamMode)), "generic");
            }

            for (const [tag, carrier, payload, stored] of [
                ["uncompressed 24-bit RGB", uncompressed, shapePayload, "openpuff-pcx-shape.txt"],
                ["Mono", mono, shapePayload, "openpuff-pcx-shape.txt"]
            ]) {
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", carrier, pcxArgs(selected));
                    bytes(`OpenPuff ${version} PCX ${tag} (${selected})`, got.bytes, payload);
                    check(`OpenPuff ${version} PCX ${tag} stored file name (${selected})`, got.name === stored, `got ${got.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects ${version} PCX ${tag} with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", carrier, pcxArgs(other)), "generic");
            }

            for (const [tag, mutate] of [
                ["bitsPerPixel 0", (b) => { b[3] = 0; }],
                ["bitsPerPixel 24", (b) => { b[3] = 24; }],
                ["bitsPerPixel 255", (b) => { b[3] = 255; }],
                ["header planes 0", (b) => { b[65] = 0; }],
                ["header planes 1", (b) => { b[65] = 1; }],
                ["header planes 33", (b) => { b[65] = 33; }],
                ["header planes 255", (b) => { b[65] = 255; }],
                ["header version 0", (b) => { b[1] = 0; }],
                ["header version 1", (b) => { b[1] = 1; }],
                ["header version 4", (b) => { b[1] = 4; }],
                ["nonzero header palette, DPI, reserved, PaletteInfo, screen dims and filler", (b) => {
                    for (let i = 16; i < 64; i++) b[i] = (i * 7 + 3) & 0xff;
                    b.writeUInt16LE(0, 12); b.writeUInt16LE(0xffff, 14);
                    b[64] = 0xa5;
                    b.writeUInt16LE(0, 68);
                    b.writeUInt16LE(1, 70); b.writeUInt16LE(4096, 72);
                    for (let i = 74; i < 128; i++) b[i] = 0x5a;
                }]
            ]) {
                const copy = Buffer.from(a);
                mutate(copy);
                const got = await runOpFile("OpenPuff Extract", copy, pcxArgs(version));
                bytes(`OpenPuff ${version} PCX accepted/ignored ${tag} still decodes`, got.bytes, aPayload);
                check(`OpenPuff ${version} PCX accepted/ignored ${tag} stored file name`,
                    got.name === "openpuff-pcx-note.txt", `got ${got.name}`);
            }
            const eofTrail = Buffer.concat([Buffer.from([0x0c]), Buffer.alloc(768, 0x77), Buffer.from([1, 2, 3, 4])]);
            for (const [tag, carrier, payload] of [["RLE", a, aPayload], ["uncompressed", uncompressed, shapePayload]]) {
                for (const [suffix, bytesToAdd] of [
                    ["EOF palette plus trailing bytes", eofTrail],
                    ["short 0x0C trailing bytes", Buffer.from([0x0c, 0x11, 0x22])],
                    ["dangling 0xC1 control byte", Buffer.from([0xc1])]
                ]) {
                    const got = await runOpFile("OpenPuff Extract", Buffer.concat([carrier, bytesToAdd]), pcxArgs(version));
                    bytes(`OpenPuff ${version} PCX ${tag} ${suffix} accepted and ignored`, got.bytes, payload);
                }
            }

            const damaged = Buffer.from(uncompressed);
            let flipped = 0;
            for (let y = 0; y < 256 && flipped < 500; y++) {
                for (let x = 0; x < 256 && flipped < 500; x++) {
                    for (let ch = 0; ch < 3 && flipped < 500; ch++) {
                        const idx = 128 + y * 3 * 256 + ch * 256 + x;
                        const v = damaged[idx];
                        if (v >= 8 && v <= 247) {
                            damaged[idx] = v ^ 1;
                            flipped++;
                        }
                    }
                }
            }
            check(`OpenPuff ${version} PCX damaged-carrier test flips selected LSBs`, flipped === 500, String(flipped));
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PCX carrier with flipped selected bits`,
                () => runOpFile("OpenPuff Extract", damaged, pcxArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PCX carrier with flipped selected bits in Auto`,
                () => runOpFile("OpenPuff Extract", damaged, pcxArgs("Auto")), "generic");
        }

        for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
            const a = readFixture(`openpuff-${prefix}-pcx-a.pcx`);
            const aPayload = readFixture(`openpuff-${prefix}-pcx-a.payload.txt`);
            for (const ext of ["pcx", "PCX", "wav", "aiff", "mp3", "png", "jpg", "zip", "bin", "dat"]) {
                const zip = makeOpenPuffZip([{name: `renamed.${ext}`, data: a}]);
                const got = await runOpFile("OpenPuff Extract", zip, pcxArgs(version));
                bytes(`OpenPuff ${version} PCX content named renamed.${ext} decodes by content`, got.bytes, aPayload);
                check(`OpenPuff ${version} PCX content named renamed.${ext} stored file name`,
                    got.name === "openpuff-pcx-note.txt", `got ${got.name}`);
            }
        }
        for (const tag of ["openpuff-401-a-rgba", "openpuff-401-jpeg-a", "openpuff-401-bmp-a", "openpuff-401-mpg-a", "openpuff-401-au-a", "openpuff-401-aiff-a"]) {
            const fixture = fixtures.find(f => f.id === tag);
            if (!fixture) {
                report(`OpenPuff ${tag} content named .pcx stays on its own path`, "missing fixture");
                continue;
            }
            const carrier = readFixture(fixture.carrier);
            const payload = readFixture(fixture.payload);
            const zip = makeOpenPuffZip([{name: `looks-like-${fixture.id}.pcx`, data: carrier}]);
            const got = await runOpFile("OpenPuff Extract", zip, fixture.values);
            bytes(`OpenPuff ${fixture.id} content named .pcx stays on its own path`, got.bytes, payload);
            check(`OpenPuff ${fixture.id} content named .pcx stored file name`, got.name === fixture.storedName, `got ${got.name}`);
        }

        const plainPcx = makePlainUncompressedPcx(64, 64);
        for (const selected of ["4.01", "4.00", "Auto"]) {
            await expectOpenPuffThrow(`OpenPuff reaches the generic error for a plain valid PCX carrier (${selected})`,
                () => runOpFile("OpenPuff Extract", plainPcx, pcxArgs(selected)), "generic");
        }
        const pcx32 = makePlainUncompressedPcx(32, 32);
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a 4.01-admissible 32x32 plain PCX (Auto)",
            () => runOpFile("OpenPuff Extract", pcx32, pcxArgs("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff reaches the generic error for a 4.01-admissible 32x32 plain PCX (4.01)",
            () => runOpFile("OpenPuff Extract", pcx32, pcxArgs("4.01")), "generic");
        await expectOpenPuffThrow("OpenPuff rejects a 4.00 zero-Minimum-capacity 32x32 plain PCX specifically (4.00)",
            () => runOpFile("OpenPuff Extract", pcx32, pcxArgs("4.00")), "specific", "capacity at Minimum");
        const pcx16 = makePlainUncompressedPcx(16, 16);
        for (const selected of ["4.01", "4.00", "Auto"]) {
            await expectOpenPuffThrow(`OpenPuff rejects a zero-Minimum-capacity 16x16 PCX specifically (${selected})`,
                () => runOpFile("OpenPuff Extract", pcx16, pcxArgs(selected)), "specific", "capacity at Minimum");
        }

        await expectOpenPuffThrow("OpenPuff routes a 1-byte 0x0A input to the PCX parser",
            () => runOpFile("OpenPuff Extract", Buffer.from([0x0a]), pcxArgs("4.01")), "specific", "Carrier 1: PCX");
        await expectOpenPuffThrow("OpenPuff routes a 4-byte 0x0A input to the PCX parser",
            () => runOpFile("OpenPuff Extract", Buffer.from([0x0a, 5, 1, 8]), pcxArgs("4.01")), "specific", "truncated 128-byte PCX header");
        const wrongManufacturer = makePcxHeader();
        wrongManufacturer[0] = 0x0b;
        await expectOpenPuffThrow("OpenPuff rejects a wrong PCX manufacturer as an invalid carrier",
            () => runOpFile("OpenPuff Extract", wrongManufacturer, pcxArgs("4.01")), "specific", pcxInvalid);
        for (const [tag, bytesInput, fragment] of [
            ["header-only RLE carrier", makePcxHeader({encoding: 1}), "truncated RLE data"],
            ["truncated uncompressed pixel data", Buffer.concat([makePcxHeader({encoding: 0}), Buffer.alloc(5, 0x20)]), "truncated uncompressed pixel data"],
            ["RLE count 0", Buffer.concat([makePcxHeader({encoding: 1}), Buffer.from([0xc0, 0x44])]), "invalid RLE count 0"],
            ["RLE run missing value", Buffer.concat([makePcxHeader({encoding: 1}), Buffer.from([0xc2])]), "truncated RLE run value"],
            ["RLE run overshooting the image row", Buffer.concat([makePcxHeader({width: 2, encoding: 1}), Buffer.from([0xc7, 0x44])]), "overshoots the 6-byte image row"],
            ["RLE run crossing an image-row boundary", Buffer.concat([makePcxHeader({width: 2, height: 1, encoding: 1}), Buffer.from([0x20, 0x20, 0x20, 0x20, 0xc6, 0x20])]), "overshoots the 6-byte image row"],
            ["unsupported encoding 2", makePcxHeader({encoding: 2}), "unsupported encoding"],
            ["unsupported encoding 255", makePcxHeader({encoding: 255}), "unsupported encoding"],
            ["unsupported version 6", makePcxHeader({version: 6}), "unsupported version"],
            ["unsupported version 255", makePcxHeader({version: 255}), "unsupported version"],
            ["zero width", makePcxHeader({xMin: 10, xMax: 9, width: 0}), "width must be > 0"],
            ["zero height", makePcxHeader({yMin: 10, yMax: 9, height: 0}), "height must be > 0"],
            ["BytesPerLine mismatch", makePcxHeader({width: 2, bpl: 4}), "BytesPerLine"],
            ["width 65536 overflow with wrapped BytesPerLine 0", makePcxHeader({xMin: 0, xMax: 65535, bpl: 0}), "BytesPerLine"],
            ["over-limit 4096x65535 decoded dimensions", makePcxHeader({width: 4096, height: 65535, bpl: 4096, encoding: 0}), "exceeds limit"],
            ["synthetic tiny valid PCX with zero Minimum capacity", Buffer.concat([makePcxHeader({width: 2, height: 1, bpl: 2, encoding: 0}), Buffer.alloc(6, 0x20)]), "capacity at Minimum"]
        ]) {
            for (const selected of ["4.01", "4.00", "Auto"]) {
                await expectOpenPuffThrow(`OpenPuff rejects synthetic PCX ${tag} specifically (${selected})`,
                    () => runOpFile("OpenPuff Extract", bytesInput, pcxArgs(selected)), "specific", fragment);
            }
        }
        const rowEnc = Buffer.from([0xff, 0x20, 0xff, 0x20, 0xc2, 0x20, 0xff, 0x22, 0xc1, 0x22]);
        const crossOk = Buffer.concat([makePcxHeader({width: 64, height: 64, bpl: 64, encoding: 1}), ...Array.from({length: 64}, () => rowEnc)]);
        await expectOpenPuffThrow("OpenPuff accepts synthetic RLE runs crossing plane rows inside an image row (Auto)",
            () => runOpFile("OpenPuff Extract", crossOk, pcxArgs("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff accepts synthetic RLE runs crossing plane rows inside an image row (4.00)",
            () => runOpFile("OpenPuff Extract", crossOk, pcxArgs("4.00")), "generic");

        for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
            const a = readFixture(`openpuff-${prefix}-pcx-a.pcx`);
            const aPayload = readFixture(`openpuff-${prefix}-pcx-a.payload.txt`);
            const chain1 = readFixture(`openpuff-${prefix}-pcx-chain-1.pcx`);
            const chain2 = readFixture(`openpuff-${prefix}-pcx-chain-2.pcx`);
            const chainPayload = readFixture(`openpuff-${prefix}-pcx-chain.payload.txt`);
            for (const selected of [version, "Auto"]) {
                const rowZip = makeOpenPuffZip([
                    {name: "note.txt", data: Buffer.from("ignore me")},
                    {name: "dir/", data: Buffer.alloc(0)},
                    {name: `openpuff-${prefix}-pcx-chain-2.pcx`, data: chain2}
                ]);
                const cfop = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, rowZip]), pcxArgs(selected));
                bytes(`OpenPuff CFOP row-1 PCX and row-2 ZIP expands in place (${version}, ${selected})`, cfop.bytes, chainPayload);
                check(`OpenPuff CFOP PCX row-2 ZIP stored file name (${version}, ${selected})`,
                    cfop.name === "openpuff-pcx-chain.txt", `got ${cfop.name}`);
            }
            const orderZip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignore")},
                {name: "folder/", data: Buffer.alloc(0)},
                {name: "first.bin", data: chain1},
                {name: "second.bin", data: chain2}
            ]);
            const orderGot = await runOpFile("OpenPuff Extract", orderZip, pcxArgs(version));
            bytes(`OpenPuff ZIP expands ${version} PCX chain entries in archive order`, orderGot.bytes, chainPayload);
            check(`OpenPuff ZIP PCX chain order stored file name (${version})`,
                orderGot.name === "openpuff-pcx-chain.txt", `got ${orderGot.name}`);
            const plainZip = makeOpenPuffZip([
                {name: "notes.txt", data: Buffer.from("ignore me")},
                {name: "plain.pcx", data: plainPcx},
                {name: "folder/", data: Buffer.alloc(0)}
            ]);
            await expectOpenPuffThrow(`OpenPuff reaches the generic error for a ${version} ZIP with a plain PCX entry`,
                () => runOpFile("OpenPuff Extract", plainZip, pcxArgs(version)), "generic");
            const dataZip = makeOpenPuffZip([
                {name: "notes.txt", data: Buffer.from("ignore me")},
                {name: "folder/", data: Buffer.alloc(0)},
                {name: "carrier.dat", data: a}
            ]);
            const dataZipGot = await runOpFile("OpenPuff Extract", dataZip, pcxArgs(version));
            bytes(`OpenPuff ${version} ZIP expands PCX content named .dat and skips junk`, dataZipGot.bytes, aPayload);
            check(`OpenPuff ${version} ZIP PCX content .dat stored file name`,
                dataZipGot.name === "openpuff-pcx-note.txt", `got ${dataZipGot.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} PCX carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.pcx", data: a, flags: 1}]), pcxArgs(version)),
                "specific", "ZIP: The ZIP entry \"secret.pcx\" is encrypted.");
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} PCX carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.pcx", data: a, method: 12}]), pcxArgs(version)),
                "specific", "ZIP: The ZIP entry \"weird.pcx\" uses unsupported compression method 12.");
            const seventeen = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.pcx`, data: a}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} PCX carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeen), pcxArgs(version)),
                "specific", "too many carriers");
        }

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            for (const mixed of [
                {tag: "PNG/PCX", first: `openpuff-${prefix}-pcx-mixed-png-1.png`, second: `openpuff-${prefix}-pcx-mixed-png-2.pcx`, payload: `openpuff-${prefix}-pcx-mixed-png.payload.txt`},
                {tag: "PCX/PNG", first: `openpuff-${prefix}-pcx-mixed-pngrev-1.pcx`, second: `openpuff-${prefix}-pcx-mixed-pngrev-2.png`, payload: `openpuff-${prefix}-pcx-mixed-png.payload.txt`},
                {tag: "BMP/PCX", first: `openpuff-${prefix}-pcx-mixed-bmp-1.bmp`, second: `openpuff-${prefix}-pcx-mixed-bmp-2.pcx`, payload: `openpuff-${prefix}-pcx-mixed-bmp.payload.txt`},
                {tag: "AIFF/PCX", first: `openpuff-${prefix}-pcx-mixed-aiff-1.aif`, second: `openpuff-${prefix}-pcx-mixed-aiff-2.pcx`, payload: `openpuff-${prefix}-pcx-mixed-aiff.payload.txt`}
            ]) {
                const first = readFixture(mixed.first);
                const second = readFixture(mixed.second);
                const expected = readFixture(mixed.payload);
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]),
                        pcxArgs(selected, {A: PCX_A}, "Medium", "Data only"));
                    bytes(`OpenPuff mixed ${mixed.tag} CFOP chain (${version}, ${selected})`, got.bytes, expected);
                    check(`OpenPuff mixed ${mixed.tag} CFOP chain stored file name (${version}, ${selected})`,
                        got.name === "openpuff-mixed-pcx.txt", `got ${got.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${mixed.tag} CFOP chain (${version})`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]),
                        pcxArgs(version, {A: PCX_A}, "Medium", "Data only")), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} mixed ${mixed.tag} chain with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]),
                        pcxArgs(other, {A: PCX_A}, "Medium", "Data only")), "generic");
            }
        }
    }

    // PDF vendor fixtures, content recognition, parser boundaries, ZIP/CFOP and mixed chains.
    {
        const PDF_A = "OpenPuff-Aiff-Alpha-94";
        const PDF_B = "Amber$Falcon-58";
        const PDF_C = "Jasper#Lantern-47";
        const PDF_DEC = "Cobalt!Lantern-84";
        const PDF_FAKE = "Saffron%Harbor-39";
        const PDF_W_A = "OpenPuff-Aiff-Alpha-95";
        const PDF_W_B = "Amber$Falcon-59";
        const PDF_W_C = "Jasper#Lantern-48";
        const PDF_W_DEC = "Cobalt!Lantern-85";
        const PDF_W_FAKE = "Saffron%Harbor-38";
        const readFixture = name => fs.readFileSync(new URL(name, fixtureDir));
        const pdfArgs = (version, p = {A: PDF_A}, level = "Medium", mode = "Auto") =>
            [p.A || "", p.B || "", p.C || "", level, version, mode];
        const pdfInvalid = "Carrier 1 must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.";

        function makeSyntheticPdf({objects = 1112, eol = "\r", header, before = "", after = "", suffix} = {}) {
            const head = header === undefined ? `%PDF-1.4${eol}` : header;
            const tail = suffix === undefined ? `%%EOF${eol}` : suffix;
            const parts = [head, before];
            for (let i = 1; i <= objects; i++) parts.push(`${i} 0 obj${eol}<<>>${eol}endobj${eol}`);
            parts.push(after, tail);
            return Buffer.from(parts.join(""), "latin1");
        }
        function makePdfStreamObject(num, data, opts = {}) {
            const raw = Buffer.from(data, "latin1");
            const dict = opts.dict || `<< /Length ${raw.length} >>`;
            return `${num} 0 obj\r${dict}\rstream\n${raw.toString("latin1")}\nendstream\rendobj\r`;
        }
        function flipPdfSelectedEols(buf, count = 512) {
            const out = Buffer.from(buf);
            let flipped = 0;
            for (let i = 0; i + 6 < out.length && flipped < count; i++) {
                if (out.toString("latin1", i, i + 6) === "endobj" && (out[i + 6] === 0x0d || out[i + 6] === 0x0a)) {
                    out[i + 6] = out[i + 6] === 0x0d ? 0x0a : 0x0d;
                    flipped++;
                    i += 6;
                }
            }
            return {bytes: out, flipped};
        }

        for (const fixture of pdfShapeFixtures) {
            const wrong = fixture.values[4] === "4.01" ? "4.00" : "4.01";
            const wrongValues = fixture.values.slice();
            wrongValues[4] = wrong;
            await expectOpenPuffThrow(`OpenPuff rejects ${fixture.id} with explicit wrong Version ${wrong}`,
                () => runOpFile(fixture.operation, readFixture(fixture.carrier), wrongValues), "generic");
        }

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            const a = readFixture(`openpuff-${prefix}-pdf-a.pdf`);
            const aPayload = readFixture(`openpuff-${prefix}-pdf-a.payload.txt`);
            const bcd = readFixture(`openpuff-${prefix}-pdf-bcd.pdf`);
            const bcdPayload = readFixture(`openpuff-${prefix}-pdf-bcd.payload.bin`);
            const chain1 = readFixture(`openpuff-${prefix}-pdf-chain-1.pdf`);
            const chain2 = readFixture(`openpuff-${prefix}-pdf-chain-2.pdf`);
            const chainZip = readFixture(`openpuff-${prefix}-pdf-chain.zip`);
            const chainPayload = readFixture(`openpuff-${prefix}-pdf-chain.payload.txt`);
            const decoy = readFixture(`openpuff-${prefix}-pdf-decoy.pdf`);
            const decoyRealPayload = readFixture(`openpuff-${prefix}-pdf-decoy-real.payload.txt`);
            const decoyFakePayload = readFixture(`openpuff-${prefix}-pdf-decoy-fake.payload.txt`);
            const shape = readFixture(`openpuff-${prefix}-pdf-shape.pdf`);

            const aData = await runOpFile("OpenPuff Extract", a, pdfArgs(version, {A: PDF_A}, "Medium", "Data only"));
            bytes(`OpenPuff ${version} PDF A Data only`, aData.bytes, aPayload);
            check(`OpenPuff ${version} PDF A Data only stored file name`, aData.name === "openpuff-pdf-note.txt", `got ${aData.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} PDF A carrier`,
                () => runOpFile("OpenPuff Extract", a, pdfArgs(version, {A: PDF_A}, "Medium", "Decoy only")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} PDF A carrier`,
                () => runOpFile("OpenPuff Extract", a, pdfArgs(version, {A: PDF_W_A})), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} PDF Medium carrier`,
                () => runOpFile("OpenPuff Extract", a, pdfArgs(version, {A: PDF_A}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PDF A carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", a, pdfArgs(other, {A: PDF_A})), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PDF shape with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", shape, pdfArgs(other)), "generic");

            const bcdGot = await runOpFile("OpenPuff Extract", bcd, pdfArgs(version, {A: PDF_A, B: PDF_B, C: PDF_C}, "Maximum"));
            bytes(`OpenPuff ${version} PDF BCD Maximum`, bcdGot.bytes, bcdPayload);
            check(`OpenPuff ${version} PDF BCD stored file name`, bcdGot.name === "openpuff-pdf-data.bin", `got ${bcdGot.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} PDF BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcd, pdfArgs(version, {A: PDF_W_A, B: PDF_B, C: PDF_C}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong B password on the ${version} PDF BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcd, pdfArgs(version, {A: PDF_A, B: PDF_W_B, C: PDF_C}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong C password on the ${version} PDF BCD carrier`,
                () => runOpFile("OpenPuff Extract", bcd, pdfArgs(version, {A: PDF_A, B: PDF_B, C: PDF_W_C}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} PDF Maximum carrier`,
                () => runOpFile("OpenPuff Extract", bcd, pdfArgs(version, {A: PDF_A, B: PDF_B, C: PDF_C}, "Medium")), "generic");

            const reversedZip = makeOpenPuffZip([
                {name: `openpuff-${prefix}-pdf-chain-2.pdf`, data: chain2},
                {name: `openpuff-${prefix}-pdf-chain-1.pdf`, data: chain1}
            ]);
            await expectOpenPuffThrow(`OpenPuff rejects a reversed ${version} PDF chain ZIP`,
                () => runOpFile("OpenPuff Extract", reversedZip, pdfArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a single ${version} PDF chain carrier`,
                () => runOpFile("OpenPuff Extract", chain1, pdfArgs(version)), "generic");
            const extraMiddle = T.openpuff.packCarriers([chain1, a, chain2]);
            await expectOpenPuffThrow(`OpenPuff rejects an extra middle carrier in the ${version} PDF chain`,
                () => runOpFile("OpenPuff Extract", extraMiddle, pdfArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PDF chain with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", chainZip, pdfArgs(other)), "generic");
            for (const selected of [version, "Auto"]) {
                const rowZip = makeOpenPuffZip([
                    {name: "note.txt", data: Buffer.from("ignore me")},
                    {name: "dir/", data: Buffer.alloc(0)},
                    {name: `openpuff-${prefix}-pdf-chain-2.pdf`, data: chain2}
                ]);
                const cfop = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, rowZip]), pdfArgs(selected));
                bytes(`OpenPuff CFOP row-1 PDF and row-2 ZIP expands in place (${version}, ${selected})`, cfop.bytes, chainPayload);
                check(`OpenPuff CFOP PDF row-2 ZIP stored file name (${version}, ${selected})`,
                    cfop.name === "openpuff-pdf-chain.txt", `got ${cfop.name}`);
            }
            const orderZip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignore")},
                {name: "folder/", data: Buffer.alloc(0)},
                {name: "first.dat", data: chain1},
                {name: "second.bin", data: chain2}
            ]);
            const orderGot = await runOpFile("OpenPuff Extract", orderZip, pdfArgs(version));
            bytes(`OpenPuff ZIP expands ${version} PDF chain entries in archive order`, orderGot.bytes, chainPayload);
            check(`OpenPuff ZIP PDF chain order stored file name (${version})`,
                orderGot.name === "openpuff-pdf-chain.txt", `got ${orderGot.name}`);

            for (const [tag, p, payload, stored, modes] of [
                ["decoy data", {A: PDF_DEC}, decoyRealPayload, "openpuff-pdf-real.txt", ["Auto", "Data only"]],
                ["decoy fake", {A: PDF_FAKE}, decoyFakePayload, "openpuff-pdf-fake.txt", ["Auto", "Decoy only"]]
            ]) {
                for (const mode of modes) {
                    const got = await runOpFile("OpenPuff Extract", decoy, pdfArgs(version, p, "Medium", mode));
                    bytes(`OpenPuff ${version} PDF ${tag} ${mode}`, got.bytes, payload);
                    check(`OpenPuff ${version} PDF ${tag} ${mode} stored file name`, got.name === stored, `got ${got.name}`);
                }
                const wrongMode = tag === "decoy data" ? "Decoy only" : "Data only";
                await expectOpenPuffThrow(`OpenPuff rejects ${version} PDF ${tag} in ${wrongMode} mode`,
                    () => runOpFile("OpenPuff Extract", decoy, pdfArgs(version, p, "Medium", wrongMode)), "generic");
                const wrongPwd = {A: tag === "decoy data" ? PDF_W_DEC : PDF_W_FAKE};
                await expectOpenPuffThrow(`OpenPuff rejects ${version} PDF ${tag} with a wrong password`,
                    () => runOpFile("OpenPuff Extract", decoy, pdfArgs(version, wrongPwd)), "generic");
                const otherPwd = {A: tag === "decoy data" ? PDF_FAKE : PDF_DEC};
                const streamMode = tag === "decoy data" ? "Data only" : "Decoy only";
                await expectOpenPuffThrow(`OpenPuff rejects ${version} PDF ${tag} with the other password in ${streamMode}`,
                    () => runOpFile("OpenPuff Extract", decoy, pdfArgs(version, otherPwd, "Medium", streamMode)), "generic");
            }

            for (const ext of ["pdf", "PDF", "Pdf", "txt", "bin", "zip"]) {
                const zip = makeOpenPuffZip([{name: `renamed.${ext}`, data: a}]);
                const got = await runOpFile("OpenPuff Extract", zip, pdfArgs(version));
                bytes(`OpenPuff ${version} PDF content named renamed.${ext} decodes by content`, got.bytes, aPayload);
                check(`OpenPuff ${version} PDF content named renamed.${ext} stored file name`,
                    got.name === "openpuff-pdf-note.txt", `got ${got.name}`);
            }
            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} PDF carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.pdf", data: a, flags: 1}]), pdfArgs(version)),
                "specific", "ZIP: The ZIP entry \"secret.pdf\" is encrypted.");
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} PDF carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.pdf", data: a, method: 12}]), pdfArgs(version)),
                "specific", "ZIP: The ZIP entry \"weird.pdf\" uses unsupported compression method 12.");
            const seventeen = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.pdf`, data: a}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} PDF carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeen), pdfArgs(version)),
                "specific", "too many carriers");
            const noPdfZip = makeOpenPuffZip([
                {name: "notes.pdf", data: Buffer.from("plain text, not PDF")},
                {name: "folder/", data: Buffer.alloc(0)}
            ]);
            await expectOpenPuffThrow(`OpenPuff ${version} ZIP with only a plain-text .pdf entry names no PDF entries`,
                () => runOpFile("OpenPuff Extract", noPdfZip, pdfArgs(version)), "specific", "no PDF entries");

            const damaged = flipPdfSelectedEols(a, 512);
            check(`OpenPuff ${version} PDF damaged-carrier test flips selected EOLs`, damaged.flipped === 512, String(damaged.flipped));
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PDF carrier with flipped selected bits`,
                () => runOpFile("OpenPuff Extract", damaged.bytes, pdfArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} PDF carrier with flipped selected bits in Auto`,
                () => runOpFile("OpenPuff Extract", damaged.bytes, pdfArgs("Auto")), "generic");
        }

        for (const tag of ["openpuff-401-a-rgba", "openpuff-401-pcx-a", "openpuff-401-aiff-a"]) {
            const fixture = fixtures.find(f => f.id === tag);
            if (!fixture) {
                report(`OpenPuff ${tag} content named .pdf stays on its own path`, "missing fixture");
                continue;
            }
            const carrier = readFixture(fixture.carrier);
            const payload = readFixture(fixture.payload);
            const zip = makeOpenPuffZip([{name: `looks-like-${fixture.id}.pdf`, data: carrier}]);
            const got = await runOpFile("OpenPuff Extract", zip, fixture.values);
            bytes(`OpenPuff ${fixture.id} content named .pdf stays on its own path`, got.bytes, payload);
            check(`OpenPuff ${fixture.id} content named .pdf stored file name`, got.name === fixture.storedName, `got ${got.name}`);
        }

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            for (const mixed of [
                {tag: "PDF/PNG", first: `openpuff-${prefix}-pdf-mixed-png-1.pdf`, second: `openpuff-${prefix}-pdf-mixed-png-2.png`, payload: `openpuff-${prefix}-pdf-mixed-png.payload.txt`},
                {tag: "PNG/PDF", first: `openpuff-${prefix}-pdf-mixed-pngrev-1.png`, second: `openpuff-${prefix}-pdf-mixed-pngrev-2.pdf`, payload: `openpuff-${prefix}-pdf-mixed-pngrev.payload.txt`},
                {tag: "PDF/BMP", first: `openpuff-${prefix}-pdf-mixed-bmp-1.pdf`, second: `openpuff-${prefix}-pdf-mixed-bmp-2.bmp`, payload: `openpuff-${prefix}-pdf-mixed-bmp.payload.txt`},
                {tag: "PDF/AIFF", first: `openpuff-${prefix}-pdf-mixed-aiff-1.pdf`, second: `openpuff-${prefix}-pdf-mixed-aiff-2.aif`, payload: `openpuff-${prefix}-pdf-mixed-aiff.payload.txt`},
                {tag: "PDF/PCX", first: `openpuff-${prefix}-pdf-mixed-pcx-1.pdf`, second: `openpuff-${prefix}-pdf-mixed-pcx-2.pcx`, payload: `openpuff-${prefix}-pdf-mixed-pcx.payload.txt`}
            ]) {
                const first = readFixture(mixed.first);
                const second = readFixture(mixed.second);
                const expected = readFixture(mixed.payload);
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), pdfArgs(selected));
                    bytes(`OpenPuff mixed ${mixed.tag} CFOP chain (${version}, ${selected})`, got.bytes, expected);
                    check(`OpenPuff mixed ${mixed.tag} CFOP chain stored file name (${version}, ${selected})`,
                        got.name === "openpuff-mixed-pdf.txt", `got ${got.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${mixed.tag} CFOP chain (${version})`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]), pdfArgs(version)), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} mixed ${mixed.tag} chain with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), pdfArgs(other)), "generic");
            }
        }

        // Content recognition and syntax routing: header presence/version, headerless and prefix cases.
        await expectOpenPuffThrow("OpenPuff rejects a 1-byte % input as a non-carrier",
            () => runOpFile("OpenPuff Extract", Buffer.from("%"), pdfArgs("Auto")), "specific", pdfInvalid);
        await expectOpenPuffThrow("OpenPuff rejects a lone headerless obj without end marker as a non-carrier",
            () => runOpFile("OpenPuff Extract", Buffer.from("1 0 obj\r"), pdfArgs("Auto")), "specific", pdfInvalid);
        await expectOpenPuffThrow("OpenPuff routes a short %PDF- prefix to the PDF parser",
            () => runOpFile("OpenPuff Extract", Buffer.from("%PDF-"), pdfArgs("Auto")), "specific", "PDF has no selectable bit positions");
        await expectOpenPuffThrow("OpenPuff routes a headerless indirect object and endobj to the PDF parser",
            () => runOpFile("OpenPuff Extract", Buffer.from("1 0 obj\rendobj\r"), pdfArgs("Auto")), "specific", "PDF carrier capacity at Minimum");
        await expectOpenPuffThrow("OpenPuff does not reclassify a BM file as PDF solely because it contains %PDF-",
            () => runOpFile("OpenPuff Extract", Buffer.concat([Buffer.from("BM"), Buffer.from("%PDF-1.4\r1 0 obj\rendobj\r")]), pdfArgs("Auto")), "specific", "Bitmap");

        const plainPdf8684 = makeSyntheticPdf({objects: 4342});
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff reaches the generic error for a plain valid PDF (${selected})`,
                () => runOpFile("OpenPuff Extract", plainPdf8684, pdfArgs(selected)), "generic");
        }
        const plainWithTrailing = Buffer.concat([plainPdf8684, Buffer.from("TRAILING-BYTE-AFTER-EOF\r%%EOF\n", "latin1")]);
        await expectOpenPuffThrow("OpenPuff accepts trailing bytes and duplicate %%EOF on a plain PDF",
            () => runOpFile("OpenPuff Extract", plainWithTrailing, pdfArgs("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff accepts a plain PDF with no %%EOF marker",
            () => runOpFile("OpenPuff Extract", makeSyntheticPdf({objects: 4342, suffix: ""}), pdfArgs("Auto")), "generic");
        for (const [tag, header] of [
            ["short %PDF- header", "%PDF-\r"],
            ["non-numeric version", "%PDF-ab\r"],
            ["headerless indirect objects", ""]
        ]) {
            await expectOpenPuffThrow(`OpenPuff accepts a plain PDF with ${tag}`,
                () => runOpFile("OpenPuff Extract", makeSyntheticPdf({objects: 1112, header}), pdfArgs("Auto")), "generic");
        }
        const literalSkipped = makeSyntheticPdf({
            objects: 1112,
            before: "1 0 obj\r(literal obj\r endobj\r) <6f626a> /endobj /obj\r<<>>\rendobj\r"
        });
        await expectOpenPuffThrow("OpenPuff skips literal strings, hex strings and names containing obj/endobj text",
            () => runOpFile("OpenPuff Extract", literalSkipped, pdfArgs("4.01")), "generic");

        const weirdChunks = [
            Buffer.from("JUNK\n%PDF-9.9\r", "latin1"),
            Buffer.from("1 0 obj\r<< /Type /Catalog /Filter /BogusDecode /DecodeParms << /Predictor 99 >> /Encrypt 9 0 R >>\r(literal obj\r endobj\r) <6f626a> /endobj /obj\r<<>>\rendobj\r", "latin1"),
            Buffer.from(makePdfStreamObject(2, "fake obj\r\nfake endstream\r\n"), "latin1"),
            Buffer.from(makePdfStreamObject(3, "obj\r\n", {dict: "<< /Length 4 0 R >>"}), "latin1"),
            Buffer.from("4 0 obj\r123\rendobj\r", "latin1"),
            Buffer.from("xref garbage trailer << /Size 1 >> startxref notanumber\r", "latin1")
        ];
        for (let i = 5; i <= 4342; i++) weirdChunks.push(Buffer.from(`${i} 0 obj\r<<>>\rendobj\r`, "latin1"));
        weirdChunks.push(Buffer.from("TRAILING-BYTE-AFTER-EOF\r%%EOF\n", "latin1"));
        const acceptedWeird = Buffer.concat(weirdChunks);
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff accepts malformed xref/filter/encrypt, string and stream markers and indirect /Length (${selected})`,
                () => runOpFile("OpenPuff Extract", acceptedWeird, pdfArgs(selected)), "generic");
        }

        const malformedPdf = [
            ["unclosed object", "%PDF-1.4\r1 0 obj\r<<>>\r", "unclosed object"],
            ["unmatched endobj", "%PDF-1.4\rendobj\r", "has no open object"],
            ["trailing object after %%EOF", "%PDF-1.4\r1 0 obj\rendobj\r%%EOF\r2 0 obj\rendobj\r", "trailing object token 'obj'"],
            ["comment obj tokenized", "%PDF-1.4\r% fake obj\r", "unclosed object"],
            ["stray comment endstream ignored", "%PDF-1.4\r% fake endstream\r", "no selectable bit positions"],
            ["stream bare CR EOL", "%PDF-1.4\r1 0 obj\r<< /Length 1 >>\rstream\rx\rendstream\rendobj\r", "must be followed by LF or CRLF"],
            ["stream missing /Length", "%PDF-1.4\r1 0 obj\r<<>>\nstream\nx\nendstream\rendobj\r", "is missing /Length"],
            ["stream /Length mismatch", "%PDF-1.4\r1 0 obj\r<< /Length 5 >>\nstream\nx\nendstream\rendobj\r", "does not end at endstream"],
            ["stream /Length overflow", "%PDF-1.4\r1 0 obj\r<< /Length 999999 >>\nstream\nx\nendstream\rendobj\r", "overflows the end of file"],
            ["stream /Length over limit", "%PDF-1.4\r1 0 obj\r<< /Length 268435457 >>\nstream\nx\nendstream\rendobj\r", "invalid or over-limit /Length"],
            ["indirect /Length missing endstream", "%PDF-1.4\r1 0 obj\r<< /Length 2 0 R >>\nstream\nx\nendobj\r", "is missing endstream"],
            ["nested literal string over limit", `%PDF-1.4\r1 0 obj\r${"(".repeat(1025)}${")".repeat(1025)}\rendobj\r`, "nesting depth exceeds local limit"],
            ["zero selected positions", "%PDF-1.4\r", "no selectable bit positions"]
        ];
        for (const [tag, text, fragment] of malformedPdf) {
            for (const selected of ["Auto", "4.01", "4.00"]) {
                await expectOpenPuffThrow(`OpenPuff rejects malformed PDF (${tag}, ${selected}) specifically`,
                    () => runOpFile("OpenPuff Extract", Buffer.from(text, "latin1"), pdfArgs(selected)), "specific", fragment);
            }
        }

        const capacityCases = [
            {label: "S=2222", buf: makeSyntheticPdf({objects: 1111}), expect: {Auto: "capacity", "4.01": "capacity", "4.00": "capacity"}},
            {label: "S=2223", buf: makeSyntheticPdf({objects: 1110, after: makePdfStreamObject(99999, "x")}), expect: {Auto: "generic", "4.01": "generic", "4.00": "capacity"}},
            {label: "S=8683", buf: makeSyntheticPdf({objects: 4340, after: makePdfStreamObject(99999, "x")}), expect: {Auto: "generic", "4.01": "generic", "4.00": "capacity"}},
            {label: "S=8684", buf: makeSyntheticPdf({objects: 4342}), expect: {Auto: "generic", "4.01": "generic", "4.00": "generic"}}
        ];
        for (const cap of capacityCases) {
            for (const selected of ["Auto", "4.01", "4.00"]) {
                if (cap.expect[selected] === "generic") {
                    await expectOpenPuffThrow(`OpenPuff PDF capacity boundary ${cap.label} reaches generic (${selected})`,
                        () => runOpFile("OpenPuff Extract", cap.buf, pdfArgs(selected)), "generic");
                } else {
                    await expectOpenPuffThrow(`OpenPuff PDF capacity boundary ${cap.label} fails at Minimum (${selected})`,
                        () => runOpFile("OpenPuff Extract", cap.buf, pdfArgs(selected)), "specific", "PDF carrier capacity at Minimum");
                }
            }
        }
    }

    // SWF vendor fixtures, content recognition, parser boundaries, ZIP/CFOP and mixed chains.
    {
        const SWF_A = "OpenPuff-Aiff-Alpha-94";
        const SWF_B = "Amber$Falcon-58";
        const SWF_C = "Jasper#Lantern-47";
        const SWF_DEC = "Cobalt!Lantern-84";
        const SWF_FAKE = "Saffron%Harbor-39";
        const SWF_W_A = "Wrong-Swift-Alpha-99";
        const SWF_W_B = "Wrong-Swift-Beta-99";
        const SWF_W_C = "Wrong-Swift-Gamma-99";
        const swfRead = name => fs.readFileSync(new URL(name, fixtureDir));
        const swfArgs = (version, p = {A: SWF_A}, level = "Medium", mode = "Auto") =>
            [p.A || "", p.B || "", p.C || "", level, version, mode];
        const swfInvalid = "Carrier 1 must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.";
        const swfBinaryInvalid = "Input must be a binary PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP stream.";

        function swfOf(body) {
            const out = Buffer.alloc(8 + body.length);
            out.write("FWS", 0, "latin1");
            out[3] = 10;
            out.writeUInt32LE(out.length, 4);
            Buffer.from(body).copy(out, 8);
            return out;
        }
        function swfShortTag(code, len) {
            const header = (code << 6) | (len & 0x3f);
            return Buffer.from([header & 0xff, (header >> 8) & 0xff]);
        }
        function makeSwfPlainEnough() {
            const shapePayload = Buffer.concat([Buffer.from([0, 0]), Buffer.from([0x78, 0, 0, 0, 0, 0, 0, 0, 0])]);
            const shapeTag = Buffer.concat([swfShortTag(2, shapePayload.length), shapePayload]);
            const parts = [Buffer.from([0x78, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.alloc(4)];
            for (let i = 0; i < 1241; i++) parts.push(shapeTag);
            parts.push(Buffer.from([0, 0]));
            return swfOf(Buffer.concat(parts));
        }
        function flipSwfSelectedBits(buf) {
            const out = Buffer.from(buf);
            let flipped = 0;
            function flipRectPadding(start) {
                const nbits = out[start] >>> 3;
                const rectBits = 5 + 4 * nbits;
                const rectBytes = Math.ceil(rectBits / 8);
                const pad = rectBytes * 8 - rectBits;
                for (let bit = 0; bit < pad; bit++) {
                    out[start + rectBytes - 1] ^= 1 << bit;
                    flipped++;
                }
            }
            flipRectPadding(8);
            const stageBytes = Math.ceil((5 + 4 * (out[8] >>> 3)) / 8);
            let tagPos = 8 + stageBytes + 4;
            while (tagPos + 2 <= out.length) {
                const header = out.readUInt16LE(tagPos);
                const code = header >>> 6;
                let len = header & 0x3f;
                tagPos += 2;
                if (len === 0x3f) {
                    len = out.readUInt32LE(tagPos);
                    tagPos += 4;
                }
                const payloadStart = tagPos;
                const payloadEnd = payloadStart + len;
                if (payloadEnd > out.length) break;
                if ([2, 22, 32, 83].includes(code) && len > 2) flipRectPadding(payloadStart + 2);
                if (code === 14 && len > 7 && ((out[payloadStart + 2] >>> 4) & 0x0f) === 2) {
                    const frames = [];
                    let p = payloadStart + 7;
                    while (p + 4 <= payloadEnd) {
                        const b0 = out[p], b1 = out[p + 1], b2 = out[p + 2], b3 = out[p + 3];
                        if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) break;
                        const ver = (b1 >>> 3) & 3, layer = (b1 >>> 1) & 3, protection = b1 & 1;
                        if (layer !== 1 || ver === 1 || protection !== 1) break;
                        const bitrateIndex = (b2 >>> 4) & 0x0f, rateIndex = (b2 >>> 2) & 3, pad = (b2 >>> 1) & 1;
                        const table = ver === 3 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
                            : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
                        const rates = ver === 3 ? [44100, 48000, 32000] : ver === 2 ? [22050, 24000, 16000] : [11025, 12000, 8000];
                        const bitrate = table[bitrateIndex], rate = rateIndex < 3 ? rates[rateIndex] : 0;
                        if (!bitrate || !rate) break;
                        const frameLen = Math.floor((ver === 3 ? 144 : 72) * bitrate * 1000 / rate) + pad;
                        if (frameLen < 4 || p + frameLen > payloadEnd) break;
                        const mono = (b3 >>> 6) === 3;
                        const sideLen = ver === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
                        if (4 + sideLen > frameLen) break;
                        frames.push({start: p, frameLen, mainStart: p + 4 + sideLen});
                        p += frameLen;
                    }
                    for (let fi = 0; fi < frames.length - 1 && flipped < 512; fi++) {
                        const frame = frames[fi];
                        for (let off = frame.mainStart + 1; off < frame.start + frame.frameLen && flipped < 512; off++) {
                            const take = Math.min(8, 512 - flipped);
                            out[off] ^= (1 << take) - 1;
                            flipped += take;
                        }
                    }
                }
                if (code === 0) break;
                tagPos = payloadEnd;
            }
            return {bytes: out, flipped};
        }

        for (const fixture of fixtures.filter(f => f.id.includes("-swf-") && f.shape)) {
            const wrong = fixture.values[4] === "4.01" ? "4.00" : "4.01";
            const wrongValues = fixture.values.slice();
            wrongValues[4] = wrong;
            await expectOpenPuffThrow(`OpenPuff rejects ${fixture.id} with explicit wrong Version ${wrong}`,
                () => runOpFile(fixture.operation, swfRead(fixture.carrier), wrongValues), "generic");
        }

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            const a = swfRead(`openpuff-${prefix}-swf-a.swf`);
            const aPayload = swfRead(`openpuff-${prefix}-swf-a.payload.txt`);
            const bcd = swfRead(`openpuff-${prefix}-swf-bcd.swf`);
            const bcdPayload = swfRead(`openpuff-${prefix}-swf-bcd.payload.bin`);
            const chain1 = swfRead(`openpuff-${prefix}-swf-chain-1.swf`);
            const chain2 = swfRead(`openpuff-${prefix}-swf-chain-2.swf`);
            const chainZip = swfRead(`openpuff-${prefix}-swf-chain.zip`);
            const chainPayload = swfRead(`openpuff-${prefix}-swf-chain.payload.txt`);
            const decoy = swfRead(`openpuff-${prefix}-swf-decoy.swf`);
            const decoyRealPayload = swfRead(`openpuff-${prefix}-swf-decoy-real.payload.txt`);
            const decoyFakePayload = swfRead(`openpuff-${prefix}-swf-decoy-fake.payload.txt`);
            const shape = swfRead(`openpuff-${prefix}-swf-shape.swf`);

            const aData = await runOpFile("OpenPuff Extract", a, swfArgs(version, {A: SWF_A}, "Medium", "Data only"));
            bytes(`OpenPuff ${version} SWF A Data only`, aData.bytes, aPayload);
            check(`OpenPuff ${version} SWF A Data only stored file name`, aData.name === "openpuff-swf-note.txt", `got ${aData.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} SWF A carrier`,
                () => runOpFile("OpenPuff Extract", a, swfArgs(version, {A: SWF_A}, "Medium", "Decoy only")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} SWF A carrier`,
                () => runOpFile("OpenPuff Extract", a, swfArgs(version, {A: SWF_W_A})), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} SWF Medium carrier`,
                () => runOpFile("OpenPuff Extract", a, swfArgs(version, {A: SWF_A}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} SWF A carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", a, swfArgs(other, {A: SWF_A})), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} SWF shape with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", shape, swfArgs(other)), "generic");

            const bcdGot = await runOpFile("OpenPuff Extract", bcd, swfArgs(version, {A: SWF_A, B: SWF_B, C: SWF_C}, "Maximum"));
            bytes(`OpenPuff ${version} SWF BCD Maximum`, bcdGot.bytes, bcdPayload);
            check(`OpenPuff ${version} SWF BCD stored file name`, bcdGot.name === "openpuff-swf-data.bin", `got ${bcdGot.name}`);
            for (const [tag, pw, level, selectedVersion] of [
                ["missing B/C", {A: SWF_A}, "Maximum", version],
                ["missing C", {A: SWF_A, B: SWF_B}, "Maximum", version],
                ["wrong A", {A: SWF_W_A, B: SWF_B, C: SWF_C}, "Maximum", version],
                ["wrong B", {A: SWF_A, B: SWF_W_B, C: SWF_C}, "Maximum", version],
                ["wrong C", {A: SWF_A, B: SWF_B, C: SWF_W_C}, "Maximum", version],
                ["wrong level", {A: SWF_A, B: SWF_B, C: SWF_C}, "Medium", version],
                ["wrong explicit version", {A: SWF_A, B: SWF_B, C: SWF_C}, "Maximum", other]
            ]) {
                await expectOpenPuffThrow(`OpenPuff rejects ${version} SWF BCD ${tag}`,
                    () => runOpFile("OpenPuff Extract", bcd, swfArgs(selectedVersion, pw, level)), "generic");
            }
            for (const selected of [version, "Auto"]) {
                const cfopBcd = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([bcd]),
                    swfArgs(selected, {A: SWF_A, B: SWF_B, C: SWF_C}, "Maximum"));
                bytes(`OpenPuff ${version} SWF BCD CFOP (${selected})`, cfopBcd.bytes, bcdPayload);
                check(`OpenPuff ${version} SWF BCD CFOP stored file name (${selected})`,
                    cfopBcd.name === "openpuff-swf-data.bin", `got ${cfopBcd.name}`);
            }

            for (const selected of [version, "Auto"]) {
                const chainGot = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]), swfArgs(selected));
                bytes(`OpenPuff ${version} SWF chain CFOP (${selected})`, chainGot.bytes, chainPayload);
                check(`OpenPuff ${version} SWF chain CFOP stored file name (${selected})`,
                    chainGot.name === "openpuff-swf-chain.txt", `got ${chainGot.name}`);
            }
            await expectOpenPuffThrow(`OpenPuff rejects the reversed ${version} SWF chain`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain2, chain1]), swfArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} SWF chain carrier 1 alone`,
                () => runOpFile("OpenPuff Extract", chain1, swfArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} SWF chain carrier 2 alone`,
                () => runOpFile("OpenPuff Extract", chain2, swfArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} SWF chain with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", chainZip, swfArgs(other)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects an extra different carrier in the middle of the ${version} SWF chain`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, a, chain2]), swfArgs(version)), "generic");
            const extraEnd = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2, a]), swfArgs(version));
            bytes(`OpenPuff ${version} SWF chain ignores an extra trailing carrier as recovered`, extraEnd.bytes, chainPayload);
            check(`OpenPuff ${version} SWF chain extra trailing carrier stored file name`,
                extraEnd.name === "openpuff-swf-chain.txt", `got ${extraEnd.name}`);

            const swfZipJunk = makeOpenPuffZip([
                {name: "junk-before.txt", data: Buffer.from("ignore me")},
                {name: "chain-1.swf", data: chain1},
                {name: "readme.bin", data: Buffer.from([1, 2, 3, 4])},
                {name: "chain-2.swf", data: chain2},
                {name: "junk-after.txt", data: Buffer.from("ignore me too")}
            ]);
            const swfZipDeflated = makeOpenPuffZip([
                {name: "chain-1.swf", data: chain1, method: 8},
                {name: "chain-2.swf", data: chain2, method: 8}
            ]);
            const swfZipReversed = makeOpenPuffZip([
                {name: "chain-2.swf", data: chain2},
                {name: "chain-1.swf", data: chain1}
            ]);
            for (const selected of [version, "Auto"]) {
                const junkZipGot = await runOpFile("OpenPuff Extract", swfZipJunk, swfArgs(selected));
                bytes(`OpenPuff ${version} SWF ZIP skips junk and keeps entry order (${selected})`, junkZipGot.bytes, chainPayload);
                check(`OpenPuff ${version} SWF ZIP junk skipped stored file name (${selected})`,
                    junkZipGot.name === "openpuff-swf-chain.txt", `got ${junkZipGot.name}`);
            }
            const deflatedZipGot = await runOpFile("OpenPuff Extract", swfZipDeflated, swfArgs(version));
            bytes(`OpenPuff ${version} SWF ZIP deflated entries`, deflatedZipGot.bytes, chainPayload);
            check(`OpenPuff ${version} SWF ZIP deflated stored file name`,
                deflatedZipGot.name === "openpuff-swf-chain.txt", `got ${deflatedZipGot.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects reversed SWF chain entries in a ${version} ZIP`,
                () => runOpFile("OpenPuff Extract", swfZipReversed, swfArgs(version)), "generic");
            const singleZip = makeOpenPuffZip([{name: "a.swf", data: a}]);
            const singleZipGot = await runOpFile("OpenPuff Extract", singleZip, swfArgs(version));
            bytes(`OpenPuff ${version} single SWF A in ZIP`, singleZipGot.bytes, aPayload);
            check(`OpenPuff ${version} single SWF A in ZIP stored file name`,
                singleZipGot.name === "openpuff-swf-note.txt", `got ${singleZipGot.name}`);
            for (const selected of [version, "Auto"]) {
                const cfopRowGot = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([swfZipJunk]), swfArgs(selected));
                bytes(`OpenPuff ${version} SWF CFOP row containing ZIP expands in place (${selected})`,
                    cfopRowGot.bytes, chainPayload);
                check(`OpenPuff ${version} SWF CFOP ZIP row stored file name (${selected})`,
                    cfopRowGot.name === "openpuff-swf-chain.txt", `got ${cfopRowGot.name}`);
            }
            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} SWF carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.swf", data: a, flags: 1}]), swfArgs(version)),
                "specific", "secret.swf");
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} SWF carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.swf", data: a, method: 12}]), swfArgs(version)),
                "specific", "weird.swf");
            const seventeenSwf = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.swf`, data: a}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} SWF carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenSwf), swfArgs(version)),
                "specific", "too many carriers");
            await expectOpenPuffThrow(`OpenPuff ${version} ZIP with only a plain-text .swf entry names no SWF entries`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "notes.swf", data: Buffer.from("plain text, not SWF")}]), swfArgs(version)),
                "specific", "no SWF entries");

            for (const [tag, p, payload, stored, modes] of [
                ["decoy data", {A: SWF_DEC}, decoyRealPayload, "openpuff-swf-real.txt", ["Auto", "Data only"]],
                ["decoy fake", {A: SWF_FAKE}, decoyFakePayload, "openpuff-swf-fake.txt", ["Auto", "Decoy only"]]
            ]) {
                for (const mode of modes) {
                    const got = await runOpFile("OpenPuff Extract", decoy, swfArgs(version, p, "Medium", mode));
                    bytes(`OpenPuff ${version} SWF ${tag} ${mode}`, got.bytes, payload);
                    check(`OpenPuff ${version} SWF ${tag} ${mode} stored file name`, got.name === stored, `got ${got.name}`);
                }
                const wrongMode = tag === "decoy data" ? "Decoy only" : "Data only";
                await expectOpenPuffThrow(`OpenPuff rejects ${version} SWF ${tag} in ${wrongMode} mode`,
                    () => runOpFile("OpenPuff Extract", decoy, swfArgs(version, p, "Medium", wrongMode)), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects ${version} SWF ${tag} with a wrong password`,
                    () => runOpFile("OpenPuff Extract", decoy, swfArgs(version, {A: SWF_W_A}, "Medium", "Auto")), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects ${version} SWF ${tag} with a wrong bit level`,
                    () => runOpFile("OpenPuff Extract", decoy, swfArgs(version, p, "High", "Auto")), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects ${version} SWF ${tag} with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", decoy, swfArgs(other, p, "Medium", "Auto")), "generic");
            }

            const damaged = flipSwfSelectedBits(a);
            check(`OpenPuff ${version} SWF damaged-carrier test flips 512 selected bits`,
                damaged.flipped === 512, String(damaged.flipped));
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} SWF carrier with flipped selected bits`,
                () => runOpFile("OpenPuff Extract", damaged.bytes, swfArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} SWF carrier with flipped selected bits in Auto`,
                () => runOpFile("OpenPuff Extract", damaged.bytes, swfArgs("Auto")), "generic");

            for (const mixed of [
                {kind: "png", ext1: "swf", ext2: "png", tag: "SWF/PNG"},
                {kind: "pngrev", ext1: "png", ext2: "swf", tag: "PNG/SWF"},
                {kind: "jpeg", ext1: "swf", ext2: "jpg", tag: "SWF/JPEG"},
                {kind: "bmp", ext1: "swf", ext2: "bmp", tag: "SWF/BMP"},
                {kind: "aiff", ext1: "swf", ext2: "aif", tag: "SWF/AIFF"},
                {kind: "pcx", ext1: "swf", ext2: "pcx", tag: "SWF/PCX"},
                {kind: "pdf", ext1: "swf", ext2: "pdf", tag: "SWF/PDF"},
                {kind: "flv", ext1: "swf", ext2: "flv", tag: "SWF/FLV"}
            ]) {
                const first = swfRead(`openpuff-${prefix}-swf-mixed-${mixed.kind}-1.${mixed.ext1}`);
                const second = swfRead(`openpuff-${prefix}-swf-mixed-${mixed.kind}-2.${mixed.ext2}`);
                const expected = swfRead(`openpuff-${prefix}-swf-mixed-${mixed.kind}.payload.txt`);
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), swfArgs(selected));
                    bytes(`OpenPuff mixed ${mixed.tag} CFOP chain (${version}, ${selected})`, got.bytes, expected);
                    check(`OpenPuff mixed ${mixed.tag} CFOP chain stored file name (${version}, ${selected})`,
                        got.name === "openpuff-mixed-swf.txt", `got ${got.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${mixed.tag} CFOP chain (${version})`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]), swfArgs(version)), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} mixed ${mixed.tag} chain with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), swfArgs(other)), "generic");
            }
        }

        const plainSwf = makeSwfPlainEnough();
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff reaches the generic error for a plain valid synthetic SWF (${selected})`,
                () => runOpFile("OpenPuff Extract", plainSwf, swfArgs(selected)), "generic");
        }
        const minimalSwf = swfOf(Buffer.from([0x00, 0, 0, 0, 0, 0, 0]));
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff synthetic SWF with zero Minimum capacity is too small (${selected})`,
                () => runOpFile("OpenPuff Extract", minimalSwf, swfArgs(selected)), "specific", "SWF carrier capacity at Minimum");
        }
        const swfBase = swfRead("openpuff-401-swf-a.swf");
        const swfLenLong = Buffer.from(swfBase); swfLenLong.writeUInt32LE(swfBase.length + 1, 4);
        const swfLenShort = Buffer.from(swfBase); swfLenShort.writeUInt32LE(swfBase.length - 1, 4);
        const swfLenZero = Buffer.from(swfBase); swfLenZero.writeUInt32LE(0, 4);
        const swfCws = Buffer.from(swfBase); swfCws.write("CWS", 0, "latin1");
        const swfZws = Buffer.from(swfBase); swfZws.write("ZWS", 0, "latin1");
        const swfBadSig = Buffer.from(swfBase); swfBadSig.write("XWS", 0, "latin1");
        const swfHeader5 = Buffer.from([0x00, 0, 0, 0, 0]);
        const swfMalformed = [
            ["3-byte FWS header", Buffer.from("FWS", "latin1"), "Carrier 1: SWF truncated header"],
            ["3-byte CWS header", Buffer.from("CWS", "latin1"), "Carrier 1: SWF truncated header"],
            ["3-byte ZWS header", Buffer.from("ZWS", "latin1"), "Carrier 1: SWF truncated header"],
            ["fileLength too long", swfLenLong, "SWF declared fileLength"],
            ["fileLength too short", swfLenShort, "SWF declared fileLength"],
            ["fileLength zero", swfLenZero, "SWF declared fileLength"],
            ["truncated tail", swfBase.subarray(0, swfBase.length - 1), "SWF declared fileLength"],
            ["compressed CWS", swfCws, "compressed CWS signature is unsupported"],
            ["compressed ZWS", swfZws, "compressed ZWS signature is unsupported"],
            ["truncated stage RECT", swfOf(Buffer.from([0x78])), "SWF truncated stage RECT"],
            ["truncated frame fields", swfOf(Buffer.from([0x00])), "truncated frame rate/frame count"],
            ["missing End tag", swfOf(swfHeader5), "without an End tag"],
            ["truncated short tag header", swfOf(Buffer.from([0x00, 0, 0, 0, 0, 0x00])), "truncated tag header"],
            ["truncated long tag length", swfOf(Buffer.concat([swfHeader5, swfShortTag(0, 0x3f), Buffer.from([1, 2])])), "truncated long tag length"],
            ["tag overrun", swfOf(Buffer.concat([swfHeader5, swfShortTag(1, 3)])), "overruns file"],
            ["shape payload too short", swfOf(Buffer.concat([swfHeader5, swfShortTag(2, 1), Buffer.from([0])])), "shape tag 2 payload too short"],
            ["shape RECT truncated", swfOf(Buffer.concat([swfHeader5, swfShortTag(2, 3), Buffer.from([0, 0, 0x78])])), "truncated shape tag 2 payload RECT"],
            ["DefineSound payload too short", swfOf(Buffer.concat([swfHeader5, swfShortTag(14, 6), Buffer.alloc(6)])), "DefineSound tag payload too short"]
        ];
        for (const [tag, buf, fragment] of swfMalformed) {
            for (const selected of ["Auto", "4.01", "4.00"]) {
                await expectOpenPuffThrow(`OpenPuff rejects malformed SWF (${tag}, ${selected}) specifically`,
                    () => runOpFile("OpenPuff Extract", buf, swfArgs(selected)), "specific", fragment);
            }
        }
        await expectOpenPuffThrow("OpenPuff rejects a non-SWF signature XWS as an invalid carrier",
            () => runOpFile("OpenPuff Extract", swfBadSig, swfArgs("Auto")), "specific", swfInvalid);
        await expectOpenPuffThrow("OpenPuff rejects a 1-byte F input as a non-carrier, not SWF",
            () => runOpFile("OpenPuff Extract", Buffer.from("F", "latin1"), swfArgs("Auto")), "specific", swfInvalid);
        await expectOpenPuffThrow("OpenPuff rejects a 2-byte FW input as a non-carrier, not SWF",
            () => runOpFile("OpenPuff Extract", Buffer.from("FW", "latin1"), swfArgs("Auto")), "specific", swfInvalid);
        await expectOpenPuffThrow("OpenPuff rejects a non-binary SWF-stream input with the binary stream message",
            () => T.openpuff.extractInput("not a binary stream", {passwordA: SWF_A, passwordB: "", passwordC: "", bitLevel: "Medium", version: "Auto", mode: "Auto"}),
            "specific", swfBinaryInvalid);
    }

    // TGA vendor fixtures, content recognition, parser boundaries, ZIP/CFOP and mixed chains.
    {
        const TGA_A = "OpenPuff-Aiff-Alpha-94";
        const TGA_B = "Amber$Falcon-58";
        const TGA_C = "Jasper#Lantern-47";
        const TGA_DEC = "Cobalt!Lantern-84";
        const TGA_FAKE = "Saffron%Harbor-39";
        const TGA_W_A = "OpenPuff-Aiff-Alpha-95";
        const TGA_W_B = "Amber$Falcon-59";
        const TGA_W_C = "Jasper#Lantern-48";
        const TGA_W_DEC = "Cobalt!Lantern-85";
        const TGA_W_FAKE = "Saffron%Harbor-38";
        const tgaRead = name => fs.readFileSync(new URL(name, fixtureDir));
        const tgaArgs = (version, p = {A: TGA_A}, level = "Medium", mode = "Auto") =>
            [p.A || "", p.B || "", p.C || "", level, version, mode];
        const tgaInvalid = "Carrier 1 must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.";
        const tgaBinaryInvalid = "Input must be a binary PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP stream.";

        function makeTgaHeader(o = {}) {
            const h = Buffer.alloc(18);
            h[0] = o.idLength == null ? 0 : o.idLength;
            h[1] = o.colorMapType == null ? 0 : o.colorMapType;
            h[2] = o.imageType == null ? 2 : o.imageType;
            h.writeUInt16LE(o.colorMapFirstEntry == null ? 0 : o.colorMapFirstEntry, 3);
            h.writeUInt16LE(o.colorMapLength == null ? 0 : o.colorMapLength, 5);
            h[7] = o.colorMapEntrySize == null ? 0 : o.colorMapEntrySize;
            h.writeUInt16LE(o.xOrigin == null ? 0 : o.xOrigin, 8);
            h.writeUInt16LE(o.yOrigin == null ? 0 : o.yOrigin, 10);
            h.writeUInt16LE(o.width == null ? 64 : o.width, 12);
            h.writeUInt16LE(o.height == null ? 64 : o.height, 14);
            h[16] = o.pixelDepth == null ? 24 : o.pixelDepth;
            h[17] = o.descriptor == null ? 0 : o.descriptor;
            return h;
        }
        function makePlainTga(o = {}) {
            const width = o.width == null ? 64 : o.width;
            const height = o.height == null ? 64 : o.height;
            const imageType = o.imageType == null ? 2 : o.imageType;
            const pixelDepth = o.pixelDepth == null ? 24 : o.pixelDepth;
            const bpp = pixelDepth / 8;
            const h = makeTgaHeader({
                width, height, imageType, pixelDepth, idLength: o.idLength,
                colorMapType: o.colorMapType, colorMapFirstEntry: o.colorMapFirstEntry,
                colorMapLength: o.colorMapLength, colorMapEntrySize: o.colorMapEntrySize,
                xOrigin: o.xOrigin, yOrigin: o.yOrigin, descriptor: o.descriptor
            });
            const id = o.id || Buffer.alloc(o.idLength || 0, 0x11);
            const body = Buffer.alloc(width * height * bpp, o.fill == null ? 0x20 : o.fill);
            if (o.bodyMutate) o.bodyMutate(body);
            return Buffer.concat([h, id, body, o.trailing || Buffer.alloc(0)]);
        }
        function tgaSelectedPositions(buf) {
            const positions = [];
            if (!buf || buf.length < 18) return positions;
            const imageType = buf[2], depth = buf[16];
            if (imageType !== 2 && imageType !== 3) return positions;
            if (!((imageType === 2 && (depth === 24 || depth === 32)) || (imageType === 3 && depth === 8))) return positions;
            const idLength = buf[0], width = buf.readUInt16LE(12), height = buf.readUInt16LE(14);
            const bpp = depth / 8, channels = bpp === 1 ? 1 : 3, start = 18 + idLength;
            if (start + width * height * bpp > buf.length) return positions;
            for (let p = 0; p < width * height; p++) {
                for (let c = 0; c < channels; c++) {
                    const offset = start + p * bpp + c;
                    const v = buf[offset];
                    if (v >= 8 && v <= 247) positions.push(offset);
                }
            }
            return positions;
        }
        function flipTgaSelectedBits(buf, count = 512) {
            const out = Buffer.from(buf);
            const selected = tgaSelectedPositions(out);
            // Flip one bit in each successive 13-bit group, then the first bits of
            // the next groups; both extractions treat this as damaged data.
            const flips = selected.filter((_, i) => i % 13 === 0).slice(0, count);
            for (const offset of flips) out[offset] ^= 1;
            return {bytes: out, flipped: flips.length, selected: selected.length};
        }

        for (const fixture of tgaShapeFixtures) {
            const wrong = fixture.values[4] === "4.01" ? "4.00" : "4.01";
            const wrongValues = fixture.values.slice();
            wrongValues[4] = wrong;
            await expectOpenPuffThrow(`OpenPuff rejects ${fixture.id} with explicit wrong Version ${wrong}`,
                () => runOpFile(fixture.operation, tgaRead(fixture.carrier), wrongValues), "generic");
        }

        for (const shapeName of ["rgb24-uncompressed", "rgb24-rle", "rgba32-uncompressed", "rgba32-rle", "mono8-uncompressed", "mono8-rle"]) {
            for (const [version, prefix] of [["4.01", "401"], ["4.00", "400"]]) {
                const carrier = tgaRead(`openpuff-${prefix}-tga-${shapeName}.tga`);
                const payload = tgaRead(`openpuff-${prefix}-tga-shape.payload.txt`);
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", carrier, tgaArgs(selected));
                    bytes(`OpenPuff ${version} TGA ${shapeName} (${selected})`, got.bytes, payload);
                    check(`OpenPuff ${version} TGA ${shapeName} stored file name (${selected})`,
                        got.name === "openpuff-tga-shape.txt", `got ${got.name}`);
                }
            }
        }

        for (const [version, prefix, other] of [["4.01", "401", "4.00"], ["4.00", "400", "4.01"]]) {
            const a = tgaRead(`openpuff-${prefix}-tga-a.tga`);
            const aPayload = tgaRead(`openpuff-${prefix}-tga-a.payload.txt`);
            const bcd = tgaRead(`openpuff-${prefix}-tga-bcd.tga`);
            const bcdPayload = tgaRead(`openpuff-${prefix}-tga-bcd.payload.bin`);
            const chain1 = tgaRead(`openpuff-${prefix}-tga-chain-1.tga`);
            const chain2 = tgaRead(`openpuff-${prefix}-tga-chain-2.tga`);
            const chainZip = tgaRead(`openpuff-${prefix}-tga-chain.zip`);
            const chainPayload = tgaRead(`openpuff-${prefix}-tga-chain.payload.txt`);
            const decoy = tgaRead(`openpuff-${prefix}-tga-decoy.tga`);
            const decoyRealPayload = tgaRead(`openpuff-${prefix}-tga-decoy-real.payload.txt`);
            const decoyFakePayload = tgaRead(`openpuff-${prefix}-tga-decoy-fake.payload.txt`);

            const aData = await runOpFile("OpenPuff Extract", a, tgaArgs(version, {A: TGA_A}, "Medium", "Data only"));
            bytes(`OpenPuff ${version} TGA A Data only`, aData.bytes, aPayload);
            check(`OpenPuff ${version} TGA A Data only stored file name`, aData.name === "openpuff-tga-note.txt", `got ${aData.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects Decoy only on the ${version} TGA A carrier`,
                () => runOpFile("OpenPuff Extract", a, tgaArgs(version, {A: TGA_A}, "Medium", "Decoy only")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong A password on the ${version} TGA A carrier`,
                () => runOpFile("OpenPuff Extract", a, tgaArgs(version, {A: TGA_W_A})), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects a wrong bit level on the ${version} TGA Medium carrier`,
                () => runOpFile("OpenPuff Extract", a, tgaArgs(version, {A: TGA_A}, "Maximum")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} TGA A carrier with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", a, tgaArgs(other, {A: TGA_A})), "generic");

            const bcdGot = await runOpFile("OpenPuff Extract", bcd, tgaArgs(version, {A: TGA_A, B: TGA_B, C: TGA_C}, "Maximum"));
            bytes(`OpenPuff ${version} TGA BCD Maximum`, bcdGot.bytes, bcdPayload);
            check(`OpenPuff ${version} TGA BCD stored file name`, bcdGot.name === "openpuff-tga-data.bin", `got ${bcdGot.name}`);
            for (const [tag, pw, level, selectedVersion] of [
                ["missing B/C", {A: TGA_A}, "Maximum", version],
                ["missing C", {A: TGA_A, B: TGA_B}, "Maximum", version],
                ["wrong A", {A: TGA_W_A, B: TGA_B, C: TGA_C}, "Maximum", version],
                ["wrong B", {A: TGA_A, B: TGA_W_B, C: TGA_C}, "Maximum", version],
                ["wrong C", {A: TGA_A, B: TGA_B, C: TGA_W_C}, "Maximum", version],
                ["wrong level", {A: TGA_A, B: TGA_B, C: TGA_C}, "Medium", version],
                ["wrong explicit version", {A: TGA_A, B: TGA_B, C: TGA_C}, "Maximum", other]
            ]) {
                await expectOpenPuffThrow(`OpenPuff rejects ${version} TGA BCD ${tag}`,
                    () => runOpFile("OpenPuff Extract", bcd, tgaArgs(selectedVersion, pw, level)), "generic");
            }
            for (const selected of [version, "Auto"]) {
                const cfopBcd = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([bcd]),
                    tgaArgs(selected, {A: TGA_A, B: TGA_B, C: TGA_C}, "Maximum"));
                bytes(`OpenPuff ${version} TGA BCD CFOP (${selected})`, cfopBcd.bytes, bcdPayload);
                check(`OpenPuff ${version} TGA BCD CFOP stored file name (${selected})`,
                    cfopBcd.name === "openpuff-tga-data.bin", `got ${cfopBcd.name}`);
            }

            for (const selected of [version, "Auto"]) {
                const chainGot = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2]), tgaArgs(selected));
                bytes(`OpenPuff ${version} TGA chain CFOP (${selected})`, chainGot.bytes, chainPayload);
                check(`OpenPuff ${version} TGA chain CFOP stored file name (${selected})`,
                    chainGot.name === "openpuff-tga-chain.txt", `got ${chainGot.name}`);
            }
            await expectOpenPuffThrow(`OpenPuff rejects the reversed ${version} TGA chain`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain2, chain1]), tgaArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} TGA chain carrier 1 alone`,
                () => runOpFile("OpenPuff Extract", chain1, tgaArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} TGA chain carrier 2 alone`,
                () => runOpFile("OpenPuff Extract", chain2, tgaArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} TGA chain ZIP with explicit wrong Version ${other}`,
                () => runOpFile("OpenPuff Extract", chainZip, tgaArgs(other)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects an extra different carrier in the middle of the ${version} TGA chain`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, a, chain2]), tgaArgs(version)), "generic");
            const extraEnd = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2, a]), tgaArgs(version));
            bytes(`OpenPuff ${version} TGA chain ignores an extra trailing carrier as recovered`, extraEnd.bytes, chainPayload);
            check(`OpenPuff ${version} TGA chain extra trailing carrier stored file name`,
                extraEnd.name === "openpuff-tga-chain.txt", `got ${extraEnd.name}`);

            const tgaZipJunk = makeOpenPuffZip([
                {name: "junk-before.txt", data: Buffer.from("ignore me")},
                {name: "dir/", data: Buffer.alloc(0)},
                {name: "chain-1.tga", data: chain1},
                {name: "sub/", data: Buffer.alloc(0)},
                {name: "readme.bin", data: Buffer.from([1, 2, 3, 4])},
                {name: "chain-2.tga", data: chain2},
                {name: "junk-after.txt", data: Buffer.from("ignore me too")}
            ]);
            const tgaZipDeflated = makeOpenPuffZip([
                {name: "chain-1.tga", data: chain1, method: 8},
                {name: "chain-2.tga", data: chain2, method: 8}
            ]);
            const tgaZipReversed = makeOpenPuffZip([
                {name: "chain-2.tga", data: chain2},
                {name: "chain-1.tga", data: chain1}
            ]);
            for (const selected of [version, "Auto"]) {
                const junkZipGot = await runOpFile("OpenPuff Extract", tgaZipJunk, tgaArgs(selected));
                bytes(`OpenPuff ${version} TGA ZIP skips junk and folders and keeps entry order (${selected})`, junkZipGot.bytes, chainPayload);
                check(`OpenPuff ${version} TGA ZIP junk skipped stored file name (${selected})`,
                    junkZipGot.name === "openpuff-tga-chain.txt", `got ${junkZipGot.name}`);
            }
            const deflatedZipGot = await runOpFile("OpenPuff Extract", tgaZipDeflated, tgaArgs(version));
            bytes(`OpenPuff ${version} TGA ZIP deflated entries`, deflatedZipGot.bytes, chainPayload);
            check(`OpenPuff ${version} TGA ZIP deflated stored file name`,
                deflatedZipGot.name === "openpuff-tga-chain.txt", `got ${deflatedZipGot.name}`);
            await expectOpenPuffThrow(`OpenPuff rejects reversed TGA chain entries in a ${version} ZIP`,
                () => runOpFile("OpenPuff Extract", tgaZipReversed, tgaArgs(version)), "generic");
            const singleZip = makeOpenPuffZip([{name: "a.tga", data: a}]);
            const singleZipGot = await runOpFile("OpenPuff Extract", singleZip, tgaArgs(version));
            bytes(`OpenPuff ${version} single TGA A in ZIP`, singleZipGot.bytes, aPayload);
            check(`OpenPuff ${version} single TGA A in ZIP stored file name`,
                singleZipGot.name === "openpuff-tga-note.txt", `got ${singleZipGot.name}`);
            for (const selected of [version, "Auto"]) {
                const cfopRowGot = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([tgaZipJunk]), tgaArgs(selected));
                bytes(`OpenPuff ${version} TGA CFOP row containing ZIP expands in place (${selected})`,
                    cfopRowGot.bytes, chainPayload);
                check(`OpenPuff ${version} TGA CFOP ZIP row stored file name (${selected})`,
                    cfopRowGot.name === "openpuff-tga-chain.txt", `got ${cfopRowGot.name}`);
            }
            const plainTgaInside = makePlainTga({width: 64, height: 64});
            await expectOpenPuffThrow(`OpenPuff reaches generic for a ZIP holding only a plain valid TGA (${version})`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "plain.tga", data: plainTgaInside}, {name: "note.txt", data: Buffer.from("ignored")}]), tgaArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} TGA carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.tga", data: a, flags: 1}]), tgaArgs(version)),
                "specific", "secret.tga");
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} TGA carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.tga", data: a, method: 12}]), tgaArgs(version)),
                "specific", "weird.tga");
            const seventeenTga = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.tga`, data: a}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} TGA carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenTga), tgaArgs(version)),
                "specific", "too many carriers");
            await expectOpenPuffThrow(`OpenPuff ${version} ZIP with only a plain-text .tga entry names no TGA entries`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "notes.tga", data: Buffer.from("plain text, not TGA")}]), tgaArgs(version)),
                "specific", "no TGA entries");

            for (const ext of ["tga", "TGA", "Tga", "vda", "icb", "vst", "bin", "txt", "png", "zip"]) {
                const renamedZip = makeOpenPuffZip([{name: `renamed.${ext}`, data: a}]);
                const renamedGot = await runOpFile("OpenPuff Extract", renamedZip, tgaArgs(version));
                bytes(`OpenPuff ${version} TGA content is recognized regardless of .${ext} entry name`, renamedGot.bytes, aPayload);
                check(`OpenPuff ${version} TGA .${ext} entry stored file name`,
                    renamedGot.name === "openpuff-tga-note.txt", `got ${renamedGot.name}`);
            }

            for (const [tag, p, payload, stored, modes] of [
                ["decoy data", {A: TGA_DEC}, decoyRealPayload, "openpuff-tga-real.txt", ["Auto", "Data only"]],
                ["decoy fake", {A: TGA_FAKE}, decoyFakePayload, "openpuff-tga-fake.txt", ["Auto", "Decoy only"]]
            ]) {
                for (const mode of modes) {
                    const got = await runOpFile("OpenPuff Extract", decoy, tgaArgs(version, p, "Medium", mode));
                    bytes(`OpenPuff ${version} TGA ${tag} ${mode}`, got.bytes, payload);
                    check(`OpenPuff ${version} TGA ${tag} ${mode} stored file name`, got.name === stored, `got ${got.name}`);
                }
                const wrongMode = tag === "decoy data" ? "Decoy only" : "Data only";
                await expectOpenPuffThrow(`OpenPuff rejects ${version} TGA ${tag} in ${wrongMode} mode`,
                    () => runOpFile("OpenPuff Extract", decoy, tgaArgs(version, p, "Medium", wrongMode)), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects ${version} TGA ${tag} with a wrong password`,
                    () => runOpFile("OpenPuff Extract", decoy, tgaArgs(version, {A: TGA_W_A}, "Medium", "Auto")), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects ${version} TGA ${tag} with a wrong bit level`,
                    () => runOpFile("OpenPuff Extract", decoy, tgaArgs(version, p, "High", "Auto")), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects ${version} TGA ${tag} with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", decoy, tgaArgs(other, p, "Medium", "Auto")), "generic");
            }
            await expectOpenPuffThrow(`OpenPuff rejects ${version} TGA decoy data with the fake password in Data only`,
                () => runOpFile("OpenPuff Extract", decoy, tgaArgs(version, {A: TGA_FAKE}, "Medium", "Data only")), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects ${version} TGA decoy fake with the real password in Decoy only`,
                () => runOpFile("OpenPuff Extract", decoy, tgaArgs(version, {A: TGA_DEC}, "Medium", "Decoy only")), "generic");

            const damaged = flipTgaSelectedBits(a);
            check(`OpenPuff ${version} TGA damaged-carrier test maps ${damaged.selected} selected bits and flips ${damaged.flipped}`,
                damaged.selected === 184392 && damaged.flipped === 512, `${damaged.selected}/${damaged.flipped}`);
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} TGA carrier with flipped selected bits`,
                () => runOpFile("OpenPuff Extract", damaged.bytes, tgaArgs(version)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects the ${version} TGA carrier with flipped selected bits in Auto`,
                () => runOpFile("OpenPuff Extract", damaged.bytes, tgaArgs("Auto")), "generic");

            for (const mixed of [
                {kind: "png", ext1: "tga", ext2: "png", tag: "TGA/PNG"},
                {kind: "pngrev", ext1: "png", ext2: "tga", tag: "PNG/TGA"},
                {kind: "jpeg", ext1: "tga", ext2: "jpg", tag: "TGA/JPEG"},
                {kind: "bmp", ext1: "tga", ext2: "bmp", tag: "TGA/BMP"},
                {kind: "pcx", ext1: "tga", ext2: "pcx", tag: "TGA/PCX"},
                {kind: "pdf", ext1: "tga", ext2: "pdf", tag: "TGA/PDF"},
                {kind: "swf", ext1: "tga", ext2: "swf", tag: "TGA/SWF"},
                {kind: "aiff", ext1: "tga", ext2: "aif", tag: "TGA/AIFF"}
            ]) {
                const first = tgaRead(`openpuff-${prefix}-tga-mixed-${mixed.kind}-1.${mixed.ext1}`);
                const second = tgaRead(`openpuff-${prefix}-tga-mixed-${mixed.kind}-2.${mixed.ext2}`);
                const expected = tgaRead(`openpuff-${prefix}-tga-mixed-${mixed.kind}.payload.txt`);
                for (const selected of [version, "Auto"]) {
                    const got = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), tgaArgs(selected));
                    bytes(`OpenPuff mixed ${mixed.tag} CFOP chain (${version}, ${selected})`, got.bytes, expected);
                    check(`OpenPuff mixed ${mixed.tag} CFOP chain stored file name (${version}, ${selected})`,
                        got.name === "openpuff-mixed-tga.txt", `got ${got.name}`);
                }
                await expectOpenPuffThrow(`OpenPuff rejects a reversed mixed ${mixed.tag} CFOP chain (${version})`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([second, first]), tgaArgs(version)), "generic");
                await expectOpenPuffThrow(`OpenPuff rejects the ${version} mixed ${mixed.tag} chain with explicit wrong Version ${other}`,
                    () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([first, second]), tgaArgs(other)), "generic");
            }
        }

        const plainTga64 = makePlainTga({width: 64, height: 64});
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff reaches the generic error for a plain valid synthetic 64x64 24-bit TGA (${selected})`,
                () => runOpFile("OpenPuff Extract", plainTga64, tgaArgs(selected)), "generic");
        }

        for (const id of ["openpuff-401-a-rgba", "openpuff-401-jpeg-a", "openpuff-401-bmp-a", "openpuff-401-pcx-a", "openpuff-401-mp3-a", "openpuff-401-mpg-a", "openpuff-401-au-a", "openpuff-401-pdf-a", "openpuff-401-swf-a"]) {
            const fixture = fixtures.find(f => f.id === id);
            if (!fixture) {
                report(`OpenPuff TGA content-vs-extension fixture ${id}`, "missing fixture");
                continue;
            }
            const carrier = tgaRead(fixture.carrier);
            const expected = tgaRead(fixture.payload);
            const zip = makeOpenPuffZip([{name: `looks-like-${fixture.id}.tga`, data: carrier}]);
            const got = await runOpFile("OpenPuff Extract", zip, fixture.values);
            bytes(`OpenPuff ${fixture.id} content named .tga stays on its own carrier path`, got.bytes, expected);
            check(`OpenPuff ${fixture.id} content named .tga stored file name`, got.name === fixture.storedName, `got ${got.name}`);
        }
        for (const id of ["openpuff-401-chain", "openpuff-401-swf-chain"]) {
            const fixture = fixtures.find(f => f.id === id);
            if (!fixture) {
                report(`OpenPuff TGA ZIP-path fixture ${id}`, "missing fixture");
                continue;
            }
            const got = await runOpFile("OpenPuff Extract", tgaRead(fixture.carrier), fixture.values);
            bytes(`OpenPuff ${id} ZIP input stays on the ZIP path, not TGA`, got.bytes, tgaRead(fixture.payload));
            check(`OpenPuff ${id} ZIP input stored file name`, got.name === fixture.storedName, `got ${got.name}`);
        }

        const a401 = tgaRead("openpuff-401-tga-a.tga");
        const a401Payload = tgaRead("openpuff-401-tga-a.payload.txt");
        for (const [tag, mutate] of [
            ["colorMapType 1", b => { b[1] = 1; }],
            ["colorMapType 2", b => { b[1] = 2; }],
            ["colorMapType 255", b => { b[1] = 255; }],
            ["color-map fields", b => { b.writeUInt16LE(7, 3); b.writeUInt16LE(16, 5); b[7] = 24; }],
            ["xOrigin/yOrigin", b => { b.writeUInt16LE(1234, 8); b.writeUInt16LE(4321, 10); }],
            ["descriptor 0x10", b => { b[17] = 0x10; }],
            ["descriptor 0x20", b => { b[17] = 0x20; }],
            ["descriptor 0x30", b => { b[17] = 0x30; }],
            ["descriptor 0x40", b => { b[17] = 0x40; }],
            ["descriptor 0x80", b => { b[17] = 0x80; }],
            ["descriptor 0xC0", b => { b[17] = 0xC0; }],
            ["descriptor 0xFF", b => { b[17] = 0xFF; }]
        ]) {
            const copy = Buffer.from(a401);
            mutate(copy);
            for (const selected of ["4.01", "Auto"]) {
                const got = await runOpFile("OpenPuff Extract", copy, tgaArgs(selected));
                bytes(`OpenPuff 4.01 TGA ignores ${tag} (${selected})`, got.bytes, a401Payload);
            }
        }
        for (const [tag, extra] of [
            ["wrong footer", Buffer.alloc(26, 0x11)],
            ["TGA 2.0 footer signature", Buffer.from("TRUEVISION-XFILE.\u0000", "latin1")],
            ["arbitrary trailing bytes", Buffer.from("junk trailing bytes")]
        ]) {
            const got = await runOpFile("OpenPuff Extract", Buffer.concat([a401, extra]), tgaArgs("4.01"));
            bytes(`OpenPuff 4.01 TGA preserves and ignores trailing ${tag}`, got.bytes, a401Payload);
        }

        const mono64 = makePlainTga({width: 64, height: 64, imageType: 3, pixelDepth: 8});
        await expectOpenPuffThrow("OpenPuff mono8 64x64 all eligible reaches generic in Auto",
            () => runOpFile("OpenPuff Extract", mono64, tgaArgs("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff mono8 64x64 all eligible reaches generic in 4.01",
            () => runOpFile("OpenPuff Extract", mono64, tgaArgs("4.01")), "generic");
        await expectOpenPuffThrow("OpenPuff mono8 64x64 all eligible is too small in 4.00",
            () => runOpFile("OpenPuff Extract", mono64, tgaArgs("4.00")), "specific", "TGA carrier capacity at Minimum");

        const dim32 = makePlainTga({width: 32, height: 32});
        await expectOpenPuffThrow("OpenPuff 32x32 24-bit all eligible reaches generic in Auto",
            () => runOpFile("OpenPuff Extract", dim32, tgaArgs("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff 32x32 24-bit all eligible reaches generic in 4.01",
            () => runOpFile("OpenPuff Extract", dim32, tgaArgs("4.01")), "generic");
        await expectOpenPuffThrow("OpenPuff 32x32 24-bit all eligible is too small in 4.00",
            () => runOpFile("OpenPuff Extract", dim32, tgaArgs("4.00")), "specific", "TGA carrier capacity at Minimum");

        const alphaOnly = Buffer.concat([
            makeTgaHeader({width: 8, height: 8, pixelDepth: 32}),
            Buffer.from(Array.from({length: 8 * 8}, () => [0, 0, 0, 0x20]).flat())
        ]);
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff RGBA32 alpha-only RGB0 is too small (${selected})`,
                () => runOpFile("OpenPuff Extract", alphaOnly, tgaArgs(selected)), "specific", "TGA carrier capacity at Minimum");
        }
        const rgba64 = makePlainTga({width: 64, height: 64, pixelDepth: 32, fill: 0x20});
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff RGBA32 64x64 alpha skipped reaches generic (${selected})`,
                () => runOpFile("OpenPuff Extract", rgba64, tgaArgs(selected)), "generic");
        }

        const rlePacket = Buffer.from([0xff, 0x20, 0x20, 0x20]);
        const rle64 = Buffer.concat([
            makeTgaHeader({width: 64, height: 64, imageType: 10}),
            Buffer.concat(Array.from({length: 32}, () => rlePacket))
        ]);
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff RLE 64x64 runs crossing rows reaches generic (${selected})`,
                () => runOpFile("OpenPuff Extract", rle64, tgaArgs(selected)), "generic");
        }
        const tinyTga = Buffer.concat([makeTgaHeader({width: 1, height: 1}), Buffer.from([0x20, 0x20, 0x20])]);
        const tinyRle = Buffer.concat([makeTgaHeader({imageType: 10, width: 1, height: 1}), Buffer.from([0x85, 0x20, 0x20, 0x20])]);
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff synthetic 1x1 TGA is too small (${selected})`,
                () => runOpFile("OpenPuff Extract", tinyTga, tgaArgs(selected)), "specific", "TGA carrier capacity at Minimum");
            await expectOpenPuffThrow(`OpenPuff synthetic 1x1 RLE overshoot TGA is too small (${selected})`,
                () => runOpFile("OpenPuff Extract", tinyRle, tgaArgs(selected)), "specific", "TGA carrier capacity at Minimum");
            await expectOpenPuffThrow(`OpenPuff synthetic zero-width TGA is too small (${selected})`,
                () => runOpFile("OpenPuff Extract", makePlainTga({width: 0, height: 64}), tgaArgs(selected)), "specific", "TGA carrier capacity at Minimum");
            await expectOpenPuffThrow(`OpenPuff synthetic zero-height TGA is too small (${selected})`,
                () => runOpFile("OpenPuff Extract", makePlainTga({width: 64, height: 0}), tgaArgs(selected)), "specific", "TGA carrier capacity at Minimum");
        }

        const cmDeclared = Buffer.concat([
            makeTgaHeader({width: 64, height: 64, colorMapType: 1, colorMapLength: 16, colorMapEntrySize: 24, xOrigin: 1234, yOrigin: 4321, descriptor: 0xff}),
            Buffer.alloc(64 * 64 * 3, 0x20)
        ]);
        const trailingPlain = Buffer.concat([
            makePlainTga({width: 64, height: 64}),
            Buffer.from("junk trailing bytes"),
            Buffer.from("TRUEVISION-XFILE.\u0000", "latin1")
        ]);
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff synthetic ignored colorMap/origin/descriptor plain reaches generic (${selected})`,
                () => runOpFile("OpenPuff Extract", cmDeclared, tgaArgs(selected)), "generic");
            await expectOpenPuffThrow(`OpenPuff synthetic trailing/footer bytes ignored reaches generic (${selected})`,
                () => runOpFile("OpenPuff Extract", trailingPlain, tgaArgs(selected)), "generic");
        }

        const tgaMalformed = [
            ["17-byte short header", Buffer.alloc(17, 0x20), tgaInvalid],
            ["4-byte short input", Buffer.from("abcd"), tgaInvalid],
            ["image type 0", makeTgaHeader({imageType: 0}), tgaInvalid],
            ["image type 1", makeTgaHeader({imageType: 1}), tgaInvalid],
            ["image type 4", makeTgaHeader({imageType: 4}), tgaInvalid],
            ["image type 9", makeTgaHeader({imageType: 9}), tgaInvalid],
            ["image type 12", makeTgaHeader({imageType: 12}), tgaInvalid],
            ["image type 255", makeTgaHeader({imageType: 255}), tgaInvalid],
            ["true-color depth 8", makeTgaHeader({imageType: 2, pixelDepth: 8}), tgaInvalid],
            ["true-color depth 16", makeTgaHeader({imageType: 2, pixelDepth: 16}), tgaInvalid],
            ["true-color RLE depth 8", makeTgaHeader({imageType: 10, pixelDepth: 8}), tgaInvalid],
            ["true-color RLE depth 16", makeTgaHeader({imageType: 10, pixelDepth: 16}), tgaInvalid],
            ["grayscale depth 16", makeTgaHeader({imageType: 3, pixelDepth: 16}), tgaInvalid],
            ["grayscale depth 24", makeTgaHeader({imageType: 3, pixelDepth: 24}), tgaInvalid],
            ["grayscale RLE depth 24", makeTgaHeader({imageType: 11, pixelDepth: 24}), tgaInvalid],
            ["header-only type 2 depth 24", makeTgaHeader(), "truncated pixel data"],
            ["uncompressed short 64x64", Buffer.concat([makeTgaHeader({width: 64, height: 64}), Buffer.alloc(5, 0x20)]), "truncated pixel data"],
            ["image ID 10 past EOF", makeTgaHeader({idLength: 10}), "image ID length 10 runs past"],
            ["image ID 255 past EOF", makeTgaHeader({idLength: 255}), "image ID length 255 runs past"],
            ["RLE EOF before packet header", makeTgaHeader({imageType: 10, width: 4, height: 4}), "truncated RLE data: EOF before packet header"],
            ["RLE run pixel truncated", Buffer.concat([makeTgaHeader({imageType: 10, width: 4, height: 4}), Buffer.from([0x80, 0x11, 0x22])]), "truncated RLE run pixel"],
            ["RLE raw packet truncated", Buffer.concat([makeTgaHeader({imageType: 10, width: 4, height: 4}), Buffer.from([0x00, 0x11, 0x22])]), "truncated RLE raw packet"],
            ["RLE overshoot raw still validates full packet", Buffer.concat([makeTgaHeader({imageType: 10, width: 1, height: 1}), Buffer.from([0x05, 0x11, 0x22, 0x33])]), "truncated RLE raw packet"],
            ["RLE missing pixels", Buffer.concat([makeTgaHeader({imageType: 10, width: 2, height: 2}), Buffer.from([0x00, 0x11, 0x22, 0x33])]), "truncated RLE data: EOF before packet header"],
            ["RLE short final", Buffer.concat([makeTgaHeader({imageType: 10, width: 2, height: 2}), Buffer.from([0x02, 1, 2, 3, 4, 5, 6, 7, 8, 9])]), "truncated RLE data: EOF before packet header"],
            ["decoded dimensions over 256 MB", makeTgaHeader({width: 65535, height: 65535}), "exceeds the 256 MB limit"]
        ];
        for (const [tag, buf, fragment] of tgaMalformed) {
            for (const selected of ["Auto", "4.01", "4.00"]) {
                await expectOpenPuffThrow(`OpenPuff rejects malformed TGA (${tag}, ${selected}) specifically`,
                    () => runOpFile("OpenPuff Extract", buf, tgaArgs(selected)), "specific", fragment);
            }
        }
        await expectOpenPuffThrow("OpenPuff rejects a non-binary TGA-stream input with the binary stream message",
            () => T.openpuff.extractInput("not a binary stream", {passwordA: TGA_A, passwordB: "", passwordC: "", bitLevel: "Medium", version: "Auto", mode: "Auto"}),
            "specific", tgaBinaryInvalid);

        const collision = Buffer.concat([
            makeTgaHeader({idLength: 10, width: 64, height: 64}),
            Buffer.from([0xff, 0xfb, 0x90, 0x64, 0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]),
            Buffer.alloc(64 * 64 * 3, 0x20),
            Buffer.from("\n%PDF-1.4\n1 0 obj\n")
        ]);
        for (const selected of ["Auto", "4.01", "4.00"]) {
            await expectOpenPuffThrow(`OpenPuff TGA idLength 0x0A with MP3/PDF markers stays TGA generic (${selected})`,
                () => runOpFile("OpenPuff Extract", collision, tgaArgs(selected)), "generic");
        }
        await expectOpenPuffThrow("OpenPuff TGA idLength 0x0A malformed routes to TGA not PCX",
            () => runOpFile("OpenPuff Extract", makeTgaHeader({idLength: 10, width: 64, height: 64}), tgaArgs("Auto")),
            "specific", "TGA image ID length 10 runs past");
        const mpgMarkerTga = makePlainTga({
            width: 64, height: 64,
            bodyMutate: body => { body[0] = 0x00; body[1] = 0x00; body[2] = 0x01; body[3] = 0xba; body[4] = 0x44; }
        });
        const mp3MarkerTga = makePlainTga({
            width: 64, height: 64,
            bodyMutate: body => { body[0] = 0xff; body[1] = 0xfb; body[2] = 0x90; body[3] = 0x64; }
        });
        await expectOpenPuffThrow("OpenPuff TGA body with MPEG pack marker stays TGA generic",
            () => runOpFile("OpenPuff Extract", mpgMarkerTga, tgaArgs("Auto")), "generic");
        await expectOpenPuffThrow("OpenPuff TGA body with MP3 sync stays TGA generic",
            () => runOpFile("OpenPuff Extract", mp3MarkerTga, tgaArgs("Auto")), "generic");
    }

    /* ------------------------------------------------------------ VOB Step 3/4 tests */
    {
        const VOB_A = "OpenPuff-Aiff-Alpha-94";
        const VOB_B = "Amber$Falcon-58";
        const VOB_C = "Jasper#Lantern-47";
        const vobValues = (version, level, a, b, c, mode) => [a || VOB_A, b || "", c || "", level || "Medium", version || "Auto", mode || "Auto"];
        const vobPack2 = Buffer.from([0x00, 0x00, 0x01, 0xba, 0x44, 0x00, 0x04, 0x00, 0x04, 0x01, 0x00, 0x00, 0x03, 0x00]);
        const makePlainVob = () => Buffer.concat(Array.from({length: 800}, () => vobPack2));
        const plainVob = makePlainVob();

        // Every committed VOB shape fixture decodes explicitly and under Auto in both versions.
        const allVobShapeFixtures = fixtures.filter(f => f.id.includes("-vob-") && f.shape);
        for (const fixture of allVobShapeFixtures) {
            try {
                const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
                const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
                const explicit = await runOpFile("OpenPuff Extract", carrier, fixture.values);
                bytes(`OpenPuff VOB shape ${fixture.id} explicit`, explicit.bytes, expected);
                check(`OpenPuff VOB shape ${fixture.id} stored name`, explicit.name === fixture.storedName, `got ${explicit.name}`);
                const autoValues = fixture.values.slice();
                autoValues[4] = "Auto";
                const auto = await runOpFile("OpenPuff Extract", carrier, autoValues);
                bytes(`OpenPuff VOB shape ${fixture.id} Auto`, auto.bytes, expected);
                check(`OpenPuff VOB shape ${fixture.id} Auto stored name`, auto.name === fixture.storedName, `got ${auto.name}`);
            } catch (err) {
                report(`OpenPuff VOB shape ${fixture.id}`, String(err && err.message ? err.message : err));
            }
        }

        for (const version of ["4.01", "4.00"]) {
            const prefix = version === "4.01" ? "401" : "400";
            const wrongVersion = version === "4.01" ? "4.00" : "4.01";
            const vobFile = name => fs.readFileSync(new URL(`openpuff-${prefix}-vob-${name}`, fixtureDir));
            const aCarrier = vobFile("a.vob");
            const bcdCarrier = vobFile("bcd.vob");
            const chain1 = vobFile("chain-1.vob");
            const chain2 = vobFile("chain-2.vob");
            const chainZip = vobFile("chain.zip");
            const decoyCarrier = vobFile("decoy.vob");
            const aPayload = fs.readFileSync(new URL(`openpuff-${prefix}-vob-a.payload.txt`, fixtureDir));
            const bcdPayload = fs.readFileSync(new URL(`openpuff-${prefix}-vob-bcd.payload.bin`, fixtureDir));
            const chainPayload = fs.readFileSync(new URL(`openpuff-${prefix}-vob-chain.payload.txt`, fixtureDir));
            const decoyReal = fs.readFileSync(new URL(`openpuff-${prefix}-vob-decoy-real.payload.txt`, fixtureDir));
            const decoyFake = fs.readFileSync(new URL(`openpuff-${prefix}-vob-decoy-fake.payload.txt`, fixtureDir));
            const valuesA = vobValues(version, "Medium", VOB_A);
            const valuesBcd = vobValues(version, "Maximum", VOB_A, VOB_B, VOB_C);

            const gotA = await runOpFile("OpenPuff Extract", aCarrier, valuesA);
            bytes(`OpenPuff VOB A fixture explicit (${version})`, gotA.bytes, aPayload);
            check(`OpenPuff VOB A fixture stored name (${version})`, gotA.name === "openpuff-vob-note.txt", `got ${gotA.name}`);
            const gotAAuto = await runOpFile("OpenPuff Extract", aCarrier, vobValues("Auto", "Medium", VOB_A));
            bytes(`OpenPuff VOB A fixture Auto (${version})`, gotAAuto.bytes, aPayload);
            const gotADataOnly = await runOpFile("OpenPuff Extract", aCarrier, vobValues(version, "Medium", VOB_A, "", "", "Data only"));
            bytes(`OpenPuff VOB Data only works on A-only carrier (${version})`, gotADataOnly.bytes, aPayload);
            await expectOpenPuffThrow(`OpenPuff VOB Decoy only fails on A-only carrier (${version})`,
                () => runOpFile("OpenPuff Extract", aCarrier, vobValues(version, "Medium", VOB_A, "", "", "Decoy only")), "generic");

            const gotBcd = await runOpFile("OpenPuff Extract", bcdCarrier, valuesBcd);
            bytes(`OpenPuff VOB BCD fixture explicit (${version})`, gotBcd.bytes, bcdPayload);
            check(`OpenPuff VOB BCD fixture stored name (${version})`, gotBcd.name === "openpuff-vob-data.bin", `got ${gotBcd.name}`);
            const gotBcdAuto = await runOpFile("OpenPuff Extract", bcdCarrier, vobValues("Auto", "Maximum", VOB_A, VOB_B, VOB_C));
            bytes(`OpenPuff VOB BCD fixture Auto (${version})`, gotBcdAuto.bytes, bcdPayload);

            await expectOpenPuffThrow(`OpenPuff VOB rejects wrong explicit version (${version})`,
                () => runOpFile("OpenPuff Extract", aCarrier, vobValues(wrongVersion, "Medium", VOB_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff VOB BCD rejects wrong A password (${version})`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, vobValues(version, "Maximum", "OpenPuff-Aiff-Alpha-95", VOB_B, VOB_C)), "generic");
            await expectOpenPuffThrow(`OpenPuff VOB BCD rejects wrong B password (${version})`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, vobValues(version, "Maximum", VOB_A, "Amber$Falcon-59", VOB_C)), "generic");
            await expectOpenPuffThrow(`OpenPuff VOB BCD rejects wrong C password (${version})`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, vobValues(version, "Maximum", VOB_A, VOB_B, "Jasper#Lantern-48")), "generic");
            await expectOpenPuffThrow(`OpenPuff VOB BCD rejects wrong bit level (${version})`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, vobValues(version, "Medium", VOB_A, VOB_B, VOB_C)), "generic");

            const gotChain = await runOpFile("OpenPuff Extract", chainZip, vobValues(version, "Medium", VOB_A));
            bytes(`OpenPuff VOB chain ZIP explicit (${version})`, gotChain.bytes, chainPayload);
            check(`OpenPuff VOB chain ZIP stored name (${version})`, gotChain.name === "openpuff-vob-chain.txt", `got ${gotChain.name}`);
            const gotChainAuto = await runOpFile("OpenPuff Extract", chainZip, vobValues("Auto", "Medium", VOB_A));
            bytes(`OpenPuff VOB chain ZIP Auto (${version})`, gotChainAuto.bytes, chainPayload);
            await expectOpenPuffThrow(`OpenPuff VOB chain ZIP rejects reversed order (${version})`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([
                    {name: `openpuff-${prefix}-vob-chain-2.vob`, data: chain2},
                    {name: `openpuff-${prefix}-vob-chain-1.vob`, data: chain1}
                ]), vobValues(version, "Medium", VOB_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff VOB chain rejects a single carrier (${version})`,
                () => runOpFile("OpenPuff Extract", chain1, vobValues(version, "Medium", VOB_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff VOB chain rejects an extra middle carrier (${version})`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, aCarrier, chain2]), vobValues(version, "Medium", VOB_A)), "generic");

            const decoyData = await runOpFile("OpenPuff Extract", decoyCarrier, vobValues(version, "Medium", DEC, "", "", "Data only"));
            bytes(`OpenPuff VOB decoy data only (${version})`, decoyData.bytes, decoyReal);
            check(`OpenPuff VOB decoy data stored name (${version})`, decoyData.name === "openpuff-vob-real.txt", `got ${decoyData.name}`);
            const decoyDataAuto = await runOpFile("OpenPuff Extract", decoyCarrier, vobValues(version, "Medium", DEC));
            bytes(`OpenPuff VOB decoy data Auto (${version})`, decoyDataAuto.bytes, decoyReal);
            const decoyFakeAuto = await runOpFile("OpenPuff Extract", decoyCarrier, vobValues(version, "Medium", FAKE));
            bytes(`OpenPuff VOB decoy fake Auto (${version})`, decoyFakeAuto.bytes, decoyFake);
            const decoyFakeOnly = await runOpFile("OpenPuff Extract", decoyCarrier, vobValues(version, "Medium", FAKE, "", "", "Decoy only"));
            bytes(`OpenPuff VOB decoy fake Decoy only (${version})`, decoyFakeOnly.bytes, decoyFake);

            // CFOP row 1 VOB chain carrier 1 and row 2 ZIP with note.txt, folder and carrier 2.
            const row2Zip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignored")},
                {name: "dir/", data: Buffer.alloc(0)},
                {name: `openpuff-${prefix}-vob-chain-2.vob`, data: chain2}
            ]);
            const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, row2Zip]), vobValues(version, "Medium", VOB_A));
            bytes(`OpenPuff VOB CFOP row-1 carrier and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
            check(`OpenPuff VOB CFOP row-2 ZIP stored name (${version})`, cfopChain.name === "openpuff-vob-chain.txt", `got ${cfopChain.name}`);
            // ZIP with a plain valid VOB entry reaches the generic validation error.
            await expectOpenPuffThrow(`OpenPuff VOB ZIP containing a plain VOB entry reaches generic (${version})`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([
                    {name: "notes.txt", data: Buffer.from("hello")},
                    {name: "plain.vob", data: plainVob},
                    {name: "folder/", data: Buffer.alloc(0)}
                ]), vobValues(version, "Medium", VOB_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} VOB carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.vob", data: aCarrier, flags: 1}]), vobValues(version, "Medium", VOB_A)), "specific", "secret.vob");
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} VOB carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.vob", data: aCarrier, method: 12}]), vobValues(version, "Medium", VOB_A)), "specific", "weird.vob");
            const seventeenVob = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.vob`, data: aCarrier}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} VOB carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenVob), vobValues(version, "Medium", VOB_A)), "specific", "too many carriers");
            // Content recognition ignores filename extension; .vob and .mpg are interchangeable.
            const renamedVob = makeOpenPuffZip([{name: "renamed.mpg", data: aCarrier}]);
            const renamedGot = await runOpFile("OpenPuff Extract", renamedVob, vobValues(version, "Medium", VOB_A));
            bytes(`OpenPuff VOB content detection ignores .mpg entry name (${version})`, renamedGot.bytes, aPayload);
            check(`OpenPuff renamed VOB entry stored name (${version})`, renamedGot.name === "openpuff-vob-note.txt", `got ${renamedGot.name}`);
            // Mixed CFOP chains for all accepted mixed VOB classes.
            const mixedFixtures = fixtures.filter(f => f.id.startsWith(`openpuff-${prefix}-vob-mixed-`));
            for (const fixture of mixedFixtures) {
                try {
                    const memberData = fixture.members.map(name => fs.readFileSync(new URL(name, fixtureDir)));
                    const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
                    const got = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers(memberData), fixture.values);
                    bytes(`OpenPuff VOB mixed CFOP ${fixture.id}`, got.bytes, expected);
                    check(`OpenPuff VOB mixed CFOP stored name ${fixture.id}`, got.name === fixture.storedName, `got ${got.name}`);
                } catch (err) {
                    report(`OpenPuff VOB mixed CFOP ${fixture.id}`, String(err && err.message ? err.message : err));
                }
            }
            // Derived copy with selected bits flipped (all pack marker2 selected bits) -> generic.
            const flipped = Buffer.from(aCarrier);
            let flippedCount = 0;
            for (let i = 0; i + 14 <= flipped.length; i++) {
                if (flipped[i] === 0x00 && flipped[i + 1] === 0x00 && flipped[i + 2] === 0x01 && flipped[i + 3] === 0xba &&
                    ((flipped[i + 4] >>> 6) === 1)) {
                    flipped[i + 6] ^= 0x04; // MPEG-2 pack marker2 selected bit
                    flippedCount++;
                    i += 13;
                }
            }
            check(`OpenPuff VOB derived carrier flips selected pack bits (${version})`, flippedCount > 100, String(flippedCount));
            await expectOpenPuffThrow(`OpenPuff VOB flipped selected bits reach generic (${version})`,
                () => runOpFile("OpenPuff Extract", flipped, vobValues(version, "Medium", VOB_A)), "generic");
        }

        // Plain/malformed synthetic Program Stream/VOB shapes, all in memory.
        const vobSpecificCases = [
            ["truncated VOB pack header", vobPack2.subarray(0, 8), "Carrier 1: MPG truncated MPEG-2 pack header"],
            ["bad VOB pack format bits", Buffer.from([0x00, 0x00, 0x01, 0xba, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0]), "Carrier 1: MPG invalid pack header format bits"],
            ["truncated VOB pack stuffing", Buffer.from([0x00, 0x00, 0x01, 0xba, 0x44, 0x00, 0x04, 0x00, 0x04, 0x01, 0x00, 0x00, 0x03, 0x01]), "Carrier 1: MPG truncated MPEG-2 pack stuffing"],
            ["leading garbage before VOB", Buffer.concat([Buffer.alloc(64, 0x41), vobPack2]), "Carrier 1: MPG missing 00 00 01 start code"],
            ["VOB packet length lands on non-block", Buffer.concat([vobPack2, Buffer.from([0x00, 0x00, 0x01, 0xe0, 0, 2, 0xaa, 0xbb, 0xff, 0xff])]), "Carrier 1: MPG truncated start code"],
            ["bad VOB PES stream id", Buffer.concat([vobPack2, Buffer.from([0x00, 0x00, 0x01, 0x00, 0, 0])]), "Carrier 1: MPG unsupported stream_id 0x00"],
            ["bad VOB PSM length lands on non-block", Buffer.concat([vobPack2, Buffer.from([0x00, 0x00, 0x01, 0xbc, 0, 2, 0xaa, 0xbb, 0xff, 0xff])]), "Carrier 1: MPG truncated start code"],
            ["malformed 0xBF navigation length", Buffer.concat([vobPack2, Buffer.from([0x00, 0x00, 0x01, 0xbf, 0, 8]), Buffer.alloc(12, 0xaa)]), "Carrier 1: MPG missing 00 00 01 start code"],
            ["bad VOB pack header truncation after start", Buffer.concat([vobPack2, Buffer.from([0x00, 0x00, 0x01, 0xba, 0x44])]), "Carrier 1: MPG truncated MPEG-2 pack header"],
            ["raw MPEG elementary video stream", Buffer.from([0x00, 0x00, 0x01, 0xb3, 1, 2, 3, 4]), "Carrier 1: MPG raw MPEG elementary video streams are not supported."],
            ["MPEG transport stream bytes", Buffer.alloc(188, 0x47), "MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file"]
        ];
        for (const [tag, carrier, fragment] of vobSpecificCases) {
            await expectOpenPuffThrow(`OpenPuff rejects VOB malformed/unsupported (${tag}) specifically`,
                () => runOpFile("OpenPuff Extract", carrier, vobValues("4.01", "Medium", VOB_A)), "specific", fragment);
        }
        await expectOpenPuffThrow("OpenPuff reaches generic error for a valid plain synthetic VOB Program Stream",
            () => runOpFile("OpenPuff Extract", plainVob, vobValues("4.01", "Medium", VOB_A)), "generic");
        await expectOpenPuffThrow("OpenPuff VOB rejects under-capacity synthetic Program Stream specifically",
            () => runOpFile("OpenPuff Extract", Buffer.concat([vobPack2, Buffer.from([0x00, 0x00, 0x01, 0xb9])]), vobValues("4.01", "Medium", VOB_A)), "specific", "carrier is too small");
        await expectOpenPuffThrow("OpenPuff VOB accepts well-framed 0xBF navigation packets (plain generic)",
            () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "pci.vob", data: Buffer.concat([vobPack2, Buffer.from([0x00, 0x00, 0x01, 0xbf, 0x00, 0x04, 0, 0, 0, 0]), ...Array.from({length: 800}, () => vobPack2)])}]), vobValues("4.01", "Medium", VOB_A)), "generic");
    }

    /* ------------------------------------------------------- WAVE Step 3/4 tests */
    {
        const WAV_A = "OpenPuff-Aiff-Alpha-94";
        const WAV_B = "Amber$Falcon-58";
        const WAV_C = "Jasper#Lantern-47";
        const wavValues = (version, level, a, b, c, mode) => [a || WAV_A, b || "", c || "", level || "Medium", version || "Auto", mode || "Auto"];
        const wavPayloadBytes = (prefix, name) => fs.readFileSync(new URL(`openpuff-${prefix}-wav-${name}`, fixtureDir));

        function wavPopcount(x) { let n = 0; while (x) { x &= x - 1; n++; } return n; }
        function wavEligible(s) { const n = wavPopcount((s & 0x7fff) >>> 3); return n >= 1 && n <= 10; }
        function wavSelectedOffsets(buf) {
            const out = [];
            const declaredEnd = 8 + buf.readUInt32LE(4);
            let pos = 12;
            while (pos + 8 <= declaredEnd) {
                const id = buf.toString("latin1", pos, pos + 4).toUpperCase();
                const size = buf.readUInt32LE(pos + 4);
                const start = pos + 8;
                const end = start + size;
                if (id === "DATA") {
                    for (let at = start; at + 1 < end; at += 2) {
                        const s = buf[at] | (buf[at + 1] << 8);
                        if (wavEligible(s)) out.push(at);
                    }
                }
                pos = end;
            }
            return out;
        }
        function flipWavSelected(buf, count = 1000) {
            const out = Buffer.from(buf);
            const offsets = wavSelectedOffsets(out);
            const flipped = Math.min(count, offsets.length);
            for (let i = 0; i < flipped; i++) out[offsets[i]] ^= 1;
            return {bytes: out, flipped, selected: offsets.length};
        }
        function wavFmt({tag = 1, ch = 1, sr = 8000, br = 16000, ba = 2, bits = 16, size = 16} = {}) {
            const base = Buffer.alloc(16);
            base.writeUInt16LE(tag, 0);
            base.writeUInt16LE(ch, 2);
            base.writeUInt32LE(sr >>> 0, 4);
            base.writeUInt32LE(br >>> 0, 8);
            base.writeUInt16LE(ba, 12);
            base.writeUInt16LE(bits, 14);
            if (size === 14) return base.subarray(0, 14);
            if (size !== 16) {
                const out = Buffer.alloc(size);
                base.copy(out);
                return out;
            }
            return base;
        }
        function wavChunk(id, payload, sizeOverride = null) {
            const h = Buffer.alloc(8);
            h.write(id, 0, 4, "latin1");
            h.writeUInt32LE(sizeOverride === null ? payload.length : sizeOverride >>> 0, 4);
            return Buffer.concat([h, payload]);
        }
        const wavPlainData = Buffer.concat(Array.from({length: 32000}, () => Buffer.from([0x79, 0x00])));
        function makePlainWav({channels = 1, data = wavPlainData} = {}) {
            return wavBuild({
                chunks: [wavChunk("fmt ", wavFmt({ch: channels, ba: channels * 2, br: 8000 * channels * 2})), wavChunk("data", data)]
            });
        }
        function wavBuild({magic = "RIFF", form = "WAVE", chunks = null, riffSize = null, trailing = Buffer.alloc(0)} = {}) {
            const body = Buffer.concat(chunks || [
                wavChunk("fmt ", wavFmt()),
                wavChunk("data", Buffer.from([0x79, 0x00, 0x79, 0x00, 0x79, 0x00, 0x79, 0x00]))
            ]);
            const h = Buffer.alloc(12);
            h.write(magic, 0, 4, "latin1");
            h.writeUInt32LE(riffSize === null ? 4 + body.length : riffSize >>> 0, 4);
            h.write(form, 8, 4, "latin1");
            return Buffer.concat([h, body, trailing]);
        }
        const plainWavCover = makePlainWav();
        await expectOpenPuffThrow("OpenPuff plain valid WAV reaches generic",
            () => runOpFile("OpenPuff Extract", plainWavCover, wavValues("Auto", "Medium", WAV_A)), "generic");
        await expectOpenPuffThrow("OpenPuff plain valid WAV reaches generic (4.00)",
            () => runOpFile("OpenPuff Extract", plainWavCover, wavValues("4.00", "Medium", WAV_A)), "generic");

        for (const version of ["4.01", "4.00"]) {
            const prefix = version === "4.01" ? "401" : "400";
            const wrongVersion = version === "4.01" ? "4.00" : "4.01";
            const wf = name => fs.readFileSync(new URL(`openpuff-${prefix}-wav-${name}`, fixtureDir));
            const aCarrier = wf("a.wav");
            const bcdCarrier = wf("bcd.wav");
            const chain1 = wf("chain-1.wav");
            const chain2 = wf("chain-2.wav");
            const chainZip = wf("chain.zip");
            const decoyCarrier = wf("decoy.wav");
            const multiCarrier = wf("multi.wav");
            const aPayload = wavPayloadBytes(prefix, "a.payload.txt");
            const bcdPayload = wavPayloadBytes(prefix, "bcd.payload.bin");
            const chainPayload = wavPayloadBytes(prefix, "chain.payload.txt");
            const decoyReal = wavPayloadBytes(prefix, "decoy-real.payload.txt");
            const decoyFake = wavPayloadBytes(prefix, "decoy-fake.payload.txt");
            const multiPayload = wavPayloadBytes(prefix, "multi.payload.txt");

            const gotA = await runOpFile("OpenPuff Extract", aCarrier, wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE A explicit (${version})`, gotA.bytes, aPayload);
            check(`OpenPuff WAVE A stored name (${version})`, gotA.name === "openpuff-wav-note.txt", `got ${gotA.name}`);
            const gotAAuto = await runOpFile("OpenPuff Extract", aCarrier, wavValues("Auto", "Medium", WAV_A));
            bytes(`OpenPuff WAVE A Auto (${version})`, gotAAuto.bytes, aPayload);
            const gotADataOnly = await runOpFile("OpenPuff Extract", aCarrier, wavValues(version, "Medium", WAV_A, "", "", "Data only"));
            bytes(`OpenPuff WAVE Data only on A-only carrier (${version})`, gotADataOnly.bytes, aPayload);
            await expectOpenPuffThrow(`OpenPuff WAVE Decoy only fails on A-only carrier (${version})`,
                () => runOpFile("OpenPuff Extract", aCarrier, wavValues(version, "Medium", WAV_A, "", "", "Decoy only")), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE A rejects wrong explicit version (${version})`,
                () => runOpFile("OpenPuff Extract", aCarrier, wavValues("WrongVersionFake", "Medium", WAV_A, "", "", "Auto")), "specific", "invalid version");
            await expectOpenPuffThrow(`OpenPuff WAVE A rejects wrong explicit version 4.xx (${version})`,
                () => runOpFile("OpenPuff Extract", aCarrier, wavValues(wrongVersion, "Medium", WAV_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE A rejects wrong password (${version})`,
                () => runOpFile("OpenPuff Extract", aCarrier, wavValues(version, "Medium", "OpenPuff-Aiff-Alpha-95")), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE A rejects wrong level (${version})`,
                () => runOpFile("OpenPuff Extract", aCarrier, wavValues(version, "High", WAV_A)), "generic");

            const gotBcd = await runOpFile("OpenPuff Extract", bcdCarrier, wavValues(version, "Maximum", WAV_A, WAV_B, WAV_C));
            bytes(`OpenPuff WAVE BCD explicit (${version})`, gotBcd.bytes, bcdPayload);
            check(`OpenPuff WAVE BCD stored name (${version})`, gotBcd.name === "openpuff-wav-data.bin", `got ${gotBcd.name}`);
            const gotBcdAuto = await runOpFile("OpenPuff Extract", bcdCarrier, wavValues("Auto", "Maximum", WAV_A, WAV_B, WAV_C));
            bytes(`OpenPuff WAVE BCD Auto (${version})`, gotBcdAuto.bytes, bcdPayload);
            await expectOpenPuffThrow(`OpenPuff WAVE BCD rejects wrong A (${version})`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, wavValues(version, "Maximum", "OpenPuff-Aiff-Alpha-95", WAV_B, WAV_C)), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE BCD rejects wrong B (${version})`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, wavValues(version, "Maximum", WAV_A, "Amber$Falcon-59", WAV_C)), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE BCD rejects wrong C (${version})`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, wavValues(version, "Maximum", WAV_A, WAV_B, "Jasper#Lantern-48")), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE BCD rejects wrong level (${version})`,
                () => runOpFile("OpenPuff Extract", bcdCarrier, wavValues(version, "Medium", WAV_A, WAV_B, WAV_C)), "generic");

            const gotChain = await runOpFile("OpenPuff Extract", chainZip, wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE chain ZIP explicit (${version})`, gotChain.bytes, chainPayload);
            check(`OpenPuff WAVE chain ZIP stored name (${version})`, gotChain.name === "openpuff-wav-chain.txt", `got ${gotChain.name}`);
            const gotChainAuto = await runOpFile("OpenPuff Extract", chainZip, wavValues("Auto", "Medium", WAV_A));
            bytes(`OpenPuff WAVE chain ZIP Auto (${version})`, gotChainAuto.bytes, chainPayload);
            await expectOpenPuffThrow(`OpenPuff WAVE chain ZIP rejects reversed order (${version})`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([
                    {name: `openpuff-${prefix}-wav-chain-2.wav`, data: chain2},
                    {name: `openpuff-${prefix}-wav-chain-1.wav`, data: chain1}
                ]), wavValues(version, "Medium", WAV_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE chain rejects a single carrier (${version})`,
                () => runOpFile("OpenPuff Extract", chain1, wavValues(version, "Medium", WAV_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE chain rejects an extra middle carrier (${version})`,
                () => runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, aCarrier, chain2]), wavValues(version, "Medium", WAV_A)), "generic");
            const chainExtraGot = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, chain2, aCarrier]), wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE chain with trailing extra carrier recovers payload (${version})`, chainExtraGot.bytes, chainPayload);

            const decoyData = await runOpFile("OpenPuff Extract", decoyCarrier, wavValues(version, "Medium", DEC, "", "", "Data only"));
            bytes(`OpenPuff WAVE decoy data only (${version})`, decoyData.bytes, decoyReal);
            check(`OpenPuff WAVE decoy data stored name (${version})`, decoyData.name === "openpuff-wav-real.txt", `got ${decoyData.name}`);
            const decoyDataAuto = await runOpFile("OpenPuff Extract", decoyCarrier, wavValues(version, "Medium", DEC));
            bytes(`OpenPuff WAVE decoy data Auto (${version})`, decoyDataAuto.bytes, decoyReal);
            const decoyFakeAuto = await runOpFile("OpenPuff Extract", decoyCarrier, wavValues(version, "Medium", FAKE));
            bytes(`OpenPuff WAVE decoy fake Auto (${version})`, decoyFakeAuto.bytes, decoyFake);
            const decoyFakeOnly = await runOpFile("OpenPuff Extract", decoyCarrier, wavValues(version, "Medium", FAKE, "", "", "Decoy only"));
            bytes(`OpenPuff WAVE decoy fake Decoy only (${version})`, decoyFakeOnly.bytes, decoyFake);
            await expectOpenPuffThrow(`OpenPuff WAVE decoy data in Decoy only fails (${version})`,
                () => runOpFile("OpenPuff Extract", decoyCarrier, wavValues(version, "Medium", DEC, "", "", "Decoy only")), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE decoy fake in Data only fails (${version})`,
                () => runOpFile("OpenPuff Extract", decoyCarrier, wavValues(version, "Medium", FAKE, "", "", "Data only")), "generic");

            const gotMulti = await runOpFile("OpenPuff Extract", multiCarrier, wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE multi-channel explicit (${version})`, gotMulti.bytes, multiPayload);
            check(`OpenPuff WAVE multi-channel stored name (${version})`, gotMulti.name === "openpuff-wav-multi.txt", `got ${gotMulti.name}`);

            // Accepted shape fixtures explicit + Auto.
            for (const fixture of fixtures.filter(f => f.id.startsWith(`openpuff-${prefix}-wav-`) && f.shape)) {
                const car = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
                const pay = fs.readFileSync(new URL(fixture.payload, fixtureDir));
                const got = await runOpFile("OpenPuff Extract", car, fixture.values);
                bytes(`OpenPuff WAVE shape ${fixture.id} explicit`, got.bytes, pay);
                check(`OpenPuff WAVE shape ${fixture.id} stored name`, got.name === fixture.storedName, `got ${got.name}`);
                const autoValues = fixture.values.slice();
                autoValues[4] = "Auto";
                const auto = await runOpFile("OpenPuff Extract", car, autoValues);
                bytes(`OpenPuff WAVE shape ${fixture.id} Auto`, auto.bytes, pay);
            }

            // CFOP row 1 WAVE chain carrier 1 and row 2 ZIP with note.txt, folder and carrier 2.
            const row2Zip = makeOpenPuffZip([
                {name: "note.txt", data: Buffer.from("ignored")},
                {name: "dir/", data: Buffer.alloc(0)},
                {name: `openpuff-${prefix}-wav-chain-2.wav`, data: chain2}
            ]);
            const cfopChain = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers([chain1, row2Zip]), wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE CFOP row-1 carrier and row-2 ZIP expands in place (${version})`, cfopChain.bytes, chainPayload);
            check(`OpenPuff WAVE CFOP row-2 ZIP stored name (${version})`, cfopChain.name === "openpuff-wav-chain.txt", `got ${cfopChain.name}`);

            // ZIP with a plain valid WAVE entry reaches generic; encrypted/method/too-many fail specifically.
            await expectOpenPuffThrow(`OpenPuff WAVE ZIP containing a plain WAVE entry reaches generic (${version})`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([
                    {name: "notes.txt", data: Buffer.from("hello")},
                    {name: "plain.wav", data: plainWavCover},
                    {name: "folder/", data: Buffer.alloc(0)}
                ]), wavValues(version, "Medium", WAV_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff rejects an encrypted ZIP entry containing a ${version} WAVE carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "secret.wav", data: aCarrier, flags: 1}]), wavValues(version, "Medium", WAV_A)), "specific", "secret.wav");
            await expectOpenPuffThrow(`OpenPuff rejects an unsupported ZIP compression method for a ${version} WAVE carrier`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip([{name: "weird.wav", data: aCarrier, method: 12}]), wavValues(version, "Medium", WAV_A)), "specific", "weird.wav");
            const seventeenWav = Array.from({length: 17}, (_, i) => ({name: `carrier-${i + 1}.wav`, data: aCarrier}));
            await expectOpenPuffThrow(`OpenPuff rejects a ZIP expanding past 16 ${version} WAVE carriers`,
                () => runOpFile("OpenPuff Extract", makeOpenPuffZip(seventeenWav), wavValues(version, "Medium", WAV_A)), "specific", "too many carriers");

            // Content-only recognition ignores extension; mismatched other-format content stays on its own path.
            const renamedZip = makeOpenPuffZip([{name: "renamed.bin", data: aCarrier}]);
            const renamedGot = await runOpFile("OpenPuff Extract", renamedZip, wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE content detection ignores .bin entry name (${version})`, renamedGot.bytes, aPayload);
            check(`OpenPuff WAVE renamed entry stored name (${version})`, renamedGot.name === "openpuff-wav-note.txt", `got ${renamedGot.name}`);
            const otherIds = [
                "openpuff-401-a-rgba.png", "openpuff-401-aiff-a.aif", "openpuff-401-bmp-a.bmp",
                "openpuff-401-jpeg-a.jpg", "openpuff-401-au-a.au", "openpuff-401-mp3-a.mp3",
                "openpuff-401-mpg-a.mpg", "openpuff-401-flv-a.flv", "openpuff-401-pdf-a.pdf",
                "openpuff-401-swf-a.swf", "openpuff-401-tga-a.tga", "openpuff-401-vob-a.vob"
            ];
            for (const id of otherIds) {
                const fixture = fixtures.find(f => f.id === id);
                if (!fixture) continue;
                const other = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
                let msg = "";
                try { await runOpFile("OpenPuff Extract", other, wavValues(version, "Medium", WAV_A)); }
                catch (err) { msg = String(err && err.message ? err.message : err); }
                check(`OpenPuff ${version} non-WAVE ${id.split("-").pop()} content is not classified as WAVE`,
                    !msg.includes("Carrier 1: WAVE"), msg);
            }
            for (const [tag, form] of [["AVI", "AVI "], ["WEBP", "WEBP"]]) {
                const riffOther = wavBuild({form});
                await expectOpenPuffThrow(`OpenPuff ${version} RIFF/${tag} is not WAVE`,
                    () => runOpFile("OpenPuff Extract", riffOther, wavValues(version, "Medium", WAV_A)),
                    "specific", "must be a PNG");
            }

            // Accepted/ignored fields and trailing bytes decode the same payload.
            const altered = Buffer.from(aCarrier);
            let fmtStart = 12;
            while (fmtStart + 8 <= altered.length && altered.toString("latin1", fmtStart, fmtStart + 4).toUpperCase() !== "FMT ") {
                fmtStart += 8 + altered.readUInt32LE(fmtStart + 4);
            }
            altered.writeUInt32LE(0, fmtStart + 8 + 4); // sampleRate 0 (ignored)
            altered.writeUInt32LE(0, fmtStart + 8 + 8); // byteRate 0 (ignored)
            altered.writeUInt16LE(8, fmtStart + 8 + 14); // bitsPerSample 8 (ignored)
            const alteredGot = await runOpFile("OpenPuff Extract", altered, wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE ignored sampleRate/byteRate/bitsPerSample still decodes (${version})`, alteredGot.bytes, aPayload);
            const trailingGot = await runOpFile("OpenPuff Extract", Buffer.concat([aCarrier, Buffer.from("ignored trailing bytes")]), wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE trailing bytes still decode (${version})`, trailingGot.bytes, aPayload);

            // Synthetic malformed WAVE shapes fail with specific WAVE errors.
            const smallData = Buffer.from([0x79, 0x00, 0x79, 0x00]);
            const validChunks = () => [wavChunk("fmt ", wavFmt()), wavChunk("data", smallData)];
            for (const [label, buf] of [
                ["4-byte truncated header", aCarrier.subarray(0, 4)],
                ["8-byte truncated header", aCarrier.subarray(0, 8)],
                ["11-byte truncated header", aCarrier.subarray(0, 11)]
            ]) {
                await expectOpenPuffThrow(`OpenPuff WAVE rejects ${label} (${version})`,
                    () => runOpFile("OpenPuff Extract", buf, wavValues(version, "Medium", WAV_A)), "specific", "WAVE truncated header");
            }
            await expectOpenPuffThrow(`OpenPuff WAVE rejects RIFX magic (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({magic: "RIFX"}), wavValues(version, "Medium", WAV_A)), "specific", "must be a PNG");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects RIFF/AVI form (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({form: "AVI "}), wavValues(version, "Medium", WAV_A)), "specific", "must be a PNG");
            const highBit = Buffer.from(wavBuild());
            highBit.writeUInt32LE(0x80000000, 4);
            await expectOpenPuffThrow(`OpenPuff WAVE rejects RIFF high-bit size (${version})`,
                () => runOpFile("OpenPuff Extract", highBit, wavValues(version, "Medium", WAV_A)), "specific", "WAVE RIFF size");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects zero RIFF size (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({riffSize: 0}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE RIFF size");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects RIFF size beyond file (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({riffSize: 99999}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE RIFF size");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects chunk past RIFF (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("fmt ", wavFmt()), wavChunk("data", smallData, 999)]}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE chunk");
            const leftoverChunks = [wavChunk("fmt ", wavFmt()), wavChunk("data", smallData)];
            const leftover = wavBuild({chunks: leftoverChunks, riffSize: 4 + leftoverChunks[0].length + leftoverChunks[1].length + 2, trailing: Buffer.alloc(2)});
            await expectOpenPuffThrow(`OpenPuff WAVE rejects RIFF leftover bytes (${version})`,
                () => runOpFile("OpenPuff Extract", leftover, wavValues(version, "Medium", WAV_A)), "specific", "WAVE truncated chunk header");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects missing fmt (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("data", smallData)]}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE data chunk appears before fmt");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects missing data (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("fmt ", wavFmt())]}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE missing data");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects duplicate fmt (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("fmt ", wavFmt()), wavChunk("fmt ", wavFmt()), wavChunk("data", smallData)]}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE duplicate fmt");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects duplicate data (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("fmt ", wavFmt()), wavChunk("data", smallData), wavChunk("data", smallData)]}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE duplicate data");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects data before fmt (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("data", smallData), wavChunk("fmt ", wavFmt())]}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE data chunk appears before fmt");
            const oddPadded = wavBuild({chunks: [wavChunk("JUNK", Buffer.from("ABCDE")), Buffer.from([0]), wavChunk("fmt ", wavFmt()), wavChunk("data", smallData)]});
            await expectOpenPuffThrow(`OpenPuff WAVE rejects padded odd unknown chunk (${version})`,
                () => runOpFile("OpenPuff Extract", oddPadded, wavValues(version, "Medium", WAV_A)), "specific", "WAVE");
            for (const [label, fmt] of [
                ["fmt size 15", wavFmt({size: 15})],
                ["fmt size 17", wavFmt({size: 17})],
                ["format tag 2", wavFmt({tag: 2})],
                ["format tag 3", wavFmt({tag: 3})],
                ["format tag 6", wavFmt({tag: 6})],
                ["format tag 7", wavFmt({tag: 7})],
                ["format tag 65534", wavFmt({tag: 65534})],
                ["format tag 65535", wavFmt({tag: 65535})],
                ["channels 0", wavFmt({ch: 0, ba: 0})],
                ["blockAlign 0", wavFmt({ba: 0})],
                ["blockAlign wrong", wavFmt({ba: 7})]
            ]) {
                await expectOpenPuffThrow(`OpenPuff WAVE rejects ${label} (${version})`,
                    () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("fmt ", fmt), wavChunk("data", smallData)]}), wavValues(version, "Medium", WAV_A)),
                    "specific", "WAVE");
            }
            await expectOpenPuffThrow(`OpenPuff WAVE rejects empty data (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("fmt ", wavFmt()), wavChunk("data", Buffer.alloc(0))]}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE data chunk is empty");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects zero capacity (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("fmt ", wavFmt()), wavChunk("data", Buffer.alloc(640))]}), wavValues(version, "Medium", WAV_A)), "specific", "WAVE carrier capacity");
            await expectOpenPuffThrow(`OpenPuff WAVE rejects odd unknown unpadded? accepted as generic (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("JUNK", Buffer.from("ABCDE")), wavChunk("fmt ", wavFmt()), wavChunk("data", wavPlainData)]}), wavValues(version, "Medium", WAV_A)), "generic");
            await expectOpenPuffThrow(`OpenPuff WAVE odd data size accepted as generic (${version})`,
                () => runOpFile("OpenPuff Extract", wavBuild({chunks: [wavChunk("fmt ", wavFmt()), wavChunk("data", Buffer.concat([wavPlainData, Buffer.from([0x55])]))]}), wavValues(version, "Medium", WAV_A)), "generic");

            // Selected-bit damage -> generic; trailing ignored selected bits -> still decodes.
            const damaged = flipWavSelected(aCarrier, 1000);
            check(`OpenPuff WAVE damaged-carrier test flips selected bits (${version})`, damaged.flipped === 1000, String(damaged.flipped));
            await expectOpenPuffThrow(`OpenPuff WAVE damaged selected bits generic (${version})`,
                () => runOpFile("OpenPuff Extract", damaged.bytes, wavValues(version, "Medium", WAV_A)), "generic");
            const tailOffsets = wavSelectedOffsets(aCarrier);
            const tailFlip = Buffer.from(aCarrier);
            const tailCount = tailOffsets.length % 13;
            for (let i = tailOffsets.length - tailCount; i < tailOffsets.length; i++) tailFlip[tailOffsets[i]] ^= 1;
            const tailGot = await runOpFile("OpenPuff Extract", tailFlip, wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE trailing selected bits ignored (${version})`, tailGot.bytes, aPayload);

            // WAVE bytes with PDF/MPEG/MP3 markers in trailing bytes stay WAVE.
            const marker = Buffer.from("%PDF-1.4\n\u0000\u0000\u0001\u00ba\u00ff\u00fb\u0090", "latin1");
            const markedGot = await runOpFile("OpenPuff Extract", Buffer.concat([aCarrier, marker]), wavValues(version, "Medium", WAV_A));
            bytes(`OpenPuff WAVE PDF/MPEG/MP3 trailing markers stay WAVE (${version})`, markedGot.bytes, aPayload);

            // Mixed CFOP chains for all WAVE mixed classes.
            for (const fixture of fixtures.filter(f => f.id.startsWith(`openpuff-${prefix}-wav-mixed-`))) {
                try {
                    const memberData = fixture.members.map(name => fs.readFileSync(new URL(name, fixtureDir)));
                    const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
                    const got = await runOpFile("OpenPuff Extract", T.openpuff.packCarriers(memberData), fixture.values);
                    bytes(`OpenPuff WAVE mixed CFOP ${fixture.id}`, got.bytes, expected);
                    check(`OpenPuff WAVE mixed CFOP stored name ${fixture.id}`, got.name === fixture.storedName, `got ${got.name}`);
                } catch (err) {
                    report(`OpenPuff WAVE mixed CFOP ${fixture.id}`, String(err && err.message ? err.message : err));
                }
            }
        }
    }

}

/* -------------------------------------------------------------------- JSteg */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    for (const fixture of (fixtureManifest.fixtures || []).filter(f => f.operation === "JSteg Extract")) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const png = PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6});
    await throws("JSteg rejects a non-JPEG", () => runOp("JSteg Extract", png, []));
    // A clean JPEG has no JSteg header; whatever its first coefficients say,
    // the claimed length runs past the usable coefficients or the width is 0.
    const clean = fs.readFileSync(new URL("jphide.jpg", fixtureDir));
    await throws("JSteg rejects a JPEG without JSteg data", () => runOp("JSteg Extract", clean, []));
}

/* --------------------------------------------------------------- JSteg-Shell */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "JSteg-Shell Extract");
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            const got = await runOpFile(fixture.operation, carrier, fixture.values);
            bytes(`${fixture.id} · ${fixture.tool}`, got.bytes, expected);
            check(`${fixture.id} · recovered file name`, got.name === fixture.expectedName, `got ${got.name}`);
            if (fixture.values[0]) {
                await throws(`${fixture.id} · rejects a wrong password`,
                    () => runOp(fixture.operation, carrier, ["wrong-password"]));
            }
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    check("JSteg-Shell fixtures cover legacy, RC4-40, cMk4 and cMk5",
        fixtures.some(f => f.id === "jstegshell-legacy") &&
        fixtures.some(f => f.id === "jstegshell-rc4") &&
        fixtures.some(f => f.id === "jstegshell-cmk4") &&
        fixtures.some(f => f.id === "jstegshell-cmk5"));
    const endNamed = Buffer.concat([
        Buffer.from("data before the name"),
        Buffer.from("end-name.txt\0"),
        Buffer.from([13]),
        Buffer.from("korejwa")
    ]);
    const parsed = T.jstegShellParse(endNamed);
    check("JSteg-Shell legacy parser finds a trailing name",
        parsed.name === "end-name.txt" && Buffer.from(parsed.data).toString() === "data before the name",
        JSON.stringify({name: parsed.name, data: Buffer.from(parsed.data).toString()}));
    const png = PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6});
    await throws("JSteg-Shell rejects a non-JPEG", () => runOp("JSteg-Shell Extract", png, [""]));
    await throws("JSteg-Shell rejects plain JSteg", () => runOp("JSteg-Shell Extract", fs.readFileSync(new URL("jsteg.jpg", fixtureDir)), [""]));
}

/* ----------------------------------------------------------------------- F5 */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    for (const fixture of (fixtureManifest.fixtures || []).filter(f => f.operation === "F5 Extract")) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            const wrong = fixture.values.slice();
            wrong[0] = "wrong-" + fixture.id;
            await wrongSecret(`${fixture.id} does not reveal the payload with a wrong password`,
                () => runOp(fixture.operation, carrier, wrong), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const png = PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6});
    await throws("F5 rejects a non-JPEG", () => runOp("F5 Extract", png, ["abc123"]));
    const clean = fs.readFileSync(new URL("jphide.jpg", fixtureDir));
    await throws("F5 rejects a JPEG without F5 data", () => runOp("F5 Extract", clean, ["browser-f5-pass"]));
}

/* --------------------------------------------------------------- SilentEye */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const silentEyeFixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "SilentEye Extract");
    for (const fixture of silentEyeFixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            if (fixture.values[6]) {
                await wrongSecret(`${fixture.id} does not reveal the message with a wrong passphrase`,
                    () => runOp(fixture.operation, carrier, fixture.values.slice(0, 6).concat("wrong-" + fixture.id)), expected);
            }
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    check("SilentEye fixtures cover BMP, WAV and JPEG, inline and EQUI, with and without a passphrase",
        silentEyeFixtures.some(f => f.carrier.endsWith(".bmp")) &&
            silentEyeFixtures.some(f => f.carrier.endsWith(".wav")) &&
            silentEyeFixtures.some(f => f.carrier.endsWith(".jpg")) &&
            silentEyeFixtures.some(f => f.values[3].includes("INLINE")) &&
            silentEyeFixtures.some(f => f.values[3].includes("EQUI")) &&
            silentEyeFixtures.some(f => f.values[6]) &&
            silentEyeFixtures.some(f => f.values[7] === 9),
        JSON.stringify(silentEyeFixtures.map(f => f.id)));

    {
        const pass = "silenteye-aes128";
        const iv = Buffer.from(crypto.createHash("md5").update(pass).digest("hex").slice(0, 16), "ascii");
        const cipher = crypto.createCipheriv("aes-128-cbc", Buffer.from("Silent Eye Encry"), iv);
        const inner = Buffer.from("2SilentEye AES-128 branch", "utf8");
        const encrypted = Buffer.concat([cipher.update(inner), cipher.final()]);
        bytes("SilentEye decrypts the AES-128 fixed-key layout",
            await T.silentEyeAesDecrypt(encrypted, pass, "Silent Eye Encry"), inner);
    }
    const bmp = fs.readFileSync(new URL("silenteye-bmp.bmp", fixtureDir));
    const wav = fs.readFileSync(new URL("silenteye-wav.wav", fixtureDir));
    const text = fs.readFileSync(new URL("silenteye.payload.txt", fixtureDir));
    const file = fs.readFileSync(new URL("silenteye.payload.bin", fixtureDir));
    bytes("SilentEye Auto finds a BMP signature header",
        await runOp("SilentEye Extract", bmp, ["Auto", "3", "Auto", "Equidistribution (EQUI)", "RGB", "2", ""]), text);
    bytes("SilentEye Auto finds a WAV ending header",
        await runOp("SilentEye Extract", wav, ["Auto", "3", "Auto", "Equidistribution (EQUI)", "RGB", "2", ""]), file);
    {
        const bmpPixels = T.silentEyeReadBmp(bmp);
        const rgba = Buffer.alloc(bmpPixels.width * bmpPixels.height * 4);
        for (let i = 0; i < bmpPixels.width * bmpPixels.height; i++) {
            rgba[i * 4] = bmpPixels.pixels[i * 3];
            rgba[i * 4 + 1] = bmpPixels.pixels[i * 3 + 1];
            rgba[i * 4 + 2] = bmpPixels.pixels[i * 3 + 2];
            rgba[i * 4 + 3] = 255;
        }
        const bmpPng = PNG.sync.write({width: bmpPixels.width, height: bmpPixels.height, data: rgba}, {colorType: 6});
        bytes("SilentEye reads a PNG conversion of a BMP carrier",
            await runOp("SilentEye Extract", bmpPng,
                ["PNG", "3", "Signature (BMP/JPEG)", "Equidistribution (EQUI)", "RGB", "2", ""]), text);
        bytes("SilentEye Auto detects a PNG carrier",
            await runOp("SilentEye Extract", bmpPng,
                ["Auto", "3", "Auto", "Equidistribution (EQUI)", "RGB", "2", ""]), text);
    }
    {
        // An indexed PNG whose palette paints every entry the same colour is
        // flat in RGB; its content is in the index plane, which SilentEye cannot
        // read. The operation should say that rather than report a bad payload.
        const chunk = (type, data) => {
            const out = Buffer.alloc(12 + data.length);
            out.writeUInt32BE(data.length, 0);
            out.write(type, 4, "latin1");
            data.copy(out, 8);
            out.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, "latin1"), data])), 8 + data.length);
            return out;
        };
        const ihdr = Buffer.alloc(13);
        ihdr.writeUInt32BE(4, 0);
        ihdr.writeUInt32BE(4, 4);
        ihdr[8] = 8;
        ihdr[9] = 3;
        const plte = Buffer.alloc(24);
        for (let i = 0; i < 8; i++) plte[i * 3 + 2] = 255;
        const rows = [];
        for (let y = 0; y < 4; y++) rows.push(Buffer.from([0, 0, 1, 2, 3]));
        const flatPng = Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            chunk("IHDR", ihdr),
            chunk("PLTE", plte),
            chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
            chunk("IEND", Buffer.alloc(0))
        ]);
        try {
            await runOp("SilentEye Extract", flatPng, ["PNG", "2", "Signature (BMP/JPEG)", "Equidistribution (EQUI)", "R", "2", ""]);
            report("SilentEye explains a uniform-palette PNG", "operation returned data");
        } catch (err) {
            check("SilentEye explains a uniform-palette PNG",
                /palette entries all map to/.test(String(err && err.message)), String(err && err.message));
        }
    }
    await wrongSecret("SilentEye does not reveal the BMP message with the wrong bit count",
        () => runOp("SilentEye Extract", bmp, ["BMP", "4", "Signature (BMP/JPEG)", "Equidistribution (EQUI)", "RGB", "2", ""]), text);
    await wrongSecret("SilentEye does not reveal the BMP message with the wrong colours",
        () => runOp("SilentEye Extract", bmp, ["BMP", "3", "Signature (BMP/JPEG)", "Equidistribution (EQUI)", "R", "2", ""]), text);
    await throws("SilentEye rejects a signature header on a WAV",
        () => runOp("SilentEye Extract", wav, ["WAV", "3", "Signature (BMP/JPEG)", "Equidistribution (EQUI)", "RGB", "2", ""]));

    const jpegCarrier = fs.readFileSync(new URL("silenteye-jpeg.jpg", fixtureDir));
    const jpegText = fs.readFileSync(new URL("silenteye-jpeg.payload.txt", fixtureDir));
    const jpegBlock = fs.readFileSync(new URL("silenteye-jpeg-block.jpg", fixtureDir));
    const jpegBlockPayload = fs.readFileSync(new URL("silenteye-jpeg-small.payload.bin", fixtureDir));
    bytes("SilentEye Auto finds a JPEG signature header",
        await runOp("SilentEye Extract", jpegCarrier,
            ["Auto", "3", "Auto", "Equidistribution (EQUI)", "RGB", "2", "", 5]), jpegText);
    bytes("SilentEye Auto finds a JPEG bottom header",
        await runOp("SilentEye Extract", fs.readFileSync(new URL("silenteye-jpeg-bottom.jpg", fixtureDir)),
            ["Auto", "3", "Auto", "Equidistribution (EQUI)", "RGB", "2", "silenteye-jpeg-bottom", 11]), jpegText);
    bytes("SilentEye reads a JPEG carrier through the block walk",
        await runOp("SilentEye Extract", jpegBlock,
            ["JPEG", "3", "Top / beginning", "Equidistribution (EQUI)", "RGB", "2", "silenteye-jpeg-seed", 9]), jpegBlockPayload);
    await wrongSecret("SilentEye does not reveal the JPEG message with the wrong luminance interval",
        () => runOp("SilentEye Extract", jpegCarrier,
            ["JPEG", "3", "Signature (BMP/JPEG)", "Equidistribution (EQUI)", "RGB", "2", "", 6]), jpegText);
    await wrongSecret("SilentEye does not reveal the JPEG message with the wrong passphrase",
        () => runOp("SilentEye Extract", jpegCarrier,
            ["JPEG", "3", "Signature (BMP/JPEG)", "Equidistribution (EQUI)", "RGB", "2", "wrong-seed", 5]), jpegText);
    await throws("SilentEye rejects a JPEG header at the wrong position",
        () => runOp("SilentEye Extract", jpegCarrier,
            ["JPEG", "3", "Top / beginning", "Equidistribution (EQUI)", "RGB", "2", "", 5]));
    await throws("SilentEye rejects a non-carrier image",
        () => runOp("SilentEye Extract", PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6}), ["Auto", "3", "Auto", "Equidistribution (EQUI)", "RGB", "2", ""]));
}

/* --------------------------------------------------- PNG palette index plane */
{
    const chunk = (type, data) => {
        const out = Buffer.alloc(12 + data.length);
        out.writeUInt32BE(data.length, 0);
        out.write(type, 4, "latin1");
        data.copy(out, 8);
        out.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, "latin1"), data])), 8 + data.length);
        return out;
    };
    const indexedPng = (width, height, depth, indices, paletteSize) => {
        const ihdr = Buffer.alloc(13);
        ihdr.writeUInt32BE(width, 0);
        ihdr.writeUInt32BE(height, 4);
        ihdr[8] = depth;
        ihdr[9] = 3;
        const plte = Buffer.alloc(paletteSize * 3);
        for (let i = 0; i < paletteSize; i++) {
            plte[i * 3] = i * 17;
            plte[i * 3 + 1] = 255 - i * 17;
            plte[i * 3 + 2] = i;
        }
        const stride = Math.ceil(width * depth / 8);
        const raw = Buffer.alloc(height * (stride + 1));
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const value = indices[y * width + x];
                if (depth === 8) {
                    raw[y * (stride + 1) + 1 + x] = value;
                } else if (depth === 4) {
                    const at = y * (stride + 1) + 1 + (x >> 1);
                    if (x % 2 === 0) raw[at] |= value << 4;
                    else raw[at] |= value;
                }
            }
        }
        return Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            chunk("IHDR", ihdr),
            chunk("PLTE", plte),
            chunk("IDAT", zlib.deflateSync(raw)),
            chunk("IEND", Buffer.alloc(0))
        ]);
    };
    const indices8 = [0, 1, 2, 3, 4, 5, 6, 7, 7, 6, 5, 4, 3, 2, 1, 0];
    const plane8 = await runOp("PNG Palette Index Reveal", indexedPng(4, 4, 8, indices8, 8), []);
    const decoded8 = PNG.sync.read(plane8);
    const mismatch8 = indices8.findIndex((value, i) => decoded8.data[i * 4] !== Math.round(value * 255 / 7) ||
        decoded8.data[i * 4 + 1] !== decoded8.data[i * 4] || decoded8.data[i * 4 + 2] !== decoded8.data[i * 4]);
    check("PNG Palette Index Reveal expands an 8-bit index plane",
        decoded8.width === 4 && decoded8.height === 4 && mismatch8 === -1,
        `w=${decoded8.width} h=${decoded8.height} firstMismatch=${mismatch8} ${JSON.stringify([...decoded8.data.subarray(0, 8)])}`);
    const indices4 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    const plane4 = await runOp("PNG Palette Index Reveal", indexedPng(4, 4, 4, indices4, 16), []);
    const decoded4 = PNG.sync.read(plane4);
    check("PNG Palette Index Reveal unpacks a 4-bit index plane",
        indices4.every((value, i) => decoded4.data[i * 4] === Math.round(value * 255 / 15)),
        JSON.stringify([...decoded4.data.subarray(0, 8)]));
    await throws("PNG Palette Index Reveal rejects a true-colour PNG",
        () => runOp("PNG Palette Index Reveal", PNG.sync.write({width: 2, height: 2, data: Buffer.alloc(16, 128)}, {colorType: 6}), []));
}

/* --------------------------------------------------------------- QuickStego */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "QuickStego Extract");
    check("QuickStego has two vendor carriers", fixtures.length === 2,
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const plain = fs.readFileSync(new URL("quickstego-short.bmp", fixtureDir));
    // Flip one header bit (the red LSB of the top-left pixel) to break the QCE_S header.
    const plainBmp = Buffer.from(plain);
    const plainOff = plainBmp.readUInt32LE(10);
    const plainHeight = plainBmp.readInt32LE(22);
    const plainStride = (plainBmp.readInt32LE(18) * 3 + 3) & ~3;
    plainBmp[plainOff + (plainHeight - 1) * plainStride + 2] ^= 1;
    await throws("QuickStego rejects a BMP without its QCE_S header",
        () => runOp("QuickStego Extract", plainBmp, []));
    await throws("QuickStego rejects a truncated BMP",
        () => runOp("QuickStego Extract", plain.subarray(0, 200), []));
    const expected = fs.readFileSync(new URL("quickstego-short.payload.txt", fixtureDir), "utf8");
    const flipped = Buffer.from(plain);
    // Flip bit 7 of the payload's sixth character: char index 13 + 5 = 18, first pixel of that
    // character group, red byte of the bottom-up BMP row.
    const width = flipped.readInt32LE(18), height = flipped.readInt32LE(22);
    const stride = (width * 3 + 3) & ~3;
    const charIndex = 13 + 5;
    const pixel = charIndex * 3;
    const x = Math.floor(pixel / height), y = pixel % height;
    const at = plainOff + (height - 1 - y) * stride + x * 3 + 2;
    flipped[at] ^= 1;
    const changed = await runOp("QuickStego Extract", flipped, []);
    const wanted = expected.slice(0, 5) + String.fromCharCode(expected.charCodeAt(5) ^ 0x80) + expected.slice(6);
    check("QuickStego flipping one carrier bit changes one character",
        Buffer.from(changed).equals(Buffer.from(wanted, "utf8")),
        JSON.stringify(Buffer.from(changed).toString("utf8")));
}

/* -------------------------------------------------------------------- SNOW */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    for (const fixture of (fixtureManifest.fixtures || []).filter(f => f.operation === "SNOW Extract")) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            if (fixture.values[0]) {
                const wrong = fixture.values.slice();
                wrong[0] = "wrong-" + fixture.id;
                await wrongSecret(`${fixture.id} does not reveal the message with a wrong password`,
                    () => runOp(fixture.operation, carrier, wrong), expected);
            }
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    await throws("SNOW rejects a cover with no start tab",
        () => runOp("SNOW Extract", fs.readFileSync(new URL("snow-cover.txt", fixtureDir)), ["", false]));
    await throws("SNOW rejects a group of more than seven spaces",
        () => runOp("SNOW Extract", "text\t        \n", ["", false]));
}

/* -------------------------------------------------------------- Gifshuffle */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "Gifshuffle Extract");
    check("Gifshuffle has four vendor carriers", fixtures.length === 4,
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const ice = fixtures.find(f => f.id === "gifshuffle-ice");
    if (ice) {
        try {
            const carrier = fs.readFileSync(new URL(ice.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(ice.payload, fixtureDir));
            const wrong = ice.values.slice();
            wrong[0] = "wrong-gifshuffle-pass";
            await wrongSecret("Gifshuffle rejects a wrong password (does not reveal the payload)",
                () => runOp(ice.operation, carrier, wrong), expected);
        } catch (err) {
            report("Gifshuffle wrong-password rejection", String(err && err.message ? err.message : err));
        }
    }
    const legacy = fixtures.find(f => f.id === "gifshuffle-ice-v1");
    if (legacy) {
        try {
            const carrier = fs.readFileSync(new URL(legacy.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(legacy.payload, fixtureDir));
            const wrong = legacy.values.slice();
            wrong[2] = false;
            await wrongSecret("Gifshuffle rejects a -1 carrier without Legacy v1 (does not reveal the payload)",
                () => runOp(legacy.operation, carrier, wrong), expected);
        } catch (err) {
            report("Gifshuffle legacy-option rejection", String(err && err.message ? err.message : err));
        }
    }
    // A plain 2x2 GIF whose four-colour palette is already in natural order:
    // the permutation decodes to zero, so there is no leading-one sentinel.
    const plainGif = Buffer.from("R0lGODlhAgACAPEAAAAAAAAAAQAAAgAAAyH5BAAAAAAALAAAAAACAAIAAAIChFEAOw==", "base64");
    await throws("Gifshuffle rejects a plain GIF with a sorted palette",
        () => runOp("Gifshuffle Extract", plainGif, ["", false, false]));
}

/* --------------------------------------------------------------- zwsp-steg */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "zwsp-steg Extract");
    check("zwsp-steg fixtures cover the 3-symbol and full alphabets",
        fixtures.some(f => f.id === "zwsp-steg-3") && fixtures.some(f => f.id === "zwsp-steg-5"),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir), "utf8");
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir), "utf8");
            const got = await runOp(fixture.operation, carrier, fixture.values);
            check(`${fixture.id} · ${fixture.tool}`, got === expected,
                `got ${JSON.stringify(got.slice(0, 100))}`);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const fullFixture = fixtures.find(f => f.id === "zwsp-steg-5");
    if (fullFixture) {
        try {
            const carrier = fs.readFileSync(new URL(fullFixture.carrier, fixtureDir), "utf8");
            const expected = fs.readFileSync(new URL(fullFixture.payload, fixtureDir), "utf8");
            check("zwsp-steg Auto selects full mode from U+200E/U+200F",
                await runOp("zwsp-steg Extract", carrier, ["Auto"]) === expected);
        } catch (err) {
            report("zwsp-steg Auto selects full mode from U+200E/U+200F", String(err && err.message ? err.message : err));
        }
    }
    await throws("zwsp-steg rejects text with no zero-width characters",
        () => runOp("zwsp-steg Extract", "plain text", ["Auto"]));
    await throws("zwsp-steg rejects a truncated stream",
        () => T.zwspStegDecode("\u200b\u200c", false));
}

/* -------------------------------------------------------------------- Steg */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "Steg Extract");
    check("Steg has a vendor carrier", fixtures.some(f => f.id === "steg"),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir), "utf8");
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir), "utf8");
            const got = await runOp(fixture.operation, carrier, fixture.values);
            check(`${fixture.id} · ${fixture.tool}`, got === expected,
                `got ${JSON.stringify(got.slice(0, 100))}`);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const stegCarrier = fs.readFileSync(new URL("steg.txt", fixtureDir), "utf8");
    const stegChars = [32, 160, 8195, 8194, 8192, 8196, 8197, 8200];
    check("Steg fixture uses all eight space characters",
        stegChars.every(code => [...stegCarrier].some(ch => ch.codePointAt(0) === code)));
    await throws("Steg rejects text with no Steg space characters",
        () => runOp("Steg Extract", "plain text", []));
    await throws("Steg rejects a carrier too short for one byte",
        () => runOp("Steg Extract", " ", []));
}

/* --------------------------------------------------------------- PDFStego */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "PDFStego Extract");
    check("PDFStego has a vendor carrier", fixtures.some(f => f.id === "pdfstego"),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            await wrongSecret(`${fixture.id} does not reveal the payload with a wrong password`,
                () => runOp(fixture.operation, carrier, ["wrong-pdfstego-pass"]), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    await throws("PDFStego rejects a non-PDF carrier",
        () => runOp("PDFStego Extract", Buffer.from("not a PDF"), ["pdfstego-pass"]));
    await throws("PDFStego rejects a PDF with no hidden payload",
        () => runOp("PDFStego Extract",
            Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"),
            ["pdfstego-pass"]));
}

/* --------------------------------------------------------------- pdf_hide */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "pdf_hide Extract");
    check("pdf_hide has default, improved and custom-range carriers",
        fixtures.some(f => f.id === "pdfhide") &&
            fixtures.some(f => f.id === "pdfhide-improved") &&
            fixtures.some(f => f.id === "pdfhide-custom-range"),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            const wrong = fixture.values.slice();
            wrong[0] = "wrong-pdf-hide-pass";
            await wrongSecret(`${fixture.id} does not reveal the payload with a wrong key`,
                () => runOp(fixture.operation, carrier, wrong), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    {
        // CPython 3.14: [random.Random(k).random() for _ in range(8)]
        const expected = [
            0.2807114156368399, 0.2676609638894464, 0.655555125306274,
            0.8873191948863154, 0.09983198919042746, 0.42374282465127733,
            0.7648337759214012, 0.6633602311258872
        ];
        const prng = await T.pdfHidePythonRandom("browser-pdf-hide-pass");
        const got = expected.map(() => prng.random());
        check("pdf_hide reproduces Python random.Random(str)",
            got.every((value, i) => value === expected[i]), JSON.stringify(got));
        const unicodeExpected = [
            0.3161450824789953, 0.8799216776948924, 0.30959477294755033,
            0.7886133598324562, 0.3357434222152216, 0.5046115164400159
        ];
        const unicodePrng = await T.pdfHidePythonRandom("café");
        const unicodeGot = unicodeExpected.map(() => unicodePrng.random());
        check("pdf_hide seeds Python random from UTF-8",
            unicodeGot.every((value, i) => value === unicodeExpected[i]), JSON.stringify(unicodeGot));
    }
    await throws("pdf_hide rejects a non-PDF carrier",
        () => runOp("pdf_hide Extract", Buffer.from("not a PDF"), ["browser-pdf-hide-pass", "4", 0.1, false, false]));
    await throws("pdf_hide rejects a PDF with no TJ arrays",
        () => runOp("pdf_hide Extract",
            Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"),
            ["browser-pdf-hide-pass", "4", 0.1, false, false]));
    const defaultCarrier = fs.readFileSync(new URL("pdfhide.pdf", fixtureDir));
    await throws("pdf_hide rejects a default carrier with Improvements enabled",
        () => runOp("pdf_hide Extract", defaultCarrier, ["browser-pdf-hide-pass", "4", 0.1, true, false]));
}

/* -------------------------------------------------------------- HiddenWave */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "HiddenWave Extract");
    check("HiddenWave has a vendor fixture", fixtures.length > 0, JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            const parsed = T.wavStegParse(carrier, "HiddenWave");
            check(`${fixture.id} parses the WAV frames`,
                parsed.bitsPerSample === fixture.sampleBits &&
                    parsed.channels === fixture.channels &&
                    parsed.sampleCount === fixture.frames * fixture.channels,
                JSON.stringify({bits: parsed.bitsPerSample, channels: parsed.channels, samples: parsed.sampleCount}));
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const plainWav = fs.readFileSync(new URL("wavsteg-16-mono.wav", fixtureDir));
    await throws("HiddenWave rejects a non-WAV", () => runOp("HiddenWave Extract", Buffer.from("not a WAV file"), []));
    await throws("HiddenWave rejects a truncated WAV", () => runOp("HiddenWave Extract", Buffer.from(plainWav).subarray(0, 40), []));
    await throws("HiddenWave rejects a WAV with no ### marker", () => runOp("HiddenWave Extract", plainWav, []));
}

/* ----------------------------------------------------------------- Stegano */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "Stegano Extract");
    check("Stegano has vendor fixtures", fixtures.length >= 3, JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const sequences = {
        identity: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        triangular: [0, 1, 3, 6, 10, 15, 21, 28, 36, 45],
        eratosthenes: [2, 3, 5, 7, 11, 13, 17, 19, 23, 29],
        composite: [4, 6, 8, 9, 10, 12, 14, 15, 16, 18],
        fibonacci: [1, 2, 3, 5, 8, 13, 21, 34, 55, 89],
        logarithmic: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30],
        lfsr: [2, 4, 9, 18, 36, 73, 146, 292, 585, 147]
    };
    for (const [kind, expectedValues] of Object.entries(sequences)) {
        const next = T.steganoGenerator(kind, 1024);
        const got = expectedValues.map(() => next());
        check(`Stegano ${kind} generator matches the vendor`,
            got.length === expectedValues.length && got.every((value, i) => value === expectedValues[i]),
            JSON.stringify(got));
    }
    const eratosthenesCarrier = fs.readFileSync(new URL("stegano-eratosthenes.png", fixtureDir));
    await throws("Stegano rejects the wrong generator",
        () => runOp("Stegano Extract", eratosthenesCarrier, ["Default (identity)", 0, "UTF-8"]));
    await throws("Stegano rejects the wrong shift",
        () => runOp("Stegano Extract", eratosthenesCarrier, ["Eratosthenes (primes)", 4, "UTF-8"]));
    const blackImage = Buffer.alloc(16 * 16 * 4);
    await throws("Stegano rejects an image with no length prefix",
        () => runOp("Stegano Extract", PNG.sync.write({width: 16, height: 16, data: blackImage}), ["Default (identity)", 0, "UTF-8"]));
}

/* -------------------------------------------------------------- wbStego4open */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "wbStego4open Extract");
    check("wbStego4open has vendor fixtures for BMP, text, HTML, PDF and even distribution",
        fixtures.length >= 10 &&
            fixtures.some(f => f.id === "wbstego-24") &&
            fixtures.some(f => f.id === "wbstego-8") &&
            fixtures.some(f => f.id === "wbstego-4") &&
            fixtures.some(f => f.id === "wbstego-even") &&
            fixtures.some(f => f.id === "wbstego-text") &&
            fixtures.some(f => f.id === "wbstego-html") &&
            fixtures.some(f => f.id === "wbstego-standard") &&
            fixtures.some(f => f.id === "wbstego-pdf"),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        if (fixture.protected) continue;
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const fixture = name => fs.readFileSync(new URL(name, fixtureDir));
    const payload = name => fs.readFileSync(new URL(name, fixtureDir));
    bytes("wbStego4open reads a 24-bit BMP with the BMP option",
        await runOp("wbStego4open Extract", fixture("wbstego-24.bmp"), ["BMP"]),
        payload("wbstego.payload.txt"));
    bytes("wbStego4open reads an 8-bit BMP",
        await runOp("wbStego4open Extract", fixture("wbstego-8.bmp"), ["BMP"]),
        payload("wbstego.payload.bin"));
    bytes("wbStego4open reads a 4-bit BMP",
        await runOp("wbStego4open Extract", fixture("wbstego-4.bmp"), ["BMP"]),
        payload("wbstego.payload.txt"));
    bytes("wbStego4open undoes the even-distribution spacing",
        await runOp("wbStego4open Extract", fixture("wbstego-even.bmp"), ["BMP"]),
        payload("wbstego-even.payload.txt"));
    bytes("wbStego4open reads the compatible text method",
        await runOp("wbStego4open Extract", fixture("wbstego-text.txt"), ["Text/HTML (compatible)"]),
        payload("wbstego-text.payload.txt"));
    bytes("wbStego4open reads the compatible HTML method",
        await runOp("wbStego4open Extract", fixture("wbstego-html.htm"), ["Text/HTML (compatible)"]),
        payload("wbstego-html.payload.txt"));
    bytes("wbStego4open reads the standard text method",
        await runOp("wbStego4open Extract", fixture("wbstego-standard.txt"), ["Text (standard)"]),
        payload("wbstego-standard.payload.txt"));
    bytes("wbStego4open reads a PDF carrier",
        await runOp("wbStego4open Extract", fixture("wbstego-pdf.pdf"), ["PDF"]),
        payload("wbstego-pdf.payload.txt"));

    const named = await runOpFile("wbStego4open Extract", fixture("wbstego-24.bmp"), ["Auto"]);
    check("wbStego4open keeps the stored three-character extension", named.name === "wbstego.txt",
        JSON.stringify(named.name));
    const binaryNamed = await runOpFile("wbStego4open Extract", fixture("wbstego-8.bmp"), ["Auto"]);
    check("wbStego4open names a binary payload from its stored extension", binaryNamed.name === "wbstego.bin",
        JSON.stringify(binaryNamed.name));

    await throws("wbStego4open rejects the standard reader on a compatible carrier",
        () => runOp("wbStego4open Extract", fixture("wbstego-text.txt"), ["Text (standard)"]));
    await throws("wbStego4open rejects the compatible reader on a standard carrier",
        () => runOp("wbStego4open Extract", fixture("wbstego-standard.txt"), ["Text/HTML (compatible)"]));
    await throws("wbStego4open rejects the PDF reader on a BMP",
        () => runOp("wbStego4open Extract", fixture("wbstego-24.bmp"), ["PDF"]));
    const blankBmp = Buffer.from("424d3a00000000000000360000002800000001000000010000000100180000000000040000000000000000000000000000000000000000000000", "hex");
    await throws("wbStego4open rejects an ordinary BMP with no length header",
        () => runOp("wbStego4open Extract", blankBmp, ["BMP"]));

    try {
        await runOp("wbStego4open Extract", fixture("wbstego-protected.bmp"), ["Auto"]);
        report("wbStego4open rejects the protected Blowfish carrier", "did not throw");
    } catch (err) {
        check("wbStego4open rejects the protected Blowfish carrier",
            /protected/i.test(String(err && err.message ? err.message : err)),
            String(err && err.message ? err.message : err));
    }
}

/* --------------------------------------------------------------- StegCloak */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "StegCloak Extract");
    check("StegCloak has vendor fixtures for encrypted, HMAC, plaintext and UTF-8 carriers",
        fixtures.length >= 4 &&
            fixtures.some(f => f.id === "stegcloak-encrypted") &&
            fixtures.some(f => f.id === "stegcloak-integrity") &&
            fixtures.some(f => f.id === "stegcloak-plain") &&
            fixtures.some(f => f.id === "stegcloak-unicode"),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir), "utf8");
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir), "utf8");
            const got = await runOp(fixture.operation, carrier, fixture.values);
            check(`${fixture.id} · ${fixture.tool}`, got === expected, JSON.stringify(got));
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const fixture = name => fs.readFileSync(new URL(name, fixtureDir), "utf8");
    const plain = fixture("stegcloak-plain.txt");
    check("StegCloak ignores the password on a no-encryption carrier",
        await runOp("StegCloak Extract", plain, ["ignored password"]) === fixture("stegcloak-plain.payload.txt"));
    await throws("StegCloak rejects an encrypted carrier with no password",
        () => runOp("StegCloak Extract", fixture("stegcloak-integrity.txt"), [""]));
    await throws("StegCloak rejects a wrong HMAC password",
        () => runOp("StegCloak Extract", fixture("stegcloak-integrity.txt"), ["not-the-password"]));

    const chars = Array.from(fixture("stegcloak-integrity.txt"));
    const invisible = /[\u200c\u200d\u2061-\u2064]/;
    for (let i = chars.length - 1; i >= 0; i--) {
        if (!invisible.test(chars[i])) continue;
        chars[i] = chars[i] === "\u200c" ? "\u200d" : "\u200c";
        break;
    }
    await throws("StegCloak rejects an altered carrier",
        () => runOp("StegCloak Extract", chars.join(""), ["browser-stegcloak-hmac"]));
    await throws("StegCloak rejects text with no invisible stream",
        () => runOp("StegCloak Extract", "This is ordinary text with no StegCloak stream.", [""]));
    await throws("StegCloak rejects a truncated invisible stream",
        () => runOp("StegCloak Extract", "\u200c\u200d\u2061", [""]));
}

/* ------------------------------------------------------------------ WavSteg */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const wavstegFixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "WavSteg Extract");
    for (const fixture of wavstegFixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            const parsed = T.wavStegParse(carrier);
            const lsb = fixture.values[0];
            const capacity = Math.floor(parsed.sampleCount * lsb / 8);
            check(`${fixture.id} parses the WAV samples`,
                parsed.bitsPerSample === fixture.sampleBits &&
                    parsed.channels === fixture.channels &&
                    parsed.sampleCount === fixture.frames * fixture.channels &&
                    parsed.sampleBytes === parsed.bitsPerSample / 8,
                JSON.stringify({bits: parsed.bitsPerSample, channels: parsed.channels, samples: parsed.sampleCount, bytes: parsed.sampleBytes}));
            const all = await runOp(fixture.operation, carrier, [lsb, 0]);
            check(`${fixture.id} recovers the whole LSB capacity when the count is zero`,
                all.length === capacity, `${all.length} bytes, expected ${capacity}`);
            await throws(`${fixture.id} rejects a byte count beyond its capacity`,
                () => runOp(fixture.operation, carrier, [lsb, capacity + 1]));
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const widths = new Set(wavstegFixtures.map(fixture => fixture.sampleBits));
    check("WavSteg fixtures cover 8-, 16-, 24- and 32-bit PCM",
        [8, 16, 24, 32].every(bits => widths.has(bits)),
        JSON.stringify([...widths].sort((a, b) => a - b)));
    const mono = fs.readFileSync(new URL("wavsteg-16-mono.wav", fixtureDir));
    await throws("WavSteg rejects a non-WAV", () => runOp("WavSteg Extract", Buffer.from("not a WAV file"), [2, 8]));
    await throws("WavSteg rejects a truncated WAV", () => runOp("WavSteg Extract", Buffer.from(mono).subarray(0, 40), [2, 8]));
    const nonPcm = Buffer.from(mono);
    nonPcm.writeUInt16LE(3, 20); // WAVE_FORMAT_IEEE_FLOAT in the fmt chunk
    await throws("WavSteg rejects non-PCM WAV samples", () => runOp("WavSteg Extract", nonPcm, [2, 8]));
}

/* --------------------------------------------------------------- StegoLSB */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "StegoLSB Image Extract");
    check("StegoLSB has four vendor carriers", fixtures.length === 4,
        JSON.stringify(fixtures.map(f => f.id)));
    check("StegoLSB fixtures cover RGB, RGBA and BMP carriers",
        ["stegolsb-rgb-n1", "stegolsb-rgb-n2", "stegolsb-rgba-n2", "stegolsb-bmp-n2"]
            .every(id => fixtures.some(fixture => fixture.id === id)),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const rgb = fixtures.find(f => f.id === "stegolsb-rgb-n2");
    if (rgb) {
        try {
            const carrier = fs.readFileSync(new URL(rgb.carrier, fixtureDir));
            await throws(`${rgb.id} rejects the wrong -n`, () => runOp(rgb.operation, carrier, ["1"]));
        } catch (err) {
            report(`${rgb.id} wrong -n`, String(err && err.message ? err.message : err));
        }
    }
    // A solid white RGB PNG has every carrier bit set, so its length tag is
    // far larger than the image's capacity and decoding has to stop.
    const plain = PNG.sync.write({width: 32, height: 24, data: Buffer.alloc(32 * 24 * 4, 0xff)}, {colorType: 2});
    await throws("StegoLSB rejects a plain PNG", () => runOp("StegoLSB Image Extract", plain, ["2"]));

    function stegolsbChunk(type, data) {
        const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
        const length = Buffer.alloc(4);
        length.writeUInt32BE(data.length);
        const crc = Buffer.alloc(4);
        crc.writeUInt32BE(zlib.crc32(body) >>> 0);
        return Buffer.concat([length, body, crc]);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(2, 0);
    ihdr.writeUInt32BE(2, 4);
    ihdr[8] = 8;
    ihdr[9] = 3;
    const palettePng = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        stegolsbChunk("IHDR", ihdr),
        stegolsbChunk("PLTE", Buffer.from([0, 0, 0, 255, 255, 255])),
        stegolsbChunk("IDAT", zlib.deflateSync(Buffer.alloc(2 * (1 + 2)))),
        stegolsbChunk("IEND", Buffer.alloc(0))
    ]);
    await throws("StegoLSB rejects a palette PNG",
        () => runOp("StegoLSB Image Extract", palettePng, ["2"]));
}

/* --------------------------------------------------------------- Hide4PGP */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "Hide4PGP Extract");
    check("Hide4PGP has four vendor carriers", fixtures.length === 4,
        JSON.stringify(fixtures.map(f => f.id)));
    check("Hide4PGP fixtures cover 24-bit BMP, palette BMP, 16-bit WAV and 8-bit VOC",
        ["hide4pgp-bmp24", "hide4pgp-bmp8", "hide4pgp-wav16", "hide4pgp-voc8"]
            .every(id => fixtures.some(fixture => fixture.id === id)),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    // The manifest records Auto; prove the explicit type check on the 24-bit BMP.
    const bmp = fixtures.find(f => f.id === "hide4pgp-bmp24");
    if (bmp) {
        try {
            const carrier = fs.readFileSync(new URL(bmp.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(bmp.payload, fixtureDir));
            bytes(`${bmp.id} · explicit Carrier=BMP`, await runOp(bmp.operation, carrier, ["BMP"]), expected);
        } catch (err) {
            report(`${bmp.id} explicit BMP`, String(err && err.message ? err.message : err));
        }
    }

    // A plain 24-bit BMP of zeroed pixels decodes a length far beyond its
    // capacity, so the same rejection a real non-carrier hits is exercised.
    const plain = Buffer.alloc(54 + 64 * 64 * 3);
    plain.write("BM", 0, "ascii");
    plain.writeUInt32LE(plain.length, 2);
    plain.writeUInt32LE(54, 10);
    plain.writeUInt32LE(40, 14);
    plain.writeInt32LE(64, 18);
    plain.writeInt32LE(64, 22);
    plain.writeUInt16LE(1, 26);
    plain.writeUInt16LE(24, 28);
    await throws("Hide4PGP rejects a plain BMP",
        () => runOp("Hide4PGP Extract", plain, ["Auto"]));
    await throws("Hide4PGP rejects a truncated carrier",
        () => runOp("Hide4PGP Extract", Buffer.from(bmp ? fs.readFileSync(new URL(bmp.carrier, fixtureDir)) : []).subarray(0, 100), ["Auto"]));
    await throws("Hide4PGP rejects the wrong explicit Carrier",
        () => runOp("Hide4PGP Extract", bmp ? fs.readFileSync(new URL(bmp.carrier, fixtureDir)) : Buffer.alloc(0), ["WAV"]));
}

/* ------------------------------------------------------------------- DIIT */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "DIIT Extract");
    check("DIIT has the five retained vendor carriers", fixtures.length === 5,
        JSON.stringify(fixtures.map(f => f.id)));
    check("DIIT fixtures cover BlindHide, HideSeek, FilterFirst, BattleSteg and DynamicBattleSteg",
        ["diit-blindhide", "diit-hideseek", "diit-filterfirst", "diit-battlesteg", "diit-dynamicbattlesteg"]
            .every(id => fixtures.some(fixture => fixture.id === id)),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    // BlindHide ignores the password, so use HideSeek, whose shot stream is seeded.
    const seek = fixtures.find(f => f.id === "diit-hideseek");
    if (seek) {
        try {
            const carrier = fs.readFileSync(new URL(seek.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(seek.payload, fixtureDir));
            const wrong = seek.values.slice();
            wrong[1] = "wrong-diit-pass";
            await wrongSecret("DIIT does not reveal the payload with a wrong password",
                () => runOp(seek.operation, carrier, wrong), expected);
        } catch (err) {
            report("DIIT wrong-password rejection", String(err && err.message ? err.message : err));
        }
    }

    const blind = fixtures.find(f => f.id === "diit-blindhide");
    if (blind) {
        // A plain 32x32 RGBA PNG whose first 32 writable bits are all 1 decodes
        // to a negative 32-bit length: the capacity rejection a non-carrier hits.
        const plain = Buffer.alloc(32 * 32 * 4);
        for (let i = 0; i < 32 * 32; i++) {
            plain[i * 4] = 0x0f;
            plain[i * 4 + 1] = 0x0f;
            plain[i * 4 + 2] = 0x0f;
            plain[i * 4 + 3] = 255;
        }
        const plainPng = PNG.sync.write({width: 32, height: 32, data: plain});
        await throws("DIIT rejects a plain PNG",
            () => runOp(blind.operation, plainPng, blind.values));
    }
}

/* -------------------------------------------------------- Hide In Picture */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "Hide In Picture Extract");
    check("Hide In Picture has four vendor carriers", fixtures.length === 4,
        JSON.stringify(fixtures.map(f => f.id)));
    check("Hide In Picture fixtures cover Blowfish+CRC, Rijndael without CRC, an 8-bit BMP and a transparent GIF",
        ["hip-blowfish-crc", "hip-rijndael", "hip-8bit", "hip-transparent"]
            .every(id => fixtures.some(fixture => fixture.id === id)),
        JSON.stringify(fixtures.map(f => f.id)));

    async function readHip(fixture, carrier, values) {
        const cls = registry[fixture.operation];
        const raw = await new cls().run(arrayBuffer(Buffer.from(carrier)), values);
        if (!Array.isArray(raw) || !raw.length) throw new Error("not a List<File>");
        return {bytes: Buffer.from(await raw[0].arrayBuffer()), name: raw[0].name};
    }

    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            const result = await readHip(fixture, carrier, fixture.values);
            bytes(`${fixture.id} · ${fixture.tool}`, result.bytes, expected);
            check(`${fixture.id} keeps the stored file name`, result.name === fixture.storedName,
                `${result.name} vs ${fixture.storedName}`);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const blowfish = fixtures.find(f => f.id === "hip-blowfish-crc");
    if (blowfish) {
        try {
            const carrier = fs.readFileSync(new URL(blowfish.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(blowfish.payload, fixtureDir));
            bytes(`hip-blowfish-crc · Auto cipher`,
                await runOp(blowfish.operation, carrier, ["browser-hip-pass", "Auto", ""]), expected);

            const wrong = blowfish.values.slice();
            wrong[0] = "wrong-hip-pass";
            await wrongSecret("Hide In Picture does not reveal the payload with a wrong password",
                () => runOp(blowfish.operation, carrier, wrong), expected);

            // Bit 0 of pixel byte 31 carries payload/CRC rather than a header
            // field, so this corruption passes the HP header and fails the CRC.
            const corrupt = Buffer.from(carrier);
            corrupt[85] ^= 1;
            let message = "";
            try {
                await runOp(blowfish.operation, corrupt, blowfish.values);
            } catch (err) {
                message = String(err && err.message ? err.message : err);
            }
            check("Hide In Picture rejects a carrier whose CRC-32 no longer matches",
                /CRC-32/.test(message), message || "decoded without an error");
        } catch (err) {
            report("Hide In Picture rejections", String(err && err.message ? err.message : err));
        }
    }
}

/* --------------------------------- Stegify / Cloacked Pixel / LSBSteg */
{
    const dir = new URL("./fixtures/", import.meta.url);
    const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8"));
    const fixtures = (manifest.fixtures || []).filter(f => f.operation === "Stegify/CloackedPixel/LSBSteg Extract");
    check("the LSB-family fixtures cover Stegify, Cloacked Pixel and LSBSteg",
        ["Stegify", "Cloacked Pixel", "LSBSteg"].every(tool => fixtures.some(f => f.values[0] === tool)),
        JSON.stringify(fixtures.map(f => f.id)));

    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, dir));
            const expected = fs.readFileSync(new URL(fixture.payload, dir));
            bytes(`${fixture.id} · ${fixture.tool}`,
                await runOp(fixture.operation, carrier, fixture.values), expected);
            if (fixture.values[0] === "Cloacked Pixel") {
                await wrongSecret(`${fixture.id} does not reveal the payload with a wrong password`,
                    () => runOp(fixture.operation, carrier, ["Cloacked Pixel", "wrong-" + fixture.id]), expected);
            }
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const ordinary = PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6});
    await throws("Stegify rejects an ordinary PNG",
        () => runOp("Stegify/CloackedPixel/LSBSteg Extract", ordinary, ["Stegify", ""]));
    await throws("LSBSteg rejects an ordinary PNG",
        () => runOp("Stegify/CloackedPixel/LSBSteg Extract", ordinary, ["LSBSteg", ""]));
    await throws("Cloacked Pixel rejects an ordinary PNG",
        () => runOp("Stegify/CloackedPixel/LSBSteg Extract", ordinary, ["Cloacked Pixel", "cipherflow"]));
    await throws("the LSB-family node rejects an unknown tool",
        () => runOp("Stegify/CloackedPixel/LSBSteg Extract", ordinary, ["Nope", ""]));
}

/* ------------------------------------------------------- vendor JPHide fixtures */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    for (const fixture of fixtureManifest.fixtures || []) {
        if (fixture.operation !== "JPHide / JPSeek Extract" && fixture.operation !== "StegoShare Extract") continue;
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            await wrongSecret(`${fixture.id} does not accept a wrong passphrase`,
                () => runOp(fixture.operation, carrier, ["wrong-" + fixture.id]), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
}

/* ---------------------------------------------------------------- DeepSound */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "DeepSound Extract");

    check("DeepSound fixtures cover DSCF and DSC2, every quality mode, AES, multi-file, FLAC and APE",
        fixtures.some(f => f.id === "deepsound-dscf") &&
            fixtures.some(f => f.id === "deepsound-dscf-aes") &&
            fixtures.some(f => f.id === "deepsound-dsc2-low") &&
            fixtures.some(f => f.id === "deepsound-dsc2-high") &&
            fixtures.some(f => f.id === "deepsound-dsc2-aes") &&
            fixtures.some(f => f.id === "deepsound-dsc2-unicode") &&
            fixtures.some(f => f.id === "deepsound-dsc2-multi-beta") &&
            fixtures.some(f => f.id === "deepsound-dsc2-normal-flac") &&
            fixtures.some(f => f.id === "deepsound-dsc2-aes-flac") &&
            fixtures.some(f => f.id === "deepsound-dsc2-normal-ape") &&
            fixtures.some(f => f.id === "deepsound-dsc2-aes-ape") &&
            fixtures.some(f => f.id === "deepsound-dsc2-24bit-flac") &&
            fixtures.some(f => f.id === "deepsound-dsc2-24bit-ape") &&
            fixtures.some(f => f.id === "deepsound-dsc2-24bit-aes-flac") &&
            fixtures.some(f => f.id === "deepsound-dsc2-24bit-aes-ape"),
        JSON.stringify(fixtures.map(f => f.id)));

    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · DeepSound vendor carrier`,
                await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · DeepSound vendor carrier`, String(err && err.message ? err.message : err));
        }
    }

    for (const fixture of fixtures.filter(f => f.values[0])) {
        const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
        await throws(`${fixture.id} rejects a wrong password`,
            () => runOp(fixture.operation, carrier, ["wrong-" + fixture.id, fixture.values[1]]));
    }

    const multi = fs.readFileSync(new URL("deepsound-dsc2-multi.wav", fixtureDir));
    await throws("DeepSound multi-file carrier needs a file selector",
        () => runOp("DeepSound Extract", multi, ["", ""]));
    await throws("DeepSound rejects an unknown carrier",
        () => runOp("DeepSound Extract", Buffer.from("not a WAV, FLAC or APE file"), ["", ""]));
    await throws("DeepSound rejects a WAV with no hidden header",
        () => runOp("DeepSound Extract", fs.readFileSync(new URL("wavsteg-16-mono.wav", fixtureDir)), ["", ""]));

    // The FLAC and APE paths are only useful if they reproduce the vendor WAV's
    // PCM exactly, so compare the decoded data chunk before extracting.
    const vendorWav = fs.readFileSync(new URL("deepsound-dsc2-normal.wav", fixtureDir));
    const vendorParsed = T.deepSoundParseWav(vendorWav);
    const vendorPcm = Buffer.from(vendorParsed.bytes.subarray(
        vendorParsed.dataOffset, vendorParsed.dataOffset + vendorParsed.dataSize));
    for (const [name, file, kind] of [
        ["FLAC", "deepsound-dsc2-normal.flac", "FLAC"],
        ["APE", "deepsound-dsc2-normal.ape", "APE"]
    ]) {
        const raw = fs.readFileSync(new URL(file, fixtureDir));
        const parsed = T.deepSoundParseCarrier(raw);
        check(`DeepSound decodes the ${name} carrier to the vendor WAV's PCM`,
            parsed.kind === kind && Buffer.from(parsed.bytes).equals(vendorPcm),
            `kind=${parsed.kind} bytes=${parsed.bytes.length} expected=${vendorPcm.length}`);
        await throws(`DeepSound rejects a truncated ${name} carrier`,
            () => runOp("DeepSound Extract", raw.subarray(0, 120), ["", ""]));
    }

    // The 24-bit FLAC and APE fixtures are transcoded from the same vendor
    // 24-bit WAV carrier, so their decoded PCM must be byte-identical.
    const flac24 = T.deepSoundParseCarrier(fs.readFileSync(new URL("deepsound-dsc2-24bit.flac", fixtureDir)));
    const ape24 = T.deepSoundParseCarrier(fs.readFileSync(new URL("deepsound-dsc2-24bit.ape", fixtureDir)));
    check("DeepSound's 24-bit FLAC and APE decoders agree on the carrier PCM",
        flac24.kind === "FLAC" && ape24.kind === "APE" &&
            flac24.bytes.length === 44100 * 2 * 3 &&
            Buffer.from(flac24.bytes).equals(Buffer.from(ape24.bytes)),
        `flac=${flac24.bytes.length} ape=${ape24.bytes.length}`);

    const flac24Aes = T.deepSoundParseCarrier(fs.readFileSync(new URL("deepsound-dsc2-24bit-aes.flac", fixtureDir)));
    const ape24Aes = T.deepSoundParseCarrier(fs.readFileSync(new URL("deepsound-dsc2-24bit-aes.ape", fixtureDir)));
    check("DeepSound's 24-bit AES FLAC and APE decoders agree on the carrier PCM",
        flac24Aes.kind === "FLAC" && ape24Aes.kind === "APE" &&
            flac24Aes.bytes.length === 44100 * 2 * 3 &&
            Buffer.from(flac24Aes.bytes).equals(Buffer.from(ape24Aes.bytes)),
        `flac=${flac24Aes.bytes.length} ape=${ape24Aes.bytes.length}`);
}

/* ----------------------------------------------------------------- Steghide */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const steghideFixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "Steghide Extract");

    check("Steghide fixtures cover both vendor builds, none, no-checksum/no-name and binary",
        steghideFixtures.length >= 5 &&
            steghideFixtures.some(f => f.id === "steghide-jpeg-060") &&
            steghideFixtures.some(f => f.id === "steghide-none") &&
            steghideFixtures.some(f => f.id === "steghide-nocheck") &&
            steghideFixtures.some(f => f.id === "steghide-binary"),
        JSON.stringify(steghideFixtures.map(f => f.id)));

    const phase2 = [
        "steghide-rijndael-128-ecb", "steghide-rijndael-128-cfb", "steghide-rijndael-128-ofb",
        "steghide-rijndael-128-nofb", "steghide-rijndael-128-ncfb", "steghide-rijndael-128-ctr",
        "steghide-rijndael-192-cbc", "steghide-rijndael-256-cbc"
    ];
    check("Steghide fixtures cover every Rijndael block size and mode",
        phase2.every(id => steghideFixtures.some(f => f.id === id)),
        JSON.stringify(steghideFixtures.map(f => f.id)));

    const phase3 = [
        "steghide-bmp", "steghide-bmp8", "steghide-bmp4",
        "steghide-wav16", "steghide-wav8",
        "steghide-au16", "steghide-aulaw", "steghide-au8"
    ];
    check("Steghide fixtures cover 24-bit/palette BMP, 8/16-bit WAV and every AU encoding",
        phase3.every(id => steghideFixtures.some(f => f.id === id)),
        JSON.stringify(steghideFixtures.map(f => f.id)));

    const phase4 = [
        "steghide-twofish-cbc", "steghide-blowfish-cbc", "steghide-cast-128-cbc",
        "steghide-des-cbc", "steghide-tripledes-cbc", "steghide-rc2-cbc",
        "steghide-arcfour-stream"
    ];
    check("Steghide fixtures cover all Tier 2 ciphers",
        phase4.every(id => steghideFixtures.some(f => f.id === id)),
        JSON.stringify(steghideFixtures.map(f => f.id)));

    const phase5 = [
        "steghide-cast-256-cbc", "steghide-gost-cbc", "steghide-loki97-cbc",
        "steghide-saferplus-cbc", "steghide-serpent-cbc", "steghide-xtea-cbc",
        "steghide-wake-stream", "steghide-enigma-stream"
    ];
    check("Steghide fixtures cover all Tier 3 ciphers",
        phase5.every(id => steghideFixtures.some(f => f.id === id)),
        JSON.stringify(steghideFixtures.map(f => f.id)));

    const phase6 = [
        "steghide-threeway-cbc", "steghide-safer-sk64-cbc",
        "steghide-safer-sk128-cbc", "steghide-panama-stream"
    ];
    check("Steghide fixtures cover the four remaining libmcrypt modules",
        phase6.every(id => steghideFixtures.some(f => f.id === id)),
        JSON.stringify(steghideFixtures.map(f => f.id)));

    const pass = "steghide-pass";
    const first = crypto.createHash("md5").update(pass, "utf8").digest();
    const second = crypto.createHash("md5").update(Buffer.concat([Buffer.from(pass, "utf8"), first])).digest();
    check("Steghide derives libmcrypt's 32-byte AES key",
        Buffer.from(T.steghideKey(pass, 32)).equals(Buffer.concat([first, second])),
        "key derivation differs from MD5(pass) + MD5(pass + first 16 bytes)");
    check("Steghide CRC32 matches the vendor header",
        T.steghideCrc32(Buffer.from("steghide Phase 0 harness payload.\n", "utf8")) === 0xba1dc577,
        "got 0x" + T.steghideCrc32(Buffer.from("steghide Phase 0 harness payload.\n", "utf8")).toString(16));

    // libmcrypt's own Twofish self-test block (128-bit key, ECB).
    bytes("Steghide Twofish matches libmcrypt's published block vector",
        Buffer.from(T.steghideTwofishDecrypt(
            Buffer.from("019f9809de1711858faac3a3ba20fbc3", "hex"),
            Buffer.from("9f589f5cf6122c32b6bfec2f2ae8c35a", "hex"), null, 0)),
        Buffer.from("d491db16e7b1c39e86cb086b789f5419", "hex"));

    // Tier 2 vectors produced by libmcrypt 2.5.8 itself (ECB/stream).
    function libmcryptKey(size) {
        return Buffer.from(Array.from({length: size}, (_, i) => (i * 2 + 10) % 256));
    }
    const libmcryptBlock = Buffer.from("0001020304050607", "hex");
    bytes("Steghide Blowfish matches libmcrypt's block vector",
        Buffer.from(T.steghideBlowfishDecrypt(
            Buffer.from("c8c033bc57874d74", "hex"), libmcryptKey(56), null, 0)),
        libmcryptBlock);
    bytes("Steghide CAST-128 matches libmcrypt's block vector",
        Buffer.from(T.steghideCast128Decrypt(
            Buffer.from("434e25460c8c9525", "hex"), libmcryptKey(16), null, 0)),
        libmcryptBlock);
    bytes("Steghide DES matches libmcrypt's block vector",
        Buffer.from(T.steghideDesDecrypt(
            Buffer.from("a1502d70ba1320c8", "hex"), libmcryptKey(8), null, 0)),
        libmcryptBlock);
    bytes("Steghide 3DES matches libmcrypt's block vector",
        Buffer.from(T.steghideTripleDesDecrypt(
            Buffer.from("10d3b9efdef3ec1b", "hex"), libmcryptKey(24), null, 0)),
        libmcryptBlock);
    bytes("Steghide RC2 matches libmcrypt's block vector",
        Buffer.from(T.steghideRc2Decrypt(
            Buffer.from("becbe4c8e6237a14", "hex"), libmcryptKey(128), null, 0)),
        libmcryptBlock);
    bytes("Steghide Arcfour matches libmcrypt's stream vector",
        Buffer.from(T.steghideArcfourDecrypt(
            Buffer.from("3abaa03a286e24c4196d292ab72934d6854c3eee", "hex"),
            libmcryptKey(256))),
        Buffer.from("000102030405060708090a0b0c0d0e0f10111213", "hex"));

    // libmcrypt 2.5.8 self-test vectors for the remaining Tier 3 ciphers.
    const libmcryptBlock16 = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");
    bytes("Steghide CAST-256 matches libmcrypt's block vector",
        Buffer.from(T.steghideCast256Decrypt(
            Buffer.from("5db4dd765f1d3835615a14afcb5dc2f5", "hex"), libmcryptKey(32), null, 0)),
        libmcryptBlock16);
    bytes("Steghide GOST matches libmcrypt's block vector",
        Buffer.from(T.steghideGostDecrypt(
            Buffer.from("e498cf78cdf1d4a5", "hex"), libmcryptKey(32), null, 0)),
        libmcryptBlock);
    bytes("Steghide LOKI97 matches libmcrypt's block vector",
        Buffer.from(T.steghideLoki97Decrypt(
            Buffer.from("8cb28c958024bae27a94c698f96f12a9", "hex"), libmcryptKey(32), null, 0)),
        libmcryptBlock16);
    bytes("Steghide SAFER+ matches libmcrypt's block vector",
        Buffer.from(T.steghideSaferPlusDecrypt(
            Buffer.from("97fa76704bf6b578549f65c6f75b228b", "hex"), libmcryptKey(32), null, 0)),
        libmcryptBlock16);
    bytes("Steghide Serpent matches libmcrypt's block vector",
        Buffer.from(T.steghideSerpentDecrypt(
            Buffer.from("9a99455df5080bfccadf049b5aaf7d61", "hex"), libmcryptKey(32), null, 0)),
        libmcryptBlock16);
    bytes("Steghide xTEA matches libmcrypt's block vector",
        Buffer.from(T.steghideXteaDecrypt(
            Buffer.from("f61e7ff6da7cdb27", "hex"), libmcryptKey(16), null, 0)),
        libmcryptBlock);
    bytes("Steghide WAKE matches libmcrypt's stream vector",
        Buffer.from(T.steghideWakeDecrypt(
            Buffer.from("434d575db053acfe6e4076f05298bedbd5f4f000be555d029b1367cffc7cd51bba61c76aa17da3530fb7d9", "hex"),
            Buffer.from(Array.from({length: 32}, (_, i) => (i * 5 + 10) & 0xff)))),
        Buffer.from(Array.from({length: 43}, (_, i) => (i + 5) % 255)));
    const enigmaKey = Buffer.alloc(13);
    Buffer.from("enadyotr", "latin1").copy(enigmaKey);
    bytes("Steghide Enigma matches libmcrypt's stream vector",
        Buffer.from(T.steghideEnigmaDecrypt(
            Buffer.from("f3edda7da20f8975884600f014d32c7a08e59d7b", "hex"), enigmaKey)),
        Buffer.from(Array.from({length: 20}, (_, i) => i)));

    // The four modules Debian's libmcrypt build drops (configure looks for
    // threeway.c/safer-sk64.c/safer-sk128.c, but the sources are 3-way.c,
    // safer64.c and safer128.c). Vectors are libmcrypt 2.5.8's own self-tests.
    bytes("Steghide Threeway matches libmcrypt's block vector",
        Buffer.from(T.steghideThreewayDecrypt(
            Buffer.from("46823287358d68f6e034ca62", "hex"), libmcryptKey(12), null, 0)),
        Buffer.from("000102030405060708090a0b", "hex"));
    bytes("Steghide SAFER-SK64 matches libmcrypt's block vector",
        Buffer.from(T.steghideSaferSk64Decrypt(
            Buffer.from("e490eebffd908f34", "hex"), libmcryptKey(8), null, 0)),
        libmcryptBlock);
    bytes("Steghide SAFER-SK128 matches libmcrypt's block vector",
        Buffer.from(T.steghideSaferSk128Decrypt(
            Buffer.from("35ed856e2cf90947", "hex"), libmcryptKey(16), null, 0)),
        libmcryptBlock);
    bytes("Steghide Panama matches libmcrypt's stream vector",
        Buffer.from(T.steghidePanamaDecrypt(
            Buffer.from("d76e3c2243feadd2c99edfcb95c64c852ba6c59f", "hex"),
            libmcryptKey(32), null)),
        Buffer.from(Array.from({length: 20}, (_, i) => i)));

    for (const fixture of steghideFixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            await wrongSecret(`${fixture.id} does not accept a wrong passphrase`,
                () => runOp(fixture.operation, carrier, ["wrong-" + fixture.id]), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const ordinary = fs.readFileSync(new URL("steghide-jpeg.jpg", fixtureDir));
    await throws("Steghide rejects a file with no supported carrier signature",
        () => runOp("Steghide Extract", Buffer.from("not a JPEG, BMP, WAV or AU file"), ["steghide-pass"]));
    await throws("Steghide rejects a truncated JPEG",
        () => runOp("Steghide Extract", ordinary.subarray(0, 200), ["steghide-pass"]));
}

/* --------------------------------------------------- OpenStego image payload */
{
    const dir = new URL("./fixtures/", import.meta.url);
    const carrier = fs.readFileSync(new URL("openstego-bird.png", dir));
    const expected = fs.readFileSync(new URL("openstego-bird.payload.jpg", dir));
    bytes("OpenStego reveals a bird image hidden in a bird cover",
        await runOp("OpenStego Extract", carrier, ["RandomLSB", "bird-image-pass"]), expected);
    await wrongSecret("OpenStego bird image does not accept a wrong password",
        () => runOp("OpenStego Extract", carrier, ["RandomLSB", "wrong-bird-pass"]), expected);
}

/* -------------------------------------------------------------------- JPHide */
const jphsDir = "/tmp/jphs-ref";
const jphide = `${jphsDir}/jphide`;
const jpseek = `${jphsDir}/jpseek`;
const cover = "/tmp/boxA.jpg";
if (fs.existsSync(jphide) && fs.existsSync(jpseek) && fs.existsSync(cover)) {
    const payload = Buffer.from("JPHide fixture payload — CipherFlow self-test — 0123456789.\n".repeat(5), "utf8");
    const payloadPath = "/tmp/cipherflow-jphide-payload.bin";
    const stegoPath = "/tmp/cipherflow-jphide-stego.jpg";
    const seekPath = "/tmp/cipherflow-jphide-seek.bin";
    fs.writeFileSync(payloadPath, payload);
    try {
        execFileSync(jphide, [cover, stegoPath, payloadPath], {
            input: "selftest-pass\nselftest-pass\n",
            stdio: ["pipe", "ignore", "pipe"]
        });
        execFileSync(jpseek, [stegoPath, seekPath], {
            input: "selftest-pass\n",
            stdio: ["pipe", "ignore", "pipe"]
        });
        fs.chmodSync(seekPath, 0o644);
        bytes("reference jpseek reads its own fixture", fs.readFileSync(seekPath), payload);
        const got = await runOp("JPHide / JPSeek Extract", fs.readFileSync(stegoPath), ["selftest-pass"]);
        bytes("JPHide extract from a real jphide JPEG", got, payload);
        await wrongSecret("JPHide does not accept a wrong passphrase", () => runOp("JPHide / JPSeek Extract", fs.readFileSync(stegoPath), ["not-the-passphrase"]), payload);
    } catch (err) {
        report("JPHide reference fixture", String(err && err.message ? err.message : err));
    }
} else {
    console.log(`skip  JPHide reference fixture (${jphsDir}, or ${cover}, is not present)`);
}

/* ------------------------------------------------------------- StegoShare */
{
    const dir = new URL("./fixtures/", import.meta.url);
    const single = fs.readFileSync(new URL("stegoshare-single.png", dir));
    const setFirst = fs.readFileSync(new URL("stegoshare-set-1.png", dir));
    const setSecond = fs.readFileSync(new URL("stegoshare-set-2.png", dir));
    const empty = fs.readFileSync(new URL("stegoshare-empty.png", dir));
    const emptyPayload = fs.readFileSync(new URL("stegoshare-empty.payload.txt", dir));

    check("StegoShare treats an empty password as the zero key",
        Buffer.from(T.stegoshareKey("")).equals(Buffer.alloc(16)));
    check("StegoShare treats the literal Empty as the zero key",
        Buffer.from(T.stegoshareKey("Empty")).equals(Buffer.alloc(16)));
    check("StegoShare derives a 16-byte MD5 key",
        Buffer.from(T.stegoshareKey("vendor-single-pass")).toString("hex") ===
            crypto.createHash("md5").update("vendor-single-pass").digest("hex"));

    bytes("StegoShare accepts the literal Empty for an unprotected carrier",
        await runOp("StegoShare Extract", empty, ["Empty"]), emptyPayload);
    await throws("StegoShare rejects a later share on its own",
        () => runOp("StegoShare Extract", setSecond, ["vendor-set-pass"]));
    await throws("StegoShare rejects a full first share on its own",
        () => runOp("StegoShare Extract", setFirst, ["vendor-set-pass"]));
    const emptyZip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(18)]);
    await throws("StegoShare rejects a ZIP with no PNGs",
        () => runOp("StegoShare Extract", emptyZip, [""]));
    const plain = PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6});
    await throws("StegoShare rejects an ordinary PNG",
        () => runOp("StegoShare Extract", plain, [""]));
    check("StegoShare reads the 16-bit index and 32-bit length",
        (() => {
            const png = PNG.sync.read(single);
            const share = T.stegoshareReadImage(png.data, png.width, png.height, T.stegoshareKey("vendor-single-pass"));
            return share.index === 0 && share.size === 336 && share.capacity === png.width * png.height - 6;
        })(),
        "header did not decode as expected");
}

/* ------------------------------------------------------------------ stegpy */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const stegpyFixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "Stegpy Extract");
    for (const fixture of stegpyFixtures) {
        if (fixture.selftest === false) continue; // BMP/WebP need the browser decoder
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            if (fixture.values[1]) {
                const wrong = fixture.values.slice();
                wrong[1] = "wrong-" + fixture.id;
                await wrongSecret(`${fixture.id} does not reveal the payload with a wrong password`,
                    () => runOp(fixture.operation, carrier, wrong), expected);
            }
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const plainPng = fs.readFileSync(new URL("stegpy.png", fixtureDir));
    const encryptedPng = fs.readFileSync(new URL("stegpy-encrypted.png", fixtureDir));
    bytes("stegpy PNG extracts with Auto carrier detection",
        await runOp("Stegpy Extract", plainPng, ["Auto", ""]), fs.readFileSync(new URL("stegpy.payload.txt", fixtureDir)));
    await throws("stegpy rejects an encrypted carrier without a password",
        () => runOp("Stegpy Extract", encryptedPng, ["PNG", ""]));
    await throws("stegpy rejects a password on a plain carrier",
        () => runOp("Stegpy Extract", plainPng, ["PNG", "stegpy-pass"]));
    await throws("stegpy rejects an ordinary PNG",
        () => runOp("Stegpy Extract", PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6}), ["PNG", ""]));
    await throws("stegpy rejects the wrong carrier type",
        () => runOp("Stegpy Extract", fs.readFileSync(new URL("stegpy.wav", fixtureDir)), ["PNG", ""]));
    await throws("stegpy rejects a truncated WAV",
        () => runOp("Stegpy Extract", Buffer.from("RIFF\0\0\0\0WAVEfmt ", "latin1"), ["WAV", ""]));

    // The video path needs WebCodecs, which Node does not provide. Check the
    // MP4 demux and the DCT sign here; the browser test decodes the fixtures.
    const videoCarrier = fs.readFileSync(new URL("stegpy-video.mp4", fixtureDir));
    const video = T.stegpyVideoParseMp4(videoCarrier);
    check("stegpy video demuxes the vendor MP4",
        video.width === 320 && video.height === 240 && video.codec === "avc1.64000c" &&
            video.samples.length === 24 && video.samples[0].key === true,
        JSON.stringify({width: video.width, height: video.height, codec: video.codec, samples: video.samples.length}));
    check("stegpy video keeps the first sample's NAL offset",
        video.samples[0].offset === 1138 && video.samples[0].size === 9324,
        JSON.stringify(video.samples[0]));
    check("stegpy video finds the first keyframe and a delta sample",
        video.samples[0].key && !video.samples[1].key,
        JSON.stringify(video.samples.slice(0, 2)));
    await throws("stegpy video rejects a non-MP4 carrier",
        () => T.stegpyVideoParseMp4(Buffer.from("not a video")));
    await throws("stegpy video rejects a truncated MP4",
        () => T.stegpyVideoParseMp4(videoCarrier.subarray(0, 200)));

    // Build two blocks from the DCT basis directly: one with (1,2) above
    // (2,1), one with the opposite sign. The extractor must return 1, 0.
    const dct = Array.from({length: 8}, (_, u) => Array.from({length: 8}, (_, x) =>
        (u === 0 ? Math.sqrt(1 / 8) : Math.sqrt(2 / 8)) * Math.cos(Math.PI * (2 * x + 1) * u / 16)));
    function blockFor(first, second) {
        const c = Array.from({length: 8}, () => Array(8).fill(0));
        c[1][2] = first; c[2][1] = second;
        const block = [];
        for (let y = 0; y < 8; y++) {
            block[y] = [];
            for (let x = 0; x < 8; x++) {
                let value = 0;
                for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) value += dct[u][y] * c[u][v] * dct[v][x];
                block[y][x] = Math.max(0, Math.min(255, Math.round(value + 128)));
            }
        }
        return block;
    }
    const luma = new Uint8Array(16 * 8);
    for (const [offset, first, second] of [[0, 10, -10], [8, -10, 10]]) {
        const block = blockFor(first, second);
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) luma[y * 16 + offset + x] = block[y][x];
    }
    check("stegpy video reads the two luminance DCT coefficient signs",
        Array.from(T.stegpyVideoLumaBits(luma, 16, 8, 16, 0)).join("") === "10",
        Array.from(T.stegpyVideoLumaBits(luma, 16, 8, 16, 0)).join(""));
}

/* --------------------------------------------------------------- StegoSuite */
{
    const dir = new URL("./fixtures/", import.meta.url);
    const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8"));
    const fixtures = (manifest.fixtures || []).filter(f => f.operation === "StegoSuite Extract");
    check("StegoSuite has fixtures for all four carrier formats",
        fixtures.length === 4 && ["bmp", "png", "gif", "jpeg"].every(kind => fixtures.some(f => f.id === `stegosuite-${kind}`)),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, dir));
            const expected = fs.readFileSync(new URL(fixture.payload, dir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
            bytes(`${fixture.id} auto-detects its carrier`, await runOp(fixture.operation, carrier, ["Auto", "a password"]), expected);
            await wrongSecret(`${fixture.id} does not reveal the payload with a wrong password`,
                () => runOp(fixture.operation, carrier, [fixture.values[0], "wrong-a-password"]), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const png = fs.readFileSync(new URL("stegosuite.png", dir));
    const payload = fs.readFileSync(new URL("stegosuite.payload.txt", dir));
    const raw = await new registry["StegoSuite Extract"]().run(arrayBuffer(png), ["PNG", "a password"]);
    check("StegoSuite returns the message and the stored file",
        Array.isArray(raw) && raw.length === 2 &&
            raw[0].name === "message.txt" && raw[1].name === "file.txt",
        JSON.stringify(raw.map(f => f && f.name)));
    bytes("StegoSuite message.txt content", await raw[0].arrayBuffer(), payload);
    bytes("StegoSuite file.txt content", await raw[1].arrayBuffer(), Buffer.from("The content of the file"));
    await throws("StegoSuite rejects an ordinary PNG",
        () => runOp("StegoSuite Extract", PNG.sync.write({width: 20, height: 20, data: makeRgba(20, 20)}, {colorType: 6}), ["PNG", "a password"]));
    await throws("StegoSuite rejects a text file as a BMP",
        () => runOp("StegoSuite Extract", Buffer.from("not a carrier"), ["BMP", "a password"]));
}

/* ----------------------------------------------------------------- MP3Stego */
{
    const dir = new URL("./fixtures/", import.meta.url);
    const monoCarrier = fs.readFileSync(new URL("mp3stego-mono.mp3", dir));
    const monoPayload = fs.readFileSync(new URL("mp3stego.payload.txt", dir));
    bytes("MP3Stego reads the vendor mono carrier",
        await runOp("MP3Stego Extract", monoCarrier, ["vendor-pass-2026"]), monoPayload);
    bytes("MP3Stego reads the vendor stereo carrier",
        await runOp("MP3Stego Extract", fs.readFileSync(new URL("mp3stego-stereo.mp3", dir)), ["stereo-pass-2026"]),
        fs.readFileSync(new URL("mp3stego-stereo.payload.bin", dir)));
    await wrongSecret("MP3Stego does not return the payload with a wrong password",
        () => runOp("MP3Stego Extract", monoCarrier, ["wrong-password"]), monoPayload);
    await throws("MP3Stego rejects a non-MP3 carrier",
        () => runOp("MP3Stego Extract", Buffer.from("not an MP3 carrier"), ["vendor-pass-2026"]));
    await throws("MP3Stego rejects a truncated carrier",
        () => runOp("MP3Stego Extract", monoCarrier.subarray(0, 100), ["vendor-pass-2026"]));
}

/* ------------------------------------------------------------------ HStego */
{
    const dir = new URL("./fixtures/", import.meta.url);
    const cases = [
        ["PNG", "hstego-phase3/gray-text.png", "hstego-phase3/text.txt", "phase3-password"],
        ["PGM", "hstego-phase3/gray-text.pgm", "hstego-phase3/text.txt", "phase3-password"],
        ["JPEG", "hstego-phase4/gray-baseline.jpg", "hstego-phase4/text.txt", "phase4-password"],
        ["TIFF gray", "hstego-phase6/gray-text.tif", "hstego-phase6/text.txt", "phase6-password"],
        ["TIFF RGB", "hstego-phase6/rgb-binary.tif", "hstego-phase6/binary.bin", "phase6-password"],
        ["TIFF RGBA", "hstego-phase6/rgba-text.tif", "hstego-phase6/text.txt", "phase6-password"],
        ["TIFF big-endian strips", "hstego-phase6/gray-be-strips.tif", "hstego-phase6/text.txt", "phase6-password"]
    ];
    for (const [kind, carrier, payload, password] of cases) {
        try {
            const got = await runOpFile("HStego Extract", fs.readFileSync(new URL(carrier, dir)), ["Auto", password]);
            bytes(`${kind} HStego carrier extracts with Auto`, got.bytes, fs.readFileSync(new URL(payload, dir)));
            check(`HStego ${kind} output keeps the fixed filename`, got.name === "hstego.payload.bin", JSON.stringify(got.name));
        } catch (err) {
            report(`${kind} HStego carrier`, String(err && err.message ? err.message : err));
        }
    }
    try {
        const carrier = fs.readFileSync(new URL("hstego-phase6/gray-text.tif", dir));
        const got = await runOpFile("HStego Extract", carrier, ["TIFF", "phase6-password"]);
        bytes("HStego TIFF accepts the explicit carrier option", got.bytes,
            fs.readFileSync(new URL("hstego-phase6/text.txt", dir)));
    } catch (err) {
        report("HStego TIFF explicit carrier", String(err && err.message ? err.message : err));
    }
    await throws("HStego Extract rejects a truncated TIFF",
        () => runOp("HStego Extract", Buffer.from([0x49, 0x49, 0x2a, 0x00]), ["Auto", ""]));
    await throws("HStego Extract rejects BigTIFF",
        () => runOp("HStego Extract", Buffer.from([
            0x49, 0x49, 0x2b, 0x00, 0x08, 0, 0, 0,
            0, 0, 0, 0, 0, 0, 0, 0
        ]), ["Auto", ""]));
    await throws("HStego Extract rejects a mismatched carrier option",
        () => runOp("HStego Extract", fs.readFileSync(new URL("hstego-phase3/gray-text.png", dir)), ["JPEG", "phase3-password"]));
}

/* ------------------------------------------------------------------- StegX */
{
    const dir = new URL("./fixtures/", import.meta.url);
    const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8"));
    const fixtures = (manifest.fixtures || []).filter(f => f.operation === "StegX Extract");
    check("StegX has vendor BMP, PNG, WAV, AVI, FLV and MP3 carriers, with and without a user password",
        fixtures.length >= 17 &&
            fixtures.some(f => f.id === "stegx-bmp-lsb-random") &&
            fixtures.some(f => f.id === "stegx-bmp-lsb-seq") &&
            fixtures.some(f => f.id === "stegx-bmp-eof") &&
            fixtures.some(f => f.id === "stegx-bmp-metadata") &&
            fixtures.some(f => f.id === "stegx-png-eof") &&
            fixtures.some(f => f.id === "stegx-png-metadata") &&
            fixtures.some(f => f.id === "stegx-wav-lsb") &&
            fixtures.some(f => f.id === "stegx-wav-eof") &&
            fixtures.some(f => f.id === "stegx-wav-eof-float") &&
            fixtures.some(f => f.id === "stegx-mp3-lsb") &&
            fixtures.some(f => f.id === "stegx-mp3-eof") &&
            fixtures.some(f => f.id === "stegx-mp3-id3v1-lsb") &&
            fixtures.some(f => f.id === "stegx-mp3-id3v1-eof") &&
            fixtures.some(f => f.id === "stegx-avi-junk") &&
            fixtures.some(f => f.id === "stegx-avi-open") &&
            fixtures.some(f => f.id === "stegx-flv-eof") &&
            fixtures.some(f => f.id === "stegx-flv-eoc"),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, dir));
            const expected = fs.readFileSync(new URL(fixture.payload, dir));
            bytes(`${fixture.id} · ${fixture.tool}`, await runOp(fixture.operation, carrier, fixture.values), expected);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }

    const fixture = name => fs.readFileSync(new URL(name, dir));
    const avi = fixture("stegx-avi-junk.avi");
    const aviExpected = fixture("stegx-avi.payload.txt");
    bytes("StegX Auto detects the AVI Junk-chunk carrier",
        await runOp("StegX Extract", avi, ["Auto", "stegx-avi-pass"]), aviExpected);
    bytes("StegX Auto detects the BMP LSB carrier",
        await runOp("StegX Extract", fixture("stegx-bmp-lsb-random.bmp"), ["Auto", "stegx-bmp-pass"]),
        fixture("stegx-bmp-lsb.payload.txt"));
    bytes("StegX Auto detects the PNG metadata carrier",
        await runOp("StegX Extract", fixture("stegx-png-metadata.png"), ["Auto", "stegx-png-pass"]),
        fixture("stegx-png-metadata.payload.txt"));
    bytes("StegX picks the BMP LSB mode from the signature",
        await runOp("StegX Extract", fixture("stegx-bmp-lsb-seq.bmp"), ["BMP", "stegx-bmp-pass"]),
        fixture("stegx-bmp-lsb-seq.payload.txt"));
    bytes("StegX Auto detects the WAV LSB carrier",
        await runOp("StegX Extract", fixture("stegx-wav-lsb.wav"), ["Auto", "stegx-wav-pass"]),
        fixture("stegx-wav-lsb.payload.txt"));
    bytes("StegX Auto detects the WAV non-PCM EOF carrier",
        await runOp("StegX Extract", fixture("stegx-wav-eof-float.wav"), ["Auto", "stegx-wav-pass"]),
        fixture("stegx-wav-eof-float.payload.txt"));
    bytes("StegX Auto detects the MP3 LSB carrier",
        await runOp("StegX Extract", fixture("stegx-mp3-lsb.mp3"), ["Auto", "stegx-mp3-pass"]),
        fixture("stegx-mp3-lsb.payload.txt"));
    bytes("StegX Auto detects the MP3 ID3v1 EOF carrier",
        await runOp("StegX Extract", fixture("stegx-mp3-id3v1-eof.mp3"), ["Auto", "stegx-mp3-pass"]),
        fixture("stegx-mp3-id3v1-eof.payload.txt"));
    bytes("StegX picks the MP3 EOF mode from the signature",
        await runOp("StegX Extract", fixture("stegx-mp3-eof.mp3"), ["MP3", "stegx-mp3-pass"]),
        fixture("stegx-mp3-eof.payload.txt"));
    bytes("StegX rebuilds an MP3 LSB payload from ID3v1-tagged frames",
        await runOp("StegX Extract", fixture("stegx-mp3-id3v1-lsb.mp3"), ["MP3", "stegx-mp3-pass"]),
        fixture("stegx-mp3-id3v1-lsb.payload.txt"));
    bytes("StegX picks the WAV EOF mode from the signature",
        await runOp("StegX Extract", fixture("stegx-wav-eof.wav"), ["WAV", "stegx-wav-pass"]),
        fixture("stegx-wav-eof.payload.txt"));
    bytes("StegX ignores a password on a carrier written without one",
        await runOp("StegX Extract", fixture("stegx-avi-open.avi"), ["Auto", "not-used"]),
        fixture("stegx-open.payload.txt"));
    bytes("StegX Auto detects the FLV EOC carrier",
        await runOp("StegX Extract", fixture("stegx-flv-eoc.flv"), ["Auto", "stegx-flv-eoc-pass"]),
        fixture("stegx-flv-eoc.payload.txt"));

    const named = await runOpFile("StegX Extract", avi, ["AVI", "stegx-avi-pass"]);
    check("StegX keeps the stored filename", named.name === "stegx-avi.payload.txt",
        JSON.stringify(named.name));
    const namedMp3 = await runOpFile("StegX Extract", fixture("stegx-mp3-lsb.mp3"), ["MP3", "stegx-mp3-pass"]);
    check("StegX keeps the MP3 stored filename", namedMp3.name === "stegx-mp3-lsb.payload.txt",
        JSON.stringify(namedMp3.name));
    await wrongSecret("StegX does not accept a wrong AVI password",
        () => runOp("StegX Extract", avi, ["AVI", "wrong-stegx-pass"]), aviExpected);
    await wrongSecret("StegX does not accept a wrong FLV EOC password",
        () => runOp("StegX Extract", fixture("stegx-flv-eoc.flv"), ["FLV", "wrong-stegx-pass"]),
        fixture("stegx-flv-eoc.payload.txt"));
    await wrongSecret("StegX does not accept a wrong BMP password",
        () => runOp("StegX Extract", fixture("stegx-bmp-eof.bmp"), ["BMP", "wrong-stegx-pass"]),
        fixture("stegx-bmp-eof.payload.txt"));
    await wrongSecret("StegX does not accept a wrong PNG password",
        () => runOp("StegX Extract", fixture("stegx-png-eof.png"), ["PNG", "wrong-stegx-pass"]),
        fixture("stegx-png-eof.payload.txt"));
    await wrongSecret("StegX does not accept a wrong WAV password",
        () => runOp("StegX Extract", fixture("stegx-wav-lsb.wav"), ["WAV", "wrong-stegx-pass"]),
        fixture("stegx-wav-lsb.payload.txt"));
    await wrongSecret("StegX does not accept a wrong MP3 password",
        () => runOp("StegX Extract", fixture("stegx-mp3-lsb.mp3"), ["MP3", "wrong-stegx-pass"]),
        fixture("stegx-mp3-lsb.payload.txt"));
    await throws("StegX rejects a plain RIFF/WAVE file",
        () => runOp("StegX Extract", fixture("wavsteg-16-mono.wav"), ["Auto", "stegx-pass"]));
    await throws("StegX rejects the PNG reader on a BMP carrier",
        () => runOp("StegX Extract", fixture("stegx-bmp-eof.bmp"), ["PNG", "stegx-bmp-pass"]));
    await throws("StegX rejects the AVI reader on a WAV carrier",
        () => runOp("StegX Extract", fixture("stegx-wav-lsb.wav"), ["AVI", "stegx-wav-pass"]));
    await throws("StegX rejects the MP3 reader on a WAV carrier",
        () => runOp("StegX Extract", fixture("stegx-wav-lsb.wav"), ["MP3", "stegx-wav-pass"]));
    await throws("StegX rejects the FLV reader on an AVI carrier",
        () => runOp("StegX Extract", avi, ["FLV", "stegx-avi-pass"]));
}

/* ------------------------------------------------ StegX (Delta-Sec) */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "StegX (Delta-Sec) Extract");
    check("StegX (Delta-Sec) has v2/v3, RGB/RGBA/L, KDF, matrix, dual-cipher, codec, tar and legacy fixtures",
        fixtures.length >= 13 &&
            fixtures.some(f => f.id === "stegx-delta-v2") &&
            fixtures.some(f => f.id === "stegx-delta-rgba") &&
            fixtures.some(f => f.id === "stegx-delta-l") &&
            fixtures.some(f => f.id === "stegx-delta-fast") &&
            fixtures.some(f => f.id === "stegx-delta-matrix") &&
            fixtures.some(f => f.id === "stegx-delta-dual") &&
            fixtures.some(f => f.id === "stegx-delta-brotli") &&
            fixtures.some(f => f.id === "stegx-delta-zstd") &&
            fixtures.some(f => f.id === "stegx-delta-bz2") &&
            fixtures.some(f => f.id === "stegx-delta-none") &&
            fixtures.some(f => f.id === "stegx-delta-adaptive") &&
            fixtures.some(f => f.id === "stegx-delta-split") &&
            fixtures.some(f => f.id === "stegx-delta-decoy") &&
            fixtures.some(f => f.id === "stegx-delta-tar") &&
            fixtures.some(f => f.id === "stegx-delta-legacy"),
        JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        if (fixture.id === "stegx-delta-tar") continue;
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir));
            const got = await runOpFile(fixture.operation, carrier, fixture.values);
            check(`${fixture.id} · ${fixture.tool}`,
                got.name === (fixture.storedName || fixture.payload.split("/").pop()) && got.bytes.equals(expected),
                `${JSON.stringify(got.name)} (${got.bytes.length} B)`);
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    try {
        const files = await T.stegxDelta.extract(
            fs.readFileSync(new URL("stegx-delta-tar.png", fixtureDir)), "stegx-pass", false);
        const one = fs.readFileSync(new URL("stegx-delta-bundle-one.txt", fixtureDir));
        const two = fs.readFileSync(new URL("stegx-delta-bundle-two.txt", fixtureDir));
        check("StegX (Delta-Sec) lists every tar bundle member",
            files.length === 2 &&
                files[0].name === "stegx-bundle-one.txt" && Buffer.from(files[0].bytes).equals(one) &&
                files[1].name === "stegx-bundle-two.txt" && Buffer.from(files[1].bytes).equals(two),
            JSON.stringify(files.map(f => f.name)));
    } catch (err) {
        report("StegX (Delta-Sec) tar bundle", String(err && err.message ? err.message : err));
    }
    try {
        const files = await T.stegxDelta.extract(
            fs.readFileSync(new URL("stegx-delta-decoy.png", fixtureDir)), "decoy-pass", false);
        check("StegX (Delta-Sec) opens the decoy half with the decoy password",
            files.length === 1 && files[0].name === "decoy.txt" &&
                Buffer.from(files[0].bytes).equals(fs.readFileSync(new URL("stegx-delta-decoy.txt", fixtureDir))),
            JSON.stringify(files.map(f => f.name)));
    } catch (err) {
        report("StegX (Delta-Sec) decoy half", String(err && err.message ? err.message : err));
    }
    await throws("StegX (Delta-Sec) rejects the wrong password",
        () => runOpFile("StegX (Delta-Sec) Extract", fs.readFileSync(new URL("stegx-delta-rgb.png", fixtureDir)), ["wrong-stegx-delta-pass", false]));
    await throws("StegX (Delta-Sec) rejects a plain PNG",
        () => runOpFile("StegX (Delta-Sec) Extract", fs.readFileSync(new URL("stegify.png", fixtureDir)), ["stegx-pass", false]));
    await throws("StegX (Delta-Sec) needs the legacy toggle for a v1 carrier",
        () => runOpFile("StegX (Delta-Sec) Extract", fs.readFileSync(new URL("stegx-delta-legacy.png", fixtureDir)), ["stegx-pass", false]));
}

/* --------------------------------------------------------------- MobiStego */
{
    const fixtureDir = new URL("./fixtures/", import.meta.url);
    const fixtureManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", fixtureDir), "utf8"));
    const fixtures = (fixtureManifest.fixtures || []).filter(f => f.operation === "MobiStego Extract");
    check("MobiStego has vendor fixtures", fixtures.length >= 3, JSON.stringify(fixtures.map(f => f.id)));
    for (const fixture of fixtures) {
        try {
            const carrier = fs.readFileSync(new URL(fixture.carrier, fixtureDir));
            const expected = fs.readFileSync(new URL(fixture.payload, fixtureDir), "utf8");
            const got = await runOp(fixture.operation, carrier, fixture.values);
            check(`${fixture.id} · ${fixture.tool}`,
                Buffer.from(got).equals(Buffer.from(expected, "utf8")),
                JSON.stringify(Buffer.from(got).toString("utf8")));
        } catch (err) {
            report(`${fixture.id} · ${fixture.tool}`, String(err && err.message ? err.message : err));
        }
    }
    const plain = fs.readFileSync(new URL("mobistego.png", fixtureDir));
    const encrypted = fs.readFileSync(new URL("mobistego-password.png", fixtureDir));
    await throws("MobiStego rejects an image with no markers",
        () => runOp("MobiStego Extract", fs.readFileSync(new URL("stegify.png", fixtureDir)), [""]));
    await throws("MobiStego rejects the wrong password",
        () => runOp("MobiStego Extract", encrypted, ["wrong-mobistego-pass"]));
    await throws("MobiStego rejects a password on a plaintext carrier",
        () => runOp("MobiStego Extract", plain, ["mobistego-pass"]));
}

/* ---------------------------------------------------- stored filenames */
// Formats that carry the original name must expose it, not just the bytes:
// the app turns this into the file row and the save-as name.
{
    const dir = new URL("./fixtures/", import.meta.url);
    const cases = [
        ["OpenStego", "OpenStego Extract", "openstego-randomlsb.png", ["RandomLSB", "browser-random-pass"], "openstego-randomlsb.payload.txt"],
        ["StegoShare", "StegoShare Extract", "stegoshare-set.zip", ["vendor-set-pass"], "stegoshare-set.payload.txt"],
        ["StegFS", "StegFS Extract", "stegfs-gallery.img", ["/gallery.txt", "gallery-pass"], "gallery.txt"],
        ["SilentEye", "SilentEye Extract", "silenteye-wav.wav", ["WAV", "3", "Bottom / ending", "Equidistribution (EQUI)", "RGB", "2", ""], "se-file.payload.bin"],
        ["stegpy", "Stegpy Extract", "stegpy.wav", ["WAV", ""], "stegpy.payload.txt"],
        ["DeepSound", "DeepSound Extract", "deepsound-dsc2-multi.wav", ["", "deepsound-alpha.txt"], "deepsound-alpha.txt"],
        ["Steghide", "Steghide Extract", "steghide-jpeg.jpg", ["steghide-pass"], "steghide.payload.txt"]
    ];
    for (const [label, op, file, args, expected] of cases) {
        try {
            const got = await runOpFile(op, fs.readFileSync(new URL(file, dir)), args);
            check(`${label} keeps the stored filename`, got.name === expected,
                `${JSON.stringify(got.name)} !== ${JSON.stringify(expected)}`);
        } catch (err) {
            report(`${label} filename`, String(err && err.message ? err.message : err));
        }
    }
}

/* ------------------------------------------------------------ OpenPuff crypto */
{
    const CF = T.openpuffCrypto;
    const engine = await CF.create();
    const zeroIvs = new Uint8Array(256);
    const multiIn = new Uint8Array(32).fill(0x33);
    const multiEnc = engine.multiEncrypt(multiIn, zeroIvs, "testpass1", "password2", 2023);
    bytes("OpenPuff crypto · Multi known vector", multiEnc,
        [248,175,201,135,113,165,88,220,59,250,187,253,33,80,211,38,
         130,159,146,77,198,71,19,197,54,154,108,199,65,92,127,116]);
    bytes("OpenPuff crypto · Multi decrypt round-trip",
        engine.multiDecrypt(multiEnc, zeroIvs, "testpass1", "password2", 2023), multiIn);

    const shaRng = engine.newCsprng("SHA512", "password", 0x1234);
    const shaBytes = new Uint8Array(32);
    for (let i = 0; i < shaBytes.length; i++) shaBytes[i] = shaRng.nextByte();
    bytes("OpenPuff crypto · CSPRNG SHA512 known vector", shaBytes,
        [172,204,233,30,154,246,92,90,94,189,31,247,50,220,59,160,
         216,196,36,151,113,176,27,173,43,130,212,60,50,144,238,227]);

    const scrambleIn = Uint8Array.from({length: 10}, (_, i) => i + 1);
    const scrambled = engine.scramble(scrambleIn, "testpassword1", 13);
    bytes("OpenPuff crypto · Scramble known vector", scrambled, [9,3,2,6,1,5,7,8,4,10]);
    bytes("OpenPuff crypto · Scramble descramble round-trip",
        engine.descramble(scrambled, "testpassword1", 13), scrambleIn);

    const big = new Uint8Array(2 * 1024 * 1024);
    for (let i = 0; i < big.length; i++) big[i] = (i * 31 + 7) & 0xff;
    const bigMulti = engine.multiEncrypt(big, zeroIvs, "alpha", "beta", 7);
    bytes("OpenPuff crypto · 2 MB Multi round-trip",
        engine.multiDecrypt(bigMulti, zeroIvs, "alpha", "beta", 7), big);
    const bigScrambled = engine.scramble(big, "alpha", 7);
    bytes("OpenPuff crypto · 2 MB Scramble round-trip",
        engine.descramble(bigScrambled, "alpha", 7), big);
    const bigRng = engine.newCsprng("SHA512", "alpha", 7);
    const bigStream = new Uint8Array(big.length);
    for (let i = 0; i < bigStream.length; i++) bigStream[i] = bigRng.nextByte();
    let streamNonZero = false;
    for (let i = 0; i < bigStream.length; i++) if (bigStream[i] !== 0) { streamNonZero = true; break; }
    check("OpenPuff crypto · 2 MB CSPRNG stream", streamNonZero && bigStream.length === big.length);

    const fresh = await CF.create();
    bytes("OpenPuff crypto · fresh engine Multi is identical",
        fresh.multiEncrypt(multiIn, zeroIvs, "testpass1", "password2", 2023), multiEnc);
    bytes("OpenPuff crypto · fresh engine Scramble is identical",
        fresh.scramble(scrambleIn, "testpassword1", 13), scrambled);
    bytes("OpenPuff crypto · fresh engine decrypts 2 MB Multi",
        fresh.multiDecrypt(bigMulti, zeroIvs, "alpha", "beta", 7), big);
    bytes("OpenPuff crypto · fresh engine descrambles 2 MB Scramble",
        fresh.descramble(bigScrambled, "alpha", 7), big);
    const freshRng = fresh.newCsprng("SHA512", "alpha", 7);
    const freshStream = new Uint8Array(bigStream.length);
    for (let i = 0; i < freshStream.length; i++) freshStream[i] = freshRng.nextByte();
    bytes("OpenPuff crypto · fresh engine CSPRNG 2 MB is identical", freshStream, bigStream);

    const skeinA = engine.newCsprng("SKEIN512", "password", 0x1234);
    const skeinB = engine.newCsprng("SKEIN512", "password", 0x1234);
    const skeinBytesA = new Uint8Array(64);
    const skeinBytesB = new Uint8Array(64);
    for (let i = 0; i < 64; i++) {
        skeinBytesA[i] = skeinA.nextByte();
        skeinBytesB[i] = skeinB.nextByte();
    }
    bytes("OpenPuff crypto · SKEIN512 CSPRNG is deterministic", skeinBytesA, skeinBytesB);

    throws("OpenPuff crypto · rejects a password longer than 32 bytes",
        () => engine.multiEncrypt(multiIn, zeroIvs, "x".repeat(33), "password2", 2023));
    throws("OpenPuff crypto · rejects a NUL byte in a password",
        () => engine.scramble(scrambleIn, "a\0b", 13));
    throws("OpenPuff crypto · rejects a non-multiple-of-16 data length",
        () => engine.multiEncrypt(new Uint8Array(17), zeroIvs, "testpass1", "password2", 2023));
}

console.log(failures ? `\n${failures} problem(s) across ${executed} executed check(s)` : `\nall ${executed} checks passed`);
process.exit(failures ? 1 : 0);
