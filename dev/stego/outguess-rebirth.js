/* CipherFlow Outguess Rebirth (OGR Web) extractor ---------------------------
 * Extracts the file hidden in a baseline 4:2:0 JPEG by OGR Web, the browser
 * build of Outguess Rebirth (https://nightfallen.com/tools/ogr-web/). This is
 * a different format from original OutGuess 0.2/0.4, which runtime.js reads:
 * it walks coefficient-parity bits in MCU order, reads a 24-byte obfuscated
 * header with an RC4 iterator, derives keys from a 4-32 character password,
 * stretches an AES-256 key for 1,048,576 rounds and decrypts an AES-CTR
 * plaintext holding a UTF-16LE filename and optionally Huffman-coded data.
 *
 * Plain, import-free script: concatenated into the generated
 * CipherFlowStego worker module after runtime.js, whose md5,
 * aesExpandKeySize and aesEncryptBlock helpers it calls at run time.
 */
var CF_OGR = (function () {
    "use strict";

    var PREFIX = "Outguess Rebirth: ";
    var WALK_KEY = [
        0xae, 0x7d, 0x0a, 0xaf, 0x88, 0x56, 0x7e, 0x97,
        0x11, 0x8a, 0x75, 0xe5, 0x93, 0x9a, 0x73, 0x1a
    ];
    var HEADER_BYTES = 24;
    var BODY_HEADER_BYTES = 88;
    var PLAIN_HEADER_BYTES = 0x118;
    var STRETCH_ROUNDS = 0x100000;
    var STRETCH_COUNTER = 0x100001;
    var STRETCH_MAGIC = 0xa6a6a6a6;
    var STRETCH_MAGIC_BYTE = 0xa6;
    var MAX_HUFF_BITS = 16;
    var MAX_OUTPUT = 256 * 1024 * 1024;
    var MAX_SYMBOLS = 256;

    function fail(message) {
        throw new Error(PREFIX + message);
    }

    function toBytes(input) {
        if (input instanceof Uint8Array) return input;
        if (typeof ArrayBuffer !== "undefined" && input instanceof ArrayBuffer) {
            return new Uint8Array(input);
        }
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        if (Array.isArray(input)) return Uint8Array.from(input, function (value) { return value & 255; });
        fail("expected a JPEG carrier as binary data.");
    }

    function readLE32(bytes, offset) {
        return (bytes[offset] | (bytes[offset + 1] << 8) |
            (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
    }

    function readBE32(bytes, offset) {
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    }

    function writeLE32(bytes, offset, value) {
        bytes[offset] = value & 255;
        bytes[offset + 1] = (value >>> 8) & 255;
        bytes[offset + 2] = (value >>> 16) & 255;
        bytes[offset + 3] = (value >>> 24) & 255;
    }

    // ------------------------------------------------------------------
    // JPEG structure and OGR coefficient-parity bit stream
    // ------------------------------------------------------------------

    function checkBaselineJpeg(bytes) {
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            fail("input is not a JPEG file.");
        }
        var pos = 2;
        var sawBaseline = false;
        var sawSos = false;
        while (pos + 1 < bytes.length) {
            if (bytes[pos] !== 0xff) {
                pos++;
                continue;
            }
            while (pos < bytes.length && bytes[pos] === 0xff) pos++;
            if (pos >= bytes.length) break;
            var marker = bytes[pos++];
            if (marker === 0xd9) break;
            if (marker === 0xda) {
                sawSos = true;
                break;
            }
            if (marker === 0x01 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) continue;
            if (pos + 1 >= bytes.length) fail("truncated JPEG marker segment.");
            var length = (bytes[pos] << 8) | bytes[pos + 1];
            if (length < 2) fail("malformed JPEG marker segment.");
            if (marker >= 0xc0 && marker <= 0xcf &&
                marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                if (marker === 0xc0 || marker === 0xc1) {
                    sawBaseline = true;
                } else if (marker === 0xc2) {
                    fail("progressive JPEGs are not supported; use a baseline 4:2:0 JPEG.");
                } else {
                    fail("this JPEG frame type is not supported; use a baseline 4:2:0 JPEG.");
                }
            }
            if (pos + length > bytes.length) fail("truncated JPEG marker segment.");
            pos += length;
        }
        if (!sawBaseline || !sawSos) fail("needs a baseline SOF0/SOF1 JPEG.");
    }

    function check420(decoded) {
        var components = decoded && decoded.components;
        if (!components || components.length !== 3) {
            fail("needs a three-component 4:2:0 JPEG.");
        }
        if (components[0].h !== 2 || components[0].v !== 2 ||
            components[1].h !== 1 || components[1].v !== 1 ||
            components[2].h !== 1 || components[2].v !== 1) {
            fail("needs a 4:2:0 JPEG with sampling 2x2, 1x1, 1x1.");
        }
    }

    function collectBlockBits(block, bits) {
        for (var k = 0; k < 64; k++) {
            var value = block[k];
            if (value !== 0 && value !== 1) bits.push(value & 1);
        }
    }

    function buildBits(decoded) {
        var y = decoded.components[0];
        var cb = decoded.components[1];
        var cr = decoded.components[2];
        // For 4:2:0, Cb/Cr have one block per MCU, so their visible counts
        // are the MCU grid. Y contributes the four visible blocks of each MCU.
        var bits = [];
        for (var mcuRow = 0; mcuRow < cb.blocksPerColumn; mcuRow++) {
            for (var mcuCol = 0; mcuCol < cb.blocksPerLine; mcuCol++) {
                for (var sy = 0; sy < 2; sy++) {
                    for (var sx = 0; sx < 2; sx++) {
                        var row = mcuRow * 2 + sy;
                        var col = mcuCol * 2 + sx;
                        if (row < y.blocksPerColumn && col < y.blocksPerLine) {
                            collectBlockBits(y.blocks[row][col], bits);
                        }
                    }
                }
                collectBlockBits(cb.blocks[mcuRow][mcuCol], bits);
                collectBlockBits(cr.blocks[mcuRow][mcuCol], bits);
            }
        }
        return Uint8Array.from(bits);
    }

    // ------------------------------------------------------------------
    // 24-byte header transform
    // ------------------------------------------------------------------

    var H_K1 = 0x95f7eeaf;
    var H_K2 = 0xb471f916;
    var H_K3 = 0xdc515cff;
    var H_K4 = 0x89f7548d;
    var H_K5 = 0xbb224868;
    var H_K6 = 0xf1bfcc63;

    function u32(value) {
        return value >>> 0;
    }

    function add32(a, b) {
        return (a + b) >>> 0;
    }

    function sub32(a, b) {
        return (a - b) >>> 0;
    }

    function stepRight(a, b, bits) {
        return ((((a >>> bits) ^ b) - a) >>> 0);
    }

    function stepLeft(a, b, bits) {
        return ((((a << bits) ^ b) - a) >>> 0);
    }

    function rotateLeft(a, b, bits) {
        return (((a << bits) ^ b) >>> 0);
    }

    function headerMix(s) {
        var s0 = s[0], s1 = s[3], s2 = s[7], s3 = s[1], s4 = s[5];
        var s5 = s[2], s6 = s[4], s7 = s[6], s8 = s[8];
        var t1 = sub32(s0, s1);
        var t2 = stepLeft(s2, t1, 8);
        var t3 = sub32(s3, s4);
        var t4 = stepRight(t2, t3, 2);
        var t5 = u32(t4 ^ H_K2);
        var t6 = sub32(sub32(rotateLeft(t4, s5, 11), H_K3), t5);
        var t7 = sub32(t6, s8);
        var t9 = sub32(sub32(s6, t1), H_K4);
        var t10 = stepRight(t6, t9, 4);
        var t12 = sub32(sub32(s7, t3), H_K5);
        var t13 = stepLeft(t10, t12, 10);
        var t14 = stepRight(t13, s8, 16);
        var t15 = sub32(t14, t7);
        var t17 = add32(t2, sub32(u32(-H_K6), t9));
        var t18 = stepLeft(t14, t17, 8);
        var t19 = sub32(t5, t12);
        var t20 = stepRight(t18, t19, 2);
        var t21 = stepLeft(t20, t7, 11);
        var t22 = sub32(t21, t15);
        var t23 = sub32(t10, t17);
        var t24 = stepRight(t21, t23, 4);
        var t25 = sub32(t13, t19);
        var t26 = stepLeft(t24, t25, 10);
        var t27 = stepRight(t26, t15, 16);
        var t29 = u32(sub32(t27, t22) ^ H_K1);
        return [t18, t20, t22, t23, t24, t25, t26, t27, t29];
    }

    function headerTransform(raw) {
        if (!raw || raw.length !== HEADER_BYTES) fail("header must be 24 bytes.");
        var w0 = readLE32(raw, 0), w1 = readLE32(raw, 4), w2 = readLE32(raw, 8);
        var w3 = readLE32(raw, 12), w4 = readLE32(raw, 16), w5 = readLE32(raw, 20);
        var a = sub32(w0, w1);
        var base = sub32(a, w3);
        var v28 = stepRight(a, w5, 4);
        var v37 = stepLeft(v28, w4, 10);
        var v40 = stepRight(v37, w3, 16);
        var v42 = u32(sub32(v40, base) ^ H_K1);
        var s = [w2, w1, base, w5, v28, w4, v37, v40, v42];
        for (var round = 0; round < 3; round++) s = headerMix(s);

        var s0 = s[0], s1 = s[3], s2 = s[7], s3 = s[1], s4 = s[5];
        var s5 = s[2], s6 = s[4], s7 = s[6], s8 = s[8];
        var t1 = sub32(s0, s1);
        var t2 = stepLeft(s2, t1, 8);
        var t3 = sub32(s3, s4);
        var t4 = stepRight(t2, t3, 2);
        var t5 = u32(t4 ^ H_K2);
        var t6 = sub32(sub32(rotateLeft(t4, s5, 11), H_K3), t5);
        var t7 = sub32(t6, s8);
        var t9 = sub32(sub32(s6, t1), H_K4);
        var t10 = stepRight(t6, t9, 4);
        var t12 = sub32(sub32(s7, t3), H_K5);
        var t13 = stepLeft(t10, t12, 10);
        var t14 = stepRight(t13, s8, 16);
        var t15 = sub32(t14, t7);
        var t17 = add32(t2, sub32(u32(-H_K6), t9));
        var t18 = stepLeft(t14, t17, 8);
        var t19 = sub32(t5, t12);
        var t20 = stepRight(t18, t19, 2);

        var out = new Uint8Array(HEADER_BYTES);
        writeLE32(out, 0, rotateLeft(t20, t7, 11));
        writeLE32(out, 4, t20);
        writeLE32(out, 8, t18);
        writeLE32(out, 12, t15);
        writeLE32(out, 16, sub32(t13, t19));
        writeLE32(out, 20, sub32(t10, t17));
        return out;
    }

    function headerDecode(raw) {
        var decoded = headerTransform(raw);
        return {
            seed: readLE32(decoded, 0),
            length: readLE32(decoded, 4),
            nonce: decoded.slice(8, 24)
        };
    }

    // ------------------------------------------------------------------
    // RC4 iterator, password KDF and avalanche
    // ------------------------------------------------------------------

    function Arc4() {
        this.i = 0;
        this.j = 0;
        this.s = new Uint8Array(256);
        for (var k = 0; k < 256; k++) this.s[k] = k;
    }

    Arc4.prototype.addRandom = function (data) {
        var n = data.length;
        if (!n) return;
        this.i = (this.i - 1) & 255;
        for (var k = 0; k < 256; k++) {
            this.i = (this.i + 1) & 255;
            var i = this.i;
            var si = this.s[i];
            this.j = (this.j + si + data[k % n]) & 255;
            var j = this.j;
            this.s[i] = this.s[j];
            this.s[j] = si;
        }
    };

    Arc4.prototype.byte = function () {
        this.i = (this.i + 1) & 255;
        var si = this.s[this.i];
        this.j = (this.j + si) & 255;
        var sj = this.s[this.j];
        this.s[this.i] = sj;
        this.s[this.j] = si;
        return this.s[(si + sj) & 255];
    };

    Arc4.prototype.word = function () {
        return ((this.byte() << 24) | (this.byte() << 16) |
            (this.byte() << 8) | this.byte()) >>> 0;
    };

    function initKey(label, key) {
        var arc4 = new Arc4();
        var input = [];
        for (var i = 0; i < label.length; i++) input.push(label.charCodeAt(i));
        for (i = 0; i < key.length; i++) input.push(key[i]);
        arc4.addRandom(CF_STEGO.md5(Uint8Array.from(input)));
        return arc4;
    }

    function Iterator(key) {
        this.skipmod = 32;
        this.a = initKey("Seeding", key);
        this.off = this.a.word() % this.skipmod;
    }

    Iterator.prototype.next = function () {
        if (!(this.skipmod > 0)) fail("malformed carrier bit index.");
        this.off += (this.a.word() % this.skipmod) + 1;
        return this.off;
    };

    Iterator.prototype.reseed = function (data) {
        this.a.addRandom(data);
    };

    Iterator.prototype.adapt = function (nbits, datalen) {
        var off = this.off;
        var x32 = (nbits / 32) | 0;
        var y = nbits - off;
        var sa = x32 < y ? 2.0 : 2.0 - (x32 - y) / x32;
        this.skipmod = Math.trunc(sa * (nbits - off) / (8.0 * datalen)) | 0;
    };

    function readByte(bits, it) {
        var tmp = 0;
        var pos = it.off;
        for (var b = 0; b < 8; b++) {
            if (pos < bits.length && bits[pos]) tmp |= 1 << b;
            pos = it.next();
        }
        return tmp;
    }

    function avalanche(x) {
        x = (Math.imul(x, 0x1001) + 0x7ed55d16) >>> 0;
        var t = Math.imul(((x >>> 0x13) ^ x ^ 0xc761c23c) >>> 0, 0x21) >>> 0;
        var y = (Math.imul(
            ((((t + 0xe9f8cc1d) >>> 0) ^ (((t + 0x165667b1) << 9) >>> 0)) >>> 0),
            9) + 0xfd7046c5) >>> 0;
        return ((y >>> 0x10) ^ y ^ 0xb55a4f09) >>> 0;
    }

    function kdf(charCodes) {
        var buf = charCodes.slice(0, 32);
        while (buf.length < 32) buf.push(0);
        var s = 0;
        var out = new Uint8Array(32);
        for (var k = 0; k < 8; k++) {
            var d = ((buf[4 * k] << 24) | (buf[4 * k + 1] << 16) |
                (buf[4 * k + 2] << 8) | buf[4 * k + 3]) >>> 0;
            s = avalanche((s ^ d) >>> 0);
            out[4 * k] = (s >>> 24) & 255;
            out[4 * k + 1] = (s >>> 16) & 255;
            out[4 * k + 2] = (s >>> 8) & 255;
            out[4 * k + 3] = s & 255;
        }
        return out;
    }

    function param1(a) {
        var s = ((a[28] << 24) | (a[29] << 16) | (a[30] << 8) | a[31]) >>> 0;
        for (var i = 0; i < 8; i++) s = avalanche(s);
        return [(s >>> 24) & 255, (s >>> 16) & 255, (s >>> 8) & 255, s & 255];
    }

    function derive(password) {
        if (typeof password !== "string") password = password == null ? "" : String(password);
        if (password.length < 4 || password.length > 32) {
            fail("password must be 4-32 characters.");
        }
        var codes = [];
        for (var i = 0; i < password.length; i++) codes.push(password.charCodeAt(i));
        return {
            A: kdf(codes.slice(0, 31)),
            p1: param1(kdf(codes.slice(0, 32)))
        };
    }

    // ------------------------------------------------------------------
    // AES-256 T-table decryptor used by the 1M-round key stretch
    // ------------------------------------------------------------------

    var FAST_AES = (function () {
        function gfMul(a, b) {
            var result = 0;
            for (var i = 0; i < 8; i++) {
                if (b & 1) result ^= a;
                var high = a & 0x80;
                a = (a << 1) & 255;
                if (high) a ^= 0x1b;
                b >>>= 1;
            }
            return result & 255;
        }

        function gfPow(a, power) {
            var result = 1;
            while (power > 0) {
                if (power & 1) result = gfMul(result, a);
                a = gfMul(a, a);
                power >>>= 1;
            }
            return result;
        }

        function rotl8(value, bits) {
            return ((value << bits) | (value >>> (8 - bits))) & 255;
        }

        function ror8Word(value) {
            return ((value >>> 8) | (value << 24)) >>> 0;
        }

        var sbox = new Uint8Array(256);
        var invSbox = new Uint8Array(256);
        for (var x = 0; x < 256; x++) {
            var inv = x === 0 ? 0 : gfPow(x, 254);
            var s = inv ^ rotl8(inv, 1) ^ rotl8(inv, 2) ^
                rotl8(inv, 3) ^ rotl8(inv, 4) ^ 0x63;
            sbox[x] = s;
            invSbox[s] = x;
        }

        var m9 = new Uint8Array(256), m11 = new Uint8Array(256);
        var m13 = new Uint8Array(256), m14 = new Uint8Array(256);
        for (var i = 0; i < 256; i++) {
            m9[i] = gfMul(i, 9);
            m11[i] = gfMul(i, 11);
            m13[i] = gfMul(i, 13);
            m14[i] = gfMul(i, 14);
        }

        var td0 = new Uint32Array(256), td1 = new Uint32Array(256);
        var td2 = new Uint32Array(256), td3 = new Uint32Array(256);
        for (var j = 0; j < 256; j++) {
            var si = invSbox[j];
            td0[j] = ((m14[si] << 24) | (m9[si] << 16) |
                (m13[si] << 8) | m11[si]) >>> 0;
            td1[j] = ror8Word(td0[j]);
            td2[j] = ror8Word(td1[j]);
            td3[j] = ror8Word(td2[j]);
        }

        function invMixColumn(word) {
            var b0 = word >>> 24, b1 = (word >>> 16) & 255;
            var b2 = (word >>> 8) & 255, b3 = word & 255;
            return (((m14[b0] ^ m11[b1] ^ m13[b2] ^ m9[b3]) << 24) |
                ((m9[b0] ^ m14[b1] ^ m11[b2] ^ m13[b3]) << 16) |
                ((m13[b0] ^ m9[b1] ^ m14[b2] ^ m11[b3]) << 8) |
                (m11[b0] ^ m13[b1] ^ m9[b2] ^ m14[b3])) >>> 0;
        }

        function decryptKeys(encryptionKeys) {
            var keys = new Uint32Array(60);
            for (var r = 0; r < 15; r++) {
                for (var c = 0; c < 4; c++) {
                    keys[r * 4 + c] = encryptionKeys[(14 - r) * 4 + c];
                }
            }
            for (r = 1; r < 14; r++) {
                for (c = 0; c < 4; c++) {
                    keys[r * 4 + c] = invMixColumn(keys[r * 4 + c]);
                }
            }
            return keys;
        }

        function decryptInto(src, dst, keys) {
            var t0 = (((src[0] << 24) | (src[1] << 16) | (src[2] << 8) | src[3]) ^ keys[0]) >>> 0;
            var t1 = (((src[4] << 24) | (src[5] << 16) | (src[6] << 8) | src[7]) ^ keys[1]) >>> 0;
            var t2 = (((src[8] << 24) | (src[9] << 16) | (src[10] << 8) | src[11]) ^ keys[2]) >>> 0;
            var t3 = (((src[12] << 24) | (src[13] << 16) | (src[14] << 8) | src[15]) ^ keys[3]) >>> 0;
            for (var r = 1; r < 14; r++) {
                var o = r * 4;
                var a0 = (td0[t0 >>> 24] ^ td1[(t3 >>> 16) & 255] ^
                    td2[(t2 >>> 8) & 255] ^ td3[t1 & 255] ^ keys[o]) >>> 0;
                var a1 = (td0[t1 >>> 24] ^ td1[(t0 >>> 16) & 255] ^
                    td2[(t3 >>> 8) & 255] ^ td3[t2 & 255] ^ keys[o + 1]) >>> 0;
                var a2 = (td0[t2 >>> 24] ^ td1[(t1 >>> 16) & 255] ^
                    td2[(t0 >>> 8) & 255] ^ td3[t3 & 255] ^ keys[o + 2]) >>> 0;
                var a3 = (td0[t3 >>> 24] ^ td1[(t2 >>> 16) & 255] ^
                    td2[(t1 >>> 8) & 255] ^ td3[t0 & 255] ^ keys[o + 3]) >>> 0;
                t0 = a0; t1 = a1; t2 = a2; t3 = a3;
            }
            var e0 = ((((invSbox[t0 >>> 24] << 24) | (invSbox[(t3 >>> 16) & 255] << 16) |
                (invSbox[(t2 >>> 8) & 255] << 8) | invSbox[t1 & 255]) >>> 0) ^ keys[56]) >>> 0;
            var e1 = ((((invSbox[t1 >>> 24] << 24) | (invSbox[(t0 >>> 16) & 255] << 16) |
                (invSbox[(t3 >>> 8) & 255] << 8) | invSbox[t2 & 255]) >>> 0) ^ keys[57]) >>> 0;
            var e2 = ((((invSbox[t2 >>> 24] << 24) | (invSbox[(t1 >>> 16) & 255] << 16) |
                (invSbox[(t0 >>> 8) & 255] << 8) | invSbox[t3 & 255]) >>> 0) ^ keys[58]) >>> 0;
            var e3 = ((((invSbox[t3 >>> 24] << 24) | (invSbox[(t2 >>> 16) & 255] << 16) |
                (invSbox[(t1 >>> 8) & 255] << 8) | invSbox[t0 & 255]) >>> 0) ^ keys[59]) >>> 0;
            dst[0] = (e0 >>> 24) & 255; dst[1] = (e0 >>> 16) & 255;
            dst[2] = (e0 >>> 8) & 255; dst[3] = e0 & 255;
            dst[4] = (e1 >>> 24) & 255; dst[5] = (e1 >>> 16) & 255;
            dst[6] = (e1 >>> 8) & 255; dst[7] = e1 & 255;
            dst[8] = (e2 >>> 24) & 255; dst[9] = (e2 >>> 16) & 255;
            dst[10] = (e2 >>> 8) & 255; dst[11] = e2 & 255;
            dst[12] = (e3 >>> 24) & 255; dst[13] = (e3 >>> 16) & 255;
            dst[14] = (e3 >>> 8) & 255; dst[15] = e3 & 255;
        }

        return { decryptKeys: decryptKeys, decryptInto: decryptInto };
    })();

    function kstretch(AS, Kw, Ap) {
        var encryptionKeys = CF_STEGO.aesExpandKeySize(AS);
        var decryptKeys = FAST_AES.decryptKeys(encryptionKeys);
        var state = new Uint8Array(Kw);
        var block = new Uint8Array(16);
        var output = new Uint8Array(16);
        var fb0 = readLE32(Ap, 0);
        var f1 = Ap[4], f2 = Ap[5], f3 = Ap[6], f4 = Ap[7];
        var counter = STRETCH_COUNTER;
        for (var r = 0; r < STRETCH_ROUNDS; r++) {
            counter--;
            var d0 = (fb0 ^ counter) >>> 0;
            block[0] = d0 & 255;
            block[1] = (d0 >>> 8) & 255;
            block[2] = (d0 >>> 16) & 255;
            block[3] = (d0 >>> 24) & 255;
            block[4] = f1; block[5] = f2; block[6] = f3; block[7] = f4;
            block[8] = state[24]; block[9] = state[25];
            block[10] = state[26]; block[11] = state[27];
            block[12] = state[28]; block[13] = state[29];
            block[14] = state[30]; block[15] = state[31];
            FAST_AES.decryptInto(block, output, decryptKeys);
            fb0 = readLE32(output, 0);
            f1 = output[4]; f2 = output[5]; f3 = output[6]; f4 = output[7];
            state.copyWithin(8, 0, 24);
            for (var q = 0; q < 8; q++) state[q] = output[8 + q];
        }
        var valid = fb0 === STRETCH_MAGIC &&
            f1 === STRETCH_MAGIC_BYTE && f2 === STRETCH_MAGIC_BYTE &&
            f3 === STRETCH_MAGIC_BYTE && f4 === STRETCH_MAGIC_BYTE;
        return {key: state, valid: valid};
    }

    function aesCtr(ciphertext, key, iv) {
        var roundKeys = CF_STEGO.aesExpandKeySize(key);
        var base = readLE32(iv, 0);
        var output = new Uint8Array(ciphertext.length);
        var block = new Uint8Array(16);
        for (var j = 4; j < 16; j++) block[j] = iv[j];
        for (var i = 0; i < ciphertext.length; i += 16) {
            var counter = (base + (i >> 4) + 1) >>> 0;
            block[0] = counter & 255;
            block[1] = (counter >>> 8) & 255;
            block[2] = (counter >>> 16) & 255;
            block[3] = (counter >>> 24) & 255;
            var stream = CF_STEGO.aesEncryptBlock(block, roundKeys);
            var limit = Math.min(16, ciphertext.length - i);
            for (j = 0; j < limit; j++) output[i + j] = ciphertext[i + j] ^ stream[j];
        }
        return output;
    }

    // ------------------------------------------------------------------
    // Decrypted message and Huffman payload
    // ------------------------------------------------------------------

    function huffmanDecompress(data) {
        if (!data || data.length < 8) {
            fail("compressed payload is missing its Huffman header.");
        }
        var symbolCount = readBE32(data, 0);
        var outputLength = readBE32(data, 4);
        if (symbolCount > MAX_SYMBOLS) {
            fail("compressed payload has too many Huffman symbols.");
        }
        if (outputLength > MAX_OUTPUT) {
            fail("compressed payload declares an output that is too large.");
        }
        if (symbolCount > Math.floor((data.length - 8) / 3)) {
            fail("compressed payload's Huffman table is truncated.");
        }
        var table = Object.create(null);
        var pos = 8;
        for (var i = 0; i < symbolCount; i++) {
            if (pos + 2 > data.length) fail("compressed payload's Huffman table is truncated.");
            var symbol = data[pos];
            var codeLength = data[pos + 1];
            if (codeLength < 1 || codeLength > MAX_HUFF_BITS) {
                fail("compressed payload has an invalid Huffman code length.");
            }
            var codeBytes = (codeLength + 7) >> 3;
            if (pos + 2 + codeBytes > data.length) {
                fail("compressed payload's Huffman table is truncated.");
            }
            var code = 0;
            for (var j = 0; j < codeBytes; j++) code |= data[pos + 2 + j] << (8 * j);
            pos += 2 + codeBytes;
            var reversed = 0;
            for (var b = 0; b < codeLength; b++) {
                reversed |= ((code >>> b) & 1) << (codeLength - 1 - b);
            }
            table[codeLength + ":" + reversed] = symbol;
        }
        var remainingBits = (data.length - pos) * 8;
        if (outputLength > remainingBits) {
            fail("compressed payload's output length exceeds its bit stream.");
        }
        var output = new Uint8Array(outputLength);
        var written = 0;
        var accumulator = 0;
        var accumulatorLength = 0;
        for (i = pos; i < data.length && written < outputLength; i++) {
            var byte = data[i];
            for (var k = 0; k < 8; k++) {
                accumulator = (accumulator << 1) | ((byte >>> k) & 1);
                accumulatorLength++;
                var value = table[accumulatorLength + ":" + accumulator];
                if (value !== undefined) {
                    output[written++] = value;
                    accumulator = 0;
                    accumulatorLength = 0;
                    if (written === outputLength) break;
                } else if (accumulatorLength >= MAX_HUFF_BITS) {
                    fail("compressed payload has an invalid Huffman bitstream.");
                }
            }
        }
        if (written !== outputLength) {
            fail("compressed payload's Huffman data ended early.");
        }
        return output;
    }

    function parseMessage(plaintext) {
        if (plaintext.length < PLAIN_HEADER_BYTES) {
            fail("decrypted payload is too short to be an Outguess Rebirth message.");
        }
        var offset = readLE32(plaintext, 0);
        var compressed = readLE32(plaintext, 8);
        var dataLength = readLE32(plaintext, 76);
        var end = 12;
        while (end + 1 < plaintext.length &&
            !(plaintext[end] === 0 && plaintext[end + 1] === 0)) {
            end += 2;
        }
        if (end + 1 >= plaintext.length) {
            fail("decrypted payload has no filename terminator.");
        }
        var name = "";
        for (var i = 12; i < end; i += 2) {
            name += String.fromCharCode(plaintext[i] | (plaintext[i + 1] << 8));
        }
        var data;
        if (offset > 0 && offset <= plaintext.length) data = plaintext.slice(offset);
        else data = plaintext.slice(end + 2);
        if (dataLength > 0) {
            if (dataLength > data.length) {
                fail("decrypted payload is shorter than its stored data length.");
            }
            data = data.slice(0, dataLength);
        }
        if (compressed === 1) data = huffmanDecompress(data);
        return {name: name, data: data};
    }

    function cleanFileName(name) {
        var label = String(name == null ? "" : name).replace(/\0/g, "").trim();
        label = label.replace(/^.*[\\\/]/, "");
        label = label.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").slice(0, 160).trim();
        return label || "output.bin";
    }

    function extract(input, password) {
        var bytes = toBytes(input);
        checkBaselineJpeg(bytes);
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            fail("could not read the JPEG DCT coefficients (" +
                (err && err.message ? err.message : String(err)) + ").");
        }
        check420(decoded);
        var bits = buildBits(decoded);

        var iterator = new Iterator(WALK_KEY);
        var rawHeader = new Uint8Array(HEADER_BYTES);
        for (var i = 0; i < HEADER_BYTES; i++) rawHeader[i] = readByte(bits, iterator);
        var header = headerDecode(rawHeader);
        if (!(header.length >= BODY_HEADER_BYTES &&
            header.length <= (bits.length >>> 3))) {
            fail("no Outguess Rebirth payload found (header length is implausible); not an Outguess Rebirth stego image.");
        }

        var secret = derive(password);
        for (var k = 0; k < 8; k++) {
            iterator.reseed([header.nonce[2 * k + 1], header.nonce[2 * k]]);
        }
        for (k = 0; k < 2; k++) {
            iterator.reseed([secret.p1[2 * k + 1], secret.p1[2 * k]]);
        }
        iterator.reseed([header.seed & 255, (header.seed >>> 8) & 255]);

        var body = new Uint8Array(header.length);
        for (i = 0; i < header.length; i++) {
            iterator.adapt(bits.length, header.length - i);
            body[i] = readByte(bits, iterator);
        }
        var selected = body.subarray(0, 32);
        var iv = body.subarray(32, 48);
        var ap = body.subarray(48, 56);
        var kw = body.subarray(56, 88);
        var ciphertext = body.subarray(88);
        var as = new Uint8Array(32);
        for (i = 0; i < 32; i++) as[i] = selected[i] ^ secret.A[i];

        var stretched = kstretch(as, kw, ap);
        if (!stretched.valid) {
            fail("wrong password, or this JPEG is not an Outguess Rebirth carrier.");
        }
        var plaintext = aesCtr(ciphertext, stretched.key, iv);
        var message = parseMessage(plaintext);
        return [new File([message.data], cleanFileName(message.name))];
    }

    return {
        extract: extract,
        headerTransform: headerTransform,
        headerDecode: headerDecode,
        huffmanDecompress: huffmanDecompress
    };
})();
