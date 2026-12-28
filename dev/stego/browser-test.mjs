/* Browser test for the steganography nodes ------------------------------------
 *   node dev/stego/browser-test.mjs [--browser=chromium|firefox|webkit]
 *
 * The fixtures are carriers produced by OpenStego and JPHide themselves; see
 * fixtures/manifest.json for the exact commands. This test serves the built app,
 * imports a File node -> operation -> text result graph for each fixture and lets
 * the import-triggered run execute, then reads the payload from the real node
 * preview in the selected browser. That means the OpenStego path exercises
 * createImageBitmap/OffscreenCanvas and Web Crypto in the worker, and the JPHide
 * path exercises the JPEG DCT decoder there.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {chromium, firefox, webkit} from "playwright";
import {renderModule} from "./payload.mjs";
import {hideOps} from "./ops-hide.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const FIXTURES = path.join(ROOT, "dev/stego/fixtures");
const MANIFEST = path.join(FIXTURES, "manifest.json");
const BOOT_TIMEOUT = 90_000;
const RUN_TIMEOUT = 60_000;
const BROWSERS = {chromium, firefox, webkit};

function selectedBrowser() {
    const arg = process.argv.find(value => value.startsWith("--browser="));
    const name = (arg ? arg.slice("--browser=".length) : process.env.STEGO_BROWSER || "chromium")
        .toLowerCase();
    if (!BROWSERS[name]) {
        throw new Error(`Unknown browser ${JSON.stringify(name)}; use chromium, firefox or webkit.`);
    }
    return {name, type: BROWSERS[name]};
}

function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const {port} = server.address();
            server.close(() => resolve(port));
        });
    });
}

function startServer(port) {
    const child = spawn(process.execPath, [path.join(ROOT, "dev/serve.mjs"), String(port)], {
        cwd: ROOT,
        stdio: ["ignore", "pipe", "pipe"]
    });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    let output = "";
    let errors = "";
    child.stderr.on("data", chunk => { errors += chunk; });
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(`dev/serve.mjs did not start:\n${output}${errors}`));
        }, 15_000);
        child.stdout.on("data", chunk => {
            output += chunk;
            if (output.includes("serving")) {
                clearTimeout(timer);
                resolve(child);
            }
        });
        child.once("exit", code => {
            clearTimeout(timer);
            reject(new Error(`dev/serve.mjs exited with ${code}:\n${output}${errors}`));
        });
    });
}

function stopServer(child) {
    if (!child || child.killed) return;
    child.kill("SIGTERM");
}

function fixturePath(fixture, key) {
    return path.join(FIXTURES, fixture[key]);
}

function makeGraph(fixture, carrier) {
    const opNode = {
        id: 2,
        type: "op",
        x: 410,
        y: 50,
        op: fixture.operation,
        values: fixture.values
    };
    let firstPort = "main";
    if (fixture.operation === "OpenPuff Extract") {
        // OpenPuff reads its carriers from ordered rows, not the main port. The manifest's
        // carrierOrder names the raw carriers (one file, or two for a chain whose committed
        // archive is also listed as fixture.carrier). Attach them to the rows as the node
        // editor does; the File node still shows the fixture's carrier name.
        const order = fixture.parameters && Array.isArray(fixture.parameters.carrierOrder)
            ? fixture.parameters.carrierOrder
            : [fixture.carrier];
        opNode.openpuffRows = order.map((name, index) => {
            const bytes = fs.readFileSync(path.join(FIXTURES, name));
            return {
                id: index + 1,
                fileName: name,
                fileSize: bytes.length,
                fileMime: "",
                fileData: bytes.toString("base64"),
                fileAttached: true
            };
        });
        firstPort = null;
    }
    return {
        app: "CipherFlow",
        version: 1,
        nodes: [
            {
                id: 1,
                type: "file",
                x: 40,
                y: 60,
                title: `Carrier · ${fixture.id}`,
                fileName: fixture.carrier,
                fileSize: carrier.length,
                fileData: carrier.toString("base64"),
                mime: fixture.mime
            },
            opNode,
            {
                id: 3,
                type: "input",
                x: 820,
                y: 60,
                title: `Result · ${fixture.id}`,
                text: "",
                encoding: "utf8"
            }
        ],
        edges: [
            ...(firstPort ? [{id: "e1", from: 1, to: 2, toPort: firstPort}] : []),
            {id: "e2", from: 2, to: 3, toPort: "main"}
        ],
        functions: [],
        autoRun: false
    };
}

/* ------------------------------------------------ Hide round-trips per tool */
// Each tool that has a Hide body gets one browser case: a File cover node wires
// into the op's Cover port, a text Input node supplies the payload, the op runs in
// Hide mode and its carrier feeds a second copy of the op in Extract mode, and the
// result node must show the payload text. Covers are built here with the writers
// the self-test uses, so nothing new is committed; only f5.jpg comes from disk.

function hideValues(meta, op, extractArgs, direction) {
    const spec = meta.ops?.[op];
    if (!spec) throw new Error(`browser-test: ${op} is missing from assets/meta.json`);
    const args = (spec.args || []).map(arg => Array.isArray(arg.value)
        ? arg.value[arg.defaultIndex ?? 0]
        : arg.value);
    if (args.length < 1) throw new Error(`browser-test: ${op} has no Direction argument`);
    for (let i = 0; i < extractArgs.length && i < args.length - 1; i++) args[i] = extractArgs[i];
    args[args.length - 1] = direction;
    return args;
}

export async function buildHideCases() {
    globalThis.self = {OperationConfig: {}, OpModules: {}, postMessage() {}};
    (0, eval)(renderModule({exposeInternals: true}));
    const T = globalThis.self.CipherFlowStegoTest;

    const rgbaBytes = (width, height, seed) => {
        const rgba = new Uint8Array(width * height * 4);
        let state = seed;
        for (let i = 0; i < rgba.length; i += 4) {
            state = (state * 1103515245 + 12345) & 0x7fffffff;
            rgba[i] = (state >>> 16) & 0xff;
            rgba[i + 1] = (state >>> 8) & 0xff;
            rgba[i + 2] = state & 0xff;
            rgba[i + 3] = 255;
        }
        return rgba;
    };
    const pngFrom = async (width, height, rgba) => Buffer.from(await T.hide.writePng(width, height, rgba));
    const bmpFrom = (width, height, rgba) => {
        const rgb = new Uint8Array(width * height * 3);
        for (let i = 0, j = 0; i < rgba.length; i += 4) {
            rgb[j++] = rgba[i];
            rgb[j++] = rgba[i + 1];
            rgb[j++] = rgba[i + 2];
        }
        return Buffer.from(T.hide.writeBmp24(width, height, rgb));
    };
    const wavFrom = (samples, mul) => {
        const pcm = new Uint8Array(2 * samples);
        for (let i = 0; i < pcm.length; i++) pcm[i] = (i * mul) & 0xff;
        return Buffer.from(T.hide.writeWavPcm16(pcm, 1, 44100));
    };

    const jpegCover = fs.readFileSync(path.join(FIXTURES, "f5.jpg"));
    const rgba120 = rgbaBytes(120, 90, 12345);
    const png120 = await pngFrom(120, 90, rgba120);
    const bmp120 = bmpFrom(120, 90, rgba120);
    const rgba160 = rgbaBytes(160, 120, 987654321);
    const png160 = await pngFrom(160, 120, rgba160);
    const bmp160 = bmpFrom(160, 120, rgbaBytes(160, 120, 987654321));
    const png200 = await pngFrom(200, 150, rgbaBytes(200, 150, 5150));
    const silentBmp = bmpFrom(120, 90, rgbaBytes(120, 90, 24680));
    const suitePng = await pngFrom(120, 90, rgbaBytes(120, 90, 13579));
    const sharePng = await (async () => {
        const rgba = new Uint8Array(60 * 40 * 4);
        for (let i = 0; i < rgba.length; i += 4) {
            rgba[i] = (i * 3) & 0xff;
            rgba[i + 1] = (i * 5) & 0xff;
            rgba[i + 2] = (i * 7) & 0xff;
            rgba[i + 3] = 255;
        }
        return pngFrom(60, 40, rgba);
    })();
    const quickRgba = new Uint8Array(120 * 90 * 4);
    for (let i = 0; i < quickRgba.length; i += 4) {
        quickRgba[i] = 0x5a;
        quickRgba[i + 1] = 0x5a;
        quickRgba[i + 2] = 0x5a;
        quickRgba[i + 3] = 255;
    }
    const quickBmp = bmpFrom(120, 90, quickRgba);
    const stegxRgba = new Uint8Array(60 * 40 * 4);
    for (let i = 0; i < stegxRgba.length; i += 4) {
        stegxRgba[i] = (i * 7) & 0xff;
        stegxRgba[i + 1] = (i * 11) & 0xff;
        stegxRgba[i + 2] = (i * 13) & 0xff;
        stegxRgba[i + 3] = 255;
    }
    const stegxBmp = bmpFrom(60, 40, stegxRgba);
    const stegpyPng = await (async () => {
        const rgba = new Uint8Array(120 * 90 * 4);
        for (let i = 0; i < rgba.length; i += 4) {
            rgba[i] = (i * 3) & 0xff;
            rgba[i + 1] = (i * 5) & 0xff;
            rgba[i + 2] = (i * 7) & 0xff;
            rgba[i + 3] = 255;
        }
        return pngFrom(120, 90, rgba);
    })();
    const deltaPng = await pngFrom(120, 90, rgbaBytes(120, 90, 8642));
    const openpuffPng = await (async () => {
        const rgba = new Uint8Array(160 * 120 * 4);
        let state = 1234;
        for (let i = 0; i < rgba.length; i += 4) {
            state = (state * 1103515245 + 12345) & 0x7fffffff;
            rgba[i] = 8 + ((state >>> 16) % 240);
            rgba[i + 1] = 8 + ((state >>> 8) % 240);
            rgba[i + 2] = 8 + (state % 240);
            rgba[i + 3] = 255;
        }
        return pngFrom(160, 120, rgba);
    })();
    const wav16 = wavFrom(8000, 43);
    const textCover = Buffer.from("a plain text cover\n", "utf8");
    const cloakCover = Buffer.from("a cover sentence that carries the invisible stream", "utf8");

    const gifCover = (() => {
        const size = 256;
        const gif = Buffer.alloc(13 + size * 3 + 2);
        gif.write("GIF89a", 0, "latin1");
        gif.writeUInt16LE(16, 6);
        gif.writeUInt16LE(16, 8);
        gif[10] = 0x80 | 0x07;
        for (let i = 0; i < size; i++) {
            const at = 13 + i * 3;
            gif[at] = i & 0xff;
            gif[at + 1] = (i * 7) & 0xff;
            gif[at + 2] = (i * 29) & 0xff;
        }
        gif[13 + size * 3] = 0x3b;
        return gif;
    })();

    const pdfHideCover = (() => {
        const nums = [];
        for (let i = 0; i < 140; i++) nums.push(`${i % 2 ? "-" : ""}${(i % 15) + 1}`);
        const content = "BT /F1 12 Tf [(A)" + nums.join("(B)") + "(C)] TJ ET\n";
        return Buffer.from([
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
    })();

    const pdfStegoCover = Buffer.from([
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

    const stegfsVolume = (() => {
        const block = 2048;
        const blocks = 6;
        const volume = Buffer.alloc(block * blocks);
        const magic0 = 0x5287505e71e039dfn;
        const magic1 = 0xebccb02ab09ba26fn;
        const magic2 = 0x8c9b291a9e55c137n;
        const writeU64 = (buf, at, value) => {
            for (let i = 7; i >= 0; i--) {
                buf[at + i] = Number(value & 0xffn);
                value >>= 8n;
            }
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
        return volume;
    })();

    const recipes = {
        "QuickStego Extract": {id: "quickstego", cover: quickBmp, coverName: "quickstego-cover.bmp", mime: "image/bmp", extractArgs: []},
        "MobiStego Extract": {id: "mobistego", cover: png120, coverName: "mobistego-cover.png", mime: "image/png", extractArgs: []},
        "OpenStego Extract": {id: "openstego", cover: png120, coverName: "openstego-cover.png", mime: "image/png", extractArgs: ["LSB", ""]},
        "StegoLSB Image Extract": {id: "stegolsb", cover: png120, coverName: "stegolsb-cover.png", mime: "image/png", extractArgs: ["1"]},
        "Stegano Extract": {id: "stegano", cover: png120, coverName: "stegano-cover.png", mime: "image/png", extractArgs: ["Default (identity)", 0, "UTF-8"]},
        "Stegify/CloackedPixel/LSBSteg Extract": {id: "stegify", cover: png120, coverName: "stegify-cover.png", mime: "image/png", extractArgs: ["Stegify", ""]},
        "DIIT Extract": {id: "diit", cover: png160, coverName: "diit-cover.png", mime: "image/png", extractArgs: ["BlindHide", "", 1, 4, "Laplace", false]},
        "Hide In Picture Extract": {id: "hip", cover: bmp160, coverName: "hip-cover.bmp", mime: "image/bmp", extractArgs: ["hip-pass", "Auto", ""]},
        "Hide4PGP Extract": {id: "hide4pgp", cover: bmp160, coverName: "hide4pgp-cover.bmp", mime: "image/bmp", extractArgs: ["BMP"]},
        "SilentEye Extract": {id: "silenteye", cover: silentBmp, coverName: "silenteye-cover.bmp", mime: "image/bmp", extractArgs: ["BMP", "3", "Top / beginning", "Equidistribution (EQUI)", "RGB", "2", "", 5]},
        "WavSteg Extract": {id: "wavsteg", cover: wav16, coverName: "wavsteg-cover.wav", mime: "audio/wav", extractArgs: payload => ["1", payload.length]},
        "HiddenWave Extract": {id: "hiddenwave", cover: wav16, coverName: "hiddenwave-cover.wav", mime: "audio/wav", extractArgs: []},
        "StegoSuite Extract": {id: "stegosuite", cover: suitePng, coverName: "stegosuite-cover.png", mime: "image/png", extractArgs: ["PNG", "stego-suite-pass"]},
        "StegX Extract": {id: "stegx", cover: stegxBmp, coverName: "stegx-cover.bmp", mime: "image/bmp", extractArgs: ["BMP", ""]},
        "HStego Extract": {id: "hstego", cover: png200, coverName: "hstego-cover.png", mime: "image/png", extractArgs: ["PNG", "hstego-pass"]},
        "StegX (Delta-Sec) Extract": {id: "stegx-delta", cover: deltaPng, coverName: "stegx-delta-cover.png", mime: "image/png", extractArgs: ["stegx2-pass", false]},
        "JSteg Extract": {id: "jsteg", cover: jpegCover, coverName: "jsteg-cover.jpg", mime: "image/jpeg", extractArgs: []},
        "JSteg-Shell Extract": {id: "jsteg-shell", cover: jpegCover, coverName: "jsteg-shell-cover.jpg", mime: "image/jpeg", extractArgs: [""]},
        "F5 Extract": {id: "f5", cover: jpegCover, coverName: "f5-cover.jpg", mime: "image/jpeg", extractArgs: ["abc123"]},
        "JPHide / JPSeek Extract": {id: "jphide", cover: jpegCover, coverName: "jphide-cover.jpg", mime: "image/jpeg", extractArgs: ["jphide-pass"]},
        "OutGuess Extract": {id: "outguess", cover: jpegCover, coverName: "outguess-cover.jpg", mime: "image/jpeg", extractArgs: ["", false]},
        "Steghide Extract": {id: "steghide", cover: jpegCover, coverName: "steghide-cover.jpg", mime: "image/jpeg", extractArgs: ["steghide-pass"]},
        "Stegpy Extract": {id: "stegpy", cover: stegpyPng, coverName: "stegpy-cover.png", mime: "image/png", extractArgs: ["PNG", ""]},
        "Steg Extract": {id: "steg", cover: textCover, coverName: "steg-cover.txt", mime: "text/plain", extractArgs: []},
        "zwsp-steg Extract": {id: "zwsp-steg", cover: textCover, coverName: "zwsp-cover.txt", mime: "text/plain", extractArgs: ["Auto"]},
        "SNOW Extract": {id: "snow", cover: textCover, coverName: "snow-cover.txt", mime: "text/plain", extractArgs: ["", false]},
        "PDFStego Extract": {id: "pdfstego", cover: pdfStegoCover, coverName: "pdfstego-cover.pdf", mime: "application/pdf", extractArgs: [""]},
        "StegCloak Extract": {id: "stegcloak", cover: cloakCover, coverName: "stegcloak-cover.txt", mime: "text/plain", extractArgs: [""]},
        "pdf_hide Extract": {id: "pdf-hide", cover: pdfHideCover, coverName: "pdf-hide-cover.pdf", mime: "application/pdf", extractArgs: ["hide-key", "4", 0.1, false, false]},
        "Gifshuffle Extract": {id: "gifshuffle", cover: gifCover, coverName: "gifshuffle-cover.gif", mime: "image/gif", extractArgs: ["", false, false]},
        "StegoShare Extract": {id: "stegoshare", cover: sharePng, coverName: "stegoshare-cover.png", mime: "image/png", extractArgs: [""]},
        "wbStego4open Extract": {id: "wbstego4open", cover: bmp160, coverName: "wbstego-cover.bmp", mime: "image/bmp", extractArgs: ["BMP"]},
        "StegFS Extract": {id: "stegfs", cover: stegfsVolume, coverName: "stegfs-cover.img", mime: "application/octet-stream", extractArgs: ["/note.txt", "stegfs-pass"]},
        "DeepSound Extract": {id: "deepsound", cover: wav16, coverName: "deepsound-cover.wav", mime: "audio/wav", extractArgs: ["deepsound-pass", ""]},
        "OpenPuff Extract": {id: "openpuff", cover: openpuffPng, coverName: "openpuff-cover.png", mime: "image/png", extractArgs: ["OpenPuff-Alpha-71", "", "", "Medium", "4.01", "Auto"]},
        "Outguess Rebirth Extract": {id: "outguess-rebirth", cover: jpegCover, coverName: "outguess-rebirth-cover.jpg", mime: "image/jpeg", extractArgs: ["ogr-pass"]}
    };
    const names = Object.keys(hideOps);
    for (const name of names) {
        if (!recipes[name]) throw new Error(`browser-test: no Hide cover recipe for ${JSON.stringify(name)}`);
    }
    for (const name of Object.keys(recipes)) {
        if (!names.includes(name)) throw new Error(`browser-test: recipe ${JSON.stringify(name)} has no Hide body`);
    }
    return names.map(name => {
        const recipe = recipes[name];
        const payload = Buffer.from(`stego hide ok: ${recipe.id}`, "utf8");
        const extractArgs = typeof recipe.extractArgs === "function"
            ? recipe.extractArgs(payload)
            : recipe.extractArgs;
        return {...recipe, op: name, payload, extractArgs};
    });
}

export async function testHideRoundTrip(page, hideCase, meta) {
    const payloadText = hideCase.payload.toString("utf8");
    const tag = `hide:${hideCase.id}`;
    const title = `Result · ${tag}`;
    // OpenPuff reads covers from carrier rows (the Hide result is a CFOP chain, wired into
    // the Extract node's first carrier row); every other tool uses the cover port.
    const isOpenPuff = hideCase.op === "OpenPuff Extract";
    const puffRows = () => [{id: 1, fileName: "", fileSize: 0, fileMime: "", fileData: "", fileAttached: false}];
    const hideNode = {
        id: 3,
        type: "op",
        x: 420,
        y: 120,
        op: hideCase.op,
        values: hideValues(meta, hideCase.op, hideCase.extractArgs, "Hide")
    };
    const extractNode = {
        id: 4,
        type: "op",
        x: 780,
        y: 120,
        op: hideCase.op,
        values: hideValues(meta, hideCase.op, hideCase.extractArgs, "Extract")
    };
    if (isOpenPuff) {
        hideNode.openpuffRows = puffRows();
        extractNode.openpuffRows = puffRows();
    }
    const graph = {
        app: "CipherFlow",
        version: 1,
        nodes: [
            {
                id: 1,
                type: "file",
                x: 40,
                y: 60,
                title: `Cover · ${tag}`,
                fileName: hideCase.coverName,
                fileSize: hideCase.cover.length,
                fileData: hideCase.cover.toString("base64"),
                mime: hideCase.mime
            },
            {
                id: 2,
                type: "input",
                x: 40,
                y: 240,
                title: `Payload · ${tag}`,
                text: payloadText,
                encoding: "utf8"
            },
            hideNode,
            extractNode,
            {
                id: 5,
                type: "input",
                x: 1140,
                y: 120,
                title,
                text: "",
                encoding: "utf8"
            }
        ],
        edges: isOpenPuff ? [
            {id: "e1", from: 1, to: 3, toPort: "cp:1"},
            {id: "e2", from: 2, to: 3, toPort: "main"},
            {id: "e3", from: 3, to: 4, toPort: "cp:1"},
            {id: "e4", from: 4, to: 5, toPort: "main"}
        ] : [
            {id: "e1", from: 1, to: 3, toPort: "cover"},
            {id: "e2", from: 2, to: 3, toPort: "main"},
            {id: "e3", from: 3, to: 4, toPort: "main"},
            {id: "e4", from: 4, to: 5, toPort: "main"}
        ],
        functions: [],
        autoRun: false
    };

    await page.setInputFiles("#openFileInput", {
        name: `${tag}.json`,
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(graph))
    });

    try {
        await page.waitForFunction(expected => [...document.querySelectorAll("[data-node-title]")]
            .some(node => node.textContent === expected), title, {timeout: 30_000});
        const fullToggle = page.locator('.node[data-id="5"] [data-action="preview-full"]');
        if (await fullToggle.count() && (await fullToggle.getAttribute("aria-pressed")) !== "true") {
            await fullToggle.click();
        }
        await page.waitForFunction(expected => {
            const preview = document.querySelector('.node[data-id="5"] .preview pre');
            return Boolean(preview) && preview.textContent === expected;
        }, payloadText, {timeout: RUN_TIMEOUT});
    } catch (err) {
        throw new Error(`${tag} (${hideCase.op}) Hide → Extract round-trip failed.\n${await diagnostics(page)}`);
    }
    const preview = await page.locator('.node[data-id="5"] .preview pre').textContent();
    if (preview !== payloadText) {
        throw new Error(`${tag}: result preview differs from the payload\n${JSON.stringify(preview)}`);
    }
    const status = (await page.locator("#runStatusText").textContent()).trim();
    if (!status.startsWith("Ran 5 nodes")) {
        throw new Error(`${tag}: run status ${JSON.stringify(status)}`);
    }
    return `${hideCase.op} · ${hideCase.coverName} (${hideCase.cover.length} bytes)`;
}

async function testSimpleHide(context, base, advancedPage, cover, payloadText) {
    const simple = await context.newPage();
    const errors = [];
    simple.on("pageerror", err => errors.push(String(err)));
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cipherflow-simple-hide-"));
    try {
        await simple.goto(base + "/", {waitUntil: "domcontentloaded"});
        await simple.waitForFunction(() => window.__simpleReady === true, null, {timeout: BOOT_TIMEOUT});
        await simple.locator('[data-direction="encode"]').click();
        await simple.waitForSelector("#encodePanel:not([hidden])");
        await simple.locator("#simpleText").fill(payloadText);
        await simple.locator("#encoderSearch").fill("QuickStego");
        await simple.waitForSelector('button[data-encode-name="QuickStego Extract"]');
        const rowText = await simple.locator('button[data-encode-name="QuickStego Extract"]').textContent();
        if (!/needs cover carrier/.test(rowText || "")) {
            throw new Error(`the QuickStego row has no cover hint: ${JSON.stringify(rowText)}`);
        }
        await simple.locator('button[data-encode-name="QuickStego Extract"]').click();
        await simple.waitForSelector("#encoderConfig:not([hidden])");
        if (!(await simple.locator("#encodeCoverRow").isVisible())) {
            throw new Error("the cover row is hidden for a stego hider");
        }
        await simple.locator('#encoderConfig button[type="submit"]').click();
        await simple.waitForSelector("#encodeCoverError:not([hidden])", {timeout: 5_000});
        const noCover = (await simple.locator("#encodeCoverError").textContent()).trim();
        if (!/attach a cover carrier/.test(noCover)) {
            throw new Error(`unexpected no-cover error: ${JSON.stringify(noCover)}`);
        }
        await simple.setInputFiles("#encodeCoverInput", {
            name: "quickstego-cover.bmp",
            mimeType: "image/bmp",
            buffer: cover
        });
        await simple.waitForFunction(() => (document.querySelector("#encodeCoverName")?.textContent || "")
            .includes("quickstego-cover.bmp"), null, {timeout: 10_000});
        await simple.locator('#encoderConfig button[type="submit"]').click();
        await simple.waitForSelector("#downloadAnswer:not([disabled])", {timeout: RUN_TIMEOUT});
        const [download] = await Promise.all([
            simple.waitForEvent("download"),
            simple.locator("#downloadAnswer").click()
        ]);
        const suggested = download.suggestedFilename();
        if (suggested !== "quickstego-cover-QuickStego.bmp") {
            throw new Error(`Simple Encode download is named ${JSON.stringify(suggested)}`);
        }
        const saved = path.join(tempDir, suggested);
        await download.saveAs(saved);
        const carrier = fs.readFileSync(saved);
        if (carrier.slice(0, 2).toString("latin1") !== "BM" || carrier.equals(cover)) {
            throw new Error("the downloaded carrier is not a hidden copy of the BMP cover");
        }
        const fixture = {
            id: "simple-hide",
            operation: "QuickStego Extract",
            values: [],
            carrier: "simple-hide.bmp",
            payload: "simple-hide.payload.txt",
            mime: "image/bmp"
        };
        await testFixture(advancedPage, fixture, carrier, Buffer.from(payloadText, "utf8"));
        if (errors.length) throw new Error(`Simple page errors: ${errors.join(" | ")}`);
        return `Hide with QuickStego → download ${suggested} (${carrier.length} bytes), extracted back in the Advanced node editor`;
    } catch (err) {
        throw new Error(`Simple Encode hide flow failed.\n${err.message || err}`);
    } finally {
        await simple.close().catch(() => {});
        fs.rmSync(tempDir, {recursive: true, force: true});
    }
}

function findCachedChromium() {
    const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), ".cache", "ms-playwright");
    let entries;
    try {
        entries = fs.readdirSync(cache);
    } catch {
        return null;
    }
    const candidates = [];
    for (const entry of entries) {
        if (/^chromium-\d+$/.test(entry)) {
            const rank = Number(entry.split("-")[1]);
            candidates.push({rank, file: path.join(cache, entry, "chrome-linux", "chrome")});
            candidates.push({rank, file: path.join(cache, entry, "chrome-linux64", "chrome")});
        }
        if (/^chromium_headless_shell-\d+$/.test(entry)) {
            const rank = Number(entry.split("-")[1]);
            candidates.push({rank, file: path.join(cache, entry, "chrome-headless-shell-linux64", "chrome-headless-shell")});
        }
    }
    const found = candidates.filter(item => fs.existsSync(item.file)).sort((a, b) => b.rank - a.rank);
    return found.length ? found[0].file : null;
}

async function launchBrowser(selected) {
    try {
        return await selected.type.launch({headless: true});
    } catch (err) {
        // A Playwright update can expect a newer build than the cached one; try the newest
        // cached Chromium before giving up.
        if (selected.name !== "chromium") throw err;
        const executablePath = findCachedChromium();
        if (!executablePath) throw err;
        return await selected.type.launch({headless: true, executablePath});
    }
}

async function diagnostics(page) {
    const status = await page.locator("#runStatusText").textContent().catch(() => "");
    const errors = await page.locator("[data-node-error]").evaluateAll(nodes =>
        nodes.filter(node => node.offsetParent !== null && node.textContent.trim())
            .map(node => node.textContent.trim())
    ).catch(() => []);
    const nodes = await page.locator(".node").evaluateAll(items => items.map(node => ({
        id: node.dataset.id,
        title: node.querySelector("[data-node-title]")?.textContent || "",
        preview: node.querySelector(".preview pre")?.textContent ?? null,
        bytes: node.querySelector(".preview-head .bytes")?.textContent || ""
    }))).catch(() => []);
    return `status: ${status || "(none)"}; nodes: ${JSON.stringify(nodes)}${errors.length ? `\nerrors: ${errors.join(" | ")}` : ""}`;
}

export async function testFixture(page, fixture, carrier = null, payload = null) {
    carrier = carrier || fs.readFileSync(fixturePath(fixture, "carrier"));
    payload = payload || fs.readFileSync(fixturePath(fixture, "payload"));
    const payloadText = fixture.binary ? null : payload.toString("utf8");
    // A .bin payload (such as OpenPuff's binary embedded files) is shown as hex bytes by
    // the result node, and a CRLF text payload loses its CRs in the preview element, so
    // both are compared byte-for-byte through the Hex preview.
    const preview = fixture.preview ||
        (!fixture.binary && typeof fixture.payload === "string" &&
            (/\.bin$/i.test(fixture.payload) || (payloadText !== null && payloadText.includes("\r"))) ? "hex" : "");
    const graph = makeGraph(fixture, carrier);
    const title = `Result · ${fixture.id}`;

    await page.setInputFiles("#openFileInput", {
        name: `${fixture.id}.json`,
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(graph))
    });

    try {
        await page.waitForFunction(expected => [...document.querySelectorAll("[data-node-title]")]
            .some(node => node.textContent === expected), title, {timeout: 30_000});
        if (preview === "hex") {
            await page.locator('.node[data-id="3"] [data-action="preview-full"]').click();
            await page.locator('.node[data-id="3"] [data-action="preview-mode"][data-mode="hex"]').click();
            const expectedHex = [...payload].map(b => b.toString(16).padStart(2, "0")).join(" ");
            await page.waitForFunction(expected => {
                const preview = document.querySelector('.node[data-id="3"] .preview pre');
                return Boolean(preview) && preview.textContent === expected;
            }, expectedHex, {timeout: RUN_TIMEOUT});
        } else if (fixture.binary) {
            await page.waitForFunction(() => {
                const image = document.querySelector('.node[data-id="3"] .preview-img');
                return Boolean(image) && image.complete && image.naturalWidth > 0;
            }, null, {timeout: RUN_TIMEOUT});
        } else {
            // Text previews are cut off at a fixed character count until "Full" is pressed,
            // so the long carriers (StegX Delta-Sec's 4,320-byte big.txt) need the whole output.
            const fullToggle = page.locator('.node[data-id="3"] [data-action="preview-full"]');
            if (await fullToggle.count() && (await fullToggle.getAttribute("aria-pressed")) !== "true") {
                await fullToggle.click();
            }
            await page.waitForFunction(expected => {
                const preview = document.querySelector('.node[data-id="3"] .preview pre');
                return Boolean(preview) && preview.textContent === expected;
            }, payloadText, {timeout: RUN_TIMEOUT});
        }
    } catch (err) {
        throw new Error(`${fixture.id} did not decode.\n${await diagnostics(page)}`);
    }

    if (preview === "hex") {
        const expectedHex = [...payload].map(b => b.toString(16).padStart(2, "0")).join(" ");
        const actual = await page.locator('.node[data-id="3"] .preview pre').textContent();
        if (actual !== expectedHex) {
            throw new Error(`${fixture.id}: revealed bytes differ from ${fixture.payload}`);
        }
    } else if (fixture.binary) {
        const src = await page.locator('.node[data-id="3"] .preview-img').getAttribute("src");
        const actual = Buffer.from(String(src || "").split(",")[1] || "", "base64");
        if (!actual.equals(payload)) {
            throw new Error(`${fixture.id}: revealed image bytes differ from ${fixture.payload}`);
        }
    } else {
        const actual = await page.locator('.node[data-id="3"] .preview pre').textContent();
        if (actual !== payloadText) {
            throw new Error(`${fixture.id}: preview differs from ${fixture.payload}\n${JSON.stringify(actual)}`);
        }
    }
    const attached = (await page.locator('.node[data-id="1"] .file-name').textContent()).trim();
    if (attached !== fixture.carrier) {
        throw new Error(`${fixture.id}: File node shows ${JSON.stringify(attached)}, expected ${fixture.carrier}`);
    }
    const bytes = (await page.locator('.node[data-id="3"] .preview-head .bytes').textContent()).trim();
    // Match the node's formatBytes: one decimal below 10 KB, whole KB up to 1 MB.
    const byteLabel = payload.length < 1024
        ? `${payload.length} byte${payload.length === 1 ? "" : "s"}`
        : payload.length < 1024 * 1024
            ? `${(payload.length / 1024).toFixed(payload.length < 10240 ? 1 : 0)} KB`
            : `${(payload.length / 1024 / 1024).toFixed(1)} MB`;
    if (!bytes.includes(byteLabel)) {
        throw new Error(`${fixture.id}: result reports ${JSON.stringify(bytes)} for ${payload.length} bytes`);
    }
    const status = (await page.locator("#runStatusText").textContent()).trim();
    if (!status.startsWith("Ran 3 nodes")) {
        throw new Error(`${fixture.id}: run status ${JSON.stringify(status)}`);
    }
    if (preview === "hex") return `${payload.length} bytes hex`;
    return fixture.binary
        ? `${payload.length} bytes image`
        : `${payloadText.length} characters / ${payload.length} bytes`;
}

async function testRejection(page, {id, operation = "HStego Extract", carrier, bytes, values, expected, mime, version = "HStego 0.6.1"}) {
    const fixture = {
        id,
        operation,
        values,
        carrier,
        mime: mime || "application/octet-stream"
    };
    const graph = makeGraph(fixture, bytes);
    await page.setInputFiles("#openFileInput", {
        name: `${fixture.id}.json`,
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(graph))
    });
    await page.waitForFunction(expectedTitle => [...document.querySelectorAll("[data-node-title]")]
        .some(node => node.textContent === expectedTitle), `Result · ${fixture.id}`, {timeout: 30_000});
    try {
        await page.waitForFunction(({expectedText, expectedVersion}) => {
            const errors = [...document.querySelectorAll("[data-node-error]")];
            return errors.some(node => node.textContent.includes(expectedText) &&
                (!expectedVersion || node.textContent.includes(expectedVersion)));
        }, {expectedText: expected, expectedVersion: version}, {timeout: RUN_TIMEOUT});
    } catch (err) {
        throw new Error(`${fixture.id} did not reject the carrier with ${JSON.stringify(expected)}.\n${await diagnostics(page)}`);
    }
}

async function main() {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
    const fixtures = Array.isArray(manifest.fixtures) ? manifest.fixtures : [];
    if (!fixtures.length) throw new Error("No fixtures in dev/stego/fixtures/manifest.json");
    const meta = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/meta.json"), "utf8"));
    const hideCases = await buildHideCases();
    const simpleCover = hideCases.find(item => item.op === "QuickStego Extract").cover;
    const simplePayload = "simple hide step 22 ok";

    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    let server;
    let browser;
    let failures = 0;
    let passed = 0;
    const pageErrors = [];
    const consoleErrors = [];

    try {
        server = await startServer(port);
        const selected = selectedBrowser();
        try {
            browser = await launchBrowser(selected);
        } catch (err) {
            throw new Error(`Could not launch ${selected.name}. Run "npx playwright install ${selected.name}" first.\n${err.message}`);
        }
        const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
        await context.addInitScript(() => {
            try { localStorage.setItem("cipherflow.tour.v1", "done"); } catch { /* storage disabled */ }
        });
        const page = await context.newPage();
        page.on("pageerror", err => pageErrors.push(String(err)));
        page.on("console", message => {
            if (message.type() === "error") consoleErrors.push(message.text());
        });

        await page.goto(`${base}/Advanced/index.html`, {waitUntil: "domcontentloaded"});
        await page.waitForFunction(() => {
            const run = document.querySelector("#runBtn");
            return Boolean(window.__bootApp) && Boolean(run) && !run.disabled &&
                !document.querySelector("#boot");
        }, null, {timeout: BOOT_TIMEOUT});

        console.log(`CipherFlow stego browser test · ${selected.name} ${browser.version()}`);
        for (const fixture of fixtures) {
            if (fixture.expectedError) {
                try {
                    await testRejection(page, {
                        id: fixture.id,
                        operation: fixture.operation,
                        carrier: fixture.carrier,
                        bytes: fs.readFileSync(fixturePath(fixture, "carrier")),
                        values: fixture.values,
                        expected: fixture.expectedError,
                        mime: fixture.mime,
                        version: "wbStego4open"
                    });
                    passed++;
                    console.log(`ok    ${fixture.id} · ${fixture.operation} · rejected: ${fixture.expectedError}`);
                } catch (err) {
                    failures++;
                    console.error(`FAIL  ${fixture.id} · ${fixture.operation}\n      ${String(err.message || err).replace(/\n/g, "\n      ")}`);
                }
                continue;
            }
            const started = Date.now();
            let ui = null;
            if (fixture.operation === "HStego Extract") {
                ui = await page.evaluateHandle(() => {
                    const state = {ticks: 0, start: performance.now(), timer: null};
                    state.timer = setInterval(() => { state.ticks++; }, 25);
                    return state;
                });
            }
            try {
                const detail = await testFixture(page, fixture);
                let uiText = "";
                if (ui) {
                    const measured = await page.evaluate(state => {
                        clearInterval(state.timer);
                        return {ticks: state.ticks, elapsed: Math.round(performance.now() - state.start)};
                    }, ui);
                    if (measured.ticks < 2) {
                        throw new Error(`${fixture.id}: the main thread served only ${measured.ticks} tick(s) during extraction`);
                    }
                    uiText = ` · ${measured.ticks} UI ticks / ${measured.elapsed} ms`;
                }
                passed++;
                console.log(`ok    ${fixture.id} · ${fixture.operation} · ${detail}${uiText} · ${Date.now() - started} ms`);
            } catch (err) {
                if (ui) await page.evaluate(state => clearInterval(state.timer), ui).catch(() => {});
                failures++;
                console.error(`FAIL  ${fixture.id} · ${fixture.operation}\n      ${String(err.message || err).replace(/\n/g, "\n      ")}`);
            }
        }
        const pngCarrier = fs.readFileSync(path.join(FIXTURES, "hstego-phase3/gray-text.png"));
        const rejections = [
            {
                id: "hstego-bigtiff",
                carrier: "hstego-bigtiff.tif",
                bytes: Buffer.from([
                    0x49, 0x49, 0x2b, 0x00, 0x08, 0, 0, 0,
                    0, 0, 0, 0, 0, 0, 0, 0
                ]),
                values: ["Auto", ""],
                expected: "BigTIFF",
                mime: "image/tiff"
            },
            {
                id: "hstego-truncated-tiff",
                carrier: "hstego-truncated.tif",
                bytes: Buffer.from([0x49, 0x49, 0x2a, 0x00]),
                values: ["Auto", ""],
                expected: "truncated",
                mime: "image/tiff"
            },
            {
                id: "hstego-wrong-password",
                carrier: "hstego-gray.png",
                bytes: pngCarrier,
                values: ["Auto", "phase3-wrong-password"],
                expected: "authentication failed",
                mime: "image/png"
            },
            {
                id: "hstego-truncated",
                carrier: "hstego-truncated.png",
                bytes: pngCarrier.subarray(0, 100),
                values: ["Auto", "phase3-password"],
                expected: "truncated",
                mime: "image/png"
            }
        ];
        for (const rejection of rejections) {
            try {
                await testRejection(page, rejection);
                passed++;
                console.log(`ok    ${rejection.id} · HStego Extract · rejected: ${rejection.expected}`);
            } catch (err) {
                failures++;
                console.error(`FAIL  ${rejection.id} · HStego Extract\n      ${String(err.message || err).replace(/\n/g, "\n      ")}`);
            }
        }
        for (const hideCase of hideCases) {
            const started = Date.now();
            try {
                const detail = await testHideRoundTrip(page, hideCase, meta);
                passed++;
                console.log(`ok    hide:${hideCase.id} · ${detail} · ${Date.now() - started} ms`);
            } catch (err) {
                failures++;
                console.error(`FAIL  hide:${hideCase.id} · ${hideCase.op}\n      ${String(err.message || err).replace(/\n/g, "\n      ")}`);
            }
        }
        try {
            const detail = await testSimpleHide(context, base, page, simpleCover, simplePayload);
            passed++;
            console.log(`ok    simple-encode-hide · ${detail}`);
        } catch (err) {
            failures++;
            console.error(`FAIL  simple-encode-hide\n      ${String(err.message || err).replace(/\n/g, "\n      ")}`);
        }
    } finally {
        if (browser) await browser.close().catch(() => {});
        stopServer(server);
    }

    if (pageErrors.length) {
        failures += pageErrors.length;
        console.error(`FAIL  ${pageErrors.length} page error(s):\n      ${pageErrors.join("\n      ")}`);
    }
    if (consoleErrors.length) {
        console.warn(`warn  ${consoleErrors.length} console error(s):\n      ${consoleErrors.join("\n      ")}`);
    }
    if (failures) {
        console.error(`\n${failures} browser check(s) failed`);
        process.exit(1);
    }
    console.log(`\nall ${passed} browser checks passed`);
}

const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (IS_MAIN) {
    main().catch(err => {
        console.error(`FAIL  ${err.message || err}`);
        process.exit(1);
    });
}
