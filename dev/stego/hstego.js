/* CipherFlow HStego Phase 1 primitives ---------------------------------------
 * HStego 0.6.1 (bf71f6e). Plain, import-free script so it can be concatenated
 * into the generated CipherFlowStego worker module.
 *
 * This layer implements only the carrier-independent part:
 *   - the reusable-memory scrypt wrapper (hstego-scrypt.js);
 *   - AES-256-EAX, using the raw AES block functions in runtime.js;
 *   - CPython 3.14's integer-seeded MT19937, getrandbits, _randbelow and
 *     shuffle, which HStego uses for pixel/coefficient order;
 *   - the HS2 header and HC1 zlib payload formats.
 *
 * Image decoding and STC extraction belong to the later phases. Nothing here
 * touches the DOM.
 */
var CF_HSTEGO = (function () {
    "use strict";

    var BLOCK = 16;
    var HEADER_SIZE = 40;
    var HEADER_COVER_LEN = 640;
    var MAX_DECOMPRESSED_SIZE = 64 * 1024 * 1024;
    var MAX_PAYLOAD_CIPHERTEXT = MAX_DECOMPRESSED_SIZE + 1024 * 1024;
    var MAX_IMAGE_FILE_SIZE = 100 * 1024 * 1024;
    var SCRYPT_N = 262144;
    var SCRYPT_R = 8;
    var SCRYPT_P = 1;
    var PASSWORD_SEED_SALT = ascii("HStego password seed");
    var HEADER_KEY_SALT = ascii("HStego header key v2");
    var HEADER_MAGIC = new Uint8Array([0x48, 0x53, 0x32, 0x00]);
    var CIPHER_MAGIC = new Uint8Array([0x48, 0x43, 0x31, 0x00]);

    function fail(message) {
        throw new Error("HStego 0.6.1: " + message);
    }

    function ascii(text) {
        var out = new Uint8Array(text.length);
        for (var i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
        return out;
    }

    function utf8Encode(text) {
        return new TextEncoder().encode(String(text));
    }

    function toBytes(input) {
        if (input instanceof Uint8Array) return input;
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        if (typeof ArrayBuffer !== "undefined" && input instanceof ArrayBuffer) return new Uint8Array(input);
        if (Array.isArray(input)) return Uint8Array.from(input);
        fail("expected binary input.");
    }

    function concatBytes() {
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

    function xorBlocks(a, b) {
        var out = new Uint8Array(BLOCK);
        for (var i = 0; i < BLOCK; i++) out[i] = a[i] ^ b[i];
        return out;
    }

    function equalBytes(a, b) {
        if (a.length !== b.length) return false;
        var diff = 0;
        for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
        return diff === 0;
    }

    function hasMagic(bytes, magic) {
        if (bytes.length < magic.length) return false;
        for (var i = 0; i < magic.length; i++) if (bytes[i] !== magic[i]) return false;
        return true;
    }

    function readBE32(bytes, offset) {
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    }

    function readU64BE(bytes, offset) {
        var high = readBE32(bytes, offset);
        var low = readBE32(bytes, offset + 4);
        if (high > Math.floor(Number.MAX_SAFE_INTEGER / 4294967296)) {
            fail("payload length is too large.");
        }
        return high * 4294967296 + low;
    }

    /* ---------------------------------------------------------- scrypt
     * The vendored wrapper owns one WASM instance and one ~256 MiB working
     * area. A session reuses it for the header key, payload key and password
     * seed instead of allocating a fresh area for each derivation.
     */
    function requireScrypt() {
        if (typeof CF_HSTEGO_SCRYPT !== "function") {
            fail("the reusable scrypt wrapper is not loaded.");
        }
        if (typeof globalThis === "undefined" || !globalThis.crypto || !globalThis.crypto.subtle) {
            fail("Web Crypto HMAC-SHA-256 is required for scrypt.");
        }
        return CF_HSTEGO_SCRYPT;
    }

    async function createScrypt(password, options) {
        var opts = options || {};
        var settings = {
            N: opts.N == null ? SCRYPT_N : opts.N,
            r: opts.r == null ? SCRYPT_R : opts.r,
            p: opts.p == null ? SCRYPT_P : opts.p
        };
        try {
            return await requireScrypt()(utf8Encode(password == null ? "" : String(password)), settings);
        } catch (err) {
            if (err && err.message && err.message.indexOf("HStego") === 0) throw err;
            fail("could not initialise scrypt: " + (err && err.message ? err.message : err));
        }
    }

    async function createSession(password, options) {
        var scrypt = await createScrypt(password, options);
        var seed = null;
        var headerKey = null;
        var payloadKeys = Object.create(null);

        async function deriveSeed() {
            if (!seed) seed = await scrypt.derive(PASSWORD_SEED_SALT);
            return seed;
        }

        async function deriveHeaderKey() {
            if (!headerKey) headerKey = await scrypt.derive(HEADER_KEY_SALT);
            return headerKey;
        }

        async function derivePayloadKey(salt) {
            salt = toBytes(salt);
            if (salt.length !== BLOCK) fail("the payload salt is not 16 bytes.");
            var id = "";
            for (var i = 0; i < salt.length; i++) id += (salt[i] < 16 ? "0" : "") + salt[i].toString(16);
            if (!payloadKeys[id]) payloadKeys[id] = await scrypt.derive(salt);
            return payloadKeys[id];
        }

        async function decryptHeader(header) {
            var bytes = toBytes(header);
            if (bytes.length !== HEADER_SIZE) fail("the HS2 header is not 40 bytes.");
            var key = await deriveHeaderKey();
            var plain = eaxDecrypt(key, bytes.subarray(0, BLOCK), bytes.subarray(2 * BLOCK), bytes.subarray(BLOCK, 2 * BLOCK));
            if (!hasMagic(plain, HEADER_MAGIC)) fail("the header magic is not HS2.");
            var payloadLength = readBE32(plain, 4);
            if (payloadLength < 3 * BLOCK || payloadLength > MAX_PAYLOAD_CIPHERTEXT) {
                fail("the header declares an invalid payload length (" + payloadLength + ").");
            }
            return payloadLength;
        }

        async function decryptPayload(payload) {
            var bytes = toBytes(payload);
            if (bytes.length < 3 * BLOCK) fail("the encrypted payload is shorter than salt, nonce and tag.");
            var salt = bytes.subarray(0, BLOCK);
            var nonce = bytes.subarray(BLOCK, 2 * BLOCK);
            var tag = bytes.subarray(2 * BLOCK, 3 * BLOCK);
            var ciphertext = bytes.subarray(3 * BLOCK);
            var key = await derivePayloadKey(salt);
            var plain = eaxDecrypt(key, nonce, ciphertext, tag);
            return unpackPayload(plain);
        }

        async function read(header, payload) {
            var bytes = toBytes(payload);
            var declared = await decryptHeader(header);
            if (bytes.length !== declared) {
                fail("the header says the payload is " + declared + " bytes, but " + bytes.length + " were supplied.");
            }
            var data = await decryptPayload(bytes);
            return {payloadLength: declared, data: data};
        }

        return {
            memoryBytes: scrypt.totalBytes,
            deriveSeed: deriveSeed,
            deriveHeaderKey: deriveHeaderKey,
            derivePayloadKey: derivePayloadKey,
            decryptHeader: decryptHeader,
            decryptPayload: decryptPayload,
            read: read
        };
    }

    /* --------------------------------------------------------- AES-EAX
     * PyCryptodome constructs each EAX OMAC with a domain block of fifteen
     * zero bytes followed by 0, 1 or 2, then feeds the nonce, associated data
     * and ciphertext. HStego uses no associated data. The nonce MAC is also the
     * initial big-endian CTR counter; the tag is the XOR of the three MACs.
     */
    function aesRounds(key) {
        if (!CF_STEGO || typeof CF_STEGO.aesExpandKey !== "function" ||
            typeof CF_STEGO.aesEncryptBlock !== "function") {
            fail("the AES block implementation is not loaded.");
        }
        if (key.length !== 32) fail("AES-EAX needs a 32-byte key.");
        return CF_STEGO.aesExpandKey(key);
    }

    function aesBlock(block, rounds) {
        return CF_STEGO.aesEncryptBlock(block, rounds);
    }

    function cmacDouble(block) {
        var carry = (block[0] & 0x80) !== 0;
        var out = new Uint8Array(BLOCK);
        for (var i = 0; i < BLOCK - 1; i++) out[i] = ((block[i] << 1) | (block[i + 1] >>> 7)) & 0xff;
        out[BLOCK - 1] = (block[BLOCK - 1] << 1) & 0xff;
        if (carry) out[BLOCK - 1] ^= 0x87;
        return out;
    }

    function cmacWithRounds(rounds, message) {
        message = toBytes(message);
        var zero = new Uint8Array(BLOCK);
        var k1 = cmacDouble(aesBlock(zero, rounds));
        var k2 = cmacDouble(k1);
        var n = Math.ceil(message.length / BLOCK);
        var last;
        if (message.length && message.length % BLOCK === 0) {
            last = xorBlocks(message.subarray((n - 1) * BLOCK, n * BLOCK), k1);
        } else {
            var padded = new Uint8Array(BLOCK);
            var remaining = message.length - Math.floor(message.length / BLOCK) * BLOCK;
            if (remaining) padded.set(message.subarray(message.length - remaining), 0);
            padded[remaining] = 0x80;
            last = xorBlocks(padded, k2);
            n = Math.max(1, n);
        }
        var state = new Uint8Array(BLOCK);
        for (var i = 0; i < n - 1; i++) {
            state = aesBlock(xorBlocks(state, message.subarray(i * BLOCK, (i + 1) * BLOCK)), rounds);
        }
        return aesBlock(xorBlocks(state, last), rounds);
    }

    function cmac(key, message) {
        return cmacWithRounds(aesRounds(key), message);
    }

    function domainBlock(value) {
        var out = new Uint8Array(BLOCK);
        out[BLOCK - 1] = value;
        return out;
    }

    function incrementCounter(counter) {
        for (var i = BLOCK - 1; i >= 0; i--) {
            counter[i] = (counter[i] + 1) & 0xff;
            if (counter[i] !== 0) break;
        }
    }

    function ctrCrypt(rounds, initialCounter, ciphertext) {
        var counter = new Uint8Array(initialCounter);
        var out = new Uint8Array(ciphertext.length);
        for (var offset = 0; offset < ciphertext.length; offset += BLOCK) {
            var stream = aesBlock(counter, rounds);
            var end = Math.min(offset + BLOCK, ciphertext.length);
            for (var i = offset; i < end; i++) out[i] = ciphertext[i] ^ stream[i - offset];
            incrementCounter(counter);
        }
        return out;
    }

    function eaxDecrypt(key, nonce, ciphertext, tag) {
        key = toBytes(key);
        nonce = toBytes(nonce);
        ciphertext = toBytes(ciphertext);
        tag = toBytes(tag);
        if (key.length !== 32) fail("AES-EAX needs a 32-byte key.");
        if (nonce.length !== BLOCK) fail("the EAX nonce is not 16 bytes.");
        if (tag.length !== BLOCK) fail("the EAX tag is not 16 bytes.");
        var rounds = aesRounds(key);
        var nonceMac = cmacWithRounds(rounds, concatBytes(domainBlock(0), nonce));
        var headerMac = cmacWithRounds(rounds, domainBlock(1));
        var ciphertextMac = cmacWithRounds(rounds, concatBytes(domainBlock(2), ciphertext));
        var expected = new Uint8Array(BLOCK);
        for (var i = 0; i < BLOCK; i++) expected[i] = nonceMac[i] ^ headerMac[i] ^ ciphertextMac[i];
        if (!equalBytes(expected, tag)) {
            fail("authentication failed (wrong password or damaged data).");
        }
        return ctrCrypt(rounds, nonceMac, ciphertext);
    }

    /* --------------------------------------------------------- HC1 payload
     * pack_plaintext = "HC1\0" | uint64be original size | zlib(level 9).
     * The worker's DecompressionStream("deflate") reads the zlib wrapper. Stop
     * as soon as decompression exceeds the declared size so a hostile stream
     * cannot allocate beyond HStego's 64 MiB limit.
     */
    async function inflateZlib(compressed, expected) {
        if (typeof DecompressionStream !== "function") {
            fail("this browser cannot decompress the zlib payload (DecompressionStream is missing).");
        }
        var reader;
        try {
            reader = new Blob([compressed]).stream()
                .pipeThrough(new DecompressionStream("deflate"))
                .getReader();
        } catch (err) {
            fail("could not start zlib decompression: " + (err && err.message ? err.message : err));
        }
        var chunks = [];
        var total = 0;
        try {
            for (;;) {
                var step = await reader.read();
                if (step.done) break;
                var value = step.value;
                total += value.length;
                if (total > expected) {
                    try { await reader.cancel(); } catch (ignored) { /* already closed */ }
                    fail("the compressed payload expands beyond its declared size.");
                }
                chunks.push(value);
            }
        } catch (err) {
            if (err && err.message && err.message.indexOf("HStego") === 0) throw err;
            fail("the payload is not a valid zlib stream: " + (err && err.message ? err.message : err));
        }
        var out = new Uint8Array(total);
        var at = 0;
        for (var i = 0; i < chunks.length; i++) {
            out.set(chunks[i], at);
            at += chunks[i].length;
        }
        if (out.length !== expected) {
            fail("the payload expands to " + out.length + " bytes, not the declared " + expected + ".");
        }
        return out;
    }

    async function unpackPayload(plain) {
        var bytes = toBytes(plain);
        if (bytes.length < 12) fail("the decrypted payload is shorter than the HC1 header.");
        if (!hasMagic(bytes, CIPHER_MAGIC)) fail("the payload magic is not HC1.");
        var size = readU64BE(bytes, 4);
        if (size > MAX_DECOMPRESSED_SIZE) {
            fail("the payload declares " + size + " bytes, above the 64 MiB limit.");
        }
        return inflateZlib(bytes.subarray(12), size);
    }

    /* ------------------------------------------------- CPython random 3.14
     * HStego calls random.seed(int) with a 256-bit scrypt result, then
     * random.shuffle. CPython seeds MT19937 with init_by_array over the
     * integer's little-endian 32-bit words; getrandbits returns the first
     * generated word as the least-significant word. This is not JavaScript's
     * Math.random or the common init_genrand-only MT19937.
     */
    var MT_N = 624;
    var MT_M = 397;
    var MT_MATRIX_A = 0x9908b0df;
    var MT_UPPER = 0x80000000;
    var MT_LOWER = 0x7fffffff;

    function seedWords(seed) {
        var value;
        if (typeof seed === "bigint") value = seed;
        else if (typeof seed === "number") {
            if (!Number.isInteger(seed)) fail("the random seed must be an integer.");
            value = BigInt(seed);
        } else if (typeof seed === "string") value = BigInt(seed);
        else fail("the random seed must be an integer.");
        if (value < 0n) value = -value;
        var words = [];
        while (value > 0n) {
            words.push(Number(value & 0xffffffffn));
            value >>= 32n;
        }
        if (!words.length) words.push(0);
        return words;
    }

    function bitLength(value) {
        return value <= 0n ? 0 : value.toString(2).length;
    }

    function pythonRandom(seed) {
        var mt = new Uint32Array(MT_N);
        var mti = MT_N;
        var key = seedWords(seed);

        function initGenrand(value) {
            mt[0] = value >>> 0;
            for (var i = 1; i < MT_N; i++) {
                mt[i] = (Math.imul(1812433253, mt[i - 1] ^ (mt[i - 1] >>> 30)) + i) >>> 0;
            }
            mti = MT_N;
        }

        initGenrand(19650218);
        var i = 1;
        var j = 0;
        var k = Math.max(MT_N, key.length);
        for (; k; k--) {
            mt[i] = ((mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1664525)) + key[j] + j) >>> 0;
            i++;
            j++;
            if (i >= MT_N) {
                mt[0] = mt[MT_N - 1];
                i = 1;
            }
            if (j >= key.length) j = 0;
        }
        for (k = MT_N - 1; k; k--) {
            mt[i] = ((mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1566083941)) - i) >>> 0;
            i++;
            if (i >= MT_N) {
                mt[0] = mt[MT_N - 1];
                i = 1;
            }
        }
        mt[0] = MT_UPPER;

        function genrand() {
            var y;
            if (mti >= MT_N) {
                var kk;
                for (kk = 0; kk < MT_N - MT_M; kk++) {
                    y = (mt[kk] & MT_UPPER) | (mt[kk + 1] & MT_LOWER);
                    mt[kk] = mt[kk + MT_M] ^ (y >>> 1) ^ ((y & 1) ? MT_MATRIX_A : 0);
                }
                for (; kk < MT_N - 1; kk++) {
                    y = (mt[kk] & MT_UPPER) | (mt[kk + 1] & MT_LOWER);
                    mt[kk] = mt[kk + (MT_M - MT_N)] ^ (y >>> 1) ^ ((y & 1) ? MT_MATRIX_A : 0);
                }
                y = (mt[MT_N - 1] & MT_UPPER) | (mt[0] & MT_LOWER);
                mt[MT_N - 1] = mt[MT_M - 1] ^ (y >>> 1) ^ ((y & 1) ? MT_MATRIX_A : 0);
                mti = 0;
            }
            y = mt[mti++];
            y ^= y >>> 11;
            y ^= (y << 7) & 0x9d2c5680;
            y ^= (y << 15) & 0xefc60000;
            y ^= y >>> 18;
            return y >>> 0;
        }

        function getrandbits(bits) {
            if (bits < 0 || bits > 100000) fail("invalid getrandbits width " + bits + ".");
            if (bits === 0) return 0n;
            var words = Math.ceil(bits / 32);
            var value = 0n;
            for (var w = 0; w < words; w++) {
                var take = Math.min(32, bits - w * 32);
                var word = genrand();
                if (take < 32) word >>>= 32 - take;
                value |= BigInt(word) << BigInt(w * 32);
            }
            return value;
        }

        function randbelow(limit) {
            var n = typeof limit === "bigint" ? limit : BigInt(limit);
            if (n <= 0n) fail("invalid random range " + n + ".");
            var k = bitLength(n);
            for (;;) {
                var r = getrandbits(k);
                if (r < n) return r;
            }
        }

        function shuffle(length) {
            if (!Number.isInteger(length) || length < 0) fail("invalid shuffle length " + length + ".");
            var indices = new Uint32Array(length);
            for (var n = 0; n < length; n++) indices[n] = n;
            for (n = length - 1; n > 0; n--) {
                var j = Number(randbelow(BigInt(n + 1)));
                var tmp = indices[n];
                indices[n] = indices[j];
                indices[j] = tmp;
            }
            return indices;
        }

        return {getrandbits: getrandbits, randbelow: randbelow, shuffle: shuffle};
    }

    function seedFromBytes(bytes) {
        var value = 0n;
        for (var i = 0; i < bytes.length; i++) value = (value << 8n) | BigInt(bytes[i]);
        return value;
    }

    /* ----------------------------------------------------- STC extraction
     * HStego hides with Syndrome-Trellis Codes. Extraction needs only the
     * parity-check matrix and the syndrome computation, not the cost
     * functions. These routines port src/common.cpp, src/stc_extract_c.cpp
     * and src/stc_ml_c.cpp at the pinned 0.6.1 commit.
     *
     * The matrix table is CF_HSTEGO_MATRIX_HEX from hstego-tables.js.
     * `cppRandom` is C++ std::mt19937 seeded with init_genrand(), which is a
     * different state from the CPython generator above; STC seeds it with a
     * layer's message-bit count, not the password seed.
     */
    var STC_N = 624;
    var STC_M = 397;
    var STC_MATRIX_A = 0x9908b0df;
    var STC_UPPER = 0x80000000;
    var STC_LOWER = 0x7fffffff;

    function cppRandom(seed) {
        if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
            fail("invalid C++ MT19937 seed " + seed + ".");
        }
        var mt = new Uint32Array(STC_N);
        var mti = STC_N;
        mt[0] = seed >>> 0;
        for (var i = 1; i < STC_N; i++) {
            mt[i] = (Math.imul(1812433253, mt[i - 1] ^ (mt[i - 1] >>> 30)) + i) >>> 0;
        }

        function next() {
            var y;
            if (mti >= STC_N) {
                var kk;
                for (kk = 0; kk < STC_N - STC_M; kk++) {
                    y = (mt[kk] & STC_UPPER) | (mt[kk + 1] & STC_LOWER);
                    mt[kk] = mt[kk + STC_M] ^ (y >>> 1) ^ ((y & 1) ? STC_MATRIX_A : 0);
                }
                for (; kk < STC_N - 1; kk++) {
                    y = (mt[kk] & STC_UPPER) | (mt[kk + 1] & STC_LOWER);
                    mt[kk] = mt[kk + (STC_M - STC_N)] ^ (y >>> 1) ^ ((y & 1) ? STC_MATRIX_A : 0);
                }
                y = (mt[STC_N - 1] & STC_UPPER) | (mt[0] & STC_LOWER);
                mt[STC_N - 1] = mt[STC_M - 1] ^ (y >>> 1) ^ ((y & 1) ? STC_MATRIX_A : 0);
                mti = 0;
            }
            y = mt[mti++];
            y ^= y >>> 11;
            y ^= (y << 7) & 0x9d2c5680;
            y ^= (y << 15) & 0xefc60000;
            y ^= y >>> 18;
            return y >>> 0;
        }

        return {next: next};
    }

    function randperm(n, seed) {
        if (!Number.isInteger(n) || n < 0) fail("invalid STC permutation length " + n + ".");
        var perm = new Uint32Array(n);
        var i;
        for (i = 0; i < n; i++) perm[i] = i;
        var rnd = cppRandom(seed);
        for (i = 0; i < n; i++) {
            var j = rnd.next() % (n - i);
            var tmp = perm[i];
            perm[i] = perm[i + j];
            perm[i + j] = tmp;
        }
        return perm;
    }

    function getMatrix(width, height) {
        if (!Number.isInteger(width) || width < 1) fail("invalid STC matrix width " + width + ".");
        if (!Number.isInteger(height) || height < 2 || height > 31) {
            fail("invalid STC matrix height " + height + ".");
        }
        var columns = new Uint32Array(width);
        var i;
        if (width >= 2 && width <= 20 && height >= 7 && height <= 12) {
            if (typeof CF_HSTEGO_MATRIX_HEX !== "string" || CF_HSTEGO_MATRIX_HEX.length !== 7200) {
                fail("the STC matrix table is not loaded.");
            }
            var base = (height - 7) * 400 + (width - 1) * 20;
            for (i = 0; i < width; i++) {
                var at = (base + i) * 3;
                columns[i] = parseInt(CF_HSTEGO_MATRIX_HEX.slice(at, at + 3), 16);
            }
            return columns;
        }

        /* Generated fallback: std::mt19937(1), first and last rows full. */
        var rnd = cppRandom(1);
        var mask = (1 << (height - 2)) - 1;
        var bop = (1 << (height - 1)) + 1;
        if ((1 << (height - 2)) < width) {
            for (i = 0; i < width; i++) {
                columns[i] = (((rnd.next() & mask) << 1) + bop) >>> 0;
            }
        } else {
            for (i = 0; i < width; i++) {
                var value;
                var duplicate;
                do {
                    value = (((rnd.next() & mask) << 1) + bop) >>> 0;
                    duplicate = false;
                    for (var j = 0; j < i; j++) {
                        if (columns[j] === value) {
                            duplicate = true;
                            break;
                        }
                    }
                } while (duplicate);
                columns[i] = value;
            }
        }
        return columns;
    }

    function stcMod(value, modulus) {
        value = value | 0;
        return ((value % modulus) + modulus) % modulus;
    }

    function packBits(bits) {
        var out = new Uint8Array(Math.ceil(bits.length / 8));
        for (var i = 0; i < bits.length; i++) {
            if (bits[i]) out[i >> 3] |= 1 << (i & 7);
        }
        return out;
    }

    function stcExtractBits(vector, syndromeLength, matrixHeight) {
        if (!Number.isInteger(syndromeLength) || syndromeLength <= 0) {
            fail("invalid STC syndrome length " + syndromeLength + ".");
        }
        if (matrixHeight == null) matrixHeight = 10;
        if (!Number.isInteger(matrixHeight) || matrixHeight < 2 || matrixHeight > 31) {
            fail("invalid STC constraint height " + matrixHeight + ".");
        }
        if (vector.length < syndromeLength) {
            fail("the STC message is longer than its cover vector.");
        }

        var invalpha = vector.length / syndromeLength;
        var shorter = Math.floor(invalpha);
        var longer = Math.ceil(invalpha);
        var columnsShort = getMatrix(shorter, matrixHeight);
        var columnsLong = getMatrix(longer, matrixHeight);
        var binmatShort = new Uint8Array(shorter * matrixHeight);
        var binmatLong = new Uint8Array(longer * matrixHeight);
        var i, j;
        for (i = 0; i < shorter; i++) {
            for (j = 0; j < matrixHeight; j++) {
                binmatShort[i * matrixHeight + j] = (columnsShort[i] & (1 << j)) ? 1 : 0;
            }
        }
        for (i = 0; i < longer; i++) {
            for (j = 0; j < matrixHeight; j++) {
                binmatLong[i * matrixHeight + j] = (columnsLong[i] & (1 << j)) ? 1 : 0;
            }
        }

        var widths = new Uint32Array(syndromeLength);
        var longMatrix = new Uint8Array(syndromeLength);
        var worm = 0;
        for (i = 0; i < syndromeLength; i++) {
            if (worm + longer <= (i + 1) * invalpha + 0.5) {
                longMatrix[i] = 1;
                widths[i] = longer;
                worm += longer;
            } else {
                widths[i] = shorter;
                worm += shorter;
            }
        }

        var bits = new Uint8Array(syndromeLength + matrixHeight);
        var height = matrixHeight;
        var index = 0;
        for (var s = 0; s < syndromeLength; s++) {
            var binmat = longMatrix[s] ? binmatLong : binmatShort;
            var base = 0;
            for (var k = 0; k < widths[s]; k++, index++, base += matrixHeight) {
                if (index >= vector.length) fail("the STC width table reads past the cover vector.");
                if (vector[index]) {
                    for (i = 0; i < height; i++) bits[s + i] ^= binmat[base + i];
                }
            }
            if (syndromeLength - s <= matrixHeight) height--;
        }
        return bits.subarray(0, syndromeLength);
    }

    function stcExtract(vector, syndromeLength, matrixHeight) {
        return packBits(stcExtractBits(toBytes(vector), syndromeLength, matrixHeight));
    }

    function stcMlExtract(stego, layers, numMsgBits, matrixHeight) {
        if (!stego || !Number.isInteger(stego.length)) fail("invalid STC stego vector.");
        if (!Number.isInteger(layers) || layers < 1 || layers > 30) {
            fail("invalid STC layer count " + layers + ".");
        }
        if (!numMsgBits || numMsgBits.length < layers) fail("missing STC layer bit counts.");
        var n = stego.length;
        var total = 0;
        var layer;
        for (layer = 0; layer < layers; layer++) {
            var count = numMsgBits[layer];
            if (!Number.isInteger(count) || count < 0) fail("invalid STC layer bit count " + count + ".");
            total += count;
        }

        var out = new Uint8Array(total);
        var offset = 0;
        for (layer = layers; layer >= 1; layer--) {
            var messageBits = numMsgBits[layer - 1];
            if (messageBits === 0) continue;
            if (messageBits > n) fail("an STC layer is longer than its stego vector.");
            var perm = randperm(n, messageBits);
            var plane = new Uint8Array(n);
            var mask = 1 << layer;
            for (var i = 0; i < n; i++) {
                plane[perm[i]] = stcMod(stego[i], mask) >> (layer - 1);
            }
            out.set(stcExtractBits(plane, messageBits, matrixHeight), offset);
            offset += messageBits;
        }
        return packBits(out);
    }

    /* ------------------------------------------------- spatial extraction
     * HStego writes channel 0's header into the first 640 shuffled pixels and
     * the payload across the channels by capacity. Capacities are the vendor's
     * exact byte arithmetic, not a rounded percentage. The password seed is the
     * 32-byte scrypt result read as one big integer, and every channel starts a
     * fresh CPython shuffle.
     */
    function spatialChannelCapacity(pixels) {
        var capacity = Math.floor((pixels * 0.05) / 8);
        var groups = Math.floor(capacity / 16);
        capacity = (groups - 1) * 16;
        capacity -= 36;
        return capacity < 0 ? 0 : capacity;
    }

    function effectivePayloadCapacities(capacities) {
        var out = capacities.slice();
        if (out.length) out[0] = Math.max(0, out[0] - HEADER_SIZE);
        return out;
    }

    function splitLengthsByCapacity(totalLength, capacities) {
        var totalCapacity = 0;
        var i;
        for (i = 0; i < capacities.length; i++) totalCapacity += capacities[i];
        if (totalCapacity <= 0) fail("this carrier has no usable HStego capacity.");
        if (totalLength > totalCapacity) {
            fail("the header declares " + totalLength + " payload bytes, but the carrier holds only " + totalCapacity + ".");
        }

        var lengths = new Uint32Array(capacities.length);
        var used = 0;
        for (i = 0; i < capacities.length; i++) {
            lengths[i] = Math.floor((totalLength * capacities[i]) / totalCapacity);
            used += lengths[i];
        }
        var remainder = totalLength - used;
        var order = [];
        for (i = 0; i < capacities.length; i++) order.push(i);
        order.sort(function (a, b) {
            var ra = (totalLength * capacities[a]) % totalCapacity;
            var rb = (totalLength * capacities[b]) % totalCapacity;
            if (ra !== rb) return rb - ra;
            if (capacities[a] !== capacities[b]) return capacities[b] - capacities[a];
            return a - b;
        });
        while (remainder > 0) {
            var changed = false;
            for (var k = 0; k < order.length; k++) {
                var index = order[k];
                if (lengths[index] < capacities[index]) {
                    lengths[index]++;
                    remainder--;
                    changed = true;
                    if (remainder === 0) break;
                }
            }
            if (!changed) fail("the payload does not fit the channel capacities.");
        }
        return lengths;
    }

    function shuffledChannel(channel, seed) {
        var order = pythonRandom(seed).shuffle(channel.length);
        var out = new Uint8Array(channel.length);
        for (var i = 0; i < channel.length; i++) out[i] = channel[order[i]];
        return out;
    }

    function stcUnhide(vector, messageBits) {
        var secondLayer = Math.floor(messageBits / 2);
        return stcMlExtract(vector, 2, [messageBits - secondLayer, secondLayer], 10);
    }

    function unhideHeader(channel, seed) {
        if (channel.length < HEADER_COVER_LEN) {
            fail("the carrier is too small for the HStego header (it needs 640 pixels in the first channel).");
        }
        var shuffled = shuffledChannel(channel, seed);
        return stcUnhide(shuffled.subarray(0, HEADER_COVER_LEN), HEADER_SIZE * 8);
    }

    function unhideRaw(channel, seed, byteLength, reservedPrefix) {
        if (byteLength === 0) return new Uint8Array(0);
        if (byteLength * 8 > channel.length - reservedPrefix) {
            fail("a payload chunk does not fit in its carrier channel.");
        }
        var shuffled = shuffledChannel(channel, seed);
        return stcUnhide(shuffled.subarray(reservedPrefix), byteLength * 8);
    }

    async function extractPlanes(planes, password, options, capacityOf, meta) {
        var session = options && options.session ? options.session : await createSession(password);
        var seed = seedFromBytes(await session.deriveSeed());
        var header = unhideHeader(planes[0], seed);
        var payloadLength = await session.decryptHeader(header);

        var capacities = [];
        for (var c = 0; c < planes.length; c++) capacities.push(capacityOf(planes[c]));
        var chunks = splitLengthsByCapacity(payloadLength, effectivePayloadCapacities(capacities));
        var ciphertext = new Uint8Array(payloadLength);
        var at = 0;
        for (c = 0; c < planes.length; c++) {
            if (chunks[c] === 0) continue;
            var part = unhideRaw(planes[c], seed, chunks[c], c === 0 ? HEADER_COVER_LEN : 0);
            if (part.length !== chunks[c]) fail("an extracted payload chunk has the wrong length.");
            ciphertext.set(part, at);
            at += part.length;
        }
        if (at !== payloadLength) fail("the extracted payload is incomplete.");

        var data = await session.decryptPayload(ciphertext);
        return {
            data: data,
            format: meta.format,
            width: meta.width,
            height: meta.height,
            channels: planes.length,
            payloadLength: payloadLength
        };
    }

    async function extractSpatial(input, password, options) {
        if (!CF_HSTEGO_IMAGE || typeof CF_HSTEGO_IMAGE.decodeSpatial !== "function") {
            fail("the spatial image decoder is not loaded.");
        }
        var bytes = toBytes(input);
        if (bytes.length > MAX_IMAGE_FILE_SIZE) {
            fail("the image is larger than HStego 0.6.1's 100 MiB input limit.");
        }
        var image = await CF_HSTEGO_IMAGE.decodeSpatial(bytes);
        if (!image.planes || !image.planes.length) fail("the image has no colour channels.");
        return extractPlanes(image.planes, password, options, function (plane) {
            return spatialChannelCapacity(plane.length);
        }, image);
    }

    function jpegChannelCapacity(plane) {
        var nonzero = 0;
        for (var i = 0; i < plane.length; i++) {
            if (plane[i] !== 0) nonzero++;
        }
        var capacity = Math.floor((nonzero * 0.05) / 8);
        var groups = Math.floor(capacity / 16);
        capacity = (groups - 1) * 16;
        capacity -= 36;
        return capacity < 0 ? 0 : capacity;
    }

    function hstegoJpegPlanes(input) {
        if (typeof cfDecodeJpegCoefficients !== "function") {
            fail("the JPEG coefficient reader is not loaded.");
        }
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(input);
        } catch (err) {
            fail("could not read the JPEG's DCT coefficients: " + (err && err.message ? err.message : err));
        }
        var components = decoded.components;
        if (!components || !components.length) fail("the JPEG has no DCT components.");
        if (components.length !== 1 && components.length !== 3) {
            fail("HStego 0.6.1 supports grayscale and three-component JPEG carriers; this JPEG has " + components.length + " components.");
        }

        /* hstegolib's jpeg_load turns libjpeg's [blockY][blockX][8][8] into the
         * (blockY*8 + i, blockX*8 + j) coefficient image that unhide_raw flattens
         * row-major. jpeg-coeff keeps the same natural 64-value blocks, so this is
         * the only layout translation needed.
         */
        var planes = [];
        for (var c = 0; c < components.length; c++) {
            var component = components[c];
            var blockCols = component.blocksPerLine;
            var blockRows = component.blocksPerColumn;
            if (!blockCols || !blockRows) fail("JPEG component " + c + " has no coefficient blocks.");
            var out = new Int32Array(blockCols * 8 * blockRows * 8);
            for (var by = 0; by < blockRows; by++) {
                var row = component.blocks[by];
                for (var bx = 0; bx < blockCols; bx++) {
                    var block = row && row[bx];
                    if (!block) fail("the JPEG scan data is incomplete.");
                    for (var i = 0; i < 8; i++) {
                        for (var j = 0; j < 8; j++) {
                            out[(by * 8 + i) * blockCols * 8 + bx * 8 + j] = block[i * 8 + j] | 0;
                        }
                    }
                }
            }
            planes.push(out);
        }
        return {format: "JPEG", width: decoded.width, height: decoded.height, planes: planes};
    }

    async function extractJpeg(input, password, options) {
        var bytes = toBytes(input);
        if (bytes.length > MAX_IMAGE_FILE_SIZE) {
            fail("the image is larger than HStego 0.6.1's 100 MiB input limit.");
        }
        var jpeg = hstegoJpegPlanes(bytes);
        return extractPlanes(jpeg.planes, password, options, jpegChannelCapacity, jpeg);
    }

    /* ------------------------------------------------------ hide direction */
    function randomBytes(count) {
        var out = new Uint8Array(count);
        var source = typeof globalThis !== "undefined" ? globalThis.crypto : null;
        if (source && typeof source.getRandomValues === "function") {
            source.getRandomValues(out);
        } else {
            for (var i = 0; i < count; i++) out[i] = Math.floor(Math.random() * 256);
        }
        return out;
    }

    // AES-EAX encryption: the same MAC-then-CTR construction eaxDecrypt reverses.
    function eaxEncrypt(key, nonce, plaintext) {
        key = toBytes(key);
        nonce = toBytes(nonce);
        plaintext = toBytes(plaintext);
        if (key.length !== 32) fail("AES-EAX needs a 32-byte key.");
        if (nonce.length !== BLOCK) fail("the EAX nonce is not 16 bytes.");
        var rounds = aesRounds(key);
        var nonceMac = cmacWithRounds(rounds, concatBytes(domainBlock(0), nonce));
        var ciphertext = ctrCrypt(rounds, nonceMac, plaintext);
        var headerMac = cmacWithRounds(rounds, domainBlock(1));
        var ciphertextMac = cmacWithRounds(rounds, concatBytes(domainBlock(2), ciphertext));
        var tag = new Uint8Array(BLOCK);
        for (var i = 0; i < BLOCK; i++) tag[i] = nonceMac[i] ^ headerMac[i] ^ ciphertextMac[i];
        return {ciphertext: ciphertext, tag: tag};
    }

    // The STC embed, greedily: every syndrome row owns its own block of columns and the
    // matrix's first row bit is always set, so flipping a block's first column fixes that
    // row and touches only the rows that come after it.
    function stcEmbedBits(vector, messageBits, matrixHeight) {
        var M = messageBits ? messageBits.length : 0;
        var source = toBytes(vector);
        if (!M) return new Uint8Array(source);
        if (matrixHeight == null) matrixHeight = 10;
        if (!Number.isInteger(matrixHeight) || matrixHeight < 2 || matrixHeight > 31) {
            fail("invalid STC constraint height " + matrixHeight + ".");
        }
        var n = source.length;
        if (n < M) fail("the STC message is longer than its cover vector.");

        var invalpha = n / M;
        var shorter = Math.floor(invalpha);
        var longer = Math.ceil(invalpha);
        var columnsShort = getMatrix(shorter, matrixHeight);
        var columnsLong = getMatrix(longer, matrixHeight);
        var widths = new Uint32Array(M);
        var longMatrix = new Uint8Array(M);
        var heights = new Uint32Array(M);
        var starts = new Uint32Array(M);
        var worm = 0;
        var i, j;
        for (i = 0; i < M; i++) {
            if (worm + longer <= (i + 1) * invalpha + 0.5) {
                longMatrix[i] = 1;
                widths[i] = longer;
                worm += longer;
            } else {
                widths[i] = shorter;
                worm += shorter;
            }
        }

        var y = new Uint8Array(n);
        for (i = 0; i < n; i++) y[i] = source[i] ? 1 : 0;
        var bits = new Uint8Array(M + matrixHeight);
        var index = 0;
        var height = matrixHeight;
        for (var s = 0; s < M; s++) {
            starts[s] = index;
            heights[s] = height;
            var columns = longMatrix[s] ? columnsLong : columnsShort;
            for (var k = 0; k < widths[s] && index < n; k++, index++) {
                if (!y[index]) continue;
                var column = columns[k];
                for (j = 0; j < height; j++) bits[s + j] ^= (column >> j) & 1;
            }
            if (M - s <= matrixHeight) height--;
        }

        for (s = 0; s < M; s++) {
            if (bits[s] === (messageBits[s] & 1)) continue;
            var columns2 = longMatrix[s] ? columnsLong : columnsShort;
            // The first column of a block usually carries the row bit, but one width does
            // not, so take the first column that does.
            var pick = -1;
            for (var k2 = 0; k2 < widths[s] && starts[s] + k2 < n; k2++) {
                if (columns2[k2] & 1) {
                    pick = k2;
                    break;
                }
            }
            if (pick < 0) fail("the STC cover vector is too short for its message.");
            y[starts[s] + pick] ^= 1;
            var fix = columns2[pick];
            for (j = 0; j < heights[s]; j++) bits[s + j] ^= (fix >> j) & 1;
        }
        return y;
    }

    // The two-layer embed the extractor reads with stcUnhide: layer 2 (bit 1) carries the
    // first half of the message and layer 1 (bit 0) the rest, each through its own
    // permutation of the channel.
    function stcMlEmbed(values, messageBits, matrixHeight) {
        var n = values.length;
        var total = messageBits.length;
        var secondLayer = Math.floor(total / 2);
        var layers = [
            {bit: 1, message: messageBits.subarray(0, secondLayer)},
            {bit: 0, message: messageBits.subarray(secondLayer)}
        ];
        for (var layer = 0; layer < layers.length; layer++) {
            var message = layers[layer].message;
            if (!message.length) continue;
            var perm = randperm(n, message.length);
            var plane = new Uint8Array(n);
            var i;
            // The extractor builds plane[perm[i]] from the stego sample at i, so the cover
            // plane to embed into is built the same way round.
            for (i = 0; i < n; i++) plane[perm[i]] = (values[i] >> layers[layer].bit) & 1;
            var embedded = stcEmbedBits(plane, message, matrixHeight || 10);
            for (i = 0; i < n; i++) {
                var bit = embedded[perm[i]] & 1;
                values[i] = (values[i] & ~(1 << layers[layer].bit)) | (bit << layers[layer].bit);
            }
        }
        return values;
    }

    // Embed a run of message bits into one channel, shuffled by the password seed the way
    // the extractor shuffles it, starting `skip` samples in.
    function embedChannel(channel, seed, skip, messageBits, limit) {
        if (!messageBits.length) return;
        var order = pythonRandom(seed).shuffle(channel.length);
        var shuffled = new Uint8Array(channel.length);
        var i;
        for (i = 0; i < channel.length; i++) shuffled[i] = channel[order[i]];
        var vector = limit ? shuffled.subarray(skip, skip + limit) : shuffled.subarray(skip);
        stcMlEmbed(vector, messageBits, 10);
        for (i = 0; i < channel.length; i++) channel[order[i]] = shuffled[i];
    }

    async function zlibDeflate(bytes) {
        if (typeof CompressionStream !== "function") {
            fail("this browser cannot compress the HC1 payload (CompressionStream is missing).");
        }
        var stream = new Blob([toBytes(bytes)]).stream().pipeThrough(new CompressionStream("deflate"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    // The whole spatial hide: decode the cover's planes, protect the payload as HC1 and an
    // EAX container, embed the 40-byte header into channel 0's first 640 shuffled pixels
    // and the ciphertext across the channels by capacity. The caller turns the planes back
    // into a PNG; returns {width, height, planes}.
    async function hideSpatial(input, password, payload) {
        var image = await CF_HSTEGO_IMAGE.decodeSpatial(toBytes(input));
        if (!image.planes || !image.planes.length) fail("the image has no colour channels.");
        var planes = [];
        for (var p = 0; p < image.planes.length; p++) planes.push(new Uint8Array(image.planes[p]));

        var data = toBytes(payload);
        var compressed = await zlibDeflate(data);
        var plain = new Uint8Array(12 + compressed.length);
        plain.set(CIPHER_MAGIC, 0);
        var size = data.length;
        for (var b = 0; b < 8; b++) plain[4 + b] = Math.floor(size / Math.pow(2, 8 * (7 - b))) & 0xff;
        plain.set(compressed, 12);

        var session = await createSession(password);
        var seed = seedFromBytes(await session.deriveSeed());
        var salt = randomBytes(BLOCK);
        var payloadKey = await session.derivePayloadKey(salt);
        var nonce = randomBytes(BLOCK);
        var enc = eaxEncrypt(payloadKey, nonce, plain);
        var cipherBlock = new Uint8Array(3 * BLOCK + enc.ciphertext.length);
        cipherBlock.set(salt, 0);
        cipherBlock.set(nonce, BLOCK);
        cipherBlock.set(enc.tag, 2 * BLOCK);
        cipherBlock.set(enc.ciphertext, 3 * BLOCK);

        var headerPlain = new Uint8Array(8);
        headerPlain.set(HEADER_MAGIC, 0);
        var total = cipherBlock.length;
        headerPlain[4] = (total >>> 24) & 0xff;
        headerPlain[5] = (total >>> 16) & 0xff;
        headerPlain[6] = (total >>> 8) & 0xff;
        headerPlain[7] = total & 0xff;
        var headerKey = await session.deriveHeaderKey();
        var headerNonce = randomBytes(BLOCK);
        var headerEnc = eaxEncrypt(headerKey, headerNonce, headerPlain);
        var header = new Uint8Array(HEADER_SIZE);
        header.set(headerNonce, 0);
        header.set(headerEnc.tag, BLOCK);
        header.set(headerEnc.ciphertext, 2 * BLOCK);

        var capacities = [];
        for (var c = 0; c < planes.length; c++) capacities.push(spatialChannelCapacity(planes[c].length));
        var chunks = splitLengthsByCapacity(cipherBlock.length, effectivePayloadCapacities(capacities));
        if (planes[0].length < HEADER_COVER_LEN) {
            fail("the cover is too small for the HStego header (its first channel needs 640 pixels).");
        }
        // The header uses exactly the first 640 shuffled samples of channel 0, the same
        // slice unhideHeader reads, so its vector length must not be the whole channel.
        embedChannel(planes[0], seed, 0, bytesToBits(header), HEADER_COVER_LEN);
        var at = 0;
        for (c = 0; c < planes.length; c++) {
            var chunk = chunks[c];
            if (!chunk) continue;
            var bits = bytesToBits(cipherBlock.subarray(at, at + chunk));
            embedChannel(planes[c], seed, c === 0 ? HEADER_COVER_LEN : 0, bits);
            at += chunk;
        }
        return {width: image.width, height: image.height, planes: planes};
    }

    // The extractor packs its syndrome bits least-significant bit of each byte first
    // (packBits), so the message bits are laid out the same way.
    function bytesToBits(bytes) {
        var list = toBytes(bytes);
        var out = new Uint8Array(list.length * 8);
        for (var i = 0; i < list.length; i++) {
            for (var b = 0; b < 8; b++) out[i * 8 + b] = (list[i] >> b) & 1;
        }
        return out;
    }

    return {
        constants: {
            HEADER_SIZE: HEADER_SIZE,
            HEADER_COVER_LEN: HEADER_COVER_LEN,
            MAX_DECOMPRESSED_SIZE: MAX_DECOMPRESSED_SIZE,
            MAX_IMAGE_FILE_SIZE: MAX_IMAGE_FILE_SIZE,
            SCRYPT_N: SCRYPT_N,
            SCRYPT_R: SCRYPT_R,
            SCRYPT_P: SCRYPT_P
        },
        createScrypt: createScrypt,
        createSession: createSession,
        eaxDecrypt: eaxDecrypt,
        cmac: cmac,
        unpackPayload: unpackPayload,
        pythonRandom: pythonRandom,
        seedFromBytes: seedFromBytes,
        cppRandom: cppRandom,
        randperm: randperm,
        getMatrix: getMatrix,
        stcExtract: stcExtract,
        stcMlExtract: stcMlExtract,
        spatialChannelCapacity: spatialChannelCapacity,
        jpegChannelCapacity: jpegChannelCapacity,
        splitLengthsByCapacity: splitLengthsByCapacity,
        extractSpatial: extractSpatial,
        hideSpatial: hideSpatial,
        stcEmbedBits: stcEmbedBits,
        embedChannel: embedChannel,
        stcMlEmbed: stcMlEmbed,
        unhideHeader: unhideHeader,
        shuffledChannel: shuffledChannel,
        extractJpeg: extractJpeg
    };
})();
