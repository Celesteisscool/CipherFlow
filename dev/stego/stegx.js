/* CipherFlow StegX (Delta-Sec) extractor ------------------------------------
 * Extracts the file hidden by Delta-Sec's StegX 2.x in a PNG. This is a
 * different project from Heisenberk's StegX 1.1.0, which runtime.js reads.
 *
 * The carrier stores a password-shuffled LSB stream: a 16-byte HMAC sentinel,
 * a v2 (56-byte) or v3 (90-byte plus optional KMS wrap) header, and an
 * AES-256-GCM ciphertext, optionally wrapped in ChaCha20-Poly1305. The pixel
 * order comes from Python's random.Random(seed).shuffle, and v3 shuffles the
 * ciphertext region a second time. The payload is
 * [4-byte little-endian metadata length][JSON metadata][file data], compressed
 * with zlib, Brotli, zstd or bzip2 (StegX's optional zstd dictionary and raw
 * LZMA2 codecs are not bundled here).
 *
 * Plain, import-free script: it is concatenated into the generated
 * CipherFlowStego worker module after the Argon2 and codec bundles and before
 * runtime.js, whose helpers it does not use.
 */
var CF_STEGX = (function () {
    "use strict";

    var PREFIX = "StegX (Delta-Sec): ";
    var MAGIC = 0x58;
    var VERSION_V2 = 2;
    var VERSION_V3 = 3;
    var SENTINEL_BYTES = 16;
    var SENTINEL_BITS = SENTINEL_BYTES * 8;
    var HEADER_V2 = 56;
    var HEADER_V3 = 90;
    var FLAG_COMPRESSED = 1;
    var FLAG_DUAL_CIPHER = 2;
    var FLAG_KEYFILE = 4;
    var FLAG_ADAPTIVE = 8;
    var FLAG_MATRIX = 16;
    var FLAG_YUBIKEY = 32;
    var KDF_PBKDF2 = 1;
    var KDF_ARGON2ID = 2;
    var MAX_OUTPUT = 256 * 1024 * 1024;
    var MAX_FILES = 4096;
    var DATA_SENTINEL = "STEGX_EOD";
    var POSITION_INFO = "stegx/v2/position-kdf";
    var BODY_INFO = "stegx/v3/body-shuffle-seed";
    var HKDF_SEED = "stegx/v2/pixel-shuffle-seed";
    var HKDF_SENTINEL = "stegx/v2/sentinel";
    var HKDF_AES = "stegx/v2/aes-256-gcm";
    var HKDF_CHACHA = "stegx/v2/chacha20-poly1305";
    var LEGACY_SALT = "stegx_pixel_shuffle_v1";

    function fail(message) {
        throw new Error(PREFIX + message);
    }

    function subtle() {
        var webCrypto = typeof globalThis !== "undefined" ? globalThis.crypto : null;
        if (!webCrypto || !webCrypto.subtle) {
            fail("this browser cannot run StegX (Web Crypto is missing).");
        }
        return webCrypto.subtle;
    }

    function bytesOf(input) {
        if (input instanceof Uint8Array) return input;
        if (typeof ArrayBuffer !== "undefined" && input instanceof ArrayBuffer) return new Uint8Array(input);
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        if (input && input.buffer instanceof ArrayBuffer) {
            return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength || input.buffer.byteLength);
        }
        fail("expected the PNG carrier as binary data.");
    }

    function utf8(text) {
        return new TextEncoder().encode(String(text));
    }

    function utf8Text(bytes) {
        return new TextDecoder().decode(bytes);
    }

    function concat() {
        var total = 0;
        for (var i = 0; i < arguments.length; i++) total += arguments[i].length;
        var out = new Uint8Array(total);
        var at = 0;
        for (i = 0; i < arguments.length; i++) {
            out.set(arguments[i], at);
            at += arguments[i].length;
        }
        return out;
    }

    function equal(a, b) {
        if (a.length !== b.length) return false;
        var diff = 0;
        for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
        return diff === 0;
    }

    function readBE16(bytes, at) {
        return (bytes[at] << 8) | bytes[at + 1];
    }

    function readBE32(bytes, at) {
        return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
    }

    function readLE32(bytes, at) {
        return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
    }

    function writeBE32(out, at, value) {
        out[at] = (value >>> 24) & 0xff;
        out[at + 1] = (value >>> 16) & 0xff;
        out[at + 2] = (value >>> 8) & 0xff;
        out[at + 3] = value & 0xff;
    }

    function hex(bytes) {
        var out = "";
        for (var i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
        return out;
    }

    async function sha256(bytes) {
        return new Uint8Array(await subtle().digest("SHA-256", bytes));
    }

    async function hmacSha256(key, bytes) {
        var crypto = subtle();
        var material = await crypto.importKey("raw", key, {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
        return new Uint8Array(await crypto.sign("HMAC", material, bytes));
    }

    async function pbkdf2Sha256(seed, salt, iterations, length) {
        var crypto = subtle();
        var material = await crypto.importKey("raw", seed, "PBKDF2", false, ["deriveBits"]);
        return new Uint8Array(await crypto.deriveBits(
            {name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256"},
            material, length * 8
        ));
    }

    async function hkdfExpand(key, info, length) {
        var out = new Uint8Array(length);
        var block = new Uint8Array(0);
        var at = 0;
        for (var counter = 1; at < length; counter++) {
            block = await hmacSha256(key, concat(block, info, new Uint8Array([counter])));
            var take = Math.min(block.length, length - at);
            out.set(block.subarray(0, take), at);
            at += take;
        }
        return out;
    }

    async function hkdfExtract(salt, material) {
        return hmacSha256(salt, material);
    }

    function frame(tag, data) {
        var out = new Uint8Array(8 + data.length);
        for (var i = 0; i < 4; i++) out[i] = tag.charCodeAt(i);
        writeBE32(out, 4, data.length);
        out.set(data, 8);
        return out;
    }

    function mixedPassword(password) {
        var seed = utf8(password);
        return concat(
            frame("PWD0", seed),
            frame("KFL0", new Uint8Array(0)),
            frame("YKR0", new Uint8Array(0))
        );
    }

    // CPython's random.Random(int) converts the absolute value to little-endian
    // 32-bit words and feeds them to init_by_array. shuffle() uses _randbelow,
    // which draws a bit_length(n)-bit integer and rejects values >= n.
    function pythonRandom(seed) {
        var value = BigInt(seed);
        if (value < 0n) value = -value;
        var words = [];
        while (value > 0n) {
            words.push(Number(value & 0xffffffffn));
            value >>= 32n;
        }
        if (!words.length) words.push(0);

        var mt = new Uint32Array(624);
        var index = 624;

        function initGenrand(seedValue) {
            mt[0] = seedValue >>> 0;
            for (var i = 1; i < 624; i++) {
                var previous = mt[i - 1];
                mt[i] = (Math.imul(1812433253, previous ^ (previous >>> 30)) + i) >>> 0;
            }
            index = 624;
        }

        function initByArray() {
            initGenrand(19650218);
            var i = 1;
            var j = 0;
            var k = Math.max(624, words.length);
            for (; k; k--) {
                var previous = mt[i - 1];
                mt[i] = ((mt[i] ^ Math.imul(previous ^ (previous >>> 30), 1664525)) +
                    words[j] + j) >>> 0;
                i++;
                j++;
                if (i >= 624) {
                    mt[0] = mt[623];
                    i = 1;
                }
                if (j >= words.length) j = 0;
            }
            for (k = 623; k; k--) {
                previous = mt[i - 1];
                mt[i] = ((mt[i] ^ Math.imul(previous ^ (previous >>> 30), 1566083941)) - i) >>> 0;
                i++;
                if (i >= 624) {
                    mt[0] = mt[623];
                    i = 1;
                }
            }
            mt[0] = 0x80000000;
            index = 624;
        }

        function twist() {
            for (var i = 0; i < 624; i++) {
                var y = (mt[i] & 0x80000000) | (mt[(i + 1) % 624] & 0x7fffffff);
                mt[i] = (mt[(i + 397) % 624] ^ (y >>> 1) ^ ((y & 1) ? 0x9908b0df : 0)) >>> 0;
            }
            index = 0;
        }

        function int32() {
            if (index >= 624) twist();
            var y = mt[index++];
            y ^= y >>> 11;
            y ^= (y << 7) & 0x9d2c5680;
            y ^= (y << 15) & 0xefc60000;
            y ^= y >>> 18;
            return y >>> 0;
        }

        function getrandbits(bits) {
            if (bits <= 32) return int32() >>> (32 - bits);
            var count = Math.ceil(bits / 32);
            var out = 0n;
            for (var i = 0; i < count; i++) out |= BigInt(int32()) << BigInt(32 * i);
            if (bits % 32) out &= (1n << BigInt(bits)) - 1n;
            return Number(out);
        }

        function randbelow(n) {
            if (n <= 0) return 0;
            var bits = 32 - Math.clz32(n);
            var value = getrandbits(bits);
            while (value >= n) value = getrandbits(bits);
            return value;
        }

        initByArray();
        return {
            shuffle: function (array) {
                for (var i = array.length - 1; i > 0; i--) {
                    var j = randbelow(i + 1);
                    var swap = array[i];
                    array[i] = array[j];
                    array[j] = swap;
                }
                return array;
            }
        };
    }

    function seedFromBytes(bytes) {
        var value = 0n;
        for (var i = 0; i < bytes.length; i++) value = (value << 8n) | BigInt(bytes[i]);
        return value;
    }

    function shuffleCopy(positions, seed) {
        var out = new Int32Array(positions);
        pythonRandom(seed).shuffle(out);
        return out;
    }

    function positionCount(image) {
        return image.width * image.height * (image.mode === "L" ? 1 : 3);
    }

    // StegX's adaptive mode keeps only pixels whose Laplacian edge cost is at or
    // above the 40th percentile. The vendor clears the low bit before converting
    // to luma and before the 3x3 FIND_EDGES convolution; Pillow leaves the
    // one-pixel border unchanged and clamps the interior sum to 0..255. The cost
    // map is then truncated to a multiple of four.
    function adaptiveLaplacianMask(image) {
        var width = image.width;
        var height = image.height;
        var pixels = width * height;
        var gray = new Uint8Array(pixels);
        var i;
        if (image.mode === "L") {
            for (i = 0; i < pixels; i++) gray[i] = image.planes[0][i] & 0xfe;
        } else {
            var red = image.planes[0];
            var green = image.planes[1];
            var blue = image.planes[2];
            for (i = 0; i < pixels; i++) {
                var r = red[i] & 0xfe;
                var g = green[i] & 0xfe;
                var b = blue[i] & 0xfe;
                gray[i] = ((r * 19595 + g * 38470 + b * 7471 + 0x8000) >> 16) & 0xfe;
            }
        }
        var cost = new Uint8Array(pixels);
        for (var y = 0; y < height; y++) {
            for (var x = 0; x < width; x++) {
                var at = y * width + x;
                if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
                    cost[at] = gray[at];
                    continue;
                }
                var sum = 8 * gray[at];
                sum -= gray[at - width - 1] + gray[at - width] + gray[at - width + 1];
                sum -= gray[at - 1] + gray[at + 1];
                sum -= gray[at + width - 1] + gray[at + width] + gray[at + width + 1];
                if (sum < 0) sum = 0;
                else if (sum > 255) sum = 255;
                cost[at] = sum & 0xfc;
            }
        }
        var histogram = new Uint32Array(256);
        for (i = 0; i < pixels; i++) histogram[cost[i]]++;
        var cutoffIndex = Math.floor(pixels * 0.40);
        var seen = 0;
        var cutoff = 0;
        for (i = 0; i < 256; i++) {
            seen += histogram[i];
            if (seen > cutoffIndex) {
                cutoff = i;
                break;
            }
        }
        if (cutoff <= 0) cutoff = 1;
        var mask = new Uint8Array(pixels);
        for (i = 0; i < pixels; i++) mask[i] = cost[i] >= cutoff ? 1 : 0;
        return mask;
    }

    function filterByPixelMask(positions, mask, image) {
        var channels = image.mode === "L" ? 1 : 3;
        var out = new Int32Array(positions.length);
        var kept = 0;
        for (var i = 0; i < positions.length; i++) {
            var pixel = (positions[i] / channels) | 0;
            if (mask[pixel]) out[kept++] = positions[i];
        }
        return out.slice(0, kept);
    }

    function allPositions(image) {
        var count = positionCount(image);
        var out = new Int32Array(count);
        for (var i = 0; i < count; i++) out[i] = i;
        return out;
    }

    function pixelLsb(image, position) {
        var channels = image.mode === "L" ? 1 : 3;
        var pixel = (position / channels) | 0;
        var channel = position - pixel * channels;
        return image.planes[channel][pixel] & 1;
    }

    function readBytes(image, positions, start, count, matrix) {
        var total = count * 8;
        if (!matrix) {
            if (start + total > positions.length) fail("the carrier is too small for the declared payload.");
            var out = new Uint8Array(count);
            for (var i = 0; i < total; i++) {
                if (pixelLsb(image, positions[start + i])) {
                    out[i >> 3] |= 1 << (7 - (i & 7));
                }
            }
            return out;
        }

        // Matrix mode embeds three message bits in each Hamming(7,3) block: the
        // syndrome of the seven cover LSBs is the three-bit chunk. The header
        // and sentinel always use plain replacement, as the vendor does before
        // the flag is known.
        var blocks = Math.ceil(total / 3);
        if (start + blocks * 7 > positions.length) fail("the carrier is too small for the matrix-embedded payload.");
        var matrixOut = new Uint8Array(count);
        var bit = 0;
        var pos = start;
        while (bit < total) {
            var syndrome = 0;
            for (var k = 1; k <= 7; k++) {
                if (pixelLsb(image, positions[pos + k - 1])) syndrome ^= k;
            }
            var take = Math.min(3, total - bit);
            for (var j = 0; j < take; j++) {
                if ((syndrome >> (2 - j)) & 1) {
                    matrixOut[(bit + j) >> 3] |= 1 << (7 - ((bit + j) & 7));
                }
            }
            bit += 3;
            pos += 7;
        }
        return matrixOut;
    }

    function parseHeader(bytes) {
        if (bytes.length < 2) fail("the payload header is truncated.");
        if (bytes[0] !== MAGIC) fail("the payload header magic is not StegX's 0x58.");
        var version = bytes[1];
        if (version !== VERSION_V2 && version !== VERSION_V3) {
            fail("unsupported StegX payload version 0x" + version.toString(16) + ".");
        }
        var minimum = version === VERSION_V3 ? HEADER_V3 : HEADER_V2;
        if (bytes.length < minimum) fail("the payload header is truncated.");
        var kdfId = bytes[2];
        var flags = bytes[3];
        var kdf = {id: kdfId, iterations: 0, time: 0, memory: 0, parallelism: 0};
        if (kdfId === KDF_ARGON2ID) {
            kdf.time = bytes[4];
            kdf.memory = readBE32(bytes, 5);
            kdf.parallelism = bytes[9];
            if (kdf.time < 1 || kdf.time > 10) fail("the Argon2 time cost is outside StegX's accepted range.");
            if (kdf.memory < 8192 || kdf.memory > 524288) fail("the Argon2 memory cost is outside StegX's accepted range.");
            if (kdf.parallelism < 1 || kdf.parallelism > 16) fail("the Argon2 parallelism is outside StegX's accepted range.");
        } else if (kdfId === KDF_PBKDF2) {
            kdf.iterations = readBE32(bytes, 4);
            if (kdf.iterations < 100000 || kdf.iterations > 10000000) {
                fail("the PBKDF2 iteration count is outside StegX's accepted range.");
            }
        } else {
            fail("unknown StegX KDF id 0x" + kdfId.toString(16) + ".");
        }
        var header = {
            version: version,
            kdf: kdf,
            flags: flags,
            salt: bytes.subarray(12, 28),
            aesNonce: bytes.subarray(28, 40),
            chachaNonce: bytes.subarray(40, 52),
            innerLength: readBE32(bytes, 52),
            headerSalt: null,
            kmsWrap: new Uint8Array(0),
            packed: bytes
        };
        if (version === VERSION_V3) {
            header.headerSalt = bytes.subarray(56, 72);
            header.kmsWrap = bytes.subarray(90);
        }
        if (header.innerLength > MAX_OUTPUT) fail("the declared ciphertext is larger than this node reads.");
        return header;
    }

    async function argon2Key(seed, salt, time, memory, parallelism) {
        var argon2 = CF_STEGX_ARGON2;
        if (!argon2 || typeof argon2.hash !== "function") {
            fail("the bundled Argon2 runtime is missing.");
        }
        var result = await argon2.hash({
            pass: seed,
            salt: salt,
            time: time,
            mem: memory,
            parallelism: parallelism,
            hashLen: 32,
            type: argon2.ArgonType.Argon2id
        });
        if (!result || !result.hash) fail("Argon2 did not return a key.");
        return new Uint8Array(result.hash);
    }

    async function positionMaterial(password, fingerprint) {
        var salt = (await sha256(concat(utf8(POSITION_INFO), new Uint8Array([0]), fingerprint))).subarray(0, 16);
        var key = await argon2Key(mixedPassword(password), salt, 3, 65536, 4);
        var seed = seedFromBytes(await hkdfExpand(key, concat(utf8(HKDF_SEED), fingerprint), 8));
        var sentinelKey = await hkdfExpand(key, concat(utf8(HKDF_SENTINEL), fingerprint), 32);
        var sentinel = (await hmacSha256(sentinelKey, fingerprint)).subarray(0, SENTINEL_BYTES);
        return {seed: seed, sentinel: sentinel};
    }

    async function masterKey(password, header) {
        var mixed = mixedPassword(password);
        if (header.version === VERSION_V3) mixed = await hkdfExtract(header.headerSalt, mixed);
        if (header.kdf.id === KDF_ARGON2ID) {
            return argon2Key(mixed, header.salt, header.kdf.time, header.kdf.memory, header.kdf.parallelism);
        }
        return pbkdf2Sha256(mixed, header.salt, header.kdf.iterations, 32);
    }

    function headerAad(header) {
        var aad = new Uint8Array(header.packed.length);
        aad.set(header.packed, 0);
        aad[52] = 0;
        aad[53] = 0;
        aad[54] = 0;
        aad[55] = 0;
        return aad;
    }

    async function aesGcmOpen(key, nonce, ciphertext, aad) {
        var webCrypto = subtle();
        var material = await webCrypto.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
        var params = {name: "AES-GCM", iv: nonce, tagLength: 128};
        // Legacy v1 passes no associated data; a null value is not a
        // BufferSource in every WebCrypto implementation, so omit the field.
        if (aad) params.additionalData = aad;
        return new Uint8Array(await webCrypto.decrypt(params, material, ciphertext));
    }

    async function decryptPayload(header, ciphertext, password) {
        if (header.flags & FLAG_KEYFILE) {
            fail("this carrier was sealed with a keyfile, which this node does not read.");
        }
        if (header.flags & FLAG_YUBIKEY) {
            fail("this carrier needs a YubiKey response, which this node does not read.");
        }
        var key = await masterKey(password, header);
        var aad = headerAad(header);
        var body = ciphertext;
        try {
            if (header.flags & FLAG_DUAL_CIPHER) {
                var chachaKey = await hkdfExpand(key, utf8(HKDF_CHACHA), 32);
                body = CF_STEGX_SUPPORT.chacha20poly1305(chachaKey, header.chachaNonce, aad).decrypt(body);
            }
            var aesKey = await hkdfExpand(key, utf8(HKDF_AES), 32);
            return await aesGcmOpen(aesKey, header.aesNonce, body, aad);
        } catch (err) {
            if (err && err.message && err.message.indexOf(PREFIX) === 0) throw err;
            fail("the payload was found but authentication failed: wrong password, altered carrier, or a different StegX build.");
        }
    }

    async function inflateZlib(bytes) {
        if (typeof DecompressionStream !== "function") {
            fail("this browser cannot decompress the zlib payload (DecompressionStream is missing).");
        }
        var reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
        var chunks = [];
        var total = 0;
        for (;;) {
            var step = await reader.read();
            if (step.done) break;
            total += step.value.length;
            if (total > MAX_OUTPUT) fail("the decompressed payload is larger than 256 MiB.");
            chunks.push(step.value);
        }
        var out = new Uint8Array(total);
        var at = 0;
        for (var i = 0; i < chunks.length; i++) {
            out.set(chunks[i], at);
            at += chunks[i].length;
        }
        return out;
    }

    function cappedOutput(bytes) {
        if (bytes.length > MAX_OUTPUT) fail("the decompressed payload is larger than 256 MiB.");
        return bytes;
    }

    async function decompress(algorithm, bytes) {
        var support = CF_STEGX_SUPPORT;
        try {
            if (algorithm === "none" || !algorithm) return bytes;
            if (algorithm === "zlib") return await inflateZlib(bytes);
            if (algorithm === "brotli" && support && support.brotliDecompress) {
                return cappedOutput(new Uint8Array(support.brotliDecompress(bytes)));
            }
            if (algorithm === "zstd" && support && support.zstdDecompress) {
                return cappedOutput(new Uint8Array(support.zstdDecompress(bytes)));
            }
            if (algorithm === "bz2" && support && support.bzip2Decompress) {
                return cappedOutput(new Uint8Array(support.bzip2Decompress(bytes)));
            }
            if (algorithm === "lzma") {
                fail("this payload uses StegX's optional raw-LZMA2 codec, which this node does not bundle. Decode it with StegX itself.");
            }
            if (algorithm === "zstd_dict_v1") {
                fail("this payload uses StegX's zstd dictionary codec, which this node does not bundle. Decode it with StegX itself.");
            }
            fail("unknown StegX compression algorithm \"" + algorithm + "\".");
        } catch (err) {
            if (err && err.message && err.message.indexOf(PREFIX) === 0) throw err;
            fail("could not decompress the " + algorithm + " payload: " + (err && err.message ? err.message : err));
        }
    }

    function safeName(name, fallback) {
        var label = String(name == null ? "" : name).replace(/\\/g, "/").split("/").pop();
        label = label.replace(/[\u0000-\u001f]/g, "").replace(/[\\\\/:*?"<>|]+/g, "-").trim();
        if (!label || label === "." || label === "..") label = fallback || "extracted.bin";
        return label.slice(0, 160);
    }

    function parseTar(bytes) {
        var out = [];
        var at = 0;
        while (at + 512 <= bytes.length && out.length < MAX_FILES) {
            var name = "";
            for (var i = 0; i < 100 && bytes[at + i]; i++) name += String.fromCharCode(bytes[at + i]);
            if (!name) break;
            var sizeText = "";
            for (i = 0; i < 12 && bytes[at + 124 + i]; i++) sizeText += String.fromCharCode(bytes[at + 124 + i]);
            var size = parseInt(sizeText.replace(/\0/g, "").trim() || "0", 8);
            if (!Number.isFinite(size) || size < 0 || at + 512 + size > bytes.length) break;
            var prefix = "";
            for (i = 0; i < 155 && bytes[at + 345 + i]; i++) prefix += String.fromCharCode(bytes[at + 345 + i]);
            var type = bytes[at + 156];
            if ((type === 0 || type === 48) && size > 0) {
                var full = prefix ? prefix + "/" + name : name;
                out.push({name: safeName(full, "member.bin"), bytes: bytes.slice(at + 512, at + 512 + size)});
            }
            at += 512 + Math.ceil(size / 512) * 512;
        }
        return out;
    }

    async function parsePayload(plain) {
        if (plain.length < 4) fail("the decrypted payload is too short to hold StegX metadata.");
        var metadataLength = readLE32(plain, 0);
        if (metadataLength > plain.length - 4 || metadataLength > 1024 * 1024) {
            fail("the decrypted payload has an invalid metadata length.");
        }
        var metadata;
        try {
            metadata = JSON.parse(utf8Text(plain.subarray(4, 4 + metadataLength)));
        } catch (err) {
            fail("the decrypted payload metadata is not valid JSON.");
        }
        if (!metadata || typeof metadata.filename !== "string") {
            fail("the decrypted payload metadata has no file name.");
        }
        var data = plain.subarray(4 + metadataLength);
        if (metadata.compressed) {
            var algorithm = metadata.compression_alg || "zlib";
            data = await decompress(algorithm, data);
        }
        if (metadata.bundle_format === "tar") {
            var members = parseTar(data);
            if (members.length) return members;
        }
        return [{name: safeName(metadata.filename, "extracted.bin"), bytes: data}];
    }

    function sentinelOf(image, positions) {
        if (positions.length < SENTINEL_BITS) fail("the carrier is too small to hold StegX's sentinel.");
        return readBytes(image, positions, 0, SENTINEL_BYTES, false);
    }

    async function readPayload(image, positions, expectedSentinel, password, headSeed, fingerprint) {
        var sentinel = sentinelOf(image, positions);
        if (!equal(sentinel, expectedSentinel)) {
            var mismatch = new Error("sentinel mismatch");
            mismatch.sentinelMismatch = true;
            throw mismatch;
        }

        var peek = readBytes(image, positions, SENTINEL_BITS, HEADER_V3, false);
        var version = peek[1];
        var headerBytes;
        if (version === VERSION_V2) {
            headerBytes = peek.subarray(0, HEADER_V2);
        } else if (version === VERSION_V3) {
            var wrapLength = readBE16(peek, 88);
            if (wrapLength > 512) fail("the v3 KMS wrap length exceeds StegX's 512-byte limit.");
            if (wrapLength) {
                var wrap = readBytes(image, positions, SENTINEL_BITS + HEADER_V3 * 8, wrapLength, false);
                headerBytes = concat(peek.subarray(0, HEADER_V3), wrap);
            } else {
                headerBytes = peek;
            }
        } else {
            fail("unsupported StegX payload version 0x" + (version == null ? "??" : version.toString(16)) + ".");
        }

        var header = parseHeader(headerBytes);
        var bodyStart = SENTINEL_BITS + header.packed.length * 8;
        if (bodyStart > positions.length) fail("the carrier ends before the StegX header does.");
        var body = positions.slice(bodyStart);

        if (header.version === VERSION_V3) {
            // Python: head_seed_int.to_bytes(8, "big").ljust(32, b"\0")
            var prk = new Uint8Array(32);
            var prkValue = BigInt(headSeed);
            for (var pb = 7; pb >= 0; pb--) {
                prk[pb] = Number(prkValue & 0xffn);
                prkValue >>= 8n;
            }
            var bodySeed = seedFromBytes(await hkdfExpand(
                prk,
                concat(utf8(BODY_INFO), new Uint8Array([0]), fingerprint, new Uint8Array([0]), header.headerSalt),
                8
            ));
            pythonRandom(bodySeed).shuffle(body);
        }

        var matrix = (header.flags & FLAG_MATRIX) !== 0;
        var ciphertext = readBytes(image, body, 0, header.innerLength, matrix);
        var plain = await decryptPayload(header, ciphertext, password);
        return await parsePayload(plain);
    }

    async function regionLists(image, fingerprint) {
        var all = allPositions(image);
        if (all.length < SENTINEL_BITS) fail("the carrier is too small to hold StegX's sentinel.");
        var split = await sha256(concat(utf8("stegx/v2/decoy-split"), new Uint8Array([0]), fingerprint));
        var splitSeed = seedFromBytes(split.subarray(0, 16));
        var order = new Int32Array(all);
        pythonRandom(splitSeed).shuffle(order);
        var half = order.length >> 1;
        var decoy = order.slice(0, half);
        var real = order.slice(half);
        decoy.sort();
        real.sort();
        return [
            {name: "real-full", positions: all},
            {name: "real-half", positions: real},
            {name: "decoy-half", positions: decoy}
        ];
    }

    function coverFingerprint(image) {
        return sha256(concat(
            utf8("stegx/v2/cover"), new Uint8Array([0]),
            be32(image.width), be32(image.height), new Uint8Array([0]), utf8(image.mode)
        ));
    }

    function be32(value) {
        var out = new Uint8Array(4);
        writeBE32(out, 0, value);
        return out;
    }

    async function extract(input, passwordArg, allowLegacyArg) {
        var bytes = bytesOf(input);
        if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
            fail("the carrier must be the PNG StegX wrote (the input does not start with a PNG signature).");
        }
        var password = passwordArg == null ? "" : String(passwordArg);
        if (!password) fail("enter the password StegX used.");
        var image;
        try {
            image = await CF_HSTEGO_IMAGE.decodeSpatial(bytes);
        } catch (err) {
            var message = err && err.message ? err.message : String(err);
            message = message.replace(/^HStego 0\.6\.1: /, "");
            fail(message);
        }
        if (!image || image.format !== "PNG") fail("the carrier must be a PNG.");
        if (image.mode !== "L" && image.mode !== "RGB" && image.mode !== "RGBA") {
            fail("only 8-bit grayscale, RGB and RGBA PNG carriers are supported.");
        }

        var fingerprint = await coverFingerprint(image);
        var material = await positionMaterial(password, fingerprint);
        var regions = await regionLists(image, fingerprint);
        var adaptive = adaptiveLaplacianMask(image);
        var lastError = null;

        for (var r = 0; r < regions.length; r++) {
            var ordered = shuffleCopy(regions[r].positions, material.seed);
            var candidates = [ordered, filterByPixelMask(ordered, adaptive, image)];
            for (var c = 0; c < candidates.length; c++) {
                if (candidates[c].length < SENTINEL_BITS) continue;
                try {
                    return await readPayload(image, candidates[c], material.sentinel, password, material.seed, fingerprint);
                } catch (err) {
                    if (err && err.sentinelMismatch) continue;
                    lastError = err;
                    if (err && err.message && err.message.indexOf(PREFIX) === 0) break;
                }
            }
            if (lastError && lastError.message && lastError.message.indexOf(PREFIX) === 0) break;
        }

        if (allowLegacyArg) {
            var legacy = await legacyExtract(image, password);
            if (legacy) return legacy;
        }
        if (lastError && lastError.message && lastError.message.indexOf(PREFIX) === 0) {
            throw lastError;
        }
        fail("no StegX payload matched this password. Use the PNG exactly as StegX wrote it; re-saving or re-compressing it destroys the low bits. Adaptive HILL (--adaptive-mode hill) carriers are not read by this node.");
    }

    async function legacyExtract(image, password) {
        var seed = seedFromBytes(await pbkdf2Sha256(utf8(password), utf8(LEGACY_SALT), 390000, 8));
        var positions = shuffleCopy(allPositions(image), seed);
        var sentinelBits = [];
        for (var i = 0; i < DATA_SENTINEL.length; i++) {
            var code = DATA_SENTINEL.charCodeAt(i);
            for (var b = 7; b >= 0; b--) sentinelBits.push((code >> b) & 1);
        }
        var sentinelValue = 0n;
        for (i = 0; i < sentinelBits.length; i++) sentinelValue = (sentinelValue << 1n) | BigInt(sentinelBits[i]);

        var packed = new Uint8Array(Math.ceil(positions.length / 8));
        var bits = 0;
        var windowValue = 0n;
        var mask = (1n << BigInt(sentinelBits.length)) - 1n;
        for (i = 0; i < positions.length; i++) {
            var bit = pixelLsb(image, positions[i]);
            if (bit) packed[bits >> 3] |= 1 << (7 - (bits & 7));
            bits++;
            windowValue = ((windowValue << 1n) | BigInt(bit)) & mask;
            if (bits >= sentinelBits.length && windowValue === sentinelValue) {
                // Legacy v1 writes the encrypted payload first and ends it with
                // STEGX_EOD, so the bytes before the marker are the payload.
                var payloadBits = bits - sentinelBits.length;
                var payload = packed.slice(0, Math.ceil(payloadBits / 8));
                if (payload.length < 28) fail("the legacy StegX payload is too short.");
                var salt = payload.subarray(0, 16);
                var nonce = payload.subarray(16, 28);
                var ciphertext = payload.subarray(28);
                var key;
                try {
                    key = await pbkdf2Sha256(utf8(password), salt, 390000, 32);
                    var plain = await aesGcmOpen(key, nonce, ciphertext, null);
                    return await parsePayload(plain);
                } catch (err) {
                    if (err && err.message && err.message.indexOf(PREFIX) === 0) throw err;
                    fail("the legacy v1 payload failed authentication.");
                }
            }
        }
        return null;
    }

    /* ------------------------------------------------------------- hide direction
     * The writer side of the same format: a v3 carrier (Argon2id, AES-256-GCM, the
     * second body shuffle, plain-replacement LSBs) or the legacy v1 layout, whose
     * payload is followed by the STEGX_EOD marker.
     */
    function writeLE32(out, at, value) {
        out[at] = value & 0xff;
        out[at + 1] = (value >>> 8) & 0xff;
        out[at + 2] = (value >>> 16) & 0xff;
        out[at + 3] = (value >>> 24) & 0xff;
    }

    function randomBytes(count) {
        var out = new Uint8Array(count);
        var source = typeof globalThis !== "undefined" ? globalThis.crypto : null;
        if (source && typeof source.getRandomValues === "function") source.getRandomValues(out);
        else for (var i = 0; i < count; i++) out[i] = Math.floor(Math.random() * 256);
        return out;
    }

    async function aesGcmSeal(key, nonce, plaintext, aad) {
        var webCrypto = subtle();
        var material = await webCrypto.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
        var params = {name: "AES-GCM", iv: nonce, tagLength: 128};
        if (aad) params.additionalData = aad;
        return new Uint8Array(await webCrypto.encrypt(params, material, plaintext));
    }

    function bytesToBitList(bytes) {
        var list = bytesOf(bytes);
        var out = new Uint8Array(list.length * 8);
        for (var i = 0; i < list.length; i++) {
            for (var b = 0; b < 8; b++) out[i * 8 + b] = (list[i] >> (7 - b)) & 1;
        }
        return out;
    }

    function writeBits(image, positions, start, bits) {
        var channels = image.mode === "L" ? 1 : 3;
        if (start + bits.length > positions.length) {
            fail("the carrier is too small for the StegX payload.");
        }
        for (var i = 0; i < bits.length; i++) {
            var position = positions[start + i];
            var pixel = (position / channels) | 0;
            var channel = position - pixel * channels;
            image.planes[channel][pixel] = (image.planes[channel][pixel] & 0xfe) | (bits[i] & 1);
        }
    }

    async function hide(coverInput, passwordArg, payloadArg, options) {
        var bytes = bytesOf(coverInput);
        if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
            fail("the cover must be a PNG file.");
        }
        var password = passwordArg == null ? "" : String(passwordArg);
        if (!password) fail("StegX has no empty-password mode; enter a password.");
        var image = await CF_HSTEGO_IMAGE.decodeSpatial(bytes);
        if (!image || image.format !== "PNG") fail("the cover must be a PNG.");
        if (image.mode !== "L" && image.mode !== "RGB" && image.mode !== "RGBA") {
            fail("only 8-bit grayscale, RGB and RGBA PNG covers are written.");
        }
        var planes = [];
        for (var p = 0; p < image.planes.length; p++) planes.push(new Uint8Array(image.planes[p]));
        var work = {width: image.width, height: image.height, mode: image.mode, planes: planes};

        var metadata = {filename: (options && options.name) || "payload.bin", compressed: false, compression_alg: "none"};
        var metaJson = utf8(JSON.stringify(metadata));
        var plain = concat(utf8Len(metaJson.length), metaJson, bytesOf(payloadArg));

        if (options && options.legacy) {
            var legacySeed = seedFromBytes(await pbkdf2Sha256(utf8(password), utf8(LEGACY_SALT), 390000, 8));
            var legacyPositions = shuffleCopy(allPositions(work), legacySeed);
            var legacySalt = randomBytes(16);
            var legacyNonce = randomBytes(12);
            var legacyKey = await pbkdf2Sha256(utf8(password), legacySalt, 390000, 32);
            var legacyCipher = await aesGcmSeal(legacyKey, legacyNonce, plain, null);
            var legacyStream = concat(legacySalt, legacyNonce, legacyCipher, utf8(DATA_SENTINEL));
            writeBits(work, legacyPositions, 0, bytesToBitList(legacyStream));
            return work;
        }

        var fingerprint = await coverFingerprint(work);
        var material = await positionMaterial(password, fingerprint);
        var regions = await regionLists(work, fingerprint);
        var positions = shuffleCopy(regions[0].positions, material.seed);

        var salt = randomBytes(16);
        var aesNonce = randomBytes(12);
        var headerSalt = randomBytes(16);
        var header = new Uint8Array(HEADER_V3);
        header[0] = MAGIC;
        header[1] = VERSION_V3;
        header[2] = KDF_ARGON2ID;
        header[3] = 0;
        header[4] = 3;
        writeBE32(header, 5, 65536);
        header[9] = 4;
        header.set(salt, 12);
        header.set(aesNonce, 28);
        header.set(new Uint8Array(12), 40);
        header.set(headerSalt, 56);

        var mixed = await hkdfExtract(headerSalt, mixedPassword(password));
        var master = await argon2Key(mixed, salt, 3, 65536, 4);
        var aesKey = await hkdfExpand(master, utf8(HKDF_AES), 32);
        // The AAD is the header with the inner-length field zeroed, exactly what
        // headerAad() builds on the reading side.
        var aad = new Uint8Array(header);
        var ciphertext = await aesGcmSeal(aesKey, aesNonce, plain, aad);
        writeBE32(header, 52, ciphertext.length);

        writeBits(work, positions, 0, bytesToBitList(material.sentinel));
        writeBits(work, positions, SENTINEL_BITS, bytesToBitList(header));

        var bodyStart = SENTINEL_BITS + header.length * 8;
        var bodyPositions = positions.slice(bodyStart);
        var prk = new Uint8Array(32);
        var seedValue = BigInt(material.seed);
        for (var pb = 7; pb >= 0; pb--) {
            prk[pb] = Number(seedValue & 0xffn);
            seedValue >>= 8n;
        }
        var bodySeed = seedFromBytes(await hkdfExpand(
            prk,
            concat(utf8(BODY_INFO), new Uint8Array([0]), fingerprint, new Uint8Array([0]), headerSalt),
            8
        ));
        pythonRandom(bodySeed).shuffle(bodyPositions);
        writeBits(work, bodyPositions, 0, bytesToBitList(ciphertext));
        return work;
    }

    // The metadata length is a little-endian uint32 at the front of the payload.
    function utf8Len(value) {
        var out = new Uint8Array(4);
        writeLE32(out, 0, value);
        return out;
    }

    return {extract: extract, hide: hide};
})();
