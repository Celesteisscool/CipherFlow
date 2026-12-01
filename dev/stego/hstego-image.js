/* CipherFlow HStego spatial image decoder ------------------------------------
 * HStego 0.6.1 spatial carriers are 8-bit PNG or PGM images. This decoder reads
 * the samples directly instead of going through the browser canvas, so the RGB
 * bytes are exactly the ones HStego embedded into: no premultiplication, no
 * colour management and no silent 16-bit truncation. Alpha is read and ignored,
 * matching HStego, which uses the first three channels of an RGBA carrier.
 *
 * Plain, import-free script so it can be concatenated into the generated
 * CipherFlowStego worker module ahead of hstego.js.
 */
var CF_HSTEGO_IMAGE = (function () {
    "use strict";

    var MAX_IMAGE_PIXELS = 50000000;
    var MAX_INFLATED_BYTES = 200 * 1024 * 1024;

    function fail(message) {
        throw new Error("HStego 0.6.1: " + message);
    }

    function toBytes(input) {
        if (input instanceof Uint8Array) return input;
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        if (typeof ArrayBuffer !== "undefined" && input instanceof ArrayBuffer) return new Uint8Array(input);
        fail("expected binary image data.");
    }

    function readU32(bytes, at) {
        return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
    }

    function chunkType(bytes, at) {
        return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    }

    function isSpace(byte) {
        return byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d || byte === 0x0b || byte === 0x0c;
    }

    async function inflate(bytes) {
        if (typeof DecompressionStream !== "function") {
            fail("this browser cannot decompress PNG data (DecompressionStream is missing).");
        }
        var reader;
        try {
            reader = new Blob([bytes]).stream()
                .pipeThrough(new DecompressionStream("deflate"))
                .getReader();
        } catch (err) {
            fail("could not start PNG decompression: " + (err && err.message ? err.message : err));
        }
        var chunks = [];
        var total = 0;
        try {
            for (;;) {
                var step = await reader.read();
                if (step.done) break;
                total += step.value.length;
                if (total > MAX_INFLATED_BYTES) {
                    try { await reader.cancel(); } catch (ignored) { /* already closed */ }
                    fail("the PNG expands beyond the 200 MiB safety limit.");
                }
                chunks.push(step.value);
            }
        } catch (err) {
            if (err && err.message && err.message.indexOf("HStego") === 0) throw err;
            fail("the PNG image data is not a valid zlib stream: " + (err && err.message ? err.message : err));
        }
        var out = new Uint8Array(total);
        var at = 0;
        for (var i = 0; i < chunks.length; i++) {
            out.set(chunks[i], at);
            at += chunks[i].length;
        }
        return out;
    }

    function paeth(left, up, upLeft) {
        var p = left + up - upLeft;
        var pa = Math.abs(p - left);
        var pb = Math.abs(p - up);
        var pc = Math.abs(p - upLeft);
        if (pa <= pb && pa <= pc) return left;
        if (pb <= pc) return up;
        return upLeft;
    }

    function unfilter(data, width, height, bytesPerPixel) {
        var stride = width * bytesPerPixel;
        if (data.length < height * (stride + 1)) fail("the PNG pixel data is truncated.");
        var out = new Uint8Array(stride * height);
        var prev = new Uint8Array(stride);
        var at = 0;
        for (var y = 0; y < height; y++) {
            var filter = data[at++];
            var row = out.subarray(y * stride, (y + 1) * stride);
            for (var x = 0; x < stride; x++) {
                var raw = data[at++];
                var left = x >= bytesPerPixel ? row[x - bytesPerPixel] : 0;
                var up = prev[x];
                var upLeft = x >= bytesPerPixel ? prev[x - bytesPerPixel] : 0;
                if (filter === 0) row[x] = raw;
                else if (filter === 1) row[x] = (raw + left) & 0xff;
                else if (filter === 2) row[x] = (raw + up) & 0xff;
                else if (filter === 3) row[x] = (raw + ((left + up) >> 1)) & 0xff;
                else if (filter === 4) row[x] = (raw + paeth(left, up, upLeft)) & 0xff;
                else fail("unknown PNG filter type " + filter + ".");
            }
            prev = row;
        }
        return out;
    }

    async function decodePng(bytes) {
        if (bytes.length < 33) fail("the PNG is truncated.");
        if (readU32(bytes, 8) !== 13 || chunkType(bytes, 12) !== "IHDR") {
            fail("the PNG does not start with a valid IHDR chunk.");
        }
        var width = readU32(bytes, 16);
        var height = readU32(bytes, 20);
        var depth = bytes[24];
        var colorType = bytes[25];
        if (!width || !height) fail("the PNG has no pixels.");
        if (width * height > MAX_IMAGE_PIXELS) {
            fail("the image has more than HStego's 50 million pixel limit.");
        }
        if (depth !== 8) {
            fail("only 8-bit PNG carriers are supported (HStego 0.6.1 spatial carriers are 8-bit); this PNG is " + depth + "-bit.");
        }
        if (bytes[26] !== 0 || bytes[27] !== 0) {
            fail("the PNG uses an unsupported compression or filter method.");
        }
        if (bytes[28] !== 0) {
            fail("interlaced PNG carriers are not supported; save the carrier without interlacing.");
        }

        var channels;
        var hasAlpha;
        if (colorType === 0) {
            channels = 1;
            hasAlpha = false;
        } else if (colorType === 4) {
            channels = 1;
            hasAlpha = true;
        } else if (colorType === 2) {
            channels = 3;
            hasAlpha = false;
        } else if (colorType === 6) {
            channels = 3;
            hasAlpha = true;
        } else if (colorType === 3) {
            fail("palette PNG carriers are not supported; save the carrier as 8-bit grayscale or RGB.");
        } else {
            fail("unsupported PNG color type " + colorType + ".");
        }

        var idat = [];
        var at = 8;
        var sawEnd = false;
        while (at + 12 <= bytes.length) {
            var length = readU32(bytes, at);
            var type = chunkType(bytes, at + 4);
            var start = at + 8;
            var end = start + length;
            if (end + 4 > bytes.length) fail("the PNG chunk " + type + " is truncated.");
            if (type === "IDAT") {
                idat.push(bytes.subarray(start, end));
            } else if (type === "IEND") {
                sawEnd = true;
                break;
            } else if (type === "PLTE") {
                fail("palette PNG carriers are not supported; save the carrier as 8-bit grayscale or RGB.");
            }
            at = end + 4;
        }
        if (!idat.length) fail("the PNG has no image data.");
        if (!sawEnd) fail("the PNG is missing its IEND chunk.");

        var compressedLength = 0;
        for (var i = 0; i < idat.length; i++) compressedLength += idat[i].length;
        var compressed = new Uint8Array(compressedLength);
        at = 0;
        for (i = 0; i < idat.length; i++) {
            compressed.set(idat[i], at);
            at += idat[i].length;
        }

        var bytesPerPixel = channels + (hasAlpha ? 1 : 0);
        var raw = unfilter(await inflate(compressed), width, height, bytesPerPixel);
        var pixels = width * height;
        var planes = [];
        if (channels === 1) {
            if (!hasAlpha) {
                planes.push(raw);
            } else {
                var gray = new Uint8Array(pixels);
                for (i = 0; i < pixels; i++) gray[i] = raw[i * 2];
                planes.push(gray);
            }
        } else {
            var red = new Uint8Array(pixels);
            var green = new Uint8Array(pixels);
            var blue = new Uint8Array(pixels);
            var step = hasAlpha ? 4 : 3;
            for (i = 0; i < pixels; i++) {
                red[i] = raw[i * step];
                green[i] = raw[i * step + 1];
                blue[i] = raw[i * step + 2];
            }
            planes.push(red, green, blue);
        }
        return {format: "PNG", width: width, height: height, planes: planes};
    }

    function pgmToken(bytes, state) {
        var at = state.at;
        for (;;) {
            while (at < bytes.length && isSpace(bytes[at])) at++;
            if (at < bytes.length && bytes[at] === 0x23) {
                while (at < bytes.length && bytes[at] !== 0x0a) at++;
                continue;
            }
            break;
        }
        if (at >= bytes.length) fail("the PGM header is truncated.");
        var start = at;
        while (at < bytes.length && !isSpace(bytes[at])) at++;
        // A hostile header can make this token arbitrarily long. Reject it
        // before building the string, and never spread it into fromCharCode.
        if (at - start > 32) fail("a PGM header field is too long.");
        state.at = at;
        var token = "";
        for (var i = start; i < at; i++) token += String.fromCharCode(bytes[i]);
        return token;
    }

    function pgmNumber(bytes, state, label) {
        var token = pgmToken(bytes, state);
        if (!/^[0-9]+$/.test(token)) fail("the PGM " + label + " is not a number.");
        var value = parseInt(token, 10);
        if (!Number.isSafeInteger(value)) fail("the PGM " + label + " is too large.");
        return value;
    }

    function decodePgm(bytes) {
        var state = {at: 0};
        var magic = pgmToken(bytes, state);
        if (magic !== "P5" && magic !== "P2") fail("the file does not start with a PGM header.");
        var width = pgmNumber(bytes, state, "width");
        var height = pgmNumber(bytes, state, "height");
        var maxval = pgmNumber(bytes, state, "maximum value");
        if (!width || !height) fail("the PGM has no pixels.");
        if (width * height > MAX_IMAGE_PIXELS) {
            fail("the image has more than HStego's 50 million pixel limit.");
        }
        if (maxval < 1 || maxval > 255) {
            fail("only 8-bit PGM carriers are supported (maxval 1-255); this PGM declares maxval " + maxval + ".");
        }

        var pixels = width * height;
        var data = new Uint8Array(pixels);
        var at = state.at;
        if (magic === "P5") {
            if (at >= bytes.length) fail("the PGM pixel data is missing.");
            if (bytes[at] === 13 && at + 1 < bytes.length && bytes[at + 1] === 10) at += 2;
            else at += 1;
            if (bytes.length - at < pixels) fail("the PGM pixel data is truncated.");
            data.set(bytes.subarray(at, at + pixels));
        } else {
            for (var i = 0; i < pixels; i++) {
                var value = pgmNumber(bytes, state, "sample");
                if (value > maxval) fail("a PGM sample exceeds the declared maximum value.");
                data[i] = value;
            }
        }
        return {format: "PGM", width: width, height: height, planes: [data]};
    }

    async function decodeSpatial(input) {
        var bytes = toBytes(input);
        if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
            bytes[2] === 0x4e && bytes[3] === 0x47) {
            return await decodePng(bytes);
        }
        if (bytes.length >= 2 && bytes[0] === 0x50 && (bytes[1] === 0x35 || bytes[1] === 0x32)) {
            return decodePgm(bytes);
        }
        if (bytes.length >= 4 &&
            ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
             (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))) {
            fail("TIFF carriers are not supported (the browser worker has no TIFF decoder); save the carrier as PNG or PGM.");
        }
        fail("the carrier is not a PNG or PGM image.");
    }

    return {decodeSpatial: decodeSpatial};
})();
