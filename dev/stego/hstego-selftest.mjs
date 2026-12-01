/* HStego Phase 1/2 known-answer test ----------------------------------------
 *   node dev/stego/hstego-selftest.mjs
 *
 * The header/payload blobs, STC reference vectors and all expected values came
 * from HStego 0.6.1 itself, using the verified gray-PNG Phase 0 fixture and
 * the pinned C++ implementation. The scrypt wrapper is exercised at HStego's
 * real N=2^18, r=8, p=1 parameters, so this test costs several seconds and one
 * ~256 MiB WASM working area.
 */
import fs from "node:fs";
import crypto from "node:crypto";
import zlib from "node:zlib";
import {renderModule} from "./payload.mjs";

globalThis.self = {OperationConfig: {}, OpModules: {}, postMessage() {}};
(0, eval)(renderModule({exposeInternals: true}));
const H = globalThis.self.CipherFlowStegoTest.hstego;
const vectors = JSON.parse(fs.readFileSync(new URL("./hstego-phase1-vectors.json", import.meta.url), "utf8"));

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
    if (a.equals(e)) pass(name, `${a.length} bytes`);
    else {
        let at = 0;
        while (at < a.length && at < e.length && a[at] === e[at]) at++;
        report(name, `${a.length} bytes, expected ${e.length}; first difference at ${at}: ${a.subarray(at, at + 8).toString("hex")} vs ${e.subarray(at, at + 8).toString("hex")}`);
    }
}

function hex(value) {
    return Buffer.from(value, "hex");
}

function b64(value) {
    return Buffer.from(value, "base64");
}

async function rejects(name, fn) {
    try {
        const value = await fn();
        report(name, `did not throw (returned ${value && value.length != null ? value.length + " bytes" : String(value)})`);
    } catch (err) {
        pass(name);
    }
}

check("HStego primitives are exposed", H && H.constants && H.createSession);
check("EAX known-answer vector", H.eaxDecrypt(
    hex(vectors.eax.key_hex),
    hex(vectors.eax.nonce_hex),
    b64(vectors.eax.ciphertext_b64),
    hex(vectors.eax.tag_hex)
).every((value, index) => value === b64(vectors.eax.plaintext_b64)[index]));

const eaxPlain = H.eaxDecrypt(hex(vectors.eax.key_hex), hex(vectors.eax.nonce_hex),
    b64(vectors.eax.ciphertext_b64), hex(vectors.eax.tag_hex));
bytes("EAX known-answer plaintext", eaxPlain, b64(vectors.eax.plaintext_b64));

const badTag = hex(vectors.eax.tag_hex);
badTag[0] ^= 1;
await rejects("EAX rejects a modified tag", () => H.eaxDecrypt(
    hex(vectors.eax.key_hex), hex(vectors.eax.nonce_hex), b64(vectors.eax.ciphertext_b64), badTag));

const prngSeed = "0x" + vectors.python_random.seed_hex;
const prng = H.pythonRandom(prngSeed);
const bitValues = vectors.python_random.getrandbits_k.map(width => prng.getrandbits(width).toString());
check("CPython getrandbits sequence", JSON.stringify(bitValues) === JSON.stringify(vectors.python_random.getrandbits));

const shuffled = Array.from(H.pythonRandom(prngSeed).shuffle(640));
check("CPython shuffle of 640 indices", JSON.stringify(shuffled) === JSON.stringify(vectors.python_random.shuffle640));

const zeroShuffle = Array.from(H.pythonRandom(0).shuffle(20));
check("CPython seed-0 shuffle", JSON.stringify(zeroShuffle) === JSON.stringify(vectors.python_random.seed_zero_shuffle20));

const header = b64(vectors.header_b64);
const payload = b64(vectors.payload_b64);
const plaintext = b64(vectors.plaintext_b64);
check("header SHA-256", crypto.createHash("sha256").update(header).digest("hex") === vectors.header_sha256);
check("payload SHA-256", crypto.createHash("sha256").update(payload).digest("hex") === vectors.payload_sha256);
check("plaintext SHA-256", crypto.createHash("sha256").update(plaintext).digest("hex") === vectors.plaintext_sha256);

const session = await H.createSession(vectors.password);
check("reusable scrypt area is 256 MiB", session.memoryBytes === 268438528, String(session.memoryBytes));

const seedKey = await session.deriveSeed();
bytes("scrypt password seed", seedKey, hex(vectors.scrypt.seed_hex));
const headerKey = await session.deriveHeaderKey();
bytes("scrypt header key", headerKey, hex(vectors.scrypt.header_hex));
const payloadKey = await session.derivePayloadKey(hex(vectors.scrypt.payload_salt_hex));
bytes("scrypt payload key", payloadKey, hex(vectors.scrypt.payload_hex));

const declared = await session.decryptHeader(header);
check("header declares the vendor payload length", declared === vectors.payload_length, `${declared} vs ${vectors.payload_length}`);
const result = await session.read(header, payload);
check("read reports the declared length", result.payloadLength === vectors.payload_length);
bytes("real header/payload decrypts to the vendor payload", result.data, plaintext);

const tamperedPayload = Buffer.from(payload);
tamperedPayload[16] ^= 1; // nonce
await rejects("payload rejects a modified nonce/tag", () => session.decryptPayload(tamperedPayload));
await rejects("read rejects a payload shorter than the header", () => session.read(header, payload.subarray(0, payload.length - 1)));

const wrongSession = await H.createSession("phase0-wrong-password");
await rejects("wrong password fails header authentication", () => wrongSession.decryptHeader(header));

await rejects("payload rejects a short blob", () => H.unpackPayload(new Uint8Array(11)));

/* Hardening: bound framing, decompression caps and fuzzed envelopes. */
check("decompression cap is 64 MiB", H.constants.MAX_DECOMPRESSED_SIZE === 64 * 1024 * 1024);
check("image input cap is 100 MiB", H.constants.MAX_IMAGE_FILE_SIZE === 100 * 1024 * 1024);
function hc1(size, body) {
    const head = Buffer.alloc(12);
    head.write("HC1\0", 0, "latin1");
    head.writeBigUInt64BE(BigInt(size), 4);
    return Buffer.concat([head, body]);
}
await rejects("payload rejects a declared size above 64 MiB",
    () => H.unpackPayload(hc1(H.constants.MAX_DECOMPRESSED_SIZE + 1, Buffer.alloc(0))), "64 MiB");
await rejects("payload stops at its declared expansion size",
    () => H.unpackPayload(hc1(64, zlib.deflateSync(Buffer.alloc(128)))), "expands beyond");
await rejects("payload rejects a corrupt zlib stream",
    () => H.unpackPayload(hc1(64, Buffer.from("not a zlib stream", "latin1"))), "zlib");
for (const len of [0, 1, 4, 11, 12, 13, 40]) {
    await rejects(`fuzzed HC1 buffer (${len} bytes) is rejected`,
        () => H.unpackPayload(Buffer.alloc(len, 0x41)));
}
for (const len of [0, 1, 16, 39, 41]) {
    await rejects(`HS2 header of ${len} bytes is rejected`, () => session.decryptHeader(Buffer.alloc(len)));
}
for (let i = 0; i < 8; i++) {
    const fuzz = Buffer.from(header);
    fuzz[(i * 5) % fuzz.length] ^= 1 << (i % 8);
    await rejects(`fuzzed HS2 header ${i} is rejected`, () => session.decryptHeader(fuzz));
}
for (const len of [0, 1, 15, 16, 31, 32, 47]) {
    await rejects(`encrypted payload of ${len} bytes is rejected`, () => session.decryptPayload(Buffer.alloc(len, 0x42)));
}
for (const len of [0, 15, 16, 47, payload.length - 1]) {
    await rejects(`header/payload length mismatch (${len}) is rejected`, () => session.read(header, payload.subarray(0, len)));
}

/* ------------------------------------------------------------ STC (Phase 2) */
const stcVectors = JSON.parse(fs.readFileSync(new URL("./hstego-stc-vectors.json", import.meta.url), "utf8"));
check("STC vectors are from the pinned HStego 0.6.1 commit",
    stcVectors.tool === "HStego 0.6.1" && stcVectors.commit === "bf71f6e0d7faaa632ad8a988c0393e94bfd13b2a");
check("STC vector set is complete",
    stcVectors.randperm.length === 6 && stcVectors.matrices.length === 6 &&
    stcVectors.stc_extract.length === 6 && stcVectors.stc_ml_extract.length === 6);

for (const item of stcVectors.randperm) {
    const actual = Array.from(H.randperm(item.n, item.seed));
    check(`STC randperm n=${item.n} seed=${item.seed}`,
        JSON.stringify(actual) === JSON.stringify(item.perm),
        `${actual.slice(0, 8)} vs ${item.perm.slice(0, 8)}`);
}

for (const item of stcVectors.matrices) {
    const actual = Array.from(H.getMatrix(item.width, item.height));
    check(`STC matrix ${item.width}x${item.height}`,
        JSON.stringify(actual) === JSON.stringify(item.columns),
        `${actual.slice(0, 8)} vs ${item.columns.slice(0, 8)}`);
}

for (const item of stcVectors.stc_extract) {
    const actual = Buffer.from(H.stcExtract(Uint8Array.from(item.vector), item.m, item.height)).toString("hex");
    check(`STC extract ${item.id}`, actual === item.message_hex, `${actual} vs ${item.message_hex}`);
}

for (const item of stcVectors.stc_ml_extract) {
    const actual = Buffer.from(H.stcMlExtract(Int32Array.from(item.stego), item.layers,
        item.num_msg_bits, item.height)).toString("hex");
    check(`STC ML extract ${item.id}`, actual === item.message_hex, `${actual} vs ${item.message_hex}`);
}

const realHeader = stcVectors.real_header;
const recoveredHeader = H.stcMlExtract(Int32Array.from(realHeader.stego), realHeader.layers,
    realHeader.num_msg_bits, realHeader.height);
bytes("real carrier header recovered through STC", recoveredHeader, hex(realHeader.header_hex));
check("recovered header equals the real HS2 header", Buffer.from(recoveredHeader).equals(header));
check("recovered header declares the vendor payload length",
    await session.decryptHeader(recoveredHeader) === vectors.payload_length);

await rejects("STC extract rejects a message longer than its vector",
    () => H.stcExtract(new Uint8Array(8), 9));
await rejects("STC ML extract rejects a layer longer than its vector",
    () => H.stcMlExtract(new Int32Array(8), 2, [9, 0]));

console.log(`\n${executed - failures}/${executed} checks passed`);
if (failures) process.exit(1);
