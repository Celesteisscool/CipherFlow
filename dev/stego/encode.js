/* CipherFlow steganography encoders -------------------------------------------
 * Plain script, concatenated into the generated CipherFlowStego worker module
 * (see RUNTIME_FILES in dev/stego/payload.mjs) ahead of runtime.js. Like the
 * runtime it is import-free, because operation bodies are serialized into
 * worker text.
 *
 * This file holds the machinery the Hide direction of each Steganography node
 * shares:
 *   - the CFHP payload/cover envelope the node editor sends a hide run in;
 *   - carrier writers (PNG, 24/32/8-bit BMP, PCM WAV) that turn a mutated
 *     pixel or sample buffer back into a file;
 *   - a bit writer and an end-of-file appender;
 *   - the capacity check every hider reports with;
 *   - the registry the per-tool hide bodies are installed into.
 *
 * The individual hide bodies live in dev/stego/ops-hide.mjs and reach this file
 * through CF_HIDE.setBodies(), which payload.mjs emits into the module.
 */
var CF_HIDE = (function () {
    "use strict";

    // The envelope dev/app.js packs: magic "CFHP", u16LE version 1, u32LE cover
    // length, the cover carrier bytes, then the payload bytes to end of input.
    var HIDE_MAGIC = [0x43, 0x46, 0x48, 0x50];
    var HIDE_VERSION = 1;
    var HIDE_HEADER = 10;

    var bodies = {};

    function fail(message) {
        throw new Error(message);
    }

    function fromBase64(text) {
        if (typeof atob === "function") {
            var raw = atob(text);
            var out = new Uint8Array(raw.length);
            for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i) & 0xff;
            return out;
        }
        var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        var clean = text.replace(/[^A-Za-z0-9+/]/g, "");
        var bytes = [];
        for (var j = 0; j + 1 < clean.length; j += 4) {
            var a = alphabet.indexOf(clean.charAt(j));
            var b = alphabet.indexOf(clean.charAt(j + 1));
            var c = clean.charAt(j + 2) ? alphabet.indexOf(clean.charAt(j + 2)) : -1;
            var d = clean.charAt(j + 3) ? alphabet.indexOf(clean.charAt(j + 3)) : -1;
            if (a < 0 || b < 0) break;
            bytes.push(((a << 2) | (b >> 4)) & 0xff);
            if (c >= 0) bytes.push((((b & 15) << 4) | (c >> 2)) & 0xff);
            if (c >= 0 && d >= 0) bytes.push((((c & 3) << 6) | d) & 0xff);
        }
        return new Uint8Array(bytes);
    }

    function toBytes(input) {
        if (input instanceof ArrayBuffer) return new Uint8Array(input);
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        if (Array.isArray(input)) return new Uint8Array(input);
        // A text-carrier node has inputType "string", so the editor hands it the
        // envelope as base64 text behind a "CFHP1:" prefix; decode that first.
        if (typeof input === "string") {
            if (input.slice(0, 6) === "CFHP1:") return fromBase64(input.slice(6));
            var out = new Uint8Array(input.length);
            for (var i = 0; i < input.length; i++) out[i] = input.charCodeAt(i) & 0xff;
            return out;
        }
        fail("Hide: the input must be bytes.");
    }

    function utf8Encode(text) {
        if (typeof TextEncoder === "function") return new TextEncoder().encode(text);
        var bytes = [];
        for (var i = 0; i < text.length; i++) {
            var code = text.charCodeAt(i);
            if (code < 0x80) bytes.push(code);
            else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            else bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
        return new Uint8Array(bytes);
    }

    function utf8Decode(bytes) {
        if (typeof TextDecoder === "function") return new TextDecoder().decode(bytes);
        var text = "";
        for (var i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
        return text;
    }

    function toLatin1String(bytes) {
        var list = toBytes(bytes);
        var text = "";
        for (var i = 0; i < list.length; i++) text += String.fromCharCode(list[i]);
        return text;
    }

    function toBase64(bytes) {
        var list = toBytes(bytes);
        var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        var text = "";
        var i;
        for (i = 0; i + 2 < list.length; i += 3) {
            var triple = (list[i] << 16) | (list[i + 1] << 8) | list[i + 2];
            text += alphabet.charAt((triple >> 18) & 63) + alphabet.charAt((triple >> 12) & 63) +
                alphabet.charAt((triple >> 6) & 63) + alphabet.charAt(triple & 63);
        }
        var left = list.length - i;
        if (left === 1) {
            var one = list[i] << 16;
            text += alphabet.charAt((one >> 18) & 63) + alphabet.charAt((one >> 12) & 63) + "==";
        } else if (left === 2) {
            var two = (list[i] << 16) | (list[i + 1] << 8);
            text += alphabet.charAt((two >> 18) & 63) + alphabet.charAt((two >> 12) & 63) +
                alphabet.charAt((two >> 6) & 63) + "=";
        }
        return text;
    }

    function writeLE16(out, offset, value) {
        out[offset] = value & 0xff;
        out[offset + 1] = (value >>> 8) & 0xff;
    }

    function writeLE32(out, offset, value) {
        out[offset] = value & 0xff;
        out[offset + 1] = (value >>> 8) & 0xff;
        out[offset + 2] = (value >>> 16) & 0xff;
        out[offset + 3] = (value >>> 24) & 0xff;
    }

    function writeBE32(out, offset, value) {
        out[offset] = (value >>> 24) & 0xff;
        out[offset + 1] = (value >>> 16) & 0xff;
        out[offset + 2] = (value >>> 8) & 0xff;
        out[offset + 3] = value & 0xff;
    }

    function readLE16(bytes, offset) {
        return bytes[offset] | (bytes[offset + 1] << 8);
    }

    function readLE32(bytes, offset) {
        return (bytes[offset] | (bytes[offset + 1] << 8) |
            (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
    }

    function packCoverPayload(cover, payload) {
        var coverBytes = toBytes(cover);
        var payloadBytes = toBytes(payload);
        var out = new Uint8Array(HIDE_HEADER + coverBytes.length + payloadBytes.length);
        out[0] = HIDE_MAGIC[0];
        out[1] = HIDE_MAGIC[1];
        out[2] = HIDE_MAGIC[2];
        out[3] = HIDE_MAGIC[3];
        writeLE16(out, 4, HIDE_VERSION);
        writeLE32(out, 6, coverBytes.length);
        out.set(coverBytes, HIDE_HEADER);
        out.set(payloadBytes, HIDE_HEADER + coverBytes.length);
        return out;
    }

    function unpackCoverPayload(input) {
        var bytes = toBytes(input);
        if (bytes.length < HIDE_HEADER || bytes[0] !== HIDE_MAGIC[0] || bytes[1] !== HIDE_MAGIC[1] ||
            bytes[2] !== HIDE_MAGIC[2] || bytes[3] !== HIDE_MAGIC[3]) {
            fail("Hide: the input is not a CFHP cover/payload envelope. Attach a cover carrier to the node.");
        }
        var version = readLE16(bytes, 4);
        if (version !== HIDE_VERSION) fail("Hide: unsupported CFHP envelope version " + version + ".");
        var coverLength = readLE32(bytes, 6);
        if (coverLength > bytes.length - HIDE_HEADER) {
            fail("Hide: the CFHP envelope's cover length runs past the input.");
        }
        return {
            cover: bytes.subarray(HIDE_HEADER, HIDE_HEADER + coverLength),
            payload: bytes.subarray(HIDE_HEADER + coverLength)
        };
    }

    function requireCapacity(needed, available, label) {
        if (!(needed >= 0)) fail(label + ": the carrier capacity could not be worked out.");
        if (needed > available) {
            fail(label + ": the carrier is too small for this payload (needs " + needed + " bits, has " + available + ").");
        }
    }

    /* ------------------------------------------------------------ bit writer */
    // Writes bits into a byte stream, most-significant bit of each byte first by
    // default (the order most of these carriers use). Pass {msbFirst: false} for
    // the least-significant-first layouts.
    function bitWriter(options) {
        var msbFirst = !(options && options.msbFirst === false);
        var out = [];
        var current = 0;
        var used = 0;
        return {
            msbFirst: msbFirst,
            writeBit: function (bit) {
                bit = bit & 1;
                if (msbFirst) {
                    current = ((current << 1) | bit) & 0xff;
                } else {
                    current |= bit << used;
                }
                used++;
                if (used === 8) {
                    out.push(current);
                    current = 0;
                    used = 0;
                }
            },
            writeBits: function (value, count) {
                var i;
                if (msbFirst) {
                    for (i = count - 1; i >= 0; i--) this.writeBit((value >>> i) & 1);
                } else {
                    for (i = 0; i < count; i++) this.writeBit((value >>> i) & 1);
                }
            },
            writeBytes: function (bytes) {
                var list = toBytes(bytes);
                for (var i = 0; i < list.length; i++) this.writeBits(list[i], 8);
            },
            finish: function () {
                if (used > 0) out.push(current);
                return new Uint8Array(out);
            }
        };
    }

    // The JPEG coefficient writer sits beside the coefficient reader in jpeg-coeff.js, which
    // owns the zigzag table and the Huffman tables. decoded is what
    // cfDecodeJpegCoefficients() returned; coefficients is an optional list of {id, blocks}
    // to write instead of its own blocks.
    function writeJpegCoefficients(decoded, coefficients) {
        if (typeof cfWriteJpegCoefficients !== "function") {
            fail("Hide: the JPEG coefficient writer is not loaded.");
        }
        return cfWriteJpegCoefficients(decoded, coefficients);
    }

    // PKCS#7 padding: a whole number of blocksize-sized blocks, the pad byte counting
    // itself. A payload that already fits adds a full block, the way the decoders expect.
    function pkcsPad(bytes, blockSize) {
        var list = toBytes(bytes);
        var pad = blockSize - (list.length % blockSize);
        var out = new Uint8Array(list.length + pad);
        out.set(list, 0);
        for (var i = list.length; i < out.length; i++) out[i] = pad;
        return out;
    }

    // Raw DES-CBC in the direction the OpenStego PBE layer needs: the key and IV are the
    // two halves of an MD5 chain, and the plaintext is already padded.
    function desCbcEncrypt(plain, key, iv) {
        var list = toBytes(plain);
        if (!list.length || list.length % 8) fail("Hide: DES-CBC needs a whole number of 8-byte blocks.");
        var keys = CF_STEGO.desSubkeys(toBytes(key));
        var out = new Uint8Array(list.length);
        var previous = toBytes(iv);
        for (var offset = 0; offset < list.length; offset += 8) {
            var block = new Uint8Array(8);
            for (var i = 0; i < 8; i++) block[i] = list[offset + i] ^ previous[i];
            var cipher = CF_STEGO.desEncryptBlock(block, keys);
            out.set(cipher, offset);
            previous = cipher;
        }
        return out;
    }

    // Raw AES-256-CBC, again with no padding of its own: the caller pads.
    function aesCbcEncrypt(plain, key, iv) {
        var list = toBytes(plain);
        if (!list.length || list.length % 16) fail("Hide: AES-CBC needs a whole number of 16-byte blocks.");
        var keyBytes = toBytes(key);
        var roundKeys = typeof CF_STEGO.aesExpandKeySize === "function"
            ? CF_STEGO.aesExpandKeySize(keyBytes)
            : CF_STEGO.aesExpandKey(keyBytes);
        var out = new Uint8Array(list.length);
        var previous = toBytes(iv);
        for (var offset = 0; offset < list.length; offset += 16) {
            var block = new Uint8Array(16);
            for (var i = 0; i < 16; i++) block[i] = list[offset + i] ^ previous[i];
            var cipher = CF_STEGO.aesEncryptBlock(block, roundKeys);
            out.set(cipher, offset);
            previous = cipher;
        }
        return out;
    }

    // A fresh 16-byte IV from the platform's random source when there is one.
    function randomBytes(count) {
        var out = new Uint8Array(count);
        var source = typeof globalThis !== "undefined" ? globalThis.crypto : null;
        if (source && typeof source.getRandomValues === "function") {
            source.getRandomValues(out);
        }
        return out;
    }

    // Qt's qCompress: a 4-byte big-endian uncompressed length, then a zlib stream.
    // SilentEye's extractor already reads this shape, and the payload stays small
    // enough to fit a small cover.
    async function qCompress(bytes) {
        var list = toBytes(bytes);
        if (typeof CompressionStream !== "function") return list;
        var stream = new Blob([list]).stream().pipeThrough(new CompressionStream("deflate"));
        var compressed = new Uint8Array(await new Response(stream).arrayBuffer());
        var out = new Uint8Array(4 + compressed.length);
        out[0] = (list.length >>> 24) & 0xff;
        out[1] = (list.length >>> 16) & 0xff;
        out[2] = (list.length >>> 8) & 0xff;
        out[3] = list.length & 0xff;
        out.set(compressed, 4);
        return out;
    }

    // A bare zlib/deflate stream, the shape DecompressionStream("deflate") reads.
    async function zlibDeflate(bytes) {
        var list = toBytes(bytes);
        if (typeof CompressionStream !== "function") {
            fail("This browser cannot compress the payload (CompressionStream is missing).");
        }
        var stream = new Blob([list]).stream().pipeThrough(new CompressionStream("deflate"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    function appendEof(cover, extra) {
        var coverBytes = toBytes(cover);
        var extraBytes = toBytes(extra);
        var out = new Uint8Array(coverBytes.length + extraBytes.length);
        out.set(coverBytes, 0);
        out.set(extraBytes, coverBytes.length);
        return out;
    }

    /* ----------------------------------------------------------------- PNG */
    function pngCrc32(bytes) {
        var crc = 0xffffffff;
        for (var i = 0; i < bytes.length; i++) {
            crc ^= bytes[i];
            for (var bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    function pngChunk(type, data) {
        var out = new Uint8Array(12 + data.length);
        writeBE32(out, 0, data.length);
        for (var i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
        out.set(data, 8);
        writeBE32(out, 8 + data.length, pngCrc32(out.subarray(4, 8 + data.length)));
        return out;
    }

    async function pngDeflate(bytes) {
        if (typeof CompressionStream !== "function") {
            fail("This browser cannot compress PNG image data (CompressionStream is missing).");
        }
        var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    // 8-bit RGBA PNG from a top-down RGBA buffer (row-major, 4 bytes per pixel).
    async function writePng(width, height, rgba) {
        if (!(width > 0) || !(height > 0)) fail("Hide: the PNG cover has no pixels.");
        var pixels = toBytes(rgba);
        if (pixels.length !== width * height * 4) {
            fail("Hide: the PNG pixel buffer is " + pixels.length + " bytes, expected " + (width * height * 4) + ".");
        }
        var stride = width * 4;
        var raw = new Uint8Array((stride + 1) * height);
        for (var y = 0; y < height; y++) {
            raw[y * (stride + 1)] = 0;
            raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
        }
        var ihdr = new Uint8Array(13);
        writeBE32(ihdr, 0, width);
        writeBE32(ihdr, 4, height);
        ihdr[8] = 8;
        ihdr[9] = 6;
        ihdr[10] = 0;
        ihdr[11] = 0;
        ihdr[12] = 0;
        var idat = await pngDeflate(raw);
        var chunks = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", new Uint8Array(0))];
        var total = 0;
        for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
        var out = new Uint8Array(total);
        var at = 0;
        for (var j = 0; j < chunks.length; j++) {
            out.set(chunks[j], at);
            at += chunks[j].length;
        }
        return out;
    }

    /* ----------------------------------------------------------------- BMP */
    function bmpHeader(width, height, bpp, paletteBytes) {
        var rowSize = ((bpp * width + 31) >> 5) * 4;
        var header = new Uint8Array(14 + 40 + paletteBytes);
        header[0] = 0x42;
        header[1] = 0x4d;
        writeLE32(header, 2, header.length + rowSize * height);
        writeLE32(header, 10, header.length);
        writeLE32(header, 14, 40);
        writeLE32(header, 18, width);
        writeLE32(header, 22, height);
        header[26] = 1;
        writeLE16(header, 28, bpp);
        writeLE32(header, 30, 0);
        writeLE32(header, 34, rowSize * height);
        return {header: header, rowSize: rowSize};
    }

    // 24-bit bottom-up BGR bitmap from a top-down RGB buffer (3 bytes per pixel).
    function writeBmp24(width, height, rgb) {
        if (!(width > 0) || !(height > 0)) fail("Hide: the BMP cover has no pixels.");
        var pixels = toBytes(rgb);
        if (pixels.length !== width * height * 3) fail("Hide: the 24-bit BMP pixel buffer has the wrong length.");
        var built = bmpHeader(width, height, 24, 0);
        var out = new Uint8Array(built.header.length + built.rowSize * height);
        out.set(built.header, 0);
        var base = built.header.length;
        for (var y = 0; y < height; y++) {
            var target = base + (height - 1 - y) * built.rowSize;
            for (var x = 0; x < width; x++) {
                var s = (y * width + x) * 3;
                out[target + x * 3] = pixels[s + 2];
                out[target + x * 3 + 1] = pixels[s + 1];
                out[target + x * 3 + 2] = pixels[s];
            }
        }
        return out;
    }

    // 32-bit bottom-up BGRA bitmap from a top-down RGBA buffer.
    function writeBmp32(width, height, rgba) {
        if (!(width > 0) || !(height > 0)) fail("Hide: the BMP cover has no pixels.");
        var pixels = toBytes(rgba);
        if (pixels.length !== width * height * 4) fail("Hide: the 32-bit BMP pixel buffer has the wrong length.");
        var built = bmpHeader(width, height, 32, 0);
        var out = new Uint8Array(built.header.length + built.rowSize * height);
        out.set(built.header, 0);
        var base = built.header.length;
        for (var y = 0; y < height; y++) {
            var target = base + (height - 1 - y) * built.rowSize;
            for (var x = 0; x < width; x++) {
                var s = (y * width + x) * 4;
                out[target + x * 4] = pixels[s + 2];
                out[target + x * 4 + 1] = pixels[s + 1];
                out[target + x * 4 + 2] = pixels[s];
                out[target + x * 4 + 3] = pixels[s + 3];
            }
        }
        return out;
    }

    // 8-bit palette bitmap. palette is a list of RGB triples (256 entries at most);
    // missing entries stay black.
    function writeBmp8(width, height, indices, palette) {
        if (!(width > 0) || !(height > 0)) fail("Hide: the BMP cover has no pixels.");
        var list = toBytes(indices);
        if (list.length !== width * height) fail("Hide: the 8-bit BMP index buffer has the wrong length.");
        var colors = palette || [];
        var built = bmpHeader(width, height, 8, 1024);
        var out = new Uint8Array(built.header.length + built.rowSize * height);
        out.set(built.header, 0);
        var paletteAt = 54;
        for (var c = 0; c < 256; c++) {
            var color = colors[c] || [0, 0, 0];
            out[paletteAt + c * 4] = color[2];
            out[paletteAt + c * 4 + 1] = color[1];
            out[paletteAt + c * 4 + 2] = color[0];
            out[paletteAt + c * 4 + 3] = 0;
        }
        var base = built.header.length;
        for (var y = 0; y < height; y++) {
            var target = base + (height - 1 - y) * built.rowSize;
            for (var x = 0; x < width; x++) out[target + x] = list[y * width + x];
        }
        return out;
    }

    /* ----------------------------------------------------------------- WAV */
    // pcm is the raw little-endian interleaved sample body the hider has already
    // modified; this wraps it in a 44-byte RIFF/WAVE header with a 16-byte fmt chunk.
    function writeWavPcm16(pcm, channels, sampleRate) {
        var body = toBytes(pcm);
        var channelCount = channels || 1;
        var rate = sampleRate || 44100;
        if (body.length % 2 !== 0) fail("Hide: a 16-bit PCM body must have an even number of bytes.");
        var out = new Uint8Array(44 + body.length);
        out[0] = 0x52;
        out[1] = 0x49;
        out[2] = 0x46;
        out[3] = 0x46;
        writeLE32(out, 4, 36 + body.length);
        out.set([0x57, 0x41, 0x56, 0x45], 8);
        out.set([0x66, 0x6d, 0x74, 0x20], 12);
        writeLE32(out, 16, 16);
        writeLE16(out, 20, 1);
        writeLE16(out, 22, channelCount);
        writeLE32(out, 24, rate);
        writeLE32(out, 28, rate * channelCount * 2);
        writeLE16(out, 32, channelCount * 2);
        writeLE16(out, 34, 16);
        out.set([0x64, 0x61, 0x74, 0x61], 36);
        writeLE32(out, 40, body.length);
        out.set(body, 44);
        return out;
    }

    /* ------------------------------------------------------------- registry */
    // payload.mjs emits CF_HIDE.setBodies({...}) with each op's hide body as a
    // function literal; ops-hide.mjs is the source those literals come from.
    // The extension of a carrier, read from its own magic so the file the node hands back
    // matches the format it is in (and the cover it came from) rather than a bare .bin.
    function carrierExtension(bytes) {
        var list = toBytes(bytes);
        var at = function (i) { return i < list.length ? list[i] : -1; };
        if (list.length >= 8 && at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return ".png";
        if (list.length >= 2 && at(0) === 0x42 && at(1) === 0x4d) return ".bmp";
        if (list.length >= 12 && at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46) {
            if (at(8) === 0x57 && at(9) === 0x41 && at(10) === 0x56 && at(11) === 0x45) return ".wav";
            if (at(8) === 0x41 && at(9) === 0x56 && at(10) === 0x49 && at(11) === 0x20) return ".avi";
            if (at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return ".webp";
        }
        if (list.length >= 6 && at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46) return ".gif";
        if (list.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return ".jpg";
        if (list.length >= 4 && at(0) === 0x50 && at(1) === 0x4b && at(2) === 0x03 && at(3) === 0x04) return ".zip";
        if (list.length >= 4 && at(0) === 0x25 && at(1) === 0x50 && at(2) === 0x44 && at(3) === 0x46) return ".pdf";
        if (list.length >= 3 && at(0) === 0x46 && at(1) === 0x4c && at(2) === 0x56) return ".flv";
        if (list.length >= 4 && at(0) === 0x66 && at(1) === 0x74 && at(2) === 0x79 && at(3) === 0x70) return ".mp4";
        if (list.length >= 3 && at(0) === 0x49 && at(1) === 0x44 && at(2) === 0x33) return ".mp3";
        if (list.length >= 2 && at(0) === 0xff && (at(1) === 0xfb || at(1) === 0xf3 || at(1) === 0xf2 || at(1) === 0xe3)) return ".mp3";
        if (list.length >= 4 && at(0) === 0x1a && at(1) === 0x45 && at(2) === 0xdf && at(3) === 0xa3) return ".mkv";
        if (list.length >= 4 && at(0) === 0x2e && at(1) === 0x73 && at(2) === 0x6e && at(3) === 0x64) return ".au";
        if (list.length >= 18 && at(0) === 0x43 && at(5) === 0x74 && at(6) === 0x69) return ".voc";
        if (list.length >= 4 && at(0) === 0x00 && at(1) === 0x00 && at(2) === 0x01 && (at(3) & 0xf0) === 0xb0) return ".mpg";
        return ".bin";
    }

    function defaultCarrierName(opName, bytes) {
        var base = String(opName).replace(/ (?:Extract|Hide)$/, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
        return (base || "stego") + "-hidden" + carrierExtension(bytes);
    }

    // A hide body returns the carrier as bytes, or {name, bytes} when the file
    // should carry a specific name. A text carrier returns its string as it is.
    // The operation's declared output type is the extractor's: a "List<File>"
    // extractor hands the carrier back as a one-file list, and every other
    // extractor hands over the raw bytes, since a carrier is a file even when the
    // extractor's own answer is text.
    function finishHideValue(opName, outType, value) {
        var bytes = null;
        var fileName = "";
        if (typeof value === "string") return value;
        if (value && typeof value === "object" && value.bytes != null &&
            !ArrayBuffer.isView(value) && !(value instanceof ArrayBuffer)) {
            bytes = toBytes(value.bytes);
            fileName = value.name ? String(value.name) : "";
        } else if (value != null) {
            bytes = toBytes(value);
        }
        if (bytes == null) fail(opName + ": Hide produced no carrier.");
        if (outType === "List<File>") {
            return [new File([bytes], fileName || defaultCarrierName(opName, bytes))];
        }
        return bytes;
    }

    function finishHide(opName, outType, result) {
        if (result && typeof result.then === "function") {
            return result.then(function (value) { return finishHideValue(opName, outType, value); });
        }
        return finishHideValue(opName, outType, result);
    }

    function setBodies(map) {
        var names = Object.keys(map || {});
        for (var i = 0; i < names.length; i++) bodies[names[i]] = map[names[i]];
    }

    function hasHide(name) {
        return typeof bodies[name] === "function";
    }

    // Called by the serialized dispatcher. args still carries the trailing
    // Direction value; the op bodies ignore anything past their own arguments.
    function runHide(name, input, args) {
        var body = bodies[name];
        if (typeof body !== "function") {
            fail(name + ": Hide is not implemented yet.");
        }
        return body(input, args || []);
    }

    return {
        HIDE_VERSION: HIDE_VERSION,
        packCoverPayload: packCoverPayload,
        unpackCoverPayload: unpackCoverPayload,
        requireCapacity: requireCapacity,
        utf8Encode: utf8Encode,
        utf8Decode: utf8Decode,
        toLatin1String: toLatin1String,
        toBase64: toBase64,
        toBytes: toBytes,
        readLE16: readLE16,
        readLE32: readLE32,
        writeLE16: writeLE16,
        writeLE32: writeLE32,
        defaultCarrierName: defaultCarrierName,
        carrierExtension: carrierExtension,
        finishHide: finishHide,
        bitWriter: bitWriter,
        appendEof: appendEof,
        zlibDeflate: zlibDeflate,
        qCompress: qCompress,
        pkcsPad: pkcsPad,
        desCbcEncrypt: desCbcEncrypt,
        aesCbcEncrypt: aesCbcEncrypt,
        randomBytes: randomBytes,
        writeJpegCoefficients: writeJpegCoefficients,
        pngCrc32: pngCrc32,
        pngChunk: pngChunk,
        pngDeflate: pngDeflate,
        writePng: writePng,
        writeBmp24: writeBmp24,
        writeBmp32: writeBmp32,
        writeBmp8: writeBmp8,
        writeWavPcm16: writeWavPcm16,
        setBodies: setBodies,
        hasHide: hasHide,
        runHide: runHide
    };
})();
