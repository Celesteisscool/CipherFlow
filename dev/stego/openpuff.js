/* CipherFlow OpenPuff extraction runtime ----------------------------------------
 * Import-free plain script, concatenated into the generated CipherFlowStego worker
 * module after openpuff-crypto.js. It reconstructs the 4.01 and 4.00 carrier rules
 * recovered from the vendor fixtures (see plans/2026-12-22-openpuff-node.md, Step 3):
 *
 *   - 8-bit non-interlaced RGB/RGBA PNG carriers only; alpha is ignored; walk rows,
 *     pixels, channels R,G,B, select samples with 8 <= v <= 247 and read v & 1;
 *   - SKEIN512-whitened 13-to-6-bit table sharing the custom CRC polynomial
 *     0x02608EDB; data bits on residue 0, decoy bits on residue 1, filler elsewhere;
 *   - 4.01 has no IV prefix and a raw deterministic per-carrier IV; 4.00 reserves
 *     2984 bits and carries a 256-byte encrypted IV at the start of the stream;
 *   - one key chain shared by data and decoy: descramble with Password C and Multi
 *     decrypt with Passwords A and B;
 *   - 10-byte little-endian embedded file header (u16 name length, u32 content
 *     length, u32 custom CRC), content CRC checked before returning a File.
 *
 * The node editor packs its ordered carrier rows into the CFOP envelope with
 * packOpenPuffCarriers in dev/app.js (Step 6); unpackCarriers below is the matching
 * reader. Keep the two headers in sync: "CFOP", u16LE version 1, u16LE carrier count,
 * u32LE reserved 0, then for each carrier u32LE length followed by its bytes.
 */
var CF_OPENPUFF = (function () {
    "use strict";

    var MAX_CARRIERS = 16;
    var MAX_CARRIER_BYTES = 256 * 1024 * 1024;
    var MAX_FILE_BYTES = 256 * 1024 * 1024;
    // Local safety cap for inflated PNG data. A compressed image may declare
    // enormous dimensions; reject it before inflating or allocating pixels.
    var MAX_PIXEL_BYTES = 1024 * 1024 * 1024;
    var BIT_LEVELS = ["Minimum", "Very Low", "Low", "Medium", "High", "Very High", "Maximum"];
    var VERSIONS = ["Auto", "4.01", "4.00"];
    var MODES = ["Auto", "Data only", "Decoy only"];
    var DIVISORS = {"Minimum": 8, "Very Low": 7, "Low": 6, "Medium": 5, "High": 4, "Very High": 3, "Maximum": 2};
    var BASE_KEY = 0x502239C3;
    var CRC_POLY = 0x02608EDB;
    var GENERIC_DETAIL = "no embedded file matched the selected version, mode, passwords, carrier order and bit selection level (or the carriers are damaged).";

    // The 20 six-position CRC-bit rows used to assemble each whitened 6-bit value.
    // Corrected against the 4.01 binary table at VA 0x45a5bc; shared by 4.01 and 4.00.
    var ASSEMBLY = [
        [0, 2, 13, 17, 19, 27], [0, 4, 11, 16, 18, 28], [0, 4, 12, 18, 26, 28], [0, 7, 11, 12, 14, 16],
        [1, 4, 11, 15, 26, 27], [1, 4, 11, 15, 26, 30], [1, 4, 11, 15, 27, 30], [1, 4, 11, 26, 27, 30],
        [1, 12, 16, 18, 26, 31], [2, 3, 10, 12, 27, 31], [2, 8, 10, 12, 27, 31], [2, 13, 16, 17, 27, 30],
        [3, 10, 12, 17, 27, 31], [4, 11, 15, 18, 26, 27], [4, 11, 15, 26, 27, 30], [8, 10, 14, 15, 23, 26],
        [8, 12, 20, 22, 24, 31], [10, 14, 15, 23, 26, 29], [11, 15, 18, 26, 27, 29], [11, 17, 19, 27, 28, 30]
    ];

    // Fixed 16x16 Multi IV constants used only to decrypt the 4.00 carrier IV.
    var FIXED_IVS = hexBytes(
        "cda011e58382e5b284639ec64954ddd7" +
        "2ff48b6658f74b661910f20586510764" +
        "0e81a10719d19e9651c75af3ca724a43" +
        "75d357c7629726b407853ff499f48871" +
        "a78766d767c48774dc851fc2f8a274c4" +
        "98747be0b10049c0ce46a834eed04746" +
        "85e78bd1baa198048fe2101659a32c76" +
        "cd64904694d50a8500564a961af216e2" +
        "a6d1fe45e0d665101842b297e16652e2" +
        "2da3b3643ec34f5269c746819462b575" +
        "d830ee85d021bd24e1443cc473770ad2" +
        "3ac063d1a122589013369df0980607f1" +
        "1c4355f5f6f721d0402709252f71d231" +
        "a5226ac6914766c3e725c62617e17af3" +
        "d7d5c006a921f6147e1464831c15ab32" +
        "c066b823c0f6df62a7c7603788d1ef95"
    );

    function failOpenPuff(detail) {
        throw new Error("OpenPuff: " + detail);
    }

    function failFatal(detail) {
        var err = new Error("OpenPuff: " + detail);
        err.cfOpenpuffFatal = true;
        throw err;
    }

    function hexBytes(hex) {
        var out = new Uint8Array(hex.length / 2);
        for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
        return out;
    }

    function readLE16(bytes, offset) {
        return bytes[offset] | (bytes[offset + 1] << 8);
    }

    function writeLE16(out, offset, value) {
        out[offset] = value & 0xff;
        out[offset + 1] = (value >>> 8) & 0xff;
    }

    function readLE32(bytes, offset) {
        return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
    }

    function writeLE32(out, offset, value) {
        out[offset] = value & 0xff;
        out[offset + 1] = (value >>> 8) & 0xff;
        out[offset + 2] = (value >>> 16) & 0xff;
        out[offset + 3] = (value >>> 24) & 0xff;
    }

    function readBE32(bytes, offset) {
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    }

    function toUint8(value, label) {
        if (value instanceof Uint8Array) return value;
        if (value instanceof ArrayBuffer) return new Uint8Array(value);
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(value)) {
            return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        }
        if (value && value.buffer instanceof ArrayBuffer) {
            return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength || value.buffer.byteLength);
        }
        failOpenPuff(label + " must be a binary PNG or ZIP stream.");
    }

    function concatBytes(parts) {
        var total = 0;
        for (var i = 0; i < parts.length; i++) total += parts[i].length;
        var out = new Uint8Array(total);
        var at = 0;
        for (i = 0; i < parts.length; i++) {
            out.set(parts[i], at);
            at += parts[i].length;
        }
        return out;
    }

    /* ------------------------------------------------------- CFOP carrier envelope
     * Keep in sync with packOpenPuffCarriers in dev/app.js (Step 6).
     */
    function packCarriers(carriers) {
        if (!Array.isArray(carriers)) failOpenPuff("carriers must be an ordered array.");
        var count = carriers.length;
        if (count < 1) failOpenPuff("no carriers were supplied.");
        if (count > MAX_CARRIERS) failOpenPuff("too many carriers (" + count + "); the limit is " + MAX_CARRIERS + ".");
        var parts = [];
        var total = 12;
        for (var i = 0; i < count; i++) {
            var bytes = toUint8(carriers[i], "Carrier " + (i + 1));
            if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff("Carrier " + (i + 1) + " is larger than 256 MB.");
            total += 4 + bytes.length;
            parts.push(bytes);
        }
        var out;
        try {
            out = new Uint8Array(total);
        } catch (err) {
            failOpenPuff("CFOP carrier envelope is too large to build.");
        }
        out[0] = 0x43;
        out[1] = 0x46;
        out[2] = 0x4f;
        out[3] = 0x50;
        writeLE16(out, 4, 1);
        writeLE16(out, 6, count);
        writeLE32(out, 8, 0);
        var at = 12;
        for (i = 0; i < count; i++) {
            writeLE32(out, at, parts[i].length);
            at += 4;
            out.set(parts[i], at);
            at += parts[i].length;
        }
        return out;
    }

    function unpackCarriers(input) {
        var bytes = toUint8(input, "CFOP carrier envelope");
        if (bytes.length < 12) failOpenPuff("CFOP carrier envelope is truncated (missing 12-byte header).");
        if (bytes[0] !== 0x43 || bytes[1] !== 0x46 || bytes[2] !== 0x4f || bytes[3] !== 0x50) {
            failOpenPuff("CFOP carrier envelope has bad magic.");
        }
        var version = readLE16(bytes, 4);
        if (version !== 1) failOpenPuff("unsupported CFOP carrier envelope version " + version + ".");
        var count = readLE16(bytes, 6);
        if (count < 1 || count > MAX_CARRIERS) {
            failOpenPuff("CFOP carrier envelope has invalid carrier count " + count + " (must be 1-" + MAX_CARRIERS + ").");
        }
        if (readLE32(bytes, 8) !== 0) failOpenPuff("CFOP carrier envelope reserved field is not zero.");
        var carriers = [];
        var at = 12;
        for (var i = 0; i < count; i++) {
            if (at + 4 > bytes.length) {
                failOpenPuff("CFOP carrier envelope is truncated at carrier " + (i + 1) + " length.");
            }
            var length = readLE32(bytes, at);
            at += 4;
            if (length > MAX_CARRIER_BYTES) {
                failOpenPuff("CFOP carrier envelope carrier " + (i + 1) + " is larger than 256 MB.");
            }
            if (at + length > bytes.length) {
                failOpenPuff("CFOP carrier envelope is truncated in carrier " + (i + 1) + " data.");
            }
            carriers.push(bytes.subarray(at, at + length));
            at += length;
        }
        if (at !== bytes.length) {
            failOpenPuff("CFOP carrier envelope has " + (bytes.length - at) + " trailing bytes.");
        }
        return carriers;
    }

    /* --------------------------------------------------------- argument validation
     * Passwords are passed to the WASM bridge as validated ASCII strings; its C
     * glue copies each one into a 32-byte zero-filled buffer, which is OpenPuff's
     * exact zero-padded password representation. No hide-time Hamming check here.
     */
    function checkPassword(value, label, required) {
        var text = value == null ? "" : value;
        if (typeof text !== "string") failOpenPuff("Password " + label + " must be a string.");
        if (text === "") {
            if (required) failOpenPuff("Password " + label + " is required.");
            return "";
        }
        if (text.length < 8 || text.length > 32) {
            failOpenPuff("Password " + label + " must be 8 to 32 characters long.");
        }
        for (var i = 0; i < text.length; i++) {
            var code = text.charCodeAt(i);
            if (code === 0) failOpenPuff("Password " + label + " must not contain a NUL character.");
            if (code < 0x20 || code > 0x7e) {
                failOpenPuff("Password " + label + " must use printable ASCII characters (0x20-0x7E) only.");
            }
        }
        return text;
    }

    function validateOptions(options) {
        var opts = options && typeof options === "object" ? options : {};
        var pwdA = checkPassword(opts.passwordA, "A", true);
        var pwdB = checkPassword(opts.passwordB, "B", false);
        var pwdC = checkPassword(opts.passwordC, "C", false);
        var bitLevel = opts.bitLevel == null ? "Medium" : opts.bitLevel;
        if (typeof bitLevel !== "string" || BIT_LEVELS.indexOf(bitLevel) < 0) {
            failOpenPuff("invalid bit selection \"" + String(bitLevel) + "\"; use one of: " + BIT_LEVELS.join(", ") + ".");
        }
        var version = opts.version == null ? "Auto" : opts.version;
        if (typeof version !== "string" || VERSIONS.indexOf(version) < 0) {
            failOpenPuff("invalid version \"" + String(version) + "\"; use one of: " + VERSIONS.join(", ") + ".");
        }
        var mode = opts.mode == null ? "Auto" : opts.mode;
        if (typeof mode !== "string" || MODES.indexOf(mode) < 0) {
            failOpenPuff("invalid mode \"" + String(mode) + "\"; use one of: " + MODES.join(", ") + ".");
        }
        return {
            pwdA: pwdA,
            pwdB: pwdB || pwdA,
            pwdC: pwdC || pwdA,
            bitLevel: bitLevel,
            version: version,
            mode: mode
        };
    }

    function chooseResults(dataFile, decoyFile, mode) {
        var selected = mode == null ? "Auto" : mode;
        if (typeof selected !== "string" || MODES.indexOf(selected) < 0) {
            failOpenPuff("invalid mode \"" + String(selected) + "\".");
        }
        if (selected === "Data only") return dataFile ? [dataFile] : null;
        if (selected === "Decoy only") return decoyFile ? [decoyFile] : null;
        if (dataFile && decoyFile) return [dataFile, decoyFile];
        if (dataFile) return [dataFile];
        if (decoyFile) return [decoyFile];
        return null;
    }

    /* ------------------------------------------------------------ PNG carrier decode
     * Parse chunks directly and inflate IDAT; no canvas or pngjs conversion.
     */
    function failPng(label, detail) {
        failFatal(label + ": " + detail);
    }

    function unsupportedPng(label, reason) {
        failPng(label, "unsupported PNG variant (" + reason + "); this extractor supports only 8-bit non-interlaced RGB or RGBA PNG carriers.");
    }

    async function inflateZlibLimited(bytes, maxBytes, label) {
        if (typeof DecompressionStream !== "function") {
            failOpenPuff(label + ": this browser cannot decompress PNG data (DecompressionStream is missing).");
        }
        var reader;
        try {
            reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
        } catch (err) {
            failPng(label, "malformed or truncated PNG (invalid IDAT stream).");
        }
        var chunks = [];
        var total = 0;
        var limitHit = false;
        try {
            for (;;) {
                var part = await reader.read();
                if (part.done) break;
                var chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
                total += chunk.length;
                if (total > maxBytes) {
                    limitHit = true;
                    try { await reader.cancel(); } catch (cancelErr) { /* stream already closed */ }
                    break;
                }
                chunks.push(chunk);
            }
        } catch (err) {
            failPng(label, "malformed or truncated PNG (invalid IDAT stream).");
        }
        if (limitHit) failPng(label, "malformed PNG (image data is larger than the dimensions require).");
        var out = new Uint8Array(total);
        var at = 0;
        for (var i = 0; i < chunks.length; i++) {
            out.set(chunks[i], at);
            at += chunks[i].length;
        }
        return out;
    }

    async function decodePng(bytes, label) {
        if (!CF_STEGO.isPngInput(bytes)) failPng(label, "this input is not a PNG.");
        var pos = 8;
        var ihdr = null;
        var idat = [];
        var sawIend = false;
        var firstChunk = true;
        while (pos < bytes.length) {
            if (pos + 12 > bytes.length) failPng(label, "malformed or truncated PNG (truncated chunk header).");
            var length = readBE32(bytes, pos);
            if (pos + 12 + length > bytes.length) failPng(label, "malformed or truncated PNG (chunk runs past the end).");
            var type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
            var dataStart = pos + 8;
            var dataEnd = dataStart + length;
            if (firstChunk) {
                firstChunk = false;
                if (type !== "IHDR" || length < 13) failPng(label, "malformed PNG (missing IHDR).");
            }
            if (type === "IHDR") {
                if (ihdr) failPng(label, "malformed PNG (duplicate IHDR).");
                if (length !== 13) failPng(label, "malformed PNG (bad IHDR length).");
                var width = readBE32(bytes, dataStart);
                var height = readBE32(bytes, dataStart + 4);
                var bitDepth = bytes[dataStart + 8];
                var colorType = bytes[dataStart + 9];
                var compression = bytes[dataStart + 10];
                var filter = bytes[dataStart + 11];
                var interlace = bytes[dataStart + 12];
                if (width === 0 || height === 0) failPng(label, "malformed PNG (zero image dimension).");
                if (bitDepth !== 8) unsupportedPng(label, bitDepth + "-bit samples");
                if (colorType !== 2 && colorType !== 6) {
                    var kind = colorType === 0 ? "grayscale" : colorType === 3 ? "palette" :
                        colorType === 4 ? "grayscale with alpha" : "colour type " + colorType;
                    unsupportedPng(label, kind);
                }
                if (compression !== 0) unsupportedPng(label, "compression method " + compression);
                if (filter !== 0) unsupportedPng(label, "filter method " + filter);
                if (interlace !== 0) unsupportedPng(label, "interlaced");
                var bpp = colorType === 6 ? 4 : 3;
                var stride = width * bpp;
                var rowSize = stride + 1;
                if (height > Math.floor(MAX_PIXEL_BYTES / rowSize)) {
                    failPng(label, "PNG pixel data exceeds the local 1 GiB decode limit.");
                }
                ihdr = {width: width, height: height, bpp: bpp, stride: stride, rowSize: rowSize};
            } else if (type === "IDAT") {
                if (!ihdr) failPng(label, "malformed PNG (IDAT before IHDR).");
                idat.push(bytes.subarray(dataStart, dataEnd));
            } else if (type === "IEND") {
                sawIend = true;
                break;
            }
            pos = dataEnd + 4;
        }
        if (!ihdr) failPng(label, "malformed or truncated PNG (missing IHDR).");
        if (!sawIend) failPng(label, "malformed or truncated PNG (missing IEND).");
        if (!idat.length) failPng(label, "malformed or truncated PNG (missing IDAT).");
        var expectedRaw = ihdr.height * ihdr.rowSize;
        var raw = await inflateZlibLimited(concatBytes(idat), expectedRaw, label);
        if (raw.length !== expectedRaw) failPng(label, "malformed or truncated PNG (image data has the wrong length).");
        var pixels = new Uint8Array(ihdr.height * ihdr.stride);
        for (var y = 0; y < ihdr.height; y++) {
            var rawRow = y * ihdr.rowSize;
            var ft = raw[rawRow];
            if (ft > 4) failPng(label, "malformed PNG (unknown scanline filter " + ft + ").");
            var src = rawRow + 1;
            var dst = y * ihdr.stride;
            var prev = dst - ihdr.stride;
            for (var x = 0; x < ihdr.stride; x++) {
                var a = x >= ihdr.bpp ? pixels[dst + x - ihdr.bpp] : 0;
                var b = y > 0 ? pixels[prev + x] : 0;
                var c = (y > 0 && x >= ihdr.bpp) ? pixels[prev + x - ihdr.bpp] : 0;
                var predictor;
                switch (ft) {
                    case 0: predictor = 0; break;
                    case 1: predictor = a; break;
                    case 2: predictor = b; break;
                    case 3: predictor = (a + b) >> 1; break;
                    default:
                        var p = a + b - c;
                        var pa = p > a ? p - a : a - p;
                        var pb = p > b ? p - b : b - p;
                        var pc = p > c ? p - c : c - p;
                        predictor = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
                        break;
                }
                pixels[dst + x] = (raw[src + x] + predictor) & 0xff;
            }
        }
        return {width: ihdr.width, height: ihdr.height, bpp: ihdr.bpp, stride: ihdr.stride, pixels: pixels};
    }

    function countSelected(png) {
        var count = 0;
        var pixels = png.pixels;
        var bpp = png.bpp;
        for (var i = 0; i < pixels.length; i += bpp) {
            for (var ch = 0; ch < 3; ch++) {
                var v = pixels[i + ch];
                if (v >= 8 && v <= 247) count++;
            }
        }
        return count;
    }

    /* ------------------------------------------------- whitening, framing, crypto */
    function whiteningTable(selectedCount, eng) {
        var seedText = String(selectedCount);
        while (seedText.length < 10) seedText = "0" + seedText;
        var rng = eng.newCsprng("SKEIN512", seedText, selectedCount >>> 0);
        var masks = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        var assigned = 0;
        while (assigned < 13) {
            var index = rng.nextDword() % 13;
            if (masks[index] === 0) {
                masks[index] = (1 << assigned) >>> 0;
                assigned++;
            }
        }
        var order = ASSEMBLY[rng.nextByte() % 20];
        var table = new Uint8Array(8192);
        for (var i = 0; i < 8192; i++) {
            var crc = 0xffffffff;
            for (var j = 0; j < 13; j++) {
                var bit = (i & masks[j]) !== 0 ? 1 : 0;
                if ((((crc >>> 31) & 1) ^ bit) === 1) crc = ((((crc ^ CRC_POLY) << 1) | 1)) >>> 0;
                else crc = (crc << 1) >>> 0;
            }
            var value = 0;
            for (var k = 0; k < 6; k++) if ((crc & (1 << order[k])) !== 0) value |= 1 << k;
            table[i] = value;
        }
        return table;
    }

    function unwhitenPng(png, selectedCount, eng) {
        var outBits = Math.floor(selectedCount / 13) * 6;
        var out = new Uint8Array(Math.ceil(outBits / 8));
        var table = whiteningTable(selectedCount, eng);
        var pixels = png.pixels;
        var bpp = png.bpp;
        var chunk = 0;
        var have = 0;
        var outPos = 0;
        for (var i = 0; i < pixels.length; i += bpp) {
            for (var ch = 0; ch < 3; ch++) {
                var v = pixels[i + ch];
                if (v < 8 || v > 247) continue;
                chunk = (chunk << 1) | (v & 1);
                have++;
                if (have === 13) {
                    var value = table[chunk];
                    for (var b = 5; b >= 0; b--) {
                        if ((value >>> b) & 1) out[outPos >> 3] |= 1 << (7 - (outPos & 7));
                        outPos++;
                    }
                    chunk = 0;
                    have = 0;
                }
            }
        }
        return {bytes: out, length: outBits};
    }

    function packBits(bytes, start, count) {
        var out = new Uint8Array(count / 8);
        for (var i = 0; i < count; i++) {
            var index = start + i;
            if ((bytes[index >> 3] >>> (7 - (index & 7))) & 1) out[i >> 3] |= 1 << (7 - (i & 7));
        }
        return out;
    }

    function extractStream(bytes, start, n, div, residue) {
        var out = new Uint8Array(n / 8);
        for (var i = 0; i < n; i++) {
            var index = start + i * div + residue;
            if ((bytes[index >> 3] >>> (7 - (index & 7))) & 1) out[i >> 3] |= 1 << (7 - (i & 7));
        }
        return out;
    }

    function weightedSum(iv) {
        var sum = 0;
        for (var i = 0; i < 256; i++) {
            var b = iv[i];
            if (i & 1) sum = (sum + (b << 8)) & 0xffff;
            else sum = (sum + b) & 0xffff;
        }
        return sum;
    }

    function padKey(key) {
        var text = String(key >>> 0);
        while (text.length < 10) text = "0" + text;
        return text;
    }

    function openpuffCrc(bytes) {
        var crc = 0xffffffff;
        for (var i = 0; i < bytes.length; i++) {
            var b = bytes[i];
            for (var k = 7; k >= 0; k--) {
                var bit = (b >> k) & 1;
                if ((((crc >>> 31) & 1) ^ bit) === 1) crc = ((((crc ^ CRC_POLY) << 1) | 1)) >>> 0;
                else crc = (crc << 1) >>> 0;
            }
        }
        return crc >>> 0;
    }

    function latin1Decode(bytes) {
        var out = "";
        for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    }

    // Parse one decrypted data or decoy stream. Returns a File when the header and
    // custom CRC validate, or null when the stream is not a valid embedded file.
    // An over-256 MB declared file is a specific error only when the stream is
    // actually long enough to contain it; otherwise it is just a failed stream.
    function parseEmbeddedStream(input) {
        var stream = toUint8(input, "Embedded stream");
        if (stream.length < 10) return null;
        var nameLength = readLE16(stream, 0);
        var contentLength = readLE32(stream, 2);
        var storedCrc = readLE32(stream, 6);
        if (contentLength > MAX_FILE_BYTES) {
            if (10 + nameLength + contentLength <= stream.length) {
                failFatal("recovered file is larger than 256 MB.");
            }
            return null;
        }
        var total = 10 + nameLength + contentLength;
        if (total > stream.length) return null;
        var nameBytes = stream.subarray(10, 10 + nameLength);
        var content = stream.subarray(10 + nameLength, total);
        if (openpuffCrc(content) !== storedCrc) return null;
        var name;
        try {
            name = new TextDecoder("utf-8", {fatal: true}).decode(nameBytes);
        } catch (err) {
            name = latin1Decode(nameBytes);
        }
        var files = CF_STEGO.toNamedFile(content, name, "openpuff-extracted.bin");
        return files[0];
    }

    async function tryVersion(version, carriers, pwd) {
        var div = DIVISORS[pwd.bitLevel];
        var dataParts = [];
        var decoyParts = [];
        var eng;
        try {
            eng = await CF_OPENPUFF_CRYPTO.create();
        } catch (err) {
            return null;
        }
        var prekey = 0;
        try {
            for (var ci = 0; ci < carriers.length; ci++) {
                var carrier = carriers[ci];
                var unwhBits = Math.floor(carrier.selectedCount / 13) * 6;
                var n, dataStart;
                if (version === "4.01") {
                    n = Math.floor(unwhBits / div) & ~0x7f;
                    if (n <= 0 || (n - 1) * div + 2 > unwhBits) return null;
                    dataStart = 0;
                } else {
                    if (unwhBits < 2984) return null;
                    n = Math.floor((unwhBits - 2984) / div) & ~0x7f;
                    if (n <= 0 || 2048 + (n - 1) * div + 2 > unwhBits) return null;
                    dataStart = 2048;
                }
                var unwh = unwhitenPng(carrier, carrier.selectedCount, eng);
                var key = (prekey * 0x10000 + BASE_KEY + ci) >>> 0;
                var iv;
                if (version === "4.01") {
                    iv = new Uint8Array(256);
                    iv.fill(ci & 0xff);
                } else {
                    var encIv = packBits(unwh.bytes, 0, 2048);
                    var keyPwd = padKey(key);
                    iv = eng.multiDecrypt(eng.descramble(encIv, keyPwd, key), FIXED_IVS, keyPwd, keyPwd, key);
                    if (!iv || iv.length !== 256) return null;
                }
                var dataBuf = extractStream(unwh.bytes, dataStart, n, div, 0);
                var decoyBuf = extractStream(unwh.bytes, dataStart, n, div, 1);
                var dataDec = eng.multiDecrypt(eng.descramble(dataBuf, pwd.pwdC, key), iv, pwd.pwdA, pwd.pwdB, key);
                var decoyDec = eng.multiDecrypt(eng.descramble(decoyBuf, pwd.pwdC, key), iv, pwd.pwdA, pwd.pwdB, key);
                if (!dataDec || dataDec.length !== n / 8 || !decoyDec || decoyDec.length !== n / 8) return null;
                dataParts.push(dataDec);
                decoyParts.push(decoyDec);
                prekey = (prekey + weightedSum(iv)) & 0xffff;
            }
        } catch (err) {
            if (err && err.cfOpenpuffFatal) throw err;
            return null;
        }
        var dataStream = concatBytes(dataParts);
        var decoyStream = concatBytes(decoyParts);
        var dataFile = null;
        var decoyFile = null;
        try {
            if (pwd.mode === "Data only") {
                dataFile = parseEmbeddedStream(dataStream);
            } else if (pwd.mode === "Decoy only") {
                decoyFile = parseEmbeddedStream(decoyStream);
            } else {
                dataFile = parseEmbeddedStream(dataStream);
                decoyFile = parseEmbeddedStream(decoyStream);
            }
        } catch (err) {
            if (err && err.cfOpenpuffFatal) throw err;
            return null;
        }
        return chooseResults(dataFile, decoyFile, pwd.mode);
    }

    /* --------------------------------------------------- carrier expansion and core */
    async function prepareCarriers(carriers) {
        if (!Array.isArray(carriers)) failOpenPuff("carriers must be an ordered array.");
        if (!carriers.length) failOpenPuff("no carriers were supplied.");
        if (carriers.length > MAX_CARRIERS) {
            failOpenPuff("too many carriers (" + carriers.length + "); the limit is " + MAX_CARRIERS + ".");
        }
        var list = [];
        for (var row = 0; row < carriers.length; row++) {
            var label = "Carrier " + (row + 1);
            var bytes = toUint8(carriers[row], label);
            if (bytes.length === 0) failOpenPuff(label + " is empty.");
            if (CF_STEGO.isPngInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes});
            } else if (CF_STEGO.isZipInput(bytes)) {
                var entries;
                try {
                    entries = await CF_STEGO.readZipEntries(bytes, {strict: true, maxEntrySize: MAX_CARRIER_BYTES});
                } catch (err) {
                    var message = err && err.message ? err.message : String(err);
                    if (message.indexOf("OpenPuff:") === 0) throw err;
                    failOpenPuff(label + " ZIP: " + message);
                }
                var pngCount = 0;
                for (var e = 0; e < entries.length; e++) {
                    var entry = entries[e];
                    if (!CF_STEGO.isPngInput(entry.data)) continue;
                    if (entry.data.length > MAX_CARRIER_BYTES) {
                        failOpenPuff(label + " ZIP entry \"" + entry.name + "\" is larger than 256 MB.");
                    }
                    if (list.length >= MAX_CARRIERS) {
                        failOpenPuff("too many carriers after expanding ZIP rows; the limit is " + MAX_CARRIERS + ".");
                    }
                    list.push({label: label + " ZIP entry \"" + entry.name + "\"", bytes: entry.data});
                    pngCount++;
                }
                if (!pngCount) failOpenPuff(label + " ZIP contains no PNG entries.");
            } else {
                failOpenPuff(label + " must be a PNG or ZIP file.");
            }
            if (list.length > MAX_CARRIERS) {
                failOpenPuff("too many carriers; the limit is " + MAX_CARRIERS + ".");
            }
        }
        return list;
    }

    async function extractCarriers(carriers, options) {
        var pwd = validateOptions(options);
        var prepared = await prepareCarriers(carriers);
        var decoded = [];
        for (var i = 0; i < prepared.length; i++) {
            var png;
            try {
                png = await decodePng(prepared[i].bytes, prepared[i].label);
            } catch (err) {
                if (err && (err.cfOpenpuffFatal || String(err.message || "").indexOf("OpenPuff:") === 0)) throw err;
                failOpenPuff(prepared[i].label + ": malformed or truncated PNG.");
            }
            png.selectedCount = countSelected(png);
            decoded.push(png);
        }
        var versions = pwd.version === "Auto" ? ["4.01", "4.00"] : [pwd.version];
        for (var v = 0; v < versions.length; v++) {
            var result = await tryVersion(versions[v], decoded, pwd);
            if (result && result.length) return result;
        }
        failOpenPuff(GENERIC_DETAIL);
    }

    async function extractInput(input, options) {
        var bytes = toUint8(input, "Input");
        if (bytes.length >= 4 && bytes[0] === 0x43 && bytes[1] === 0x46 && bytes[2] === 0x4f && bytes[3] === 0x50) {
            return extractCarriers(unpackCarriers(bytes), options);
        }
        return extractCarriers([bytes], options);
    }

    return {
        extractCarriers: extractCarriers,
        extractInput: extractInput,
        chooseResults: chooseResults,
        packCarriers: packCarriers,
        unpackCarriers: unpackCarriers,
        parseEmbeddedStream: parseEmbeddedStream,
        MAX_CARRIERS: MAX_CARRIERS,
        MAX_CARRIER_BYTES: MAX_CARRIER_BYTES,
        MAX_FILE_BYTES: MAX_FILE_BYTES,
        BIT_LEVELS: BIT_LEVELS,
        VERSIONS: VERSIONS,
        MODES: MODES
    };
})();
