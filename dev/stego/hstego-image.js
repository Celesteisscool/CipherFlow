/* CipherFlow HStego spatial image decoder ------------------------------------
 * HStego 0.6.1 spatial carriers are 8-bit PNG, PGM or TIFF images. This decoder
 * reads the samples directly instead of going through the browser canvas, so the
 * RGB bytes are exactly the ones HStego embedded into: no premultiplication, no
 * colour management and no silent 16-bit truncation. Alpha is read and ignored,
 * matching HStego, which uses the first three channels of an RGBA carrier.
 *
 * The TIFF reader is deliberately narrow: classic TIFF, uncompressed, 8-bit
 * unsigned, grayscale/RGB/RGBA, chunky, strips only, single IFD. It does not
 * decode compression or reuse the browser's TIFF support, because the worker
 * has no reliable TIFF bitmap path.
 *
 * Plain, import-free script so it can be concatenated into the generated
 * CipherFlowStego worker module ahead of hstego.js.
 */
var CF_HSTEGO_IMAGE = (function () {
    "use strict";

    var MAX_IMAGE_PIXELS = 50000000;
    var MAX_INFLATED_BYTES = 200 * 1024 * 1024;
    var MAX_TIFF_IFD_ENTRIES = 512;
    var MAX_TIFF_STRIPS = 65536;
    var TIFF_TYPE_SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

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
        return {
            format: "PNG",
            width: width,
            height: height,
            planes: planes,
            mode: channels === 1 ? (hasAlpha ? "LA" : "L") : (hasAlpha ? "RGBA" : "RGB"),
            hasAlpha: hasAlpha
        };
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

    function tiffU16(bytes, at, little) {
        return little
            ? bytes[at] | (bytes[at + 1] << 8)
            : (bytes[at] << 8) | bytes[at + 1];
    }

    function tiffU32(bytes, at, little) {
        if (little) {
            return (bytes[at] | (bytes[at + 1] << 8) |
                (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
        }
        return ((bytes[at] << 24) | (bytes[at + 1] << 16) |
            (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
    }

    function tiffField(bytes, at, little) {
        var tag = tiffU16(bytes, at, little);
        var type = tiffU16(bytes, at + 2, little);
        var count = tiffU32(bytes, at + 4, little);
        var unit = TIFF_TYPE_SIZES[type] || 0;
        if (!unit) fail("the TIFF uses an unsupported field type " + type + ".");
        var size = count * unit;
        if (!Number.isSafeInteger(size)) fail("the TIFF field " + tag + " is too large.");
        var valueAt = at + 8;
        var inline = size <= 4;
        if (!inline) {
            valueAt = tiffU32(bytes, at + 8, little);
            if (valueAt < 8 || valueAt > bytes.length || size > bytes.length - valueAt) {
                fail("the TIFF field " + tag + " points outside the file.");
            }
        }
        return {
            tag: tag, type: type, count: count, unit: unit,
            size: size, at: valueAt, inline: inline, little: little
        };
    }

    function tiffIntegers(bytes, field, label, types) {
        if (types.indexOf(field.type) < 0) {
            fail("the TIFF " + label + " has an invalid field type.");
        }
        if (field.count > MAX_TIFF_STRIPS) {
            fail("the TIFF " + label + " has too many values.");
        }
        var out = new Array(field.count);
        for (var i = 0; i < field.count; i++) {
            var at = field.at + i * field.unit;
            if (field.type === 3) out[i] = tiffU16(bytes, at, field.little);
            else if (field.type === 4) out[i] = tiffU32(bytes, at, field.little);
            else fail("the TIFF " + label + " is not an integer field.");
        }
        return out;
    }

    function tiffScalar(bytes, fields, tag, label, types) {
        var field = fields[tag];
        if (!field) fail("the TIFF is missing " + label + ".");
        var values = tiffIntegers(bytes, field, label, types);
        if (values.length !== 1) fail("the TIFF " + label + " must have one value.");
        return values[0];
    }

    function decodeTiff(bytes) {
        if (bytes.length < 8) fail("the TIFF header is truncated.");
        var little;
        if (bytes[0] === 0x49 && bytes[1] === 0x49) little = true;
        else if (bytes[0] === 0x4d && bytes[1] === 0x4d) little = false;
        else fail("the carrier is not a TIFF image.");

        var version = tiffU16(bytes, 2, little);
        if (version === 43) fail("the TIFF is BigTIFF; only classic TIFF carriers are supported.");
        if (version !== 42) fail("the TIFF does not have the classic 42 signature.");

        var ifdOffset = tiffU32(bytes, 4, little);
        if (ifdOffset < 8 || ifdOffset > bytes.length - 2) {
            fail("the TIFF IFD offset is outside the file.");
        }
        var entryCount = tiffU16(bytes, ifdOffset, little);
        if (!entryCount) fail("the TIFF IFD has no entries.");
        if (entryCount > MAX_TIFF_IFD_ENTRIES) {
            fail("the TIFF IFD has too many entries (" + entryCount + ").");
        }
        var entriesEnd = ifdOffset + 2 + entryCount * 12;
        if (entriesEnd > bytes.length || bytes.length - entriesEnd < 4) {
            fail("the TIFF IFD is truncated.");
        }

        var fields = Object.create(null);
        for (var i = 0; i < entryCount; i++) {
            var field = tiffField(bytes, ifdOffset + 2 + i * 12, little);
            if (fields[field.tag]) fail("the TIFF repeats tag " + field.tag + ".");
            fields[field.tag] = field;
        }
        if (tiffU32(bytes, entriesEnd, little) !== 0) {
            fail("the TIFF is multi-page; only single-page carriers are supported.");
        }

        if (fields[254]) {
            var subfileType = tiffScalar(bytes, fields, 254, "SubFileType", [3, 4]);
            if (subfileType !== 0) fail("reduced-resolution TIFF carriers are not supported.");
        }
        if (fields[322] || fields[323] || fields[324] || fields[325]) {
            fail("tiled TIFF carriers are not supported; save the carrier as strips.");
        }
        if (fields[320]) {
            fail("palette TIFF carriers are not supported; save the carrier as 8-bit grayscale or RGB.");
        }

        var width = tiffScalar(bytes, fields, 256, "ImageWidth", [3, 4]);
        var height = tiffScalar(bytes, fields, 257, "ImageLength", [3, 4]);
        if (!width || !height) fail("the TIFF has no pixels.");
        if (width > MAX_IMAGE_PIXELS || height > MAX_IMAGE_PIXELS ||
            width > Math.floor(MAX_IMAGE_PIXELS / height)) {
            fail("the TIFF has more than HStego's 50 million pixel limit.");
        }

        var compression = fields[259] ? tiffScalar(bytes, fields, 259, "Compression", [3]) : 1;
        if (compression !== 1) {
            fail("only uncompressed TIFF carriers are supported; this TIFF uses compression " + compression + ".");
        }
        var photometric = tiffScalar(bytes, fields, 262, "PhotometricInterpretation", [3]);
        var samples = fields[277] ? tiffScalar(bytes, fields, 277, "SamplesPerPixel", [3]) : 1;
        if (samples !== 1 && samples !== 3 && samples !== 4) {
            fail("TIFF carriers with 1, 3 or 4 samples per pixel are supported; this TIFF declares " + samples + ".");
        }

        if (!fields[258]) fail("the TIFF is missing BitsPerSample.");
        var bits = tiffIntegers(bytes, fields[258], "BitsPerSample", [3]);
        if (bits.length !== 1 && bits.length !== samples) {
            fail("the TIFF BitsPerSample count does not match SamplesPerPixel.");
        }
        for (i = 0; i < bits.length; i++) {
            if (bits[i] !== 8) {
                fail("only 8-bit TIFF carriers are supported; this TIFF uses " + bits[i] + " bits per sample.");
            }
        }

        if (fields[339]) {
            var formats = tiffIntegers(bytes, fields[339], "SampleFormat", [3]);
            if (formats.length !== 1 && formats.length !== samples) {
                fail("the TIFF SampleFormat count does not match SamplesPerPixel.");
            }
            for (i = 0; i < formats.length; i++) {
                if (formats[i] !== 1) fail("only unsigned integer TIFF samples are supported.");
            }
        }

        if (photometric === 1) {
            if (samples !== 1) fail("grayscale TIFF carriers must have one sample per pixel.");
        } else if (photometric === 2) {
            if (samples !== 3 && samples !== 4) {
                fail("RGB TIFF carriers must have three or four samples per pixel.");
            }
        } else {
            fail("only grayscale and RGB TIFF carriers are supported; this TIFF uses photometric interpretation " + photometric + ".");
        }

        if (samples === 4) {
            if (!fields[338]) fail("four-sample TIFF carriers must declare ExtraSamples.");
            var extra = tiffIntegers(bytes, fields[338], "ExtraSamples", [3]);
            if (extra.length !== 1 || (extra[0] !== 1 && extra[0] !== 2)) {
                fail("four-sample TIFF carriers must use associated or unassociated alpha.");
            }
        } else if (fields[338]) {
            fail("extra samples are only supported on four-sample RGB TIFF carriers.");
        }

        var planar = fields[284] ? tiffScalar(bytes, fields, 284, "PlanarConfiguration", [3]) : 1;
        if (planar !== 1) {
            fail("only chunky TIFF carriers are supported; save the carrier as a single image plane.");
        }
        var orientation = fields[274] ? tiffScalar(bytes, fields, 274, "Orientation", [3]) : 1;
        if (orientation !== 1) {
            fail("only top-left TIFF orientation is supported; this TIFF uses orientation " + orientation + ".");
        }
        var fillOrder = fields[266] ? tiffScalar(bytes, fields, 266, "FillOrder", [3]) : 1;
        if (fillOrder !== 1) fail("only MSB-to-LSB TIFF fill order is supported.");
        var predictor = fields[317] ? tiffScalar(bytes, fields, 317, "Predictor", [3]) : 1;
        if (predictor !== 1) fail("TIFF predictors are not supported.");

        var rowsPerStrip = fields[278] ? tiffScalar(bytes, fields, 278, "RowsPerStrip", [3, 4]) : height;
        if (rowsPerStrip === 0) fail("the TIFF RowsPerStrip value is zero.");
        if (rowsPerStrip === 4294967295 || rowsPerStrip > height) rowsPerStrip = height;
        var strips = Math.ceil(height / rowsPerStrip);
        if (strips > MAX_TIFF_STRIPS) fail("the TIFF has more than 65,536 strips.");

        if (!fields[273]) fail("the TIFF is missing StripOffsets.");
        if (!fields[279]) fail("the TIFF is missing StripByteCounts.");
        var offsets = tiffIntegers(bytes, fields[273], "StripOffsets", [3, 4]);
        var counts = tiffIntegers(bytes, fields[279], "StripByteCounts", [3, 4]);
        if (offsets.length !== strips || counts.length !== strips) {
            fail("the TIFF strip table does not match its image height (" + strips + " strips expected).");
        }

        var pixels = width * height;
        if (pixels * samples > MAX_INFLATED_BYTES) {
            fail("the TIFF expands beyond the 200 MiB safety limit.");
        }
        var gray = samples === 1 ? new Uint8Array(pixels) : null;
        var red = samples === 1 ? null : new Uint8Array(pixels);
        var green = samples === 1 ? null : new Uint8Array(pixels);
        var blue = samples === 1 ? null : new Uint8Array(pixels);

        for (i = 0; i < strips; i++) {
            var rowStart = i * rowsPerStrip;
            var rows = Math.min(rowsPerStrip, height - rowStart);
            var expected = rows * width * samples;
            if (counts[i] !== expected) {
                fail("the TIFF strip " + i + " has an unexpected byte count (expected " + expected + ", got " + counts[i] + ").");
            }
            if (offsets[i] < 8 || offsets[i] > bytes.length - expected) {
                fail("the TIFF strip " + i + " is outside the file.");
            }
            if (samples === 1) {
                for (var row = 0; row < rows; row++) {
                    var src = offsets[i] + row * width;
                    gray.set(bytes.subarray(src, src + width), (rowStart + row) * width);
                }
            } else {
                var at = offsets[i];
                for (row = 0; row < rows; row++) {
                    var dst = (rowStart + row) * width;
                    for (var x = 0; x < width; x++) {
                        red[dst + x] = bytes[at];
                        green[dst + x] = bytes[at + 1];
                        blue[dst + x] = bytes[at + 2];
                        at += samples;
                    }
                }
            }
        }

        return {
            format: "TIFF", width: width, height: height,
            planes: samples === 1 ? [gray] : [red, green, blue]
        };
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
            ((bytes[0] === 0x49 && bytes[1] === 0x49 && (bytes[2] === 0x2a || bytes[2] === 0x2b) && bytes[3] === 0x00) ||
             (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && (bytes[3] === 0x2a || bytes[3] === 0x2b)))) {
            return decodeTiff(bytes);
        }
        fail("the carrier is not a PNG, PGM or TIFF image.");
    }

    return {decodeSpatial: decodeSpatial};
})();
