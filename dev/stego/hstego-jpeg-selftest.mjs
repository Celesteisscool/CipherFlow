/* HStego Phase 4 JPEG extraction test ---------------------------------------
 *   node dev/stego/hstego-jpeg-selftest.mjs
 *
 * Runs the vendor carriers in dev/stego/fixtures/hstego-phase4 through the
 * HStego extractor: grayscale baseline, 4:2:0, 4:4:4, and a lossless
 * jpegtran-progressive copy of the grayscale carrier. The manifest records the
 * cover commands and hashes; the session is shared so scrypt is derived once.
 */
import fs from "node:fs";
import {renderModule} from "./payload.mjs";

globalThis.self = {OperationConfig: {}, OpModules: {}, postMessage() {}};
(0, eval)(renderModule({exposeInternals: true}));
const H = globalThis.self.CipherFlowStegoTest.hstego;

const dir = new URL("./fixtures/hstego-phase4/", import.meta.url);
const PASSWORD = "phase4-password";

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
check("HStego JPEG extractor is exposed", typeof H.extractJpeg === "function");

const cases = [
    {carrier: "gray-baseline.jpg", payload: "text.txt", channels: 1, width: 512, height: 512},
    {carrier: "rgb-420.jpg", payload: "binary.bin", channels: 3, width: 512, height: 512},
    {carrier: "rgb-444.jpg", payload: "text.txt", channels: 3, width: 512, height: 512},
    {carrier: "rgb-420-odd.jpg", payload: "text.txt", channels: 3, width: 509, height: 513},
    {carrier: "gray-progressive.jpg", payload: "text.txt", channels: 1, width: 512, height: 512}
];

for (const item of cases) {
    const carrier = fs.readFileSync(new URL(item.carrier, dir));
    const expected = fs.readFileSync(new URL(item.payload, dir));
    const got = await H.extractJpeg(carrier, PASSWORD, {session});
    bytes(`${item.carrier} extracts its payload`, got.data, expected);
    check(`${item.carrier} reports its image shape`,
        got.format === "JPEG" && got.channels === item.channels &&
        got.width === item.width && got.height === item.height,
        `${got.format} ${got.width}x${got.height} ${got.channels} channels`);
}

/* HStego's capacity is 5% of the non-zero coefficients, rounded to 16-byte
 * groups, minus its fixed reservations. */
check("JPEG capacity of 16,000 non-zero coefficients is 44 bytes",
    H.jpegChannelCapacity(new Int32Array(16000).fill(1)) === 44);
check("JPEG capacity of 1,000 non-zero coefficients is zero",
    H.jpegChannelCapacity(new Int32Array(1000).fill(1)) === 0);
check("JPEG capacity ignores zero coefficients",
    H.jpegChannelCapacity(new Int32Array(32000)) === 0);

/* Negative cases must fail before returning any payload. */
const wrong = await H.createSession("phase4-wrong-password");
await rejects("wrong password fails JPEG header authentication",
    () => H.extractJpeg(fs.readFileSync(new URL("gray-baseline.jpg", dir)), PASSWORD, {session: wrong}),
    "authentication failed");
await rejects("an ordinary JPEG is not accepted",
    () => H.extractJpeg(fs.readFileSync(new URL("gray-cover.jpg", dir)), PASSWORD, {session}),
    "authentication failed");
await rejects("a four-component CMYK JPEG is rejected",
    () => H.extractJpeg(fs.readFileSync(new URL("cmyk.jpg", dir)), PASSWORD, {session}),
    "three-component");
await rejects("a truncated JPEG is rejected",
    () => H.extractJpeg(fs.readFileSync(new URL("gray-baseline.jpg", dir)).subarray(0, 200), PASSWORD, {session}));
await rejects("a non-JPEG is rejected",
    () => H.extractJpeg(Buffer.from("this is not a JPEG"), PASSWORD, {session}));

/* Hardening: truncation and damaged scan-data sweeps, plus the input cap. */
const jpegCarrier = fs.readFileSync(new URL("gray-baseline.jpg", dir));
for (const at of [0, 2, 10, 100, 500, Math.floor(jpegCarrier.length / 2), jpegCarrier.length - 1]) {
    await rejects(`truncated JPEG at ${at} bytes is rejected`,
        () => H.extractJpeg(jpegCarrier.subarray(0, at), PASSWORD, {session}));
}
const sos = jpegCarrier.indexOf(Buffer.from([0xff, 0xda]));
check("JPEG fixture has an SOS marker", sos > 0, String(sos));
for (let i = 0; i < 8; i++) {
    const damaged = Buffer.from(jpegCarrier);
    damaged[sos + 16 + i * 7] ^= 0xff;
    await rejects(`JPEG with damaged scan byte ${i} is rejected`,
        () => H.extractJpeg(damaged, PASSWORD, {session}));
}
await rejects("a JPEG missing its scan data is rejected",
    () => H.extractJpeg(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), PASSWORD, {session}));
const sof = jpegCarrier.indexOf(Buffer.from([0xff, 0xc0]));
check("JPEG fixture has a baseline SOF marker", sof > 0, String(sof));
const hugeJpeg = Buffer.from(jpegCarrier);
hugeJpeg.writeUInt16BE(20000, sof + 5);
hugeJpeg.writeUInt16BE(20000, sof + 7);
await rejects("a JPEG above the decoder's 100 megapixel cap is rejected",
    () => H.extractJpeg(hugeJpeg, PASSWORD, {session}), "maxResolution");
if (H.constants.MAX_IMAGE_FILE_SIZE) {
    let oversized = Buffer.alloc(H.constants.MAX_IMAGE_FILE_SIZE + 1);
    await rejects("a JPEG above the 100 MiB input limit is rejected",
        () => H.extractJpeg(oversized, PASSWORD, {session}), "100 MiB");
    oversized = null;
}

const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", dir), "utf8"));
check("fixtures record HStego 0.6.1 provenance",
    manifest.tool === "HStego 0.6.1" &&
    manifest.commit === "bf71f6e0d7faaa632ad8a988c0393e94bfd13b2a");
check("manifest covers every carrier",
    cases.every(item => manifest.fixtures.some(fixture => fixture.carrier === item.carrier && fixture.verified)));
check("manifest records the progressive and negative fixtures",
    manifest.fixtures.some(f => f.carrier === "gray-progressive.jpg" && f.sof === "progressive") &&
    Boolean(manifest.negative_fixtures["gray-cover.jpg"].sha256) &&
    Boolean(manifest.negative_fixtures["cmyk.jpg"].sha256));

console.log(`\n${executed - failures}/${executed} checks passed`);
if (failures) process.exit(1);
