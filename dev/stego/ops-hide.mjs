/* Hide-direction bodies for the Steganography operations ----------------------
 *
 * One entry per operation, keyed by that operation's own name. Each value is a
 * function (input, args) that reads the CFHP cover/payload envelope with
 * CF_HIDE.unpackCoverPayload(input) and returns the finished carrier as bytes.
 * The bodies are serialized into the worker module exactly like the extract
 * bodies in ops.mjs, so they may only use CF_STEGO / CF_HIDE helpers and never
 * import anything.
 *
 * plans/2026-12-27-stego-hide-ops.md Steps 4-19 add the entries; until a tool
 * has one, its Direction argument's Hide value fails with
 * "<Operation>: Hide is not implemented yet."
 */
export const hideOps = {
    // QuickStego 1.2 hides text in a 24-bit uncompressed BMP: the message is framed
    // by "QCE_S message" and "end message", and each character takes the low bits of
    // three pixels, walked column by column from the top-left (pixel 1 RGB carries
    // bits 7, 6 and 5, pixel 2 bits 4, 3 and 2, pixel 3 bits 1 and 0).
    "QuickStego Extract": function (input) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var bytes = parts.cover;
        var payload = parts.payload;
        function bad(message) {
            throw new Error("QuickStego Hide: " + message);
        }
        if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            bad("the cover must be a BMP file (use a 24-bit uncompressed bitmap).");
        }
        var pixelOffset = CF_HIDE.readLE32(bytes, 10);
        var dibSize = CF_HIDE.readLE32(bytes, 14);
        var width = CF_HIDE.readLE32(bytes, 18);
        var height = CF_HIDE.readLE32(bytes, 22);
        var planes = CF_HIDE.readLE16(bytes, 26);
        var bpp = CF_HIDE.readLE16(bytes, 28);
        var compression = CF_HIDE.readLE32(bytes, 30);
        if (dibSize < 40 || planes !== 1 || bpp !== 24 || compression !== 0) {
            bad("QuickStego writes 24-bit uncompressed BMP carriers only; this cover has another pixel format.");
        }
        if (height <= 0) bad("the cover must be a bottom-up BMP (positive height).");
        if (width <= 0) bad("the cover has no width.");
        var stride = (width * 3 + 3) & ~3;
        if (pixelOffset + stride * height > bytes.length) {
            bad("the cover's pixel data is truncated.");
        }

        var header = "QCE_S message";
        var trailer = "end message";
        var stream = [];
        var i;
        for (i = 0; i < header.length; i++) stream.push(header.charCodeAt(i));
        for (i = 0; i < payload.length; i++) stream.push(payload[i]);
        for (i = 0; i < trailer.length; i++) stream.push(trailer.charCodeAt(i));
        var capacity = Math.floor((width * height) / 3);
        CF_HIDE.requireCapacity(stream.length * 8, capacity * 8, "QuickStego Hide");

        var pixel = 0;
        function nextAt() {
            var x = Math.floor(pixel / height);
            var y = pixel % height;
            pixel++;
            // charAt() in the extractor reads x as the column, so the walk is column-major.
            return pixelOffset + (height - 1 - y) * stride + x * 3;
        }
        for (var n = 0; n < stream.length; n++) {
            var value = stream[n] & 0xff;
            var one = nextAt();
            bytes[one + 2] = (bytes[one + 2] & 0xfe) | ((value >> 7) & 1);
            bytes[one + 1] = (bytes[one + 1] & 0xfe) | ((value >> 6) & 1);
            bytes[one] = (bytes[one] & 0xfe) | ((value >> 5) & 1);
            var two = nextAt();
            bytes[two + 2] = (bytes[two + 2] & 0xfe) | ((value >> 4) & 1);
            bytes[two + 1] = (bytes[two + 1] & 0xfe) | ((value >> 3) & 1);
            bytes[two] = (bytes[two] & 0xfe) | ((value >> 2) & 1);
            var three = nextAt();
            bytes[three + 2] = (bytes[three + 2] & 0xfe) | ((value >> 1) & 1);
            bytes[three + 1] = (bytes[three + 1] & 0xfe) | (value & 1);
        }
        return bytes;
    },

    // MobiStego 2.0.16 hides text in a PNG: two bits in the low bits of every red,
    // green and blue channel, row-major, four channels per byte, most-significant
    // bits first, framed by "@!#" and "#!@". A password encrypts the message with
    // AES-256-ECB (key = SHA-256 of the password, PKCS#5 padding) and stores it as
    // base64 wrapped at 76 columns, the way Android's Base64 does.
    "MobiStego Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        function bad(message) {
            throw new Error("MobiStego Hide: " + message);
        }
        if (typeof CF_STEGO.decodeImage !== "function") {
            bad("this build cannot decode a cover image.");
        }
        var image = await CF_STEGO.decodeImage(parts.cover, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none"
        });
        if (!image || !image.width || !image.height || !image.data) {
            bad("the cover did not decode as an image (use a PNG).");
        }
        var data = image.data;
        if (data.length !== image.width * image.height * 4) {
            bad("the cover's pixel data does not match its size.");
        }

        var message = parts.payload;
        if (password) {
            var key = await CF_STEGO.sha256(CF_HIDE.utf8Encode(password));
            var pad = 16 - (parts.payload.length % 16);
            var padded = new Uint8Array(parts.payload.length + pad);
            padded.set(parts.payload, 0);
            for (var p = parts.payload.length; p < padded.length; p++) padded[p] = pad;
            var roundKeys = CF_STEGO.aesExpandKey(key);
            var cipher = new Uint8Array(padded.length);
            for (var offset = 0; offset < padded.length; offset += 16) {
                cipher.set(CF_STEGO.aesEncryptBlock(padded.subarray(offset, offset + 16), roundKeys), offset);
            }
            var base64 = CF_HIDE.toBase64(cipher);
            var wrapped = "";
            for (var line = 0; line < base64.length; line += 76) {
                wrapped += (line ? "\n" : "") + base64.slice(line, line + 76);
            }
            message = CF_HIDE.utf8Encode(wrapped);
        }

        var stream = [0x40, 0x21, 0x23];
        for (var i = 0; i < message.length; i++) stream.push(message[i]);
        stream.push(0x23, 0x21, 0x40);
        var capacity = Math.floor((image.width * image.height * 6) / 8);
        CF_HIDE.requireCapacity(stream.length * 8, capacity * 8, "MobiStego Hide");

        var at = 0;
        for (var n = 0; n < stream.length; n++) {
            var value = stream[n] & 0xff;
            var quarters = [(value >> 6) & 3, (value >> 4) & 3, (value >> 2) & 3, value & 3];
            for (var q = 0; q < 4; q++) {
                var channel = at % 3;
                var pixel = Math.floor(at / 3);
                data[pixel * 4 + channel] = (data[pixel * 4 + channel] & 0xfc) | quarters[q];
                at++;
            }
        }
        return CF_HIDE.writePng(image.width, image.height, data);
    },

    // OpenStego: a "OPENSTEGO" header (stamp, version 1, little-endian data length, the
    // channel-bit count, name length, compression and encryption flags), then the data at
    // one bit per channel in scanline order (LSB) or at random unused bit slots drawn from
    // java.util.Random seeded by the password hash (RandomLSB). A password adds the older
    // PBE layer: seven MD5 rounds over password plus salt give a DES key and IV.
    "OpenStego Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var plugin = args && args[0] != null ? String(args[0]) : "Auto";
        var password = args && args[1] != null ? String(args[1]) : "";
        function bad(message) {
            throw new Error("OpenStego Hide: " + message);
        }
        if (plugin !== "Auto" && plugin !== "LSB" && plugin !== "RandomLSB") {
            bad("choose Auto, LSB or RandomLSB.");
        }
        var image = await CF_STEGO.decodeImage(parts.cover, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none"
        });
        if (!image || !image.width || !image.height || !image.data) bad("the cover did not decode as an image.");
        var width = image.width;
        var height = image.height;
        var rgba = new Uint8Array(image.data);

        var data = parts.payload;
        var encryption = password !== "";
        if (encryption) {
            var salt = [0x28, 0x5f, 0x71, 0xc9, 0x1e, 0x35, 0x0a, 0x62];
            var pass = new Uint8Array(password.length);
            for (var i = 0; i < password.length; i++) pass[i] = password.charCodeAt(i) & 0xff;
            var seed = new Uint8Array(pass.length + salt.length);
            seed.set(pass, 0);
            seed.set(salt, pass.length);
            var hash = CF_STEGO.md5(seed);
            for (var round = 1; round < 7; round++) hash = CF_STEGO.md5(hash);
            data = CF_HIDE.desCbcEncrypt(CF_HIDE.pkcsPad(parts.payload, 8), hash.subarray(0, 8), hash.subarray(8, 16));
        }

        var header = [];
        var stamp = "OPENSTEGO";
        for (i = 0; i < stamp.length; i++) header.push(stamp.charCodeAt(i));
        header.push(1);
        var length = data.length;
        header.push(length & 0xff, (length >>> 8) & 0xff, (length >>> 16) & 0xff, (length >>> 24) & 0xff);
        header.push(1);
        header.push(0);
        header.push(0);
        header.push(encryption ? 1 : 0);

        var totalBits = (header.length + data.length) * 8;
        CF_HIDE.requireCapacity(totalBits, width * height * 3, "OpenStego Hide");

        var writeByte;
        if (plugin === "RandomLSB") {
            var rand = CF_STEGO.javaRandom(CF_STEGO.passwordSeed(password));
            var used = new Uint8Array(width * height * 3);
            var usedCount = 0;
            var slots = width * height * 3;
            var offsets = [2, 1, 0];
            writeByte = function (value) {
                for (var b = 7; b >= 0; b--) {
                    if (usedCount >= slots) bad("the cover has no unused bit slots left.");
                    var x, y, channel, bit, attempts = 0;
                    var limit = slots * 4 + 1000;
                    var slot;
                    do {
                        x = rand.nextInt(width);
                        y = rand.nextInt(height);
                        channel = rand.nextInt(3);
                        bit = rand.nextInt(1);
                        slot = ((y * width + x) * 3 + channel) * 8 + bit;
                        if (++attempts > limit) bad("could not find an unused bit slot in this cover.");
                    } while ((used[slot >> 3] >>> (slot & 7)) & 1);
                    used[slot >> 3] |= 1 << (slot & 7);
                    usedCount++;
                    var at = (y * width + x) * 4 + offsets[channel];
                    rgba[at] = (rgba[at] & ~(1 << bit)) | (((value >> b) & 1) << bit);
                }
            };
        } else {
            var bitIndex = 0;
            writeByte = function (value) {
                for (var b = 7; b >= 0; b--) {
                    var pixel = Math.floor(bitIndex / 3);
                    var channel = bitIndex % 3;
                    var at = pixel * 4 + channel;
                    rgba[at] = (rgba[at] & 0xfe) | ((value >> b) & 1);
                    bitIndex++;
                }
            };
        }
        for (i = 0; i < header.length; i++) writeByte(header[i]);
        for (i = 0; i < data.length; i++) writeByte(data[i]);
        return CF_HIDE.writePng(width, height, rgba);
    },

    // StegoLSB (stego-lsb 1.7.4): a little-endian byte count whose width is the bit length
    // of the carrier's whole capacity, then the payload, each byte spread over the low
    // bits of successive channel samples, most-significant bit first.
    "StegoLSB Image Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var bits = Number(args && args[0] != null ? args[0] : 1);
        function bad(message) {
            throw new Error("StegoLSB Image Hide: " + message);
        }
        if (!isFinite(bits) || Math.floor(bits) !== bits || bits < 1 || bits > 8) {
            bad("choose 1 to 8 bits per channel.");
        }
        var cover = parts.cover;
        var width, height, samples, isPngCover = false;
        if (cover.length > 8 && cover[0] === 0x89 && cover[1] === 0x50 && cover[2] === 0x4e && cover[3] === 0x47) {
            var image = await CF_STEGO.decodeImage(cover, {
                premultiplyAlpha: "none",
                colorSpaceConversion: "none"
            });
            if (!image || !image.width || !image.height || !image.data) bad("the PNG cover did not decode.");
            width = image.width;
            height = image.height;
            samples = new Uint8Array(image.data);
            isPngCover = true;
        } else if (cover.length >= 54 && cover[0] === 0x42 && cover[1] === 0x4d) {
            var pixelOffset = CF_HIDE.readLE32(cover, 10);
            var headerSize = CF_HIDE.readLE32(cover, 14);
            width = CF_HIDE.readLE32(cover, 18) | 0;
            var heightRaw = CF_HIDE.readLE32(cover, 22) | 0;
            var planes = CF_HIDE.readLE16(cover, 26);
            var bpp = CF_HIDE.readLE16(cover, 28);
            var compression = CF_HIDE.readLE32(cover, 30);
            if (headerSize < 40 || planes !== 1 || bpp !== 24 || compression !== 0) {
                bad("a BMP cover must be an uncompressed 24-bit bitmap (the BMP reader takes 24- or 32-bit; write it as a PNG instead).");
            }
            var topDown = heightRaw < 0;
            height = topDown ? -heightRaw : heightRaw;
            if (!width || !height) bad("the BMP cover has no pixels.");
            var stride = Math.floor((width * bpp + 31) / 32) * 4;
            if (pixelOffset < 54 || pixelOffset + stride * height > cover.length) bad("the BMP cover's pixel data is truncated.");
            samples = new Uint8Array(width * height * 3);
            var out = 0;
            for (var y = 0; y < height; y++) {
                var row = pixelOffset + (topDown ? y : height - 1 - y) * stride;
                for (var x = 0; x < width; x++) {
                    var at = row + x * 3;
                    samples[out++] = cover[at + 2];
                    samples[out++] = cover[at + 1];
                    samples[out++] = cover[at];
                }
            }
        } else {
            bad("the cover must be a PNG or a 24-bit BMP file.");
        }

        var channels = isPngCover ? 4 : 3;
        var maxBits = channels * width * height * bits;
        var tagBytes = Math.ceil(maxBits.toString(2).length / 8);
        var payload = parts.payload;
        CF_HIDE.requireCapacity((tagBytes + payload.length) * 8, maxBits, "StegoLSB Image Hide");

        var position = 0;
        var offset = 0;
        function writeByte(value) {
            for (var b = 7; b >= 0; b--) {
                var shift = bits - 1 - offset;
                samples[position] = (samples[position] & ~(1 << shift) & 0xff) | (((value >> b) & 1) << shift);
                if (++offset === bits) {
                    offset = 0;
                    position++;
                }
            }
        }
        for (var i = 0; i < tagBytes; i++) writeByte((payload.length >>> (8 * i)) & 0xff);
        for (i = 0; i < payload.length; i++) writeByte(payload[i]);
        return isPngCover
            ? CF_HIDE.writePng(width, height, samples)
            : CF_HIDE.writeBmp24(width, height, samples);
    },

    // Stegano 3.0.0: an ASCII byte count and a colon, then the message, three bits per
    // pixel (one in the low bit of each channel), walking the pixels in the order the
    // chosen generator produces and skipping the shift count.
    "Stegano Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var generator = args && args[0] != null ? String(args[0]) : "Default (identity)";
        var skip = Math.floor(Number(args && args[1]) || 0);
        var encoding = args && args[2] != null ? String(args[2]) : "UTF-8";
        function bad(message) {
            throw new Error("Stegano Hide: " + message);
        }
        var kinds = {
            "Default (identity)": "identity",
            "Triangular numbers": "triangular",
            "Eratosthenes (primes)": "eratosthenes",
            "Composite numbers": "composite",
            "Fibonacci": "fibonacci",
            "Logarithmic": "logarithmic",
            "LFSR": "lfsr"
        };
        var kind = kinds[generator] || "identity";
        if (skip < 0) skip = 0;
        var image = await CF_STEGO.decodeImage(parts.cover, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none"
        });
        if (!image || !image.width || !image.height || !image.data) bad("the cover did not decode as an image.");
        var width = image.width;
        var height = image.height;
        var rgba = new Uint8Array(image.data);

        var message = parts.payload;
        if (encoding === "UTF-32LE") {
            var text = CF_HIDE.utf8Decode(message);
            var wide = [];
            for (var t = 0; t < text.length; t++) {
                var code = text.codePointAt(t);
                if (code > 0xffff) t++;
                wide.push(code & 0xff, (code >>> 8) & 0xff, (code >>> 16) & 0xff, (code >>> 24) & 0xff);
            }
            message = new Uint8Array(wide);
        }
        var prefix = String(message.length) + ":";
        var stream = [];
        for (var i = 0; i < prefix.length; i++) stream.push(prefix.charCodeAt(i));
        for (i = 0; i < message.length; i++) stream.push(message[i]);
        CF_HIDE.requireCapacity(stream.length * 8, width * height * 3, "Stegano Hide");

        var next = CF_STEGO.steganoGenerator(kind, width * height);
        for (var s = 0; s < skip; s++) next();
        var channel = 0;
        var at = 0;
        for (var n = 0; n < stream.length; n++) {
            var value = stream[n] & 0xff;
            for (var b = 7; b >= 0; b--) {
                if (channel === 0) {
                    var pixel = next();
                    if (!isFinite(pixel) || pixel < 0 || pixel % 1 !== 0) {
                        bad("the " + generator + " generator produced an invalid pixel index for this cover.");
                    }
                    var row = Math.floor(pixel / width);
                    var col = pixel - row * width;
                    if (row >= height) bad("the " + generator + " generator ran past this cover's last row.");
                    at = (row * width + col) * 4;
                }
                rgba[at + channel] = (rgba[at + channel] & 0xfe) | ((value >> b) & 1);
                channel = channel === 2 ? 0 : channel + 1;
            }
        }
        return CF_HIDE.writePng(width, height, rgba);
    },

    // Stegify / Cloacked Pixel / LSBSteg: three layouts behind one node, chosen by Tool.
    "Stegify/CloackedPixel/LSBSteg Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var tool = args && args[0] != null ? String(args[0]) : "Stegify";
        var password = args && args[1] != null ? String(args[1]) : "";
        function bad(message) {
            throw new Error("Stegify/CloackedPixel/LSBSteg Hide: " + message);
        }
        var image = await CF_STEGO.decodeImage(parts.cover, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none"
        });
        if (!image || !image.width || !image.height || !image.data) bad("the cover did not decode as an image.");
        var width = image.width;
        var height = image.height;
        var rgba = new Uint8Array(image.data);
        var payload = parts.payload;

        if (tool === "Stegify") {
            var quarters = [];
            var count = payload.length * 4;
            for (var i = 0; i < 4; i++) {
                var byte = (count >>> (8 * i)) & 0xff;
                quarters.push((byte >> 6) & 3, (byte >> 4) & 3, (byte >> 2) & 3, byte & 3);
            }
            // The high quarter of the count is never written: five pixels hold 15 quarters.
            quarters.length = 15;
            for (i = 0; i < payload.length; i++) {
                quarters.push((payload[i] >> 6) & 3, (payload[i] >> 4) & 3, (payload[i] >> 2) & 3, payload[i] & 3);
            }
            var needed = 15 + count;
            CF_HIDE.requireCapacity(needed, width * height * 3, "Stegify Hide");
            var cursor = 0;
            for (var x = 0; x < width && cursor < needed; x++) {
                for (var y = 0; y < height && cursor < needed; y++) {
                    var at = (y * width + x) * 4;
                    for (var channel = 0; channel < 3 && cursor < needed; channel++) {
                        rgba[at + channel] = (rgba[at + channel] & 0xfc) | quarters[cursor++];
                    }
                }
            }
            return CF_HIDE.writePng(width, height, rgba);
        }

        if (tool === "Cloacked Pixel") {
            if (!password) bad("Cloacked Pixel always encrypts its payload; give the password it was hidden with.");
            var key = await CF_STEGO.sha256(CF_HIDE.utf8Encode(password));
            var padded = CF_HIDE.pkcsPad(payload, 32);
            var iv = CF_HIDE.randomBytes(16);
            var cipher = CF_HIDE.aesCbcEncrypt(padded, key, iv);
            var body = new Uint8Array(16 + cipher.length);
            body.set(iv, 0);
            body.set(cipher, 16);
            var stream = new Uint8Array(4 + body.length);
            stream[0] = body.length & 0xff;
            stream[1] = (body.length >>> 8) & 0xff;
            stream[2] = (body.length >>> 16) & 0xff;
            stream[3] = (body.length >>> 24) & 0xff;
            stream.set(body, 4);
            CF_HIDE.requireCapacity(stream.length * 8, width * height * 3, "Cloacked Pixel Hide");
            var bit = 0;
            for (var n = 0; n < stream.length; n++) {
                for (var b = 7; b >= 0; b--) {
                    var pixelIndex = Math.floor(bit / 3);
                    var ch = bit % 3;
                    var offset = pixelIndex * 4 + ch;
                    rgba[offset] = (rgba[offset] & 0xfe) | ((stream[n] >> b) & 1);
                    bit++;
                }
            }
            return CF_HIDE.writePng(width, height, rgba);
        }

        if (tool === "LSBSteg") {
            var stream2 = new Uint8Array(8 + payload.length);
            var length = payload.length;
            for (var i = 0; i < 8; i++) stream2[i] = Math.floor(length / Math.pow(2, 8 * (7 - i))) & 0xff;
            stream2.set(payload, 8);
            CF_HIDE.requireCapacity(stream2.length * 8, width * height * 24, "LSBSteg Hide");
            var order = [2, 1, 0];
            var bitAt = 0;
            for (var n = 0; n < stream2.length; n++) {
                for (var b = 7; b >= 0; b--) {
                    var pixel = Math.floor(bitAt / 3);
                    var ch2 = bitAt % 3;
                    var plane = Math.floor(pixel / (width * height));
                    var cell = pixel % (width * height);
                    var offset2 = cell * 4 + order[ch2];
                    rgba[offset2] = (rgba[offset2] & ~(1 << plane)) | (((stream2[n] >> b) & 1) << plane);
                    bitAt++;
                }
            }
            return CF_HIDE.writePng(width, height, rgba);
        }
        bad("choose Stegify, Cloacked Pixel or LSBSteg as the tool.");
    },
    // DIIT 1.5: a 32-bit bit-count header whose bits are read back-to-front, then the
    // payload bits, all written into the low bits of the R, G and B samples at the
    // positions the algorithm's shot sequence picks.
    "DIIT Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var algorithm = String(args && args[0] != null ? args[0] : "");
        var password = args && args[1] != null ? String(args[1]) : "";
        var startNumber = Number(args && args[2]);
        var endNumber = Number(args && args[3]);
        var filterName = args && args[4] != null ? String(args[4]) : "Laplace";
        function bad(message) {
            throw new Error("DIIT Hide: " + message);
        }
        var algorithms = ["BattleSteg", "BlindHide", "DynamicBattleSteg", "DynamicFilterFirst", "FilterFirst", "HideSeek"];
        if (algorithms.indexOf(algorithm) < 0) bad("choose one of DIIT's algorithms.");
        if (!isFinite(startNumber) || Math.floor(startNumber) !== startNumber || startNumber < 1 || startNumber > 7) {
            bad("Start bit must be a whole number from 1 to 7.");
        }
        if (!isFinite(endNumber) || Math.floor(endNumber) !== endNumber || endNumber < 1 || endNumber > 7) {
            bad("End bit must be a whole number from 1 to 7.");
        }
        var start = startNumber - 1;
        var end = endNumber - 1;
        if (end < start) bad("End bit must not be below Start bit.");
        if (["Laplace", "Sobel", "Prewitt"].indexOf(filterName) < 0) bad("choose Laplace, Sobel or Prewitt for the DIIT filter.");

        var decoded = await CF_STEGO.decodeImage(parts.cover, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none"
        });
        if (!decoded || !decoded.width || !decoded.height || !decoded.data) bad("the cover did not decode as an image.");
        var width = decoded.width;
        var height = decoded.height;
        var samples = new Uint8Array(decoded.data);
        var png = {width: width, height: height, channels: 4, samples: samples};
        var image = {
            width: width,
            height: height,
            channels: 4,
            samples: samples,
            bit: function (x, y, layer, bitpos) {
                var at = (y * width + x) * 4;
                var value = layer === 0 ? samples[at + 2] : layer === 1 ? samples[at + 1] : samples[at];
                return (value >> bitpos) & 1;
            }
        };
        var payload = parts.payload;
        CF_HIDE.requireCapacity(payload.length * 8 + 32, width * height * 3 * ((end - start) + 1), "DIIT Hide");

        var seed = CF_STEGO.diitPasswordSeed(password);
        var nextShot;
        if (algorithm === "BlindHide") {
            nextShot = CF_STEGO.diitSequentialShots(width, height, start, end);
        } else if (algorithm === "HideSeek") {
            var random = CF_STEGO.diitRandomShots(seed, width, height, start, end);
            var usedSeen = new Set();
            nextShot = function () {
                var shot = random.shot();
                while (usedSeen.has(CF_STEGO.diitShotKey(shot, height))) shot = random.shot();
                usedSeen.add(CF_STEGO.diitShotKey(shot, height));
                return shot;
            };
        } else if (algorithm === "FilterFirst") {
            var filterFirst = CF_STEGO.diitFilter(png, filterName, end + 1, 8);
            var sorted = CF_STEGO.diitPixels(png, filterFirst).sort(CF_STEGO.diitComparePixels);
            nextShot = CF_STEGO.diitFilterShots(sorted, start, end);
        } else if (algorithm === "DynamicFilterFirst") {
            var dynamicFilter = CF_STEGO.diitFilter(png, filterName, end + 1, 8);
            var dynamicPixels = CF_STEGO.diitPixels(png, dynamicFilter);
            // The header walks the pixels one way and the payload another, exactly as
            // the extractor builds two separate shot generators for this algorithm.
            nextShot = CF_STEGO.diitDynamicFilterShots(dynamicPixels, start, end, 50, 0);
        } else {
            var battleFilter = CF_STEGO.diitFilter(png, filterName, end + 1, 8);
            var battlePixels = CF_STEGO.diitPixels(png, battleFilter);
            var ships = algorithm === "BattleSteg"
                ? CF_STEGO.diitBattleShips(battlePixels, image, battleFilter)
                : CF_STEGO.diitDynamicBattleShips(battlePixels, image, battleFilter);
            nextShot = CF_STEGO.diitBattleShots(seed, image, start, end, ships);
        }

        function writeBit(shot, bit) {
            var at = (shot.y * width + shot.x) * 4;
            var index = shot.layer === 0 ? at + 2 : shot.layer === 1 ? at + 1 : at;
            samples[index] = (samples[index] & ~(1 << shot.bit) & 0xff) | ((bit & 1) << shot.bit);
        }
        // The header is the byte count with its 32 bits written in reverse order.
        var head = payload.length;
        var reversed = 0;
        for (var i = 0; i < 32; i++) reversed = (reversed << 1) | ((head >> i) & 1);
        for (i = 31; i >= 0; i--) writeBit(nextShot(), (reversed >>> i) & 1);
        if (algorithm === "DynamicFilterFirst") {
            var payloadShots = CF_STEGO.diitDynamicFilterShots(dynamicPixels, start, end, payload.length * 8 + 50, 32);
            for (var n = 0; n < payload.length; n++) {
                for (var b = 7; b >= 0; b--) writeBit(payloadShots(), (payload[n] >> b) & 1);
            }
        } else {
            for (n = 0; n < payload.length; n++) {
                for (b = 7; b >= 0; b--) writeBit(nextShot(), (payload[n] >> b) & 1);
            }
        }
        return CF_HIDE.writePng(width, height, samples);
    },

    // Hide In Picture 2.1: a 24-bit BMP cover, an 8-byte clear salt, an 8-byte IV, then a
    // CFB-encrypted HIP header (identity, flags, size, compression, name, extra) and the
    // file, all scattered over the picture bytes by the RC4-driven position walk.
    "Hide In Picture Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        var cipherName = args && args[1] != null ? String(args[1]) : "Auto";
        var transparentArg = args && args[2] != null ? String(args[2]) : "";
        function bad(message) {
            throw new Error("Hide In Picture Hide: " + message);
        }
        if (String(transparentArg).trim() !== "") {
            bad("the Hide direction does not support a transparent colour; leave it empty.");
        }
        var bytes = parts.cover;
        if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            bad("the cover must be a BMP picture (use a 24-bit uncompressed bitmap).");
        }
        var dataOffset = CF_HIDE.readLE32(bytes, 10);
        var headerSize = CF_HIDE.readLE32(bytes, 14);
        var width = headerSize === 40 ? CF_HIDE.readLE32(bytes, 18) | 0 : CF_HIDE.readLE16(bytes, 18);
        var height = headerSize === 40 ? CF_HIDE.readLE32(bytes, 22) | 0 : CF_HIDE.readLE16(bytes, 20);
        var bits = headerSize === 40 ? CF_HIDE.readLE16(bytes, 28) : CF_HIDE.readLE16(bytes, 24);
        if (bits !== 24) bad("the cover must be a 24-bit BMP; palette and GIF covers are not written here.");
        if (width <= 0 || height <= 0) bad("the BMP cover must be bottom-up with positive dimensions.");
        var rowBytes = width * 3;
        var stride = (rowBytes + 3) & ~3;
        if (dataOffset + stride * height > bytes.length) bad("the BMP cover's pixel data is truncated.");

        var samples = CF_STEGO.hipBmpCarrier(bytes, "");
        if (!samples.length) bad("the cover has no usable pixels.");
        // The extractor keys everything from the password's UTF-8 bytes, so the hide
        // direction builds the same array rather than the raw string.
        var passwordBytes = Array.from(CF_HIDE.utf8Encode(password));
        var writer = CF_STEGO.hipScatter(samples, passwordBytes);
        var salt = CF_HIDE.randomBytes(8);
        for (var i = 0; i < 8; i++) writer.writeByte(salt[i]);
        var key = Array.from(salt).concat(passwordBytes);
        writer.setKey(key);
        var iv = CF_HIDE.randomBytes(8);
        for (i = 0; i < 8; i++) writer.writeByte(iv[i]);
        var expanded = CF_STEGO.hipShaChain(key, 32, false);
        var names = cipherName === "Auto" ? ["Blowfish", "Rijndael"] : [cipherName];
        var chosen = CF_STEGO.hipCipher(names[0], expanded);
        var stream = CF_STEGO.hipEncryptStream(chosen, Array.from(iv));

        var id = [0x48, 0x50, 20];
        var encryptedId = stream(id);
        for (i = 0; i < 3; i++) writer.writeByte(encryptedId[i]);

        var payload = parts.payload;
        var crc = CF_STEGO.hipCrc32(payload) >>> 0;
        function writeChunk(list) {
            var encrypted = stream(list);
            for (var k = 0; k < encrypted.length; k++) writer.writeByte(encrypted[k]);
        }
        writeChunk([1]);
        writeChunk([payload.length & 0xff, (payload.length >>> 8) & 0xff,
            (payload.length >>> 16) & 0xff, (payload.length >>> 24) & 0xff]);
        writeChunk([0]);
        writeChunk([0]);
        writeChunk([0, 0]);
        for (var offset = 0; offset < payload.length; offset += 4096) {
            writeChunk(payload.subarray(offset, Math.min(offset + 4096, payload.length)));
        }
        writeChunk([crc & 0xff, (crc >>> 8) & 0xff, (crc >>> 16) & 0xff, (crc >>> 24) & 0xff]);

        // The 24-bit BMP walk pushed B, G, R for every pixel, bottom-up, so the low byte
        // of each sample goes straight back where it came from.
        var at = 0;
        for (var y = height - 1; y >= 0; y--) {
            var row = dataOffset + y * stride;
            for (var x = 0; x < width; x++) {
                var pixel = row + x * 3;
                bytes[pixel] = samples[at++] & 0xff;
                bytes[pixel + 1] = samples[at++] & 0xff;
                bytes[pixel + 2] = samples[at++] & 0xff;
            }
        }
        return bytes;
    },

    // Hide4PGP 2.0: a one-to-four byte length field (its bytes scrambled like the payload),
    // then the payload bits spread over the carrier's samples by the tool's line-draw
    // distribution, all through the 8-bit CFB descrambler the extractor runs in reverse.
    "Hide4PGP Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var choice = args && args[0] != null ? String(args[0]) : "Auto";
        function bad(message) {
            throw new Error("Hide4PGP Hide: " + message);
        }
        var bytes = parts.cover;
        var payload = parts.payload;
        var kind = null;
        if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) kind = "BMP";
        else if (bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) kind = "WAV";
        else if (bytes.length >= 22 && bytes[0] === 0x43) kind = "VOC";
        if (!kind) bad("carriers are BMP, WAV or VOC files; the cover is none of those.");
        if (choice !== "Auto" && choice !== kind) {
            bad("the cover is a " + kind + " file, but Carrier is set to " + choice + ".");
        }

        var values = null;
        var mediaLength = 0;
        var maxBits = 1;
        var writeBack = null;

        if (kind === "BMP") {
            var pixelOffset = CF_HIDE.readLE32(bytes, 10);
            var headerSize = CF_HIDE.readLE32(bytes, 14);
            var width, height, planes, bits, paletteAt;
            if (headerSize === 12) {
                width = CF_HIDE.readLE16(bytes, 18);
                height = CF_HIDE.readLE16(bytes, 20);
                planes = CF_HIDE.readLE16(bytes, 22);
                bits = CF_HIDE.readLE16(bytes, 24);
                paletteAt = 26;
            } else if (headerSize === 40 || headerSize === 64) {
                width = CF_HIDE.readLE32(bytes, 18) | 0;
                height = CF_HIDE.readLE32(bytes, 22) | 0;
                planes = CF_HIDE.readLE16(bytes, 26);
                bits = CF_HIDE.readLE16(bytes, 28);
                if (CF_HIDE.readLE32(bytes, 30) !== 0) bad("the BMP cover is compressed; Hide4PGP writes uncompressed bitmaps.");
                paletteAt = 14 + headerSize;
            } else {
                bad("the BMP cover uses an unknown header size (" + headerSize + ").");
            }
            if (!width || !height || width < 0 || height < 0) bad("the BMP cover must be bottom-up with positive dimensions.");
            if (planes !== 1) bad("the BMP cover does not declare a single colour plane.");
            if (bits !== 8 && bits !== 24) bad("Hide4PGP BMP covers are 8- or 24-bit; this one uses " + bits + "-bit pixels.");
            var grey = bits === 8;
            if (grey) {
                if (paletteAt + 256 * 4 > bytes.length) bad("the BMP cover's palette is truncated.");
                for (var p = 0; p < 256; p++) {
                    var entry = paletteAt + p * 4;
                    if (bytes[entry] !== p || bytes[entry + 1] !== p || bytes[entry + 2] !== p) {
                        bad("an 8-bit BMP cover must use Hide4PGP's greyscale palette; use a 24-bit BMP instead.");
                    }
                }
            }
            var rowBytes = bits === 24 ? width * 3 : width;
            var stride = (rowBytes + 3) & ~3;
            if (pixelOffset < 14 + headerSize || pixelOffset + stride * (height - 1) + rowBytes > bytes.length) {
                bad("the BMP cover's pixel data is truncated or starts inside the header.");
            }
            mediaLength = rowBytes * height;
            maxBits = 2;
            values = new Uint8Array(mediaLength);
            var at = 0;
            for (var y = 0; y < height; y++) {
                var row = pixelOffset + y * stride;
                values.set(bytes.subarray(row, row + rowBytes), at);
                at += rowBytes;
            }
            writeBack = function () {
                var cursor = 0;
                for (var yy = 0; yy < height; yy++) {
                    var rr = pixelOffset + yy * stride;
                    for (var xx = 0; xx < rowBytes; xx++) bytes[rr + xx] = values[cursor++];
                }
            };
        } else if (kind === "WAV") {
            if (bytes.length < 12 || CF_HIDE.readLE32(bytes, 4) + 8 > bytes.length) bad("the WAV cover is truncated.");
            var limit = CF_HIDE.readLE32(bytes, 4) + 8;
            var position = 12, fmtAt = -1, afterFmt = 12;
            while (position + 8 <= limit) {
                var id = String.fromCharCode(bytes[position], bytes[position + 1], bytes[position + 2], bytes[position + 3]);
                var length = CF_HIDE.readLE32(bytes, position + 4);
                var next = position + 8 + length + (length & 1);
                if (next > bytes.length) bad("a WAV chunk runs past the end of the file.");
                if (id === "fmt ") {
                    fmtAt = position + 8;
                    afterFmt = next;
                    break;
                }
                position = next;
            }
            if (fmtAt < 0) bad("the WAV cover has no fmt chunk.");
            if (CF_HIDE.readLE16(bytes, fmtAt) !== 1) bad("Hide4PGP needs PCM WAV data.");
            var wavBits = CF_HIDE.readLE16(bytes, fmtAt + 14);
            if (wavBits !== 8 && wavBits !== 16) bad("Hide4PGP WAV covers are 8- or 16-bit PCM; this one uses " + wavBits + " bits.");
            var sampleBytes = wavBits / 8;
            var ranges = [];
            var total = 0;
            position = afterFmt;
            while (position + 8 <= limit) {
                var id2 = String.fromCharCode(bytes[position], bytes[position + 1], bytes[position + 2], bytes[position + 3]);
                var length2 = CF_HIDE.readLE32(bytes, position + 4);
                var next2 = position + 8 + length2 + (length2 & 1);
                if (next2 > bytes.length) bad("a WAV chunk runs past the end of the file.");
                if (id2 === "data") {
                    var samples = Math.floor(length2 / sampleBytes);
                    total += samples;
                    ranges.push({at: position + 8, count: samples});
                }
                position = next2;
            }
            if (!total) bad("the WAV cover has no PCM data chunk.");
            mediaLength = total;
            maxBits = wavBits === 16 ? 4 : 1;
            values = wavBits === 16 ? new Uint16Array(total) : new Uint8Array(total);
            var cursor2 = 0;
            for (var r = 0; r < ranges.length; r++) {
                for (var i = 0; i < ranges[r].count; i++) {
                    values[cursor2++] = wavBits === 16 ? CF_HIDE.readLE16(bytes, ranges[r].at + i * 2) : bytes[ranges[r].at + i];
                }
            }
            writeBack = function () {
                var fill = 0;
                for (var rr2 = 0; rr2 < ranges.length; rr2++) {
                    for (var ii = 0; ii < ranges[rr2].count; ii++) {
                        var value = values[fill++];
                        if (wavBits === 16) {
                            bytes[ranges[rr2].at + ii * 2] = value & 0xff;
                            bytes[ranges[rr2].at + ii * 2 + 1] = (value >>> 8) & 0xff;
                        } else {
                            bytes[ranges[rr2].at + ii] = value;
                        }
                    }
                }
            };
        } else {
            var signature = "reative Voice File\u001a";
            if (bytes.length < 22 || bytes[0] !== 0x43) bad("the VOC cover is too short.");
            for (var s = 0; s < signature.length; s++) {
                if (bytes[s + 1] !== signature.charCodeAt(s)) bad("the cover does not start with a Creative Voice File header.");
            }
            var vocRanges = [];
            var vocTotal = 0;
            var vocAt = CF_HIDE.readLE16(bytes, 20);
            var extended = false;
            while (vocAt + 4 <= bytes.length) {
                var blockId = bytes[vocAt];
                if (blockId === 0) break;
                var blockLength = bytes[vocAt + 1] + (CF_HIDE.readLE16(bytes, vocAt + 2) << 8);
                var blockNext = vocAt + blockLength + 4;
                if (blockNext > bytes.length) bad("a VOC block runs past the end of the file.");
                if (extended && blockId !== 1) extended = false;
                var dataAt = vocAt + 4;
                var count = 0;
                if (blockId === 1) {
                    if (blockLength < 2) bad("a VOC voice block is too short.");
                    if (extended) extended = false;
                    else if (bytes[dataAt + 1] !== 0) bad("the VOC cover is not 8-bit PCM.");
                    dataAt += 2;
                    count = blockLength - 2;
                } else if (blockId === 2) {
                    count = blockLength;
                } else if (blockId === 8) {
                    if (blockLength < 3) bad("a VOC extended block is too short.");
                    if (bytes[dataAt + 2] !== 0) bad("the VOC cover is not 8-bit PCM.");
                    extended = true;
                }
                if (count) {
                    vocTotal += count;
                    vocRanges.push({at: dataAt, count: count});
                }
                vocAt = blockNext;
            }
            if (!vocTotal) bad("the VOC cover has no 8-bit voice data.");
            mediaLength = vocTotal;
            maxBits = 1;
            values = new Uint8Array(vocTotal);
            var vocFill = 0;
            for (var vr = 0; vr < vocRanges.length; vr++) {
                values.set(bytes.subarray(vocRanges[vr].at, vocRanges[vr].at + vocRanges[vr].count), vocFill);
                vocFill += vocRanges[vr].count;
            }
            writeBack = function () {
                var fill2 = 0;
                for (var vr2 = 0; vr2 < vocRanges.length; vr2++) {
                    for (var vi = 0; vi < vocRanges[vr2].count; vi++) bytes[vocRanges[vr2].at + vi] = values[fill2++];
                }
            };
        }

        // The length field: one byte below 64, otherwise the vendor's own ranges.
        var lengthBytes = [];
        var length = payload.length;
        if (length < 64) {
            lengthBytes = [length];
        } else {
            for (var b1 = 64; b1 <= 159 && !lengthBytes.length; b1++) {
                var base = b1 * 256 - 16320;
                if (length >= base && length <= base + 255) lengthBytes = [b1, length - base];
            }
            for (b1 = 64; b1 <= 159 && !lengthBytes.length; b1++) {
                var first = b1 * 256 - 16320;
                for (var b2 = 0; b2 <= 255 && !lengthBytes.length; b2++) {
                    var second = first + b2;
                    if (second < 41024) continue;
                    var base2 = second * 256 - 10461120;
                    if (length >= base2 && length <= base2 + 255) lengthBytes = [b1, b2, length - base2];
                }
            }
        }
        if (!lengthBytes.length) bad("the payload is too large for Hide4PGP's length field.");
        CF_HIDE.requireCapacity(length * 8, Math.floor((mediaLength - lengthBytes.length) * maxBits / 8) * 8, "Hide4PGP Hide");

        // The 8-bit CFB descrambler turned round: the extractor computes plain from the
        // scrambled byte, so build the inverse table and run it forwards.
        var mix = [97, 18, 163, 186, 47, 216, 116, 228];
        var inverse = new Uint8Array(256);
        for (var candidate = 0; candidate < 256; candidate++) {
            var plain = 119;
            for (var bit = 0; bit < 8; bit++) if (candidate & (1 << bit)) plain ^= mix[bit];
            inverse[plain] = candidate;
        }
        var stream = new Uint8Array(lengthBytes.length + length);
        stream.set(lengthBytes, 0);
        stream.set(payload, lengthBytes.length);
        var scrambled = new Uint8Array(stream.length);
        var last = 0;
        for (var si = 0; si < stream.length; si++) {
            var code = inverse[(stream[si] ^ last) & 0xff];
            scrambled[si] = code;
            last = code;
        }
        var bitList = [];
        for (si = 0; si < scrambled.length; si++) {
            for (var bk = 0; bk < 8; bk++) bitList.push((scrambled[si] >> bk) & 1);
        }

        var at2 = 0, pos = 0;
        var indicatorSum = 0, bitsNeeded = 1, bytesAvail = 1;
        var lengthBits = lengthBytes.length * 8;
        var switched = false;
        while (pos < bitList.length) {
            if (at2 >= mediaLength) bad("the cover is too small for this payload.");
            var take = Math.floor((indicatorSum + bitsNeeded) / bytesAvail);
            indicatorSum = (indicatorSum + bitsNeeded) % bytesAvail;
            if (take > maxBits) bad("the payload is too large for this carrier's bit depth.");
            var packed = 0;
            for (var t = 0; t < take && pos < bitList.length; t++) packed |= bitList[pos++] << t;
            values[at2] = (values[at2] & ~((1 << take) - 1)) | packed;
            at2++;
            if (!switched && pos === lengthBits) {
                switched = true;
                bitsNeeded = length * 8;
                bytesAvail = mediaLength - lengthBits;
                indicatorSum = Math.floor(bytesAvail / 2);
            }
        }
        writeBack();
        return bytes;
    },

    // SilentEye 0.4.x BMP/WAV plug-ins: a 32-bit little-endian length in the low bits of
    // the used colours (or channels), then a Data blob (format byte 0x35, a stored name,
    // '<' and the message), qCompress'ed and, with a passphrase, AES-CBC encrypted under
    // the tool's fixed key with an MD5-derived IV.
    "SilentEye Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var carrierArg = String(args && args[0] != null ? args[0] : "Auto");
        var bits = Number(args && args[1] != null ? args[1] : 3);
        var positionLabel = String(args && args[2] != null ? args[2] : "Auto");
        var distribution = /INLINE/i.test(String(args && args[3] != null ? args[3] : "")) ? "INLINE" : "EQUI";
        var colors = String(args && args[4] != null ? args[4] : "RGB");
        var channelsArg = Number(args && args[5] != null ? args[5] : 2);
        var passphrase = args && args[6] != null ? String(args[6]) : "";
        function bad(message) {
            throw new Error("SilentEye Hide: " + message);
        }
        if (!isFinite(bits) || Math.floor(bits) !== bits || bits < 1 || bits > 6) {
            bad("choose 1 to 6 bits per colour or channel.");
        }
        function bitsAt(source, start, width) {
            var value = 0;
            for (var k = 0; k < width; k++) {
                var t = start + k;
                var idx = t >> 3;
                if (idx >= source.length) continue;
                value |= ((source[idx] >> (t & 7)) & 1) << k;
            }
            return value;
        }

        var cover = parts.cover;
        var carrier = carrierArg.toUpperCase();
        if (carrier === "AUTO") {
            if (cover.length > 2 && cover[0] === 0x42 && cover[1] === 0x4d) carrier = "BMP";
            else if (cover.length > 12 && cover[0] === 0x52 && cover[1] === 0x49 && cover[2] === 0x46 && cover[3] === 0x46 &&
                cover[8] === 0x57 && cover[9] === 0x41 && cover[10] === 0x56 && cover[11] === 0x45) carrier = "WAV";
            else if (cover.length > 8 && cover[0] === 0x89 && cover[1] === 0x50) carrier = "PNG";
            else if (cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8) carrier = "JPEG";
        }
        if (carrier === "JPEG") bad("the JPEG carrier is not written yet; use a BMP, WAV or PNG cover.");
        if (carrier !== "BMP" && carrier !== "WAV" && carrier !== "PNG") {
            bad("the cover must be a BMP, WAV or PNG file.");
        }

        // The Data blob the extractor parses: format 0x35 keeps a stored file name.
        var fileName = "payload.bin";
        var blob = new Uint8Array(1 + fileName.length + 1 + parts.payload.length);
        blob[0] = 0x35;
        for (var i = 0; i < fileName.length; i++) blob[1 + i] = fileName.charCodeAt(i);
        blob[1 + fileName.length] = 0x3c;
        blob.set(parts.payload, 2 + fileName.length);

        var buffer;
        if (passphrase) {
            var digest = CF_STEGO.md5(CF_HIDE.utf8Encode(passphrase));
            var hex = "";
            for (var d = 0; d < digest.length; d++) hex += (digest[d] < 16 ? "0" : "") + digest[d].toString(16);
            var iv = CF_HIDE.utf8Encode(hex.slice(0, 16));
            var cipher = CF_HIDE.aesCbcEncrypt(CF_HIDE.pkcsPad(blob, 16),
                CF_HIDE.utf8Encode("Silent Eye Encryption AES256%/.?"), iv);
            buffer = new Uint8Array(1 + cipher.length);
            buffer[0] = 0x32;
            buffer.set(cipher, 1);
        } else {
            buffer = await CF_HIDE.qCompress(blob);
        }

        if (carrier === "WAV") {
            var wav = CF_STEGO.wavStegParse(cover);
            if (wav.bitsPerSample !== 8 && wav.bitsPerSample !== 16) {
                bad("SilentEye's WAV plug-in reads 8- or 16-bit PCM covers.");
            }
            var channelsUsed = Math.floor(channelsArg);
            if (!isFinite(channelsUsed) || channelsUsed < 1) channelsUsed = 2;
            if (channelsUsed > wav.channels) channelsUsed = wav.channels;
            var frames = Math.floor(wav.sampleCount / wav.channels);
            if (!frames) bad("the WAV cover has no complete sample frames.");
            var wavMask = (1 << bits) - 1;
            var headerFrames = Math.ceil(32 / (channelsUsed * bits));
            var wavStart;
            if (positionLabel === "Top / beginning") wavStart = 0;
            else wavStart = frames - headerFrames;
            if (wavStart < 0) bad("the WAV cover is too short for SilentEye's header.");

            function setSampleLow(frame, channel, value) {
                var at = wav.dataOffset + (frame * wav.channels + channel) * wav.sampleBytes;
                var index = at + wav.sampleBytes - 1;
                wav.bytes[index] = (wav.bytes[index] & ~wavMask & 0xff) | value;
            }
            var size = buffer.length;
            CF_HIDE.requireCapacity(size * 8, Math.floor(frames * channelsUsed * bits / 8) * 8, "SilentEye Hide");
            var headerBitsWritten = 0;
            for (var frame = wavStart; frame < frames && headerBitsWritten < 32; frame++) {
                for (var hc = 0; hc < channelsUsed && headerBitsWritten < 32; hc++) {
                    setSampleLow(frame, hc, bitsAt([size & 0xff, (size >>> 8) & 0xff, (size >>> 16) & 0xff, (size >>> 24) & 0xff], headerBitsWritten, bits));
                    headerBitsWritten += bits;
                }
            }
            var sampleDataNeed = Math.ceil((size * 8) / (channelsUsed * bits));
            var wavStep = 1;
            if (distribution === "EQUI") {
                wavStep = Math.floor(frames / sampleDataNeed);
                if (wavStep <= 0) wavStep = 1;
            }
            var dataFrame = wavStart === 0 ? headerFrames : 0;
            var wavBits = 0;
            var wavTotal = size * 8;
            while (dataFrame < frames && wavBits < wavTotal) {
                for (var dc = 0; dc < channelsUsed && wavBits < wavTotal; dc++) {
                    setSampleLow(dataFrame, dc, bitsAt(buffer, wavBits, bits));
                    wavBits += bits;
                }
                dataFrame += wavStep;
            }
            if (wavBits < wavTotal) bad("the WAV cover is too small for this payload.");
            return cover;
        }

        var width, height, pixels, writeBack;
        var pngRgba = null;
        if (carrier === "BMP") {
            var bmpImage = CF_STEGO.silentEyeReadBmp(cover);
            width = bmpImage.width;
            height = bmpImage.height;
            pixels = bmpImage.pixels;
            var bmpOffset = CF_HIDE.readLE32(cover, 10);
            var bmpBpp = CF_HIDE.readLE16(cover, 28);
            if (bmpBpp !== 24 && bmpBpp !== 32) {
                bad("a palette BMP cover is not written; use a 24- or 32-bit BMP or a PNG.");
            }
            var bmpTopDown = (CF_HIDE.readLE32(cover, 22) | 0) < 0;
            var bmpRowSize = Math.floor((bmpBpp * width + 31) / 32) * 4;
            writeBack = function () {
                var pixelBytes = bmpBpp / 8;
                for (var y = 0; y < height; y++) {
                    var sourceRow = bmpTopDown ? y : height - 1 - y;
                    var rowAt = bmpOffset + sourceRow * bmpRowSize;
                    for (var x = 0; x < width; x++) {
                        var at = rowAt + x * pixelBytes;
                        var out = (y * width + x) * 3;
                        cover[at + 2] = pixels[out];
                        cover[at + 1] = pixels[out + 1];
                        cover[at] = pixels[out + 2];
                    }
                }
            };
        } else {
            var png = await CF_STEGO.decodeImage(cover, {
                premultiplyAlpha: "none",
                colorSpaceConversion: "none"
            });
            width = png.width;
            height = png.height;
            pngRgba = new Uint8Array(png.data);
            pixels = new Uint8Array(width * height * 3);
            for (var r = 0, p3 = 0; r < pngRgba.length; r += 4, p3 += 3) {
                pixels[p3] = pngRgba[r];
                pixels[p3 + 1] = pngRgba[r + 1];
                pixels[p3 + 2] = pngRgba[r + 2];
            }
            writeBack = function () {
                for (var q = 0, q3 = 0; q < pngRgba.length; q += 4, q3 += 3) {
                    pngRgba[q] = pixels[q3];
                    pngRgba[q + 1] = pixels[q3 + 1];
                    pngRgba[q + 2] = pixels[q3 + 2];
                }
            };
        }

        var used = [];
        for (var c = 0; c < 3; c++) {
            if (colors.toUpperCase().indexOf("RGB"[c]) >= 0) used.push(c);
        }
        if (!used.length) used = [0, 1, 2];
        var colorsUsed = used.length;
        var mask = (1 << bits) - 1;
        var headerPixels = Math.ceil(32 / (colorsUsed * bits));
        var position = "TOP";
        if (positionLabel === "Bottom / ending") position = "BOTTOM";
        else if (positionLabel === "Signature (BMP/JPEG)" || positionLabel === "Auto") position = "SIGNATURE";
        var startX = 0, startY = 0;
        if (position === "BOTTOM") {
            startX = Math.abs(headerPixels - width) % width;
            startY = height - Math.ceil((startX + headerPixels - 1) / width);
        } else if (position === "SIGNATURE") {
            startX = Math.floor(width * 0.95);
            startY = Math.floor(height * 0.95);
            if (((width - startX) + (height - startY) * width) < headerPixels) {
                bad("the cover is too small for SilentEye's signature header position.");
            }
        }
        var endX = (startX + headerPixels - 1) % width;
        var endY = startY + Math.floor((startX + headerPixels - 1) / width);

        var payloadSize = buffer.length;
        CF_HIDE.requireCapacity(payloadSize * 8,
            Math.floor(bits * colorsUsed * (width * height - headerPixels) / 8) * 8, "SilentEye Hide");
        var sizeBytes = [payloadSize & 0xff, (payloadSize >>> 8) & 0xff,
            (payloadSize >>> 16) & 0xff, (payloadSize >>> 24) & 0xff];

        var written = 0;
        var hx = startX, hy = startY;
        while (hx < width && hy < height && written < 32) {
            for (var hi = 0; hi < used.length && written < 32; hi++) {
                var value = bitsAt(sizeBytes, written, bits);
                var cell = (hy * width + hx) * 3 + used[hi];
                pixels[cell] = (pixels[cell] & ~mask & 0xff) | value;
                written += bits;
            }
            if (hx === width - 1) hy++;
            hx = (hx + 1) % width;
        }

        var nbPixelAvailable = width * height - headerPixels;
        var nbPixelData = Math.ceil((payloadSize * 8) / (colorsUsed * bits));
        var step = 1;
        if (distribution === "EQUI") {
            step = Math.floor(nbPixelAvailable / nbPixelData);
            if (step <= 0) step = 1;
        }
        var blockWidth = 0, blockHeight = 0, blockInnerPos = 0;
        if (step >= 9) {
            var squareLength = Math.floor(Math.sqrt(step));
            var ratio = 0;
            if (width < height) {
                ratio = width / height;
                ratio *= 1 / (ratio * 2);
                blockWidth = Math.ceil(squareLength * ratio);
                blockHeight = Math.ceil(blockWidth / ratio);
            } else {
                ratio = height / width;
                ratio *= 1 / (ratio * 2);
                blockHeight = Math.ceil(squareLength * ratio);
                blockWidth = Math.ceil(blockHeight / ratio);
            }
            var posX = Math.floor(blockWidth / 2);
            var posY = Math.floor(blockHeight / 2);
            blockInnerPos = posX <= posY ? posX : posY;
        }
        function insideHeader(px, py) {
            if (startY === endY) return py === startY && px >= startX && px <= endX;
            return (py === startY && px >= startX) ||
                (py === endY && px <= endX) ||
                (py > startY && py < endY);
        }
        function nextPosition(px, py, move) {
            var nextX = px + (move >= 9 ? blockWidth : move);
            var nextY = py;
            if (nextX >= width) nextY += move >= 9 ? blockHeight : Math.floor(nextX / width);
            return {x: nextX % width, y: nextY};
        }

        var pos = position === "TOP" ? {x: hx, y: hy} : {x: 0, y: 0};
        if (step >= 9) pos = {x: blockInnerPos, y: blockInnerPos};
        var dataBits = 0;
        var totalBits = payloadSize * 8;
        while (pos.x < width && pos.y < height && dataBits < totalBits) {
            if (insideHeader(pos.x, pos.y)) {
                pos = nextPosition(endX, endY, 1);
                continue;
            }
            for (var di = 0; di < used.length && dataBits < totalBits; di++) {
                var cellValue = bitsAt(buffer, dataBits, bits);
                var cellIndex = (pos.y * width + pos.x) * 3 + used[di];
                pixels[cellIndex] = (pixels[cellIndex] & ~mask & 0xff) | cellValue;
                dataBits += bits;
            }
            if (dataBits < totalBits) pos = nextPosition(pos.x, pos.y, step);
        }
        if (dataBits < totalBits) bad("the cover is too small for this payload.");
        writeBack();
        return carrier === "PNG" ? CF_HIDE.writePng(width, height, pngRgba) : cover;
    },

    // WavSteg (stego-lsb 1.7.4): the payload goes into the low n bits of each sample's
    // last little-endian byte, most-significant bit first. The extractor needs the same
    // "Bytes to recover" it was given when hiding, or zero to read the whole carrier.
    "WavSteg Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var lsb = Number(args && args[0] != null ? args[0] : 1);
        function bad(message) {
            throw new Error("WavSteg Hide: " + message);
        }
        if (!isFinite(lsb) || Math.floor(lsb) !== lsb || lsb < 1 || lsb > 8) {
            bad("choose 1 to 8 LSBs per sample.");
        }
        var wav = CF_STEGO.wavStegParse(parts.cover);
        var payload = parts.payload;
        CF_HIDE.requireCapacity(payload.length * 8, Math.floor(wav.sampleCount * lsb / 8) * 8, "WavSteg Hide");
        var bitIndex = 0;
        var totalBits = payload.length * 8;
        for (var i = 0; i < wav.sampleCount && bitIndex < totalBits; i++) {
            var at = wav.dataOffset + (i + 1) * wav.sampleBytes - 1;
            var low = wav.bytes[at];
            for (var b = lsb - 1; b >= 0 && bitIndex < totalBits; b--) {
                var bit = (payload[bitIndex >> 3] >> (7 - (bitIndex & 7))) & 1;
                low = (low & ~(1 << b) & 0xff) | (bit << b);
                bitIndex++;
            }
            wav.bytes[at] = low;
        }
        return parts.cover;
    },

    // HiddenWave: one message bit in the low bit of every PCM data byte, eight bits a
    // character, most-significant first, with the vendor's "###" terminator.
    "HiddenWave Extract": function (input) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var wav = CF_STEGO.wavStegParse(parts.cover, "HiddenWave");
        var payload = parts.payload;
        var capacity = wav.sampleCount * wav.sampleBytes;
        CF_HIDE.requireCapacity((payload.length + 3) * 8, capacity, "HiddenWave Hide");
        var at = 0;
        var i;
        var b;
        for (i = 0; i < payload.length; i++) {
            for (b = 7; b >= 0; b--) {
                var cell = wav.dataOffset + at;
                wav.bytes[cell] = (wav.bytes[cell] & 0xfe) | ((payload[i] >> b) & 1);
                at++;
            }
        }
        for (var hash = 0; hash < 3; hash++) {
            for (b = 7; b >= 0; b--) {
                var hashCell = wav.dataOffset + at;
                wav.bytes[hashCell] = (wav.bytes[hashCell] & 0xfe) | ((35 >> b) & 1);
                at++;
            }
        }
        return parts.cover;
    },

    // StegoSuite 0.9.4's LSB carrier: a deflate-compressed block stream (message and file
    // blocks), a 16-byte salt and AES-256-CTR under the PBKDF2-HMAC-SHA1 password key, with
    // a 24-bit length header, written into the low bits of the R, G and B samples of the
    // password-shuffled non-homogeneous points.
    "StegoSuite Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var carrierArg = String(args && args[0] != null ? args[0] : "Auto");
        var password = args && args[1] != null ? String(args[1]) : "";
        function bad(message) {
            throw new Error("StegoSuite Hide: " + message);
        }
        var cover = parts.cover;
        var kind = carrierArg.toUpperCase();
        if (kind === "AUTO") {
            if (cover.length > 2 && cover[0] === 0x42 && cover[1] === 0x4d) kind = "BMP";
            else if (cover.length > 8 && cover[0] === 0x89 && cover[1] === 0x50) kind = "PNG";
            else if (cover.length > 4 && cover[0] === 0x47 && cover[1] === 0x49 && cover[2] === 0x46) kind = "GIF";
            else if (cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8) kind = "JPEG";
        }
        if (kind === "GIF") bad("the GIF palette carrier is not written yet; use a BMP or PNG cover.");
        if (kind === "JPEG") bad("the JPEG F5 carrier is not written yet; use a BMP or PNG cover.");
        if (kind !== "BMP" && kind !== "PNG") bad("the cover must be a BMP or PNG file.");

        // A file block keeps the bytes exactly; a message block would pass the payload
        // through the extractor's UTF-8 decode and break anything that is not text.
        var message = parts.payload;
        var fileName = "payload.bin";
        var blockSize = 4 + fileName.length + message.length;
        var block = new Uint8Array(5 + blockSize);
        block[0] = 1;
        block[1] = (blockSize >>> 24) & 0xff;
        block[2] = (blockSize >>> 16) & 0xff;
        block[3] = (blockSize >>> 8) & 0xff;
        block[4] = blockSize & 0xff;
        block[5] = 0;
        block[6] = 0;
        block[7] = 0;
        block[8] = fileName.length;
        for (var nameAt = 0; nameAt < fileName.length; nameAt++) block[9 + nameAt] = fileName.charCodeAt(nameAt);
        block.set(message, 9 + fileName.length);
        var packed = await CF_HIDE.zlibDeflate(block);
        var salt = CF_HIDE.randomBytes(16);
        var key = await CF_STEGO.pbkdf2Sha1(CF_HIDE.utf8Encode(password), salt, 65536, 32);
        var cipher = CF_STEGO.stegcloakAesCtr(packed, key, new Uint8Array(16));
        var payload = new Uint8Array(16 + cipher.length);
        payload.set(salt, 0);
        payload.set(cipher, 16);

        var image = null;
        if (kind === "BMP") {
            try {
                image = await CF_STEGO.decodeImage(cover);
            } catch (err) {
                image = CF_STEGO.stegosuiteBmpRgba(cover);
            }
        } else {
            image = await CF_STEGO.decodeImage(cover, {
                premultiplyAlpha: "none",
                colorSpaceConversion: "none"
            });
        }
        if (!image || !image.width || !image.height || !image.data) bad("the cover did not decode as an image.");
        var width = image.width;
        var height = image.height;
        var data = new Uint8Array(image.data);

        var filtered = CF_STEGO.stegosuiteHomogeneousPoints(width, height, data);
        var points = CF_STEGO.stegosuitePointOrder(width, height, filtered, password);
        var header = payload.length + 3;
        var totalBits = 24 + payload.length * 8;
        CF_HIDE.requireCapacity(totalBits, points.length * 3, "StegoSuite Hide");

        function bitAt(index) {
            if (index < 24) return (header >>> (23 - index)) & 1;
            var payloadBit = index - 24;
            return (payload[payloadBit >> 3] >> (7 - (payloadBit & 7))) & 1;
        }
        var pointAt = 0;
        var channel = 0;
        for (var bitIndex = 0; bitIndex < totalBits; bitIndex++) {
            var point = points[pointAt];
            if (point === undefined) bad("the cover ran out of StegoSuite points before the payload was complete.");
            data[point * 4 + channel] = (data[point * 4 + channel] & 0xfe) | bitAt(bitIndex);
            if (++channel === 3) {
                channel = 0;
                pointAt++;
            }
        }

        if (kind === "BMP") {
            var bmpOffset = CF_HIDE.readLE32(cover, 10);
            var bmpBpp = CF_HIDE.readLE16(cover, 28);
            if (bmpBpp !== 24 && bmpBpp !== 32) bad("a palette BMP cover is not written; use a 24- or 32-bit BMP or a PNG.");
            var topDown = (CF_HIDE.readLE32(cover, 22) | 0) < 0;
            var rowSize = Math.floor((bmpBpp * width + 31) / 32) * 4;
            var pixelBytes = bmpBpp / 8;
            for (var y = 0; y < height; y++) {
                var sourceRow = topDown ? y : height - 1 - y;
                var rowAt = bmpOffset + sourceRow * rowSize;
                for (var x = 0; x < width; x++) {
                    var at = rowAt + x * pixelBytes;
                    var out = (y * width + x) * 4;
                    cover[at + 2] = data[out];
                    cover[at + 1] = data[out + 1];
                    cover[at] = data[out + 2];
                }
            }
            return cover;
        }
        return CF_HIDE.writePng(width, height, data);
    },

    // StegX 1.1.0 (Heisenberk): a common signature block appended to the carrier, with the
    // payload shuffled and XORed by the password-seeded LCG. The Hide direction uses the
    // EOF algorithm (a JUNK chunk for AVI), which fits any cover size.
    "StegX Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var carrierArg = String(args && args[0] != null ? args[0] : "Auto");
        var password = args && args[1] != null ? String(args[1]) : "";
        function bad(message) {
            throw new Error("StegX Hide: " + message);
        }
        var cover = parts.cover;
        var payload = parts.payload;
        var kind = carrierArg.toUpperCase();
        if (kind === "AUTO") {
            if (cover.length >= 4 && cover[0] === 0x49 && cover[1] === 0x44 && cover[2] === 0x33) kind = "MP3";
            else if (cover.length >= 12 && cover[0] === 0x52 && cover[1] === 0x49 && cover[2] === 0x46 && cover[3] === 0x46) {
                if (cover[8] === 0x57 && cover[9] === 0x41 && cover[10] === 0x56 && cover[11] === 0x45) kind = "WAV";
                else if (cover[8] === 0x41 && cover[9] === 0x56 && cover[10] === 0x49 && cover[11] === 0x20) kind = "AVI";
            } else if (cover.length >= 4 && cover[0] === 0x46 && cover[1] === 0x4c && cover[2] === 0x56 && cover[3] === 1) kind = "FLV";
            else if (cover.length >= 2 && cover[0] === 0x42 && cover[1] === 0x4d) kind = "BMP";
            else if (cover.length >= 8 && cover[0] === 0x89 && cover[1] === 0x50 && cover[2] === 0x4e && cover[3] === 0x47) kind = "PNG";
            else if (cover.length >= 4 && (cover[0] & 0xff) === 0xff && (cover[1] & 0xe0) === 0xe0) kind = "MP3";
        }
        if (kind !== "BMP" && kind !== "PNG" && kind !== "WAV" && kind !== "AVI" && kind !== "FLV" && kind !== "MP3") {
            bad("the cover must be a BMP, PNG, WAV, AVI, FLV or MP3 file.");
        }
        // EOF for every carrier; AVI's signature lives in its RIFF-end JUNK chunk.
        var algo = kind === "AVI" ? 4 : 1;
        var built = CF_STEGO.stegxBuildSignature(algo, payload.length, "payload.bin", password);
        var body = CF_STEGO.stegxEncodePayload(payload, built.password);
        var block = new Uint8Array(built.block.length + body.length);
        block.set(built.block, 0);
        block.set(body, built.block.length);

        function splice(source, at, insert) {
            var out = new Uint8Array(source.length + insert.length);
            out.set(source.subarray(0, at), 0);
            out.set(insert, at);
            out.set(source.subarray(at), at + insert.length);
            return out;
        }

        if (kind === "AVI") {
            var riffSize = CF_HIDE.readLE32(cover, 4);
            var aviOffset = riffSize + 8;
            if (aviOffset < 12 || aviOffset > cover.length) bad("the AVI cover's RIFF size points outside the file.");
            CF_HIDE.writeLE32(cover, 4, riffSize + 4);
            var marked = new Uint8Array(4 + block.length);
            marked[0] = 0x4a;
            marked[1] = 0x55;
            marked[2] = 0x4e;
            marked[3] = 0x4b;
            marked.set(block, 4);
            return splice(cover, aviOffset, marked);
        }

        var offset;
        if (kind === "BMP") offset = CF_HIDE.readLE32(cover, 2);
        else if (kind === "PNG") offset = CF_STEGO.stegxPngInfo(cover).signatureOffset;
        else if (kind === "WAV") offset = CF_STEGO.stegxWavInfo(cover).signatureOffset;
        else if (kind === "FLV") offset = CF_STEGO.stegxFlvInfo(cover).signatureOffset;
        else offset = CF_STEGO.stegxMp3Info(cover).signatureOffset;
        if (!(offset >= 0) || offset > cover.length) bad("the cover's signature offset is outside the file.");
        return offset === cover.length ? CF_HIDE.appendEof(cover, block) : splice(cover, offset, block);
    },

    // HStego 0.6.1 spatial carrier: the scrypt-derived session, AES-EAX header and payload,
    // and the two-layer STC embed. Only the PNG carrier is written for now.
    "HStego Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var carrierArg = String(args && args[0] != null ? args[0] : "Auto");
        var password = args && args[1] != null ? String(args[1]) : "";
        function bad(message) {
            throw new Error("HStego Hide: " + message);
        }
        if (typeof CF_HSTEGO === "undefined" || !CF_HSTEGO || typeof CF_HSTEGO.hideSpatial !== "function") {
            bad("the HStego runtime is not loaded.");
        }
        var cover = parts.cover;
        var kind = carrierArg.toUpperCase();
        if (kind === "AUTO") {
            if (cover.length >= 8 && cover[0] === 0x89 && cover[1] === 0x50) kind = "PNG";
            else if (cover.length >= 2 && cover[0] === 0x50 && (cover[1] === 0x35 || cover[1] === 0x32)) kind = "PGM";
            else if (cover.length >= 4 && ((cover[0] === 0x49 && cover[1] === 0x49) || (cover[0] === 0x4d && cover[1] === 0x4d))) kind = "TIFF";
            else if (cover.length >= 2 && cover[0] === 0xff && cover[1] === 0xd8) kind = "JPEG";
        }
        if (kind !== "PNG") {
            bad("only the PNG carrier is written in the Hide direction for now; PGM, TIFF and JPEG are read only.");
        }
        var result = await CF_HSTEGO.hideSpatial(cover, password, parts.payload);
        var pixels = result.width * result.height;
        var rgba = new Uint8Array(pixels * 4);
        for (var i = 0; i < pixels; i++) {
            var r = result.planes[0] ? result.planes[0][i] : 0;
            rgba[i * 4] = r;
            rgba[i * 4 + 1] = result.planes[1] ? result.planes[1][i] : r;
            rgba[i * 4 + 2] = result.planes[2] ? result.planes[2][i] : r;
            rgba[i * 4 + 3] = result.planes[3] ? result.planes[3][i] : 255;
        }
        return CF_HIDE.writePng(result.width, result.height, rgba);
    },

    // StegX 2.x (Delta-Sec): a PNG carrier with the Argon2id position material, the
    // 16-byte HMAC sentinel, the v3 header and the AES-256-GCM ciphertext, or the legacy
    // v1 layout when the "Try legacy v1" option is on.
    "StegX (Delta-Sec) Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        var legacy = Boolean(args && args[1]);
        function bad(message) {
            throw new Error("StegX (Delta-Sec) Hide: " + message);
        }
        if (typeof CF_STEGX === "undefined" || !CF_STEGX || typeof CF_STEGX.hide !== "function") {
            bad("the StegX runtime is not loaded.");
        }
        var cover = parts.cover;
        if (!(cover.length >= 8 && cover[0] === 0x89 && cover[1] === 0x50 && cover[2] === 0x4e && cover[3] === 0x47)) {
            bad("the cover must be a PNG file (StegX 2.x writes PNG carriers only).");
        }
        if (!password) bad("StegX has no empty-password mode; enter a password.");
        var work = await CF_STEGX.hide(cover, password, parts.payload, {legacy: legacy, name: "payload.bin"});
        var pixels = work.width * work.height;
        var rgba = new Uint8Array(pixels * 4);
        for (var i = 0; i < pixels; i++) {
            var r = work.planes[0] ? work.planes[0][i] : 0;
            rgba[i * 4] = r;
            rgba[i * 4 + 1] = work.planes[1] ? work.planes[1][i] : r;
            rgba[i * 4 + 2] = work.planes[2] ? work.planes[2][i] : r;
            rgba[i * 4 + 3] = 255;
        }
        return CF_HIDE.writePng(work.width, work.height, rgba);
    },

    // JSteg (Derek Upham): a 5-bit length-field width, the length, then the payload, all
    // MSB-first in the low bits of the quantised coefficients that are neither 0 nor +1.
    "JSteg Extract": function (input) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var cover = parts.cover;
        if (!(cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8)) {
            throw new Error("JSteg Hide: the cover must be a JPEG file.");
        }
        var decoded = cfDecodeJpegCoefficients(cover);
        CF_STEGO.jstegEncode(decoded, parts.payload);
        return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
    },

    // JSteg-Shell: the same JSteg payload with a cMk5 trailer, and the RC4-40 layer over
    // the whole thing when a password is given.
    "JSteg-Shell Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        var cover = parts.cover;
        if (!(cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8)) {
            throw new Error("JSteg-Shell Hide: the cover must be a JPEG file.");
        }
        var decoded = cfDecodeJpegCoefficients(cover);
        CF_STEGO.jstegShellEncode(decoded, parts.payload, password);
        return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
    },

    // F5: the matrix parameter is 0 (plain LSBs) in this direction; the payload and the
    // 32-bit header go into the password-permuted coefficients with the stream's XOR pads.
    "F5 Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "abc123";
        var cover = parts.cover;
        if (!(cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8)) {
            throw new Error("F5 Hide: the cover must be a JPEG file.");
        }
        var decoded = cfDecodeJpegCoefficients(cover);
        CF_STEGO.f5Encode(decoded, password, 0, parts.payload);
        return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
    },

    // JPHide/JPSeek 0.5/0.51: the two Blowfish header blocks and the payload, written into
    // the coefficients the JPSeek scan picks.
    "JPHide / JPSeek Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var passphrase = args && args[0] != null ? String(args[0]) : "";
        var cover = parts.cover;
        if (!(cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8)) {
            throw new Error("JPHide Hide: the cover must be a JPEG file.");
        }
        var decoded = cfDecodeJpegCoefficients(cover);
        CF_STEGO.jphideEncode(decoded, passphrase, parts.payload);
        return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
    },

    // OutGuess 0.2: the coefficient-parity bitmap, the RC4-keyed iterator and the 16-bit
    // seed/length header, with the optional Golay error correction.
    "OutGuess Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var key = args && args[0] != null ? String(args[0]) : "";
        var errorCorrection = Boolean(args && args[1]);
        var cover = parts.cover;
        if (!(cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8)) {
            throw new Error("OutGuess Hide: the cover must be a JPEG file.");
        }
        var decoded = cfDecodeJpegCoefficients(cover);
        CF_STEGO.outguessEncode(decoded, key, errorCorrection, parts.payload);
        return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
    },

    // steghide 0.5.1/0.6.0: the default aes-256-cbc layer (or none) over the EmbData block,
    // written into the JPEG coefficient parities the passphrase selector picks.
    "Steghide Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var passphrase = args && args[0] != null ? String(args[0]) : "";
        var cover = parts.cover;
        function bad(message) {
            throw new Error("Steghide Hide: " + message);
        }
        var kind = "";
        if (cover.length >= 2 && cover[0] === 0xff && cover[1] === 0xd8) kind = "JPEG";
        else if (cover.length >= 2 && cover[0] === 0x42 && cover[1] === 0x4d) kind = "BMP";
        else if (cover.length >= 12 && cover[0] === 0x52 && cover[1] === 0x49 && cover[2] === 0x46 && cover[3] === 0x46 &&
            cover[8] === 0x57 && cover[9] === 0x41 && cover[10] === 0x56 && cover[11] === 0x45) kind = "WAV";
        else if (cover.length >= 4 && cover[0] === 0x2e && cover[1] === 0x73 && cover[2] === 0x6e && cover[3] === 0x64) kind = "AU";
        if (!kind) bad("the cover must be a JPEG, BMP, WAV or AU file.");
        // An empty passphrase writes the -e none layout (no encryption at all).
        var noEncryption = passphrase === "";
        if (kind === "JPEG") {
            var decoded = cfDecodeJpegCoefficients(cover);
            await CF_STEGO.steghideEncodeJpeg(decoded, passphrase, parts.payload, noEncryption);
            return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
        }
        var carrier = CF_STEGO.steghideCarrierRefs(kind, cover);
        await CF_STEGO.steghideEmbedInto(carrier, passphrase, parts.payload, noEncryption);
        return cover;
    },

    // stegpy 0.2.0: the stegv3 message (optionally behind the Fernet layer) written one
    // bit per carrier value into the PNG/BMP/WebP RGB values, the WAV bytes after the
    // first 10,000, or the JPEG's quantised DCT coefficients.
    "Stegpy Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var carrierArg = String(args && args[0] != null ? args[0] : "Auto").toUpperCase();
        var password = args && args[1] != null ? String(args[1]) : "";
        function bad(message) {
            throw new Error("Stegpy Hide: " + message);
        }
        var cover = parts.cover;
        var isPng = cover.length > 8 && cover[0] === 0x89 && cover[1] === 0x50;
        var isJpeg = cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8;
        var isWav = cover.length > 12 && cover[0] === 0x52 && cover[1] === 0x49 && cover[2] === 0x46 && cover[3] === 0x46 &&
            cover[8] === 0x57 && cover[9] === 0x41 && cover[10] === 0x56 && cover[11] === 0x45;
        var isBmp = cover.length > 2 && cover[0] === 0x42 && cover[1] === 0x4d;
        var isWebp = cover.length > 12 && cover[0] === 0x52 && cover[1] === 0x49 && cover[2] === 0x46 && cover[3] === 0x46 &&
            cover[8] === 0x57 && cover[9] === 0x45 && cover[10] === 0x42 && cover[11] === 0x50;
        var kind = carrierArg;
        if (kind === "AUTO") {
            if (isPng) kind = "PNG";
            else if (isJpeg) kind = "JPEG";
            else if (isWav) kind = "WAV";
            else if (isBmp) kind = "BMP";
            else if (isWebp) kind = "WEBP";
            else bad("the cover must be a PNG, BMP, WebP, WAV or JPEG file.");
        }
        if (kind === "VIDEO") bad("the video carrier is not written yet; use a PNG, BMP, WebP, WAV or JPEG cover.");
        if (kind === "GIF") bad("the GIF carrier is not written yet; use a PNG, BMP, WebP, WAV or JPEG cover.");
        var data = await CF_STEGO.stegpyMessage(parts.payload, password);

        if (kind === "JPEG") {
            if (!isJpeg) bad("the cover is not a JPEG file.");
            var decoded = cfDecodeJpegCoefficients(cover);
            var refs = CF_STEGO.stegpyJpegRefs(decoded);
            if (refs.length < 64) bad("this JPEG has too few DCT coefficients for a stegpy message.");
            // The first coefficient's low bits say how many bits per value: zero means one.
            var first = refs[0][0][refs[0][1]] | 0;
            var firstAbs = first < 0 ? -first : first;
            var adjusted = (firstAbs & ~3) | 0;
            if (adjusted === 0) adjusted = 4;
            refs[0][0][refs[0][1]] = first < 0 ? -adjusted : adjusted;
            var values = new Uint8Array(refs.length - 1);
            for (var r = 1; r < refs.length; r++) {
                var v = refs[r][0][refs[r][1]] | 0;
                values[r - 1] = v < 0 ? -v : v;
            }
            CF_STEGO.stegpyWriteBits(values, data, 0);
            for (r = 1; r < refs.length; r++) {
                var current = refs[r][0][refs[r][1]] | 0;
                var magnitude = current < 0 ? -current : current;
                var next = (magnitude & ~1) | (values[r - 1] & 1);
                if (next === 0) next = 2;
                refs[r][0][refs[r][1]] = current < 0 ? -next : next;
            }
            return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
        }

        if (kind === "WAV") {
            if (!isWav) bad("the cover is not a RIFF/WAVE file.");
            if (cover.length <= 10000) bad("this WAV is too short: stegpy leaves the first 10,000 bytes alone.");
            var wavValues = new Uint8Array(cover.length - 10000);
            for (var i = 0; i < wavValues.length; i++) wavValues[i] = cover[10000 + i];
            if (wavValues.length < 64) bad("this WAV is too small for a stegpy message.");
            // The first value's bits 4 and 5 hold the bit-count code: clear them for one bit.
            wavValues[0] = wavValues[0] & ~48 & 0xff;
            CF_STEGO.stegpyWriteBits(wavValues, data, 0);
            for (i = 0; i < wavValues.length; i++) cover[10000 + i] = wavValues[i];
            return cover;
        }

        if (kind === "PNG" && !isPng) bad("the cover is not a PNG file.");
        if (kind === "BMP" && !isBmp) bad("the cover is not a BMP file.");
        if (kind === "WEBP" && !isWebp) bad("the cover is not a WebP file.");
        var image = await CF_STEGO.decodeImage(cover, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none"
        });
        if (!image || !image.width || !image.height || !image.data) bad("the cover did not decode as an image.");
        var rgba = new Uint8Array(image.data);
        var pixels = image.width * image.height;
        var values2 = new Uint8Array(pixels * 3);
        for (var p = 0, at = 0; p < pixels; p++, at += 3) {
            values2[at] = rgba[p * 4];
            values2[at + 1] = rgba[p * 4 + 1];
            values2[at + 2] = rgba[p * 4 + 2];
        }
        if (values2.length < 64) bad("this image is too small for a stegpy message.");
        values2[0] = values2[0] & ~48 & 0xff;
        CF_STEGO.stegpyWriteBits(values2, data, 0);
        for (p = 0, at = 0; p < pixels; p++, at += 3) {
            rgba[p * 4] = values2[at];
            rgba[p * 4 + 1] = values2[at + 1];
            rgba[p * 4 + 2] = values2[at + 2];
        }
        return CF_HIDE.writePng(image.width, image.height, rgba);
    },

    // Steg 1.0 (geezee): three bits per space-like character, MSB first, with a NUL byte
    // ending the message. The carrier string is the space characters alone.
    "Steg Extract": function (input) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var spaces = [32, 160, 8195, 8194, 8192, 8196, 8197, 8200];
        var payload = parts.payload;
        var bits = [];
        var i, b;
        for (i = 0; i < payload.length; i++) {
            for (b = 7; b >= 0; b--) bits.push((payload[i] >> b) & 1);
        }
        // A NUL byte ends the message in the reader; pad the last group of three.
        for (b = 7; b >= 0; b--) bits.push(0);
        while (bits.length % 3) bits.push(0);
        var text = "";
        for (i = 0; i < bits.length; i += 3) {
            text += String.fromCharCode(spaces[(bits[i] << 2) | (bits[i + 1] << 1) | bits[i + 2]]);
        }
        return text;
    },

    // zwsp-steg 1.0.1: every UTF-16 code unit of the message becomes eleven base-3 digits
    // (the 3-symbol alphabet) or seven base-5 digits (the full alphabet), written as
    // zero-width characters.
    "zwsp-steg Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var mode = "Auto";
        if (args && args[0] != null) mode = /5-symbol|full/i.test(String(args[0])) ? "5" : /3-symbol|ZWSP/i.test(String(args[0])) ? "3" : "Auto";
        var text = CF_HIDE.utf8Decode(parts.payload);
        // "Auto" writes the 3-symbol alphabet, which every reader understands.
        var full = mode === "5";
        var alphabet = full
            ? ["\u200b", "\u200c", "\u200d", "\u200e", "\u200f"]
            : ["\u200b", "\u200c", "\u200d"];
        var base = full ? 5 : 3;
        var width = full ? 7 : 11;
        var out = "";
        for (var i = 0; i < text.length; i++) {
            var code = text.charCodeAt(i);
            var digits = "";
            for (var digitsAt = 0; digitsAt < width; digitsAt++) {
                digits = (code % base) + digits;
                code = Math.floor(code / base);
            }
            for (var d = 0; d < digits.length; d++) out += alphabet[Number(digits.charAt(d))];
        }
        return out;
    },

    // SNOW 20130616: the message bits travel in the number of spaces between the tabs of
    // a line's trailing whitespace, three bits per group. The -C Huffman layer is not
    // written; the password's ICE keystream is symmetric, so the reader's decryptor does
    // the encrypting here too.
    "SNOW Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        var compressed = Boolean(args && args[1]);
        if (compressed) {
            throw new Error("SNOW Hide: the Compressed (-C) option is not written yet; leave it off.");
        }
        var payload = parts.payload;
        var bits = [];
        var i, b;
        for (i = 0; i < payload.length; i++) {
            for (b = 7; b >= 0; b--) bits.push((payload[i] >> b) & 1);
        }
        while (bits.length % 3) bits.push(0);
        var transform = CF_STEGO.snowEncryptor(password);
        var line = "\t";
        for (i = 0; i < bits.length; i += 3) {
            var value = 0;
            for (var k = 0; k < 3; k++) value |= transform(bits[i + k]) << k;
            line += "        ".slice(0, value) + "\t";
        }
        return line;
    },

    // PDFStego (aagallag): AES-128-GCM over the payload, base64'd into a hex comment inside a
    // content stream, the way the reader scans for it.
    "PDFStego Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        function bad(message) {
            throw new Error("PDFStego Hide: " + message);
        }
        var cover = parts.cover;
        if (!(cover.length > 5 && cover[0] === 0x25 && cover[1] === 0x50 && cover[2] === 0x44 && cover[3] === 0x46 && cover[4] === 0x2d)) {
            bad("the cover must be a PDF file.");
        }
        var source = globalThis.crypto;
        if (!source || !source.subtle) bad("this browser cannot run PDFStego (Web Crypto is missing).");
        var key = await CF_STEGO.pbkdf2Sha1(CF_HIDE.utf8Encode(password), CF_HIDE.utf8Encode("barf"), 10000, 16);
        var cryptoKey = await source.subtle.importKey("raw", key, {name: "AES-GCM"}, false, ["encrypt"]);
        var iv = CF_HIDE.randomBytes(12);
        var sealed = new Uint8Array(await source.subtle.encrypt({name: "AES-GCM", iv: iv, tagLength: 128}, cryptoKey, parts.payload));
        var ciphertext = sealed.subarray(0, sealed.length - 16);
        var tag = sealed.subarray(sealed.length - 16);
        var blob = new Uint8Array(12 + 16 + ciphertext.length);
        blob.set(iv, 0);
        blob.set(tag, 12);
        blob.set(ciphertext, 28);
        var base64 = CF_HIDE.toBase64(blob);
        var content = "BT /F0 0 Tf (" + base64 + ") Tj ET\n";
        var text = "\n% PDFStego payload\n9 0 obj\n<</Length " + content.length + ">>\nstream\n" + content + "endstream\nendobj\n%%EOF\n";
        var extra = CF_HIDE.utf8Encode(text);
        var out = new Uint8Array(cover.length + extra.length);
        out.set(cover, 0);
        out.set(extra, cover.length);
        return out;
    },

    // StegCloak 1.1.1: the message is a literals-only LZUTF8 stream (its bytes are plain
    // literals), byte-complemented, optionally AES-256-CTR encrypted with an HMAC, then
    // four zero-width characters per byte after a mode flag and a compression flag.
    "StegCloak Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        var zwc = ["\u200c", "\u200d", "\u2061", "\u2062", "\u2063", "\u2064"];
        var text = CF_HIDE.utf8Decode(parts.payload);
        var bytes = CF_HIDE.utf8Encode(text);
        var data = new Uint8Array(bytes.length);
        for (var i = 0; i < bytes.length; i++) data[i] = (~bytes[i]) & 0xff;

        var compressed = data;
        var mode = 2;
        if (password) {
            mode = 0;
            var salt = CF_HIDE.randomBytes(8);
            var derived = await CF_STEGO.pbkdf2Sha512(CF_HIDE.utf8Encode(password), salt, 10000, 48);
            var iv = derived.subarray(0, 16);
            var key = derived.subarray(16, 48);
            var mac = await CF_STEGO.hmacSha256(key, data);
            var ciphertext = CF_STEGO.stegcloakAesCtr(data, key, iv);
            compressed = new Uint8Array(8 + 32 + ciphertext.length);
            compressed.set(salt, 0);
            compressed.set(mac, 8);
            compressed.set(ciphertext, 40);
        }

        var stream = zwc[mode];
        for (i = 0; i < compressed.length; i++) {
            var value = compressed[i];
            stream += zwc[(value >>> 6) & 3] + zwc[(value >>> 4) & 3] + zwc[(value >>> 2) & 3] + zwc[value & 3];
        }
        // The reader's first character is the compression flag; symbol 0 means the pair
        // (0, 1), and this stream never uses symbols 4 and 5, so no pair substitution runs.
        return zwc[0] + stream;
    },

    // pdf_hide (Nicolas Canceill): the TJ kerning numerals of a content stream carry the
    // CheckStr, the payload and the FlagStr.
    "pdf_hide Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var key = args && args[0] != null ? String(args[0]) : "";
        var nbits = args && args[1] != null ? args[1] : 4;
        var redundancy = args && args[2] != null ? args[2] : 0.1;
        var improve = Boolean(args && args[3]);
        var custom = Boolean(args && args[4]);
        return CF_STEGO.pdfHideEncode(parts.cover, key, nbits, redundancy, improve, custom, parts.payload);
    },

    // Gifshuffle 2.0: the payload bits (optionally ICE-encrypted) become a factoradic
    // number whose digits unrank to a permutation of the GIF's global colour table.
    "Gifshuffle Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        var compressed = Boolean(args && args[1]);
        var legacyV1 = Boolean(args && args[2]);
        if (compressed) {
            throw new Error("Gifshuffle Hide: the Compressed (-C) option is not written yet; leave it off.");
        }
        var bytes = new Uint8Array(parts.cover);
        if (bytes.length < 13 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) {
            throw new Error("Gifshuffle Hide: the cover must be a GIF file.");
        }
        if (!(bytes[10] & 0x80)) {
            throw new Error("Gifshuffle Hide: the GIF cover has no global colour table.");
        }
        var size = 2 << (bytes[10] & 0x07);
        if (13 + size * 3 > bytes.length) throw new Error("Gifshuffle Hide: the GIF's colour table is truncated.");
        var colors = [];
        var seen = new Set();
        for (var i = 0; i < size; i++) {
            var at = 13 + i * 3;
            var key = (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
            if (!seen.has(key)) {
                seen.add(key);
                colors.push(key);
            }
        }
        if (colors.length !== size) {
            throw new Error("Gifshuffle Hide: the GIF palette must have no repeated colours.");
        }
        var n = colors.length;
        var items = [];
        var text = password;
        var key_ = text ? CF_STEGO.snowIceKey(text) : null;
        var encryptedOrder = Boolean(key_) && !legacyV1;
        for (i = 0; i < n; i++) {
            var item = {rgb: colors[i], pos: i, cipher: null};
            if (encryptedOrder) {
                var block = new Uint8Array(8);
                block[0] = (item.rgb >>> 16) & 0xff;
                block[1] = (item.rgb >>> 8) & 0xff;
                block[2] = item.rgb & 0xff;
                item.cipher = CF_STEGO.snowIceEncryptBlock(key_, block);
            }
            items.push(item);
        }
        // Same sort the reader uses: by ciphertext when the order is encrypted.
        items.sort(function (a, b) {
            if (encryptedOrder) {
                for (var j = 0; j < 8; j++) {
                    if (a.cipher[j] !== b.cipher[j]) return a.cipher[j] - b.cipher[j];
                }
            }
            return a.rgb - b.rgb;
        });

        var payload = parts.payload;
        var bits = [];
        for (i = 0; i < payload.length; i++) {
            for (var b = 7; b >= 0; b--) bits.push((payload[i] >> b) & 1);
        }
        var transform = text ? CF_STEGO.snowEncryptor(text) : function (bit) { return bit; };
        var number = 1n << BigInt(bits.length);
        for (i = 0; i < bits.length; i++) {
            if (transform(bits[i])) number |= 1n << BigInt(i);
        }

        // Unrank the factoradic digits the way the reader ranks them.
        var digits = new Array(n - 1);
        var rest = number;
        for (i = n - 2; i >= 0; i--) {
            var radix = BigInt(n - i);
            digits[i] = Number(rest % radix);
            rest = rest / radix;
        }
        if (rest !== 0n) {
            throw new Error("Gifshuffle Hide: the payload is too large for this GIF's colour table.");
        }
        var order = new Array(n);
        var slots = [];
        for (i = 0; i < n; i++) slots.push(i);
        for (i = 0; i < n - 1; i++) {
            var pick = slots.splice(digits[i], 1)[0];
            order[pick] = items[i].rgb;
        }
        order[slots[0]] = items[n - 1].rgb;
        for (i = 0; i < n; i++) {
            var to = 13 + i * 3;
            bytes[to] = (order[i] >>> 16) & 0xff;
            bytes[to + 1] = (order[i] >>> 8) & 0xff;
            bytes[to + 2] = order[i] & 0xff;
        }
        return bytes;
    },

    // StegoShare 1.01: one PNG share (index 0) holds a 256-byte name block and the payload,
    // each byte XORed with one MD5-keyed byte and written into the eight low bits of three
    // colour channels the key index never touches.
    "StegoShare Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        function bad(message) {
            throw new Error("StegoShare Hide: " + message);
        }
        if (!(parts.cover.length > 8 && parts.cover[0] === 0x89 && parts.cover[1] === 0x50)) {
            bad("the cover must be a PNG image.");
        }
        var image = await CF_STEGO.decodeImage(parts.cover, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none"
        });
        if (!image || !image.width || !image.height || !image.data) bad("the cover did not decode as an image.");
        var rgba = new Uint8Array(image.data);
        var pixels = image.width * image.height;
        var capacity = pixels - 6;
        var name = "payload.bin";
        var block = new Uint8Array(256);
        for (var i = 0; i < 256; i++) block[i] = 0x20;
        for (i = 0; i < name.length && i < 254; i++) block[i] = name.charCodeAt(i);
        block[255] = 0x0a;
        var data = new Uint8Array(256 + parts.payload.length);
        data.set(block, 0);
        data.set(parts.payload, 256);
        if (data.length >= capacity) {
            bad("this image can carry only " + capacity + " bytes; the name block and payload need " + data.length + ".");
        }
        var key = CF_STEGO.stegoshareKey(password);
        var bitsAt = [0, 1, 2, 8, 9, 16, 17, 18];
        var header = [0, 0, (data.length >>> 24) & 0xff, (data.length >>> 16) & 0xff,
            (data.length >>> 8) & 0xff, data.length & 0xff];
        var stream = new Uint8Array(6 + data.length);
        stream.set(header, 0);
        stream.set(data, 6);
        for (i = 0; i < stream.length; i++) {
            var offset = i * 4;
            var pixel = (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2];
            var keyIndex = (((pixel >>> 3) & 1) << 3) | (((pixel >>> 10) & 3) << 1) | ((pixel >>> 19) & 1);
            var value = (stream[i] ^ key[keyIndex]) & 0xff;
            for (var b = 0; b < 8; b++) {
                var at = bitsAt[b];
                pixel = (pixel & ~(1 << at) & 0xffffff) | (((value >> b) & 1) << at);
            }
            rgba[offset] = (pixel >>> 16) & 0xff;
            rgba[offset + 1] = (pixel >>> 8) & 0xff;
            rgba[offset + 2] = pixel & 0xff;
        }
        return CF_HIDE.writePng(image.width, image.height, rgba);
    },

    // wbStego4open 4.3: a three-byte length, a three-character extension and the body, one
    // bit per BMP sample byte (or per nibble low bit for 4-bit bitmaps).
    "wbStego4open Extract": function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var mode = String(args && args[0] != null ? args[0] : "Auto");
        var bytes = new Uint8Array(parts.cover);
        function bad(message) {
            throw new Error("wbStego4open Hide: " + message);
        }
        var bytes = new Uint8Array(parts.cover);
        if (mode === "Text/HTML (compatible)" || mode === "Text (standard)" || mode === "PDF") {
            // Eight tabs and spaces before a line ending carry one byte.
            var text = "";
            for (var ti = 0; ti < bytes.length; ti++) text += String.fromCharCode(bytes[ti]);
            var payload = parts.payload;
            var stream = new Uint8Array(6 + payload.length);
            var size = 3 + payload.length;
            stream[0] = size & 0xff;
            stream[1] = (size >>> 8) & 0xff;
            stream[2] = (size >>> 16) & 0xff;
            stream[3] = 0x62;
            stream[4] = 0x69;
            stream[5] = 0x6e;
            stream.set(payload, 6);
            var ends = [];
            for (ti = 0; ti < text.length; ti++) {
                var code = text.charCodeAt(ti);
                if (code === 0x0d) {
                    ends.push(ti);
                    if (text.charCodeAt(ti + 1) === 0x0a) ti++;
                } else if (code === 0x0a) {
                    ends.push(ti);
                }
            }
            if (mode === "PDF") bad("the PDF carrier is not written yet; use the compatible text/HTML carrier.");
            if (ends.length < stream.length) bad("this cover has only " + ends.length + " line endings; the payload needs " + stream.length + ".");
            for (var si = stream.length - 1; si >= 0; si--) {
                var group = "";
                for (var bit = 7; bit >= 0; bit--) {
                    group += ((stream[si] >> bit) & 1) ? "\t" : " ";
                }
                var at = ends[si];
                text = text.slice(0, at) + group + text.slice(at);
            }
            var result = new Uint8Array(text.length);
            for (ti = 0; ti < text.length; ti++) result[ti] = text.charCodeAt(ti) & 0xff;
            return result;
        }
        if (mode !== "Auto" && mode !== "BMP") bad("choose Auto, BMP or Text/HTML (compatible).");
        if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            bad("only the BMP carrier is written; attach a 4-, 8- or 24-bit uncompressed BMP.");
        }

        var dataOffset = CF_HIDE.readLE32(bytes, 10);
        var width = CF_HIDE.readLE32(bytes, 18) | 0;
        var height = CF_HIDE.readLE32(bytes, 22) | 0;
        var bpp = CF_HIDE.readLE16(bytes, 28);
        if (!width || !height) bad("this BMP has no pixels.");
        if (CF_HIDE.readLE32(bytes, 30) !== 0) bad("this BMP is compressed.");
        if (bpp !== 4 && bpp !== 8 && bpp !== 24) bad("this BMP has " + bpp + " bits per pixel; use 4, 8 or 24.");
        var rowSize = Math.floor((bpp * width + 31) / 32) * 4;
        var imageSize = rowSize * Math.abs(height);
        if (dataOffset < 54 || dataOffset + imageSize > bytes.length) bad("this BMP is truncated before the end of its pixel bytes.");
        var data = bytes.subarray(dataOffset);
        var payload = parts.payload;
        var stream = new Uint8Array(6 + payload.length);
        var size = 3 + payload.length;
        stream[0] = size & 0xff;
        stream[1] = (size >>> 8) & 0xff;
        stream[2] = (size >>> 16) & 0xff;
        stream[3] = 0x62;
        stream[4] = 0x69;
        stream[5] = 0x6e;
        stream.set(payload, 6);
        var capacity = Math.floor(data.length * (bpp === 4 ? 2 : 1) / 8);
        if (stream.length > capacity) bad("this BMP can carry at most " + capacity + " bytes; the payload needs " + stream.length + ".");
        var at = 0;
        var high = true;
        for (var i = 0; i < stream.length; i++) {
            for (var bit = 7; bit >= 0; bit--) {
                if (at >= data.length) bad("the BMP ran out of room while writing the payload.");
                var value = (stream[i] >> bit) & 1;
                if (bpp === 4) {
                    if (high) data[at] = (data[at] & 0xef) | (value << 4);
                    else {
                        data[at] = (data[at] & 0xfe) | value;
                        at++;
                    }
                    high = !high;
                } else {
                    data[at] = (data[at] & 0xfe) | value;
                    at++;
                }
            }
        }
        return bytes;
    },

    // StegFS 2015.08: the inode block holds the path hash and one AES-256-CBC block whose
    // inline data area carries a file that fits there.
    "StegFS Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var pathArg = args && args[0] != null ? String(args[0]) : "/";
        var password = args && args[1] != null ? String(args[1]) : "";
        function bad(message) {
            throw new Error("StegFS Hide: " + message);
        }
        var bytes = new Uint8Array(parts.cover);
        var config;
        try {
            config = CF_STEGO.stegfsParseSuperblock(bytes);
        } catch (err) {
            bad("the cover is not a StegFS volume (" + (err && err.message ? err.message : err) + ").");
        }
        if (config.version !== "2015.08") {
            bad("only the 2015.08 layout is written; the 202X.XX HMAC volume is read only for now.");
        }
        var path = pathArg.trim();
        if (path === "/" || path === "") path = "/payload.bin";
        if (path.charAt(0) !== "/") path = "/" + path;
        var slash = path.lastIndexOf("/");
        var name = path.slice(slash + 1);
        if (!name) bad("the Path argument must name a file, for example /payload.bin.");
        var dir = slash === 0 ? "/" : path.slice(0, slash);
        var pathBytes = CF_HIDE.utf8Encode(dir);
        var nameBytes = CF_HIDE.utf8Encode(name);
        var passBytes = CF_HIDE.utf8Encode(password);
        var payload = parts.payload;
        var blockBytes = 2048;
        var dataBytes = 1976;
        var hashBytes = 32;
        var inlineCapacity = dataBytes - config.headOffset;
        if (payload.length > inlineCapacity) {
            bad("this volume holds " + inlineCapacity + " inline bytes; the payload needs " + payload.length + ".");
        }
        function join(list) {
            var total = 0;
            var i;
            for (i = 0; i < list.length; i++) total += list[i].length;
            var out = new Uint8Array(total);
            var at = 0;
            for (i = 0; i < list.length; i++) {
                out.set(list[i], at);
                at += list[i].length;
            }
            return out;
        }
        var pathHash = await CF_STEGO.sha256(pathBytes);
        var key = await CF_STEGO.sha256(join([pathBytes, nameBytes, passBytes]));
        var digest = await CF_STEGO.sha512(join([pathBytes, nameBytes]));
        var seedValue = 0n;
        for (var di = 7; di >= 0; di--) seedValue = (seedValue << 8n) | BigInt(digest[di]);
        var inodeIndex = CF_STEGO.stegfsNormalize(seedValue, config.totalBlocks);
        var ivInput = join([passBytes, nameBytes, pathBytes, new Uint8Array([0])]);
        var ivHash = await CF_STEGO.sha256(ivInput);
        var iv = ivHash.subarray(0, 16);

        var plain = new Uint8Array(2016);
        plain.set(payload, config.headOffset);
        // No chained data blocks: the first address slot stays zero.
        var hash = await CF_STEGO.sha256(plain.subarray(0, dataBytes));
        plain.set(hash, dataBytes);
        var size = payload.length;
        for (var b = 0; b < 8; b++) plain[dataBytes + hashBytes + 7 - b] = Math.floor(size / Math.pow(2, 8 * b)) & 0xff;
        var ciphertext = CF_HIDE.aesCbcEncrypt(plain, key, iv);
        var block = new Uint8Array(blockBytes);
        block.set(pathHash, 0);
        block.set(ciphertext, 32);
        bytes.set(block, inodeIndex * blockBytes);
        return bytes;
    },

    // DeepSound 2.1+ (DSC2): the 26-byte header sits in the low nibbles of the PCM bytes
    // and its file entries are AES-256-ECB encrypted under the SHA-256 of the UTF-16LE
    // password, then written every other PCM byte (mode 2).
    "DeepSound Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        function bad(message) {
            throw new Error("DeepSound Hide: " + message);
        }
        if (!password) bad("the only layout written is the encrypted DSC2 one; enter a password.");
        var bytes = new Uint8Array(parts.cover);
        if (bytes.length < 12 || bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46 ||
            bytes[8] !== 0x57 || bytes[9] !== 0x41 || bytes[10] !== 0x56 || bytes[11] !== 0x45) {
            bad("the cover must be a RIFF/WAVE file.");
        }
        var dataOffset = -1;
        var dataSize = 0;
        var format = null;
        var at = 12;
        while (at + 8 <= bytes.length) {
            var id = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
            var size = CF_HIDE.readLE32(bytes, at + 4);
            var start = at + 8;
            if (start + size > bytes.length) bad("the WAV is truncated inside its \"" + id + "\" chunk.");
            if (id === "fmt " && !format) format = CF_HIDE.readLE16(bytes, start);
            else if (id === "data" && dataOffset < 0) {
                dataOffset = start;
                dataSize = size;
            }
            at = start + size + (size & 1);
        }
        if (format !== 1) bad("DeepSound writes PCM (FormatTag 1) WAV carriers.");
        if (dataOffset < 0 || dataSize < 104) bad("the WAV has no usable data chunk.");

        // Key and check, the same derivation the reader uses.
        var utf16 = new Uint8Array(password.length * 2);
        for (var i = 0; i < password.length; i++) {
            var code = password.charCodeAt(i);
            utf16[i * 2] = code & 0xff;
            utf16[i * 2 + 1] = code >>> 8;
        }
        var key = await CF_STEGO.sha256(utf16);
        var roundKeys = CF_STEGO.aesExpandKey(key);
        function ecbEncrypt(data) {
            var out = new Uint8Array(data.length);
            for (var off = 0; off < data.length; off += 16) {
                out.set(CF_STEGO.aesEncryptBlock(data.subarray(off, off + 16), roundKeys), off);
            }
            return out;
        }
        function sha1(data) {
            return CF_STEGO.f5Sha1(data);
        }
        // SHA-1 of the key encrypted with itself under CBC with a zero IV.
        var selfCbc = new Uint8Array(48);
        // The reader's CBC starts from the key's first 16 bytes as the IV.
        var previous = key.subarray(0, 16);
        var keyPadded = new Uint8Array(48);
        keyPadded.set(key, 0);
        keyPadded.fill(16, 32);
        for (var off = 0; off < 48; off += 16) {
            var block = new Uint8Array(16);
            for (i = 0; i < 16; i++) block[i] = keyPadded[off + i] ^ previous[i];
            previous = CF_STEGO.aesEncryptBlock(block, roundKeys);
            selfCbc.set(previous, off);
        }
        var check = sha1(selfCbc.subarray(0, 48));

        var header = new Uint8Array(26);
        header[0] = 0x44;
        header[1] = 0x53;
        header[2] = 0x43;
        header[3] = 0x32;
        header[4] = 2;
        header[5] = 1;
        header.set(check, 6);
        for (i = 0; i < 26; i++) {
            var hAt = dataOffset + i * 4;
            bytes[hAt] = (bytes[hAt] & 0xf0) | (header[i] >> 4);
            bytes[hAt + 2] = (bytes[hAt + 2] & 0xf0) | (header[i] & 0x0f);
        }

        // One file entry: DSSF + name + size, the file, the padding and the DSSF trailer.
        var name = "payload.bin";
        var payload = parts.payload;
        var padding = 16 - ((payload.length + 4) % 16);
        var total = 32 + payload.length + padding + 4;
        var entry = new Uint8Array(total);
        entry[0] = 0x44;
        entry[1] = 0x53;
        entry[2] = 0x53;
        entry[3] = 0x46;
        for (i = 0; i < name.length && i < 20; i++) entry[4 + i] = name.charCodeAt(i);
        entry[24] = (payload.length >>> 24) & 0xff;
        entry[25] = (payload.length >>> 16) & 0xff;
        entry[26] = (payload.length >>> 8) & 0xff;
        entry[27] = payload.length & 0xff;
        entry.set(payload, 32);
        entry[total - 4] = 0x44;
        entry[total - 3] = 0x53;
        entry[total - 2] = 0x53;
        entry[total - 1] = 0x46;
        var sealed = ecbEncrypt(entry);
        var entryStart = dataOffset + 104;
        if (entryStart + total * 2 > dataOffset + dataSize) {
            bad("this WAV carrier is too small: the entry needs " + (total * 2) + " PCM bytes after the header.");
        }
        for (i = 0; i < total; i++) bytes[entryStart + i * 2] = sealed[i];
        return bytes;
    },

    // OpenPuff 4.01/4.00: use the vendored libObfuscate WebAssembly encrypt/scramble
    // path, the inverse of the extractor's reveal, writing into the shared selected-bit
    // stream of a PNG or Bitmap carrier chain packed in the CFOP envelope.
    "OpenPuff Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var CRC_POLY = 0x02608EDB;
        function fail(message) {
            throw new Error("OpenPuff Hide: " + message);
        }
        function u16le(b, o) { return b[o] | (b[o + 1] << 8); }
        function u32le(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
        function u32be(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
        function w16le(b, o, v) { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; }
        function w32le(b, o, v) {
            b[o] = v & 255; b[o + 1] = (v >>> 8) & 255;
            b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255;
        }
        function checkPassword(value, label, required) {
            var text = value == null ? "" : String(value);
            if (text === "") {
                if (required) fail("Password " + label + " is required.");
                return "";
            }
            if (text.length < 8 || text.length > 32) fail("Password " + label + " must be 8 to 32 characters long.");
            for (var i = 0; i < text.length; i++) {
                var code = text.charCodeAt(i);
                if (code === 0) fail("Password " + label + " must not contain a NUL character.");
                if (code < 0x20 || code > 0x7e) fail("Password " + label + " must use printable ASCII characters (0x20-0x7E) only.");
            }
            return text;
        }
        var pwdA = checkPassword(args && args[0], "A", true);
        var pwdB = checkPassword(args && args[1], "B", false) || pwdA;
        var pwdC = checkPassword(args && args[2], "C", false) || pwdA;
        var bitLevel = args && args[3] != null ? String(args[3]) : "Medium";
        var DIVISORS = { "Minimum": 8, "Very Low": 7, "Low": 6, "Medium": 5, "High": 4, "Very High": 3, "Maximum": 2 };
        var div = DIVISORS[bitLevel];
        if (!div) fail("invalid bit selection \"" + bitLevel + "\".");
        var versionArg = args && args[4] != null ? String(args[4]) : "Auto";
        if (["Auto", "4.01", "4.00"].indexOf(versionArg) < 0) fail("invalid version \"" + versionArg + "\".");
        var mode = args && args[5] != null ? String(args[5]) : "Auto";
        if (["Auto", "Data only", "Decoy only"].indexOf(mode) < 0) fail("invalid mode \"" + mode + "\".");
        var version = versionArg === "Auto" ? "4.01" : versionArg;

        var cover = parts.cover;
        if (!cover || cover.length === 0) fail("the cover is empty.");
        var carriersIn;
        if (cover.length >= 4 && cover[0] === 0x43 && cover[1] === 0x46 && cover[2] === 0x4f && cover[3] === 0x50) {
            try {
                carriersIn = CF_OPENPUFF.unpackCarriers(cover);
            } catch (err) {
                fail(String(err && err.message ? err.message : err).replace(/^OpenPuff:\s*/, ""));
            }
        } else {
            carriersIn = [cover];
        }

        function parseBmp(bytes, label) {
            if (bytes.length < 18) fail(label + " is a truncated bitmap.");
            if (bytes[0] !== 0x42 || bytes[1] !== 0x4d) fail(label + " is not a Bitmap file.");
            var pixelOffset = u32le(bytes, 10);
            var dibSize = u32le(bytes, 14);
            if (dibSize !== 12 && dibSize !== 40 && dibSize !== 108 && dibSize !== 124) {
                fail(label + " has an unsupported DIB header size " + dibSize + ".");
            }
            var headerEnd = 14 + dibSize;
            if (bytes.length < headerEnd) fail(label + " is a truncated bitmap header.");
            var width, height, planes, bpp, compression = 0;
            if (dibSize === 12) {
                width = u16le(bytes, 18); height = u16le(bytes, 20);
                planes = u16le(bytes, 22); bpp = u16le(bytes, 24);
            } else {
                width = u32le(bytes, 18) | 0; height = u32le(bytes, 22) | 0;
                planes = u16le(bytes, 26); bpp = u16le(bytes, 28); compression = u32le(bytes, 30);
            }
            if (!(width > 0)) fail(label + " has no width.");
            if (!(height > 0)) fail(label + " is top-down or has no height; bottom-up bitmaps only.");
            if (planes !== 1) fail(label + " has unsupported planes " + planes + ".");
            if (bpp !== 24 && bpp !== 32) fail(label + " is not a 24- or 32-bit bitmap.");
            if (dibSize === 12 && bpp !== 24) fail(label + " uses a 12-byte header with " + bpp + "-bit pixels.");
            if (dibSize !== 12 && compression !== 0 && !(compression === 3 && bpp === 24)) {
                fail(label + " uses unsupported bitmap compression " + compression + ".");
            }
            var bppBytes = bpp / 8;
            var rowBytes = width * bppBytes;
            var pad = (4 - (rowBytes % 4)) % 4;
            var stride = rowBytes + pad;
            var pixelBytes = stride * height;
            if (!Number.isSafeInteger(pixelBytes)) fail(label + " bitmap size overflows local limits.");
            if (pixelOffset < headerEnd) fail(label + " pixel offset overlaps its headers.");
            if (pixelOffset + pixelBytes > bytes.length) fail(label + " pixel rows run past the end of the file.");
            var mono = true;
            for (var row = 0; row < height && mono; row++) {
                var rowStart = pixelOffset + row * stride;
                for (var x = 0; x < width; x++) {
                    var off = rowStart + x * bppBytes;
                    if (bppBytes === 3) {
                        if (bytes[off] !== bytes[off + 1] || bytes[off] !== bytes[off + 2]) { mono = false; break; }
                    } else if (bytes[off] !== 0 || bytes[off + 1] !== 0 || bytes[off + 2] !== 0) {
                        mono = false; break;
                    }
                }
            }
            return { width: width, height: height, bppBytes: bppBytes, stride: stride, pixelOffset: pixelOffset, mono: mono };
        }

        function pngHeader(bytes, label) {
            if (!(bytes.length >= 33 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)) {
                fail(label + " is not a PNG file.");
            }
            if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
                fail(label + " is a malformed PNG (missing IHDR).");
            }
            var width = u32be(bytes, 16);
            var height = u32be(bytes, 20);
            var depth = bytes[24], colorType = bytes[25], comp = bytes[26], filt = bytes[27], interlace = bytes[28];
            if (depth !== 8 || (colorType !== 2 && colorType !== 6) || comp !== 0 || filt !== 0 || interlace !== 0) {
                fail(label + " must be an 8-bit non-interlaced RGB or RGBA PNG carrier.");
            }
            return { width: width, height: height };
        }

        function carrierRefs(bytes, label, index) {
            if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
                var info = pngHeader(bytes, label);
                return { kind: "png", label: label, bytes: bytes, info: info, index: index };
            }
            if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
                return { kind: "bmp", label: label, bytes: new Uint8Array(bytes), structure: parseBmp(bytes, label), index: index };
            }
            fail(label + " is not a PNG or Bitmap carrier; OpenPuff Hide currently writes PNG and Bitmap carriers only.");
        }

        var carriers = [];
        for (var ci = 0; ci < carriersIn.length; ci++) {
            var label = "Carrier " + (ci + 1);
            var bytes = carriersIn[ci];
            if (!bytes || bytes.length === 0) fail(label + " is empty.");
            var carrier = carrierRefs(bytes, label, ci);
            if (carrier.kind === "png") {
                var image;
                try {
                    image = await CF_STEGO.decodeImage(carrier.bytes, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
                } catch (err) {
                    fail(label + ": could not decode the PNG carrier (" + String(err && err.message ? err.message : err) + ").");
                }
                carrier.width = image.width;
                carrier.height = image.height;
                carrier.rgba = image.data;
                if (carrier.rgba.length !== carrier.width * carrier.height * 4) fail(label + ": the decoded PNG pixel buffer has the wrong size.");
                var pngRefs = [];
                for (var p = 0; p < carrier.rgba.length; p += 4) {
                    for (var ch = 0; ch < 3; ch++) {
                        var pv = carrier.rgba[p + ch];
                        if (pv < 8 || pv > 247) continue;
                        pngRefs.push(p + ch);
                    }
                }
                carrier.refs = pngRefs;
                carrier.setBit = function (r, bit) {
                    var v = carrier.rgba[r] & ~1;
                    carrier.rgba[r] = v | bit;
                };
            } else {
                var st = carrier.structure;
                var bmpRefs = [];
                var monoOnly = st.mono && st.bppBytes === 3;
                var channels = st.mono ? 1 : 3;
                for (var row = 0; row < st.height; row++) {
                    var rowStart = st.pixelOffset + row * st.stride;
                    for (var x = 0; x < st.width; x++) {
                        var off = rowStart + x * st.bppBytes;
                        for (var c = 0; c < channels; c++) {
                            var bv = carrier.bytes[off + c];
                            if (bv < 8 || bv > 247) continue;
                            bmpRefs.push(monoOnly ? off : off + c);
                        }
                    }
                }
                carrier.refs = bmpRefs;
                carrier.monoOnly = monoOnly;
                carrier.setBit = function (r, bit) {
                    if (carrier.monoOnly) {
                        var v = carrier.bytes[r] & ~1;
                        carrier.bytes[r] = v | bit;
                        carrier.bytes[r + 1] = v | bit;
                        carrier.bytes[r + 2] = v | bit;
                    } else {
                        carrier.bytes[r] = (carrier.bytes[r] & ~1) | bit;
                    }
                };
            }
            if (carrier.refs.length === 0) fail(label + " has no eligible pixel values (zero capacity).");
            var unwhBits = Math.floor(carrier.refs.length / 13) * 6;
            var n, dataStart;
            if (version === "4.01") {
                n = Math.floor(unwhBits / div) & ~0x7f;
                if (n <= 0 || (n - 1) * div + 2 > unwhBits) fail(label + " is too small for this OpenPuff payload at the selected bit level.");
                dataStart = 0;
            } else {
                if (unwhBits < 2984) fail(label + " is too small for OpenPuff 4.00 (needs 2984 reserved bits).");
                n = Math.floor((unwhBits - 2984) / div) & ~0x7f;
                if (n <= 0 || 2048 + (n - 1) * div + 2 > unwhBits) fail(label + " is too small for this OpenPuff 4.00 payload at the selected bit level.");
                dataStart = 2048;
            }
            carrier.unwhBits = unwhBits;
            carrier.n = n;
            carrier.dataStart = dataStart;
            carriers.push(carrier);
        }

        var totalCapacity = 0;
        for (ci = 0; ci < carriers.length; ci++) totalCapacity += carriers[ci].n / 8;

        var nameBytes = [0x70, 0x61, 0x79, 0x6c, 0x6f, 0x61, 0x64, 0x2e, 0x62, 0x69, 0x6e]; // "payload.bin"
        var payload = parts.payload || new Uint8Array(0);
        var header = new Uint8Array(10 + nameBytes.length);
        w16le(header, 0, nameBytes.length);
        w32le(header, 2, payload.length);
        w32le(header, 6, openpuffCrc(payload));
        for (var hi = 0; hi < nameBytes.length; hi++) header[10 + hi] = nameBytes[hi];
        var rawStream = new Uint8Array(header.length + payload.length);
        rawStream.set(header, 0);
        rawStream.set(payload, header.length);
        var paddedLength = Math.ceil(rawStream.length / 16) * 16;
        if (paddedLength > totalCapacity) {
            fail("the carrier chain is too small for this payload (needs " + paddedLength + " bytes, has " + totalCapacity + ").");
        }
        var fullData = new Uint8Array(totalCapacity);
        fullData.set(rawStream, 0);

        var ASSEMBLY = [
            [0, 2, 13, 17, 19, 27], [0, 4, 11, 16, 18, 28], [0, 4, 12, 18, 26, 28], [0, 7, 11, 12, 14, 16],
            [1, 4, 11, 15, 26, 27], [1, 4, 11, 15, 26, 30], [1, 4, 11, 15, 27, 30], [1, 4, 11, 26, 27, 30],
            [1, 12, 16, 18, 26, 31], [2, 3, 10, 12, 27, 31], [2, 8, 10, 12, 27, 31], [2, 13, 16, 17, 27, 30],
            [3, 10, 12, 17, 27, 31], [4, 11, 15, 18, 26, 27], [4, 11, 15, 26, 27, 30], [8, 10, 14, 15, 23, 26],
            [8, 12, 20, 22, 24, 31], [10, 14, 15, 23, 26, 29], [11, 15, 18, 26, 27, 29], [11, 17, 19, 27, 28, 30]
        ];
        function openpuffCrc(data) {
            var crc = 0xffffffff;
            for (var i = 0; i < data.length; i++) {
                var b = data[i];
                for (var k = 7; k >= 0; k--) {
                    var bit = (b >> k) & 1;
                    if ((((crc >>> 31) & 1) ^ bit) === 1) crc = ((((crc ^ CRC_POLY) << 1) | 1)) >>> 0;
                    else crc = (crc << 1) >>> 0;
                }
            }
            return crc >>> 0;
        }
        function whiteningTable(selectedCount, eng) {
            var seedText = String(selectedCount);
            while (seedText.length < 10) seedText = "0" + seedText;
            var rng = eng.newCsprng("SKEIN512", seedText, selectedCount >>> 0);
            var masks = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
            var assigned = 0;
            while (assigned < 13) {
                var idx = rng.nextDword() % 13;
                if (masks[idx] === 0) {
                    masks[idx] = (1 << assigned) >>> 0;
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
        var BASE_KEY = 0x502239C3;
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
        function hexBytes(hex) {
            var out = new Uint8Array(hex.length / 2);
            for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
            return out;
        }

        var eng = await CF_OPENPUFF_CRYPTO.create();
        var prekey = 0;
        var cursor = 0;
        var outCarriers = [];
        for (ci = 0; ci < carriers.length; ci++) {
            var carrier = carriers[ci];
            var bytesPerCarrier = carrier.n / 8;
            var key = (prekey * 0x10000 + BASE_KEY + ci) >>> 0;
            var iv;
            if (version === "4.01") {
                iv = new Uint8Array(256);
                iv.fill(ci & 0xff);
            } else {
                iv = new Uint8Array(256);
                for (var r = 0; r < 256; r++) iv[r] = Math.floor(Math.random() * 256);
            }
            var dataPlain = new Uint8Array(bytesPerCarrier);
            var decoyPlain = new Uint8Array(bytesPerCarrier);
            if (mode === "Decoy only") decoyPlain.set(fullData.subarray(cursor, cursor + bytesPerCarrier));
            else dataPlain.set(fullData.subarray(cursor, cursor + bytesPerCarrier));
            var dataCipher = eng.scramble(eng.multiEncrypt(dataPlain, iv, pwdA, pwdB, key), pwdC, key);
            var decoyCipher = eng.scramble(eng.multiEncrypt(decoyPlain, iv, pwdA, pwdB, key), pwdC, key);
            var desired = new Uint8Array(Math.ceil(carrier.unwhBits / 8));
            function wb(pos, bit) {
                if (bit) desired[pos >> 3] |= 1 << (7 - (pos & 7));
            }
            if (version === "4.00") {
                var keyPwd = padKey(key);
                var encIv = eng.scramble(eng.multiEncrypt(iv, FIXED_IVS, keyPwd, keyPwd, key), keyPwd, key);
                for (var b = 0; b < 2048; b++) wb(b, (encIv[b >> 3] >>> (7 - (b & 7))) & 1);
            }
            for (var i = 0; i < carrier.n; i++) {
                wb(carrier.dataStart + i * div, (dataCipher[i >> 3] >>> (7 - (i & 7))) & 1);
                wb(carrier.dataStart + i * div + 1, (decoyCipher[i >> 3] >>> (7 - (i & 7))) & 1);
            }
            var table = whiteningTable(carrier.refs.length, eng);
            var rev = new Int32Array(64);
            for (i = 0; i < 64; i++) rev[i] = -1;
            for (i = 0; i < 8192; i++) if (rev[table[i]] === -1) rev[table[i]] = i;
            for (i = 0; i < 64; i++) if (rev[i] === -1) fail("internal whitening table is not surjective.");
            var chunks = Math.floor(carrier.refs.length / 13);
            for (var chnk = 0; chnk < chunks; chnk++) {
                var value = 0;
                for (var bb = 0; bb < 6; bb++) {
                    var pos = chnk * 6 + bb;
                    value = (value << 1) | ((desired[pos >> 3] >>> (7 - (pos & 7))) & 1);
                }
                var raw = rev[value];
                for (bb = 0; bb < 13; bb++) {
                    var rawBit = (raw >>> (12 - bb)) & 1;
                    carrier.setBit(carrier.refs[chnk * 13 + bb], rawBit);
                }
            }
            prekey = (prekey + weightedSum(iv)) & 0xffff;
            cursor += bytesPerCarrier;
            if (carrier.kind === "png") {
                outCarriers.push(await CF_HIDE.writePng(carrier.width, carrier.height, carrier.rgba));
            } else {
                outCarriers.push(carrier.bytes);
            }
        }
        try {
            return CF_OPENPUFF.packCarriers(outCarriers);
        } catch (err) {
            fail(String(err && err.message ? err.message : err).replace(/^OpenPuff:\s*/, ""));
        }
    },

    // Outguess Rebirth (OGR): the 24-byte header, the ARC4 iterator walk and the
    // stretched-key AES-CTR body, written into the Y/Cb/Cr coefficient parities.
    // Matches OGR Web embed options: password, embedded filename, JPG quality, compression.
    "Outguess Rebirth Extract": async function (input, args) {
        var parts = CF_HIDE.unpackCoverPayload(input);
        var password = args && args[0] != null ? String(args[0]) : "";
        var filename = args && args[1] != null && String(args[1]).trim() ? String(args[1]) : "payload.bin";
        var quality = args && args[2] != null ? Number(args[2]) : 75;
        if (isNaN(quality)) quality = 75;
        var compress = String(args && args[3] != null ? args[3] : "Off").toLowerCase() === "on";
        var cover = parts.cover;
        if (!(cover.length > 2 && cover[0] === 0xff && cover[1] === 0xd8)) {
            throw new Error("Outguess Rebirth Hide: the cover must be a JPEG file.");
        }
        var decoded = await CF_OGR.encode(cover, password, parts.payload, filename, {
            compress: compress,
            quality: quality
        });
        try {
            return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
        } catch (err) {
            // The browser's canvas re-encode can leave optimised Huffman tables that lack a
            // code for a symbol the edited coefficients need. Hide in the original cover
            // (no re-encode) instead of failing the run.
            var message = String(err && err.message ? err.message : err);
            if (!/Huffman code/.test(message)) throw err;
            decoded = await CF_OGR.encode(cover, password, parts.payload, filename, {
                compress: compress,
                quality: ""
            });
            return CF_HIDE.writeJpegCoefficients(decoded, decoded.components);
        }
    }
};
