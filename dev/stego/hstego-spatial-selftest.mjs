/* HStego Phase 3 spatial extraction test ------------------------------------
 *   node dev/stego/hstego-spatial-selftest.mjs
 *
 * Runs the real vendor carriers in dev/stego/fixtures/hstego-phase3 through the
 * HStego extractor. The carriers were written by HStego 0.6.1 itself from
 * procedurally generated covers; the manifest in that folder records the exact
 * cover commands and hashes. The session is shared so the expensive scrypt seed
 * and header key are derived once.
 */
import fs from "node:fs";
import zlib from "node:zlib";
import {renderModule} from "./payload.mjs";

globalThis.self = {OperationConfig: {}, OpModules: {}, postMessage() {}};
(0, eval)(renderModule({exposeInternals: true}));
const H = globalThis.self.CipherFlowStegoTest.hstego;

const dir = new URL("./fixtures/hstego-phase3/", import.meta.url);
const PASSWORD = "phase3-password";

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
        report(name, `${a.length} bytes, expected ${e.length}; first difference at ${at}`);
    }
}

async function rejects(name, fn, match) {
    try {
        await fn();
        report(name, "did not throw");
    } catch (err) {
        if (match && String(err.message).indexOf(match) < 0) report(name, `threw: ${err.message}`);
        else pass(name);
    }
}

const session = await H.createSession(PASSWORD);
check("HStego spatial extractor is exposed", typeof H.extractSpatial === "function");

const cases = [
    {carrier: "gray-text.png", payload: "text.txt", format: "PNG", channels: 1},
    {carrier: "rgb-binary.png", payload: "binary.bin", format: "PNG", channels: 3},
    {carrier: "rgba-text.png", payload: "text.txt", format: "PNG", channels: 3},
    {carrier: "gray-text.pgm", payload: "text.txt", format: "PGM", channels: 1}
];

for (const item of cases) {
    const carrier = fs.readFileSync(new URL(item.carrier, dir));
    const expected = fs.readFileSync(new URL(item.payload, dir));
    const got = await H.extractSpatial(carrier, PASSWORD, {session});
    bytes(`${item.carrier} extracts its payload`, got.data, expected);
    check(`${item.carrier} reports its image shape`,
        got.format === item.format && got.channels === item.channels &&
        got.width === 256 && got.height === 256,
        `${got.format} ${got.width}x${got.height} ${got.channels} channels`);
}

/* The TIFF fixtures cover the vendor's 8-bit gray, RGB and RGBA carriers, plus
 * a big-endian four-strip re-container made with tiffcp and read back by the
 * vendor extractor. */
{
    const tiffDir = new URL("./fixtures/hstego-phase6/", import.meta.url);
    const tiffPassword = "phase6-password";
    const tiffSession = await H.createSession(tiffPassword);
    const tiffCases = [
        {carrier: "gray-text.tif", payload: "text.txt", channels: 1},
        {carrier: "rgb-binary.tif", payload: "binary.bin", channels: 3},
        {carrier: "rgba-text.tif", payload: "text.txt", channels: 3},
        {carrier: "gray-be-strips.tif", payload: "text.txt", channels: 1}
    ];
    for (const item of tiffCases) {
        const got = await H.extractSpatial(
            fs.readFileSync(new URL(item.carrier, tiffDir)), tiffPassword, {session: tiffSession});
        bytes(`${item.carrier} extracts its payload`, got.data,
            fs.readFileSync(new URL(item.payload, tiffDir)));
        check(`${item.carrier} reports its TIFF shape`,
            got.format === "TIFF" && got.channels === item.channels &&
            got.width === 256 && got.height === 256,
            `${got.format} ${got.width}x${got.height} ${got.channels} channels`);
    }

    function tiffFieldEntry(buffer, tag) {
        const little = buffer[0] === 0x49;
        const u16 = at => little ? buffer.readUInt16LE(at) : buffer.readUInt16BE(at);
        const u32 = at => little ? buffer.readUInt32LE(at) : buffer.readUInt32BE(at);
        const ifd = u32(4);
        const count = u16(ifd);
        for (let i = 0; i < count; i++) {
            const at = ifd + 2 + i * 12;
            if (u16(at) === tag) return {at, ifd, count, little};
        }
        return null;
    }

    function setTiffShort(buffer, tag, value) {
        const field = tiffFieldEntry(buffer, tag);
        if (!field) throw new Error(`no TIFF tag ${tag}`);
        if (field.little) buffer.writeUInt16LE(value, field.at + 8);
        else buffer.writeUInt16BE(value, field.at + 8);
    }

    function setTiffLong(buffer, tag, value) {
        const field = tiffFieldEntry(buffer, tag);
        if (!field) throw new Error(`no TIFF tag ${tag}`);
        if (field.little) buffer.writeUInt32LE(value, field.at + 8);
        else buffer.writeUInt32BE(value, field.at + 8);
    }

    const gray = fs.readFileSync(new URL("gray-text.tif", tiffDir));
    const sixteenBit = Buffer.from(gray);
    setTiffShort(sixteenBit, 258, 16);
    await rejects("a 16-bit TIFF is rejected",
        () => H.extractSpatial(sixteenBit, tiffPassword, {session: tiffSession}), "8-bit");

    const compressed = Buffer.from(gray);
    setTiffShort(compressed, 259, 5);
    await rejects("an LZW TIFF is rejected",
        () => H.extractSpatial(compressed, tiffPassword, {session: tiffSession}), "uncompressed");

    const multiPage = Buffer.from(gray);
    const firstEntry = tiffFieldEntry(multiPage, 256);
    const nextIfd = firstEntry.ifd + 2 + firstEntry.count * 12;
    multiPage.writeUInt32LE(1, nextIfd);
    await rejects("a multi-page TIFF is rejected",
        () => H.extractSpatial(multiPage, tiffPassword, {session: tiffSession}), "multi-page");

    const shortStrip = Buffer.from(gray);
    const byteCount = tiffFieldEntry(shortStrip, 279);
    shortStrip.writeUInt32LE(shortStrip.readUInt32LE(byteCount.at + 8) - 1, byteCount.at + 8);
    await rejects("a TIFF strip with the wrong byte count is rejected",
        () => H.extractSpatial(shortStrip, tiffPassword, {session: tiffSession}), "byte count");

    await rejects("a truncated TIFF is rejected",
        () => H.extractSpatial(Buffer.from([0x49, 0x49, 0x2a, 0x00]), tiffPassword, {session: tiffSession}),
        "truncated");
    await rejects("a BigTIFF is rejected",
        () => H.extractSpatial(Buffer.from([
            0x49, 0x49, 0x2b, 0x00, 0x08, 0, 0, 0,
            0, 0, 0, 0, 0, 0, 0, 0
        ]), tiffPassword, {session: tiffSession}), "BigTIFF");

    const tiffManifest = JSON.parse(fs.readFileSync(new URL("manifest.json", tiffDir), "utf8"));
    check("TIFF fixtures record HStego 0.6.1 provenance",
        tiffManifest.tool === "HStego 0.6.1" &&
        tiffManifest.commit === "bf71f6e0d7faaa632ad8a988c0393e94bfd13b2a");
    check("TIFF manifest covers every vendor TIFF carrier",
        tiffCases.slice(0, 3).every(item =>
            tiffManifest.fixtures.some(fixture =>
                fixture.carrier === item.carrier && fixture.verified)));
}

/* P5 and P2 carry the same samples; HStego can read both. */
{
    const p5 = fs.readFileSync(new URL("gray-text.pgm", dir));
    let at = 0;
    for (let i = 0; i < 3; i++) {
        at = p5.indexOf(0x0a, at);
        if (at < 0) break;
        at++;
    }
    check("PGM fixture has the expected header", at > 0 && at < p5.length);
    const values = Array.from(p5.subarray(at)).join(" ");
    const p2 = Buffer.from(`P2\n256 256\n255\n${values}\n`, "ascii");
    const got = await H.extractSpatial(p2, PASSWORD, {session});
    bytes("PGM P2 extracts the same payload", got.data, fs.readFileSync(new URL("text.txt", dir)));
}

/* Capacity arithmetic must be the vendor's, not a rounded percentage. */
check("512x512 spatial capacity is 1580 bytes", H.spatialChannelCapacity(512 * 512) === 1580);
check("channel capacity never goes negative", H.spatialChannelCapacity(8) === 0);
check("one-channel split keeps the whole payload",
    Array.from(H.splitLengthsByCapacity(119, [1540])).join(",") === "119");
check("three-channel split gives 39/40/40 bytes",
    Array.from(H.splitLengthsByCapacity(119, [1540, 1580, 1580])).join(",") === "39,40,40");
await rejects("split rejects a payload above total capacity",
    () => H.splitLengthsByCapacity(119, [100]), "carrier holds only");

/* Wrong password, ordinary images and malformed headers must not return data. */
const wrong = await H.createSession("phase3-wrong-password");
await rejects("wrong password fails header authentication",
    () => H.extractSpatial(fs.readFileSync(new URL("gray-text.png", dir)), PASSWORD, {session: wrong}),
    "authentication failed");

const ordinary = Buffer.concat([Buffer.from("P5\n32 32\n255\n", "ascii"), Buffer.alloc(32 * 32)]);
await rejects("an ordinary PGM is not accepted",
    () => H.extractSpatial(ordinary, PASSWORD, {session}), "authentication failed");
await rejects("a carrier below the 640-pixel header is rejected",
    () => H.extractSpatial(Buffer.concat([Buffer.from("P5\n8 8\n255\n", "ascii"), Buffer.alloc(64)]), PASSWORD, {session}),
    "640 pixels");
await rejects("a truncated PNG is rejected",
    () => H.extractSpatial(fs.readFileSync(new URL("gray-text.png", dir)).subarray(0, 40), PASSWORD, {session}));
await rejects("a truncated PGM is rejected",
    () => H.extractSpatial(Buffer.from("P5\n256 256\n255\n", "ascii"), PASSWORD, {session}));
await rejects("a 16-bit PGM is rejected",
    () => H.extractSpatial(Buffer.concat([Buffer.from("P5\n2 2\n65535\n", "ascii"), Buffer.alloc(8)]), PASSWORD, {session}),
    "8-bit");
await rejects("a palette PNG is rejected", () => H.extractSpatial(palettePng(), PASSWORD, {session}), "palette");
await rejects("an interlaced PNG is rejected", () => {
    const png = Buffer.from(fs.readFileSync(new URL("gray-text.png", dir)));
    png[28] = 1;
    return H.extractSpatial(png, PASSWORD, {session});
}, "interlaced");
await rejects("a TIFF with an out-of-range IFD is rejected",
    () => H.extractSpatial(Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0, 0, 0]), PASSWORD, {session}),
    "IFD offset");

/* A minimal 16-bit grayscale PNG: IHDR alone is enough to reject it. */
await rejects("a 16-bit PNG is rejected", () => H.extractSpatial(sixteenBitPng(), PASSWORD, {session}), "8-bit");

/* Hardening: image caps, hostile header fields and truncation/mutation sweeps. */
const pngCarrier = fs.readFileSync(new URL("gray-text.png", dir));
const hugePng = Buffer.from(pngCarrier);
const huge = 10000;
for (const offset of [16, 20]) hugePng.writeUInt32BE(huge, offset);
await rejects("a PNG above 50 million pixels is rejected",
    () => H.extractSpatial(hugePng, PASSWORD, {session}), "50 million");
await rejects("a PGM above 50 million pixels is rejected",
    () => H.extractSpatial(Buffer.from("P5\n10000 10000\n255\n", "ascii"), PASSWORD, {session}), "50 million");
await rejects("a PGM header field over 32 bytes is rejected",
    () => H.extractSpatial(Buffer.from("P5\n" + "9".repeat(100000) + " 1\n255\n", "ascii"), PASSWORD, {session}),
    "too long");
for (const at of [0, 1, 8, 32, 40, 64, Math.floor(pngCarrier.length / 2), pngCarrier.length - 1]) {
    await rejects(`truncated PNG at ${at} bytes is rejected`,
        () => H.extractSpatial(pngCarrier.subarray(0, at), PASSWORD, {session}));
}
for (const at of [0, 1, 4, 10, 15, 20]) {
    await rejects(`truncated PGM at ${at} bytes is rejected`,
        () => H.extractSpatial(Buffer.from("P5\n256 256\n255\n", "ascii").subarray(0, at), PASSWORD, {session}));
}
for (let i = 0; i < 12; i++) {
    const fuzz = Buffer.from(pngCarrier);
    // Only the IHDR fields, not the ignored CRC bytes: every one of these
    // changes a value the decoder must validate.
    fuzz[8 + (i % 21)] ^= 1 << (i % 8);
    await rejects(`fuzzed PNG header mutation ${i} is rejected`,
        () => H.extractSpatial(fuzz, PASSWORD, {session}));
}
let oversized = Buffer.alloc(H.constants.MAX_IMAGE_FILE_SIZE + 1);
await rejects("an image above the 100 MiB input limit is rejected",
    () => H.extractSpatial(oversized, PASSWORD, {session}), "100 MiB");
oversized = null;

const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8"));
check("fixtures record HStego 0.6.1 provenance",
    manifest.tool === "HStego 0.6.1" &&
    manifest.commit === "bf71f6e0d7faaa632ad8a988c0393e94bfd13b2a");
check("manifest covers every carrier",
    cases.every(item => manifest.fixtures.some(fixture => fixture.carrier === item.carrier && fixture.verified)));

console.log(`\n${executed - failures}/${executed} checks passed`);
if (failures) process.exit(1);

function crc32(buffer) {
    let crc = ~0;
    for (const byte of buffer) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (~crc) >>> 0;
}

function pngChunk(type, data) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
}

function pngSignature() {
    return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
}

function sixteenBitPng() {
    const width = 2;
    const height = 2;
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 16;
    ihdr[9] = 0;
    const raw = Buffer.alloc(height * (1 + width * 2));
    return Buffer.concat([
        pngSignature(),
        pngChunk("IHDR", ihdr),
        pngChunk("IDAT", zlib.deflateSync(raw)),
        pngChunk("IEND", Buffer.alloc(0))
    ]);
}

function palettePng() {
    const width = 2;
    const height = 2;
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 3;
    const palette = Buffer.from([0, 0, 0, 255, 255, 255]);
    const raw = Buffer.alloc(height * (1 + width));
    return Buffer.concat([
        pngSignature(),
        pngChunk("IHDR", ihdr),
        pngChunk("PLTE", palette),
        pngChunk("IDAT", zlib.deflateSync(raw)),
        pngChunk("IEND", Buffer.alloc(0))
    ]);
}
