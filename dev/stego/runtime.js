/* CipherFlow steganography runtime ------------------------------------------------
 * Plain script, concatenated into the generated CipherFlowStego worker module. It is
 * deliberately import-free: operation bodies are serialized into worker text, so every
 * helper they call has to travel in the same string. The Node self-test evaluates this
 * exact generated module, which is why nothing here touches the DOM.
 *
 * Decoders:
 *   OpenStego  RandomLSB and sequential LSB, header v1/v2, optional password
 *              (PBEWithMD5AndDES or PBES2/HMAC-SHA256/AES) and optional GZIP
 *              compression.
 *   JPHide     JPSeek's coefficient scan for JPHide 0.3 on Linux (big-endian
 *              streams) and JPHide/JPSeek 0.5/0.51 on Windows (native
 *              little-endian streams, mode selector bit, LZO1X payloads), for
 *              3-component JPEGs.
 *   JSteg      Derek Upham's JPEG v4 patch: the LSBs of quantised DCT
 *              coefficients in scan order (skipping 0 and +1), with the 5-bit
 *              length-width header.
 *   StegoShare StegoShare 1.01's multi-image LSB layout, MD5-keyed by pixel bits
 *              the embedder leaves untouched, for PNG carriers and ZIP sets.
 *   StegFS     StegFS 2015.08 and 202X.XX volume blocks: path/name-derived
 *              inode locations, AES-256-CBC with SHA-256 block checks, and
 *              PBKDF2/HMAC-SHA256 for the 202X.XX format.
 *   OutGuess   OutGuess 0.2's coefficient-parity bitmap, MD5-prefixed RC4
 *              iterator and streams, default/custom keys, and optional
 *              (23,12,7) Golay error correction.
 *   SNOW       Matthew Kwan's trailing-whitespace carriers: a tab starts the
 *              message, each group of 0-7 spaces carries 3 bits, and the
 *              optional -C Huffman layer and -p ICE/CFB encryption are undone
 *              after the bits are read.
 *   Gifshuffle Matthew Kwan's GIF palette permutation: a factoradic number is
 *              read from the global colour table's unique colours, least-
 *              significant bit first, with optional -C Huffman and -p ICE/CFB.
 *   StegoLSB   stego-lsb 1.7.4's image layout: a little-endian, capacity-sized
 *              length tag, then the payload in the low bits of each channel
 *              value, read from 8-bit PNG and 24/32-bit BMP samples directly.
 *   Hide4PGP   Heinz Repp's Hide4PGP 2.0 BMP/WAV/VOC carriers: a self-delimiting
 *              1-4 byte length, an 8-bit CFB descrambler, and payload bits
 *              spread evenly over the carrier's low bits, with a palette-red
 *              LSB path for 8-bit BMPs.
 *   HiddenWave techchipnet's WAV text carrier: the LSB of every PCM data byte,
 *              eight bits per character, MSB first, ending at the first "###";
 *              text only, with no password or length field.
 *   Stegano    Stegano 3.0's RGB LSB image carrier: an ASCII byte count and a
 *              colon, then the message in three bits per pixel, with the
 *              library's generator sequence and -s shift supplied by the caller.
 *   wbStego4open 4.3's plaintext carriers: 4/8/24-bit BMP pixels, compatible
 *              text/HTML and PDF tab/space groups, standard text spaces/NULs,
 *              even distribution, and protected/legacy headers refused.
 *   StegCloak  1.1.1's zero-width text carrier: a six-code-point alphabet,
 *              LZUTF8 compression, byte complement, AES-256-CTR and an
 *              optional HMAC-SHA256, keyed by PBKDF2-HMAC-SHA512.
 *   PDFStego   aagallag's AES-128-GCM PDF text carrier: base64 in a PDF
 *              literal or hex string, keyed by PBKDF2-HMAC-SHA1.
 *   pdf_hide   Nicolas Canceill's TJ-kerning carrier: SHA-1 numerals,
 *              logistic/Python-random selection, CheckStr and FlagStr.
 *   WavSteg    stego-lsb 1.7.4's headerless PCM layout: the low bits of the
 *              interleaved little-endian samples, MSB first, with the -n and
 *              -b settings supplied by the caller.
 *   SilentEye  BMP/WAV low-bit and JPEG luminance-interval plug-ins: 32-bit
 *              header, Data blob, optional qCompress, and the passphrase-seeded
 *              stego table the JPEG plug-in uses.
 *   DeepSound  WAV, FLAC and APE carriers from DeepSound 2.0 through 2.3; the
 *              FLAC and APE containers are decoded to their lossless PCM in
 *              flac-decode.js and ape-decode.js before the low-nibble scan.
 *   Steghide   JPEG non-zero DCT coefficients, passphrase-seeded lazy selector,
 *              24-bit header, all three Rijndael block sizes and the seven
 *              block-cipher modes, zlib, mhash CRC32 and filename.
 *
 * Each format is reconstructed from its published source: OpenStego
 * (LSBInputStream / RandomLSBInputStream / OpenStegoCrypto), Allan Latham's
 * JPHide/JPSeek 0.3 and 0.5/0.51 (jpseek.c, bf.c, ltable.h), JSteg
 * (bitsource.c / bitsink.c from the jpeg-jsteg-v4 patch), StegoShare
 * 1.01 (Stego.java), StegFS (stegfs.c, mkfs.c), OutGuess 0.2
 * (jpg.c, iterator.c, arc.c, golay.c), SNOW 20130616 (encode.c,
 * compress.c, encrypt.c, ice.c, huffcode.h), Gifshuffle 2.0 (encode.c,
 * compress.c, encrypt.c, ice.c, huffcode.h), stego-lsb 1.7.4
 * (LSBSteg.py, WavSteg.py, bit_manipulation.py), techchipnet's HiddenWave 1.0
 * (HiddenWave.py, ExWave.py), Stegano 3.0.0 (tools.py, lsb/lsb.py,
 * lsb/generators.py), wbStego4open 4.3 (BMPReplace.pas, ASCIIInsert.pas,
 * ASCIIReplace.pas, PDFInsert.pas and DataFile.pas), StegCloak 1.1.1
 * (message.js, compact.js, encrypt.js and util.js), LZUTF8 0.5.5's
 * Decompressor, aagallag's PDFStego (stegolib.cpp, pdfstego.cpp),
 * Nicolas Canceill's PDF HIDE 0.0 (pdf_algo.py, encoding.py, chaos.py) and
 * Heinz Repp's Hide4PGP 2.0 (hide4pgp.c, utils.c, scramble.c, bmp.c, wav.c,
 * voc.c).
 */
var CF_STEGO = (function () {
    "use strict";

    var MAX_OUTPUT = 512 * 1024 * 1024;

    function fail(message) {
        throw new Error(message);
    }

    function toBytes(input) {
        if (input instanceof ArrayBuffer) return new Uint8Array(input);
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        if (typeof input === "string") {
            var out = new Uint8Array(input.length);
            for (var i = 0; i < input.length; i++) out[i] = input.charCodeAt(i) & 0xff;
            return out;
        }
        if (input && input.buffer instanceof ArrayBuffer) {
            return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength || input.buffer.byteLength);
        }
        fail("Expected binary input (an image or a JPEG file).");
    }

    function toByteArray(bytes) {
        // CyberChef's byteArray dish accepts a plain numeric array as well as a
        // Uint8Array. Use a fresh array so the value does not carry a foreign
        // typed-array realm across the operation boundary.
        return Array.from(bytes);
    }

    // Formats that store the original file name can hand back a List<File>, so
    // the node shows and saves the recovered file instead of an anonymous blob.
    function toNamedFile(bytes, name, fallback) {
        var label = String(name == null ? "" : name).replace(/\0/g, "").trim();
        // stegpy can store the path it was given; a download should keep only the
        // final component, while Windows separators are stripped too.
        label = label.replace(/^.*[\\/]/, "");
        label = label.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").slice(0, 160).trim();
        return [new File([bytes], label || fallback || "extracted.bin")];
    }

    function utf8Encode(text) {
        return new TextEncoder().encode(String(text));
    }

    function utf8Decode(bytes) {
        return new TextDecoder().decode(bytes);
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

    function writeLE16(out, offset, value) {
        out[offset] = value & 0xff;
        out[offset + 1] = (value >>> 8) & 0xff;
    }

    function readLE32(bytes, offset) {
        return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
    }

    function readBE32(bytes, offset) {
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    }

    /* ------------------------------------------------------------------ MD5
     * Used twice: for OpenStego's RandomLSB seed (MD5 of the password's UTF-8
     * bytes, first 15 hex digits parsed as a Java long) and for the
     * PBEWithMD5AndDES key derivation. A browser WebCrypto MD5 does not exist,
     * so the 64-round function is here.
     */
    var MD5_S = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
        5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
        4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
        6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
    ];
    var MD5_K = (function () {
        var k = new Int32Array(64);
        for (var i = 0; i < 64; i++) k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
        return k;
    })();

    function md5(bytes) {
        var length = bytes.length;
        var blocks = ((length + 8) >> 6) + 1;
        var words = new Int32Array(blocks * 16);
        for (var i = 0; i < length; i++) words[i >> 2] |= (bytes[i] & 0xff) << ((i & 3) * 8);
        words[length >> 2] |= 0x80 << ((length & 3) * 8);
        words[blocks * 16 - 2] = (length * 8) >>> 0;
        words[blocks * 16 - 1] = Math.floor(length / 536870912) >>> 0;

        var a0 = 0x67452301 | 0;
        var b0 = 0xefcdab89 | 0;
        var c0 = 0x98badcfe | 0;
        var d0 = 0x10325476 | 0;

        for (var off = 0; off < words.length; off += 16) {
            var a = a0, b = b0, c = c0, d = d0;
            for (var n = 0; n < 64; n++) {
                var f, g;
                if (n < 16) {
                    f = (b & c) | (~b & d);
                    g = n;
                } else if (n < 32) {
                    f = (d & b) | (~d & c);
                    g = (5 * n + 1) & 15;
                } else if (n < 48) {
                    f = b ^ c ^ d;
                    g = (3 * n + 5) & 15;
                } else {
                    f = c ^ (b | ~d);
                    g = (7 * n) & 15;
                }
                f = (f + a + MD5_K[n] + words[off + g]) | 0;
                a = d;
                d = c;
                c = b;
                var shift = MD5_S[n];
                b = (b + ((f << shift) | (f >>> (32 - shift)))) | 0;
            }
            a0 = (a0 + a) | 0;
            b0 = (b0 + b) | 0;
            c0 = (c0 + c) | 0;
            d0 = (d0 + d) | 0;
        }

        var out = new Uint8Array(16);
        var state = [a0, b0, c0, d0];
        for (var w = 0; w < 4; w++) {
            out[w * 4] = state[w] & 0xff;
            out[w * 4 + 1] = (state[w] >>> 8) & 0xff;
            out[w * 4 + 2] = (state[w] >>> 16) & 0xff;
            out[w * 4 + 3] = (state[w] >>> 24) & 0xff;
        }
        return out;
    }

    /* ------------------------------------------------------------------ DES
     * PBEWithMD5AndDES is plain single DES in CBC mode with PKCS#5 padding.
     * Only decryption is needed. The tables are the FIPS 46-3 ones.
     */
    var DES_PC1 = [
        57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18,
        10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
        63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22,
        14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4
    ];
    var DES_SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
    var DES_PC2 = [
        14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4,
        26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40,
        51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32
    ];
    var DES_IP = [
        58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
        62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
        57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
        61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7
    ];
    var DES_FP = [
        40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
        38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
        36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
        34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25
    ];
    var DES_E = [
        32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11,
        12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21,
        22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1
    ];
    var DES_P = [
        16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
        2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25
    ];
    var DES_S = [
        [
            14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7,
            0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
            4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0,
            15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13
        ],
        [
            15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10,
            3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
            0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15,
            13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9
        ],
        [
            10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8,
            13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
            13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7,
            1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12
        ],
        [
            7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15,
            13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
            10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4,
            3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14
        ],
        [
            2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9,
            14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
            4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14,
            11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3
        ],
        [
            12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11,
            10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
            9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6,
            4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13
        ],
        [
            4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1,
            13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
            1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2,
            6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12
        ],
        [
            13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7,
            1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
            7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8,
            2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11
        ]
    ];

    function permute64(hi, lo, table) {
        var out = new Uint8Array(table.length);
        for (var i = 0; i < table.length; i++) {
            var src = table[i] - 1;
            out[i] = src < 32 ? ((hi >>> (31 - src)) & 1) : ((lo >>> (63 - src)) & 1);
        }
        return out;
    }

    function permute32(value, table) {
        var out = 0;
        for (var i = 0; i < table.length; i++) {
            out = (out << 1) | ((value >>> (32 - table[i])) & 1);
        }
        return out >>> 0;
    }

    function desRotate28(list, count) {
        var out = new Uint8Array(28);
        for (var i = 0; i < 28; i++) out[i] = list[(i + count) % 28];
        return out;
    }

    function desSubkeys(key) {
        var hi = readBE32(key, 0);
        var lo = readBE32(key, 4);
        var cd = permute64(hi, lo, DES_PC1);
        var c = cd.subarray(0, 28);
        var d = cd.subarray(28, 56);
        var keys = [];
        for (var round = 0; round < 16; round++) {
            c = desRotate28(c, DES_SHIFTS[round]);
            d = desRotate28(d, DES_SHIFTS[round]);
            var combined = new Uint8Array(56);
            combined.set(c, 0);
            combined.set(d, 28);
            var bits = new Uint8Array(48);
            for (var i = 0; i < 48; i++) bits[i] = combined[DES_PC2[i] - 1];
            var sub = new Uint8Array(8);
            for (var group = 0; group < 8; group++) {
                var value = 0;
                for (var k = 0; k < 6; k++) value = (value << 1) | bits[group * 6 + k];
                sub[group] = value;
            }
            keys.push(sub);
        }
        return keys;
    }

    function desF(r, sub) {
        var out = 0;
        for (var group = 0; group < 8; group++) {
            var value = 0;
            for (var k = 0; k < 6; k++) {
                value = (value << 1) | ((r >>> (32 - DES_E[group * 6 + k])) & 1);
            }
            value ^= sub[group];
            var row = (((value >> 5) & 1) << 1) | (value & 1);
            var col = (value >> 1) & 15;
            out = (out << 4) | DES_S[group][row * 16 + col];
        }
        return permute32(out, DES_P);
    }

    function desDecryptBlock(block, keys) {
        var hi = readBE32(block, 0);
        var lo = readBE32(block, 4);
        var ip = permute64(hi, lo, DES_IP);
        var l = 0, r = 0;
        for (var i = 0; i < 32; i++) {
            r = (r << 1) | ip[i];
            l = (l << 1) | ip[32 + i];
        }
        for (var round = 15; round >= 0; round--) {
            var next = (r ^ desF(l, keys[round])) >>> 0;
            r = l;
            l = next;
        }
        var fp = permute64(l, r, DES_FP);
        var out = new Uint8Array(8);
        for (var n = 0; n < 8; n++) {
            out[n] = 0;
            for (var b = 0; b < 8; b++) out[n] = (out[n] << 1) | fp[n * 8 + b];
        }
        return out;
    }

    function desCbcDecrypt(cipher, key, iv) {
        if (!cipher.length || cipher.length % 8) fail("The encrypted OpenStego data has an invalid length.");
        var keys = desSubkeys(key);
        var out = new Uint8Array(cipher.length);
        var prev = iv;
        for (var off = 0; off < cipher.length; off += 8) {
            var block = cipher.subarray(off, off + 8);
            var plain = desDecryptBlock(block, keys);
            for (var i = 0; i < 8; i++) out[off + i] = plain[i] ^ prev[i];
            prev = block;
        }
        var pad = out[out.length - 1];
        if (pad < 1 || pad > 8 || pad > out.length) fail("Invalid password: the OpenStego data could not be decrypted.");
        for (var check = out.length - pad; check < out.length; check++) {
            if (out[check] !== pad) fail("Invalid password: the OpenStego data could not be decrypted.");
        }
        return out.subarray(0, out.length - pad);
    }

    /* ---------------------------------------------------------- Java Random
     * RandomLSB's coordinates come from java.util.Random, including its
     * nextInt(bound) rejection loop. A 48-bit state needs BigInt: the seed is a
     * Java long made from 15 hex digits, more than a double can hold exactly.
     */
    var JAVA_MULT = 0x5deece66dn;
    var JAVA_ADD = 0xbn;
    var JAVA_MASK = 0xffffffffffffn;

    function javaRandom(seed) {
        var state = ((typeof seed === "bigint" ? seed : BigInt(seed)) ^ JAVA_MULT) & JAVA_MASK;

        function next(bits) {
            if (bits == null) bits = 32; // java.util.Random.nextInt() calls next(32)
            state = (state * JAVA_MULT + JAVA_ADD) & JAVA_MASK;
            var value = Number(state >> BigInt(48 - bits));
            return bits === 32 ? value | 0 : value; // java.util.Random.next(32) is a signed int
        }

        function nextInt(bound) {
            if (!Number.isInteger(bound) || bound <= 0) fail("Invalid random bound " + bound + ".");
            var r = next(31);
            if ((bound & (bound - 1)) === 0) {
                return Number((BigInt(bound) * BigInt(r)) >> 31n);
            }
            var m = bound - 1;
            for (;;) {
                var reduced = r % bound;
                // Java's int arithmetic wraps; the retry exists to reject the
                // short top slice when u - reduced + m does not fit in 31 bits.
                if (r - reduced + m < 0x80000000) return reduced;
                r = next(31);
            }
        }

        return {next: next, nextInt: nextInt};
    }

    function passwordSeed(password) {
        if (password == null) password = "";
        password = String(password);
        if (password === "") return 98234782n;
        var hash = md5(utf8Encode(password));
        var hex = "";
        for (var i = 0; i < 16; i++) hex += (hash[i] < 16 ? "0" : "") + hash[i].toString(16);
        return BigInt("0x" + hex.slice(0, 15));
    }

    var OPENSTEGO_PBE_SALT = new Uint8Array([0x28, 0x5f, 0x71, 0xc9, 0x1e, 0x35, 0x0a, 0x62]);

    function pbeDecrypt(cipher, password) {
        if (password == null) password = "";
        password = String(password);
        var pass = new Uint8Array(password.length);
        for (var i = 0; i < password.length; i++) pass[i] = password.charCodeAt(i) & 0xff;
        var seed = new Uint8Array(pass.length + OPENSTEGO_PBE_SALT.length);
        seed.set(pass, 0);
        seed.set(OPENSTEGO_PBE_SALT, pass.length);
        var hash = md5(seed);
        for (var round = 1; round < 7; round++) hash = md5(hash);
        return desCbcDecrypt(cipher, hash.subarray(0, 8), hash.subarray(8, 16));
    }

    // OpenStego 0.7 and later write a version 2 header: the fixed header is
    // followed by the eight-byte encryption name, then the file name. Their
    // default encryption is PBES2 (PBKDF2-HMAC-SHA256, seven rounds, AES-CBC),
    // and the ciphertext is prefixed with Java's DER-encoded algorithm
    // parameters. The DER blob is only needed for the IV; the salt and iteration
    // count are the same constants as the older DES scheme.
    function derFindIv(params) {
        var iv = null;
        function walk(start, end) {
            var i = start;
            while (i < end) {
                var tag = params[i++];
                if (i >= end) return;
                var len = params[i++];
                if (len & 0x80) {
                    var count = len & 0x7f;
                    if (!count || count > 4 || i + count > end) return;
                    len = 0;
                    for (var n = 0; n < count; n++) len = (len << 8) | params[i++];
                }
                if (i + len > end) return;
                if (tag === 0x04 && len === 16) iv = params.subarray(i, i + len);
                if (tag & 0x20) walk(i, i + len);
                i += len;
            }
        }
        walk(0, params.length);
        if (!iv) fail("The OpenStego AES parameters do not contain an IV.");
        return iv;
    }

    async function aesPbeDecrypt(payload, password, algorithm) {
        var paramLength = payload[0];
        if (!paramLength || paramLength + 1 >= payload.length) fail("The OpenStego AES parameters are missing.");
        var params = payload.subarray(1, 1 + paramLength);
        var ciphertext = payload.subarray(1 + paramLength);
        if (!ciphertext.length || ciphertext.length % 16) fail("The OpenStego AES payload is not a whole number of blocks.");
        var iv = derFindIv(params);
        var webCrypto = typeof globalThis !== "undefined" ? globalThis.crypto : null;
        if (!webCrypto || !webCrypto.subtle) fail("This browser cannot decrypt OpenStego's AES payload (Web Crypto is missing).");
        var pass = utf8Encode(String(password == null ? "" : password));
        var keyBits = algorithm === "AES256" ? 256 : 128;
        try {
            var material = await webCrypto.subtle.importKey("raw", pass, "PBKDF2", false, ["deriveKey"]);
            var key = await webCrypto.subtle.deriveKey(
                {name: "PBKDF2", salt: OPENSTEGO_PBE_SALT, iterations: 7, hash: "SHA-256"},
                material,
                {name: "AES-CBC", length: keyBits},
                false,
                ["decrypt"]
            );
            var plain = await webCrypto.subtle.decrypt({name: "AES-CBC", iv: iv}, key, ciphertext);
            return new Uint8Array(plain);
        } catch (err) {
            fail("Could not decrypt the OpenStego AES payload. Check the password.");
        }
    }

    async function decryptOpenStegoV2(payload, password, algorithm) {
        var algo = String(algorithm || "").toUpperCase();
        if (algo === "AES128" || algo === "AES256") return aesPbeDecrypt(payload, password, algo);
        if (algo === "" || algo === "DES") {
            var paramLength = payload.length ? payload[0] : 0;
            if (paramLength + 1 > payload.length) fail("The OpenStego DES parameters are missing.");
            return pbeDecrypt(payload.subarray(1 + paramLength), password);
        }
        fail("Unsupported OpenStego encryption algorithm \"" + algorithm + "\".");
    }

    /* --------------------------------------------------------------- images
     * The worker has no DOM, so image pixels come from createImageBitmap plus an
     * OffscreenCanvas. The Node self-test substitutes a decoder through a global
     * hook; nothing in the browser path uses that hook.
     */
    async function decodeImage(bytes, options) {
        if (typeof globalThis !== "undefined" && typeof globalThis.cfStegoDecodeImage === "function") {
            return globalThis.cfStegoDecodeImage(bytes);
        }
        if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") {
            fail("This browser cannot decode image pixels in a worker (createImageBitmap/OffscreenCanvas are missing).");
        }
        var bitmap;
        try {
            bitmap = await createImageBitmap(new Blob([bytes]), options);
        } catch (err) {
            fail("Could not decode the input as an image. PNG, BMP, GIF and JPEG files are supported.");
        }
        if (bitmap.width * bitmap.height > 100 * 1000 * 1000) {
            fail("That image is too large to scan (" + bitmap.width + "×" + bitmap.height + ").");
        }
        var canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        var context = canvas.getContext("2d", {willReadFrequently: true});
        context.drawImage(bitmap, 0, 0);
        var pixels = context.getImageData(0, 0, bitmap.width, bitmap.height);
        if (bitmap.close) bitmap.close();
        return {width: pixels.width, height: pixels.height, data: pixels.data};
    }

    /* ------------------------------------------------------------- OpenStego
     * Header layout (LSBDataHeader): "OPENSTEGO", version 1, then 8 bytes:
     * data length (LE32), data channel bits, file-name length, gzip flag,
     * encryption flag, then the UTF-8 file name. Header bits always use one bit
     * per channel; the data that follows uses the channel-bits value.
     */
    var OPENSTEGO_STAMP = "OPENSTEGO";

    function readExact(readByte, count) {
        var out = new Uint8Array(count);
        for (var i = 0; i < count; i++) {
            var byte = readByte();
            if (byte < 0) fail("The image ends before the OpenStego header is complete.");
            out[i] = byte;
        }
        return out;
    }

    function readOpenStegoHeader(readByte) {
        var stamp = readExact(readByte, 9);
        var text = "";
        for (var i = 0; i < stamp.length; i++) text += String.fromCharCode(stamp[i]);
        if (text !== OPENSTEGO_STAMP) fail("No OpenStego header in this image.");
        var version = readExact(readByte, 1);
        if (version[0] !== 1 && version[0] !== 2) fail("Unsupported OpenStego header version " + version[0] + ".");
        var fixed = readExact(readByte, 8);
        var dataLength = fixed[0] + fixed[1] * 0x100 + fixed[2] * 0x10000 + fixed[3] * 0x1000000;
        var channelBits = fixed[4];
        var fileNameLength = fixed[5];
        var compression = fixed[6] === 1;
        var encryption = fixed[7] === 1;
        if (channelBits < 1 || channelBits > 8) fail("Invalid OpenStego channel-bit count " + channelBits + ".");
        if (dataLength > MAX_OUTPUT) fail("The OpenStego payload is larger than this page will decode.");
        var cryptAlgorithm = "";
        if (version[0] === 2) {
            var algoBytes = readExact(readByte, 8);
            for (var a = 0; a < algoBytes.length; a++) {
                if (algoBytes[a]) cryptAlgorithm += String.fromCharCode(algoBytes[a]);
            }
            cryptAlgorithm = cryptAlgorithm.replace(/\s+$/, "");
        }
        var nameBytes = readExact(readByte, fileNameLength);
        var fileName = fileNameLength ? utf8Decode(nameBytes) : "";
        return {
            version: version[0],
            dataLength: dataLength,
            channelBits: channelBits,
            fileName: fileName,
            compression: compression,
            encryption: encryption,
            cryptAlgorithm: cryptAlgorithm
        };
    }

    function readOpenStegoSequential(rgba, width, height) {
        var x = 0, y = 0, currBit = 0, channelBits = 1;

        function readByte() {
            if (y >= height) return -1;
            var value = 0;
            for (var i = 0; i < 8; i++) {
                var pixel = (y * width + x) * 4;
                var group = (currBit / channelBits) | 0;
                var groupBit = currBit % channelBits;
                var bit = (rgba[pixel + group] >>> (channelBits - groupBit - 1)) & 1;
                value = (value << 1) | bit;
                currBit++;
                if (currBit === 3 * channelBits) {
                    currBit = 0;
                    x++;
                    if (x === width) {
                        x = 0;
                        y++;
                        if (y === height) return -1;
                    }
                }
            }
            return value;
        }

        var header = readOpenStegoHeader(readByte);
        channelBits = header.channelBits;
        if (currBit !== 0) {
            currBit = 0;
            x++;
            if (x === width) {
                x = 0;
                y++;
            }
        }
        var remaining = y >= height ? 0 : ((height - y) * width - x) * 3 * channelBits;
        if (header.dataLength * 8 > remaining) {
            fail("The OpenStego header says " + header.dataLength + " bytes, but the image is too small to hold them.");
        }
        var data = new Uint8Array(header.dataLength);
        for (var n = 0; n < data.length; n++) {
            var byte = readByte();
            if (byte < 0) fail("The image ended while reading the OpenStego payload.");
            data[n] = byte;
        }
        return {header: header, data: data};
    }

    function readOpenStegoRandom(rgba, width, height, password) {
        var rand = javaRandom(passwordSeed(password));
        // One bit per (pixel, channel, bit slot). Eight slots fit in one byte per RGB
        // channel, so a 12-megapixel image needs 36 MB rather than 288 MB.
        var used = new Uint8Array(width * height * 3);
        var channelBits = 1;
        var usedCount = 0;

        function index(x, y, channel, bit) {
            return ((y * width + x) * 3 + channel) * 8 + bit;
        }

        function isUsed(index) {
            return (used[index >> 3] >>> (index & 7)) & 1;
        }

        function markUsed(index) {
            used[index >> 3] |= 1 << (index & 7);
        }

        function readByte() {
            var value = 0;
            var total = width * height * 3 * channelBits;
            for (var i = 0; i < 8; i++) {
                if (usedCount >= total) fail("The image has no unused OpenStego bits left.");
                var x, y, channel, bit;
                var attempts = 0;
                var limit = total * 4 + 1000;
                do {
                    x = rand.nextInt(width);
                    y = rand.nextInt(height);
                    channel = rand.nextInt(3);
                    bit = rand.nextInt(channelBits);
                    if (++attempts > limit) fail("Could not find an unused OpenStego bit in this image.");
                } while (isUsed(index(x, y, channel, bit)));
                markUsed(index(x, y, channel, bit));
                usedCount++;
                // Java's getRGB channel order is blue, green, red for 0, 1, 2.
                var offset = (y * width + x) * 4 + [2, 1, 0][channel];
                value = (value << 1) | ((rgba[offset] >>> bit) & 1);
            }
            return value;
        }

        var header = readOpenStegoHeader(readByte);
        channelBits = header.channelBits;
        if (usedCount + header.dataLength * 8 > width * height * 3 * channelBits) {
            fail("The OpenStego header says " + header.dataLength + " bytes, but the image is too small to hold them.");
        }
        var data = new Uint8Array(header.dataLength);
        for (var n = 0; n < data.length; n++) data[n] = readByte();
        return {header: header, data: data};
    }

    async function gunzip(bytes) {
        if (typeof DecompressionStream !== "function") {
            fail("This browser cannot decompress the GZIP data OpenStego used (DecompressionStream is missing).");
        }
        try {
            var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
            return new Uint8Array(await new Response(stream).arrayBuffer());
        } catch (err) {
            fail("The OpenStego data is marked as compressed but is not valid GZIP: " + (err && err.message ? err.message : err));
        }
    }

    async function openStegoFromRgba(rgba, width, height, password, plugin) {
        if (plugin !== "Auto" && plugin !== "RandomLSB" && plugin !== "LSB") plugin = "Auto";
        var order = plugin === "Auto" ? ["RandomLSB", "LSB"] : [plugin];
        var lastError = null;

        for (var i = 0; i < order.length; i++) {
            var parsed;
            try {
                parsed = order[i] === "RandomLSB"
                    ? readOpenStegoRandom(rgba, width, height, password)
                    : readOpenStegoSequential(rgba, width, height);
            } catch (err) {
                lastError = err;
                continue; // no header: try the other layout, or report the failure below
            }

            var data = parsed.data;
            if (parsed.header.encryption) {
                data = parsed.header.version >= 2
                    ? await decryptOpenStegoV2(data, password, parsed.header.cryptAlgorithm)
                    : pbeDecrypt(data, password);
            }
            if (parsed.header.compression) data = await gunzip(data);
            return {
                data: data,
                fileName: parsed.header.fileName,
                plugin: order[i],
                compression: parsed.header.compression,
                encryption: parsed.header.encryption
            };
        }

        if (password) {
            fail("No OpenStego header found. " + (plugin === "Auto" ? "Check the password and the plugin" : "Check the password") + ".");
        }
        fail("No OpenStego header found. This is not an OpenStego RandomLSB or LSB image" +
            (lastError ? " (" + lastError.message + ")" : "") + ".");
    }

    /* ------------------------------------------------------------ StegoShare
     * StegoShare 1.01 (Digital Equality Foundation) spreads one file over a set
     * of PNGs. Every pixel carries one payload byte in the low bits of blue
     * (0-2), green (0-1) and red (0-2), least-significant hidden bit first. The
     * byte is XORed with one of the 16 bytes of MD5(password); the byte is picked
     * by pixel bits 3, 10, 11 and 19, which the embedder never changes. The first
     * six pixels hold the image's 16-bit index and 32-bit payload length, both
     * big-endian. Image 0 begins its payload with a 256-byte name block whose
     * last byte is 0x0A. No password (or the tool's literal "Empty") means a
     * zero key rather than an MD5. The shares are joined in index order.
     */
    var STEGOSHARE_NAME_BYTES = 256;
    var STEGOSHARE_BITS = [0, 1, 2, 8, 9, 16, 17, 18];

    function stegoshareKey(password) {
        var text = password == null ? "" : String(password);
        if (!text || text === "Empty") return new Uint8Array(16);
        return md5(utf8Encode(text));
    }

    function stegoshareReadImage(rgba, width, height, key) {
        var pixels = width * height;
        if (pixels < 6) fail("The image is too small to hold a StegoShare header.");
        function readByteAt(index) {
            var offset = index * 4;
            // Java's getRGB packs 0xAARRGGBB; the alpha byte is never touched.
            var pixel = (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2];
            var keyIndex = (((pixel >>> 3) & 1) << 3) | (((pixel >>> 10) & 3) << 1) | ((pixel >>> 19) & 1);
            var value = 0;
            for (var b = 0; b < 8; b++) value |= ((pixel >>> STEGOSHARE_BITS[b]) & 1) << b;
            return (value ^ key[keyIndex]) & 0xff;
        }
        var index = (readByteAt(0) << 8) | readByteAt(1);
        var size = 0;
        for (var s = 2; s <= 5; s++) size = size * 256 + readByteAt(s);
        var capacity = pixels - 6;
        if (size > capacity) {
            fail("StegoShare image " + index + " says it carries " + size +
                " bytes, but a " + width + "×" + height + " image can carry only " + capacity + ".");
        }
        var data = new Uint8Array(size);
        for (var i = 0; i < size; i++) data[i] = readByteAt(i + 6);
        return {index: index, size: size, capacity: capacity, data: data};
    }

    function stegoshareName(share) {
        if (share.size < STEGOSHARE_NAME_BYTES) {
            fail("The first StegoShare image has no 256-byte file-name block.");
        }
        if (share.data[STEGOSHARE_NAME_BYTES - 1] !== 10) {
            fail("The StegoShare file-name block is invalid. Check the password, or the image was not written by StegoShare.");
        }
        var end = 0;
        while (end < STEGOSHARE_NAME_BYTES && share.data[end] !== 10) end++;
        var name = "";
        for (var i = 0; i < end; i++) {
            var byte = share.data[i];
            if (byte >= 32 && byte < 127) name += String.fromCharCode(byte);
        }
        return name;
    }

    function stegoshareAssemble(shares) {
        if (!shares.length) fail("No StegoShare images were found.");
        shares.sort(function (a, b) { return a.index - b.index; });
        for (var i = 0; i < shares.length; i++) {
            if (i && shares[i].index === shares[i - 1].index) {
                fail("The StegoShare set contains two images with index " + shares[i].index + ".");
            }
            if (shares[i].index !== i) {
                fail("The StegoShare set is incomplete: image " + i + " is missing. Add every image the tool wrote.");
            }
        }
        var fileName = stegoshareName(shares[0]);
        var total = 0;
        for (i = 0; i < shares.length; i++) total += shares[i].size - (i === 0 ? STEGOSHARE_NAME_BYTES : 0);
        if (total > MAX_OUTPUT) fail("The StegoShare file is larger than this page will decode.");
        var out = new Uint8Array(total);
        var at = 0;
        for (i = 0; i < shares.length; i++) {
            var part = i === 0 ? shares[i].data.subarray(STEGOSHARE_NAME_BYTES) : shares[i].data;
            out.set(part, at);
            at += part.length;
        }
        return {data: out, fileName: fileName, shares: shares.length};
    }

    /* A StegoShare set is a folder of PNGs, and this editor hands one file to an
     * operation, so the whole set arrives as a ZIP. Only the PNG entries are
     * carriers; StegoShare always writes PNG. Stored and deflated entries are
     * supported, which covers the usual archivers and "zip -0". */
    function isZipInput(bytes) {
        return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
            ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6));
    }

    function isPng(bytes) {
        return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
            bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    }

    function zipU16(bytes, offset) {
        return bytes[offset] | (bytes[offset + 1] << 8);
    }

    function zipU32(bytes, offset) {
        return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
    }

    function zipEnd(bytes) {
        var start = Math.max(0, bytes.length - 66000);
        for (var i = bytes.length - 22; i >= start; i--) {
            if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) return i;
        }
        return -1;
    }

    async function inflateRaw(bytes, maxSize, name) {
        if (typeof DecompressionStream !== "function") {
            fail("This browser cannot decompress the ZIP's DEFLATE entries (DecompressionStream is missing).");
        }
        var label = name ? " \"" + name + "\"" : "";
        var reader;
        try {
            reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
        } catch (err) {
            fail("Could not decompress ZIP entry" + label + ": " + (err && err.message ? err.message : err));
        }
        var chunks = [];
        var total = 0;
        var limitError = null;
        try {
            for (;;) {
                var part = await reader.read();
                if (part.done) break;
                var chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
                total += chunk.length;
                if (maxSize && total > maxSize) {
                    limitError = new Error("The ZIP entry" + label + " inflates past the " + maxSize + " byte limit.");
                    try { await reader.cancel(); } catch (cancelErr) { /* stream already closed */ }
                    throw limitError;
                }
                chunks.push(chunk);
            }
        } catch (err) {
            if (err === limitError) throw err;
            fail("Could not decompress ZIP entry" + label + ": " + (err && err.message ? err.message : err));
        }
        var out = new Uint8Array(total);
        var at = 0;
        for (var i = 0; i < chunks.length; i++) {
            out.set(chunks[i], at);
            at += chunks[i].length;
        }
        return out;
    }

    async function readZipEntries(bytes, options) {
        var strict = Boolean(options && options.strict);
        var maxEntrySize = options && typeof options.maxEntrySize === "number" && options.maxEntrySize > 0 ? options.maxEntrySize : 0;
        var end = zipEnd(bytes);
        if (end < 0) fail("The input starts like a ZIP but has no end-of-central-directory record.");
        var count = zipU16(bytes, end + 10);
        var directory = zipU32(bytes, end + 16);
        if (count === 0xffff || directory === 0xffffffff) {
            fail("ZIP64 archives are not supported; use a normal ZIP archive.");
        }
        if (directory + 4 > bytes.length) fail("The ZIP central directory is outside the file.");
        var entries = [];
        var at = directory;
        for (var i = 0; i < count; i++) {
            if (at + 46 > bytes.length || zipU32(bytes, at) !== 0x02014b50) {
                fail("The ZIP central directory is damaged.");
            }
            var flags = zipU16(bytes, at + 8);
            var method = zipU16(bytes, at + 10);
            var compressedSize = zipU32(bytes, at + 20);
            var uncompressedSize = zipU32(bytes, at + 24);
            var nameLength = zipU16(bytes, at + 28);
            var extraLength = zipU16(bytes, at + 30);
            var commentLength = zipU16(bytes, at + 32);
            var localOffset = zipU32(bytes, at + 42);
            var nameStart = at + 46;
            if (nameStart + nameLength > bytes.length) fail("A ZIP entry name is outside the file.");
            var name = utf8Decode(bytes.subarray(nameStart, nameStart + nameLength));
            at = nameStart + nameLength + extraLength + commentLength;
            if (flags & 1) fail("The ZIP entry \"" + name + "\" is encrypted.");
            if (name.charAt(name.length - 1) === "/") continue;
            if (localOffset + 30 > bytes.length || zipU32(bytes, localOffset) !== 0x04034b50) {
                fail("The ZIP entry \"" + name + "\" has a damaged local header.");
            }
            if (maxEntrySize && (compressedSize > maxEntrySize || uncompressedSize > maxEntrySize)) {
                fail("The ZIP entry \"" + name + "\" is larger than the " + maxEntrySize + " byte limit.");
            }
            var dataStart = localOffset + 30 + zipU16(bytes, localOffset + 26) + zipU16(bytes, localOffset + 28);
            if (dataStart + compressedSize > bytes.length) fail("The ZIP entry \"" + name + "\" runs past the end of the file.");
            var compressed = bytes.subarray(dataStart, dataStart + compressedSize);
            var data;
            if (method === 0) data = compressed;
            else if (method === 8) data = await inflateRaw(compressed, maxEntrySize, name);
            else if (strict) fail("The ZIP entry \"" + name + "\" uses unsupported compression method " + method + ".");
            else continue; // an archiver may use an algorithm we cannot read; skip it
            if (uncompressedSize && data.length !== uncompressedSize) {
                fail("The ZIP entry \"" + name + "\" shrank to " + data.length + " bytes, not the recorded " + uncompressedSize + ".");
            }
            if (data.length > MAX_OUTPUT) fail("The ZIP entry \"" + name + "\" is larger than this page will decode.");
            if (maxEntrySize && data.length > maxEntrySize) {
                fail("The ZIP entry \"" + name + "\" is larger than the " + maxEntrySize + " byte limit.");
            }
            entries.push({name: name, data: data});
        }
        return entries;
    }

    async function stegoshareExtract(input, password) {
        var bytes = toBytes(input);
        var zip = isZipInput(bytes);
        var carriers;
        if (zip) {
            var entries = await readZipEntries(bytes);
            carriers = entries.filter(function (entry) { return isPng(entry.data); });
            if (!carriers.length) {
                fail("The ZIP contains no PNG images. StegoShare always writes its carriers as PNG.");
            }
        } else {
            carriers = [{name: "", data: bytes}];
        }

        var images = [];
        for (var i = 0; i < carriers.length; i++) {
            try {
                var image = await decodeImage(carriers[i].data);
            } catch (err) {
                if (!zip) throw err;
                fail("Could not decode the ZIP entry \"" + carriers[i].name + "\" as an image: " +
                    (err && err.message ? err.message : err));
            }
            images.push({data: image.data, width: image.width, height: image.height});
        }

        var key = stegoshareKey(password);
        var shares = [];
        for (i = 0; i < images.length; i++) {
            shares.push(stegoshareReadImage(images[i].data, images[i].width, images[i].height, key));
        }
        if (!zip) {
            if (shares[0].index !== 0) {
                fail("This is StegoShare share " + shares[0].index + " of a set, not the start of the file. Zip every image in the set and pass the archive.");
            }
            if (shares[0].size === shares[0].capacity) {
                fail("This share fills its image, so the file may continue in later shares. Zip every image in the set and pass the archive.");
            }
        }
        var assembled = stegoshareAssemble(shares);
        return toNamedFile(assembled.data, assembled.fileName, "stegoshare-extracted.bin");
    }

    /* --------------------------------------------------------------- Blowfish
     * JPHS ships Olaf Titz's bf.c. Its bf_config.h selects the big-endian block
     * entry points ("real" Blowfish) by default; only data blocks use that byte
     * order. Blowfish_ExpandUserKey always calls _N_Blowfish_Encrypt, the native
     * little-endian routine on the x86 machines JPHS files come from, so the key
     * schedule is built with native words. Both are implemented separately here.
     */
    function bfF(x, key) {
        var a = key[18 + (x >>> 24)];
        var b = key[274 + ((x >>> 16) & 0xff)];
        var c = key[530 + ((x >>> 8) & 0xff)];
        var d = key[786 + (x & 0xff)];
        return ((((a + b) >>> 0) ^ c) + d) >>> 0;
    }

    function bfEncryptWords(l, r, key) {
        l = (l ^ key[0]) >>> 0;
        for (var i = 1; i <= 16; i++) {
            if (i & 1) r = (r ^ key[i] ^ bfF(l, key)) >>> 0;
            else l = (l ^ key[i] ^ bfF(r, key)) >>> 0;
        }
        return [(r ^ key[17]) >>> 0, l];
    }

    function bfDecryptWords(l, r, key) {
        l = (l ^ key[17]) >>> 0;
        for (var i = 16; i >= 1; i--) {
            if (i & 1) l = (l ^ key[i] ^ bfF(r, key)) >>> 0;
            else r = (r ^ key[i] ^ bfF(l, key)) >>> 0;
        }
        return [(r ^ key[0]) >>> 0, l];
    }

    // Native little-endian words, used while expanding the key and by the
    // Windows 0.5/0.51 streams; the 0.3 Linux streams use the big-endian pair.
    function bfEncryptNativeLE(state, key) {
        var out = bfEncryptWords(readLE32(state, 0), readLE32(state, 4), key);
        writeLE32(state, 0, out[0]);
        writeLE32(state, 4, out[1]);
    }

    function bfDecryptNativeLE(state, key) {
        var out = bfDecryptWords(readLE32(state, 0), readLE32(state, 4), key);
        writeLE32(state, 0, out[0]);
        writeLE32(state, 4, out[1]);
    }

    // The big-endian block functions JPHS uses for the stream and the length.
    function bfEncryptBytes(state, key) {
        var out = bfEncryptWords(readBE32(state, 0), readBE32(state, 4), key);
        writeBE32(state, 0, out[0]);
        writeBE32(state, 4, out[1]);
    }

    function bfDecryptBytes(state, key) {
        var out = bfDecryptWords(readBE32(state, 0), readBE32(state, 4), key);
        writeBE32(state, 0, out[0]);
        writeBE32(state, 4, out[1]);
    }

    function bfExpandKey(pass) {
        var key = CF_BF_INIT.slice();
        var len = pass.length;
        if (!len) fail("JPHide needs the passphrase that was used to hide the file.");
        var j = 0;
        for (var i = 0; i < 18; i++) {
            var u = 0;
            for (var k = 0; k < 4; k++) {
                u = ((u << 8) | pass[j]) >>> 0;
                j++;
                if (j >= len) j = 0;
            }
            key[i] = (key[i] ^ u) >>> 0;
        }
        var state = new Uint8Array(8);
        for (var n = 0; n < 1042; n += 2) {
            bfEncryptNativeLE(state, key);
            key[n] = readLE32(state, 0);
            key[n + 1] = readLE32(state, 4);
        }
        return key;
    }

    var JPH_TAIL1 = 12000;
    var JPH_TAIL2 = 1200;
    var JPH_TAIL3 = 120;

    function jphidePass(passphrase, maxLength, allowEmpty) {
        var pass = utf8Encode(String(passphrase == null ? "" : passphrase));
        if (!pass.length && !allowEmpty) fail("JPHide needs the passphrase that was used to hide the file.");
        if (pass.length > maxLength) pass = pass.slice(0, maxLength);
        return pass;
    }

    function jphideIv(decoded) {
        var first = decoded.components[0].blocks[0][0];
        if (!first) fail("This JPEG has no readable DCT coefficients.");
        var iv = new Uint8Array(8);
        for (var i = 0; i < 8; i++) iv[i] = first[i] & 0xff;
        return iv;
    }

    function jphideCapacity(decoded) {
        var comps = decoded.components;
        var capacity = 0;
        for (var c = 0; c < 3; c++) capacity += comps[c].blocksPerColumn * comps[c].blocksPerLine * 64;
        return capacity;
    }

    // JPSeek's coefficient walk, shared by 0.3 and 0.5/0.51. The two Windows
    // versions use the native little-endian block functions and can spend one
    // extra stream-2 selector bit per accepted word when header mode bit 0 is
    // set. The 0.3 Linux version uses the big-endian blocks and has no such bit.
    function jphideScanner(decoded, key, iv, headerMode, blockEncrypt) {
        var comps = decoded.components;
        var blocks = comps.map(function (component) { return component.blocks; });
        var hib = comps.map(function (component) { return component.blocksPerColumn; });
        var wib = comps.map(function (component) { return 64 * component.blocksPerLine - 1; });
        if (!blocks[0] || !blocks[0][0] || !blocks[0][0][0]) fail("This JPEG has no readable DCT coefficients.");

        var cdata = [];
        var cpos = [0, 0, 0, 0];
        var seed = new Uint8Array(iv);
        for (var s = 0; s < 4; s++) {
            cdata[s] = new Uint8Array(seed);
            blockEncrypt(cdata[s], key);
            var carry = seed[0];
            seed.copyWithin(0, 1);
            seed[7] = carry;
        }

        function getCodeBit(stream) {
            var bit = cpos[stream] & 63;
            if (bit === 0) blockEncrypt(cdata[stream], key);
            var byte = cdata[stream][bit >> 3];
            var shift = bit & 7;
            var value = (((byte << shift) & 0xff) >>> 7);
            cpos[stream]++;
            return value;
        }

        var coef = CF_JPH_LTAB[0];
        var spos = CF_JPH_LTAB[1];
        var mode = CF_JPH_LTAB[2];
        var lh = 0;
        var lw = spos - 64;
        var lt = 0;
        var tail = 0;
        var tailOn = 0;
        var lastY = 0;

        function getWord() {
            var attempts = 0;
            for (;;) {
                if (++attempts > 50000000) fail("JPHide scan did not find enough usable coefficients.");
                lw += 64;
                if (lw > wib[coef]) {
                    lw = spos;
                    lh++;
                    if (!(lh < hib[coef])) {
                        lt += 3;
                        if (CF_JPH_LTAB[lt] < 0) return 1;
                        if (tail < 0) {
                            if (tailOn === 2) { tailOn = 3; tail = 999999; }
                            if (tailOn === 1) { tailOn = 2; tail = JPH_TAIL3; }
                            if (tailOn === 0) { tailOn = 1; tail = JPH_TAIL2; }
                        }
                        coef = CF_JPH_LTAB[lt];
                        lw = spos = CF_JPH_LTAB[lt + 1];
                        lh = 0;
                        mode = CF_JPH_LTAB[lt + 2];
                    }
                }
                var row = blocks[coef][lh];
                var block = row ? row[(lw / 64) | 0] : null;
                if (!block) return 1;
                var y = block[lw & 63] | 0;
                var ok;
                if (coef || lh || lw > 7) ok = 1;
                else ok = 0;
                if (ok) {
                    if (mode < 0) {
                        if ((y > -mode) || (y < mode)) {
                            ok = getCodeBit(0);
                            ok = ok << 1;
                            ok |= getCodeBit(0);
                        } else {
                            ok = 0;
                        }
                    } else {
                        if (mode === 3) ok = getCodeBit(0);
                        else ok = 1;
                        if (ok) {
                            if ((y > 1) || (y < -1)) {
                                ok = 0;
                            } else {
                                ok = getCodeBit(0);
                                if (mode) {
                                    ok = ok << 1;
                                    ok |= getCodeBit(0);
                                }
                            }
                            if (ok) {
                                ok = 0;
                            } else if (mode > 1) {
                                ok = getCodeBit(0);
                            } else {
                                ok = 1;
                            }
                        }
                    }
                }
                if (ok && headerMode) ok = getCodeBit(2);
                if (ok && tailOn > 0) ok = getCodeBit(2);
                if (ok && tailOn > 1) ok = getCodeBit(2);
                if (ok && tailOn > 2) ok = getCodeBit(2);
                if (ok) {
                    lastY = y;
                    return 0;
                }
            }
        }

        function getBit() {
            if (getWord()) return -1;
            var y = lastY;
            if (y < 0) y = -y;
            if (mode < 0) return (y & 2) >> 1;
            return y & 1;
        }

        function raw(n) {
            var out = new Uint8Array(n);
            for (var b = 0; b < n; b++) {
                var value = 0;
                for (var j = 0; j < 8; j++) {
                    var bit = getBit();
                    if (bit < 0) fail("JPHide data ended inside its header.");
                    value |= bit << j;
                }
                out[b] = value;
            }
            return out;
        }

        function payload(n) {
            var out = new Uint8Array(n);
            for (var byte = 0; byte < n; byte++) {
                var v = 0;
                for (var k = 0; k < 8; k++) {
                    var dataBit = getBit();
                    if (dataBit < 0) fail("The JPEG ended before the whole JPHide payload was recovered.");
                    dataBit ^= getCodeBit(1);
                    v = (v << 1) | dataBit;
                    tail--;
                }
                out[byte] = v;
            }
            return out;
        }

        return {
            rotatedIv: new Uint8Array(seed),
            setMode: function (value) { headerMode = value ? 1 : 0; },
            setLength: function (length) { tail = length * 8 - JPH_TAIL1; tailOn = 0; },
            raw: raw,
            payload: payload
        };
    }

    /* ------------------------------------------------------- JPHide writer
     * The same scan the reader runs, but the coefficients are set instead of read. A
     * mode >= 0 coefficient carries its bit in the low bit and stays inside the |y| <= 1
     * class the reader accepts; a negative-mode coefficient carries bit 1 of |y| and is
     * bumped by four when the edit would drop it below the merge threshold.
     */
    function jphideWriter(decoded, key, iv, blockEncrypt) {
        var comps = decoded.components;
        var blocks = comps.map(function (component) { return component.blocks; });
        var hib = comps.map(function (component) { return component.blocksPerColumn; });
        var wib = comps.map(function (component) { return 64 * component.blocksPerLine - 1; });
        if (!blocks[0] || !blocks[0][0] || !blocks[0][0][0]) fail("This JPEG has no readable DCT coefficients.");

        var cdata = [];
        var cpos = [0, 0, 0, 0];
        var seed = new Uint8Array(iv);
        for (var s = 0; s < 4; s++) {
            cdata[s] = new Uint8Array(seed);
            blockEncrypt(cdata[s], key);
            var carry = seed[0];
            seed.copyWithin(0, 1);
            seed[7] = carry;
        }
        function getCodeBit(stream) {
            var bit = cpos[stream] & 63;
            if (bit === 0) blockEncrypt(cdata[stream], key);
            var byte = cdata[stream][bit >> 3];
            var shift = bit & 7;
            var value = (((byte << shift) & 0xff) >>> 7);
            cpos[stream]++;
            return value;
        }

        var coef = CF_JPH_LTAB[0];
        var spos = CF_JPH_LTAB[1];
        var mode = CF_JPH_LTAB[2];
        var lh = 0;
        var lw = spos - 64;
        var lt = 0;
        var tail = 0;
        var tailOn = 0;
        var lastBlock = null;
        var lastIndex = 0;
        var lastY = 0;

        function getWord() {
            var attempts = 0;
            for (;;) {
                if (++attempts > 50000000) fail("JPHide scan did not find enough usable coefficients.");
                lw += 64;
                if (lw > wib[coef]) {
                    lw = spos;
                    lh++;
                    if (!(lh < hib[coef])) {
                        lt += 3;
                        if (CF_JPH_LTAB[lt] < 0) return 1;
                        if (tail < 0) {
                            if (tailOn === 2) { tailOn = 3; tail = 999999; }
                            if (tailOn === 1) { tailOn = 2; tail = JPH_TAIL3; }
                            if (tailOn === 0) { tailOn = 1; tail = JPH_TAIL2; }
                        }
                        coef = CF_JPH_LTAB[lt];
                        lw = spos = CF_JPH_LTAB[lt + 1];
                        lh = 0;
                        mode = CF_JPH_LTAB[lt + 2];
                    }
                }
                var row = blocks[coef][lh];
                var block = row ? row[(lw / 64) | 0] : null;
                if (!block) return 1;
                var y = block[lw & 63] | 0;
                var ok;
                if (coef || lh || lw > 7) ok = 1;
                else ok = 0;
                if (ok) {
                    if (mode < 0) {
                        if ((y > -mode) || (y < mode)) {
                            ok = getCodeBit(0);
                            ok = ok << 1;
                            ok |= getCodeBit(0);
                        } else {
                            ok = 0;
                        }
                    } else {
                        if (mode === 3) ok = getCodeBit(0);
                        else ok = 1;
                        if (ok) {
                            if ((y > 1) || (y < -1)) {
                                ok = 0;
                            } else {
                                ok = getCodeBit(0);
                                if (mode) {
                                    ok = ok << 1;
                                    ok |= getCodeBit(0);
                                }
                            }
                            if (ok) {
                                ok = 0;
                            } else if (mode > 1) {
                                ok = getCodeBit(0);
                            } else {
                                ok = 1;
                            }
                        }
                    }
                }
                if (ok && tailOn > 0) ok = getCodeBit(2);
                if (ok && tailOn > 1) ok = getCodeBit(2);
                if (ok && tailOn > 2) ok = getCodeBit(2);
                if (ok) {
                    lastBlock = block;
                    lastIndex = lw & 63;
                    lastY = y;
                    return 0;
                }
            }
        }

        function writeBit(bit) {
            var y = lastY;
            if (mode < 0) {
                var abs = y < 0 ? -y : y;
                var next = (abs & ~2) | ((bit & 1) << 1);
                // A negative mode accepts only |y| strictly above -mode, so bump by four
                // (keeping bit 1) until the coefficient stays readable.
                while (next <= -mode) next += 4;
                lastBlock[lastIndex] = y < 0 ? -next : next;
                return;
            }
            // The reader keeps a coefficient in whichever class it found it: a large value
            // (|y| > 1) must stay large, and a small one must stay at 0 or 1, or the next
            // scan would take a different branch.
            var magnitude = y < 0 ? -y : y;
            if (magnitude > 1) {
                var kept = (magnitude & ~1) | (bit & 1);
                lastBlock[lastIndex] = y < 0 ? -kept : kept;
            } else {
                lastBlock[lastIndex] = bit ? 1 : 0;
            }
        }

        function putBit(bit) {
            if (getWord()) fail("This JPEG has too few usable coefficients for the JPHide payload.");
            writeBit(bit);
        }

        return {
            rotatedIv: new Uint8Array(seed),
            setLength: function (length) { tail = length * 8 - JPH_TAIL1; tailOn = 0; },
            writeRaw: function (bytes) {
                for (var b = 0; b < bytes.length; b++) {
                    var value = bytes[b] & 0xff;
                    for (var j = 0; j < 8; j++) putBit((value >> j) & 1);
                }
            },
            writePayload: function (bytes) {
                for (var byte = 0; byte < bytes.length; byte++) {
                    var v = bytes[byte] & 0xff;
                    for (var k = 0; k < 8; k++) {
                        var dataBit = ((v >> (7 - k)) & 1) ^ getCodeBit(1);
                        putBit(dataBit);
                        tail--;
                    }
                }
            }
        };
    }

    // JPHide/JPSeek 0.51: two eight-byte header blocks carrying the length, the mode bit,
    // the Blowfish-encrypted IV checks and (zero) compressed size, then the payload.
    function jphideEncode(decoded, passphrase, payload) {
        if (!decoded || !decoded.components || decoded.components.length !== 3) {
            fail("JPHide needs a three-component (colour) JPEG.");
        }
        var pass = jphideV05Pass(passphrase);
        var iv = jphideIv(decoded);
        var keyBytes = new Uint8Array(6 + pass.length);
        keyBytes.set(iv.subarray(0, 6), 0);
        keyBytes.set(pass, 6);
        var key = bfExpandKey(keyBytes);
        var writer = jphideWriter(decoded, key, iv, bfEncryptNativeLE);

        var length = payload.length;
        var p1 = new Uint8Array(8);
        var p2 = new Uint8Array(8);
        p1[0] = (length >>> 16) & 0xff;
        p1[1] = (length >>> 8) & 0xff;
        p1[2] = length & 0xff;
        p1[3] = 0;
        var iv1 = new Uint8Array(writer.rotatedIv);
        bfEncryptNativeLE(iv1, key);
        p1[5] = iv1[5];
        p1[6] = iv1[6];
        p1[7] = iv1[7];
        var iv2 = new Uint8Array(iv1);
        bfEncryptNativeLE(iv2, key);
        p2[1] = p1[1];
        p2[2] = p1[2];
        p2[4] = iv2[4];
        p2[5] = iv2[5];
        p2[6] = iv2[6];
        p2[7] = iv2[7];
        bfEncryptNativeLE(p1, key);
        bfEncryptNativeLE(p2, key);
        writer.writeRaw(p1);
        writer.writeRaw(p2);
        writer.setLength(length);
        writer.writePayload(payload);
    }

    // JPHide 0.3 / JPSeek on Linux: eight-byte header, big-endian streams.
    function jphideFromCoefficients(decoded, passphrase) {
        if (!decoded || !decoded.components || decoded.components.length !== 3) {
            fail("JPHide needs a three-component (colour) JPEG.");
        }
        var pass = jphidePass(passphrase, 120);
        var iv = jphideIv(decoded);
        var key = bfExpandKey(pass);
        var scanner = jphideScanner(decoded, key, iv, 0, bfEncryptBytes);
        var lendata = scanner.raw(8);
        bfDecryptBytes(lendata, key);
        var length = (lendata[0] << 16) | (lendata[1] << 8) | lendata[2];

        var capacity = jphideCapacity(decoded);
        if (length > Math.floor(capacity / 8) + 1) {
            fail("JPHide found a nonsense payload length (" + length + " bytes): the passphrase is wrong or the JPEG was not hidden with JPHide.");
        }
        if (length > MAX_OUTPUT) fail("The JPHide payload is larger than this page will decode.");

        scanner.setLength(length);
        return scanner.payload(length);
    }

    function failV05(message) {
        var err = new Error(message);
        err.jphideV05 = true;
        throw err;
    }

    // The 0.51 reader keeps at most 100 bytes, then folds anything longer than
    // 50 by XORing byte i with byte i+50 and using the first 50 bytes.
    function jphideV05Pass(passphrase) {
        var pass = jphidePass(passphrase, 100, true);
        if (pass.length > 50) {
            var folded = pass.slice(0, 50);
            for (var i = 50; i < pass.length; i++) folded[i - 50] ^= pass[i];
            pass = folded;
        }
        return pass;
    }

    // JPHide/JPSeek 0.5 and 0.51 on Windows. The key is the first six IV bytes
    // followed by the passphrase; the two eight-byte header blocks, the streams
    // and the payload all use the native little-endian Blowfish blocks. Returns
    // null when the sixteen-byte header does not verify, so the caller can try
    // 0.3.
    function jphideV05FromCoefficients(decoded, passphrase) {
        if (!decoded || !decoded.components || decoded.components.length !== 3) {
            fail("JPHide needs a three-component (colour) JPEG.");
        }
        var pass = jphideV05Pass(passphrase);
        var iv = jphideIv(decoded);
        var keyBytes = new Uint8Array(6 + pass.length);
        keyBytes.set(iv.subarray(0, 6), 0);
        keyBytes.set(pass, 6);
        var key = bfExpandKey(keyBytes);
        var scanner = jphideScanner(decoded, key, iv, 0, bfEncryptNativeLE);

        var p1, p2;
        try {
            p1 = scanner.raw(8);
            p2 = scanner.raw(8);
        } catch (err) {
            return null; // too few coefficients for a 0.5 header; try 0.3
        }
        bfDecryptNativeLE(p1, key);
        bfDecryptNativeLE(p2, key);

        var length = (p1[0] << 16) | (p1[1] << 8) | p1[2];
        if (p1[3] > 3 || length <= 0 || length > MAX_OUTPUT) return null;
        if (p2[1] !== p1[1] || p2[2] !== p1[2]) return null;

        var iv1 = new Uint8Array(scanner.rotatedIv);
        bfEncryptNativeLE(iv1, key);
        if (iv1[5] !== p1[5] || iv1[6] !== p1[6] || iv1[7] !== p1[7]) return null;
        var iv2 = new Uint8Array(iv1);
        bfEncryptNativeLE(iv2, key);
        if (iv2[4] !== p2[4] || iv2[5] !== p2[5] || iv2[6] !== p2[6] || iv2[7] !== p2[7]) return null;

        var rlen = (p1[4] << 16) | (p2[0] << 8) | p2[3];
        if (rlen > MAX_OUTPUT) return null;
        var capacity = jphideCapacity(decoded);
        if (length > Math.floor(capacity / 8) + 1) return null;

        scanner.setMode(p1[3] & 1);
        scanner.setLength(length);
        var data;
        try {
            data = scanner.payload(length);
        } catch (err) {
            failV05("The JPEG ended before the whole JPHide/JPSeek payload was recovered.");
        }
        if (rlen) {
            try {
                data = lzo1xDecompress(data, rlen);
            } catch (err) {
                failV05("The JPHide/JPSeek 0.5 payload is marked as LZO-compressed but could not be decompressed: " + (err && err.message ? err.message : err));
            }
        }
        return data;
    }

    /* ------------------------------------------------------------------- LZO1X
     * JPHide 0.5/0.51 stores the original length in its header and the payload
     * as a raw LZO1X-1 stream (LZO 1.01) when compression helped. This decodes
     * the published LZO1X wire format; it is not lzop's block framing.
     */
    function lzo1xDecompress(input, expectedLength) {
        var src = input instanceof Uint8Array ? input : new Uint8Array(input);
        var expected = expectedLength >>> 0;
        var ip = 0;
        var op = 0;
        var out = new Uint8Array(expected);

        function needInput(n) { if (ip + n > src.length) throw new Error("the LZO1X stream ended early"); }
        function needOutput(n) { if (op + n > expected) throw new Error("the LZO1X output is longer than the header says"); }
        function readByte() { needInput(1); return src[ip++]; }
        function copyLiterals(n) {
            needInput(n);
            needOutput(n);
            for (var i = 0; i < n; i++) out[op + i] = src[ip + i];
            ip += n;
            op += n;
        }
        function copyMatch(offset, n) {
            if (offset <= 0 || offset > op) throw new Error("invalid LZO1X back-reference " + offset + " at " + op);
            needOutput(n);
            var from = op - offset;
            for (var i = 0; i < n; i++) out[op + i] = out[from + i];
            op += n;
        }
        function literals(n) { copyLiterals(n); return n; }

        var state = 0;
        if (src.length && src[0] > 17) {
            var firstLength = src[0] - 17;
            ip = 1;
            if (firstLength < 4) state = literals(firstLength);
            else { copyLiterals(firstLength); state = 4; }
        }
        for (;;) {
            var t = readByte();
            var next, offset, length;
            if (t < 16) {
                if (state === 0) {
                    if (t === 0) {
                        for (;;) {
                            var b = readByte();
                            if (b !== 0) { t += 15 + b; break; }
                            t += 255;
                        }
                    }
                    copyLiterals(t + 3);
                    state = 4;
                    continue;
                }
                if (state !== 4) {
                    next = t & 3;
                    offset = 1 + (t >> 2) + (readByte() << 2);
                    copyMatch(offset, 2);
                    state = literals(next);
                    continue;
                }
                next = t & 3;
                offset = 1 + 0x0800 + (t >> 2) + (readByte() << 2);
                copyMatch(offset, 3);
                state = literals(next);
                continue;
            }
            if (t >= 64) {
                next = t & 3;
                offset = 1 + ((t >> 2) & 7) + (readByte() << 3);
                length = (t >> 5) + 1;
                copyMatch(offset, length);
                state = literals(next);
                continue;
            }
            if (t >= 32) {
                length = (t & 31) + 2;
                if (length === 2) {
                    for (;;) {
                        var b2 = readByte();
                        if (b2 !== 0) { length += 31 + b2; break; }
                        length += 255;
                    }
                }
                next = readByte();
                next |= readByte() << 8;
                offset = 1 + (next >> 2);
                next &= 3;
                copyMatch(offset, length);
                state = literals(next);
                continue;
            }
            var offsetHigh = (t & 8) << 11;
            length = (t & 7) + 2;
            if (length === 2) {
                for (;;) {
                    var b3 = readByte();
                    if (b3 !== 0) { length += 7 + b3; break; }
                    length += 255;
                }
            }
            next = readByte();
            next |= readByte() << 8;
            offset = offsetHigh + (next >> 2);
            next &= 3;
            if (offset === 0) {
                if (length !== 3) throw new Error("the LZO1X end marker has the wrong length");
                if (next !== 0) throw new Error("the LZO1X end marker has trailing literals");
                break;
            }
            offset += 0x4000;
            copyMatch(offset, length);
            state = literals(next);
        }
        if (op !== expected) throw new Error("the LZO1X output is " + op + " bytes, but the header says " + expected);
        return out;
    }

    function jphideFromJpeg(input, passphrase) {
        var bytes = toBytes(input);
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail("JPHide needs a JPEG file (no SOI marker).");
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            fail("Could not read the JPEG's DCT coefficients: " + (err && err.message ? err.message : err));
        }
        var v05 = jphideV05FromCoefficients(decoded, passphrase);
        if (v05) return v05;
        try {
            return jphideFromCoefficients(decoded, passphrase);
        } catch (err) {
            fail("No JPHide/JPSeek data could be read from this JPEG. Check the passphrase, or the file may have been re-saved (JPHide needs the original JPEG)." +
                (err && err.message ? " (" + err.message + ")" : ""));
        }
    }

    /* ------------------------------------------------------------------ JSTEG
     * Derek Upham's JSteg is an IJG JPEG v4 patch. After quantisation, each
     * coefficient whose value is neither 0 nor +1 carries one message bit in
     * its LSB (bitsource.c: (value & 1) != value). The encoder walks the
     * image in JPEG scan order: MCU by MCU, each component's v×h blocks, and
     * within a block the DC coefficient then the AC coefficients in zigzag
     * order (jcmcu.c writes block[ZAG[i]]). The header is five bits giving the
     * width of the length field, then that many bits of length in bytes, then
     * the file, all MSB first; a JPEG written by JSteg-Shell adds a name and
     * RC4-40 on top and is not this format. There is no password or magic.
     */
    var JSTEG_ZIGZAG = [
        0, 1, 8, 16, 9, 2, 3, 10,
        17, 24, 32, 25, 18, 11, 4, 5,
        12, 19, 26, 33, 40, 48, 41, 34,
        27, 20, 13, 6, 7, 14, 21, 28,
        35, 42, 49, 56, 57, 50, 43, 36,
        29, 22, 15, 23, 30, 37, 44, 51,
        58, 59, 52, 45, 38, 31, 39, 46,
        53, 60, 61, 54, 47, 55, 62, 63
    ];

    // Lazy walker over the usable coefficient bits, so a large JPEG does not
    // have to materialise a bit array before the header is even read.
    function jstegBitReader(decoded) {
        if (!decoded || !decoded.components || !decoded.components.length) {
            fail("JSteg needs a JPEG with DCT coefficients.");
        }
        var components = decoded.components;
        // A grayscale JPEG is a non-interleaved scan: libjpeg gives it one block
        // per MCU in raster order, with no MCU grouping or padded blocks, even
        // when its sampling factors are larger than 1x1.
        if (components.length === 1) {
            var only = components[0];
            var rowIndex = 0, colIndex = 0, bitIndex = 0;
            return function nextBit() {
                while (rowIndex < only.blocksPerColumn) {
                    if (bitIndex >= 64) {
                        bitIndex = 0; colIndex++;
                        if (colIndex >= only.blocksPerLine) { colIndex = 0; rowIndex++; }
                        continue;
                    }
                    var blockRow = only.blocks[rowIndex];
                    var block = blockRow ? blockRow[colIndex] : null;
                    if (!block) { bitIndex = 64; continue; }
                    var value = block[JSTEG_ZIGZAG[bitIndex]] | 0;
                    bitIndex++;
                    if ((value & 1) !== value) return value & 1;
                }
                return -1;
            };
        }
        var maxH = 1, maxV = 1;
        for (var c = 0; c < components.length; c++) {
            if (components[c].h > maxH) maxH = components[c].h;
            if (components[c].v > maxV) maxV = components[c].v;
        }
        var mcusPerLine = Math.ceil(decoded.width / 8 / maxH);
        var mcusPerColumn = Math.ceil(decoded.height / 8 / maxV);
        var mcuRow = 0, mcuCol = 0, compIndex = 0, blockY = 0, blockX = 0, k = 0;

        return function nextBit() {
            while (mcuRow < mcusPerColumn) {
                var component = components[compIndex];
                // Include the MCU-padded blocks at the right and bottom edges. The
                // encoder fills those blocks by replicating edge pixels, so their DCT
                // coefficients are not zero and JSteg writes bits into them. Limiting
                // the walk to blocksPerLine/blocksPerColumn drops those bits and
                // desynchronises the stream on carriers whose dimensions are not a
                // whole number of MCUs.
                if (blockY >= component.v) {
                    blockY = 0; blockX = 0; compIndex++;
                    if (compIndex >= components.length) {
                        compIndex = 0; mcuCol++;
                        if (mcuCol >= mcusPerLine) { mcuCol = 0; mcuRow++; }
                    }
                    k = 0;
                    continue;
                }
                if (blockX >= component.h) { blockX = 0; blockY++; k = 0; continue; }
                if (k < 64) {
                    var row = component.blocks[mcuRow * component.v + blockY];
                    var block = row ? row[mcuCol * component.h + blockX] : null;
                    if (!block) { k = 64; continue; }
                    var value = block[JSTEG_ZIGZAG[k]] | 0;
                    k++;
                    // Skip 0 and +1; -1 and every other value carry a bit.
                    if ((value & 1) !== value) return value & 1;
                    continue;
                }
                k = 0; blockX++; continue;
            }
            return -1;
        };
    }

    /* ------------------------------------------------------- JSteg writers
     * The same coefficient walk the reader uses, setting the bit instead of reading it.
     */
    function jstegWriteBits(decoded, bits) {
        var components = decoded.components;
        if (!components || !components.length) fail("JSteg needs a JPEG with DCT coefficients.");
        var bitIndex = 0;
        var total = bits.length;
        function useBlock(block) {
            for (var k = 0; k < 64 && bitIndex < total; k++) {
                var zi = JSTEG_ZIGZAG[k];
                var value = block[zi] | 0;
                if ((value & 1) === value) continue;
                block[zi] = (value & ~1) | bits[bitIndex++];
            }
        }
        if (components.length === 1) {
            var only = components[0];
            for (var rowIndex = 0; rowIndex < only.blocksPerColumn && bitIndex < total; rowIndex++) {
                var blockRow = only.blocks[rowIndex];
                if (!blockRow) continue;
                for (var colIndex = 0; colIndex < only.blocksPerLine && bitIndex < total; colIndex++) {
                    if (blockRow[colIndex]) useBlock(blockRow[colIndex]);
                }
            }
        } else {
            var maxH = 1, maxV = 1;
            for (var c = 0; c < components.length; c++) {
                if (components[c].h > maxH) maxH = components[c].h;
                if (components[c].v > maxV) maxV = components[c].v;
            }
            var mcusPerLine = Math.ceil(decoded.width / 8 / maxH);
            var mcusPerColumn = Math.ceil(decoded.height / 8 / maxV);
            for (var mcuRow = 0; mcuRow < mcusPerColumn && bitIndex < total; mcuRow++) {
                for (var mcuCol = 0; mcuCol < mcusPerLine && bitIndex < total; mcuCol++) {
                    for (c = 0; c < components.length && bitIndex < total; c++) {
                        var component = components[c];
                        for (var by = 0; by < component.v && bitIndex < total; by++) {
                            for (var bx = 0; bx < component.h && bitIndex < total; bx++) {
                                var row = component.blocks[mcuRow * component.v + by];
                                var block = row ? row[mcuCol * component.h + bx] : null;
                                if (block) useBlock(block);
                            }
                        }
                    }
                }
            }
        }
        if (bitIndex < total) fail("This JPEG has too few usable coefficients for the payload.");
    }

    function jstegEncode(decoded, payload) {
        var length = payload.length;
        var width = length.toString(2).length;
        if (!length) width = 1;
        var bits = [];
        var i;
        for (i = 4; i >= 0; i--) bits.push((width >> i) & 1);
        for (i = width - 1; i >= 0; i--) bits.push((length >> i) & 1);
        for (i = 0; i < length; i++) {
            for (var b = 7; b >= 0; b--) bits.push((payload[i] >> b) & 1);
        }
        jstegWriteBits(decoded, Uint8Array.from(bits));
    }

    // JSteg-Shell wraps the JSteg payload: the trailer is "cMk5" (no stored name) and
    // RC4-40 covers the whole thing when a password is given.
    function jstegShellEncode(decoded, payload, password) {
        var text = password == null ? "" : String(password);
        // The reader subtracts five bytes for a cMk5 trailer, so the four characters are
        // preceded by a NUL the way the vendor writes them.
        var trailer = "\u0000cMk5";
        var stream = new Uint8Array(payload.length + trailer.length);
        stream.set(payload, 0);
        for (var i = 0; i < trailer.length; i++) stream[payload.length + i] = trailer.charCodeAt(i);
        if (text.length) stream = jstegShellRc4(stream, text);
        jstegEncode(decoded, stream);
    }

    function jstegFromJpeg(input) {
        var bytes = toBytes(input);
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            fail("JSteg needs a JPEG file (no SOI marker).");
        }
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            fail("Could not read the JPEG's DCT coefficients: " + (err && err.message ? err.message : err));
        }
        var nextBit = jstegBitReader(decoded);

        function readBits(count) {
            var value = 0;
            for (var i = 0; i < count; i++) {
                var bit = nextBit();
                if (bit < 0) return -1;
                value = (value << 1) | bit;
            }
            return value;
        }

        var width = readBits(5);
        if (width < 0) fail("This JPEG has no JSteg data (it ran out of usable DCT coefficients).");
        if (width === 0) {
            fail("This JPEG has no JSteg payload: its 5-bit length-field width is zero, which JSteg writes only for an empty file.");
        }
        var length = readBits(width);
        if (length < 0) fail("The JPEG ended before the JSteg length field was complete.");
        if (length > MAX_OUTPUT) fail("The JSteg payload is larger than this page will decode.");
        var data = new Uint8Array(length);
        for (var n = 0; n < length; n++) {
            var value = readBits(8);
            if (value < 0) {
                fail("The JPEG ended before the whole JSteg payload was recovered (the header says " + length + " bytes).");
            }
            data[n] = value;
        }
        return data;
    }

    /* ----------------------------------------------------------- JSTEG-SHELL
     * John Korejwa's JSteg Shell wraps Upham's JSteg payload. The legacy
     * trailer is [name-length][korejwa] and keeps the name at the start;
     * cMk4 keeps the name after the data and puts its length before "cMk4";
     * cMk5 has no name. When encryption is on, RC4-40 covers the whole
     * payload, including the trailer. The key is five zero bytes with each
     * password byte XORed into key[i % 5], then the standard RC4 KSA; the
     * stream starts at payload byte zero (Provos' stegbreak arc4_fixedkey).
     */
    function jstegShellEndsWith(bytes, text) {
        if (bytes.length < text.length) return false;
        var at = bytes.length - text.length;
        for (var i = 0; i < text.length; i++) {
            if (bytes[at + i] !== text.charCodeAt(i)) return false;
        }
        return true;
    }

    // A stored name is printable ASCII, optionally followed by NUL padding.
    // Returning an empty string means the candidate slice is not a name.
    function jstegShellName(bytes) {
        if (!bytes || !bytes.length) return "";
        var end = bytes.length;
        while (end > 0 && bytes[end - 1] === 0) end--;
        if (!end) return "";
        var name = "";
        for (var i = 0; i < end; i++) {
            var c = bytes[i];
            if (c < 0x20 || c > 0x7e) return "";
            name += String.fromCharCode(c);
        }
        return name;
    }

    function jstegShellRc4(data, password) {
        var text = String(password == null ? "" : password);
        var key = new Uint8Array(5);
        for (var i = 0; i < text.length; i++) key[i % 5] ^= text.charCodeAt(i) & 0xff;
        var as = outguessRc4Init();
        outguessAddRandom(as, key);
        as.i = 0;
        as.j = 0;
        var out = new Uint8Array(data.length);
        for (i = 0; i < data.length; i++) out[i] = data[i] ^ outguessRc4Byte(as);
        return out;
    }

    function jstegShellParse(payload) {
        var length = payload.length;
        if (length >= 8 && jstegShellEndsWith(payload, "korejwa")) {
            var nameLength = payload[length - 8];
            var body = payload.subarray(0, length - 8);
            var name = "";
            var data = body;
            if (nameLength > 0 && nameLength <= body.length) {
                var startName = jstegShellName(body.subarray(0, nameLength));
                // If the last byte of the body is NUL but the candidate at
                // the front is not, the name was appended after the data.
                var startTerminated = body[nameLength - 1] === 0;
                var endTerminated = body[body.length - 1] === 0;
                if (startName && (!endTerminated || startTerminated)) {
                    name = startName;
                    data = body.subarray(nameLength);
                } else {
                    var endName = jstegShellName(body.subarray(body.length - nameLength));
                    if (endName) {
                        name = endName;
                        data = body.subarray(0, body.length - nameLength);
                    } else if (startName) {
                        name = startName;
                        data = body.subarray(nameLength);
                    }
                }
            }
            return {signature: "korejwa", name: name, data: data, nameLength: nameLength};
        }
        if (length >= 6 && jstegShellEndsWith(payload, "cMk4")) {
            var filenameLength = payload[length - 5];
            var dataLength = length - 6 - filenameLength;
            if (dataLength < 0) {
                fail("The cMk4 trailer's filename length is larger than the payload.");
            }
            var cmk4Name = jstegShellName(payload.subarray(dataLength, length - 6));
            return {signature: "cMk4", name: cmk4Name, data: payload.subarray(0, dataLength), nameLength: filenameLength};
        }
        if (length >= 5 && jstegShellEndsWith(payload, "cMk5")) {
            return {signature: "cMk5", name: "", data: payload.subarray(0, length - 5), nameLength: 0};
        }
        fail("No JSteg-Shell trailer was found (expected korejwa, cMk4 or cMk5 at the end). " +
            "If this carrier was encrypted, enter its password; otherwise it may be plain JSteg.");
    }

    function jstegShellFromJpeg(input, password) {
        var payload = jstegFromJpeg(input);
        var text = password == null ? "" : String(password);
        var encrypted = text.length > 0;
        var plain = encrypted ? jstegShellRc4(payload, text) : payload;
        var result = jstegShellParse(plain);
        result.encrypted = encrypted;
        return result;
    }

    /* ---------------------------------------------------------------------- F5
     * F5 (Andreas Westfeld, 2001) hides data in the quantised DCT coefficients
     * of a JPEG. Its generator is Java's sun.security.provider.SecureRandom
     * (SHA1PRNG) seeded with the raw password bytes, so the state starts as
     * SHA-1(password) and each 20-byte block advances it by
     * state = state + digest + 1 with Java's signed-byte arithmetic. The same
     * stream drives a Fisher-Yates permutation of every coefficient and the
     * XOR pads on the header and payload. Coefficients are visited in scan
     * order, skipping DC and zero values; negative coefficients use their
     * absolute value's parity. A 32-bit header carries k in its top byte and
     * the byte count in the low 23 bits; k=0 means plain LSBs, otherwise a
     * (1, 2^k-1, k) matrix code carries k bits per group of 2^k-1 values.
     * F5 has no magic bytes, so a wrong password normally fails the header's
     * k/length checks but cannot be ruled out completely.
     */

    function f5Sha1(data) {
        var length = data.length;
        var padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
        padded.set(data);
        padded[length] = 0x80;
        var high = Math.floor(length / 536870912);
        var low = (length * 8) >>> 0;
        var end = padded.length;
        padded[end - 8] = (high >>> 24) & 0xff;
        padded[end - 7] = (high >>> 16) & 0xff;
        padded[end - 6] = (high >>> 8) & 0xff;
        padded[end - 5] = high & 0xff;
        padded[end - 4] = (low >>> 24) & 0xff;
        padded[end - 3] = (low >>> 16) & 0xff;
        padded[end - 2] = (low >>> 8) & 0xff;
        padded[end - 1] = low & 0xff;

        function rotl(value, bits) {
            return (value << bits) | (value >>> (32 - bits));
        }

        var h0 = 0x67452301 | 0, h1 = 0xefcdab89 | 0, h2 = 0x98badcfe | 0;
        var h3 = 0x10325476 | 0, h4 = 0xc3d2e1f0 | 0;
        var words = new Int32Array(80);
        for (var offset = 0; offset < end; offset += 64) {
            var i;
            for (i = 0; i < 16; i++) {
                var at = offset + i * 4;
                words[i] = (padded[at] << 24) | (padded[at + 1] << 16) |
                    (padded[at + 2] << 8) | padded[at + 3];
            }
            for (i = 16; i < 80; i++) {
                words[i] = rotl(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1);
            }
            var a = h0, b = h1, c = h2, d = h3, e = h4;
            for (i = 0; i < 80; i++) {
                var f, k;
                if (i < 20) {
                    f = (b & c) | (~b & d); k = 0x5a827999;
                } else if (i < 40) {
                    f = b ^ c ^ d; k = 0x6ed9eba1;
                } else if (i < 60) {
                    f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc;
                } else {
                    f = b ^ c ^ d; k = 0xca62c1d6;
                }
                var temp = (rotl(a, 5) + f + e + k + words[i]) | 0;
                e = d; d = c; c = rotl(b, 30); b = a; a = temp;
            }
            h0 = (h0 + a) | 0;
            h1 = (h1 + b) | 0;
            h2 = (h2 + c) | 0;
            h3 = (h3 + d) | 0;
            h4 = (h4 + e) | 0;
        }
        var out = new Uint8Array(20);
        var hashes = [h0, h1, h2, h3, h4];
        for (i = 0; i < 5; i++) {
            out[i * 4] = (hashes[i] >>> 24) & 0xff;
            out[i * 4 + 1] = (hashes[i] >>> 16) & 0xff;
            out[i * 4 + 2] = (hashes[i] >>> 8) & 0xff;
            out[i * 4 + 3] = hashes[i] & 0xff;
        }
        return out;
    }

    function f5Signed(value) {
        return value > 127 ? value - 256 : value;
    }

    function f5Random(passwordBytes) {
        var state = f5Sha1(passwordBytes);
        var buffer = null;
        var at = 0;

        function step() {
            var digest = f5Sha1(state);
            // sun.security.provider.SecureRandom.updateState(). The JDK adds
            // bytes as signed values and keeps an arithmetic carry, so this is
            // deliberately not an unsigned 160-bit addition.
            var last = 1;
            var changed = false;
            for (var i = 0; i < state.length; i++) {
                var value = f5Signed(state[i]) + f5Signed(digest[i]) + last;
                var next = value & 0xff;
                if (next !== state[i]) changed = true;
                state[i] = next;
                last = value >> 8;
            }
            if (!changed) state[0] = (state[0] + 1) & 0xff;
            buffer = digest;
            at = 0;
        }

        function nextByte() {
            if (buffer === null || at >= buffer.length) step();
            return buffer[at++];
        }

        function nextValue(maxValue) {
            // Java's getNextValue() sign-extends each byte before shifting.
            var value = f5Signed(nextByte()) | (f5Signed(nextByte()) << 8) |
                (f5Signed(nextByte()) << 16) | (f5Signed(nextByte()) << 24);
            var result = value % maxValue;
            if (result < 0) result += maxValue;
            return result;
        }

        return {nextByte: nextByte, nextValue: nextValue};
    }

    function f5Permutation(size, random) {
        var shuffled = new Int32Array(size);
        for (var i = 0; i < size; i++) shuffled[i] = i;
        var maxRandom = size;
        for (i = 0; i < size; i++) {
            var randomIndex = random.nextValue(maxRandom--);
            var swap = shuffled[randomIndex];
            shuffled[randomIndex] = shuffled[maxRandom];
            shuffled[maxRandom] = swap;
        }
        return shuffled;
    }

    // F5's Huffman decoder stores each 8x8 block in zigzag order and maps the
    // shuffled index through deZigZag before reading, which is exactly reading
    // the coefficient at that natural position. jpeg-coeff keeps blocks in
    // natural order already, so the flat array below is walk order + natural
    // block position, with the same MCU padding the vendor decoder sees.
    function f5Coefficients(decoded) {
        var components = decoded.components;
        if (!components || !components.length) fail("F5 needs a JPEG with DCT coefficients.");
        var maxH = 1, maxV = 1;
        for (var c = 0; c < components.length; c++) {
            if (components[c].h > maxH) maxH = components[c].h;
            if (components[c].v > maxV) maxV = components[c].v;
        }
        var mcusPerLine = Math.ceil(decoded.width / 8 / maxH);
        var mcusPerColumn = Math.ceil(decoded.height / 8 / maxV);
        var perMcu = 0;
        for (c = 0; c < components.length; c++) perMcu += components[c].h * components[c].v;
        var coefficients = new Int32Array(mcusPerLine * mcusPerColumn * perMcu * 64);
        var at = 0;
        for (var mcuRow = 0; mcuRow < mcusPerColumn; mcuRow++) {
            for (var mcuCol = 0; mcuCol < mcusPerLine; mcuCol++) {
                for (c = 0; c < components.length; c++) {
                    var component = components[c];
                    for (var y = 0; y < component.v; y++) {
                        for (var x = 0; x < component.h; x++) {
                            var row = component.blocks[mcuRow * component.v + y];
                            var block = row ? row[mcuCol * component.h + x] : null;
                            for (var k = 0; k < 64; k++) {
                                coefficients[at++] = block ? (block[k] | 0) : 0;
                            }
                        }
                    }
                }
            }
        }
        return coefficients;
    }

    function f5FromCoefficients(coefficients, password) {
        var size = coefficients.length;
        if (!size) fail("F5 needs a JPEG with DCT coefficients.");
        var random = f5Random(utf8Encode(password == null ? "" : String(password)));
        var permutation = f5Permutation(size, random);

        var header = 0, bits = 0, pos = 0;
        while (bits < 32) {
            if (pos >= size) {
                fail("This JPEG ran out of usable coefficients before completing an F5 header; it may not be an F5 carrier, or the password may be wrong.");
            }
            var index = permutation[pos++];
            if ((index & 63) === 0) continue;
            var value = coefficients[index] | 0;
            if (value === 0) continue;
            header |= (value > 0 ? value & 1 : 1 - (value & 1)) << bits;
            bits++;
        }

        header ^= f5Signed(random.nextByte());
        header ^= f5Signed(random.nextByte()) << 8;
        header ^= f5Signed(random.nextByte()) << 16;
        header ^= f5Signed(random.nextByte()) << 24;
        var k = (header >> 24) % 32;
        var length = header & 0x007fffff;
        if (k < 0 || k > 7) {
            fail("This JPEG does not contain a readable F5 header (matrix parameter " + k +
                "); it may not be an F5 carrier, or the password may be wrong.");
        }
        if (length <= 0) {
            fail("This JPEG has no F5 payload: the header's length field is zero.");
        }
        if (length > MAX_OUTPUT) fail("The F5 payload is larger than this page will decode.");
        if (length > Math.floor(size / 8)) {
            fail("The F5 header claims " + length + " bytes, more than this JPEG's coefficients can carry; it may not be an F5 carrier, or the password may be wrong.");
        }

        var output = new Uint8Array(length);
        var outAt = 0;
        var current = 0;
        var available = 0;
        var n = k === 0 ? 0 : (1 << k) - 1;

        if (n > 0) {
            var startOfN = pos;
            while (outAt < length) {
                var hash = 0;
                var code = 1;
                while (code <= n) {
                    if (startOfN >= size) {
                        fail("The JPEG ended before the whole F5 payload was recovered (the header claims " + length + " bytes).");
                    }
                    var at = permutation[startOfN++];
                    if ((at & 63) === 0) continue;
                    var value = coefficients[at] | 0;
                    if (value === 0) continue;
                    var coefficientBit = value > 0 ? value & 1 : 1 - (value & 1);
                    if (coefficientBit === 1) hash ^= code;
                    code++;
                }
                for (var j = 0; j < k && outAt < length; j++) {
                    current |= ((hash >> j) & 1) << available;
                    if (++available === 8) {
                        current ^= random.nextByte() & 0xff;
                        output[outAt++] = current & 0xff;
                        current = 0;
                        available = 0;
                    }
                }
            }
        } else {
            while (outAt < length) {
                if (pos >= size) {
                    fail("The JPEG ended before the whole F5 payload was recovered (the header claims " + length + " bytes).");
                }
                var index = permutation[pos++];
                if ((index & 63) === 0) continue;
                var value = coefficients[index] | 0;
                if (value === 0) continue;
                var coefficientBit = value > 0 ? value & 1 : 1 - (value & 1);
                current |= coefficientBit << available;
                if (++available === 8) {
                    current ^= random.nextByte() & 0xff;
                    output[outAt++] = current & 0xff;
                    current = 0;
                    available = 0;
                }
            }
        }
        return output;
    }

    // F5's coefficient bit: positive values carry the low bit, negative values invert it.
    function f5CoefficientBit(value) {
        return value > 0 ? value & 1 : 1 - (value & 1);
    }

    function f5SetCoefficientBit(value, bit) {
        if (value > 0) {
            var next = (value & ~1) | bit;
            if (next === 0) next = 2;
            return next;
        }
        if (f5CoefficientBit(value) === bit) return value;
        return bit === 1 ? value - 1 : value + 1;
    }

    function f5Encode(decoded, password, kValue, payload) {
        var coefficients = f5Coefficients(decoded);
        var size = coefficients.length;
        if (!size) fail("F5 needs a JPEG with DCT coefficients.");
        var k = Number(kValue) || 0;
        if (!isFinite(k) || Math.floor(k) !== k || k < 0 || k > 7) {
            fail("F5's matrix parameter k must be a whole number from 0 to 7.");
        }
        var random = f5Random(utf8Encode(password == null ? "" : String(password)));
        var permutation = f5Permutation(size, random);
        var pos = 0;

        // The 32-bit header: k in the top byte and the byte count in the low 23 bits,
        // XORed with four pad bytes from the same stream.
        var header = ((k & 31) << 24) | (payload.length & 0x7fffff);
        var raw = header ^
            f5Signed(random.nextByte()) ^
            (f5Signed(random.nextByte()) << 8) ^
            (f5Signed(random.nextByte()) << 16) ^
            (f5Signed(random.nextByte()) << 24);
        var bitsUsed = 0;
        while (bitsUsed < 32) {
            if (pos >= size) {
                fail("This JPEG has too few usable coefficients for an F5 header.");
            }
            var index = permutation[pos++];
            if ((index & 63) === 0) continue;
            var value = coefficients[index] | 0;
            if (value === 0) continue;
            coefficients[index] = f5SetCoefficientBit(value, (raw >>> bitsUsed) & 1);
            bitsUsed++;
        }

        // The payload bytes are XORed with the stream and written least-significant bit
        // first: one coefficient per bit for k = 0, or a (1, 2^k-1, k) Hamming block for
        // k > 0, where flipping the coefficient whose code is the syndrome difference
        // fixes the block.
        var n = k === 0 ? 0 : (1 << k) - 1;
        var outBytes = new Uint8Array(payload.length);
        for (var i = 0; i < payload.length; i++) outBytes[i] = (payload[i] ^ (random.nextByte() & 0xff)) & 0xff;
        var bitPos = 0;
        var totalBits = payload.length * 8;
        var j;
        while (bitPos < totalBits) {
            if (k === 0) {
                if (pos >= size) fail("This JPEG has too few usable coefficients for the F5 payload.");
                var at = permutation[pos++];
                if ((at & 63) === 0) continue;
                var coeff = coefficients[at] | 0;
                if (coeff === 0) continue;
                coefficients[at] = f5SetCoefficientBit(coeff, (outBytes[bitPos >> 3] >>> (bitPos & 7)) & 1);
                bitPos++;
                continue;
            }
            var group = [];
            while (group.length < n) {
                if (pos >= size) fail("This JPEG has too few usable coefficients for the F5 payload.");
                var blockIndex = permutation[pos++];
                if ((blockIndex & 63) === 0) continue;
                if ((coefficients[blockIndex] | 0) === 0) continue;
                group.push(blockIndex);
            }
            var target = 0;
            for (j = 0; j < k; j++) {
                var bitIndex = bitPos + j;
                if (bitIndex < totalBits) {
                    target |= ((outBytes[bitIndex >> 3] >>> (bitIndex & 7)) & 1) << j;
                }
            }
            var hash = 0;
            for (j = 0; j < n; j++) {
                if (f5CoefficientBit(coefficients[group[j]] | 0)) hash ^= (j + 1);
            }
            var delta = (hash ^ target) & ((1 << k) - 1);
            if (delta > 0) {
                var fixAt = group[delta - 1];
                coefficients[fixAt] = f5SetCoefficientBit(coefficients[fixAt] | 0,
                    f5CoefficientBit(coefficients[fixAt] | 0) ^ 1);
            }
            bitPos += k;
        }

        // Write the coefficients back into the component blocks.
        var components = decoded.components;
        var maxH = 1, maxV = 1;
        for (var c = 0; c < components.length; c++) {
            if (components[c].h > maxH) maxH = components[c].h;
            if (components[c].v > maxV) maxV = components[c].v;
        }
        var mcusPerLine = Math.ceil(decoded.width / 8 / maxH);
        var mcusPerColumn = Math.ceil(decoded.height / 8 / maxV);
        var at2 = 0;
        for (var mcuRow = 0; mcuRow < mcusPerColumn; mcuRow++) {
            for (var mcuCol = 0; mcuCol < mcusPerLine; mcuCol++) {
                for (c = 0; c < components.length; c++) {
                    var component = components[c];
                    for (var y = 0; y < component.v; y++) {
                        for (var x = 0; x < component.h; x++) {
                            var row = component.blocks[mcuRow * component.v + y];
                            var block = row ? row[mcuCol * component.h + x] : null;
                            for (var kk = 0; kk < 64; kk++) {
                                if (block) block[kk] = coefficients[at2];
                                at2++;
                            }
                        }
                    }
                }
            }
        }
    }

    function f5FromJpeg(input, password) {
        var bytes = toBytes(input);
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            fail("F5 needs a JPEG file (no SOI marker).");
        }
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            fail("Could not read the JPEG's DCT coefficients: " + (err && err.message ? err.message : err));
        }
        return f5FromCoefficients(f5Coefficients(decoded), password);
    }

    /* --------------------------------------------------------------- OUTGUESS
     * OutGuess 0.2 (Niels Provos) hides a message in the parity of quantised
     * JPEG DCT coefficients. Its libjpeg hook visits coefficients in MCU order,
     * component scan order, then natural coefficient order, and skips the
     * values 0 and 1; negative coefficients are kept. A 16-bit seed and a
     * 16-bit message length travel first, and the body is read with a
     * skip-averaging iterator seeded by that value. Both the header and body
     * are RC4-encrypted with MD5-prefixed keys, and the optional -e mode wraps
     * the data in the published (23,12,7) Golay code.
     */

    function outguessBitmap(decoded) {
        if (!decoded || !decoded.components || !decoded.components.length) {
            fail("OutGuess needs a JPEG with DCT coefficients.");
        }
        var components = decoded.components;
        var maxH = 1, maxV = 1;
        for (var c = 0; c < components.length; c++) {
            if (components[c].h > maxH) maxH = components[c].h;
            if (components[c].v > maxV) maxV = components[c].v;
        }
        var mcusPerLine = Math.ceil(decoded.width / 8 / maxH);
        var mcusPerColumn = Math.ceil(decoded.height / 8 / maxV);
        var capacity = 0;
        for (c = 0; c < components.length; c++) {
            capacity += components[c].blocksPerLine * components[c].blocksPerColumn * 64;
        }
        var bits = new Uint8Array(capacity);
        var count = 0;

        for (var mcuRow = 0; mcuRow < mcusPerColumn; mcuRow++) {
            for (var mcuCol = 0; mcuCol < mcusPerLine; mcuCol++) {
                for (c = 0; c < components.length; c++) {
                    var component = components[c];
                    var usefulWidth = Math.min(component.h, component.blocksPerLine - mcuCol * component.h);
                    var usefulHeight = Math.min(component.v, component.blocksPerColumn - mcuRow * component.v);
                    for (var y = 0; y < usefulHeight; y++) {
                        for (var x = 0; x < usefulWidth; x++) {
                            var block = component.blocks[mcuRow * component.v + y][mcuCol * component.h + x];
                            for (var k = 0; k < 64; k++) {
                                var temp = block[k];
                                // steg_use_bit() skips 0 and +1; negatives keep
                                // their two's-complement parity.
                                if ((temp & 1) === temp) continue;
                                bits[count++] = temp & 1;
                            }
                        }
                    }
                }
            }
        }
        return bits.subarray(0, count);
    }

    function outguessRc4Init() {
        var state = new Uint8Array(256);
        for (var i = 0; i < 256; i++) state[i] = i;
        return {s: state, i: 0, j: 0};
    }

    function outguessAddRandom(as, data) {
        as.i = (as.i - 1) & 0xff;
        for (var n = 0; n < 256; n++) {
            as.i = (as.i + 1) & 0xff;
            var si = as.s[as.i];
            as.j = (as.j + si + data[n % data.length]) & 0xff;
            as.s[as.i] = as.s[as.j];
            as.s[as.j] = si;
        }
    }

    // arc4_initkey() hashes the purpose string followed by the key with MD5,
    // then mixes the digest into a fresh RC4 state. OutGuess uses the stream
    // from its first byte; there is no RC4 drop here.
    function outguessRc4Key(type, keyBytes) {
        var prefix = utf8Encode(type);
        var input = new Uint8Array(prefix.length + keyBytes.length);
        input.set(prefix, 0);
        input.set(keyBytes, prefix.length);
        var as = outguessRc4Init();
        outguessAddRandom(as, md5(input));
        return as;
    }

    function outguessRc4Byte(as) {
        as.i = (as.i + 1) & 0xff;
        var si = as.s[as.i];
        as.j = (as.j + si) & 0xff;
        var sj = as.s[as.j];
        as.s[as.i] = sj;
        as.s[as.j] = si;
        return as.s[(si + sj) & 0xff];
    }

    function outguessRc4Word(as) {
        return ((outguessRc4Byte(as) << 24) |
            (outguessRc4Byte(as) << 16) |
            (outguessRc4Byte(as) << 8) |
            outguessRc4Byte(as)) >>> 0;
    }

    function outguessIterator(keyBytes) {
        var as = outguessRc4Key("Seeding", keyBytes);
        return {as: as, skipmod: 32, off: outguessRc4Word(as) % 32};
    }

    function outguessReadByte(bitmap, iter) {
        var value = 0;
        for (var bit = 0; bit < 8; bit++) {
            if (iter.off < 0 || iter.off >= bitmap.length) {
                fail("This JPEG does not hold an OutGuess 0.2 payload for that key (the coefficient bitmap ended early).");
            }
            value |= bitmap[iter.off] << bit;
            iter.off += (outguessRc4Word(iter.as) % iter.skipmod) + 1;
        }
        return value;
    }

    function outguessSeedIterator(iter, seed) {
        outguessAddRandom(iter.as, Uint8Array.of(seed & 0xff, (seed >>> 8) & 0xff));
    }

    // iterator_adapt(): the average skip grows towards 2 early in the image and
    // fades below it near the end, keeping the body spread over the bitmap.
    function outguessAdapt(iter, bits, remaining) {
        var left = bits - iter.off;
        var thirtySecond = Math.floor(bits / 32);
        var adjust = thirtySecond > 0 && left > thirtySecond ? 2 : 2 - (thirtySecond - left) / thirtySecond;
        iter.skipmod = Math.trunc(adjust * left / (8 * remaining));
        if (!(iter.skipmod > 0)) {
            fail("This JPEG does not hold an OutGuess 0.2 payload for that key (the coefficient bitmap ran out).");
        }
    }

    /* The (23,12,7) Golay decoder from OutGuess's golay.c. Only the syndrome
     * table is needed for extraction: every error pattern of weight up to three
     * maps to its syndrome, and correcting a codeword means XORing that pattern
     * back out. */
    var OUTGUESS_GOLAY = null;

    function outguessGolaySyndrome(pattern) {
        var aux = 0x400000; // X^22
        if (pattern >= 0x800) { // X^11
            while (pattern & 0x7ff800) {
                while (!(aux & pattern)) aux >>>= 1;
                pattern ^= Math.floor(aux / 0x800) * 0xc75;
            }
        }
        return pattern;
    }

    function outguessGolayTable() {
        if (OUTGUESS_GOLAY) return OUTGUESS_GOLAY;
        var table = new Uint32Array(2048);
        function add(pattern) {
            table[outguessGolaySyndrome(pattern)] = pattern;
        }
        add(0);
        for (var i = 0; i < 23; i++) add(1 << i);
        for (i = 0; i < 23; i++) {
            for (var j = i + 1; j < 23; j++) add((1 << i) | (1 << j));
        }
        for (i = 0; i < 23; i++) {
            for (j = i + 1; j < 23; j++) {
                for (var k = j + 1; k < 23; k++) add((1 << i) | (1 << j) | (1 << k));
            }
        }
        OUTGUESS_GOLAY = table;
        return table;
    }

    function outguessGolayCorrect(word) {
        var table = outguessGolayTable();
        return (word ^ table[outguessGolaySyndrome(word)]) & 0x7fffff;
    }

    function outguessGolayDecode(bytes) {
        var declen = Math.floor(bytes.length * 12 / 23);
        var out = new Uint8Array(declen);
        var bit = 0;
        var n = 0;
        var acc = 0;
        var accBits = 0;

        while (n < declen) {
            var word = 0;
            for (var k = 0; k < 23; k++) {
                var at = bit >> 3;
                if (at >= bytes.length) {
                    fail("This OutGuess payload is marked as error-corrected but is too short for its Golay blocks.");
                }
                word |= ((bytes[at] >> (bit & 7)) & 1) << k;
                bit++;
            }
            acc |= (outguessGolayCorrect(word) >>> 11) << accBits;
            accBits += 12;
            while (accBits >= 8 && n < declen) {
                out[n++] = acc & 0xff;
                acc >>>= 8;
                accBits -= 8;
            }
        }

        var padding = out[declen - 1];
        if (padding > 2) fail("This OutGuess payload has invalid Golay padding; the key or error-correction setting is wrong.");
        for (var p = 0; p <= padding; p++) {
            if (out[declen - 1 - p] !== padding - p) {
                fail("This OutGuess payload has invalid Golay padding; the key or error-correction setting is wrong.");
            }
        }
        return out.subarray(0, declen - padding - 1);
    }

    function outguessDecrypt(bytes, as) {
        var out = new Uint8Array(bytes.length);
        for (var i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ outguessRc4Byte(as);
        return out;
    }

    /* ------------------------------------------------------------ OutGuess writer
     * The same coefficient bitmap and iterator the reader walks, with the bits set instead
     * of read. The header is [seed LE16][length LE16], encrypted with the header stream;
     * with -e both the header and the payload are wrapped in the (23,12,7) Golay code.
     */
    function outguessRefs(decoded) {
        var components = decoded.components;
        if (!components || !components.length) fail("OutGuess needs a JPEG with DCT coefficients.");
        var maxH = 1, maxV = 1;
        for (var c = 0; c < components.length; c++) {
            if (components[c].h > maxH) maxH = components[c].h;
            if (components[c].v > maxV) maxV = components[c].v;
        }
        var mcusPerLine = Math.ceil(decoded.width / 8 / maxH);
        var mcusPerColumn = Math.ceil(decoded.height / 8 / maxV);
        var refs = [];
        for (var mcuRow = 0; mcuRow < mcusPerColumn; mcuRow++) {
            for (var mcuCol = 0; mcuCol < mcusPerLine; mcuCol++) {
                for (c = 0; c < components.length; c++) {
                    var component = components[c];
                    var usefulWidth = Math.min(component.h, component.blocksPerLine - mcuCol * component.h);
                    var usefulHeight = Math.min(component.v, component.blocksPerColumn - mcuRow * component.v);
                    for (var y = 0; y < usefulHeight; y++) {
                        for (var x = 0; x < usefulWidth; x++) {
                            var block = component.blocks[mcuRow * component.v + y][mcuCol * component.h + x];
                            for (var k = 0; k < 64; k++) {
                                var temp = block[k];
                                if ((temp & 1) === temp) continue;
                                refs.push([block, k]);
                            }
                        }
                    }
                }
            }
        }
        return refs;
    }

    function outguessGolayEncode(message, padding) {
        var declen = message.length + padding + 1;
        var bytes = new Uint8Array(declen);
        bytes.set(message, 0);
        // The decoder reads the last byte as the pad count and expects the bytes before it
        // to count down to zero, so forward they read 0, 1, ..., padding.
        for (var p = 0; p <= padding; p++) bytes[message.length + p] = p;
        var words = Math.ceil(declen * 8 / 12);
        var outBytes = new Uint8Array(Math.ceil(words * 23 / 8));
        var bit = 0;
        var acc = 0;
        var accBits = 0;
        var n = 0;
        for (var w = 0; w < words; w++) {
            var chunk = 0;
            for (var j = 0; j < 12; j++) {
                if (accBits === 0) {
                    acc = n < declen ? bytes[n++] : 0;
                    accBits = 8;
                }
                chunk |= (acc & 1) << j;
                acc >>>= 1;
                accBits--;
            }
            var word = (chunk << 11) | (outguessGolaySyndrome(chunk << 11) & 0x7ff);
            for (var k = 0; k < 23; k++) {
                if ((word >> k) & 1) {
                    outBytes[bit >> 3] |= 1 << (bit & 7);
                }
                bit++;
            }
        }
        return outBytes;
    }

    function outguessEncode(decoded, key, errorCorrection, payload) {
        var refs = outguessRefs(decoded);
        var bitmap = new Uint8Array(refs.length);
        for (var i = 0; i < refs.length; i++) bitmap[i] = refs[i][0][refs[i][1]] & 1;
        var keyText = key == null || String(key).length === 0 ? "Default key" : String(key);
        var keyBytes = utf8Encode(keyText);
        var headerStream = outguessRc4Key("Encryption", keyBytes);
        var bodyStream = {s: new Uint8Array(headerStream.s), i: headerStream.i, j: headerStream.j};
        var iter = outguessIterator(keyBytes);

        function writeByte(value) {
            for (var bit = 0; bit < 8; bit++) {
                if (iter.off < 0 || iter.off >= refs.length) {
                    fail("This JPEG has too few usable coefficients for the OutGuess payload.");
                }
                bitmap[iter.off] = (value >> bit) & 1;
                iter.off += (outguessRc4Word(iter.as) % iter.skipmod) + 1;
            }
        }

        var body = payload;
        if (errorCorrection) {
            body = outguessGolayEncode(payload, 0);
        }
        if (body.length > 0xffff) fail("This OutGuess payload is too long for its 16-bit length field.");
        // The iterator's placement depends on the seed, so a seed that walks past the
        // bitmap is retried with another one.
        var seed = 0;
        var placed = false;
        for (var attempt = 0; attempt < 64 && !placed; attempt++) {
            seed = Math.floor(Math.random() * 0x10000) & 0xffff;
            for (i = 0; i < refs.length; i++) bitmap[i] = refs[i][0][refs[i][1]] & 1;
            var headerStreamTry = outguessRc4Key("Encryption", keyBytes);
            var bodyStreamTry = {s: new Uint8Array(headerStreamTry.s), i: headerStreamTry.i, j: headerStreamTry.j};
            var iterTry = outguessIterator(keyBytes);
            try {
                var header = new Uint8Array([seed & 0xff, (seed >>> 8) & 0xff, body.length & 0xff, (body.length >>> 8) & 0xff]);
                if (errorCorrection) header = outguessGolayEncode(header, 1);
                header = outguessDecrypt(header, headerStreamTry);
                var w = function (value) {
                    for (var bit = 0; bit < 8; bit++) {
                        if (iterTry.off < 0 || iterTry.off >= refs.length) throw new Error("outguess bitmap exhausted");
                        bitmap[iterTry.off] = (value >> bit) & 1;
                        iterTry.off += (outguessRc4Word(iterTry.as) % iterTry.skipmod) + 1;
                    }
                };
                for (i = 0; i < header.length; i++) w(header[i]);
                outguessSeedIterator(iterTry, seed);
                var encryptedTry = outguessDecrypt(body, bodyStreamTry);
                for (i = 0; i < encryptedTry.length; i++) {
                    outguessAdapt(iterTry, refs.length, encryptedTry.length - i);
                    w(encryptedTry[i]);
                }
                placed = true;
            } catch (err) {
                if (!(err && err.message === "outguess bitmap exhausted")) throw err;
            }
        }
        if (!placed) fail("This JPEG has too few usable coefficients for the OutGuess payload.");

        // Put the changed parities back into the coefficients: flip the low bit of the
        // value, never leaving it at 0 or 1 where the reader would skip it.
        for (i = 0; i < refs.length; i++) {
            var block = refs[i][0];
            var k = refs[i][1];
            var value = block[k] | 0;
            if ((value & 1) === (bitmap[i] & 1)) continue;
            var next = (value & ~1) | (bitmap[i] & 1);
            if (next === 0) next = 2;
            block[k] = next;
        }
    }

    function outguessFromJpeg(input, key, errorCorrection) {
        var bytes = toBytes(input);
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            fail("OutGuess needs a JPEG file (no SOI marker).");
        }
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            fail("Could not read the JPEG's DCT coefficients: " + (err && err.message ? err.message : err));
        }
        var bitmap = outguessBitmap(decoded);
        var keyText = key == null || String(key).length === 0 ? "Default key" : String(key);
        var keyBytes = utf8Encode(keyText);
        var headerStream = outguessRc4Key("Encryption", keyBytes);
        var bodyStream = {s: new Uint8Array(headerStream.s), i: headerStream.i, j: headerStream.j};
        var iter = outguessIterator(keyBytes);

        // The header is four bytes, or twelve bytes of Golay-coded data under
        // -e. steg_retrieve() reads it with the iterator's initial skip of 32.
        var header = new Uint8Array(errorCorrection ? 12 : 4);
        for (var h = 0; h < header.length; h++) header[h] = outguessReadByte(bitmap, iter);
        header = outguessDecrypt(header, headerStream);
        if (errorCorrection) header = outguessGolayDecode(header);
        if (header.length < 4) fail("This OutGuess payload has a short header.");

        var seed = header[0] | (header[1] << 8);
        var length = header[2] | (header[3] << 8);
        if (length > Math.ceil(bitmap.length / 8)) {
            fail("This JPEG does not hold an OutGuess 0.2 payload for that key (the header length is larger than the coefficient bitmap).");
        }
        if (length === 0) return [];

        outguessSeedIterator(iter, seed);
        var encrypted = new Uint8Array(length);
        for (var i = 0; i < length; i++) {
            outguessAdapt(iter, bitmap.length, length - i);
            encrypted[i] = outguessReadByte(bitmap, iter);
        }
        var data = outguessDecrypt(encrypted, bodyStream);
        if (errorCorrection) data = outguessGolayDecode(data);
        return toByteArray(data);
    }

    /* ------------------------------------------------------------- steghide
     * Decoder for steghide 0.5.1 and 0.6.0 JPEG carriers. The format and the
     * selector were reconstructed from steghide's GPL-2.0-or-later source
     * (Extractor.cc, Selector.cc, PseudoRandomSource.cc, EmbData.cc,
     * JpegFile.cc, MCryptPP.cc, MHashPP.cc, BitString.cc), Copyright (C)
     * 1999-2003 Stefan Hetzl. This implementation is distributed under
     * GPL-3.0-or-later as part of CipherFlow; see NOTICE.
     *
     * The default header value "rijndael-128" names the 128-bit block, not a
     * 128-bit key. libmcrypt reports a 32-byte key size for that module, so the
     * default payload is AES-256-CBC. The key is mhash KEYGEN_MCRYPT: MD5 of
     * the passphrase, then MD5(passphrase || previous key bytes) for further
     * chunks.
     */
    var STEGHIDE_MAX_SAMPLES = 8000000;
    var STEGHIDE_ALGORITHMS = [
        "none", "twofish", "rijndael-128", "rijndael-192", "rijndael-256",
        "saferplus", "rc2", "xtea", "serpent", "safer-sk64", "safer-sk128",
        "cast-256", "loki97", "gost", "threeway", "cast-128", "blowfish",
        "des", "tripledes", "enigma", "arcfour", "panama", "wake"
    ];
    var STEGHIDE_MODES = ["ecb", "cbc", "ofb", "cfb", "nofb", "ncfb", "ctr", "stream"];

    function steghideJpegSamples(decoded) {
        if (!decoded || !decoded.components || !decoded.components.length) {
            fail("Steghide needs a JPEG with DCT coefficients.");
        }
        var components = decoded.components;
        var maxH = 1, maxV = 1;
        for (var c = 0; c < components.length; c++) {
            if (components[c].h > maxH) maxH = components[c].h;
            if (components[c].v > maxV) maxV = components[c].v;
        }
        var values = [];
        for (c = 0; c < components.length; c++) {
            var component = components[c];
            // libjpeg's component block counts, not the MCU-padded allocation.
            var heightInBlocks = Math.ceil(decoded.height * component.v / (8 * maxV));
            var widthInBlocks = Math.ceil(decoded.width * component.h / (8 * maxH));
            for (var row = 0; row < heightInBlocks; row++) {
                var blocks = component.blocks[row];
                if (!blocks) fail("This JPEG is missing a steghide coefficient block row.");
                for (var col = 0; col < widthInBlocks; col++) {
                    var block = blocks[col];
                    if (!block) fail("This JPEG is missing a steghide coefficient block.");
                    for (var k = 0; k < 64; k++) {
                        var value = block[k] | 0;
                        if (value !== 0) {
                            values.push(value);
                            if (values.length > STEGHIDE_MAX_SAMPLES) {
                                fail("This JPEG has more than " + STEGHIDE_MAX_SAMPLES + " non-zero coefficients, which is larger than the steghide decoder accepts.");
                            }
                        }
                    }
                }
            }
        }
        if (values.length < 3) fail("This JPEG has too few non-zero DCT coefficients for a steghide payload.");
        // JPEG vertices hold three coefficient parities and a two-value modulus.
        return {values: Uint8Array.from(values, function (value) { return (value < 0 ? -value : value) % 2; }),
            samplesPerVertex: 3, modulus: 2, label: "JPEG"};
    }

    // steghide walks a BMP in file row order (bottom-up for a positive height),
    // one sample per pixel. A 24-bit pixel's four-value vertex comes from the
    // red/green/blue parity pairs; palette pixels use their index, with the
    // 8-bit palette holding three samples per vertex and 1/4-bit two.
    function steghideBmpSamples(input) {
        var bytes = toBytes(input);
        if (bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            fail("Steghide's BMP reader needs a Windows bitmap (no BM signature).");
        }
        var dataOffset = readLE32(bytes, 10);
        var headerSize = readLE32(bytes, 14);
        var width, height, bpp, compression, planes;
        if (headerSize === 40) {
            if (bytes.length < 54) fail("This BMP header is truncated.");
            width = readLE32(bytes, 18) | 0;
            height = readLE32(bytes, 22) | 0;
            planes = readLE16(bytes, 26);
            bpp = readLE16(bytes, 28);
            compression = readLE32(bytes, 30);
        } else if (headerSize === 12) {
            width = readLE16(bytes, 18);
            height = readLE16(bytes, 20);
            planes = readLE16(bytes, 22);
            bpp = readLE16(bytes, 24);
            compression = 0;
        } else {
            fail("This BMP uses a " + headerSize + "-byte header; steghide reads only the 40-byte BITMAPINFOHEADER and the 12-byte BITMAPCOREHEADER.");
        }
        if (planes !== 1) fail("This BMP has " + planes + " colour planes; steghide reads single-plane bitmaps.");
        if (compression !== 0) {
            fail("This BMP uses compression method " + compression + "; steghide reads uncompressed BI_RGB bitmaps.");
        }
        if (width <= 0 || height <= 0) {
            fail("This BMP has unsupported dimensions (steghide reads a positive width and a bottom-up positive height).");
        }
        if (bpp !== 1 && bpp !== 4 && bpp !== 8 && bpp !== 24) {
            fail("This BMP has " + bpp + " bits per pixel; steghide reads 1-, 4-, 8- and 24-bit uncompressed bitmaps.");
        }
        if (dataOffset < 14 + headerSize || dataOffset > bytes.length) {
            fail("This BMP's pixel-data offset is invalid.");
        }
        var rowBytes = Math.ceil(width * bpp / 8);
        var stride = (rowBytes + 3) & ~3;
        if (dataOffset + stride * height > bytes.length) {
            fail("This BMP is truncated before the end of its pixel rows.");
        }
        var count = width * height;
        if (count > STEGHIDE_MAX_SAMPLES) {
            fail("This BMP has more than " + STEGHIDE_MAX_SAMPLES + " pixels, which is larger than the steghide decoder accepts.");
        }

        var values = new Uint8Array(count);
        var samplesPerVertex, modulus;
        if (bpp === 24) {
            samplesPerVertex = 2;
            modulus = 4;
            for (var y = 0; y < height; y++) {
                var at = dataOffset + y * stride;
                for (var x = 0; x < width; x++, at += 3) {
                    // BMP stores BGR; the embedded value pairs the red parity
                    // with green and blue, exactly as BmpRGBSampleValue does.
                    var red = bytes[at + 2] & 1;
                    values[y * width + x] = (((red ^ (bytes[at + 1] & 1)) << 1) | (red ^ (bytes[at] & 1)));
                }
            }
        } else if (bpp === 8) {
            samplesPerVertex = 3;
            modulus = 4;
            for (y = 0; y < height; y++) {
                at = dataOffset + y * stride;
                for (x = 0; x < width; x++) values[y * width + x] = bytes[at + x] & 3;
            }
        } else {
            samplesPerVertex = 2;
            modulus = 2;
            var perByte = 8 / bpp;
            var mask = (1 << bpp) - 1;
            for (y = 0; y < height; y++) {
                at = dataOffset + y * stride;
                for (x = 0; x < width; x++) {
                    // Packed palette pixels run most-significant bits first.
                    var packed = bytes[at + Math.floor(x / perByte)];
                    var shift = 8 - bpp * ((x % perByte) + 1);
                    values[y * width + x] = ((packed >> shift) & mask) & 1;
                }
            }
        }
        return {values: values, samplesPerVertex: samplesPerVertex, modulus: modulus, label: "BMP"};
    }

    // steghide's WAV reader takes every PCM sample in the data chunk's order:
    // 8-bit samples as unsigned bytes and 16-bit samples as little-endian signed
    // words. Only FormatTag 1 (plain PCM) is accepted, which is what the vendor
    // writes and reads; 24/32-bit WAVs normally carry the extensible header the
    // vendor rejects.
    function steghideWavSamples(input) {
        var bytes = toBytes(input);
        if (bytes.length < 12 || wavFourCC(bytes, 0) !== "RIFF" || wavFourCC(bytes, 8) !== "WAVE") {
            fail("Steghide's WAV reader needs a RIFF/WAVE file.");
        }
        var format = null;
        var dataOffset = -1;
        var dataSize = 0;
        var at = 12;
        while (at + 8 <= bytes.length) {
            var id = wavFourCC(bytes, at);
            var size = readLE32(bytes, at + 4);
            var start = at + 8;
            if (start + size > bytes.length) {
                fail("The WAV file is truncated inside its \"" + id + "\" chunk.");
            }
            if (id === "fmt " && !format) {
                if (size < 16) fail("The WAV fmt chunk is too short to describe its samples.");
                var audioFormat = readLE16(bytes, start);
                var channels = readLE16(bytes, start + 2);
                var blockAlign = readLE16(bytes, start + 12);
                var bitsPerSample = readLE16(bytes, start + 14);
                if (audioFormat !== 1) {
                    fail("This WAV uses audio format 0x" + audioFormat.toString(16) + "; steghide reads plain PCM (FormatTag 1) WAV files.");
                }
                if (bitsPerSample !== 8 && bitsPerSample !== 16) {
                    fail("This WAV uses " + bitsPerSample + " bits per sample; this decoder reads the 8- and 16-bit PCM WAV files steghide writes.");
                }
                if (!channels || blockAlign !== channels * (bitsPerSample / 8)) {
                    fail("The WAV's channel count and block alignment do not agree with its sample width.");
                }
                format = {channels: channels, sampleBytes: bitsPerSample / 8, bitsPerSample: bitsPerSample};
            } else if (id === "data" && dataOffset < 0) {
                dataOffset = start;
                dataSize = size;
            }
            at = start + size + (size & 1);
        }
        if (!format) fail("The WAV has no fmt chunk.");
        if (dataOffset < 0) fail("The WAV has no data chunk.");
        var count = Math.floor(dataSize / format.sampleBytes);
        if (!count) fail("The WAV data chunk contains no complete samples.");
        if (count > STEGHIDE_MAX_SAMPLES) {
            fail("This WAV has more than " + STEGHIDE_MAX_SAMPLES + " samples, which is larger than the steghide decoder accepts.");
        }
        var values = new Uint8Array(count);
        for (var i = 0; i < count; i++) {
            values[i] = bytes[dataOffset + i * format.sampleBytes] & 1;
        }
        return {values: values, samplesPerVertex: 2, modulus: 2, label: "WAV"};
    }

    // Sun/NeXT AU: a 24-byte big-endian header, then samples in file order.
    // steghide reads mu-law (encoding 1), signed 8-bit PCM (2) and signed 16-bit
    // big-endian PCM (3); the low bit is the sample's parity for all three.
    function steghideAuSamples(input) {
        var bytes = toBytes(input);
        if (bytes.length < 24 || bytes[0] !== 0x2e || bytes[1] !== 0x73 || bytes[2] !== 0x6e || bytes[3] !== 0x64) {
            fail("Steghide's AU reader needs a Sun/NeXT audio file (no .snd signature).");
        }
        var dataOffset = readBE32(bytes, 4);
        var dataSize = readBE32(bytes, 8);
        var encoding = readBE32(bytes, 12);
        var channels = readBE32(bytes, 20);
        if (dataOffset < 24 || dataOffset > bytes.length) fail("This AU file has an invalid data offset.");
        if (!channels) fail("This AU file claims no channels.");
        var sampleBytes;
        if (encoding === 1 || encoding === 2) sampleBytes = 1;
        else if (encoding === 3) sampleBytes = 2;
        else {
            fail("This AU file uses encoding " + encoding + "; steghide reads mu-law (1), 8-bit PCM (2) and 16-bit PCM (3).");
        }
        var available = bytes.length - dataOffset;
        var length = dataSize === 0xffffffff ? available : dataSize;
        if (length > available) fail("This AU file is truncated before the end of its audio data.");
        var count = Math.floor(length / sampleBytes);
        if (!count) fail("This AU file contains no complete samples.");
        if (count > STEGHIDE_MAX_SAMPLES) {
            fail("This AU file has more than " + STEGHIDE_MAX_SAMPLES + " samples, which is larger than the steghide decoder accepts.");
        }
        var values = new Uint8Array(count);
        for (var i = 0; i < count; i++) {
            values[i] = bytes[dataOffset + i * sampleBytes + sampleBytes - 1] & 1;
        }
        return {values: values, samplesPerVertex: 2, modulus: 2, label: "AU"};
    }

    function steghideSeed(passphrase) {
        var hash = md5(utf8Encode(String(passphrase == null ? "" : passphrase)));
        return (readLE32(hash, 0) ^ readLE32(hash, 4) ^ readLE32(hash, 8) ^ readLE32(hash, 12)) >>> 0;
    }

    // Selector is steghide's lazy Fisher-Yates permutation: X holds the prefix,
    // Y the displaced values, and Xreversed the value-to-index map. It must be
    // walked in order; a generic shuffle or an index-skip does not match.
    function steghideSelector(maximum, passphrase) {
        var X = new Uint32Array(maximum);
        var Y = new Uint32Array(maximum);
        var Xreversed = new Int32Array(maximum);
        Xreversed.fill(-1);
        var calculated = 0;
        var position = 0;
        var state = steghideSeed(passphrase);

        function random(n) {
            state = (Math.imul(1367208549, state) + 1) >>> 0;
            // Match PseudoRandomSource.cc's double arithmetic order exactly.
            return Math.floor(n * (state / 4294967296));
        }

        function idxX(value, limit) {
            var index = Xreversed[value];
            return index >= 0 && index < limit ? index : -1;
        }

        function setX(index, value) {
            X[index] = value;
            Xreversed[value] = index;
        }

        function calculate(limit) {
            var j = calculated;
            if (limit > calculated) calculated = limit;
            for (; j < limit; j++) {
                var k = j + random(maximum - j);
                var i = idxX(k, j);
                if (i >= 0) {
                    setX(j, Y[i]);
                    if (X[j] > j) Y[j] = j;
                    if (X[i] > j) {
                        Y[i] = j;
                        var l = idxX(Y[i], j);
                        if (l >= 0) Y[i] = Y[l];
                    }
                } else {
                    setX(j, k);
                    Y[j] = j;
                }
                if (X[j] > j) {
                    var m = idxX(Y[j], j);
                    if (m >= 0) Y[j] = Y[m];
                }
            }
        }

        return {
            next: function () {
                var index = position++;
                calculate(index + 1);
                return X[index];
            },
            get: function (index) {
                calculate(index + 1);
                return X[index];
            }
        };
    }

    function steghideBitReader(carrier, passphrase) {
        var samples = carrier.values;
        var samplesPerVertex = carrier.samplesPerVertex;
        var modulus = carrier.modulus;
        var bitsPerValue = modulus > 2 ? 2 : 1;
        var selector = steghideSelector(samples.length, passphrase);
        var at = 0;
        var buffer = 0;
        var buffered = 0;

        function nextValue() {
            // Extractor.cc rejects a request when sv_idx + samplesPerVertex >=
            // numSamples; keep that strict bound for a one-value request.
            if (at + samplesPerVertex >= samples.length) {
                fail("This " + (carrier.label || "carrier") + " is too short to contain the whole steghide payload.");
            }
            var value = 0;
            for (var j = 0; j < samplesPerVertex; j++) value += samples[selector.next()];
            at += samplesPerVertex;
            return value % modulus;
        }

        return function readBit() {
            if (!buffered) {
                // BitString::appendNAry appends each embedded value low bit first.
                buffer = nextValue();
                buffered = bitsPerValue;
            }
            var bit = buffer & 1;
            buffer >>= 1;
            buffered--;
            return bit;
        };
    }

    function steghideReadBits(readBit, count) {
        var value = 0;
        for (var i = 0; i < count; i++) value |= readBit() << i;
        return value >>> 0;
    }

    function steghidePassphraseBytes(passphrase) {
        var text = String(passphrase == null ? "" : passphrase);
        // MHashKeyGen copies through strcpy/strlen, so an embedded NUL ends the
        // passphrase for the key derivation.
        var zero = text.indexOf("\0");
        if (zero >= 0) text = text.slice(0, zero);
        return utf8Encode(text);
    }

    function steghideKey(passphrase, keySize) {
        var pass = steghidePassphraseBytes(passphrase);
        var key = new Uint8Array(keySize);
        var filled = 0;
        while (filled < keySize) {
            var input = new Uint8Array(pass.length + filled);
            input.set(pass, 0);
            input.set(key.subarray(0, filled), pass.length);
            var digest = md5(input);
            var take = Math.min(16, keySize - filled);
            key.set(digest.subarray(0, take), filled);
            filled += take;
        }
        return key;
    }

    // Twofish (libmcrypt 2.5.8, itself derived from Dr Brian Gladman's
    // implementation) uses 16-byte blocks and a 32-byte key in steghide. This
    // is a direct port of that key schedule and round structure: the q and MDS
    // tables are generated once, the per-key S-box table is built from the
    // S-key, and bytes are read as little-endian 32-bit words the way
    // libmcrypt's mode code passes them.
    var STEGHIDE_TF_QT = [
        [[8, 1, 7, 13, 6, 15, 3, 2, 0, 11, 5, 9, 14, 12, 10, 4],
            [2, 8, 11, 13, 15, 7, 6, 14, 3, 1, 9, 4, 0, 10, 12, 5]],
        [[14, 12, 11, 8, 1, 2, 3, 5, 15, 4, 10, 6, 7, 0, 9, 13],
            [1, 14, 2, 11, 4, 12, 3, 7, 6, 13, 10, 5, 15, 9, 0, 8]],
        [[11, 10, 5, 14, 6, 13, 9, 0, 12, 8, 15, 3, 2, 4, 7, 1],
            [4, 12, 7, 5, 1, 6, 9, 10, 0, 14, 13, 8, 2, 11, 3, 15]],
        [[13, 7, 15, 4, 1, 2, 6, 14, 9, 11, 3, 0, 8, 5, 12, 10],
            [11, 9, 5, 1, 12, 3, 13, 14, 6, 4, 7, 15, 2, 0, 8, 10]]
    ];
    var STEGHIDE_TF_ROR4 = [0, 8, 1, 9, 2, 10, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
    var STEGHIDE_TF_ASHX = [0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12, 5, 14, 7];
    var STEGHIDE_TF_TAB5B = [0, 0x5a, 0xb4, 0xee];
    var STEGHIDE_TF_TABEF = [0, 0xee, 0xb4, 0x5a];
    var STEGHIDE_TF_QTABLES = null;
    var STEGHIDE_TF_MDS = null;

    function steghideTwofishTables() {
        if (STEGHIDE_TF_QTABLES) return;
        var q0 = new Uint8Array(256);
        var q1 = new Uint8Array(256);
        function qp(n, x) {
            var a0 = x >> 4, b0 = x & 15;
            var a1 = a0 ^ b0, b1 = STEGHIDE_TF_ROR4[b0] ^ STEGHIDE_TF_ASHX[a0];
            var a2 = STEGHIDE_TF_QT[0][n][a1], b2 = STEGHIDE_TF_QT[1][n][b1];
            var a3 = a2 ^ b2, b3 = STEGHIDE_TF_ROR4[b2] ^ STEGHIDE_TF_ASHX[a2];
            var a4 = STEGHIDE_TF_QT[2][n][a3], b4 = STEGHIDE_TF_QT[3][n][b3];
            return (b4 << 4) | a4;
        }
        for (var i = 0; i < 256; i++) {
            q0[i] = qp(0, i);
            q1[i] = qp(1, i);
        }
        STEGHIDE_TF_QTABLES = [q0, q1];

        var mds = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
        function fm5b(x) { return x ^ (x >> 2) ^ STEGHIDE_TF_TAB5B[x & 3]; }
        function fmef(x) { return x ^ (x >> 1) ^ (x >> 2) ^ STEGHIDE_TF_TABEF[x & 3]; }
        for (i = 0; i < 256; i++) {
            var f01 = q1[i], f5b = fm5b(f01), fef = fmef(f01);
            mds[0][i] = (f01 + (f5b << 8) + (fef << 16) + (fef << 24)) >>> 0;
            mds[2][i] = (f5b + (fef << 8) + (f01 << 16) + (fef << 24)) >>> 0;
            f01 = q0[i]; f5b = fm5b(f01); fef = fmef(f01);
            mds[1][i] = (fef + (fef << 8) + (f5b << 16) + (f01 << 24)) >>> 0;
            mds[3][i] = (f5b + (f01 << 8) + (fef << 16) + (f5b << 24)) >>> 0;
        }
        STEGHIDE_TF_MDS = mds;
    }

    function steghideTwofishByte(x, n) { return (x >>> (8 * n)) & 0xff; }
    function steghideTwofishRotl(x, n) { return ((x << n) | (x >>> (32 - n))) >>> 0; }
    function steghideTwofishRotr(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }

    function steghideTwofishH(x, key, kLen, q, mds) {
        var b0 = x & 0xff, b1 = (x >>> 8) & 0xff, b2 = (x >>> 16) & 0xff, b3 = x >>> 24;
        if (kLen === 4) {
            b0 = q[1][b0] ^ steghideTwofishByte(key[3], 0);
            b1 = q[0][b1] ^ steghideTwofishByte(key[3], 1);
            b2 = q[0][b2] ^ steghideTwofishByte(key[3], 2);
            b3 = q[1][b3] ^ steghideTwofishByte(key[3], 3);
        }
        if (kLen >= 3) {
            b0 = q[1][b0] ^ steghideTwofishByte(key[2], 0);
            b1 = q[1][b1] ^ steghideTwofishByte(key[2], 1);
            b2 = q[0][b2] ^ steghideTwofishByte(key[2], 2);
            b3 = q[0][b3] ^ steghideTwofishByte(key[2], 3);
        }
        if (kLen >= 2) {
            b0 = q[0][q[0][b0] ^ steghideTwofishByte(key[1], 0)] ^ steghideTwofishByte(key[0], 0);
            b1 = q[0][q[1][b1] ^ steghideTwofishByte(key[1], 1)] ^ steghideTwofishByte(key[0], 1);
            b2 = q[1][q[0][b2] ^ steghideTwofishByte(key[1], 2)] ^ steghideTwofishByte(key[0], 2);
            b3 = q[1][q[1][b3] ^ steghideTwofishByte(key[1], 3)] ^ steghideTwofishByte(key[0], 3);
        }
        return (mds[0][b0] ^ mds[1][b1] ^ mds[2][b2] ^ mds[3][b3]) >>> 0;
    }

    function steghideTwofishMdsRem(p0, p1) {
        for (var i = 0; i < 8; i++) {
            var t = p1 >>> 24;
            p1 = ((p1 << 8) | (p0 >>> 24)) >>> 0;
            p0 = (p0 << 8) >>> 0;
            var u = (t << 1) >>> 0;
            if (t & 0x80) u = (u ^ 0x14d) >>> 0;
            p1 = (p1 ^ t ^ (u << 16)) >>> 0;
            u = (u ^ (t >>> 1)) >>> 0;
            if (t & 1) u = (u ^ 0xa6) >>> 0;
            p1 = (p1 ^ (u << 24) ^ (u << 8)) >>> 0;
        }
        return p1 >>> 0;
    }

    function steghideTwofishSchedule(key) {
        steghideTwofishTables();
        var q = STEGHIDE_TF_QTABLES;
        var mds = STEGHIDE_TF_MDS;
        var kLen = key.length / 8;
        var inKey = new Uint32Array(8);
        for (var i = 0; i < key.length; i++) inKey[i >> 2] |= key[i] << (8 * (i & 3));
        var me = new Uint32Array(4), mo = new Uint32Array(4), sKey = new Uint32Array(4);
        for (i = 0; i < kLen; i++) {
            var a = inKey[i * 2] >>> 0;
            var b = inKey[i * 2 + 1] >>> 0;
            me[i] = a;
            mo[i] = b;
            sKey[kLen - i - 1] = steghideTwofishMdsRem(a, b);
        }

        var lKey = new Uint32Array(40);
        for (i = 0; i < 40; i += 2) {
            var ai = (0x01010101 * i) >>> 0;
            var bi = (ai + 0x01010101) >>> 0;
            ai = steghideTwofishH(ai, me, kLen, q, mds);
            bi = steghideTwofishRotl(steghideTwofishH(bi, mo, kLen, q, mds), 8);
            lKey[i] = (ai + bi) >>> 0;
            lKey[i + 1] = steghideTwofishRotl((ai + 2 * bi) >>> 0, 9);
        }

        var mk = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
        for (i = 0; i < 256; i++) {
            var v0, v1, v2, v3;
            if (kLen === 4) {
                v0 = q[0][q[0][q[1][q[1][i] ^ steghideTwofishByte(sKey[3], 0)] ^ steghideTwofishByte(sKey[2], 0)] ^ steghideTwofishByte(sKey[1], 0)] ^ steghideTwofishByte(sKey[0], 0);
                v1 = q[0][q[1][q[1][q[0][i] ^ steghideTwofishByte(sKey[3], 1)] ^ steghideTwofishByte(sKey[2], 1)] ^ steghideTwofishByte(sKey[1], 1)] ^ steghideTwofishByte(sKey[0], 1);
                v2 = q[1][q[0][q[0][q[0][i] ^ steghideTwofishByte(sKey[3], 2)] ^ steghideTwofishByte(sKey[2], 2)] ^ steghideTwofishByte(sKey[1], 2)] ^ steghideTwofishByte(sKey[0], 2);
                v3 = q[1][q[1][q[0][q[1][i] ^ steghideTwofishByte(sKey[3], 3)] ^ steghideTwofishByte(sKey[2], 3)] ^ steghideTwofishByte(sKey[1], 3)] ^ steghideTwofishByte(sKey[0], 3);
            } else if (kLen === 3) {
                v0 = q[0][q[0][q[1][i] ^ steghideTwofishByte(sKey[2], 0)] ^ steghideTwofishByte(sKey[1], 0)] ^ steghideTwofishByte(sKey[0], 0);
                v1 = q[0][q[1][q[1][i] ^ steghideTwofishByte(sKey[2], 1)] ^ steghideTwofishByte(sKey[1], 1)] ^ steghideTwofishByte(sKey[0], 1);
                v2 = q[1][q[0][q[0][i] ^ steghideTwofishByte(sKey[2], 2)] ^ steghideTwofishByte(sKey[1], 2)] ^ steghideTwofishByte(sKey[0], 2);
                v3 = q[1][q[1][q[0][i] ^ steghideTwofishByte(sKey[2], 3)] ^ steghideTwofishByte(sKey[1], 3)] ^ steghideTwofishByte(sKey[0], 3);
            } else {
                v0 = q[0][q[0][i] ^ steghideTwofishByte(sKey[1], 0)] ^ steghideTwofishByte(sKey[0], 0);
                v1 = q[0][q[1][i] ^ steghideTwofishByte(sKey[1], 1)] ^ steghideTwofishByte(sKey[0], 1);
                v2 = q[1][q[0][i] ^ steghideTwofishByte(sKey[1], 2)] ^ steghideTwofishByte(sKey[0], 2);
                v3 = q[1][q[1][i] ^ steghideTwofishByte(sKey[1], 3)] ^ steghideTwofishByte(sKey[0], 3);
            }
            mk[0][i] = mds[0][v0];
            mk[1][i] = mds[1][v1];
            mk[2][i] = mds[2][v2];
            mk[3][i] = mds[3][v3];
        }
        return {lKey: lKey, mk: mk};
    }

    function steghideTwofishG0(state, x) {
        return (state.mk[0][x & 255] ^ state.mk[1][(x >>> 8) & 255] ^
            state.mk[2][(x >>> 16) & 255] ^ state.mk[3][x >>> 24]) >>> 0;
    }

    function steghideTwofishG1(state, x) {
        return (state.mk[0][x >>> 24] ^ state.mk[1][x & 255] ^
            state.mk[2][(x >>> 8) & 255] ^ state.mk[3][(x >>> 16) & 255]) >>> 0;
    }

    function steghideTwofishWords(input) {
        var blk = new Uint32Array(4);
        for (var i = 0; i < 4; i++) {
            blk[i] = (input[i * 4] | (input[i * 4 + 1] << 8) |
                (input[i * 4 + 2] << 16) | (input[i * 4 + 3] << 24)) >>> 0;
        }
        return blk;
    }

    function steghideTwofishBytes(words) {
        var out = new Uint8Array(16);
        for (var i = 0; i < 4; i++) {
            for (var j = 0; j < 4; j++) out[i * 4 + j] = (words[i] >>> (8 * j)) & 0xff;
        }
        return out;
    }

    function steghideTwofishEncryptBlock(state, input) {
        var blk = steghideTwofishWords(input);
        var i, t0, t1, r;
        for (i = 0; i < 4; i++) blk[i] = (blk[i] ^ state.lKey[i]) >>> 0;
        for (r = 0; r < 8; r++) {
            t1 = steghideTwofishG1(state, blk[1]);
            t0 = steghideTwofishG0(state, blk[0]);
            blk[2] = steghideTwofishRotr((blk[2] ^ ((t0 + t1 + state.lKey[4 * r + 8]) >>> 0)) >>> 0, 1);
            blk[3] = (steghideTwofishRotl(blk[3], 1) ^ ((t0 + 2 * t1 + state.lKey[4 * r + 9]) >>> 0)) >>> 0;
            t1 = steghideTwofishG1(state, blk[3]);
            t0 = steghideTwofishG0(state, blk[2]);
            blk[0] = steghideTwofishRotr((blk[0] ^ ((t0 + t1 + state.lKey[4 * r + 10]) >>> 0)) >>> 0, 1);
            blk[1] = (steghideTwofishRotl(blk[1], 1) ^ ((t0 + 2 * t1 + state.lKey[4 * r + 11]) >>> 0)) >>> 0;
        }
        return steghideTwofishBytes([
            (blk[2] ^ state.lKey[4]) >>> 0, (blk[3] ^ state.lKey[5]) >>> 0,
            (blk[0] ^ state.lKey[6]) >>> 0, (blk[1] ^ state.lKey[7]) >>> 0
        ]);
    }

    function steghideTwofishDecryptBlock(state, input) {
        var blk = steghideTwofishWords(input);
        var i, t0, t1, r;
        for (i = 0; i < 4; i++) blk[i] = (blk[i] ^ state.lKey[4 + i]) >>> 0;
        for (r = 7; r >= 0; r--) {
            t1 = steghideTwofishG1(state, blk[1]);
            t0 = steghideTwofishG0(state, blk[0]);
            blk[2] = (steghideTwofishRotl(blk[2], 1) ^ ((t0 + t1 + state.lKey[4 * r + 10]) >>> 0)) >>> 0;
            blk[3] = steghideTwofishRotr((blk[3] ^ ((t0 + 2 * t1 + state.lKey[4 * r + 11]) >>> 0)) >>> 0, 1);
            t1 = steghideTwofishG1(state, blk[3]);
            t0 = steghideTwofishG0(state, blk[2]);
            blk[0] = (steghideTwofishRotl(blk[0], 1) ^ ((t0 + t1 + state.lKey[4 * r + 8]) >>> 0)) >>> 0;
            blk[1] = steghideTwofishRotr((blk[1] ^ ((t0 + 2 * t1 + state.lKey[4 * r + 9]) >>> 0)) >>> 0, 1);
        }
        return steghideTwofishBytes([
            (blk[2] ^ state.lKey[0]) >>> 0, (blk[3] ^ state.lKey[1]) >>> 0,
            (blk[0] ^ state.lKey[2]) >>> 0, (blk[1] ^ state.lKey[3]) >>> 0
        ]);
    }

    function steghideTwofishDecrypt(ciphertext, key, iv, mode) {
        var state = steghideTwofishSchedule(key);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 16,
            function (block) { return steghideTwofishEncryptBlock(state, block); },
            function (block) { return steghideTwofishDecryptBlock(state, block); });
    }

    /* --------------------------------------------------------- Blowfish
     * libmcrypt's Blowfish module reads and writes each 64-bit block as two
     * big-endian 32-bit words, while its key expansion runs on native words.
     * The JPHide helper above already has both halves: bfExpandKey builds the
     * schedule from key bytes, and bfEncryptWords/bfDecryptWords operate on
     * the word pair. steghide uses libmcrypt's 56-byte maximum key.
     */
    function steghideBlowfishDecrypt(ciphertext, key, iv, mode) {
        var expanded = bfExpandKey(key);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) {
                var words = bfEncryptWords(readBE32(block, 0), readBE32(block, 4), expanded);
                var out = new Uint8Array(8);
                writeBE32(out, 0, words[0]);
                writeBE32(out, 4, words[1]);
                return out;
            },
            function (block) {
                var words = bfDecryptWords(readBE32(block, 0), readBE32(block, 4), expanded);
                var out = new Uint8Array(8);
                writeBE32(out, 0, words[0]);
                writeBE32(out, 4, words[1]);
                return out;
            });
    }

    /* --------------------------------------------------------------- DES
     * The FIPS DES helper above is also what libmcrypt's des module uses. Add
     * the encryption direction for 3DES and the mode wrappers here; the mode
     * layer supplies CBC/CFB/OFB/CTR around these single-block functions.
     */
    function desEncryptBlock(block, keys) {
        var hi = readBE32(block, 0);
        var lo = readBE32(block, 4);
        var ip = permute64(hi, lo, DES_IP);
        var left = 0, right = 0;
        for (var i = 0; i < 32; i++) {
            left = (left << 1) | ip[i];
            right = (right << 1) | ip[32 + i];
        }
        for (var round = 0; round < 16; round++) {
            var next = (left ^ desF(right, keys[round])) >>> 0;
            left = right;
            right = next;
        }
        // DES preoutput is R16 || L16, which is right || left here.
        var fp = permute64(right, left, DES_FP);
        var out = new Uint8Array(8);
        for (var n = 0; n < 8; n++) {
            out[n] = 0;
            for (var b = 0; b < 8; b++) out[n] = (out[n] << 1) | fp[n * 8 + b];
        }
        return out;
    }

    function steghideDesDecrypt(ciphertext, key, iv, mode) {
        var keys = desSubkeys(key);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) { return desEncryptBlock(block, keys); },
            function (block) { return desDecryptBlock(block, keys); });
    }

    // libmcrypt's tripledes is EDE with the key split into three 8-byte parts:
    // encrypt E(k1), D(k2), E(k3); decrypt D(k3), E(k2), D(k1).
    function steghideTripleDesDecrypt(ciphertext, key, iv, mode) {
        var k1 = desSubkeys(key.subarray(0, 8));
        var k2 = desSubkeys(key.subarray(8, 16));
        var k3 = desSubkeys(key.subarray(16, 24));
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) {
                return desEncryptBlock(desDecryptBlock(desEncryptBlock(block, k1), k2), k3);
            },
            function (block) {
                return desDecryptBlock(desEncryptBlock(desDecryptBlock(block, k3), k2), k1);
            });
    }

    /* ------------------------------------------------------------ CAST-128
     * Port of libmcrypt 2.5.8's cast-128.c (Steve Reid's public-domain C
     * implementation). CAST reads and writes big-endian 32-bit words. Steve
     * Reid's key schedule uses S-boxes 5-8; the round functions use 1-4.
     */
    function castRotl(x, n) {
        n &= 31;
        return ((x << n) | (x >>> (32 - n))) >>> 0;
    }

    function castXor() {
        var value = 0;
        for (var i = 0; i < arguments.length; i++) value ^= arguments[i];
        return value >>> 0;
    }

    function castSchedule(rawkey) {
        var S5 = CF_CAST_S5, S6 = CF_CAST_S6, S7 = CF_CAST_S7, S8 = CF_CAST_S8;
        function ua(x) { return (x >>> 24) & 0xff; }
        function ub(x) { return (x >>> 16) & 0xff; }
        function uc(x) { return (x >>> 8) & 0xff; }
        function ud(x) { return x & 0xff; }
        var x = [0, 0, 0, 0], z = [0, 0, 0, 0], t = [0, 0, 0, 0];
        var xk = new Uint32Array(32);
        var i, j;
        for (i = 0; i < 4; i++) {
            x[i] = 0;
            for (j = 0; j < 4; j++) {
                if (i * 4 + j < rawkey.length) x[i] |= rawkey[i * 4 + j] << (24 - j * 8);
            }
            x[i] = x[i] >>> 0;
        }
        for (i = 0; i < 32; i += 4) {
            if ((i & 4) === 0) {
                t[0] = z[0] = castXor(x[0], S5[ub(x[3])], S6[ud(x[3])], S7[ua(x[3])], S8[uc(x[3])], S7[ua(x[2])]);
                t[1] = z[1] = castXor(x[2], S5[ua(z[0])], S6[uc(z[0])], S7[ub(z[0])], S8[ud(z[0])], S8[uc(x[2])]);
                t[2] = z[2] = castXor(x[3], S5[ud(z[1])], S6[uc(z[1])], S7[ub(z[1])], S8[ua(z[1])], S5[ub(x[2])]);
                t[3] = z[3] = castXor(x[1], S5[uc(z[2])], S6[ub(z[2])], S7[ud(z[2])], S8[ua(z[2])], S6[ud(x[2])]);
            } else {
                t[0] = x[0] = castXor(z[2], S5[ub(z[1])], S6[ud(z[1])], S7[ua(z[1])], S8[uc(z[1])], S7[ua(z[0])]);
                t[1] = x[1] = castXor(z[0], S5[ua(x[0])], S6[uc(x[0])], S7[ub(x[0])], S8[ud(x[0])], S8[uc(z[0])]);
                t[2] = x[2] = castXor(z[1], S5[ud(x[1])], S6[uc(x[1])], S7[ub(x[1])], S8[ua(x[1])], S5[ub(z[0])]);
                t[3] = x[3] = castXor(z[3], S5[uc(x[2])], S6[ub(x[2])], S7[ud(x[2])], S8[ua(x[2])], S6[ud(z[0])]);
            }
            if ((i & 12) === 0 || (i & 12) === 12) {
                xk[i] = castXor(S5[ua(t[2])], S6[ub(t[2])], S7[ud(t[1])], S8[uc(t[1])]);
                xk[i + 1] = castXor(S5[uc(t[2])], S6[ud(t[2])], S7[ub(t[1])], S8[ua(t[1])]);
                xk[i + 2] = castXor(S5[ua(t[3])], S6[ub(t[3])], S7[ud(t[0])], S8[uc(t[0])]);
                xk[i + 3] = castXor(S5[uc(t[3])], S6[ud(t[3])], S7[ub(t[0])], S8[ua(t[0])]);
            } else {
                xk[i] = castXor(S5[ud(t[0])], S6[uc(t[0])], S7[ua(t[3])], S8[ub(t[3])]);
                xk[i + 1] = castXor(S5[ub(t[0])], S6[ua(t[0])], S7[uc(t[3])], S8[ud(t[3])]);
                xk[i + 2] = castXor(S5[ud(t[1])], S6[uc(t[1])], S7[ua(t[2])], S8[ub(t[2])]);
                xk[i + 3] = castXor(S5[ub(t[1])], S6[ua(t[1])], S7[uc(t[2])], S8[ud(t[2])]);
            }
            if ((i & 12) === 0) {
                xk[i] = castXor(xk[i], S5[uc(z[0])]);
                xk[i + 1] = castXor(xk[i + 1], S6[uc(z[1])]);
                xk[i + 2] = castXor(xk[i + 2], S7[ub(z[2])]);
                xk[i + 3] = castXor(xk[i + 3], S8[ua(z[3])]);
            } else if ((i & 12) === 4) {
                xk[i] = castXor(xk[i], S5[ua(x[2])]);
                xk[i + 1] = castXor(xk[i + 1], S6[ub(x[3])]);
                xk[i + 2] = castXor(xk[i + 2], S7[ud(x[0])]);
                xk[i + 3] = castXor(xk[i + 3], S8[ud(x[1])]);
            } else if ((i & 12) === 8) {
                xk[i] = castXor(xk[i], S5[ub(z[2])]);
                xk[i + 1] = castXor(xk[i + 1], S6[ua(z[3])]);
                xk[i + 2] = castXor(xk[i + 2], S7[uc(z[0])]);
                xk[i + 3] = castXor(xk[i + 3], S8[uc(z[1])]);
            } else {
                xk[i] = castXor(xk[i], S5[ud(x[0])]);
                xk[i + 1] = castXor(xk[i + 1], S6[ud(x[1])]);
                xk[i + 2] = castXor(xk[i + 2], S7[ua(x[2])]);
                xk[i + 3] = castXor(xk[i + 3], S8[ub(x[3])]);
            }
            if (i >= 16) {
                xk[i] &= 31;
                xk[i + 1] &= 31;
                xk[i + 2] &= 31;
                xk[i + 3] &= 31;
            }
        }
        return {xk: xk, rounds: rawkey.length <= 10 ? 12 : 16};
    }

    function castF1(l, r, xk, i) {
        var t = castRotl((xk[i] + r) >>> 0, xk[i + 16]);
        var a = ((CF_CAST_S1[(t >>> 24) & 0xff] ^ CF_CAST_S2[(t >>> 16) & 0xff]) - CF_CAST_S3[(t >>> 8) & 0xff]) >>> 0;
        return (l ^ ((a + CF_CAST_S4[t & 0xff]) >>> 0)) >>> 0;
    }

    function castF2(l, r, xk, i) {
        var t = castRotl((xk[i] ^ r) >>> 0, xk[i + 16]);
        var a = ((CF_CAST_S1[(t >>> 24) & 0xff] - CF_CAST_S2[(t >>> 16) & 0xff]) + CF_CAST_S3[(t >>> 8) & 0xff]) >>> 0;
        return (l ^ (a ^ CF_CAST_S4[t & 0xff])) >>> 0;
    }

    function castF3(l, r, xk, i) {
        var t = castRotl((xk[i] - r) >>> 0, xk[i + 16]);
        var a = (((CF_CAST_S1[(t >>> 24) & 0xff] + CF_CAST_S2[(t >>> 16) & 0xff]) >>> 0) ^ CF_CAST_S3[(t >>> 8) & 0xff]) >>> 0;
        return (l ^ ((a - CF_CAST_S4[t & 0xff]) >>> 0)) >>> 0;
    }

    function castEncryptBlock(block, key) {
        var xk = key.xk;
        var l = readBE32(block, 0), r = readBE32(block, 4);
        l = castF1(l, r, xk, 0);
        r = castF2(r, l, xk, 1);
        l = castF3(l, r, xk, 2);
        r = castF1(r, l, xk, 3);
        l = castF2(l, r, xk, 4);
        r = castF3(r, l, xk, 5);
        l = castF1(l, r, xk, 6);
        r = castF2(r, l, xk, 7);
        l = castF3(l, r, xk, 8);
        r = castF1(r, l, xk, 9);
        l = castF2(l, r, xk, 10);
        r = castF3(r, l, xk, 11);
        if (key.rounds > 12) {
            l = castF1(l, r, xk, 12);
            r = castF2(r, l, xk, 13);
            l = castF3(l, r, xk, 14);
            r = castF1(r, l, xk, 15);
        }
        var out = new Uint8Array(8);
        writeBE32(out, 0, r);
        writeBE32(out, 4, l);
        return out;
    }

    function castDecryptBlock(block, key) {
        var xk = key.xk;
        var r = readBE32(block, 0), l = readBE32(block, 4);
        if (key.rounds > 12) {
            r = castF1(r, l, xk, 15);
            l = castF3(l, r, xk, 14);
            r = castF2(r, l, xk, 13);
            l = castF1(l, r, xk, 12);
        }
        r = castF3(r, l, xk, 11);
        l = castF2(l, r, xk, 10);
        r = castF1(r, l, xk, 9);
        l = castF3(l, r, xk, 8);
        r = castF2(r, l, xk, 7);
        l = castF1(l, r, xk, 6);
        r = castF3(r, l, xk, 5);
        l = castF2(l, r, xk, 4);
        r = castF1(r, l, xk, 3);
        l = castF3(l, r, xk, 2);
        r = castF2(r, l, xk, 1);
        l = castF1(l, r, xk, 0);
        var out = new Uint8Array(8);
        writeBE32(out, 0, l);
        writeBE32(out, 4, r);
        return out;
    }

    function steghideCast128Decrypt(ciphertext, key, iv, mode) {
        var schedule = castSchedule(key);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) { return castEncryptBlock(block, schedule); },
            function (block) { return castDecryptBlock(block, schedule); });
    }

    /* ---------------------------------------------------------------- RC2
     * Port of libmcrypt 2.5.8's rc2.c (public-domain RC2 reference). steghide
     * takes libmcrypt's 128-byte maximum key, which fills the 128-byte working
     * key directly; the effective-key-bits phase is stripped in libmcrypt.
     */
    function rc2Rotl16(x, n) {
        return ((x << n) | (x >>> (16 - n))) & 0xffff;
    }

    function rc2Rotr16(x, n) {
        return ((x >>> n) | (x << (16 - n))) & 0xffff;
    }

    function rc2Schedule(key) {
        var working = new Uint8Array(128);
        working.set(key);
        var j;
        for (j = key.length; j < 128; j++) {
            working[j] = CF_RC2_PERMUTE[(working[j - key.length] + working[j - 1]) & 0xff];
        }
        working[0] = CF_RC2_PERMUTE[working[0]];
        var xk = new Uint16Array(64);
        for (j = 0; j < 64; j++) xk[j] = working[2 * j] | (working[2 * j + 1] << 8);
        return xk;
    }

    function rc2EncryptBlock(block, xk) {
        var x0 = readLE16(block, 0), x1 = readLE16(block, 2);
        var x2 = readLE16(block, 4), x3 = readLE16(block, 6);
        for (var i = 0; i < 16; i++) {
            x0 = rc2Rotl16((x0 + (x1 & (~x3 & 0xffff)) + (x2 & x3) + xk[4 * i]) & 0xffff, 1);
            x1 = rc2Rotl16((x1 + (x2 & (~x0 & 0xffff)) + (x3 & x0) + xk[4 * i + 1]) & 0xffff, 2);
            x2 = rc2Rotl16((x2 + (x3 & (~x1 & 0xffff)) + (x0 & x1) + xk[4 * i + 2]) & 0xffff, 3);
            x3 = rc2Rotl16((x3 + (x0 & (~x2 & 0xffff)) + (x1 & x2) + xk[4 * i + 3]) & 0xffff, 5);
            if (i === 4 || i === 10) {
                x0 = (x0 + xk[x3 & 63]) & 0xffff;
                x1 = (x1 + xk[x0 & 63]) & 0xffff;
                x2 = (x2 + xk[x1 & 63]) & 0xffff;
                x3 = (x3 + xk[x2 & 63]) & 0xffff;
            }
        }
        var out = new Uint8Array(8);
        writeLE16(out, 0, x0);
        writeLE16(out, 2, x1);
        writeLE16(out, 4, x2);
        writeLE16(out, 6, x3);
        return out;
    }

    function rc2DecryptBlock(block, xk) {
        var x0 = readLE16(block, 0), x1 = readLE16(block, 2);
        var x2 = readLE16(block, 4), x3 = readLE16(block, 6);
        var i = 15;
        do {
            x3 = (rc2Rotr16(x3, 5) - ((x0 & (~x2 & 0xffff)) + (x1 & x2) + xk[4 * i + 3])) & 0xffff;
            x2 = (rc2Rotr16(x2, 3) - ((x3 & (~x1 & 0xffff)) + (x0 & x1) + xk[4 * i + 2])) & 0xffff;
            x1 = (rc2Rotr16(x1, 2) - ((x2 & (~x0 & 0xffff)) + (x3 & x0) + xk[4 * i + 1])) & 0xffff;
            x0 = (rc2Rotr16(x0, 1) - ((x1 & (~x3 & 0xffff)) + (x2 & x3) + xk[4 * i]) ) & 0xffff;
            if (i === 5 || i === 11) {
                x3 = (x3 - xk[x2 & 63]) & 0xffff;
                x2 = (x2 - xk[x1 & 63]) & 0xffff;
                x1 = (x1 - xk[x0 & 63]) & 0xffff;
                x0 = (x0 - xk[x3 & 63]) & 0xffff;
            }
        } while (i--);
        var out = new Uint8Array(8);
        writeLE16(out, 0, x0);
        writeLE16(out, 2, x1);
        writeLE16(out, 4, x2);
        writeLE16(out, 6, x3);
        return out;
    }

    function steghideRc2Decrypt(ciphertext, key, iv, mode) {
        var xk = rc2Schedule(key);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) { return rc2EncryptBlock(block, xk); },
            function (block) { return rc2DecryptBlock(block, xk); });
    }

    /* ------------------------------------------------------------- Arcfour
     * libmcrypt's arcfour module is a stream cipher with a 256-byte key and a
     * 1-byte block size. Its KSA and PRGA are the standard RC4 ones; the
     * steghide payload has no IV and no block padding in stream mode.
     */
    function steghideArcfourDecrypt(ciphertext, key) {
        var state = new Uint8Array(256);
        var i, j = 0, tmp;
        for (i = 0; i < 256; i++) state[i] = i;
        for (i = 0; i < 256; i++) {
            j = (j + state[i] + key[i % key.length]) & 0xff;
            tmp = state[i];
            state[i] = state[j];
            state[j] = tmp;
        }
        var out = new Uint8Array(ciphertext.length);
        i = 0;
        j = 0;
        for (var n = 0; n < ciphertext.length; n++) {
            i = (i + 1) & 0xff;
            j = (j + state[i]) & 0xff;
            tmp = state[i];
            state[i] = state[j];
            state[j] = tmp;
            out[n] = ciphertext[n] ^ state[(state[i] + state[j]) & 0xff];
        }
        return out;
    }

    /* -------------------------------------------------------- Tier 3 ciphers
     * Ports of libmcrypt 2.5.8's remaining algorithms. Every block cipher uses
     * the shared steghideBlockModeDecrypt mode layer; WAKE and Enigma are
     * stream ciphers and consume the exact payload bytes. Key and block word
     * order follows libmcrypt's native-word reads plus the byteswap it applies
     * on little-endian hosts, which makes some modules little-endian and some
     * big-endian at the byte level.
     */

    /* xTEA: 16-byte key, 8-byte block, 32 rounds with delta 0x9e3779b9.
     * libmcrypt byte-swaps both block words and key words on little-endian
     * hosts, so the byte-level representation is big-endian throughout.
     */
    function steghideXteaDecrypt(ciphertext, key, iv, mode) {
        var k = new Uint32Array(4);
        for (var i = 0; i < 4; i++) k[i] = readBE32(key, i * 4);
        var delta = 0x9e3779b9;
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) {
                var y = readBE32(block, 0), z = readBE32(block, 4), sum = 0;
                for (var r = 0; r < 32; r++) {
                    y = (y + ((((z << 4) ^ (z >>> 5)) + z) ^ (sum + k[sum & 3]))) >>> 0;
                    sum = (sum + delta) >>> 0;
                    z = (z + ((((y << 4) ^ (y >>> 5)) + y) ^ (sum + k[(sum >>> 11) & 3]))) >>> 0;
                }
                var out = new Uint8Array(8);
                writeBE32(out, 0, y);
                writeBE32(out, 4, z);
                return out;
            },
            function (block) {
                var y = readBE32(block, 0), z = readBE32(block, 4);
                var sum = (delta * 32) >>> 0;
                for (var r = 0; r < 32; r++) {
                    z = (z - ((((y << 4) ^ (y >>> 5)) + y) ^ (sum + k[(sum >>> 11) & 3]))) >>> 0;
                    sum = (sum - delta) >>> 0;
                    y = (y - ((((z << 4) ^ (z >>> 5)) + z) ^ (sum + k[sum & 3]))) >>> 0;
                }
                var out = new Uint8Array(8);
                writeBE32(out, 0, y);
                writeBE32(out, 4, z);
                return out;
            });
    }

    /* GOST 28147-89: 32-byte key, 8-byte block, 32 rounds. libmcrypt reads the
     * key as native little-endian words and the block as big-endian words. The
     * S-boxes are the Schneier Applied Cryptography set libmcrypt ships.
     */
    var STEGHIDE_GOST_TABLES = null;
    function steghideGostTables() {
        if (STEGHIDE_GOST_TABLES) return STEGHIDE_GOST_TABLES;
        var k1 = [1, 15, 13, 0, 5, 7, 10, 4, 9, 2, 3, 14, 6, 11, 8, 2];
        var k2 = [13, 11, 4, 1, 3, 15, 5, 9, 0, 10, 14, 7, 6, 8, 2, 12];
        var k3 = [4, 11, 10, 0, 7, 2, 1, 13, 3, 6, 8, 5, 9, 12, 15, 14];
        var k4 = [6, 12, 7, 1, 5, 15, 13, 8, 4, 10, 9, 14, 0, 3, 11, 2];
        var k5 = [7, 13, 10, 1, 0, 8, 9, 15, 14, 4, 6, 12, 11, 2, 5, 3];
        var k6 = [5, 8, 1, 13, 10, 3, 4, 2, 14, 15, 12, 7, 6, 0, 9, 11];
        var k7 = [14, 11, 4, 12, 6, 13, 15, 10, 2, 3, 8, 1, 0, 7, 5, 9];
        var k8 = [4, 10, 9, 2, 13, 8, 0, 14, 6, 11, 1, 12, 7, 15, 5, 3];
        var k87 = new Uint8Array(256), k65 = new Uint8Array(256);
        var k43 = new Uint8Array(256), k21 = new Uint8Array(256);
        for (var i = 0; i < 256; i++) {
            k87[i] = (k8[i >> 4] << 4) | k7[i & 15];
            k65[i] = (k6[i >> 4] << 4) | k5[i & 15];
            k43[i] = (k4[i >> 4] << 4) | k3[i & 15];
            k21[i] = (k2[i >> 4] << 4) | k1[i & 15];
        }
        STEGHIDE_GOST_TABLES = [k87, k65, k43, k21];
        return STEGHIDE_GOST_TABLES;
    }

    function steghideGostDecrypt(ciphertext, key, iv, mode) {
        var tables = steghideGostTables();
        var k87 = tables[0], k65 = tables[1], k43 = tables[2], k21 = tables[3];
        var kw = new Uint32Array(8);
        for (var i = 0; i < 8; i++) kw[i] = readLE32(key, i * 4);
        function gostF(x) {
            x = ((k87[(x >>> 24) & 255] << 24) | (k65[(x >>> 16) & 255] << 16) |
                (k43[(x >>> 8) & 255] << 8) | k21[x & 255]) >>> 0;
            return ((x << 11) | (x >>> 21)) >>> 0;
        }
        function cryptBlock(block, order) {
            var n1 = readBE32(block, 0), n2 = readBE32(block, 4);
            for (var r = 0; r < 32; r++) {
                if ((r & 1) === 0) n2 = (n2 ^ gostF((n1 + kw[order[r]]) >>> 0)) >>> 0;
                else n1 = (n1 ^ gostF((n2 + kw[order[r]]) >>> 0)) >>> 0;
            }
            var out = new Uint8Array(8);
            writeBE32(out, 0, n2);
            writeBE32(out, 4, n1);
            return out;
        }
        var encryptOrder = new Uint8Array(32);
        var decryptOrder = new Uint8Array(32);
        for (i = 0; i < 32; i++) {
            encryptOrder[i] = i < 24 ? i & 7 : 31 - i;
            decryptOrder[i] = i < 8 ? i : (i < 16 ? 15 - i : (i < 24 ? 23 - i : 31 - i));
        }
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) { return cryptBlock(block, encryptOrder); },
            function (block) { return cryptBlock(block, decryptOrder); });
    }

    /* CAST-256: 32-byte key, 16-byte block, 48 rounds (six forward and six
     * inverse quad-rounds). libmcrypt keeps key and block words little-endian.
     */
    function cast256F1(x, yi, xi, kr, km) {
        var t = castRotl((km + x[xi]) >>> 0, kr);
        var u = CF_CAST256_SBOX[0][(t >>> 24) & 255] ^ CF_CAST256_SBOX[1][(t >>> 16) & 255];
        u = (u - CF_CAST256_SBOX[2][(t >>> 8) & 255]) >>> 0;
        u = (u + CF_CAST256_SBOX[3][t & 255]) >>> 0;
        x[yi] = (x[yi] ^ u) >>> 0;
    }
    function cast256F2(x, yi, xi, kr, km) {
        var t = castRotl((km ^ x[xi]) >>> 0, kr);
        var u = CF_CAST256_SBOX[0][(t >>> 24) & 255];
        u = (u - CF_CAST256_SBOX[1][(t >>> 16) & 255]) >>> 0;
        u = (u + CF_CAST256_SBOX[2][(t >>> 8) & 255]) >>> 0;
        u = (u ^ CF_CAST256_SBOX[3][t & 255]) >>> 0;
        x[yi] = (x[yi] ^ u) >>> 0;
    }
    function cast256F3(x, yi, xi, kr, km) {
        var t = castRotl((km - x[xi]) >>> 0, kr);
        var u = CF_CAST256_SBOX[0][(t >>> 24) & 255];
        u = (u + CF_CAST256_SBOX[1][(t >>> 16) & 255]) >>> 0;
        u = (u ^ CF_CAST256_SBOX[2][(t >>> 8) & 255]) >>> 0;
        u = (u - CF_CAST256_SBOX[3][t & 255]) >>> 0;
        x[yi] = (x[yi] ^ u) >>> 0;
    }
    function cast256FRound(x, k, n) {
        cast256F1(x, 2, 3, k[n], k[n + 4]);
        cast256F2(x, 1, 2, k[n + 1], k[n + 5]);
        cast256F3(x, 0, 1, k[n + 2], k[n + 6]);
        cast256F1(x, 3, 0, k[n + 3], k[n + 7]);
    }
    function cast256IRound(x, k, n) {
        cast256F1(x, 3, 0, k[n + 3], k[n + 7]);
        cast256F3(x, 0, 1, k[n + 2], k[n + 6]);
        cast256F2(x, 1, 2, k[n + 1], k[n + 5]);
        cast256F1(x, 2, 3, k[n], k[n + 4]);
    }
    function steghideCast256Schedule(key) {
        var lk = new Uint32Array(8);
        for (var i = 0; i < 8; i++) lk[i] = readLE32(key, i * 4);
        var lKey = new Uint32Array(96);
        var tm = new Uint32Array(8), tr = new Uint32Array(8);
        var cm = 0x5a827999, cr = 19;
        for (i = 0; i < 96; i += 8) {
            for (var pass = 0; pass < 2; pass++) {
                for (var j = 0; j < 8; j++) {
                    tm[j] = cm;
                    cm = (cm + 0x6ed9eba1) >>> 0;
                    tr[j] = cr;
                    cr += 17;
                }
                // k_rnd: seven new values feed the next, then the last two.
                cast256F1(lk, 6, 7, tr[0], tm[0]);
                cast256F2(lk, 5, 6, tr[1], tm[1]);
                cast256F3(lk, 4, 5, tr[2], tm[2]);
                cast256F1(lk, 3, 4, tr[3], tm[3]);
                cast256F2(lk, 2, 3, tr[4], tm[4]);
                cast256F3(lk, 1, 2, tr[5], tm[5]);
                cast256F1(lk, 0, 1, tr[6], tm[6]);
                cast256F2(lk, 7, 0, tr[7], tm[7]);
            }
            lKey[i] = lk[0];
            lKey[i + 1] = lk[2];
            lKey[i + 2] = lk[4];
            lKey[i + 3] = lk[6];
            lKey[i + 4] = lk[7];
            lKey[i + 5] = lk[5];
            lKey[i + 6] = lk[3];
            lKey[i + 7] = lk[1];
        }
        return lKey;
    }
    function steghideCast256Decrypt(ciphertext, key, iv, mode) {
        var k = steghideCast256Schedule(key);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 16,
            function (block) {
                var x = [readLE32(block, 0), readLE32(block, 4), readLE32(block, 8), readLE32(block, 12)];
                for (var n = 0; n < 48; n += 8) cast256FRound(x, k, n);
                for (n = 48; n < 96; n += 8) cast256IRound(x, k, n);
                var out = new Uint8Array(16);
                for (var i = 0; i < 4; i++) writeLE32(out, i * 4, x[i]);
                return out;
            },
            function (block) {
                var x = [readLE32(block, 0), readLE32(block, 4), readLE32(block, 8), readLE32(block, 12)];
                for (var n = 88; n >= 48; n -= 8) cast256FRound(x, k, n);
                for (n = 40; n >= 0; n -= 8) cast256IRound(x, k, n);
                var out = new Uint8Array(16);
                for (var i = 0; i < 4; i++) writeLE32(out, i * 4, x[i]);
                return out;
            });
    }

    /* LOKI97: 32-byte key, 16-byte block, 16 rounds. Its S-boxes are generated
     * from GF(2^13) and GF(2^11) arithmetic exactly as libmcrypt's init_tables
     * does, and its key schedule works on little-endian word pairs.
     */
    var STEGHIDE_LOKI_TABLES = null;
    function steghideLokiTables() {
        if (STEGHIDE_LOKI_TABLES) return STEGHIDE_LOKI_TABLES;
        function ffMult(a, b, tpow, mpol) {
            var r = 0, s = 0, m = 1 << tpow;
            while (b) {
                if (b & 1) s ^= a;
                b >>>= 1;
                a = (a << 1) >>> 0;
                if (a & m) a = (a ^ mpol) >>> 0;
            }
            return s >>> 0;
        }
        var sb1 = new Uint8Array(1 << 13), sb2 = new Uint8Array(1 << 11);
        var i, j, v;
        for (i = 0; i < (1 << 13); i++) {
            j = i ^ ((1 << 13) - 1);
            v = ffMult(j, j, 13, 0x2911);
            sb1[i] = ffMult(v, j, 13, 0x2911) & 0xff;
        }
        for (i = 0; i < (1 << 11); i++) {
            j = i ^ ((1 << 11) - 1);
            v = ffMult(j, j, 11, 0x0aa7);
            sb2[i] = ffMult(v, j, 11, 0x0aa7) & 0xff;
        }
        var prm = new Uint32Array(512);
        for (i = 0; i < 256; i++) {
            prm[i * 2] = (((i & 1) << 7) | ((i & 2) << 14) | ((i & 4) << 21) | ((i & 8) << 28)) >>> 0;
            prm[i * 2 + 1] = (((i & 16) << 3) | ((i & 32) << 10) | ((i & 64) << 17) | ((i & 128) << 24)) >>> 0;
        }
        STEGHIDE_LOKI_TABLES = {sb1: sb1, sb2: sb2, prm: prm};
        return STEGHIDE_LOKI_TABLES;
    }
    function lokiAddEq(x, xo, y, yo) {
        var s = (x[xo] + y[yo]) >>> 0;
        x[xo + 1] = (x[xo + 1] + y[yo + 1] + (s < y[yo] ? 1 : 0)) >>> 0;
        x[xo] = s;
    }
    function lokiSubEq(x, xo, y, yo) {
        var old = x[xo];
        var s = (old - y[yo]) >>> 0;
        x[xo + 1] = (x[xo + 1] - y[yo + 1] - (s > old ? 1 : 0)) >>> 0;
        x[xo] = s;
    }
    function steghideLokiF(res, ro, inp, io, key, ko, tables) {
        var sb1 = tables.sb1, sb2 = tables.sb2, prm = tables.prm;
        var tt0 = ((inp[io] & ~key[ko]) | (inp[io + 1] & key[ko])) >>> 0;
        var tt1 = ((inp[io + 1] & ~key[ko]) | (inp[io] & key[ko])) >>> 0;
        var i = sb1[((tt1 >>> 24) | (tt0 << 8)) & 0x1fff];
        var p0 = prm[i * 2] >>> 7, p1 = prm[i * 2 + 1] >>> 7;
        i = sb2[(tt1 >>> 16) & 0x7ff];
        p0 |= prm[i * 2] >>> 6;
        p1 |= prm[i * 2 + 1] >>> 6;
        i = sb1[(tt1 >>> 8) & 0x1fff];
        p0 |= prm[i * 2] >>> 5;
        p1 |= prm[i * 2 + 1] >>> 5;
        i = sb2[tt1 & 0x7ff];
        p0 |= prm[i * 2] >>> 4;
        p1 |= prm[i * 2 + 1] >>> 4;
        i = sb2[((tt0 >>> 24) | (tt1 << 8)) & 0x7ff];
        p0 |= prm[i * 2] >>> 3;
        p1 |= prm[i * 2 + 1] >>> 3;
        i = sb1[(tt0 >>> 16) & 0x1fff];
        p0 |= prm[i * 2] >>> 2;
        p1 |= prm[i * 2 + 1] >>> 2;
        i = sb2[(tt0 >>> 8) & 0x7ff];
        p0 |= prm[i * 2] >>> 1;
        p1 |= prm[i * 2 + 1] >>> 1;
        i = sb1[tt0 & 0x1fff];
        p0 |= prm[i * 2];
        p1 |= prm[i * 2 + 1];
        var k1 = key[ko + 1];
        res[ro] = (res[ro] ^ (
            sb1[(p0 & 0xff) | ((k1 << 8) & 0x1f00)] |
            (sb1[((p0 >>> 8) & 0xff) | ((k1 << 3) & 0x1f00)] << 8) |
            (sb2[((p0 >>> 16) & 0xff) | ((k1 >>> 2) & 0x700)] << 16) |
            (sb2[((p0 >>> 24) & 0xff) | ((k1 >>> 5) & 0x700)] << 24))) >>> 0;
        res[ro + 1] = (res[ro + 1] ^ (
            sb1[(p1 & 0xff) | ((k1 >>> 8) & 0x1f00)] |
            (sb1[((p1 >>> 8) & 0xff) | ((k1 >>> 13) & 0x1f00)] << 8) |
            (sb2[((p1 >>> 16) & 0xff) | ((k1 >>> 18) & 0x700)] << 16) |
            (sb2[((p1 >>> 24) & 0xff) | ((k1 >>> 21) & 0x700)] << 24))) >>> 0;
    }
    function steghideLokiSchedule(key, tables) {
        var inKey = new Uint32Array(8);
        for (var i = 0; i < 8; i++) inKey[i] = readLE32(key, i * 4);
        var k4 = [inKey[1], inKey[0]], k3 = [inKey[3], inKey[2]];
        var k2 = [inKey[5], inKey[4]], k1 = [inKey[7], inKey[6]];
        var del = [0x7f4a7c15, 0x9e3779b9];
        var delta = [0x7f4a7c15, 0x9e3779b9];
        var lKey = new Uint32Array(96);
        for (i = 0; i < 48; i++) {
            var tt = [k1[0], k1[1]];
            lokiAddEq(tt, 0, k3, 0);
            lokiAddEq(tt, 0, del, 0);
            lokiAddEq(del, 0, delta, 0);
            var sk = [k4[0], k4[1]];
            k4 = [k3[0], k3[1]];
            k3 = [k2[0], k2[1]];
            k2 = [k1[0], k1[1]];
            k1 = sk;
            steghideLokiF(k1, 0, tt, 0, k3, 0, tables);
            lKey[i * 2] = k1[0];
            lKey[i * 2 + 1] = k1[1];
        }
        return lKey;
    }
    function lokiR(blk, lo, ro, k, ki, tables) {
        lokiAddEq(blk, lo, k, ki);
        steghideLokiF(blk, ro, blk, lo, k, ki + 2, tables);
        lokiAddEq(blk, lo, k, ki + 4);
    }
    function lokiIR(blk, lo, ro, k, ki, tables) {
        lokiSubEq(blk, lo, k, ki + 4);
        steghideLokiF(blk, ro, blk, lo, k, ki + 2, tables);
        lokiSubEq(blk, lo, k, ki);
    }
    function steghideLoki97Decrypt(ciphertext, key, iv, mode) {
        var tables = steghideLokiTables();
        var k = steghideLokiSchedule(key, tables);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 16,
            function (block) {
                var blk = [readLE32(block, 12), readLE32(block, 8), readLE32(block, 4), readLE32(block, 0)];
                for (var n = 0; n < 96; n += 6) {
                    if ((n / 6) % 2 === 0) lokiR(blk, 0, 2, k, n, tables);
                    else lokiR(blk, 2, 0, k, n, tables);
                }
                var out = new Uint8Array(16);
                writeLE32(out, 0, blk[1]);
                writeLE32(out, 4, blk[0]);
                writeLE32(out, 8, blk[3]);
                writeLE32(out, 12, blk[2]);
                return out;
            },
            function (block) {
                var blk = [readLE32(block, 12), readLE32(block, 8), readLE32(block, 4), readLE32(block, 0)];
                for (var n = 90; n >= 0; n -= 6) {
                    if (((90 - n) / 6) % 2 === 0) lokiIR(blk, 0, 2, k, n, tables);
                    else lokiIR(blk, 2, 0, k, n, tables);
                }
                var out = new Uint8Array(16);
                writeLE32(out, 0, blk[1]);
                writeLE32(out, 4, blk[0]);
                writeLE32(out, 8, blk[3]);
                writeLE32(out, 12, blk[2]);
                return out;
            });
    }

    /* SAFER+: 32-byte key, 16-byte block, 16 rounds. libmcrypt's key schedule
     * builds 32-byte round keys from a byte-rotated working key, and the block
     * is processed with its four 32-bit groups reversed.
     */
    function steghideSaferPlusSchedule(key) {
        var keyBytes = key.length;
        var words = keyBytes >> 2;
        var wlk = new Uint8Array(36);
        var i, j;
        for (i = 0; i < words; i++) {
            var at = (words - 1 - i) * 4;
            wlk[i * 4] = key[at];
            wlk[i * 4 + 1] = key[at + 1];
            wlk[i * 4 + 2] = key[at + 2];
            wlk[i * 4 + 3] = key[at + 3];
        }
        var lKey = new Uint8Array(33 * 16);
        wlk[keyBytes] = 0;
        for (i = 0; i < keyBytes; i++) {
            wlk[keyBytes] ^= wlk[i];
            lKey[i] = wlk[i];
        }
        for (i = 0; i < keyBytes; i++) {
            for (j = 0; j <= keyBytes; j++) {
                var by = wlk[j];
                wlk[j] = ((by << 3) | (by >>> 5)) & 0xff;
            }
            var kk = 17 * i + 35;
            var ll = 16 * i + 16;
            var m = i + 1;
            for (j = 0; j < 16; j++) {
                var add = i < 16
                    ? CF_SAFER_EXP[CF_SAFER_EXP[(kk + j) & 255]]
                    : CF_SAFER_EXP[(kk + j) & 255];
                lKey[ll + j] = (wlk[m] + add) & 0xff;
                m = (m === keyBytes ? 0 : m + 1);
            }
        }
        return lKey;
    }
    function steghideSaferPlusRound(x, k, ko) {
        var EXP = CF_SAFER_EXP, LOG = CF_SAFER_LOG;
        x[0] = EXP[x[0] ^ k[ko]] + k[ko + 16];
        x[1] = LOG[x[1] + k[ko + 1]] ^ k[ko + 17];
        x[2] = LOG[x[2] + k[ko + 2]] ^ k[ko + 18];
        x[3] = EXP[x[3] ^ k[ko + 3]] + k[ko + 19];
        x[4] = EXP[x[4] ^ k[ko + 4]] + k[ko + 20];
        x[5] = LOG[x[5] + k[ko + 5]] ^ k[ko + 21];
        x[6] = LOG[x[6] + k[ko + 6]] ^ k[ko + 22];
        x[7] = EXP[x[7] ^ k[ko + 7]] + k[ko + 23];
        x[8] = EXP[x[8] ^ k[ko + 8]] + k[ko + 24];
        x[9] = LOG[x[9] + k[ko + 9]] ^ k[ko + 25];
        x[10] = LOG[x[10] + k[ko + 10]] ^ k[ko + 26];
        x[11] = EXP[x[11] ^ k[ko + 11]] + k[ko + 27];
        x[12] = EXP[x[12] ^ k[ko + 12]] + k[ko + 28];
        x[13] = LOG[x[13] + k[ko + 13]] ^ k[ko + 29];
        x[14] = LOG[x[14] + k[ko + 14]] ^ k[ko + 30];
        x[15] = EXP[x[15] ^ k[ko + 15]] + k[ko + 31];
        x[1] += x[0]; x[0] += x[1]; x[3] += x[2]; x[2] += x[3];
        x[5] += x[4]; x[4] += x[5]; x[7] += x[6]; x[6] += x[7];
        x[9] += x[8]; x[8] += x[9]; x[11] += x[10]; x[10] += x[11];
        x[13] += x[12]; x[12] += x[13]; x[15] += x[14]; x[14] += x[15];
        x[7] += x[0]; x[0] += x[7]; x[1] += x[2]; x[2] += x[1];
        x[3] += x[4]; x[4] += x[3]; x[5] += x[6]; x[6] += x[5];
        x[11] += x[8]; x[8] += x[11]; x[9] += x[10]; x[10] += x[9];
        x[15] += x[12]; x[12] += x[15]; x[13] += x[14]; x[14] += x[13];
        x[3] += x[0]; x[0] += x[3]; x[15] += x[2]; x[2] += x[15];
        x[7] += x[4]; x[4] += x[7]; x[1] += x[6]; x[6] += x[1];
        x[5] += x[8]; x[8] += x[5]; x[13] += x[10]; x[10] += x[13];
        x[11] += x[12]; x[12] += x[11]; x[9] += x[14]; x[14] += x[9];
        x[13] += x[0]; x[0] += x[13]; x[5] += x[2]; x[2] += x[5];
        x[9] += x[4]; x[4] += x[9]; x[11] += x[6]; x[6] += x[11];
        x[15] += x[8]; x[8] += x[15]; x[1] += x[10]; x[10] += x[1];
        x[3] += x[12]; x[12] += x[3]; x[7] += x[14]; x[14] += x[7];
        var t = x[0];
        x[0] = x[14]; x[14] = x[12]; x[12] = x[10]; x[10] = x[2];
        x[2] = x[8]; x[8] = x[4]; x[4] = t;
        t = x[1];
        x[1] = x[7]; x[7] = x[11]; x[11] = x[5]; x[5] = x[13]; x[13] = t;
        t = x[15];
        x[15] = x[3]; x[3] = t;
    }
    function steghideSaferPlusInverseRound(x, k, ko) {
        var EXP = CF_SAFER_EXP, LOG = CF_SAFER_LOG;
        var t = x[3];
        x[3] = x[15]; x[15] = t;
        t = x[13];
        x[13] = x[5]; x[5] = x[11]; x[11] = x[7]; x[7] = x[1]; x[1] = t;
        t = x[4];
        x[4] = x[8]; x[8] = x[2]; x[2] = x[10]; x[10] = x[12]; x[12] = x[14]; x[14] = x[0]; x[0] = t;
        x[14] -= x[7]; x[7] -= x[14]; x[12] -= x[3]; x[3] -= x[12];
        x[10] -= x[1]; x[1] -= x[10]; x[8] -= x[15]; x[15] -= x[8];
        x[6] -= x[11]; x[11] -= x[6]; x[4] -= x[9]; x[9] -= x[4];
        x[2] -= x[5]; x[5] -= x[2]; x[0] -= x[13]; x[13] -= x[0];
        x[14] -= x[9]; x[9] -= x[14]; x[12] -= x[11]; x[11] -= x[12];
        x[10] -= x[13]; x[13] -= x[10]; x[8] -= x[5]; x[5] -= x[8];
        x[6] -= x[1]; x[1] -= x[6]; x[4] -= x[7]; x[7] -= x[4];
        x[2] -= x[15]; x[15] -= x[2]; x[0] -= x[3]; x[3] -= x[0];
        x[14] -= x[13]; x[13] -= x[14]; x[12] -= x[15]; x[15] -= x[12];
        x[10] -= x[9]; x[9] -= x[10]; x[8] -= x[11]; x[11] -= x[8];
        x[6] -= x[5]; x[5] -= x[6]; x[4] -= x[3]; x[3] -= x[4];
        x[2] -= x[1]; x[1] -= x[2]; x[0] -= x[7]; x[7] -= x[0];
        x[14] -= x[15]; x[15] -= x[14]; x[12] -= x[13]; x[13] -= x[12];
        x[10] -= x[11]; x[11] -= x[10]; x[8] -= x[9]; x[9] -= x[8];
        x[6] -= x[7]; x[7] -= x[6]; x[4] -= x[5]; x[5] -= x[4];
        x[2] -= x[3]; x[3] -= x[2]; x[0] -= x[1]; x[1] -= x[0];
        x[0] = LOG[x[0] - k[ko + 16] + 256] ^ k[ko];
        x[1] = EXP[x[1] ^ k[ko + 17]] - k[ko + 1];
        x[2] = EXP[x[2] ^ k[ko + 18]] - k[ko + 2];
        x[3] = LOG[x[3] - k[ko + 19] + 256] ^ k[ko + 3];
        x[4] = LOG[x[4] - k[ko + 20] + 256] ^ k[ko + 4];
        x[5] = EXP[x[5] ^ k[ko + 21]] - k[ko + 5];
        x[6] = EXP[x[6] ^ k[ko + 22]] - k[ko + 6];
        x[7] = LOG[x[7] - k[ko + 23] + 256] ^ k[ko + 7];
        x[8] = LOG[x[8] - k[ko + 24] + 256] ^ k[ko + 8];
        x[9] = EXP[x[9] ^ k[ko + 25]] - k[ko + 9];
        x[10] = EXP[x[10] ^ k[ko + 26]] - k[ko + 10];
        x[11] = LOG[x[11] - k[ko + 27] + 256] ^ k[ko + 11];
        x[12] = LOG[x[12] - k[ko + 28] + 256] ^ k[ko + 12];
        x[13] = EXP[x[13] ^ k[ko + 29]] - k[ko + 13];
        x[14] = EXP[x[14] ^ k[ko + 30]] - k[ko + 14];
        x[15] = LOG[x[15] - k[ko + 31] + 256] ^ k[ko + 15];
    }
    function steghideSaferPlusBlock(lKey, keyBytes, block, decrypt) {
        var x = new Uint8Array(16);
        for (var g = 0; g < 4; g++) x.set(block.subarray((3 - g) * 4, (3 - g) * 4 + 4), g * 4);
        var rounds = 8 + (keyBytes > 16 ? 4 : 0) + (keyBytes > 24 ? 4 : 0);
        var ko = 16 * keyBytes;
        var r;
        if (decrypt) {
            x[0] ^= lKey[ko]; x[1] -= lKey[ko + 1]; x[2] -= lKey[ko + 2]; x[3] ^= lKey[ko + 3];
            x[4] ^= lKey[ko + 4]; x[5] -= lKey[ko + 5]; x[6] -= lKey[ko + 6]; x[7] ^= lKey[ko + 7];
            x[8] ^= lKey[ko + 8]; x[9] -= lKey[ko + 9]; x[10] -= lKey[ko + 10]; x[11] ^= lKey[ko + 11];
            x[12] ^= lKey[ko + 12]; x[13] -= lKey[ko + 13]; x[14] -= lKey[ko + 14]; x[15] ^= lKey[ko + 15];
            for (r = rounds - 1; r >= 0; r--) steghideSaferPlusInverseRound(x, lKey, r * 32);
        } else {
            for (r = 0; r < rounds; r++) steghideSaferPlusRound(x, lKey, r * 32);
            x[0] ^= lKey[ko]; x[1] += lKey[ko + 1]; x[2] += lKey[ko + 2]; x[3] ^= lKey[ko + 3];
            x[4] ^= lKey[ko + 4]; x[5] += lKey[ko + 5]; x[6] += lKey[ko + 6]; x[7] ^= lKey[ko + 7];
            x[8] ^= lKey[ko + 8]; x[9] += lKey[ko + 9]; x[10] += lKey[ko + 10]; x[11] ^= lKey[ko + 11];
            x[12] ^= lKey[ko + 12]; x[13] += lKey[ko + 13]; x[14] += lKey[ko + 14]; x[15] ^= lKey[ko + 15];
        }
        var out = new Uint8Array(16);
        for (g = 0; g < 4; g++) out.set(x.subarray(g * 4, g * 4 + 4), (3 - g) * 4);
        return out;
    }
    function steghideSaferPlusDecrypt(ciphertext, key, iv, mode) {
        var lKey = steghideSaferPlusSchedule(key);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 16,
            function (block) { return steghideSaferPlusBlock(lKey, key.length, block, false); },
            function (block) { return steghideSaferPlusBlock(lKey, key.length, block, true); });
    }

    /* Serpent: 32-byte key, 16-byte block, 32 rounds. The S-boxes are the
     * boolean forms from Gladman's implementation; the linear transform and
     * key schedule follow libmcrypt exactly.
     */
    function serpentSb0(a, b, c, d) {
        var t1 = a ^ d, t2 = a & d, t3 = c ^ t1, t6 = b & t1, t4 = b ^ t3, t10 = ~t3;
        var h = t2 ^ t4, t7 = a ^ t6, t14 = ~t7, t8 = c | t7, t11 = t3 ^ t7;
        var g = t4 ^ t8, t12 = h & t11, f = t10 ^ t12, e = t12 ^ t14;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentIb0(a, b, c, d) {
        var t1 = ~a, t2 = a ^ b, t3 = t1 | t2, t4 = d ^ t3, t7 = d & t2, t5 = c ^ t4, t8 = t1 ^ t7;
        var g = t2 ^ t5, t11 = a & t4, t9 = g & t8, t14 = t5 ^ t8, f = t4 ^ t9, t12 = t5 | f;
        var h = t11 ^ t12, e = h ^ t14;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentSb1(a, b, c, d) {
        var t1 = ~a, t2 = b ^ t1, t3 = a | t2, t4 = d | t2, t5 = c ^ t3, g = d ^ t5;
        var t7 = b ^ t4, t8 = t2 ^ g, t9 = t5 & t7, h = t8 ^ t9, t11 = t5 ^ t7;
        var f = h ^ t11, t13 = t8 & t11, e = t5 ^ t13;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentIb1(a, b, c, d) {
        var t1 = a ^ d, t2 = a & b, t3 = b ^ c, t4 = a ^ t3, t5 = b | d, t7 = c | t1;
        var h = t4 ^ t5, t8 = b ^ t7, t11 = ~t2, t9 = t4 & t8, f = t1 ^ t9;
        var t13 = t9 ^ t11, t12 = h & f, g = t12 ^ t13, t15 = a & d, t16 = c ^ t13, e = t15 ^ t16;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentSb2(a, b, c, d) {
        var t1 = ~a, t2 = b ^ d, t3 = c & t1, t13 = d | t1, e = t2 ^ t3;
        var t5 = c ^ t1, t6 = c ^ e, t7 = b & t6, t10 = e | t5, h = t5 ^ t7;
        var t9 = d | t7, t11 = t9 & t10, t14 = t2 ^ h, g = a ^ t11, t15 = g ^ t13, f = t14 ^ t15;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentIb2(a, b, c, d) {
        var t1 = b ^ d, t2 = ~t1, t3 = a ^ c, t4 = c ^ t1, t7 = a | t2, t5 = b & t4, t8 = d ^ t7;
        var t11 = ~t4, e = t3 ^ t5, t9 = t3 | t8, t14 = d & t11, h = t1 ^ t9;
        var t12 = e | h, f = t11 ^ t12, t15 = t3 ^ t12, g = t14 ^ t15;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentSb3(a, b, c, d) {
        var t1 = a ^ c, t2 = d ^ t1, t3 = a & t2, t4 = d ^ t3, t5 = b & t4, g = t2 ^ t5;
        var t7 = a | g, t8 = b | d, t11 = a | d, t9 = t4 & t7, f = t8 ^ t9;
        var t12 = b ^ t11, t13 = g ^ t9, t15 = t3 ^ t8, h = t12 ^ t13, t16 = c & t15, e = t12 ^ t16;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentIb3(a, b, c, d) {
        var t1 = b ^ c, t2 = b | c, t3 = a ^ c, t7 = a ^ d, t4 = t2 ^ t3, t5 = d | t4;
        var t9 = t2 ^ t7, e = t1 ^ t5, t8 = t1 | t5, t11 = a & t4, g = t8 ^ t9;
        var t12 = e | t9, f = t11 ^ t12, t14 = a & g, t15 = t2 ^ t14, t16 = e & t15, h = t4 ^ t16;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentSb4(a, b, c, d) {
        var t1 = a ^ d, t2 = d & t1, t3 = c ^ t2, t4 = b | t3, h = t1 ^ t4;
        var t6 = ~b, t7 = t1 | t6, e = t3 ^ t7, t9 = a & e, t10 = t1 ^ t6;
        var t11 = t4 & t10, g = t9 ^ t11, t13 = a ^ t3, t14 = t10 & g, f = t13 ^ t14;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentIb4(a, b, c, d) {
        var t1 = c ^ d, t2 = c | d, t3 = b ^ t2, t4 = a & t3, f = t1 ^ t4;
        var t6 = a ^ d, t7 = b | d, t8 = t6 & t7, h = t3 ^ t8;
        var t10 = ~a, t11 = c ^ h, t12 = t10 | t11, e = t3 ^ t12;
        var t14 = c | t4, t15 = t7 ^ t14, t16 = h | t10, g = t15 ^ t16;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentSb5(a, b, c, d) {
        var t1 = ~a, t2 = a ^ b, t3 = a ^ d, t4 = c ^ t1, t5 = t2 | t3, e = t4 ^ t5;
        var t7 = d & e, t8 = t2 ^ e, t10 = t1 | e, f = t7 ^ t8;
        var t11 = t2 | t7, t12 = t3 ^ t10, t14 = b ^ t7, g = t11 ^ t12, t15 = f & t12, h = t14 ^ t15;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentIb5(a, b, c, d) {
        var t1 = ~c, t2 = b & t1, t3 = d ^ t2, t4 = a & t3, t5 = b ^ t1, h = t4 ^ t5;
        var t7 = b | h, t8 = a & t7, f = t3 ^ t8, t10 = a | d, t11 = t1 ^ t7;
        var e = t10 ^ t11, t13 = a ^ c, t14 = b & t10, t15 = t4 | t13, g = t14 ^ t15;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentSb6(a, b, c, d) {
        var t1 = ~a, t2 = a ^ d, t3 = b ^ t2, t4 = t1 | t2, t5 = c ^ t4, f = b ^ t5;
        var t13 = ~t5, t7 = t2 | f, t8 = d ^ t7, t9 = t5 & t8, g = t3 ^ t9;
        var t11 = t5 ^ t8, e = g ^ t11, t14 = t3 & t11, h = t13 ^ t14;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentIb6(a, b, c, d) {
        var t1 = ~a, t2 = a ^ b, t3 = c ^ t2, t4 = c | t1, t5 = d ^ t4, t13 = d & t1, f = t3 ^ t5;
        var t7 = t3 & t5, t8 = t2 ^ t7, t9 = b | t8, h = t5 ^ t9;
        var t11 = b | h, e = t8 ^ t11, t14 = t3 ^ t11, g = t13 ^ t14;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentSb7(a, b, c, d) {
        var t1 = ~c, t2 = b ^ c, t3 = b | t1, t4 = d ^ t3, t5 = a & t4;
        var t7 = a ^ d, h = t2 ^ t5, t8 = b ^ t5, t9 = t2 | t8, t11 = d & t3;
        var f = t7 ^ t9, t12 = t5 ^ f, t15 = t1 | t4, t13 = h & t12;
        var g = t11 ^ t13, t16 = t12 ^ g, e = t15 ^ t16;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    function serpentIb7(a, b, c, d) {
        var t1 = a & b, t2 = a | b, t3 = c | t1, t4 = d & t2, h = t3 ^ t4;
        var t6 = ~d, t7 = b ^ t4, t8 = h ^ t6, t11 = c ^ t7, t9 = t7 | t8;
        var f = a ^ t9, t12 = d | f, e = t11 ^ t12, t14 = a & h, t15 = t3 ^ f, t16 = e ^ t14;
        var g = t15 ^ t16;
        return [e >>> 0, f >>> 0, g >>> 0, h >>> 0];
    }
    var STEGHIDE_SERPENT_SBOXES = [serpentSb0, serpentSb1, serpentSb2, serpentSb3,
        serpentSb4, serpentSb5, serpentSb6, serpentSb7];
    var STEGHIDE_SERPENT_INV = [serpentIb0, serpentIb1, serpentIb2, serpentIb3,
        serpentIb4, serpentIb5, serpentIb6, serpentIb7];
    var STEGHIDE_SERPENT_SCHEDULE_ORDER = [3, 2, 1, 0, 7, 6, 5, 4];

    function serpentRotl(x, n) { return ((x << n) | (x >>> (32 - n))) >>> 0; }
    function serpentRotr(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }
    function serpentKxor(lKey, r, s) {
        s[0] = (s[0] ^ lKey[4 * r + 8]) >>> 0;
        s[1] = (s[1] ^ lKey[4 * r + 9]) >>> 0;
        s[2] = (s[2] ^ lKey[4 * r + 10]) >>> 0;
        s[3] = (s[3] ^ lKey[4 * r + 11]) >>> 0;
    }
    function serpentRot(s) {
        var a = serpentRotl(s[0], 13), b = s[1], c = serpentRotl(s[2], 3), d = s[3];
        d = (d ^ c ^ (a << 3)) >>> 0;
        b = (b ^ a ^ c) >>> 0;
        d = serpentRotl(d, 7);
        b = serpentRotl(b, 1);
        a = (a ^ b ^ d) >>> 0;
        c = (c ^ d ^ (b << 7)) >>> 0;
        s[0] = serpentRotl(a, 5);
        s[2] = serpentRotl(c, 22);
        s[1] = b;
        s[3] = d;
    }
    function serpentIrot(s) {
        var a = s[0], b = s[1], c = serpentRotr(s[2], 22), d = s[3];
        a = serpentRotr(a, 5);
        c = (c ^ d ^ (b << 7)) >>> 0;
        a = (a ^ b ^ d) >>> 0;
        d = serpentRotr(d, 7);
        b = serpentRotr(b, 1);
        d = (d ^ c ^ (a << 3)) >>> 0;
        b = (b ^ a ^ c) >>> 0;
        c = serpentRotr(c, 3);
        a = serpentRotr(a, 13);
        s[0] = a; s[1] = b; s[2] = c; s[3] = d;
    }
    function steghideSerpentSchedule(key) {
        var lKey = new Uint32Array(140);
        var keyBits = key.length * 8;
        var i;
        for (i = 0; i < key.length / 4; i++) lKey[i] = readLE32(key, i * 4);
        if (keyBits < 256) {
            for (i = key.length / 4; i < 8; i++) lKey[i] = 0;
            i = keyBits >>> 5;
            var bit = (1 << (keyBits & 31)) >>> 0;
            lKey[i] = ((lKey[i] & (bit - 1)) | bit) >>> 0;
        }
        for (i = 0; i < 132; i++) {
            var w = (lKey[i] ^ lKey[i + 3] ^ lKey[i + 5] ^ lKey[i + 7] ^ 0x9e3779b9 ^ i) >>> 0;
            lKey[i + 8] = ((w << 11) | (w >>> 21)) >>> 0;
        }
        for (i = 0; i < 33; i++) {
            var at = 4 * i + 8;
            var out = STEGHIDE_SERPENT_SBOXES[STEGHIDE_SERPENT_SCHEDULE_ORDER[i & 7]](
                lKey[at], lKey[at + 1], lKey[at + 2], lKey[at + 3]);
            lKey[at] = out[0];
            lKey[at + 1] = out[1];
            lKey[at + 2] = out[2];
            lKey[at + 3] = out[3];
        }
        return lKey;
    }
    function steghideSerpentDecrypt(ciphertext, key, iv, mode) {
        var k = steghideSerpentSchedule(key);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 16,
            function (block) {
                var s = [readLE32(block, 0), readLE32(block, 4), readLE32(block, 8), readLE32(block, 12)];
                serpentKxor(k, 0, s);
                for (var r = 0; r < 32; r++) {
                    s = STEGHIDE_SERPENT_SBOXES[r & 7](s[0], s[1], s[2], s[3]);
                    if (r < 31) serpentRot(s);
                    serpentKxor(k, r + 1, s);
                }
                var out = new Uint8Array(16);
                for (var i = 0; i < 4; i++) writeLE32(out, i * 4, s[i]);
                return out;
            },
            function (block) {
                var s = [readLE32(block, 0), readLE32(block, 4), readLE32(block, 8), readLE32(block, 12)];
                serpentKxor(k, 32, s);
                for (var r = 31; r >= 0; r--) {
                    s = STEGHIDE_SERPENT_INV[r & 7](s[0], s[1], s[2], s[3]);
                    serpentKxor(k, r, s);
                    if (r > 0) serpentIrot(s);
                }
                var out = new Uint8Array(16);
                for (var i = 0; i < 4; i++) writeLE32(out, i * 4, s[i]);
                return out;
            });
    }

    /* WAKE: 32-byte key, byte-oriented stream cipher. libmcrypt's table
     * expansion and its little-endian state words are reproduced exactly.
     */
    var STEGHIDE_WAKE_TT = new Uint32Array([
        0x726a8f3b, 0xe69a3b5c, 0xd3c71fe5, 0xab3c73d2,
        0x4d3a8eb3, 0x0396d6e8, 0x3d4c2f7a, 0x9ee27cf3
    ]);
    function steghideWakeState(key) {
        var t = new Uint32Array(257);
        var k = new Uint32Array(4);
        var i;
        for (i = 0; i < 4; i++) {
            k[i] = readLE32(key, i * 4);
            t[i] = k[i];
        }
        for (i = 4; i < 256; i++) {
            var x = (t[i - 4] + t[i - 1]) >>> 0;
            t[i] = ((x >>> 3) ^ STEGHIDE_WAKE_TT[x & 7]) >>> 0;
        }
        for (i = 0; i < 23; i++) t[i] = (t[i] + t[i + 89]) >>> 0;
        var x2 = t[33];
        var z = (t[59] | 0x01000001) & 0xff7fffff;
        for (i = 0; i < 256; i++) {
            x2 = ((x2 & 0xff7fffff) + z) >>> 0;
            t[i] = ((t[i] & 0x00ffffff) ^ x2) >>> 0;
        }
        t[256] = t[0];
        x2 &= 0xff;
        for (i = 0; i < 256; i++) {
            x2 = ((t[i ^ x2] ^ x2) & 0xff) >>> 0;
            t[i] = t[x2];
            t[x2] = t[i + 1];
        }
        return {t: t, r: [k[0], k[1], k[2], k[3]], counter: 0, tmp: 0};
    }
    function steghideWakeCrypt(state, input, decrypt) {
        var t = state.t, r = state.r, i;
        var out = new Uint8Array(input.length);
        function m(x, y) {
            var sum = (x + y) >>> 0;
            return (((sum >>> 8) & 0x00ffffff) ^ t[sum & 0xff]) >>> 0;
        }
        for (i = 0; i < input.length; i++) {
            var byte = input[i];
            var keyByte = (r[3] >>> (8 * state.counter)) & 0xff;
            if (!decrypt) {
                out[i] = byte ^ keyByte;
                state.tmp = (state.tmp & ~(0xff << (8 * state.counter))) | (out[i] << (8 * state.counter));
            } else {
                state.tmp = (state.tmp & ~(0xff << (8 * state.counter))) | (byte << (8 * state.counter));
                out[i] = byte ^ keyByte;
            }
            state.counter++;
            if (state.counter === 4) {
                state.counter = 0;
                state.tmp = state.tmp >>> 0;
                r[0] = m(r[0], state.tmp);
                r[1] = m(r[1], r[0]);
                r[2] = m(r[2], r[1]);
                r[3] = m(r[3], r[2]);
                state.tmp = 0;
            }
        }
        return out;
    }
    function steghideWakeDecrypt(ciphertext, key) {
        return steghideWakeCrypt(steghideWakeState(key), ciphertext, true);
    }

    /* Enigma: 13-byte key, byte-oriented stream cipher. libmcrypt's cbuf is a
     * signed char array, so the key bytes sign-extend in the rotor seeding.
     */
    function steghideEnigmaState(key) {
        var cbuf = new Uint8Array(13);
        cbuf.set(key.subarray(0, 13));
        function signed(b) { return (b << 24) >> 24; }
        var t1 = new Uint8Array(256), t2 = new Uint8Array(256);
        var t3 = new Uint8Array(256), deck = new Uint8Array(256);
        var i, k, ic, temp;
        for (i = 0; i < 256; i++) { t1[i] = i; t2[i] = 0; t3[i] = 0; deck[i] = i; }
        var seed = 123;
        for (i = 0; i < 13; i++) seed = (Math.imul(seed, signed(cbuf[i])) + i) | 0;
        for (i = 0; i < 256; i++) {
            seed = (Math.imul(5, seed) + signed(cbuf[i % 13])) | 0;
            var random = (seed % 65521) >>> 0;
            k = 255 - i;
            ic = (random & 0xff) % (k + 1);
            random >>>= 8;
            temp = t1[k]; t1[k] = t1[ic]; t1[ic] = temp;
            if (t3[k] !== 0) continue;
            // libmcrypt divides by k here; k can only be zero if the pairing
            // never touched 0, which would trap the C build. Stop instead of
            // hanging on a passphrase that no vendor carrier can contain.
            if (k === 0) break;
            ic = (random & 0xff) % k;
            while (t3[ic] !== 0) ic = (ic + 1) % k;
            t3[k] = ic;
            t3[ic] = k;
        }
        for (i = 0; i < 256; i++) t2[t1[i] & 0xff] = i;
        return {t1: t1, t2: t2, t3: t3, n1: 0, n2: 0, nr1: 0, nr2: 0};
    }
    function steghideEnigmaDecrypt(ciphertext, key) {
        var st = steghideEnigmaState(key);
        var t1 = st.t1, t2 = st.t2, t3 = st.t3;
        var out = new Uint8Array(ciphertext.length);
        for (var n = 0; n < ciphertext.length; n++) {
            var i = ciphertext[n];
            st.nr1 = st.n1;
            i = t1[(i + st.nr1) & 0xff];
            i = t3[(i + st.nr2) & 0xff];
            i = t2[(i - st.nr2) & 0xff];
            out[n] = (i - st.nr1) & 0xff;
            st.n1++;
            if (st.n1 === 256) {
                st.n1 = 0;
                st.n2++;
                if (st.n2 === 256) st.n2 = 0;
                st.nr2 = st.n2;
            }
        }
        return out;
    }

    // libmcrypt names the Rijndael modules by block size: rijndael-128 has a
    // 16-byte block, rijndael-192 a 24-byte block and rijndael-256 a 32-byte
    // block. All three report a 32-byte key, so none of them is AES-192/256.
    // The other sizes come from the libmcrypt module entry points. RC2 and
    // Arcfour use their full 128- and 256-byte maximum keys, not 16/32.
    var STEGHIDE_KEY_SIZES = {
        1: 32, 2: 32, 3: 32, 4: 32, 5: 32, 6: 128, 7: 16, 8: 32,
        9: 8, 10: 16, 11: 32, 12: 32, 13: 32, 14: 12, 15: 16, 16: 56,
        17: 8, 18: 24, 19: 13, 20: 256, 21: 32, 22: 32
    };
    var STEGHIDE_BLOCK_SIZES = {
        1: 16, 2: 16, 3: 24, 4: 32, 5: 16, 6: 8, 7: 8, 8: 16,
        9: 8, 10: 8, 11: 16, 12: 16, 13: 8, 14: 12, 15: 8, 16: 8,
        17: 8, 18: 8
    };
    // Arcfour, Wake and Enigma report a zero IV size to libmcrypt, so their
    // stream mode carries no prefix. Panama reports a 32-byte IV, which
    // steghide writes before the ciphertext even in stream mode.
    var STEGHIDE_STREAM_ALGORITHMS = {19: true, 20: true, 21: true, 22: true};
    var STEGHIDE_STREAM_IV_SIZES = {21: 32};

    // Port of libmcrypt 2.5.8's mode modules. `mode` is steghide's 3-bit mode
    // index: 0 ecb, 1 cbc, 2 ofb, 3 cfb, 4 nofb, 5 ncfb, 6 ctr. CFB and OFB are
    // byte-at-a-time in libmcrypt, while NCFB and NOFB work a whole block at a
    // time; that difference changes the keystream, so they cannot share code.
    function steghideRijndaelDecrypt(ciphertext, key, iv, mode, blockSize) {
        var columns = blockSize >> 2;
        var roundKeys = aesExpandKeySize(key, columns);
        var rounds = Math.max(key.length >> 2, columns) + 6;
        return steghideBlockModeDecrypt(ciphertext, iv, mode, blockSize,
            function (block) { return aesEncryptBlockRounds(block, roundKeys, rounds, columns); },
            function (block) { return aesDecryptBlockRounds(block, roundKeys, rounds, columns); });
    }

    // Shared libmcrypt mode layer for every block cipher steghide can use.
    // `mode` is steghide's 3-bit mode index: 0 ecb, 1 cbc, 2 ofb, 3 cfb,
    // 4 nofb, 5 ncfb, 6 ctr. CFB and OFB are byte-at-a-time in libmcrypt, while
    // NCFB and NOFB work a whole block at a time; that difference changes the
    // keystream, so they cannot share code.
    function steghideBlockModeDecrypt(ciphertext, iv, mode, blockSize, encryptBlock, decryptBlock) {
        if (!ciphertext.length || ciphertext.length % blockSize) {
            fail("The steghide ciphertext is not a whole number of " + blockSize + "-byte blocks.");
        }
        if (mode !== 0 && (!iv || iv.length !== blockSize)) {
            fail("The steghide IV is not " + blockSize + " bytes.");
        }

        var out = new Uint8Array(ciphertext.length);
        var offset, i, block, plain, chunkLength;

        if (mode === 0) { // ECB has no IV
            for (offset = 0; offset < ciphertext.length; offset += blockSize) {
                out.set(decryptBlock(ciphertext.subarray(offset, offset + blockSize)), offset);
            }
            return out;
        }

        if (mode === 1) { // CBC
            var previous = iv;
            for (offset = 0; offset < ciphertext.length; offset += blockSize) {
                block = ciphertext.subarray(offset, offset + blockSize);
                plain = decryptBlock(block);
                for (i = 0; i < blockSize; i++) out[offset + i] = plain[i] ^ previous[i];
                previous = block;
            }
            return out;
        }

        if (mode === 2) { // OFB, one byte at a time
            var ofbRegister = new Uint8Array(iv);
            for (i = 0; i < ciphertext.length; i++) {
                var ofbKeystream = encryptBlock(ofbRegister);
                out[i] = ciphertext[i] ^ ofbKeystream[0];
                ofbRegister.copyWithin(0, 1);
                ofbRegister[blockSize - 1] = ofbKeystream[0];
            }
            return out;
        }

        if (mode === 3) { // CFB, one byte at a time
            var cfbRegister = new Uint8Array(iv);
            for (i = 0; i < ciphertext.length; i++) {
                var cfbKeystream = encryptBlock(cfbRegister);
                var cfbByte = ciphertext[i];
                out[i] = cfbByte ^ cfbKeystream[0];
                cfbRegister.copyWithin(0, 1);
                cfbRegister[blockSize - 1] = cfbByte;
            }
            return out;
        }

        if (mode === 4) { // NOFB, a whole block at a time
            var nofbRegister = new Uint8Array(iv);
            for (offset = 0; offset < ciphertext.length; offset += blockSize) {
                nofbRegister = encryptBlock(nofbRegister);
                chunkLength = Math.min(blockSize, ciphertext.length - offset);
                for (i = 0; i < chunkLength; i++) {
                    out[offset + i] = ciphertext[offset + i] ^ nofbRegister[i];
                }
            }
            return out;
        }

        if (mode === 5) { // NCFB, a whole block at a time
            var ncfbRegister = new Uint8Array(iv);
            for (offset = 0; offset < ciphertext.length; offset += blockSize) {
                var ncfbKeystream = encryptBlock(ncfbRegister);
                chunkLength = Math.min(blockSize, ciphertext.length - offset);
                var ncfbCipher = ciphertext.subarray(offset, offset + chunkLength);
                for (i = 0; i < chunkLength; i++) out[offset + i] = ncfbCipher[i] ^ ncfbKeystream[i];
                ncfbRegister.set(ncfbCipher, 0);
            }
            return out;
        }

        if (mode === 6) { // CTR, big-endian counter over the whole block
            var counter = new Uint8Array(iv);
            for (offset = 0; offset < ciphertext.length; offset += blockSize) {
                var ctrKeystream = encryptBlock(counter);
                chunkLength = Math.min(blockSize, ciphertext.length - offset);
                for (i = 0; i < chunkLength; i++) out[offset + i] = ciphertext[offset + i] ^ ctrKeystream[i];
                if (chunkLength === blockSize) {
                    for (var at = blockSize - 1; at >= 0; at--) {
                        if (counter[at] === 0xff) counter[at] = 0;
                        else { counter[at]++; break; }
                    }
                }
            }
            return out;
        }

        fail("Unsupported steghide cipher mode index " + mode + ".");
    }

    /* Three-way: 12-byte block and key, 11 rounds. libmcrypt byteswaps the
     * block and key words on little-endian hosts, so both are big-endian at the
     * byte level. The inverse key is theta(mu(key)); decryption starts with mu.
     */
    function steghideThreewayMu(a) {
        var b0 = 0, b1 = 0, b2 = 0;
        for (var i = 0; i < 32; i++) {
            b0 = ((b0 << 1) | (a[2] & 1)) >>> 0;
            b1 = ((b1 << 1) | (a[1] & 1)) >>> 0;
            b2 = ((b2 << 1) | (a[0] & 1)) >>> 0;
            a[0] >>>= 1;
            a[1] >>>= 1;
            a[2] >>>= 1;
        }
        a[0] = b0;
        a[1] = b1;
        a[2] = b2;
    }

    function steghideThreewayGamma(a) {
        var b0 = (a[0] ^ (a[1] | (~a[2]))) >>> 0;
        var b1 = (a[1] ^ (a[2] | (~a[0]))) >>> 0;
        var b2 = (a[2] ^ (a[0] | (~a[1]))) >>> 0;
        a[0] = b0;
        a[1] = b1;
        a[2] = b2;
    }

    function steghideThreewayTheta(a) {
        var a0 = a[0], a1 = a[1], a2 = a[2];
        var b0 = (a0 ^ (a0 >>> 16) ^ (a1 << 16) ^ (a1 >>> 16) ^ (a2 << 16) ^
            (a1 >>> 24) ^ (a2 << 8) ^ (a2 >>> 8) ^ (a0 << 24) ^ (a2 >>> 16) ^
            (a0 << 16) ^ (a2 >>> 24) ^ (a0 << 8)) >>> 0;
        var b1 = (a1 ^ (a1 >>> 16) ^ (a2 << 16) ^ (a2 >>> 16) ^ (a0 << 16) ^
            (a2 >>> 24) ^ (a0 << 8) ^ (a0 >>> 8) ^ (a1 << 24) ^ (a0 >>> 16) ^
            (a1 << 16) ^ (a0 >>> 24) ^ (a1 << 8)) >>> 0;
        var b2 = (a2 ^ (a2 >>> 16) ^ (a0 << 16) ^ (a0 >>> 16) ^ (a1 << 16) ^
            (a0 >>> 24) ^ (a1 << 8) ^ (a1 >>> 8) ^ (a2 << 24) ^ (a1 >>> 16) ^
            (a2 << 16) ^ (a1 >>> 24) ^ (a2 << 8)) >>> 0;
        a[0] = b0;
        a[1] = b1;
        a[2] = b2;
    }

    function steghideThreewayRho(a) {
        steghideThreewayTheta(a);
        a[0] = ((a[0] >>> 10) ^ (a[0] << 22)) >>> 0;
        a[2] = ((a[2] << 1) ^ (a[2] >>> 31)) >>> 0;
        steghideThreewayGamma(a);
        a[0] = ((a[0] << 1) ^ (a[0] >>> 31)) >>> 0;
        a[2] = ((a[2] >>> 10) ^ (a[2] << 22)) >>> 0;
    }

    function steghideThreewayRcon(start) {
        var table = new Uint32Array(12);
        var value = start >>> 0;
        for (var i = 0; i <= 11; i++) {
            table[i] = value;
            value = (value << 1) >>> 0;
            if (value & 0x10000) value = (value ^ 0x11011) >>> 0;
        }
        return table;
    }

    function steghideThreewayDecrypt(ciphertext, key, iv, mode) {
        var k = new Uint32Array(3);
        var ki = new Uint32Array(3);
        for (var i = 0; i < 3; i++) ki[i] = k[i] = readBE32(key, i * 4);
        steghideThreewayTheta(ki);
        steghideThreewayMu(ki);
        var encryptRcon = steghideThreewayRcon(0x0b0b);
        var decryptRcon = steghideThreewayRcon(0xb1b1);

        function cryptBlock(block, encrypt) {
            var a = new Uint32Array(3);
            for (var j = 0; j < 3; j++) a[j] = readBE32(block, j * 4);
            var subkey = encrypt ? k : ki;
            var rcon = encrypt ? encryptRcon : decryptRcon;
            var round;
            if (!encrypt) steghideThreewayMu(a);
            for (round = 0; round < 11; round++) {
                a[0] = (a[0] ^ subkey[0] ^ (rcon[round] << 16)) >>> 0;
                a[1] = (a[1] ^ subkey[1]) >>> 0;
                a[2] = (a[2] ^ subkey[2] ^ rcon[round]) >>> 0;
                steghideThreewayRho(a);
            }
            a[0] = (a[0] ^ subkey[0] ^ (rcon[11] << 16)) >>> 0;
            a[1] = (a[1] ^ subkey[1]) >>> 0;
            a[2] = (a[2] ^ subkey[2] ^ rcon[11]) >>> 0;
            steghideThreewayTheta(a);
            if (!encrypt) steghideThreewayMu(a);
            var out = new Uint8Array(12);
            for (j = 0; j < 3; j++) writeBE32(out, j * 4, a[j]);
            return out;
        }

        return steghideBlockModeDecrypt(ciphertext, iv, mode, 12,
            function (block) { return cryptBlock(block, true); },
            function (block) { return cryptBlock(block, false); });
    }

    /* SAFER-SK64 and SAFER-SK128: 8-byte block, 8- and 16-byte keys. libmcrypt's
     * SAFER-SK128 module uses the SK64 round constant, so both variants run
     * eight rounds; its strengthened key schedule and round function are
     * Richard De Moliner's implementation as shipped in libmcrypt 2.5.8.
     */
    var STEGHIDE_SAFER_TABLES = null;
    function steghideSaferTables() {
        if (STEGHIDE_SAFER_TABLES) return STEGHIDE_SAFER_TABLES;
        var exp = new Uint8Array(256);
        var log = new Uint8Array(256);
        var value = 1;
        for (var i = 0; i < 256; i++) {
            exp[i] = value & 0xff;
            log[exp[i]] = i;
            value = (value * 45) % 257;
        }
        STEGHIDE_SAFER_TABLES = [exp, log];
        return STEGHIDE_SAFER_TABLES;
    }

    function steghideSaferRol(value, count) {
        return ((value << count) | ((value & 0xff) >>> (8 - count))) & 0xff;
    }

    function steghideSaferSchedule(key, rounds) {
        var exp = steghideSaferTables()[0];
        var expanded = new Uint8Array(1 + 8 * (1 + 2 * rounds));
        var ka = new Uint8Array(9);
        var kb = new Uint8Array(9);
        var first = key;
        var second = key.length === 16 ? key.subarray(8) : key;
        var pos = 1;
        var i, j;
        expanded[0] = rounds;
        for (j = 0; j < 8; j++) {
            ka[j] = steghideSaferRol(first[j], 5);
            kb[j] = second[j];
            expanded[pos++] = second[j];
        }
        for (j = 0; j < 8; j++) {
            ka[8] ^= ka[j];
            kb[8] ^= kb[j];
        }
        for (i = 1; i <= rounds; i++) {
            for (j = 0; j < 9; j++) {
                ka[j] = steghideSaferRol(ka[j], 6);
                kb[j] = steghideSaferRol(kb[j], 6);
            }
            for (j = 0; j < 8; j++) {
                expanded[pos++] = (ka[(j + 2 * i - 1) % 9] + exp[exp[18 * i + j + 1]]) & 0xff;
            }
            for (j = 0; j < 8; j++) {
                expanded[pos++] = (kb[(j + 2 * i) % 9] + exp[exp[18 * i + j + 10]]) & 0xff;
            }
        }
        return expanded;
    }

    function steghideSaferCryptBlock(expanded, block, decrypt) {
        var tables = steghideSaferTables();
        var exp = tables[0];
        var log = tables[1];
        var rounds = expanded[0];
        var a = block[0], b = block[1], c = block[2], d = block[3];
        var e = block[4], f = block[5], g = block[6], h = block[7];
        var pos, i, t;

        if (!decrypt) {
            pos = 1;
            while (rounds--) {
                a ^= expanded[pos++];
                b = (b + expanded[pos++]) & 0xff;
                c = (c + expanded[pos++]) & 0xff;
                d ^= expanded[pos++];
                e ^= expanded[pos++];
                f = (f + expanded[pos++]) & 0xff;
                g = (g + expanded[pos++]) & 0xff;
                h ^= expanded[pos++];
                a = (exp[a] + expanded[pos++]) & 0xff;
                b = (log[b] ^ expanded[pos++]) & 0xff;
                c = (log[c] ^ expanded[pos++]) & 0xff;
                d = (exp[d] + expanded[pos++]) & 0xff;
                e = (exp[e] + expanded[pos++]) & 0xff;
                f = (log[f] ^ expanded[pos++]) & 0xff;
                g = (log[g] ^ expanded[pos++]) & 0xff;
                h = (exp[h] + expanded[pos++]) & 0xff;

                b = (b + a) & 0xff; a = (a + b) & 0xff;
                d = (d + c) & 0xff; c = (c + d) & 0xff;
                f = (f + e) & 0xff; e = (e + f) & 0xff;
                h = (h + g) & 0xff; g = (g + h) & 0xff;
                c = (c + a) & 0xff; a = (a + c) & 0xff;
                g = (g + e) & 0xff; e = (e + g) & 0xff;
                d = (d + b) & 0xff; b = (b + d) & 0xff;
                h = (h + f) & 0xff; f = (f + h) & 0xff;
                e = (e + a) & 0xff; a = (a + e) & 0xff;
                f = (f + b) & 0xff; b = (b + f) & 0xff;
                g = (g + c) & 0xff; c = (c + g) & 0xff;
                h = (h + d) & 0xff; d = (d + h) & 0xff;

                t = b; b = e; e = c; c = t;
                t = d; d = f; f = g; g = t;
            }
            a ^= expanded[pos++];
            b = (b + expanded[pos++]) & 0xff;
            c = (c + expanded[pos++]) & 0xff;
            d ^= expanded[pos++];
            e ^= expanded[pos++];
            f = (f + expanded[pos++]) & 0xff;
            g = (g + expanded[pos++]) & 0xff;
            h ^= expanded[pos++];
        } else {
            pos = 8 * (1 + 2 * rounds);
            h ^= expanded[pos];
            g = (g - expanded[--pos]) & 0xff;
            f = (f - expanded[--pos]) & 0xff;
            e ^= expanded[--pos];
            d ^= expanded[--pos];
            c = (c - expanded[--pos]) & 0xff;
            b = (b - expanded[--pos]) & 0xff;
            a ^= expanded[--pos];
            while (rounds--) {
                t = e; e = b; b = c; c = t;
                t = f; f = d; d = g; g = t;

                a = (a - e) & 0xff; e = (e - a) & 0xff;
                b = (b - f) & 0xff; f = (f - b) & 0xff;
                c = (c - g) & 0xff; g = (g - c) & 0xff;
                d = (d - h) & 0xff; h = (h - d) & 0xff;
                a = (a - c) & 0xff; c = (c - a) & 0xff;
                e = (e - g) & 0xff; g = (g - e) & 0xff;
                b = (b - d) & 0xff; d = (d - b) & 0xff;
                f = (f - h) & 0xff; h = (h - f) & 0xff;
                a = (a - b) & 0xff; b = (b - a) & 0xff;
                c = (c - d) & 0xff; d = (d - c) & 0xff;
                e = (e - f) & 0xff; f = (f - e) & 0xff;
                g = (g - h) & 0xff; h = (h - g) & 0xff;

                h = (h - expanded[--pos]) & 0xff;
                g ^= expanded[--pos];
                f ^= expanded[--pos];
                e = (e - expanded[--pos]) & 0xff;
                d = (d - expanded[--pos]) & 0xff;
                c ^= expanded[--pos];
                b ^= expanded[--pos];
                a = (a - expanded[--pos]) & 0xff;
                h = (log[h] ^ expanded[--pos]) & 0xff;
                g = (exp[g] - expanded[--pos]) & 0xff;
                f = (exp[f] - expanded[--pos]) & 0xff;
                e = (log[e] ^ expanded[--pos]) & 0xff;
                d = (log[d] ^ expanded[--pos]) & 0xff;
                c = (exp[c] - expanded[--pos]) & 0xff;
                b = (exp[b] - expanded[--pos]) & 0xff;
                a = (log[a] ^ expanded[--pos]) & 0xff;
            }
        }

        var out = new Uint8Array(8);
        out[0] = a;
        out[1] = b;
        out[2] = c;
        out[3] = d;
        out[4] = e;
        out[5] = f;
        out[6] = g;
        out[7] = h;
        return out;
    }

    function steghideSaferSk64Decrypt(ciphertext, key, iv, mode) {
        var expanded = steghideSaferSchedule(key, 8);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) { return steghideSaferCryptBlock(expanded, block, false); },
            function (block) { return steghideSaferCryptBlock(expanded, block, true); });
    }

    function steghideSaferSk128Decrypt(ciphertext, key, iv, mode) {
        var expanded = steghideSaferSchedule(key, 8);
        return steghideBlockModeDecrypt(ciphertext, iv, mode, 8,
            function (block) { return steghideSaferCryptBlock(expanded, block, false); },
            function (block) { return steghideSaferCryptBlock(expanded, block, true); });
    }

    /* Panama: a 32-byte-key stream cipher by Joan Daemen and Craig Clapp. The
     * state is a 17-word finite-state machine over a 32-stage LFSR; the key and
     * optional IV are pushed as whole 8-word stages, then 32 pulls discard the
     * initial state before the first 32 keystream bytes are produced. libmcrypt
     * reports a 32-byte IV for this module, and steghide writes that IV before
     * the ciphertext even though the mode is stream.
     */
    var STEGHIDE_PANAMA_PI = [7, 14, 4, 11, 1, 8, 15, 5, 12, 2, 9, 16, 6, 13, 3, 10];
    var STEGHIDE_PANAMA_ROTATE = [1, 3, 6, 10, 15, 21, 28, 4, 13, 23, 2, 14, 27, 9, 24, 8];

    function steghidePanamaTransform(state) {
        var gamma = new Uint32Array(17);
        var pi = new Uint32Array(17);
        var theta = new Uint32Array(17);
        var i, value, shift;
        for (i = 0; i < 17; i++) {
            gamma[i] = (state[i] ^ (state[(i + 1) % 17] | (~state[(i + 2) % 17]))) >>> 0;
        }
        pi[0] = gamma[0];
        for (i = 1; i < 17; i++) {
            value = gamma[STEGHIDE_PANAMA_PI[i - 1]];
            shift = STEGHIDE_PANAMA_ROTATE[i - 1];
            pi[i] = ((value << shift) | (value >>> (32 - shift))) >>> 0;
        }
        for (i = 0; i < 17; i++) {
            theta[i] = (pi[i] ^ pi[(i + 1) % 17] ^ pi[(i + 4) % 17]) >>> 0;
        }
        return theta;
    }

    function steghidePanamaPull(buffer, state, input, output, blocks) {
        for (var n = 0; n < blocks; n++) {
            var i;
            if (output) {
                for (i = 0; i < 8; i++) {
                    output[n * 8 + i] = ((input ? input[n * 8 + i] : 0) ^ state[9 + i]) >>> 0;
                }
            }
            var theta = steghidePanamaTransform(state);
            var lfsr = buffer.stages[(buffer.tap + 4) & 31];
            var wide = buffer.stages[(buffer.tap + 16) & 31];
            buffer.tap = (buffer.tap - 1) & 31;
            var tap0 = buffer.stages[buffer.tap];
            var tap25 = buffer.stages[(buffer.tap + 25) & 31];
            for (i = 0; i < 8; i++) tap25[i] = (tap25[i] ^ tap0[(i + 2) & 7]) >>> 0;
            for (i = 0; i < 8; i++) tap0[i] = (state[i + 1] ^ tap0[i]) >>> 0;
            var next = new Uint32Array(17);
            next[0] = (theta[0] ^ 1) >>> 0;
            for (i = 1; i <= 8; i++) next[i] = (theta[i] ^ lfsr[i - 1]) >>> 0;
            for (i = 9; i <= 16; i++) next[i] = (theta[i] ^ wide[i - 9]) >>> 0;
            state.set(next);
        }
    }

    function steghidePanamaPush(buffer, state, input, blocks) {
        for (var n = 0; n < blocks; n++) {
            var theta = steghidePanamaTransform(state);
            var stage = input.subarray(n * 8, n * 8 + 8);
            var wide = buffer.stages[(buffer.tap + 16) & 31];
            buffer.tap = (buffer.tap - 1) & 31;
            var tap0 = buffer.stages[buffer.tap];
            var tap25 = buffer.stages[(buffer.tap + 25) & 31];
            var i;
            for (i = 0; i < 8; i++) tap25[i] = (tap25[i] ^ tap0[(i + 2) & 7]) >>> 0;
            for (i = 0; i < 8; i++) tap0[i] = (stage[i] ^ tap0[i]) >>> 0;
            var next = new Uint32Array(17);
            next[0] = (theta[0] ^ 1) >>> 0;
            for (i = 1; i <= 8; i++) next[i] = (theta[i] ^ stage[i - 1]) >>> 0;
            for (i = 9; i <= 16; i++) next[i] = (theta[i] ^ wide[i - 9]) >>> 0;
            state.set(next);
        }
    }

    function steghidePanamaKeyBytes(words) {
        var bytes = new Uint8Array(32);
        for (var i = 0; i < 8; i++) writeLE32(bytes, i * 4, words[i]);
        return bytes;
    }

    function steghidePanamaDecrypt(ciphertext, key, iv) {
        var buffer = {stages: [], tap: 0};
        for (var i = 0; i < 32; i++) buffer.stages.push(new Uint32Array(8));
        var state = new Uint32Array(17);
        var keyWords = new Uint32Array(8);
        for (i = 0; i < 8; i++) keyWords[i] = readLE32(key, i * 4);
        steghidePanamaPush(buffer, state, keyWords, 1);
        if (iv && iv.length) {
            var ivWords = new Uint32Array(8);
            for (i = 0; i < 8; i++) ivWords[i] = readLE32(iv, i * 4);
            steghidePanamaPush(buffer, state, ivWords, 1);
        }
        steghidePanamaPull(buffer, state, null, null, 32);
        var keymatWords = new Uint32Array(8);
        steghidePanamaPull(buffer, state, null, keymatWords, 1);
        var keymat = steghidePanamaKeyBytes(keymatWords);
        var position = 0;
        var out = new Uint8Array(ciphertext.length);
        for (var n = 0; n < ciphertext.length; n++) {
            if (position === 32) {
                keymatWords = new Uint32Array(8);
                steghidePanamaPull(buffer, state, null, keymatWords, 1);
                keymat = steghidePanamaKeyBytes(keymatWords);
                position = 0;
            }
            out[n] = ciphertext[n] ^ keymat[position++];
        }
        return out;
    }

    // mhash's MHASH_CRC32 is the non-reflected CRC-32 (polynomial
    // 0x04c11db7), not zlib's reflected 0xedb88320 variant.
    var STEGHIDE_CRC_TABLE = (function () {
        var table = new Uint32Array(256);
        for (var n = 0; n < 256; n++) {
            var c = (n << 24) >>> 0;
            for (var k = 0; k < 8; k++) {
                c = ((c & 0x80000000) ? ((c << 1) ^ 0x04c11db7) : (c << 1)) >>> 0;
            }
            table[n] = c;
        }
        return table;
    })();

    function steghideCrc32(bytes) {
        var crc = 0xffffffff;
        for (var i = 0; i < bytes.length; i++) {
            crc = ((crc << 8) ^ STEGHIDE_CRC_TABLE[((crc >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
        }
        return (~crc) >>> 0;
    }

    async function steghideUncompress(bytes, startBit, endBit, expectedBits) {
        var count = endBit - startBit;
        if (count < 0 || count % 8 !== 0) {
            fail("The compressed steghide payload is not a whole number of bytes.");
        }
        var packed = new Uint8Array(count / 8);
        for (var i = 0; i < count; i++) {
            var at = startBit + i;
            packed[i >> 3] |= ((bytes[at >> 3] >> (at & 7)) & 1) << (i & 7);
        }
        if (typeof DecompressionStream !== "function") {
            fail("This browser cannot decompress the steghide zlib payload (DecompressionStream is missing).");
        }
        var out;
        try {
            var stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate"));
            out = new Uint8Array(await new Response(stream).arrayBuffer());
        } catch (err) {
            fail("Could not decompress the steghide payload: " + (err && err.message ? err.message : err));
        }
        if (out.length !== Math.ceil(expectedBits / 8)) {
            fail("The steghide zlib stream did not produce the length its header claims.");
        }
        return out;
    }

    /* ------------------------------------------------------- steghide writer
     * The same vertex selector and bit packing the reader uses, with the parity written
     * instead of read; the payload is the EmbData block (flags, CRC-32, name, data),
     * optionally under the default aes-256-cbc (header index 2, mode 1).
     */
    function steghideJpegRefs(decoded) {
        var components = decoded.components;
        if (!components || !components.length) fail("Steghide needs a JPEG with DCT coefficients.");
        var maxH = 1, maxV = 1;
        for (var c = 0; c < components.length; c++) {
            if (components[c].h > maxH) maxH = components[c].h;
            if (components[c].v > maxV) maxV = components[c].v;
        }
        var refs = [];
        for (c = 0; c < components.length; c++) {
            var component = components[c];
            var heightInBlocks = Math.ceil(decoded.height * component.v / (8 * maxV));
            var widthInBlocks = Math.ceil(decoded.width * component.h / (8 * maxH));
            for (var row = 0; row < heightInBlocks; row++) {
                var blocks = component.blocks[row];
                if (!blocks) fail("This JPEG is missing a steghide coefficient block row.");
                for (var col = 0; col < widthInBlocks; col++) {
                    var block = blocks[col];
                    if (!block) fail("This JPEG is missing a steghide coefficient block.");
                    for (var k = 0; k < 64; k++) {
                        if ((block[k] | 0) !== 0) refs.push([block, k]);
                    }
                }
            }
        }
        return refs;
    }

    async function steghideEncodeJpeg(decoded, passphrase, payload, noEncryption) {
        var refs = steghideJpegRefs(decoded);
        if (refs.length < 3) fail("This JPEG has too few non-zero DCT coefficients for a steghide payload.");
        var parities = new Uint8Array(refs.length);
        for (var i = 0; i < refs.length; i++) {
            parities[i] = Math.abs(refs[i][0][refs[i][1]] | 0) % 2;
        }
        var selector = steghideSelector(refs.length, passphrase);
        var at = 0;

        function putBit(bit) {
            if (at + 3 >= refs.length) {
                fail("This JPEG is too short to contain the whole steghide payload.");
            }
            var first = selector.next();
            var second = selector.next();
            var third = selector.next();
            at += 3;
            var sum = parities[first] + parities[second] + parities[third];
            if ((sum % 2) !== (bit & 1)) parities[first] = (parities[first] + 1) % 2;
        }
        function putBits(value, count) {
            for (var j = 0; j < count; j++) putBit((value >>> j) & 1);
        }

        // EmbData: compressed flag, checksum flag and CRC-32, the name, then the bytes.
        var plainLengthBits = 1 + 1 + 32 + ("payload.bin".length + 1) * 8 + payload.length * 8;
        var plain = [];
        var bitPos = 0;
        function pushBits(value, count) {
            for (var j = 0; j < count; j++) {
                var bit = (value >>> j) & 1;
                if (bitPos % 8 === 0) plain.push(0);
                plain[plain.length - 1] |= bit << (bitPos % 8);
                bitPos++;
            }
        }
        pushBits(0, 1);
        pushBits(1, 1);
        pushBits(steghideCrc32(payload) >>> 0, 32);
        var name = "payload.bin";
        for (i = 0; i < name.length; i++) pushBits(name.charCodeAt(i), 8);
        pushBits(0, 8);
        for (i = 0; i < payload.length; i++) pushBits(payload[i], 8);
        var plainBytes = Uint8Array.from(plain);

        var encrypted;
        var algorithm = 0;
        var mode = 1;
        if (!noEncryption) {
            algorithm = 2;
            mode = 1;
            var key = steghideKey(passphrase, 32);
            var padded = new Uint8Array(Math.ceil(plainBytes.length / 16) * 16);
            padded.set(plainBytes, 0);
            var iv = new Uint8Array(16);
            var source = typeof globalThis !== "undefined" ? globalThis.crypto : null;
            if (source && typeof source.getRandomValues === "function") source.getRandomValues(iv);
            var cipher = CF_HIDE.aesCbcEncrypt(padded, key, iv);
            encrypted = new Uint8Array(16 + cipher.length);
            encrypted.set(iv, 0);
            encrypted.set(cipher, 16);
        } else {
            encrypted = plainBytes;
        }

        putBits(0x73688d, 24);
        putBit(0);
        putBits(algorithm, 5);
        putBits(mode, 3);
        putBits(plainLengthBits, 32);
        var encryptedBits = encrypted.length * 8;
        for (i = 0; i < encryptedBits; i++) {
            putBit((encrypted[i >> 3] >> (i & 7)) & 1);
        }

        for (i = 0; i < refs.length; i++) {
            var block = refs[i][0];
            var k = refs[i][1];
            var value = block[k] | 0;
            if ((Math.abs(value) % 2) === parities[i]) continue;
            var magnitude = value < 0 ? -value : value;
            var next = (magnitude & ~1) | parities[i];
            if (next === 0) next = 2;
            block[k] = value < 0 ? -next : next;
        }
    }

    /* ------------------------------------ steghide carriers for the hide side
     * Each carrier exposes its embedded values plus a setter that writes a value back, so
     * the writer shares the reader's vertex arithmetic.
     */
    function steghideCarrierRefs(kind, bytes) {
        if (kind === "BMP") {
            if (bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) fail("Steghide's BMP reader needs a Windows bitmap.");
            var dataOffset = readLE32(bytes, 10);
            var headerSize = readLE32(bytes, 14);
            var width, height, bpp;
            if (headerSize === 40) {
                width = readLE32(bytes, 18) | 0;
                height = readLE32(bytes, 22) | 0;
                bpp = readLE16(bytes, 28);
            } else if (headerSize === 12) {
                width = readLE16(bytes, 18);
                height = readLE16(bytes, 20);
                bpp = readLE16(bytes, 24);
            } else {
                fail("This BMP header is not one steghide reads.");
            }
            if (width <= 0 || height <= 0) fail("This BMP has unsupported dimensions.");
            if (bpp !== 8 && bpp !== 24) {
                fail("Steghide Hide writes 8- and 24-bit BMP carriers only (1- and 4-bit bitmaps are read only).");
            }
            var rowBytes = Math.ceil(width * bpp / 8);
            var stride = (rowBytes + 3) & ~3;
            if (dataOffset + stride * height > bytes.length) fail("This BMP is truncated before the end of its pixel rows.");
            var count = width * height;
            var values = new Uint8Array(count);
            var x, y, at;
            if (bpp === 24) {
                for (y = 0; y < height; y++) {
                    at = dataOffset + y * stride;
                    for (x = 0; x < width; x++, at += 3) {
                        var red = bytes[at + 2] & 1;
                        values[y * width + x] = (((red ^ (bytes[at + 1] & 1)) << 1) | (red ^ (bytes[at] & 1)));
                    }
                }
                return {
                    values: values, samplesPerVertex: 2, modulus: 4, label: "BMP",
                    setValue: function (index, value) {
                        var row = Math.floor(index / width);
                        var col = index - row * width;
                        var p = dataOffset + row * stride + col * 3;
                        var r = bytes[p + 2] & 1;
                        bytes[p + 1] = (bytes[p + 1] & 0xfe) | (r ^ ((value >> 1) & 1));
                        bytes[p] = (bytes[p] & 0xfe) | (r ^ (value & 1));
                    }
                };
            }
            for (y = 0; y < height; y++) {
                at = dataOffset + y * stride;
                for (x = 0; x < width; x++) values[y * width + x] = bytes[at + x] & 3;
            }
            return {
                values: values, samplesPerVertex: 3, modulus: 4, label: "BMP",
                setValue: function (index, value) {
                    var row = Math.floor(index / width);
                    var col = index - row * width;
                    var p = dataOffset + row * stride + col;
                    bytes[p] = (bytes[p] & 0xfc) | (value & 3);
                }
            };
        }

        if (kind === "WAV" || kind === "AU") {
            var wave = kind === "WAV";
            var start, sampleBytes, total, span;
            if (wave) {
                if (bytes.length < 12 || wavFourCC(bytes, 0) !== "RIFF" || wavFourCC(bytes, 8) !== "WAVE") {
                    fail("Steghide's WAV reader needs a RIFF/WAVE file.");
                }
                var fmt = null;
                var dataAt = -1;
                var dataSize = 0;
                var cursor = 12;
                while (cursor + 8 <= bytes.length) {
                    var id = wavFourCC(bytes, cursor);
                    var size = readLE32(bytes, cursor + 4);
                    var chunkStart = cursor + 8;
                    if (chunkStart + size > bytes.length) fail("The WAV file is truncated inside its \"" + id + "\" chunk.");
                    if (id === "fmt " && !fmt) {
                        if (readLE16(bytes, chunkStart) !== 1) fail("Steghide reads plain PCM WAV files only.");
                        fmt = {
                            channels: readLE16(bytes, chunkStart + 2),
                            blockAlign: readLE16(bytes, chunkStart + 12),
                            bits: readLE16(bytes, chunkStart + 14)
                        };
                        if (fmt.bits !== 8 && fmt.bits !== 16) fail("Steghide writes 8- or 16-bit PCM WAV carriers only.");
                    } else if (id === "data" && dataAt < 0) {
                        dataAt = chunkStart;
                        dataSize = size;
                    }
                    cursor = chunkStart + size + (size & 1);
                }
                if (!fmt || dataAt < 0) fail("The WAV file has no fmt or data chunk.");
                start = dataAt;
                sampleBytes = fmt.bits / 8;
                total = Math.floor(dataSize / sampleBytes);
            } else {
                if (bytes.length < 24 || bytes[0] !== 0x2e || bytes[1] !== 0x73 || bytes[2] !== 0x6e || bytes[3] !== 0x64) {
                    fail("Steghide's AU reader needs a Sun/NeXT audio file.");
                }
                var encoding = readBE32(bytes, 12);
                var bitsPer = encoding === 1 ? 8 : encoding === 2 ? 8 : encoding === 3 ? 16 : 0;
                if (!bitsPer) fail("Steghide reads mu-law, 8-bit and 16-bit PCM AU files only.");
                start = readBE32(bytes, 4);
                sampleBytes = bitsPer / 8;
                var dataLength = readBE32(bytes, 8);
                span = bytes.length - start;
                if (dataLength !== 0xffffffff && dataLength < span) span = dataLength;
                total = Math.floor(span / sampleBytes);
            }
            if (!total) fail("This carrier has no complete samples.");
            var carrierValues = new Uint8Array(total);
            var lastByteOffset = wave ? 0 : sampleBytes - 1;
            for (var i = 0; i < total; i++) {
                carrierValues[i] = bytes[start + i * sampleBytes + lastByteOffset] & 1;
            }
            return {
                values: carrierValues, samplesPerVertex: 2, modulus: 2, label: kind,
                setValue: function (index, value) {
                    var p = start + index * sampleBytes + lastByteOffset;
                    bytes[p] = (bytes[p] & 0xfe) | (value & 1);
                }
            };
        }
        fail("Steghide Hide writes JPEG, BMP, WAV and AU covers.");
    }

    // The generic embedder: build the EmbData bit stream, then place each value's low
    // bits through the passphrase selector's vertices, adjusting one sample when a
    // vertex does not already read back the wanted value.
    async function steghideEmbedInto(carrier, passphrase, payload, noEncryption) {
        var values = carrier.values;
        var samplesPerVertex = carrier.samplesPerVertex;
        var modulus = carrier.modulus;
        var bitsPerValue = modulus > 2 ? 2 : 1;
        var selector = steghideSelector(values.length, passphrase);
        var at = 0;

        var plain = [];
        var bitPos = 0;
        function pushBits(value, count) {
            for (var j = 0; j < count; j++) {
                if (bitPos % 8 === 0) plain.push(0);
                plain[plain.length - 1] |= ((value >>> j) & 1) << (bitPos % 8);
                bitPos++;
            }
        }
        pushBits(0, 1);
        pushBits(1, 1);
        pushBits(steghideCrc32(payload) >>> 0, 32);
        var name = "payload.bin";
        for (var n = 0; n < name.length; n++) pushBits(name.charCodeAt(n), 8);
        pushBits(0, 8);
        for (n = 0; n < payload.length; n++) pushBits(payload[n], 8);
        var plainLengthBits = bitPos;
        var plainBytes = Uint8Array.from(plain);

        var encrypted;
        var algorithm = 0;
        var mode = 1;
        if (!noEncryption) {
            algorithm = 2;
            mode = 1;
            var key = steghideKey(passphrase, 32);
            var padded = new Uint8Array(Math.ceil(plainBytes.length / 16) * 16);
            padded.set(plainBytes, 0);
            var iv = new Uint8Array(16);
            var source = typeof globalThis !== "undefined" ? globalThis.crypto : null;
            if (source && typeof source.getRandomValues === "function") source.getRandomValues(iv);
            var cipher = CF_HIDE.aesCbcEncrypt(padded, key, iv);
            encrypted = new Uint8Array(16 + cipher.length);
            encrypted.set(iv, 0);
            encrypted.set(cipher, 16);
        } else {
            encrypted = plainBytes;
        }

        var outBits = [];
        function emit(value, count) {
            for (var j = 0; j < count; j++) outBits.push((value >>> j) & 1);
        }
        emit(0x73688d, 24);
        emit(0, 1);
        emit(algorithm, 5);
        emit(mode, 3);
        emit(plainLengthBits, 32);
        for (var i = 0; i < encrypted.length * 8; i++) outBits.push((encrypted[i >> 3] >> (i & 7)) & 1);

        var bitIndex = 0;
        while (bitIndex < outBits.length) {
            if (at + samplesPerVertex >= values.length) {
                fail("This " + (carrier.label || "carrier") + " is too short to contain the whole steghide payload.");
            }
            var first = selector.next();
            var sum = values[first];
            for (var k = 1; k < samplesPerVertex; k++) sum += values[selector.next()];
            at += samplesPerVertex;
            var current = sum % modulus;
            var want = 0;
            for (k = 0; k < bitsPerValue; k++) {
                if (bitIndex < outBits.length) want |= outBits[bitIndex++] << k;
            }
            if (want === current) continue;
            var delta = (want - current + modulus) % modulus;
            var next = (values[first] + delta) % modulus;
            values[first] = next;
            carrier.setValue(first, next);
        }
    }

    function steghideJpegCarrier(decoded) {
        var refs = steghideJpegRefs(decoded);
        if (refs.length < 3) fail("This JPEG has too few non-zero DCT coefficients for a steghide payload.");
        var values = new Uint8Array(refs.length);
        for (var i = 0; i < refs.length; i++) values[i] = Math.abs(refs[i][0][refs[i][1]] | 0) % 2;
        return {
            values: values, samplesPerVertex: 3, modulus: 2, label: "JPEG",
            setValue: function (index, value) {
                var block = refs[index][0];
                var k = refs[index][1];
                var current = block[k] | 0;
                if ((Math.abs(current) % 2) === value) return;
                var magnitude = current < 0 ? -current : current;
                var next = (magnitude & ~1) | (value & 1);
                if (next === 0) next = 2;
                block[k] = current < 0 ? -next : next;
            }
        };
    }

    async function steghideEncodeJpeg(decoded, passphrase, payload, noEncryption) {
        await steghideEmbedInto(steghideJpegCarrier(decoded), passphrase, payload, noEncryption);
    }

    async function steghideDecode(carrier, passphrase) {
        var readBit = steghideBitReader(carrier, passphrase);
        var magic = steghideReadBits(readBit, 24);
        if (magic !== 0x73688d) {
            fail("No steghide payload was found with that passphrase.");
        }
        var version = 0;
        while (readBit() === 1) {
            version++;
            if (version > 8) fail("The steghide header has an invalid version count.");
        }
        if (version !== 0) {
            fail("This steghide embedding uses format version " + version + ", which this decoder does not support.");
        }
        var algorithm = steghideReadBits(readBit, 5);
        var mode = steghideReadBits(readBit, 3);
        if (algorithm >= STEGHIDE_ALGORITHMS.length) {
            fail("The steghide header names an unknown cipher index " + algorithm + ".");
        }
        if (mode >= STEGHIDE_MODES.length) {
            fail("The steghide header names an unknown cipher mode index " + mode + ".");
        }
        var algorithmName = STEGHIDE_ALGORITHMS[algorithm];
        var modeName = STEGHIDE_MODES[mode];
        var blockSize = STEGHIDE_BLOCK_SIZES[algorithm] || 0;
        var keySize = STEGHIDE_KEY_SIZES[algorithm] || 0;
        var isStream = !!STEGHIDE_STREAM_ALGORITHMS[algorithm];
        if (algorithm !== 0 && !keySize) {
            fail("The steghide header names cipher \"" + algorithmName + "\", which this decoder does not implement.");
        }
        if (isStream && mode !== 7) {
            fail("This steghide carrier uses " + algorithmName + "." + modeName +
                "; " + algorithmName + " is a stream cipher and only supports the stream mode.");
        }
        if (!isStream && blockSize && mode === 7) {
            fail("This steghide carrier uses " + algorithmName + ".stream; libmcrypt does not allow the stream mode with a block cipher.");
        }
        var plainBits = steghideReadBits(readBit, 32);
        if (Math.ceil(plainBits / 8) > MAX_OUTPUT) {
            fail("The steghide payload is larger than this page will decode.");
        }
        // Encryption pads the plaintext to a whole block and prefixes the IV
        // unless the mode is ECB. The block size comes from the cipher name.
        var streamIvSize = STEGHIDE_STREAM_IV_SIZES[algorithm] || 0;
        var encryptedBits = plainBits;
        if (algorithm !== 0 && !isStream) {
            var blockBits = blockSize * 8;
            encryptedBits = (mode === 0 ? 0 : blockBits) + Math.ceil(plainBits / blockBits) * blockBits;
        } else if (algorithm !== 0 && isStream) {
            // steghide pads the plaintext to a whole byte before a stream
            // cipher, and byte-substitution ciphers (Enigma) need those padding
            // bits in the final ciphertext byte even though they are truncated
            // from the plaintext afterwards. Panama's module also has a 32-byte
            // IV, which steghide prepends in stream mode.
            encryptedBits = streamIvSize * 8 + Math.ceil(plainBits / 8) * 8;
        }
        var encryptedBytes = Math.ceil(encryptedBits / 8);
        if (encryptedBytes > MAX_OUTPUT) {
            fail("The steghide payload is larger than this page will decode.");
        }
        var encrypted = new Uint8Array(encryptedBytes);
        for (var i = 0; i < encryptedBits; i++) {
            encrypted[i >> 3] |= readBit() << (i & 7);
        }

        var plain = encrypted;
        var plainLength = plainBits;
        if (algorithm !== 0) {
            var key = steghideKey(passphrase, keySize);
            if (isStream) {
                var streamIv = streamIvSize ? encrypted.subarray(0, streamIvSize) : null;
                var streamCiphertext = streamIvSize ? encrypted.subarray(streamIvSize) : encrypted;
                if (algorithm === 19) plain = steghideEnigmaDecrypt(streamCiphertext, key);
                else if (algorithm === 20) plain = steghideArcfourDecrypt(streamCiphertext, key);
                else if (algorithm === 21) plain = steghidePanamaDecrypt(streamCiphertext, key, streamIv);
                else if (algorithm === 22) plain = steghideWakeDecrypt(streamCiphertext, key);
                else fail("The steghide header names an unsupported stream cipher index " + algorithm + ".");
            } else {
                var iv = null;
                var cipherText = encrypted;
                if (mode !== 0) {
                    if (encrypted.length < blockSize) fail("The steghide ciphertext is too short to contain an IV.");
                    iv = encrypted.subarray(0, blockSize);
                    cipherText = encrypted.subarray(blockSize);
                }
                if (algorithm === 1) plain = steghideTwofishDecrypt(cipherText, key, iv, mode);
                else if (algorithm === 2 || algorithm === 3 || algorithm === 4) {
                    plain = steghideRijndaelDecrypt(cipherText, key, iv, mode, blockSize);
                } else if (algorithm === 5) plain = steghideSaferPlusDecrypt(cipherText, key, iv, mode);
                else if (algorithm === 6) plain = steghideRc2Decrypt(cipherText, key, iv, mode);
                else if (algorithm === 7) plain = steghideXteaDecrypt(cipherText, key, iv, mode);
                else if (algorithm === 8) plain = steghideSerpentDecrypt(cipherText, key, iv, mode);
                else if (algorithm === 9) plain = steghideSaferSk64Decrypt(cipherText, key, iv, mode);
                else if (algorithm === 10) plain = steghideSaferSk128Decrypt(cipherText, key, iv, mode);
                else if (algorithm === 11) plain = steghideCast256Decrypt(cipherText, key, iv, mode);
                else if (algorithm === 12) plain = steghideLoki97Decrypt(cipherText, key, iv, mode);
                else if (algorithm === 13) plain = steghideGostDecrypt(cipherText, key, iv, mode);
                else if (algorithm === 14) plain = steghideThreewayDecrypt(cipherText, key, iv, mode);
                else if (algorithm === 15) plain = steghideCast128Decrypt(cipherText, key, iv, mode);
                else if (algorithm === 16) plain = steghideBlowfishDecrypt(cipherText, key, iv, mode);
                else if (algorithm === 17) plain = steghideDesDecrypt(cipherText, key, iv, mode);
                else if (algorithm === 18) plain = steghideTripleDesDecrypt(cipherText, key, iv, mode);
                else fail("The steghide header names an unsupported cipher index " + algorithm + ".");
            }
        }

        var pos = 0;
        function plainBit() {
            if (pos >= plainLength) fail("The steghide header ended before the payload was complete.");
            var bit = (plain[pos >> 3] >> (pos & 7)) & 1;
            pos++;
            return bit;
        }
        function plainBitsValue(count) {
            var value = 0;
            for (var j = 0; j < count; j++) value |= plainBit() << j;
            return value >>> 0;
        }

        var compressed = plainBit();
        if (compressed) {
            var uncompressedBits = plainBitsValue(32);
            if (Math.ceil(uncompressedBits / 8) > MAX_OUTPUT) {
                fail("The uncompressed steghide payload is larger than this page will decode.");
            }
            plain = await steghideUncompress(plain, pos, plainLength, uncompressedBits);
            plainLength = uncompressedBits;
            pos = 0;
        }

        var checksum = plainBit();
        var expectedCrc = checksum ? plainBitsValue(32) : 0;
        var nameLength = 0;
        var nameBytes = [];
        while (true) {
            var ch = plainBitsValue(8);
            if (ch === 0) break;
            nameLength++;
            nameBytes.push(ch);
            if (nameLength > 4096) fail("The steghide file name is unreasonably long.");
        }
        var fileName = nameBytes.length ? utf8Decode(new Uint8Array(nameBytes)) : "";

        var remaining = plainLength - pos;
        if (remaining < 0 || remaining % 8 !== 0) {
            fail("The embedded steghide data has an invalid length.");
        }
        var dataLength = remaining / 8;
        if (dataLength > MAX_OUTPUT) fail("The steghide payload is larger than this page will decode.");
        var data = new Uint8Array(dataLength);
        for (i = 0; i < dataLength; i++) data[i] = plainBitsValue(8);
        if (checksum && steghideCrc32(data) !== expectedCrc) {
            fail("The steghide CRC32 checksum failed; the payload is probably corrupt.");
        }
        return {data: data, fileName: fileName};
    }

    async function steghideFromJpeg(input, passphrase) {
        var bytes = toBytes(input);
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            fail("Steghide needs a JPEG file (no SOI marker).");
        }
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            fail("Could not read the JPEG's DCT coefficients: " + (err && err.message ? err.message : err));
        }
        return steghideDecode(steghideJpegSamples(decoded), passphrase);
    }

    async function steghideFromCarrier(input, passphrase) {
        var bytes = toBytes(input);
        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
            return steghideFromJpeg(bytes, passphrase);
        }
        if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
            return steghideDecode(steghideBmpSamples(bytes), passphrase);
        }
        if (bytes.length >= 12 && wavFourCC(bytes, 0) === "RIFF" && wavFourCC(bytes, 8) === "WAVE") {
            return steghideDecode(steghideWavSamples(bytes), passphrase);
        }
        if (bytes.length >= 4 && bytes[0] === 0x2e && bytes[1] === 0x73 && bytes[2] === 0x6e && bytes[3] === 0x64) {
            return steghideDecode(steghideAuSamples(bytes), passphrase);
        }
        fail("Steghide needs a JPEG, BMP, WAV or AU carrier (no recognised file signature).");
    }

    async function steghideExtract(input, passphrase) {
        var result = await steghideFromCarrier(input, passphrase);
        return toNamedFile(result.data, result.fileName, "steghide-extracted.bin");
    }

    /* ------------------------------------------------------------- AES-256
     * StegFS uses libgcrypt's CBC mode with no padding and keeps the CBC
     * chaining state across the blocks of one file copy. WebCrypto's AES-CBC
     * always applies and strips PKCS#7 padding, so decrypting a StegFS block
     * with it fails unless the random tail happens to look like padding. A
     * compact raw AES-256 decryptor keeps the format exact. The S-box and the
     * key schedule are the FIPS-197 ones; only decryption is needed.
     */
    var AES_SBOX = new Uint8Array([
        0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe, 0xd7, 0xab, 0x76,
        0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4, 0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0,
        0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7, 0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15,
        0x04, 0xc7, 0x23, 0xc3, 0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75,
        0x09, 0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3, 0x2f, 0x84,
        0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe, 0x39, 0x4a, 0x4c, 0x58, 0xcf,
        0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85, 0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8,
        0x51, 0xa3, 0x40, 0x8f, 0x92, 0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2,
        0xcd, 0x0c, 0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19, 0x73,
        0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14, 0xde, 0x5e, 0x0b, 0xdb,
        0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2, 0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79,
        0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5, 0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08,
        0xba, 0x78, 0x25, 0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
        0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86, 0xc1, 0x1d, 0x9e,
        0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e, 0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf,
        0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42, 0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16
    ]);
    var AES_INV_SBOX = (function () {
        var table = new Uint8Array(256);
        for (var i = 0; i < 256; i++) table[AES_SBOX[i]] = i;
        return table;
    })();

    function aesXtime(value) {
        return ((value << 1) ^ ((value & 0x80) ? 0x1b : 0)) & 0xff;
    }

    function aesSubWord(word) {
        return (AES_SBOX[(word >>> 24) & 0xff] << 24) |
            (AES_SBOX[(word >>> 16) & 0xff] << 16) |
            (AES_SBOX[(word >>> 8) & 0xff] << 8) |
            AES_SBOX[word & 0xff];
    }

    function aesExpandKeySize(key, columns) {
        if (!columns) columns = 4;
        var nk = key.length >> 2;
        if (nk !== 4 && nk !== 6 && nk !== 8) fail("AES needs a 16-, 24- or 32-byte key.");
        // Rijndael's round count and expanded-key length follow the larger of
        // the key and block lengths; AES is the columns = 4 case.
        var rounds = Math.max(nk, columns) + 6;
        var total = columns * (rounds + 1);
        var words = new Uint32Array(total);
        for (var i = 0; i < nk; i++) words[i] = readBE32(key, i * 4);
        var rcon = 1;
        for (i = nk; i < total; i++) {
            var temp = words[i - 1];
            if (i % nk === 0) {
                temp = aesSubWord(((temp << 8) | (temp >>> 24)) >>> 0) ^ (rcon << 24);
                rcon = aesXtime(rcon);
            } else if (nk > 6 && i % nk === 4) {
                temp = aesSubWord(temp);
            }
            words[i] = (words[i - nk] ^ temp) >>> 0;
        }
        return words;
    }

    function aesExpandKey(key) {
        if (key.length !== 32) fail("StegFS needs a 32-byte AES-256 key.");
        return aesExpandKeySize(key);
    }

    function aesAddRoundKey(state, words, round, columns) {
        if (!columns) columns = state.length >> 2;
        for (var column = 0; column < columns; column++) {
            var word = words[round * columns + column];
            var at = column * 4;
            state[at] ^= (word >>> 24) & 0xff;
            state[at + 1] ^= (word >>> 16) & 0xff;
            state[at + 2] ^= (word >>> 8) & 0xff;
            state[at + 3] ^= word & 0xff;
        }
    }

    // Rijndael's row offsets are 0,1,2,3 for 128- and 192-bit blocks and
    // 0,1,3,4 for the 256-bit block (FIPS-197 is the four-column case).
    function aesShiftRows(state, columns) {
        if (!columns) columns = state.length >> 2;
        var shifts = columns === 8 ? [0, 1, 3, 4] : [0, 1, 2, 3];
        var copy = new Uint8Array(state);
        for (var row = 0; row < 4; row++) {
            for (var column = 0; column < columns; column++) {
                state[row + 4 * column] = copy[row + 4 * ((column + shifts[row]) % columns)];
            }
        }
    }

    function aesInvShiftRows(state, columns) {
        if (!columns) columns = state.length >> 2;
        var shifts = columns === 8 ? [0, 1, 3, 4] : [0, 1, 2, 3];
        var copy = new Uint8Array(state);
        for (var row = 0; row < 4; row++) {
            for (var column = 0; column < columns; column++) {
                state[row + 4 * column] = copy[row + 4 * ((column - shifts[row] + columns) % columns)];
            }
        }
    }

    function aesSubBytes(state) {
        for (var i = 0; i < state.length; i++) state[i] = AES_SBOX[state[i]];
    }

    function aesInvSubBytes(state) {
        for (var i = 0; i < state.length; i++) state[i] = AES_INV_SBOX[state[i]];
    }

    function aesGmul(a, b) {
        var product = 0;
        for (var i = 0; i < 8; i++) {
            if (b & 1) product ^= a;
            var high = a & 0x80;
            a = (a << 1) & 0xff;
            if (high) a ^= 0x1b;
            b >>>= 1;
        }
        return product & 0xff;
    }

    function aesMixColumns(state, columns) {
        if (!columns) columns = state.length >> 2;
        for (var col = 0; col < columns; col++) {
            var at = col * 4;
            var a0 = state[at], a1 = state[at + 1], a2 = state[at + 2], a3 = state[at + 3];
            state[at] = aesXtime(a0) ^ (aesXtime(a1) ^ a1) ^ a2 ^ a3;
            state[at + 1] = a0 ^ aesXtime(a1) ^ (aesXtime(a2) ^ a2) ^ a3;
            state[at + 2] = a0 ^ a1 ^ aesXtime(a2) ^ (aesXtime(a3) ^ a3);
            state[at + 3] = (aesXtime(a0) ^ a0) ^ a1 ^ a2 ^ aesXtime(a3);
        }
    }

    function aesInvMixColumns(state, columns) {
        if (!columns) columns = state.length >> 2;
        for (var col = 0; col < columns; col++) {
            var at = col * 4;
            var a0 = state[at], a1 = state[at + 1], a2 = state[at + 2], a3 = state[at + 3];
            state[at] = aesGmul(a0, 14) ^ aesGmul(a1, 11) ^ aesGmul(a2, 13) ^ aesGmul(a3, 9);
            state[at + 1] = aesGmul(a0, 9) ^ aesGmul(a1, 14) ^ aesGmul(a2, 11) ^ aesGmul(a3, 13);
            state[at + 2] = aesGmul(a0, 13) ^ aesGmul(a1, 9) ^ aesGmul(a2, 14) ^ aesGmul(a3, 11);
            state[at + 3] = aesGmul(a0, 11) ^ aesGmul(a1, 13) ^ aesGmul(a2, 9) ^ aesGmul(a3, 14);
        }
    }

    function aesDecryptBlockRounds(block, roundKeys, rounds, columns) {
        if (!columns) columns = block.length >> 2;
        var state = new Uint8Array(block);
        aesAddRoundKey(state, roundKeys, rounds, columns);
        for (var round = rounds - 1; round >= 1; round--) {
            aesInvShiftRows(state, columns);
            aesInvSubBytes(state);
            aesAddRoundKey(state, roundKeys, round, columns);
            aesInvMixColumns(state, columns);
        }
        aesInvShiftRows(state, columns);
        aesInvSubBytes(state);
        aesAddRoundKey(state, roundKeys, 0, columns);
        return state;
    }

    function aesEncryptBlockRounds(block, roundKeys, rounds, columns) {
        if (!columns) columns = block.length >> 2;
        var state = new Uint8Array(block);
        aesAddRoundKey(state, roundKeys, 0, columns);
        for (var round = 1; round < rounds; round++) {
            aesSubBytes(state);
            aesShiftRows(state, columns);
            aesMixColumns(state, columns);
            aesAddRoundKey(state, roundKeys, round, columns);
        }
        aesSubBytes(state);
        aesShiftRows(state, columns);
        aesAddRoundKey(state, roundKeys, rounds, columns);
        return state;
    }

    function aesDecryptBlock(block, roundKeys) {
        return aesDecryptBlockRounds(block, roundKeys, 14);
    }

    function aesEncryptBlock(block, roundKeys) {
        return aesEncryptBlockRounds(block, roundKeys, 14);
    }

    // Raw CBC: no padding is added, removed or checked. The caller keeps the
    // returned next Iv when a file's data blocks continue one cipher stream.
    function aes256CbcDecrypt(ciphertext, key, iv) {
        if (!ciphertext.length || ciphertext.length % 16) fail("The StegFS AES data is not a whole number of blocks.");
        var roundKeys = aesExpandKey(key);
        var out = new Uint8Array(ciphertext.length);
        var previous = iv;
        for (var offset = 0; offset < ciphertext.length; offset += 16) {
            var block = ciphertext.subarray(offset, offset + 16);
            var plain = aesDecryptBlock(block, roundKeys);
            for (var i = 0; i < 16; i++) out[offset + i] = plain[i] ^ previous[i];
            previous = block;
        }
        return out;
    }

    function aesRijndaelCbcDecrypt(ciphertext, key, iv) {
        if (!ciphertext.length || ciphertext.length % 16) {
            fail("The steghide ciphertext is not a whole number of 16-byte blocks.");
        }
        if (!iv || iv.length !== 16) fail("The steghide IV is not 16 bytes.");
        var roundKeys = aesExpandKeySize(key);
        var rounds = (key.length >> 2) + 6;
        var out = new Uint8Array(ciphertext.length);
        var previous = iv;
        for (var offset = 0; offset < ciphertext.length; offset += 16) {
            var block = ciphertext.subarray(offset, offset + 16);
            var plain = aesDecryptBlockRounds(block, roundKeys, rounds);
            for (var i = 0; i < 16; i++) out[offset + i] = plain[i] ^ previous[i];
            previous = block;
        }
        return out;
    }

    /* -------------------------------------------------------------- UTF-8
     * Small byte helpers shared by the StegFS hashes and key derivations.
     */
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

    function equalBytes(a, b) {
        if (a.length !== b.length) return false;
        for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    function readU64BE(bytes, offset) {
        var value = 0n;
        for (var i = 0; i < 8; i++) value = (value << 8n) | BigInt(bytes[offset + i]);
        return value;
    }

    function readU64LE(bytes, offset) {
        var value = 0n;
        for (var i = 7; i >= 0; i--) value = (value << 8n) | BigInt(bytes[offset + i]);
        return value;
    }

    function stegfsNormalize(value, blocks) {
        var reduced = value % BigInt(blocks);
        return Number(reduced);
    }

    function webCryptoSubtle() {
        var webCrypto = typeof globalThis !== "undefined" ? globalThis.crypto : null;
        if (!webCrypto || !webCrypto.subtle) fail("This browser cannot run this steganography decoder (Web Crypto is missing).");
        return webCrypto.subtle;
    }

    async function sha256(bytes) {
        return new Uint8Array(await webCryptoSubtle().digest("SHA-256", bytes));
    }

    async function sha512(bytes) {
        return new Uint8Array(await webCryptoSubtle().digest("SHA-512", bytes));
    }

    async function pbkdf2Sha1(seed, salt, iterations, length) {
        var subtle = webCryptoSubtle();
        var material = await subtle.importKey("raw", seed, "PBKDF2", false, ["deriveBits"]);
        return new Uint8Array(await subtle.deriveBits(
            {name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-1"},
            material, length * 8
        ));
    }

    async function pbkdf2Sha256(seed, salt, iterations, length) {
        var subtle = webCryptoSubtle();
        var material = await subtle.importKey("raw", seed, "PBKDF2", false, ["deriveBits"]);
        return new Uint8Array(await subtle.deriveBits(
            {name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256"},
            material, length * 8
        ));
    }

    async function pbkdf2Sha512(seed, salt, iterations, length) {
        var subtle = webCryptoSubtle();
        var material = await subtle.importKey("raw", seed, "PBKDF2", false, ["deriveBits"]);
        return new Uint8Array(await subtle.deriveBits(
            {name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-512"},
            material, length * 8
        ));
    }

    async function hmacSha256(key, data) {
        var subtle = webCryptoSubtle();
        var material = await subtle.importKey("raw", key, {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
        return new Uint8Array(await subtle.sign("HMAC", material, data));
    }

    /* --------------------------------------------------------------- StegFS
     * A 2015.08/202X.XX StegFS volume is a sequence of 2,048-byte blocks. A
     * hidden file has no directory entry: SHA-512 of its directory path and
     * name (rotated one byte for each copy) gives the little-endian block
     * numbers to try for its inode. The AES-256 key is SHA-256 of
     * path+name+password in 2015.08, or PBKDF2-HMAC-SHA-256 over
     * SHA-256(name+password) with SHA-256(path) as salt in 202X.XX. The IV is
     * SHA-256(password+name+path+copyNumber). Each block's first 32 bytes are
     * a plaintext path hash; the rest is one continuous raw-CBC stream, with
     * the SHA-256 of the 1,976-byte data area stored after it. Inode data
     * holds the file size, one first-data-block address per copy, an optional
     * HMAC, and up to (1,976-headerOffset) inline bytes.
     */
    var STEGFS_BLOCK_SIZE = 2048;
    var STEGFS_PATH_BYTES = 32;
    var STEGFS_DATA_BYTES = 1976;
    var STEGFS_HASH_BYTES = 32;
    var STEGFS_NEXT_BYTES = 8;
    var STEGFS_MAGIC_0 = 0x5287505e71e039dfn;
    var STEGFS_MAGIC_1 = 0xebccb02ab09ba26fn;
    var STEGFS_MAGIC_2 = 0x089e07f0da733557n;
    var STEGFS_MAGIC_201508_2 = 0x8c9b291a9e55c137n;
    var STEGFS_MAGIC_201001_0 = 0xa157afa602cc9d1bn;
    var STEGFS_MAGIC_201001_1 = 0x33be2b298b76f2acn;
    var STEGFS_MAGIC_201001_2 = 0xc903284d7c593af6n;

    function stegfsText(bytes) {
        var out = "";
        for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    }

    function stegfsSplitPath(value) {
        var path = value == null ? "" : String(value).trim();
        if (!path) fail("Enter the hidden file's path inside the StegFS volume, for example /notes.txt.");
        if (path.charAt(0) !== "/") path = "/" + path;
        if (path.length > 1 && path.charAt(path.length - 1) === "/") {
            fail("The StegFS path must name a file, not end with a slash.");
        }
        var slash = path.lastIndexOf("/");
        var name = path.slice(slash + 1);
        if (!name) fail("Enter the hidden file's full path inside the StegFS volume, for example /notes.txt.");
        return {path: slash === 0 ? "/" : path.slice(0, slash), name: name};
    }

    function stegfsParseSuperblock(bytes) {
        if (bytes.length < 2 * STEGFS_BLOCK_SIZE || bytes.length % STEGFS_BLOCK_SIZE) {
            fail("A StegFS volume must be a whole number of 2,048-byte blocks (at least two).");
        }
        var magic0 = readU64BE(bytes, STEGFS_PATH_BYTES + STEGFS_DATA_BYTES);
        var magic1 = readU64BE(bytes, STEGFS_PATH_BYTES + STEGFS_DATA_BYTES + 8);
        var magic2 = readU64BE(bytes, STEGFS_PATH_BYTES + STEGFS_DATA_BYTES + 16);
        if (magic0 === STEGFS_MAGIC_201001_0 && magic1 === STEGFS_MAGIC_201001_1 && magic2 === STEGFS_MAGIC_201001_2) {
            fail("This is the older 2010.01 StegFS format, which this node cannot read. Recover it with StegFS 2010.01 first.");
        }
        if (magic0 !== STEGFS_MAGIC_0 || magic1 !== STEGFS_MAGIC_1) {
            fail("Not a StegFS volume: the superblock signature is missing.");
        }
        var data = bytes.subarray(STEGFS_PATH_BYTES, STEGFS_PATH_BYTES + STEGFS_DATA_BYTES);
        var tags;
        var offset;
        if (magic2 === STEGFS_MAGIC_201508_2) {
            tags = 8;
            offset = 0;
        } else if (magic2 === STEGFS_MAGIC_2) {
            if (data.length < 8) fail("The StegFS superblock is too short for its tag count.");
            tags = Number(readU64BE(data, 0));
            offset = 8;
        } else {
            fail("Not a StegFS volume: the superblock layout version is unknown.");
        }
        if (tags > 16) fail("The StegFS superblock has an invalid tag count.");
        var values = {};
        for (var index = 0; index < tags; index++) {
            if (offset + 3 > data.length) fail("The StegFS superblock ends in the middle of a tag.");
            var tag = data[offset++];
            var length = (data[offset] << 8) | data[offset + 1];
            offset += 2;
            if (offset + length > data.length) fail("A StegFS superblock tag runs past the end of the block.");
            values[tag] = data.subarray(offset, offset + length);
            offset += length;
        }
        function value(tag) { return values[tag] == null ? null : values[tag]; }
        function text(tag) { var v = value(tag); return v == null ? "" : stegfsText(v); }
        var stegfs = value(0);
        if (!stegfs || stegfsText(stegfs) !== "stegfs") fail("Not a StegFS volume: the filesystem name tag is missing.");
        var version = text(1);
        if (version !== "2015.08" && version !== "202X.XX") {
            fail("Unsupported StegFS format version \"" + version + "\". This node reads 2015.08 and 202X.XX.");
        }
        var cipher = text(2) || "RIJNDAEL256";
        if (!/^(?:RIJNDAEL|AES)256$/i.test(cipher)) {
            fail("This StegFS volume uses cipher \"" + cipher + "\"; this node only reads the default AES-256 (RIJNDAEL256).");
        }
        var mode = text(4) || "CBC";
        if (mode.toUpperCase() !== "CBC") fail("This StegFS volume uses \"" + mode + "\" mode; this node only reads CBC.");
        var hash = text(3) || "SHA256";
        if (hash.toUpperCase() !== "SHA256") {
            fail("This StegFS volume uses hash \"" + hash + "\"; this node only reads SHA-256.");
        }
        var blockTag = value(5);
        var headerTag = value(6);
        if (!blockTag || blockTag.length !== 4) fail("The StegFS superblock has no valid block size.");
        if (!headerTag || headerTag.length !== 4) fail("The StegFS superblock has no valid header offset.");
        var blocksize = readBE32(blockTag, 0);
        var headOffset = readBE32(headerTag, 0);
        if (blocksize !== STEGFS_BLOCK_SIZE) fail("Unsupported StegFS block size " + blocksize + ".");
        var copies = 8;
        var copyTag = value(7);
        if (copyTag) {
            if (version === "202X.XX") {
                if (copyTag.length !== 1) fail("The StegFS copy count has an invalid length.");
                copies = copyTag[0];
            } else {
                if (copyTag.length !== 4) fail("The StegFS copy count has an invalid length.");
                copies = readBE32(copyTag, 0);
            }
        }
        if (!copies || copies > 64) fail("The StegFS volume has an invalid number of file copies.");
        if (headOffset > STEGFS_DATA_BYTES || headOffset < (copies + 1) * 8 + STEGFS_HASH_BYTES) {
            fail("The StegFS volume has an invalid inline-data offset.");
        }
        var kdf = 32768;
        var kdfTag = value(9);
        if (kdfTag) {
            if (kdfTag.length !== 8) fail("The StegFS key-derivation count has an invalid length.");
            kdf = Number(readU64BE(kdfTag, 0));
            if (!Number.isSafeInteger(kdf) || kdf <= 0) fail("The StegFS key-derivation count is invalid.");
        }
        var totalBlocks = bytes.length / STEGFS_BLOCK_SIZE;
        var next = readU64BE(bytes, STEGFS_BLOCK_SIZE - STEGFS_NEXT_BYTES);
        if (next !== BigInt(totalBlocks)) {
            fail("The StegFS volume size does not match its superblock (it may be truncated or resized).");
        }
        var mac = text(8) || "HMAC_SHA256";
        if (version === "202X.XX" && !/^HMAC[-_]SHA256$/i.test(mac)) {
            fail("This StegFS volume uses MAC \"" + mac + "\"; this node only reads HMAC-SHA-256.");
        }
        return {
            version: version,
            copies: copies,
            headOffset: headOffset,
            kdf: kdf,
            mac: mac,
            totalBlocks: totalBlocks
        };
    }

    async function stegfsReadBlock(bytes, index, key, state, pathHash, root) {
        if (!Number.isInteger(index) || index <= 0 || index >= state.blocks) return null;
        var offset = index * STEGFS_BLOCK_SIZE;
        var raw = bytes.subarray(offset, offset + STEGFS_BLOCK_SIZE);
        if (!root && !equalBytes(raw.subarray(0, STEGFS_PATH_BYTES), pathHash)) return null;
        var ciphertext = raw.subarray(STEGFS_PATH_BYTES);
        var plain = aes256CbcDecrypt(ciphertext, key, state.iv);
        state.iv = ciphertext.subarray(ciphertext.length - 16);
        var blockData = plain.subarray(0, STEGFS_DATA_BYTES);
        var storedHash = plain.subarray(STEGFS_DATA_BYTES, STEGFS_DATA_BYTES + STEGFS_HASH_BYTES);
        if (!equalBytes(await sha256(blockData), storedHash)) return null;
        return {data: blockData, next: readU64BE(plain, STEGFS_DATA_BYTES + STEGFS_HASH_BYTES)};
    }

    async function stegfsTryCopy(bytes, config, key, macKey, pathHash, root, iv, inodeIndex, copyIndex) {
        var inodeState = {iv: iv, blocks: config.totalBlocks};
        var inode = await stegfsReadBlock(bytes, inodeIndex, key, inodeState, pathHash, root);
        if (!inode) return null;
        var sizeBig = inode.next;
        if (sizeBig > BigInt(bytes.length) || sizeBig > BigInt(MAX_OUTPUT)) return null;
        var size = Number(sizeBig);
        if (!Number.isSafeInteger(size)) return null;
        var inlineCapacity = STEGFS_DATA_BYTES - config.headOffset;
        var inline = Math.min(size, inlineCapacity);
        var blocks = Math.ceil((size - inline) / STEGFS_DATA_BYTES);
        if (blocks > config.totalBlocks) return null;
        var out = new Uint8Array(size);
        if (inline) out.set(inode.data.subarray(config.headOffset, config.headOffset + inline), 0);
        var address = readU64BE(inode.data, (copyIndex + 1) * 8);
        var dataState = {iv: iv, blocks: config.totalBlocks};
        var at = inline;
        var macParts = null;
        if (config.version === "202X.XX") {
            macParts = new Uint8Array(blocks * STEGFS_DATA_BYTES);
        }
        for (var j = 0; j < blocks; j++) {
            var blockIndex = stegfsNormalize(address, config.totalBlocks);
            if (!blockIndex) return null;
            var block = await stegfsReadBlock(bytes, blockIndex, key, dataState, pathHash, root);
            if (!block) return null;
            var take = Math.min(STEGFS_DATA_BYTES, size - at);
            out.set(block.data.subarray(0, take), at);
            if (macParts) macParts.set(block.data, j * STEGFS_DATA_BYTES);
            at += take;
            address = block.next;
        }
        if (config.version === "202X.XX") {
            var macOffset = (config.copies + 1) * 8;
            var storedMac = inode.data.subarray(macOffset, macOffset + 32);
            if (storedMac.length !== 32 || !equalBytes(await hmacSha256(macKey, macParts), storedMac)) return null;
        }
        return out;
    }

    async function stegfsExtract(input, pathArg, passwordArg) {
        var bytes = toBytes(input);
        var config = stegfsParseSuperblock(bytes);
        var file = stegfsSplitPath(pathArg);
        var password = passwordArg == null ? "" : String(passwordArg);
        var pathBytes = utf8Encode(file.path);
        var nameBytes = utf8Encode(file.name);
        var passBytes = utf8Encode(password);
        var pathHash = await sha256(pathBytes);
        var key;
        var macKey = null;
        if (config.version === "2015.08") {
            key = await sha256(concatBytes(pathBytes, nameBytes, passBytes));
        } else {
            var seed = await sha256(concatBytes(nameBytes, passBytes));
            key = await pbkdf2Sha256(seed, pathHash, config.kdf, 32);
            // HMAC-SHA-256 asks libgcrypt for a 64-byte key, not the AES size.
            macKey = await pbkdf2Sha256(seed, pathHash, config.kdf, 64);
        }
        var digest = await sha512(concatBytes(pathBytes, nameBytes));
        var root = file.path === "/";
        for (var copy = 0; copy < config.copies; copy++) {
            var inodeIndex = stegfsNormalize(readU64LE(digest, 0), config.totalBlocks);
            var ivHash = await sha256(concatBytes(passBytes, nameBytes, pathBytes, new Uint8Array([copy])));
            var found = await stegfsTryCopy(bytes, config, key, macKey, pathHash, root, ivHash.subarray(0, 16), inodeIndex, copy);
            if (found) return toNamedFile(found, file.name, "stegfs-extracted.bin");
            var first = digest[0];
            digest.copyWithin(0, 1);
            digest[digest.length - 1] = first;
        }
        fail("No readable StegFS file at " + (root ? "" : file.path + "/") + file.name +
            ". Check the path and password, and make sure the volume is not truncated.");
    }

    /* --------------------------------------------------------------- SNOW
     * SNOW 20130616 (Matthew Kwan, Apache-2.0) appends the message to lines as
     * trailing tabs and spaces. A tab on the first usable line marks the start;
     * after it each group of 0-7 spaces is three data bits, low bit first, and a
     * tab terminates the group. The optional -C layer is a fixed Huffman code
     * (snow-huffman.js), and -p runs the resulting bits through ICE in 1-bit
     * CFB mode. The format has no length, checksum or magic, so the settings
     * have to match the tool's command line; a wrong password cannot be
     * detected, only a wrong -C setting usually produces invalid Huffman codes.
     */
    var CF_SNOW_SMOD = [
        [333, 313, 505, 369],
        [379, 375, 319, 391],
        [361, 445, 451, 397],
        [397, 425, 395, 505]
    ];
    var CF_SNOW_SXOR = [
        [0x83, 0x85, 0x9b, 0xcd],
        [0xcc, 0xa7, 0xad, 0x41],
        [0x4b, 0x2e, 0xd4, 0x33],
        [0xea, 0xcb, 0x2e, 0x04]
    ];
    var CF_SNOW_PBOX = [
        0x00000001, 0x00000080, 0x00000400, 0x00002000,
        0x00080000, 0x00200000, 0x01000000, 0x40000000,
        0x00000008, 0x00000020, 0x00000100, 0x00004000,
        0x00010000, 0x00800000, 0x04000000, 0x20000000,
        0x00000004, 0x00000010, 0x00000200, 0x00008000,
        0x00020000, 0x00400000, 0x08000000, 0x10000000,
        0x00000002, 0x00000040, 0x00000800, 0x00001000,
        0x00040000, 0x00100000, 0x02000000, 0x80000000
    ];
    var CF_SNOW_KEYROT = [0, 1, 2, 3, 2, 1, 3, 0, 1, 3, 2, 0, 3, 1, 0, 2];
    var CF_SNOW_SBOXES = null;

    function snowGfMult(a, b, m) {
        var result = 0;
        while (b) {
            if (b & 1) result ^= a;
            a <<= 1;
            b >>= 1;
            if (a >= 256) a ^= m;
        }
        return result >>> 0;
    }

    function snowGfExp7(b, m) {
        if (b === 0) return 0;
        var x = snowGfMult(b, b, m);
        x = snowGfMult(b, x, m);
        x = snowGfMult(x, x, m);
        return snowGfMult(b, x, m);
    }

    function snowPerm32(value) {
        var result = 0;
        value = value >>> 0;
        for (var i = 0; i < 32; i++) {
            if (value & 1) result = (result | CF_SNOW_PBOX[i]) >>> 0;
            value >>>= 1;
        }
        return result >>> 0;
    }

    function snowIceSboxes() {
        if (CF_SNOW_SBOXES) return CF_SNOW_SBOXES;
        var boxes = [new Uint32Array(1024), new Uint32Array(1024), new Uint32Array(1024), new Uint32Array(1024)];
        for (var i = 0; i < 1024; i++) {
            var col = (i >>> 1) & 0xff;
            var row = (i & 1) | ((i & 0x200) >>> 8);
            boxes[0][i] = snowPerm32((snowGfExp7(col ^ CF_SNOW_SXOR[0][row], CF_SNOW_SMOD[0][row]) << 24) >>> 0);
            boxes[1][i] = snowPerm32((snowGfExp7(col ^ CF_SNOW_SXOR[1][row], CF_SNOW_SMOD[1][row]) << 16) >>> 0);
            boxes[2][i] = snowPerm32((snowGfExp7(col ^ CF_SNOW_SXOR[2][row], CF_SNOW_SMOD[2][row]) << 8) >>> 0);
            boxes[3][i] = snowPerm32(snowGfExp7(col ^ CF_SNOW_SXOR[3][row], CF_SNOW_SMOD[3][row]));
        }
        CF_SNOW_SBOXES = boxes;
        return boxes;
    }

    function snowIceSchedBuild(keys, kb, n, rotation) {
        for (var i = 0; i < 8; i++) {
            var subkey = keys[n + i];
            var kr = rotation[i];
            for (var j = 0; j < 15; j++) {
                var word = subkey[j % 3];
                for (var k = 0; k < 4; k++) {
                    var index = (kr + k) & 3;
                    var bit = kb[index] & 1;
                    word = ((word << 1) | bit) >>> 0;
                    kb[index] = ((kb[index] >>> 1) | ((bit ^ 1) << 15)) & 0xffff;
                }
                subkey[j % 3] = word;
            }
        }
    }

    function snowIceKey(password) {
        var pass = utf8Encode(password == null ? "" : String(password));
        var level = Math.ceil(pass.length * 7 / 64);
        if (level < 1) level = 1;
        if (level > 128) level = 128;
        var material = new Uint8Array(1024);
        var i = 0;
        for (var p = 0; p < pass.length; p++) {
            var c = pass[p] & 0x7f;
            var index = (i / 8) | 0;
            var bit = i & 7;
            if (bit === 0) {
                material[index] = (c << 1) & 0xff;
            } else if (bit === 1) {
                material[index] |= c;
            } else {
                material[index] |= c >>> (bit - 1);
                if (index + 1 < material.length) material[index + 1] = (c << (9 - bit)) & 0xff;
            }
            i += 7;
            if (i > 8184) break;
        }

        var rounds = level * 16;
        var keys = new Array(rounds);
        for (var n = 0; n < rounds; n++) keys[n] = [0, 0, 0];
        for (var block = 0; block < level; block++) {
            var kb = [0, 0, 0, 0];
            for (var j = 0; j < 4; j++) {
                kb[3 - j] = (material[block * 8 + j * 2] << 8) | material[block * 8 + j * 2 + 1];
            }
            snowIceSchedBuild(keys, kb, block * 8, CF_SNOW_KEYROT);
            snowIceSchedBuild(keys, kb, rounds - 8 - block * 8, CF_SNOW_KEYROT.slice(8));
        }
        return {rounds: rounds, keys: keys, material: material};
    }

    function snowIceF(p, subkey) {
        var tl = ((p >>> 16) & 0x3ff) | (((p >>> 14) | (p << 18)) & 0xffc00);
        var tr = (p & 0x3ff) | ((p << 2) & 0xffc00);
        var al = (subkey[2] & (tl ^ tr)) >>> 0;
        var ar = (al ^ tr) >>> 0;
        al = (al ^ tl ^ subkey[0]) >>> 0;
        ar = (ar ^ subkey[1]) >>> 0;
        var boxes = snowIceSboxes();
        return (boxes[0][al >>> 10] | boxes[1][al & 0x3ff] | boxes[2][ar >>> 10] | boxes[3][ar & 0x3ff]) >>> 0;
    }

    function snowIceEncryptBlock(key, block) {
        var l = readBE32(block, 0);
        var r = readBE32(block, 4);
        for (var i = 0; i < key.rounds; i += 2) {
            l = (l ^ snowIceF(r, key.keys[i])) >>> 0;
            r = (r ^ snowIceF(l, key.keys[i + 1])) >>> 0;
        }
        var out = new Uint8Array(8);
        for (var n = 0; n < 4; n++) {
            out[3 - n] = r & 0xff;
            out[7 - n] = l & 0xff;
            r >>>= 8;
            l >>>= 8;
        }
        return out;
    }

    function snowDecryptor(password) {
        var text = password == null ? "" : String(password);
        if (!text) return function (bit) { return bit; };
        var key = snowIceKey(text);
        var iv = snowIceEncryptBlock(key, key.material.subarray(0, 8));
        return function (bit) {
            var stream = snowIceEncryptBlock(key, iv);
            var plain = (stream[0] & 0x80) ? (bit ^ 1) : bit;
            for (var i = 0; i < 7; i++) {
                iv[i] = ((iv[i] << 1) | ((iv[i + 1] & 0x80) ? 1 : 0)) & 0xff;
            }
            iv[7] = ((iv[7] << 1) | bit) & 0xff;
            return plain;
        };
    }

    // The hide direction's CFB: the feedback register takes the ciphertext bit, where the
    // reader's decryptor feeds it the input bit.
    function snowEncryptor(password) {
        var text = password == null ? "" : String(password);
        if (!text) return function (bit) { return bit; };
        var key = snowIceKey(text);
        var iv = snowIceEncryptBlock(key, key.material.subarray(0, 8));
        return function (bit) {
            var stream = snowIceEncryptBlock(key, iv);
            var cipher = (stream[0] & 0x80) ? (bit ^ 1) : bit;
            for (var i = 0; i < 7; i++) {
                iv[i] = ((iv[i] << 1) | ((iv[i + 1] & 0x80) ? 1 : 0)) & 0xff;
            }
            iv[7] = ((iv[7] << 1) | cipher) & 0xff;
            return cipher;
        };
    }

    var CF_SNOW_HUFFMAP = (function () {
        var map = Object.create(null);
        for (var i = 0; i < 256; i++) map[CF_SNOW_HUFFCODE[i]] = i;
        return map;
    })();

    function snowExtract(input, password, compressed) {
        var text = typeof input === "string" ? input : utf8Decode(toBytes(input));
        var lines = text.split(/\r\n|\n|\r/);
        var decrypt = snowDecryptor(password);
        var output = [];
        var outputValue = 0;
        var outputBits = 0;
        var huffmanCode = "";

        function emitByte(byte) {
            for (var i = 0; i < 8; i++) outputBit((byte >>> (7 - i)) & 1);
        }

        function outputBit(bit) {
            outputValue = (outputValue << 1) | bit;
            if (++outputBits === 8) {
                if (output.length >= MAX_OUTPUT) fail("The SNOW payload is larger than this page will decode.");
                output.push(outputValue);
                outputValue = 0;
                outputBits = 0;
            }
        }

        function plainBit(bit) {
            if (!compressed) return outputBit(bit);
            huffmanCode += bit ? "1" : "0";
            if (CF_SNOW_HUFFMAP[huffmanCode] !== undefined) {
                emitByte(CF_SNOW_HUFFMAP[huffmanCode]);
                huffmanCode = "";
            } else if (huffmanCode.length >= 21) {
                fail("The SNOW data does not match its Huffman codes. Check the Compressed (-C) setting and the password.");
            }
        }

        function cipherBit(bit) {
            plainBit(decrypt(bit));
        }

        function emitGroup(spaces) {
            if (spaces > 7) {
                fail("Invalid SNOW whitespace: a group of " + spaces + " spaces (the format allows at most 7).");
            }
            cipherBit(spaces & 1);
            cipherBit((spaces >>> 1) & 1);
            cipherBit((spaces >>> 2) & 1);
        }

        var started = false;
        for (var lineIndex = 0; lineIndex < lines.length; lineIndex++) {
            var line = lines[lineIndex];
            var end = line.length;
            while (end > 0) {
                var code = line.charCodeAt(end - 1);
                if (code !== 32 && code !== 9) break;
                end--;
            }
            if (end === line.length) continue;
            var run = line.slice(end);
            if (!started) {
                if (run.charAt(0) === " ") continue;
                started = true;
                run = run.slice(1);
                if (!run.length) continue;
            }
            var spaces = 0;
            for (var i = 0; i < run.length; i++) {
                if (run.charAt(i) === " ") {
                    spaces++;
                } else {
                    emitGroup(spaces);
                    spaces = 0;
                }
            }
            if (spaces > 0) emitGroup(spaces);
        }

        if (!started) {
            fail("No SNOW start tab found. Keep the carrier's trailing tabs and spaces intact; this operation reads SNOW's text output, not the cover text alone.");
        }
        return utf8Decode(Uint8Array.from(output));
    }

    /* ------------------------------------------------------------- GIFSHUFFLE
     * Gifshuffle 2.0 (Matthew Kwan) hides bits in a permutation of the GIF's
     * global colour table. The unique colours are sorted naturally, or by their
     * ICE ciphertext when -p is used without -1, and the resulting factoradic
     * number's bits are the payload, least-significant bit first, after the
     * leading one is removed. The optional -C layer is the Huffman table shared
     * with SNOW (gifshuffle-tables.js), and -p encrypts the message bits with
     * ICE in 1-bit CFB mode. With -1 only the palette ordering is legacy; the
     * message bits remain encrypted. There is no length, checksum or signature.
     */
    function gifshufflePalette(input) {
        var bytes = toBytes(input);
        if (bytes.length < 13 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) {
            fail("Gifshuffle hides data in a GIF palette; attach a GIF87a or GIF89a file.");
        }
        var packed = bytes[10];
        if (!(packed & 0x80)) {
            fail("This GIF has no global colour table; Gifshuffle stores its payload in the global palette.");
        }
        var size = 2 << (packed & 0x07);
        if (13 + size * 3 > bytes.length) fail("This GIF's global colour table is truncated.");
        var colors = [];
        var seen = new Set();
        for (var i = 0; i < size; i++) {
            var at = 13 + i * 3;
            var color = (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
            if (!seen.has(color)) {
                seen.add(color);
                colors.push(color);
            }
        }
        if (colors.length < 2) {
            fail("This GIF has fewer than two distinct palette colours, so it cannot carry a Gifshuffle payload.");
        }
        return colors;
    }

    function gifshuffleCipherCompare(a, b) {
        for (var i = 0; i < 8; i++) {
            if (a.cipher[i] !== b.cipher[i]) return a.cipher[i] - b.cipher[i];
        }
        return 0;
    }

    function gifshuffleDecode(input, password, compressed, legacyV1) {
        var colors = gifshufflePalette(input);
        var text = password == null ? "" : String(password);
        var key = text ? snowIceKey(text) : null;
        var encryptedOrder = Boolean(key) && !legacyV1;
        var items = [];
        var i;

        for (i = 0; i < colors.length; i++) {
            var item = {rgb: colors[i], pos: i, cipher: null};
            if (encryptedOrder) {
                var block = new Uint8Array(8);
                block[0] = (item.rgb >>> 16) & 0xff;
                block[1] = (item.rgb >>> 8) & 0xff;
                block[2] = item.rgb & 0xff;
                item.cipher = snowIceEncryptBlock(key, block);
            }
            items.push(item);
        }

        if (encryptedOrder) items.sort(gifshuffleCipherCompare);
        else items.sort(function (a, b) { return a.rgb - b.rgb; });

        // Gifshuffle's colourmap_decode: read the permutation as a factoradic
        // number, removing each sorted colour from the remaining positions.
        var number = 0n;
        var n = items.length;
        for (i = 0; i < n - 1; i++) {
            var pos = items[i].pos;
            number = number * BigInt(n - i) + BigInt(pos);
            for (var j = i + 1; j < n; j++) {
                if (items[j].pos > pos) items[j].pos--;
            }
        }

        var bits = [];
        while (number > 0n) {
            bits.push(Number(number & 1n));
            number >>= 1n;
        }
        if (!bits.length) {
            fail("The GIF palette does not decode to a Gifshuffle payload; this may be a plain cover rather than a Gifshuffle carrier.");
        }
        bits.pop(); // The encoder prepends the leading one sentinel.

        var decrypt = snowDecryptor(text);
        var output = [];
        var outputValue = 0;
        var outputBits = 0;
        var huffmanCode = "";

        function outputBit(bit) {
            outputValue = (outputValue << 1) | bit;
            if (++outputBits === 8) {
                if (output.length >= MAX_OUTPUT) fail("The Gifshuffle payload is larger than this page will decode.");
                output.push(outputValue);
                outputValue = 0;
                outputBits = 0;
            }
        }

        function emitByte(byte) {
            for (var bit = 0; bit < 8; bit++) outputBit((byte >>> (7 - bit)) & 1);
        }

        for (i = 0; i < bits.length; i++) {
            var plain = decrypt(bits[i]);
            if (!compressed) {
                outputBit(plain);
            } else {
                huffmanCode += plain ? "1" : "0";
                if (CF_GIFSHUFFLE_HUFFMAP[huffmanCode] !== undefined) {
                    emitByte(CF_GIFSHUFFLE_HUFFMAP[huffmanCode]);
                    huffmanCode = "";
                } else if (huffmanCode.length >= 21) {
                    fail("The Gifshuffle data does not match its Huffman codes. Check the Compressed (-C) setting and the password.");
                }
            }
        }

        return toByteArray(output);
    }

    /* -------------------------------------------------------------- StegoLSB
     * stego-lsb 1.7.4's image mode (stegolsb lsbsteg, LSBSteg.py) hides payload
     * bytes in the least-significant bits of the image's channel values. It
     * prepends a size tag sized to the image's whole bit capacity in the
     * platform byte order (little-endian on every current platform), then writes
     * the tag and payload most-significant bit first, taking each sample's n low
     * bits with the high bit of that group first. Pillow's getdata() supplies the
     * sample order: one value for L, two for LA, three for RGB and four for
     * RGBA. The browser canvas always returns RGBA, which would insert alpha
     * into an RGB carrier and expand grayscale to four channels, so the PNG and
     * BMP samples are read directly here instead.
     */
    var STEGOLSB_MAX_PIXELS = 50000000;

    function stegolsbChunkType(bytes, at) {
        return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    }

    async function stegolsbInflate(bytes) {
        if (typeof DecompressionStream !== "function") {
            fail("This browser cannot decompress PNG image data (DecompressionStream is missing).");
        }
        try {
            var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
            return new Uint8Array(await new Response(stream).arrayBuffer());
        } catch (err) {
            fail("The PNG image data is not a valid zlib stream: " + (err && err.message ? err.message : err));
        }
    }

    function stegolsbPaeth(left, up, upLeft) {
        var p = left + up - upLeft;
        var pa = Math.abs(p - left);
        var pb = Math.abs(p - up);
        var pc = Math.abs(p - upLeft);
        if (pa <= pb && pa <= pc) return left;
        if (pb <= pc) return up;
        return upLeft;
    }

    function stegolsbUnfilter(data, width, height, bytesPerPixel) {
        var stride = width * bytesPerPixel;
        if (data.length < height * (stride + 1)) fail("The PNG pixel data is truncated.");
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
                else if (filter === 4) row[x] = (raw + stegolsbPaeth(left, up, upLeft)) & 0xff;
                else fail("The PNG uses unknown filter type " + filter + ".");
            }
            prev = row;
        }
        return out;
    }

    async function stegolsbPng(bytes) {
        if (bytes.length < 33) fail("The PNG is truncated.");
        if (readBE32(bytes, 8) !== 13 || stegolsbChunkType(bytes, 12) !== "IHDR") {
            fail("The PNG does not start with a valid IHDR chunk.");
        }
        var width = readBE32(bytes, 16);
        var height = readBE32(bytes, 20);
        var depth = bytes[24];
        var colorType = bytes[25];
        var channels;
        if (colorType === 0) channels = 1;
        else if (colorType === 2) channels = 3;
        else if (colorType === 4) channels = 2;
        else if (colorType === 6) channels = 4;
        else if (colorType === 3) {
            fail("This PNG uses a palette. StegoLSB hides in the channel values, and this node reads raw samples rather than palette indices; use an RGB, RGBA, grayscale or grayscale-alpha PNG.");
        } else {
            fail("This PNG uses unsupported color type " + colorType + ".");
        }
        if (!width || !height) fail("The PNG has no pixels.");
        if (width * height > STEGOLSB_MAX_PIXELS) {
            fail("This PNG is larger than this page will decode (over 50 million pixels).");
        }
        if (depth !== 8) {
            fail(depth === 16
                ? "This PNG uses 16-bit samples. StegoLSB image carriers are 8-bit; the tool's own PNG writer always saves 8-bit samples."
                : "This PNG uses " + depth + "-bit samples; StegoLSB carriers are 8-bit.");
        }
        if (bytes[26] !== 0 || bytes[27] !== 0) {
            fail("The PNG uses an unsupported compression or filter method.");
        }
        if (bytes[28] !== 0) {
            fail("This PNG is interlaced. StegoLSB re-saves its carriers without interlacing; save the image non-interlaced and hide again.");
        }

        var idat = [];
        var at = 8;
        var sawEnd = false;
        while (at + 12 <= bytes.length) {
            var length = readBE32(bytes, at);
            var type = stegolsbChunkType(bytes, at + 4);
            var start = at + 8;
            var end = start + length;
            if (end + 4 > bytes.length) fail("The PNG chunk " + type + " is truncated.");
            if (type === "IDAT") idat.push(bytes.subarray(start, end));
            else if (type === "IEND") {
                sawEnd = true;
                break;
            }
            at = end + 4;
        }
        if (!idat.length) fail("The PNG has no image data.");
        if (!sawEnd) fail("The PNG is missing its IEND chunk.");

        var compressedLength = 0;
        for (var i = 0; i < idat.length; i++) compressedLength += idat[i].length;
        var compressed = new Uint8Array(compressedLength);
        at = 0;
        for (i = 0; i < idat.length; i++) {
            compressed.set(idat[i], at);
            at += idat[i].length;
        }

        var raw = stegolsbUnfilter(await stegolsbInflate(compressed), width, height, channels);
        return {width: width, height: height, channels: channels, samples: raw, format: "PNG"};
    }

    function stegolsbBmp(bytes) {
        if (bytes.length < 54) fail("The BMP is truncated.");
        var pixelOffset = readLE32(bytes, 10);
        var headerSize = readLE32(bytes, 14);
        if (headerSize < 40) {
            fail("This BMP uses the old BITMAPCOREHEADER. Re-save it as a Windows BITMAPINFOHEADER bitmap.");
        }
        var width = readLE32(bytes, 18) | 0;
        var height = readLE32(bytes, 22) | 0;
        var planes = readLE16(bytes, 26);
        var bits = readLE16(bytes, 28);
        var compression = readLE32(bytes, 30);
        if (!width || !height) fail("The BMP has no pixels.");
        if (planes !== 1) fail("The BMP does not declare a single color plane.");
        if (compression !== 0) {
            fail("This BMP uses compressed pixels. StegoLSB reads uncompressed 24- and 32-bit BMP carriers.");
        }
        if (bits === 16) {
            fail("This BMP uses 16-bit pixels. StegoLSB's BMP reader supports 24- and 32-bit uncompressed bitmaps.");
        }
        if (bits !== 24 && bits !== 32) {
            fail("This BMP uses a palette (" + bits + "-bit pixels). StegoLSB hides in channel values; save the carrier as a 24- or 32-bit BMP.");
        }
        var topDown = height < 0;
        if (topDown) height = -height;
        if (width * height > STEGOLSB_MAX_PIXELS) {
            fail("This BMP is larger than this page will decode (over 50 million pixels).");
        }
        var stride = Math.floor((width * bits + 31) / 32) * 4;
        if (pixelOffset < 54 || pixelOffset + stride * height > bytes.length) {
            fail("The BMP pixel data is truncated.");
        }
        // Pillow reads 24-bit BMP as BGR and 32-bit BI_RGB as BGRX, so the fourth
        // byte of a 32-bit carrier is padding and not an alpha channel.
        var samples = new Uint8Array(width * height * 3);
        var out = 0;
        for (var y = 0; y < height; y++) {
            var row = pixelOffset + (topDown ? y : height - 1 - y) * stride;
            for (var x = 0; x < width; x++) {
                var at = row + x * (bits / 8);
                samples[out++] = bytes[at + 2];
                samples[out++] = bytes[at + 1];
                samples[out++] = bytes[at];
            }
        }
        return {width: width, height: height, channels: 3, samples: samples, format: "BMP"};
    }

    function stegolsbReader(samples, bits) {
        var at = 0;
        var offset = 0;
        function readBit() {
            if (at >= samples.length) {
                fail("The image ended before the StegoLSB length tag and payload were complete.");
            }
            var bit = (samples[at] >>> (bits - 1 - offset)) & 1;
            if (++offset === bits) {
                offset = 0;
                at++;
            }
            return bit;
        }
        return {
            readByte: function () {
                var value = 0;
                for (var i = 0; i < 8; i++) value = (value << 1) | readBit();
                return value;
            }
        };
    }

    async function stegolsbExtract(input, bitsArg) {
        var bits = Number(bitsArg);
        if (!isFinite(bits) || Math.floor(bits) !== bits || bits < 1 || bits > 8) {
            fail("Choose 1 to 8 bits per channel.");
        }
        var bytes = toBytes(input);
        var image;
        if (isPng(bytes)) {
            image = await stegolsbPng(bytes);
        } else if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
            image = stegolsbBmp(bytes);
        } else {
            fail("StegoLSB image extraction reads PNG and BMP carriers. Attach the file stegolsb wrote; other formats are not supported by this node.");
        }

        var maxBits = image.channels * image.width * image.height * bits;
        var tagBytes = Math.ceil(maxBits.toString(2).length / 8);
        var reader = stegolsbReader(image.samples, bits);
        var size = 0;
        var place = 1;
        for (var i = 0; i < tagBytes; i++) {
            size += reader.readByte() * place;
            place *= 256;
        }
        var capacity = Math.floor(maxBits / 8) - tagBytes;
        if (size > capacity) {
            fail("At " + bits + " bits per channel this image's length tag asks for " + size +
                " bytes, but it can carry only " + capacity +
                ". Check the Bits per channel setting; a carrier hidden at a different width normally fails here.");
        }
        if (size > MAX_OUTPUT) fail("The StegoLSB payload is larger than this page will decode.");

        var out = new Uint8Array(size);
        for (i = 0; i < size; i++) out[i] = reader.readByte();
        return toByteArray(out);
    }

    /* ----------------------------------------------------------------- DIIT
     * Digital Invisible Ink Toolkit 1.5 (Kathryn Hempstalk) writes a 32-bit
     * little-endian byte count and then the file, most-significant bit first,
     * into the writable bits of an RGB carrier. BlindHide walks pixels in
     * scanline order; HideSeek draws unique password-seeded shots; FilterFirst
     * sorts every pixel by a Laplace, Sobel or Prewitt score and starts at the
     * lowest then walks down from the highest; BattleSteg and DynamicBattleSteg
     * keep random shots but cluster them around "ships" chosen from the
     * strongest tenth of the scores. Filter scores only use the bits above the
     * writable range, so the payload does not change their order. The seed is
     * MD5 of the password text, its first 15 lower-case hex digits parsed as a
     * Java long, matching the GUI's PasswordPanel.
     */
    var DIIT_MAX_PIXELS = 4000000;
    var DIIT_ALGORITHMS = ["BattleSteg", "BlindHide", "DynamicBattleSteg",
        "DynamicFilterFirst", "FilterFirst", "HideSeek"];

    function diitPasswordSeed(password) {
        var text = password == null ? "" : String(password);
        var hash = md5(utf8Encode(text));
        var hex = "";
        for (var i = 0; i < 16; i++) hex += (hash[i] < 16 ? "0" : "") + hash[i].toString(16);
        return BigInt("0x" + hex.slice(0, 15));
    }

    function diitByteMask(startRange, endRange) {
        var abyte = 0;
        var abyte2 = 0;
        for (var i = 0; i < 8; i++) {
            abyte = ((abyte << 1) | (i >= startRange && i <= endRange ? 1 : 0)) & 0xff;
        }
        for (i = 0; i < 8; i++) abyte2 = (abyte2 << 1) | ((abyte >> i) & 1);
        return abyte2 & 0xff;
    }

    function diitFilter(image, name, startRange, endRange) {
        var width = image.width;
        var height = image.height;
        var mask = diitByteMask(startRange, endRange);

        function pixel(x, y) {
            if (x < 0 || y < 0 || x >= width || y >= height) return [0, 0, 0];
            var at = (y * width + x) * image.channels;
            return [image.samples[at] & mask, image.samples[at + 1] & mask,
                image.samples[at + 2] & mask];
        }

        if (name === "Laplace") {
            return {
                value: function (x, y) {
                    var centre = pixel(x, y);
                    var left = [0, 0, 0], right = [0, 0, 0];
                    var up = [0, 0, 0], down = [0, 0, 0];
                    var count = 4;
                    if (x <= 0) count--; else left = pixel(x - 1, y);
                    if (x >= width - 1) count--; else right = pixel(x + 1, y);
                    if (y <= 0) count--; else up = pixel(x, y - 1);
                    if (y >= height - 1) count--; else down = pixel(x, y + 1);
                    var total = 0;
                    for (var c = 0; c < 3; c++) {
                        total += Math.abs(centre[c] * count -
                            (left[c] + right[c] + up[c] + down[c]));
                    }
                    return total;
                }
            };
        }

        if (name === "Sobel" || name === "Prewitt") {
            var weight = name === "Sobel" ? 2 : 1;
            return {
                value: function (x, y) {
                    if (x === 0 || y === 0 || y === height - 1 || x === width - 1) return 0;
                    var left = pixel(x - 1, y), right = pixel(x + 1, y);
                    var leftUp = pixel(x - 1, y - 1), leftDown = pixel(x - 1, y + 1);
                    var rightUp = pixel(x + 1, y - 1), rightDown = pixel(x + 1, y + 1);
                    var up = pixel(x, y - 1), down = pixel(x, y + 1);
                    var total = 0;
                    for (var c = 0; c < 3; c++) {
                        var dx = (right[c] * weight + rightUp[c] + rightDown[c]) -
                            (left[c] * weight + leftUp[c] + leftDown[c]);
                        var dy = (up[c] * weight + leftUp[c] + rightUp[c]) -
                            (down[c] * weight + leftDown[c] + rightDown[c]);
                        total += Math.abs(Math.floor(Math.sqrt(dx * dx + dy * dy)));
                    }
                    return total;
                }
            };
        }

        fail("Unknown DIIT filter " + name + ".");
    }

    function diitPixels(image, filter) {
        var width = image.width;
        var height = image.height;
        var list = new Array(width * height);
        for (var x = 0; x < width; x++) {
            for (var y = 0; y < height; y++) {
                list[x * height + y] = {
                    x: x, y: y, order: x * height + y,
                    value: Math.abs(filter.value(x, y))
                };
            }
        }
        return list;
    }

    function diitComparePixels(a, b) {
        return a.value - b.value || a.x - b.x || a.y - b.y;
    }

    /* The vendor's Dynamic* classes keep the best pixels in a TreeSet ordered by
     * (score, x, y). After the first `size` pixels a later one replaces the
     * current minimum only when its score is strictly greater, exactly like
     * sortedlist.remove(sortedlist.first()) + add(). A min-heap reproduces that
     * including the tie behaviour, which a plain top-N sort does not. */
    function diitTopPixels(pixels, size) {
        var heap = [];

        function push(pixel) {
            heap.push(pixel);
            var at = heap.length - 1;
            while (at > 0) {
                var parent = (at - 1) >> 1;
                if (diitComparePixels(heap[at], heap[parent]) >= 0) break;
                var swap = heap[parent];
                heap[parent] = heap[at];
                heap[at] = swap;
                at = parent;
            }
        }

        function pop() {
            var top = heap[0];
            var last = heap.pop();
            if (heap.length) {
                heap[0] = last;
                var at = 0;
                for (;;) {
                    var left = at * 2 + 1;
                    var right = left + 1;
                    var smallest = at;
                    if (left < heap.length && diitComparePixels(heap[left], heap[smallest]) < 0) smallest = left;
                    if (right < heap.length && diitComparePixels(heap[right], heap[smallest]) < 0) smallest = right;
                    if (smallest === at) break;
                    var swap = heap[smallest];
                    heap[smallest] = heap[at];
                    heap[at] = swap;
                    at = smallest;
                }
            }
            return top;
        }

        for (var i = 0; i < pixels.length; i++) {
            var pixel = pixels[i];
            if (heap.length < size) push(pixel);
            else if (size > 0 && pixel.value > heap[0].value) {
                pop();
                push(pixel);
            }
        }
        heap.sort(diitComparePixels);
        return heap;
    }

    function diitShotKey(shot, height) {
        return ((shot.x * height + shot.y) * 3 + shot.layer) * 8 + shot.bit;
    }

    function diitRandomShots(seed, width, height, start, end) {
        var random = javaRandom(seed);
        var last = null;

        function shot() {
            var x = Math.abs(random.nextInt(width));
            var y = Math.abs(random.nextInt(height));
            var layer = Math.abs(random.nextInt(3));
            var bit = start + Math.abs(random.nextInt((end - start) + 1));
            last = {x: x, y: y, layer: layer, bit: bit};
            return last;
        }

        function ranged(range) {
            range = Math.abs(range);
            var rangeLeft = last.x === 0 ? 0 : range % last.x;
            var rangeRight = (width - last.x) === 0 ? 0 : range % (width - last.x);
            var rangeUp = last.y === 0 ? 0 : range % last.y;
            var rangeDown = (height - last.y) === 0 ? 0 : range % (height - last.y);
            var across = rangeLeft + rangeRight;
            var down = rangeUp + rangeDown;
            if (across < 1 || down < 1) {
                fail("The DIIT shot range cannot be built for this carrier size; use a larger carrier.");
            }
            var x = (last.x - rangeLeft) + random.nextInt(across);
            var y = (last.y - rangeUp) + random.nextInt(down);
            var layer = Math.abs(random.nextInt(3));
            var bit = start + Math.abs(random.nextInt((end - start) + 1));
            return {x: x, y: y, layer: layer, bit: bit};
        }

        return {
            shot: shot,
            ranged: ranged,
            setLast: function (value) { last = value; }
        };
    }

    function diitSequentialShots(width, height, start, end) {
        var bitsPerPixel = (end - start) + 1;
        var count = 0;
        return function () {
            var within = count % (bitsPerPixel * 3);
            var pixel = Math.floor(count / (bitsPerPixel * 3));
            var shot = {
                x: pixel % width,
                y: Math.floor(pixel / width),
                layer: Math.floor(within / bitsPerPixel),
                bit: within % bitsPerPixel
            };
            count++;
            return shot;
        };
    }

    function diitFilterShots(pixelsSorted, start, end) {
        var bitsPerPixel = (end - start) + 1;
        var count = pixelsSorted.length * bitsPerPixel * 3;
        return function () {
            var within = count % (bitsPerPixel * 3);
            var at = Math.floor((count - within) / (bitsPerPixel * 3)) % pixelsSorted.length;
            var fp = pixelsSorted[at];
            var shot = {
                x: fp.x, y: fp.y, layer: Math.floor(within / bitsPerPixel),
                bit: within % bitsPerPixel
            };
            count--;
            return shot;
        };
    }

    function diitDynamicFilterShots(pixels, start, end, messageSize, ignore) {
        var bitsPerPixel = (end - start) + 1;
        var numPixels = Math.floor(messageSize / (bitsPerPixel * 3));
        var picked = diitTopPixels(pixels, numPixels + 1);
        var bitCount = 0;
        var colour = 0;
        var arrayPos = 0;
        for (var i = 0; i < ignore; i++) {
            bitCount++;
            if (bitCount >= bitsPerPixel) {
                bitCount = 0;
                colour++;
                if (colour >= 3) { colour = 0; arrayPos++; }
            }
        }
        return function () {
            var fp = picked[(picked.length - arrayPos) - 1];
            if (!fp) {
                fail("The DIIT DynamicFilterFirst pixel list is shorter than the payload it expects.");
            }
            var shot = {x: fp.x, y: fp.y, layer: colour, bit: bitCount};
            bitCount++;
            if (bitCount >= bitsPerPixel) {
                bitCount = 0;
                colour++;
                if (colour >= 3) { colour = 0; arrayPos++; }
            }
            return shot;
        };
    }

    function diitBattleShips(pixels, image, filter) {
        var sorted = pixels.slice().sort(diitComparePixels);
        var top = Math.floor(sorted.length / 10);
        var ships = new Uint8Array(image.width * image.height);
        var count = sorted.length - top;
        var end = count + 1;
        while (end < sorted.length && sorted[end].value === sorted[count].value) end++;
        while (count > 0 && sorted[end - 1].value === sorted[count].value) count--;
        count++;

        var random = javaRandom(0n);
        var size = end - count;
        for (var i = 0; i < size; i++) {
            var a = random.nextInt(size);
            var b = random.nextInt(size);
            var temp = sorted[a + count];
            sorted[a + count] = sorted[b + count];
            sorted[b + count] = temp;
        }

        var median = sorted[Math.floor(sorted.length / 2)].value;
        for (i = 0; i < top; i++) {
            var engine = sorted[sorted.length - 1 - i];
            var x = engine.x, y = engine.y, hits = 0;
            if (x > 0 && Math.abs(filter.value(x - 1, y)) >= median) {
                ships[(x - 1) * image.height + y] = 1;
                hits++;
            }
            if (x < image.width - 1 && Math.abs(filter.value(x + 1, y)) >= median) {
                ships[(x + 1) * image.height + y] = 1;
                hits++;
            }
            if (y < image.height - 1 && Math.abs(filter.value(x, y + 1)) >= median) {
                ships[x * image.height + (y + 1)] = 1;
                hits++;
            }
            if (y > 0 && Math.abs(filter.value(x, y - 1)) >= median) {
                ships[x * image.height + (y - 1)] = 1;
                hits++;
            }
            if (hits > 0) ships[x * image.height + y] = 1;
        }
        return ships;
    }

    function diitDynamicBattleShips(pixels, image, filter) {
        var engines = diitTopPixels(pixels, Math.floor(pixels.length / 10));
        var ships = new Uint8Array(image.width * image.height);
        var halfway = Math.floor(engines[engines.length - 1].value / 2);
        for (var i = 0; i < engines.length; i++) {
            var engine = engines[i];
            var x = engine.x, y = engine.y;
            if (x > 0 && Math.abs(filter.value(x - 1, y)) >= halfway) {
                ships[(x - 1) * image.height + y] = 1;
            }
            if (x < image.width - 1 && Math.abs(filter.value(x + 1, y)) >= halfway) {
                ships[(x + 1) * image.height + y] = 1;
            }
            if (y < image.height - 1 && Math.abs(filter.value(x, y + 1)) >= halfway) {
                ships[x * image.height + (y + 1)] = 1;
            }
            if (y > 0 && Math.abs(filter.value(x, y - 1)) >= halfway) {
                ships[x * image.height + (y - 1)] = 1;
            }
            ships[x * image.height + y] = 1;
        }
        return ships;
    }

    function diitBattleShots(seed, image, start, end, ships) {
        var base = diitRandomShots(seed, image.width, image.height, start, end);
        var used = new Set();
        var numShots = 0;
        var moveAway = 0;

        function save(shot) {
            used.add(diitShotKey(shot, image.height));
        }

        return function () {
            var shot;
            if (numShots <= 0 || moveAway <= 0) {
                moveAway = 10;
                numShots = 0;
                shot = base.shot();
                while (used.has(diitShotKey(shot, image.height))) shot = base.shot();
                save(shot);
                if (ships[shot.x * image.height + shot.y]) numShots = 5;
                return shot;
            }
            numShots--;
            moveAway--;
            shot = base.ranged(1);
            while (used.has(diitShotKey(shot, image.height))) {
                if (numShots <= 0 || moveAway <= 0) shot = base.shot();
                else shot = base.ranged(1);
                numShots--;
                moveAway--;
            }
            save(shot);
            if (ships[shot.x * image.height + shot.y]) {
                numShots += 2;
                base.setLast(shot);
            }
            return shot;
        };
    }

    function diitReadHeader(nextShot, image, start, end) {
        var value = 0;
        for (var i = 0; i < 32; i++) {
            var shot = nextShot();
            value = (value << 1) | image.bit(shot.x, shot.y, shot.layer, shot.bit);
        }
        var reversed = 0;
        for (i = 0; i < 32; i++) reversed = (reversed << 1) | ((value >> i) & 1);
        var bits = (reversed * 8) | 0;
        var capacity = image.width * image.height * 3 * ((end - start) + 1);
        if (bits >= capacity || bits < 0) {
            fail("No DIIT message was found: the 32-bit length does not fit this carrier and these settings. Check the password, algorithm and bit range.");
        }
        if (bits > MAX_OUTPUT * 8) fail("The DIIT payload is larger than this page will decode.");
        return bits;
    }

    function diitReadPayload(nextShot, image, bits) {
        var out = new Uint8Array(Math.ceil(bits / 8));
        var byte = 0;
        var count = 0;
        var at = 0;
        for (var i = 0; i < bits; i++) {
            var shot = nextShot();
            byte = (byte << 1) | image.bit(shot.x, shot.y, shot.layer, shot.bit);
            count++;
            if (count === 8) {
                out[at++] = byte;
                byte = 0;
                count = 0;
            }
        }
        if (count) out[at] = byte << (8 - count);
        return out;
    }

    async function diitPng(bytes) {
        if (!isPng(bytes)) fail("The carrier must be the PNG DIIT saved; this input is not a PNG.");
        if (bytes.length < 33) fail("The PNG is truncated.");
        if (readBE32(bytes, 8) !== 13 || stegolsbChunkType(bytes, 12) !== "IHDR") {
            fail("The PNG does not start with a valid IHDR chunk.");
        }
        var width = readBE32(bytes, 16);
        var height = readBE32(bytes, 20);
        var depth = bytes[24];
        var colorType = bytes[25];
        if (colorType !== 2 && colorType !== 6) {
            fail("DIIT writes 24-bit RGB PNGs; this carrier uses PNG color type " + colorType + ". Attach the PNG DIIT saved, not a converted copy.");
        }
        if (!width || !height) fail("The PNG has no pixels.");
        if (width * height > DIIT_MAX_PIXELS) {
            fail("This PNG is larger than this page will process (over 4 million pixels).");
        }
        if (depth !== 8) fail("DIIT carriers use 8-bit samples; this PNG uses " + depth + "-bit samples.");
        if (bytes[26] !== 0 || bytes[27] !== 0) fail("The PNG uses an unsupported compression or filter method.");
        if (bytes[28] !== 0) fail("This PNG is interlaced; DIIT writes non-interlaced PNGs.");

        var channels = colorType === 6 ? 4 : 3;
        var idat = [];
        var at = 8;
        var sawEnd = false;
        while (at + 12 <= bytes.length) {
            var length = readBE32(bytes, at);
            var type = stegolsbChunkType(bytes, at + 4);
            var startAt = at + 8;
            var endAt = startAt + length;
            if (endAt + 4 > bytes.length) fail("The PNG chunk " + type + " is truncated.");
            if (type === "IDAT") idat.push(bytes.subarray(startAt, endAt));
            else if (type === "IEND") { sawEnd = true; break; }
            at = endAt + 4;
        }
        if (!idat.length) fail("The PNG has no image data.");
        if (!sawEnd) fail("The PNG is missing its IEND chunk.");

        var compressedLength = 0;
        for (var i = 0; i < idat.length; i++) compressedLength += idat[i].length;
        var compressed = new Uint8Array(compressedLength);
        at = 0;
        for (i = 0; i < idat.length; i++) {
            compressed.set(idat[i], at);
            at += idat[i].length;
        }
        var raw = stegolsbUnfilter(await stegolsbInflate(compressed), width, height, channels);
        return {width: width, height: height, channels: channels, samples: raw};
    }

    async function diitExtract(input, algorithmArg, passwordArg, startArg, endArg, filterArg) {
        var algorithm = String(algorithmArg == null ? "" : algorithmArg);
        if (DIIT_ALGORITHMS.indexOf(algorithm) < 0) fail("Choose one of DIIT's algorithms.");
        var startNumber = Number(startArg);
        var endNumber = Number(endArg);
        if (!isFinite(startNumber) || Math.floor(startNumber) !== startNumber ||
            startNumber < 1 || startNumber > 7) {
            fail("Start bit must be a whole number from 1 to 7 (the GUI's bit numbers).");
        }
        if (!isFinite(endNumber) || Math.floor(endNumber) !== endNumber ||
            endNumber < 1 || endNumber > 7) {
            fail("End bit must be a whole number from 1 to 7 (the GUI's bit numbers).");
        }
        var start = startNumber - 1;
        var end = endNumber - 1;
        if (end < start) fail("End bit must not be below Start bit.");
        var filterName = filterArg == null ? "Laplace" : String(filterArg);
        if (["Laplace", "Sobel", "Prewitt"].indexOf(filterName) < 0) {
            fail("Choose Laplace, Sobel or Prewitt for the DIIT filter.");
        }

        var png = await diitPng(toBytes(input));
        var image = {
            width: png.width,
            height: png.height,
            channels: png.channels,
            samples: png.samples,
            bit: function (x, y, layer, bitpos) {
                var at = (y * png.width + x) * png.channels;
                var value;
                if (layer === 0) value = png.samples[at + 2];
                else if (layer === 1) value = png.samples[at + 1];
                else value = png.samples[at];
                return (value >> bitpos) & 1;
            }
        };
        var seed = diitPasswordSeed(passwordArg);
        var nextShot;

        if (algorithm === "BlindHide") {
            nextShot = diitSequentialShots(image.width, image.height, start, end);
        } else if (algorithm === "HideSeek") {
            var random = diitRandomShots(seed, image.width, image.height, start, end);
            var used = new Set();
            nextShot = function () {
                var shot = random.shot();
                while (used.has(diitShotKey(shot, image.height))) shot = random.shot();
                used.add(diitShotKey(shot, image.height));
                return shot;
            };
        } else if (algorithm === "FilterFirst") {
            var filterFirst = diitFilter(png, filterName, end + 1, 8);
            nextShot = diitFilterShots(diitPixels(png, filterFirst).sort(diitComparePixels), start, end);
        } else if (algorithm === "DynamicFilterFirst") {
            var dynamicFilter = diitFilter(png, filterName, end + 1, 8);
            var dynamicPixels = diitPixels(png, dynamicFilter);
            var headerShots = diitDynamicFilterShots(dynamicPixels, start, end, 50, 0);
            var headerBits = diitReadHeader(headerShots, image, start, end);
            var payloadShots = diitDynamicFilterShots(dynamicPixels, start, end, headerBits + 50, 32);
            return toByteArray(diitReadPayload(payloadShots, image, headerBits));
        } else {
            var battleFilter = diitFilter(png, filterName, end + 1, 8);
            var battlePixels = diitPixels(png, battleFilter);
            var ships = algorithm === "BattleSteg"
                ? diitBattleShips(battlePixels, image, battleFilter)
                : diitDynamicBattleShips(battlePixels, image, battleFilter);
            nextShot = diitBattleShots(seed, image, start, end, ships);
        }

        var sizeBits = diitReadHeader(nextShot, image, start, end);
        return toByteArray(diitReadPayload(nextShot, image, sizeBits));
    }

    /* ------------------------------------------------------------- Hide4PGP
     * Heinz Repp's Hide4PGP 2.0 (hide4pgp.c, utils.c, scramble.c, bmp.c,
     * wav.c, voc.c). The first samples hold a self-delimiting length of one to
     * four bytes: values below 64 use one byte, and a first byte of 64-159,
     * 224-239 or 240-255 signals two, three or four bytes, high byte first.
     * Every complete byte is scrambled with an 8-bit linear CFB transform
     * (DeScramble), the length bytes included. The payload bits are then spread
     * evenly over the samples that remain by the tool's line-draw distribution
     * (BitsThisTime), so the whole carrier is read.
     *
     * The sampling depth comes from the carrier: 24-bit BMPs and true-greyscale
     * 8-bit BMPs give two low bits per pixel byte, palette BMPs give one bit per
     * pixel through the palette entry's red LSB (the embedder rewrites palette
     * pairs so that bit selects the payload bit), 16-bit PCM WAV gives four low
     * bits per little-endian sample, and 8-bit WAV/VOC give one low bit per
     * byte.
     */
    var HIDE4PGP_MAX_POINTS = 64 * 1000 * 1000;
    var HIDE4PGP_DESCRAMBLE = [97, 18, 163, 186, 47, 216, 116, 228];

    function hide4pgpFourcc(bytes, at) {
        return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    }

    function hide4pgpBmp(bytes) {
        if (bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            fail("The input does not start with BM, so it is not a BMP carrier.");
        }
        var pixelOffset = readLE32(bytes, 10);
        var headerSize = readLE32(bytes, 14);
        var width, height, planes, bits, paletteAt;
        if (headerSize === 12) {
            width = readLE16(bytes, 18);
            height = readLE16(bytes, 20);
            planes = readLE16(bytes, 22);
            bits = readLE16(bytes, 24);
            paletteAt = 26;
        } else if (headerSize === 40 || headerSize === 64) {
            width = readLE32(bytes, 18) | 0;
            height = readLE32(bytes, 22) | 0;
            planes = readLE16(bytes, 26);
            bits = readLE16(bytes, 28);
            if (readLE32(bytes, 30) !== 0) {
                fail("This BMP is compressed. Hide4PGP only writes uncompressed bitmaps.");
            }
            paletteAt = 14 + headerSize;
        } else {
            fail("This BMP uses an unknown header size (" + headerSize + ").");
        }
        if (!width || !height) fail("The BMP has no pixels.");
        if (width < 0 || height < 0) {
            fail("This BMP is top-down or has a negative size. Hide4PGP writes ordinary bottom-up bitmaps.");
        }
        if (planes !== 1) fail("The BMP does not declare a single colour plane.");
        if (bits !== 8 && bits !== 24) {
            fail("Hide4PGP BMP carriers are 8- or 24-bit; this one uses " + bits + "-bit pixels.");
        }

        var rowBytes = bits === 24 ? width * 3 : width;
        var stride = (rowBytes + 3) & ~3;
        var dataEnd = pixelOffset + stride * (height - 1) + rowBytes;
        if (pixelOffset < 14 + headerSize || dataEnd > bytes.length) {
            fail("The BMP pixel data is truncated or starts inside the header.");
        }

        var entrySize = headerSize === 12 ? 3 : 4;
        var grey = bits === 8;
        if (grey) {
            if (paletteAt + 256 * entrySize > bytes.length) fail("The BMP palette is truncated.");
            for (var i = 0; i < 256; i++) {
                var entry = paletteAt + i * entrySize;
                if (bytes[entry] !== i || bytes[entry + 1] !== i || bytes[entry + 2] !== i) {
                    grey = false;
                    break;
                }
            }
        }

        var count = rowBytes * height;
        if (count > HIDE4PGP_MAX_POINTS) {
            fail("This BMP has more than 64 million sample bytes; it is too large for this page.");
        }
        var values = new Uint8Array(count);
        var out = 0;
        var y, row;

        if (bits === 24 || grey) {
            for (y = 0; y < height; y++) {
                row = pixelOffset + y * stride;
                values.set(bytes.subarray(row, row + rowBytes), out);
                out += rowBytes;
            }
            return {kind: "BMP", maxBits: 2, mediaLength: count, values: values};
        }

        // A palette carrier stores one bit per pixel: the red LSB of the entry
        // the pixel indexes, which Hide4PGP set when it rewrote the palette.
        var assigned = new Uint8Array(256);
        // Palette entries are stored B, G, R, 0; FirstLine reads the third byte.
        for (i = 0; i < 256; i++) assigned[i] = bytes[paletteAt + i * entrySize + 2] & 1;
        for (y = 0; y < height; y++) {
            row = pixelOffset + y * stride;
            for (var x = 0; x < width; x++) values[out++] = assigned[bytes[row + x]];
        }
        return {kind: "BMP", maxBits: 1, mediaLength: width * height, values: values};
    }

    function hide4pgpWav(bytes) {
        if (bytes.length < 12 || hide4pgpFourcc(bytes, 0) !== "RIFF" || hide4pgpFourcc(bytes, 8) !== "WAVE") {
            fail("The input does not start with a RIFF/WAVE header, so it is not a WAV carrier.");
        }
        var limit = readLE32(bytes, 4) + 8;
        if (limit > bytes.length) fail("The WAV is truncated: its RIFF size runs past the end of the file.");

        var position = 12;
        var fmtAt = -1, fmtLength = 0, afterFmt = 12;
        while (position + 8 <= limit) {
            var id = hide4pgpFourcc(bytes, position);
            var length = readLE32(bytes, position + 4);
            var next = position + 8 + length + (length & 1);
            if (next > bytes.length) fail("The WAV chunk \"" + id + "\" runs past the end of the file.");
            if (id === "fmt ") {
                fmtAt = position + 8;
                fmtLength = length;
                afterFmt = next;
                break;
            }
            position = next;
        }
        if (fmtAt < 0) fail("The WAV file has no fmt chunk.");
        if (fmtLength < 16 || fmtAt + 16 > bytes.length) fail("The WAV fmt chunk is too short to describe PCM audio.");
        var format = readLE16(bytes, fmtAt);
        var bits = readLE16(bytes, fmtAt + 14);
        if (format !== 1) {
            fail("Hide4PGP needs PCM WAV data, but this file uses format tag " + format + " (for example IEEE float or ADPCM).");
        }
        if (bits !== 8 && bits !== 16) {
            fail("Hide4PGP WAV carriers are 8- or 16-bit PCM; this one uses " + bits + " bits per sample.");
        }

        var dataSize = bits / 8;
        var ranges = [];
        var total = 0;
        position = afterFmt;
        while (position + 8 <= limit) {
            id = hide4pgpFourcc(bytes, position);
            length = readLE32(bytes, position + 4);
            next = position + 8 + length + (length & 1);
            if (next > bytes.length) fail("The WAV chunk \"" + id + "\" runs past the end of the file.");
            if (id === "data") {
                var samples = Math.floor(length / dataSize);
                total += samples;
                if (total > HIDE4PGP_MAX_POINTS) {
                    fail("This WAV has more than 64 million samples; it is too large for this page.");
                }
                ranges.push({at: position + 8, count: samples});
            }
            position = next;
        }
        if (!total) fail("The WAV file has no PCM data chunk.");

        var values = bits === 16 ? new Uint16Array(total) : new Uint8Array(total);
        var out = 0;
        for (var r = 0; r < ranges.length; r++) {
            for (var i = 0; i < ranges[r].count; i++) {
                values[out++] = bits === 16
                    ? readLE16(bytes, ranges[r].at + i * 2)
                    : bytes[ranges[r].at + i];
            }
        }
        return {kind: "WAV", maxBits: bits === 16 ? 4 : 1, mediaLength: total, values: values};
    }

    function hide4pgpVoc(bytes) {
        var signature = "reative Voice File\u001a";
        if (bytes.length < 22 || bytes[0] !== 0x43) {
            fail("The input does not start with a Creative Voice File header, so it is not a VOC carrier.");
        }
        for (var s = 0; s < signature.length; s++) {
            if (bytes[s + 1] !== signature.charCodeAt(s)) {
                fail("The input does not start with a Creative Voice File header, so it is not a VOC carrier.");
            }
        }

        var position = readLE16(bytes, 20);
        var ranges = [];
        var total = 0;
        var extended = false;
        while (position + 4 <= bytes.length) {
            var id = bytes[position];
            if (id === 0) break;
            var length = bytes[position + 1] + (readLE16(bytes, position + 2) << 8);
            var next = position + length + 4;
            if (next > bytes.length) fail("A VOC block runs past the end of the file.");
            if (extended && id !== 1) extended = false;
            var at = position + 4;
            var count = 0;
            if (id === 1) {
                if (length < 2) fail("A VOC voice block is too short.");
                if (extended) {
                    extended = false;
                } else if (bytes[at + 1] !== 0) {
                    fail("This VOC carrier is not 8-bit PCM (pack byte " + bytes[at + 1] + ").");
                }
                at += 2;
                count = length - 2;
            } else if (id === 2) {
                count = length;
            } else if (id === 8) {
                if (length < 3) fail("A VOC extended block is too short.");
                if (bytes[at + 2] !== 0) {
                    fail("This VOC carrier is not 8-bit PCM (pack byte " + bytes[at + 2] + ").");
                }
                extended = true;
            }
            if (count) {
                total += count;
                if (total > HIDE4PGP_MAX_POINTS) {
                    fail("This VOC has more than 64 million sample bytes; it is too large for this page.");
                }
                ranges.push({at: at, count: count});
            }
            position = next;
        }
        if (!total) fail("The VOC file has no 8-bit voice data.");

        var values = new Uint8Array(total);
        var out = 0;
        for (var r = 0; r < ranges.length; r++) {
            values.set(bytes.subarray(ranges[r].at, ranges[r].at + ranges[r].count), out);
            out += ranges[r].count;
        }
        return {kind: "VOC", maxBits: 1, mediaLength: total, values: values};
    }

    function hide4pgpCarrier(bytes, choice) {
        var explicit = choice == null ? "Auto" : String(choice);
        if (explicit !== "Auto" && explicit !== "BMP" && explicit !== "WAV" && explicit !== "VOC") {
            fail("Choose Auto, BMP, WAV or VOC for the Carrier setting.");
        }
        var detected = null;
        if (bytes.length >= 2 && bytes[0] === 0x42) detected = "BMP";
        else if (bytes.length >= 1 && bytes[0] === 0x43) detected = "VOC";
        else if (bytes.length >= 1 && bytes[0] === 0x52) detected = "WAV";
        if (!detected) {
            fail("Hide4PGP carriers are BMP, WAV or VOC files. The attached file does not start with BM, RIFF or a Creative Voice signature.");
        }
        if (explicit !== "Auto" && explicit !== detected) {
            fail("The file signature is " + detected + ", but Carrier is set to " + explicit + ". Choose Auto or the matching type.");
        }
        if (detected === "BMP") return hide4pgpBmp(bytes);
        if (detected === "WAV") return hide4pgpWav(bytes);
        return hide4pgpVoc(bytes);
    }

    function hide4pgpExtract(input, carrierArg) {
        var bytes = toBytes(input);
        var carrier = hide4pgpCarrier(bytes, carrierArg);
        var values = carrier.values;
        var mediaLength = carrier.mediaLength;
        var maxBits = carrier.maxBits;
        var last = 0;
        var at = 0;
        var shift = 0;
        var topBit = 0;
        var indicatorSum = 0;
        var bitsNeeded = 1;
        var bytesAvail = 1;
        var length = 0;
        var lengthBytes = 0;
        var target = -1;
        var out = null;
        var outAt = 0;

        while (at < values.length) {
            // Hide4PGP's line-draw bit distribution: every sample gets either the
            // floor or the ceiling of bits-needed/bits-remaining, in an even
            // spread across the carrier.
            var take = Math.floor((indicatorSum + bitsNeeded) / bytesAvail);
            indicatorSum = (indicatorSum + bitsNeeded) % bytesAvail;
            shift |= (values[at++] & ((1 << take) - 1)) << topBit;
            topBit += take;
            if (topBit < 8) continue;

            var scrambled = shift & 0xff;
            shift >>>= 8;
            topBit -= 8;
            var plain = 119;
            for (var i = 0; i < 8; i++) {
                if (scrambled & (1 << i)) plain ^= HIDE4PGP_DESCRAMBLE[i];
            }
            plain ^= last;
            last = scrambled;

            if (target >= 0) {
                out[outAt++] = plain;
                if (outAt === target) return toByteArray(out);
                continue;
            }

            length += plain;
            lengthBytes++;
            var complete = false;
            if (lengthBytes === 1) {
                if (length >= 64) length = length * 256 - 16320;
                else complete = true;
            } else if (lengthBytes === 2) {
                if (length >= 41024) length = length * 256 - 10461120;
                else complete = true;
            } else if (lengthBytes === 3) {
                if (length >= 1089600) length = length * 256 - 277848000;
                else complete = true;
            } else {
                complete = true;
            }
            if (!complete) continue;

            var capacity = Math.floor((mediaLength - lengthBytes) * maxBits / 8);
            if (length > capacity) {
                fail("This carrier's length field asks for " + length + " bytes, but only " + capacity +
                    " fit at this carrier's bit depth. It is probably not a Hide4PGP carrier, or it was re-saved, converted or truncated.");
            }
            if (length > MAX_OUTPUT) fail("The Hide4PGP payload is larger than this page will decode.");
            if (length === 0) return toByteArray(new Uint8Array(0));
            target = length;
            out = new Uint8Array(target);
            bitsNeeded = target * 8;
            bytesAvail = mediaLength - lengthBytes * 8;
            if (bytesAvail <= 0) fail("The carrier is too small to hold its own Hide4PGP length field.");
            indicatorSum = Math.floor(bytesAvail / 2);
        }

        fail("The carrier ended before the Hide4PGP payload was complete. It is probably not a Hide4PGP carrier, or it was re-saved, converted or truncated.");
    }

    /* --------------------------------------------------------------- zwsp-steg
     * zwsp-steg 1.0.1 (Pascal Severin, Apache-2.0) maps each UTF-16 code unit
     * to a fixed number of base-N digits: 11 base-3 digits with U+200B/U+200C/
     * U+200D, or 7 base-5 digits with U+200E/U+200F added in full mode.
     * Decoding concatenates every alphabet character in the input, ignores all
     * other characters (a visible cover can surround the stream), and converts
     * each group back with String.fromCharCode. There is no header, length,
     * terminator, password or checksum.
     */
    var ZWSPSTEG_3 = ["\u200b", "\u200c", "\u200d"];
    var ZWSPSTEG_5 = ["\u200b", "\u200c", "\u200d", "\u200e", "\u200f"];

    function zwspStegDigits(input, full) {
        var alphabet = full ? ZWSPSTEG_5 : ZWSPSTEG_3;
        var text = input == null ? "" : String(input);
        var digits = "";
        for (var i = 0; i < text.length; i++) {
            var index = alphabet.indexOf(text.charAt(i));
            if (index >= 0) digits += index;
        }
        return digits;
    }

    function zwspStegMode(input, mode) {
        var name = String(mode == null ? "Auto" : mode);
        if (/3-symbol|ZWSP/i.test(name)) return "3";
        if (/5-symbol|full/i.test(name)) return "5";
        var text = input == null ? "" : String(input);
        var three = zwspStegDigits(text, false).length;
        var five = zwspStegDigits(text, true).length;
        if (three === 0 && five === 0) {
            fail("No zwsp-steg zero-width characters were found. Paste the carrier text exactly as the tool produced it; trimming or re-encoding can remove them.");
        }
        if (/[\u200e\u200f]/.test(text)) return "5";
        if (three % 11 !== 0 && five % 7 === 0) return "5";
        return "3";
    }

    function zwspStegDecode(input, full) {
        var digits = zwspStegDigits(input, full);
        var padding = full ? 7 : 11;
        var base = full ? 5 : 3;
        if (!digits.length) {
            fail("No zwsp-steg zero-width characters were found. Paste the carrier text exactly as the tool produced it; trimming or re-encoding can remove them.");
        }
        if (digits.length % padding !== 0) {
            fail("This zero-width stream is not a whole number of zwsp-steg code units. Check the Mode setting: the 3-symbol alphabet uses 11 digits per character and the full alphabet uses 7.");
        }
        var out = "";
        for (var i = 0; i < digits.length; i += padding) {
            out += String.fromCharCode(parseInt(digits.slice(i, i + padding), base));
        }
        return out;
    }

    function extractZwspSteg(input, mode) {
        return zwspStegDecode(input, zwspStegMode(input, mode) === "5");
    }

    /* ------------------------------------------------------------------- Steg
     * geezee's Steg 1.0 (D, GPL-3) replaces each ASCII space in the cover with
     * one of eight space-like characters: U+0020, U+00A0, U+2003, U+2002,
     * U+2000, U+2004, U+2005 and U+2008. Each character carries three bits,
     * most-significant bit first. Decoding scans every character in the input,
     * ignores all others, regroups the three-bit values into bytes and stops at
     * the first NUL. There is no header, length, password or checksum.
     */
    var STEG_SPACES = [32, 160, 8195, 8194, 8192, 8196, 8197, 8200];

    function geezeeStegExtract(input) {
        var text = input == null ? "" : String(input);
        var bits = [];
        for (var i = 0; i < text.length; i++) {
            var code = text.codePointAt(i);
            if (code > 0xffff) i++;
            var index = STEG_SPACES.indexOf(code);
            if (index >= 0) bits.push((index >>> 2) & 1, (index >>> 1) & 1, index & 1);
        }
        if (!bits.length) {
            fail("No Steg space characters were found. Paste the carrier text exactly as the tool wrote it; copying it through a normaliser can replace the eight space-like characters with plain spaces.");
        }
        if (bits.length < 8) {
            fail("The Steg carrier is too short to contain a message.");
        }
        var out = [];
        for (var at = 0; at < bits.length; at += 8) {
            var value = 0;
            for (var n = 0; n < 8 && at + n < bits.length; n++) value = (value << 1) | bits[at + n];
            if (value === 0) break;
            if (out.length >= MAX_OUTPUT) fail("The Steg message is larger than this page will decode.");
            out.push(value & 0xff);
        }
        if (!out.length) {
            fail("The Steg whitespace decoded to an empty message. Check that this is a Steg carrier and that its space characters were preserved.");
        }
        return utf8Decode(Uint8Array.from(out));
    }

    /* --------------------------------------------------------------- PDFStego
     * aagallag's PDFStego encrypts the hidden file with AES-128-GCM, writes
     * IV (12 bytes) || tag (16 bytes) || ciphertext, base64-encodes that, and
     * draws it as invisible text (font size 0) on the last page. PoDoFo writes
     * the text as a hex string in a Flate-compressed content stream. The page
     * structure is not needed: every stream is inflated, every literal and hex
     * string is decoded, and each base64 run is tried against the GCM tag. A
     * wrong password or a non-PDFStego blob therefore fails authentication
     * instead of returning garbage.
     */
    var PDFSTEGO_MIN_BASE64 = 40;
    var PDFSTEGO_STREAM_LIMIT = 64 * 1024 * 1024;

    function pdfStegoBase64Runs(text, out) {
        var pattern = /[A-Za-z0-9+\/]{40,}={0,2}/g;
        var match;
        while ((match = pattern.exec(text)) !== null) out.push(match[0]);
    }

    function pdfStegoHexText(hex) {
        var clean = hex.replace(/\s+/g, "");
        if (!clean.length || (clean.length & 1)) return "";
        var text = "";
        for (var i = 0; i < clean.length; i += 2) {
            text += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
        }
        return text;
    }

    function pdfStegoLiteralText(value) {
        return value.replace(/\\([0-7]{1,3}|\r?\n|[\s\S])/g, function (all, esc) {
            if (esc === "\n" || esc === "\r" || esc === "\r\n") return "";
            if (/^[0-7]+$/.test(esc)) return String.fromCharCode(parseInt(esc, 8) & 0xff);
            if (esc === "n") return "\n";
            if (esc === "r") return "\r";
            if (esc === "t") return "\t";
            if (esc === "b") return "\b";
            if (esc === "f") return "\f";
            return esc;
        });
    }

    function pdfStegoCollect(text, out) {
        pdfStegoBase64Runs(text, out);
        var hex = /<([0-9A-Fa-f\s]+)>/g;
        var match;
        while ((match = hex.exec(text)) !== null) {
            var decoded = pdfStegoHexText(match[1]);
            if (decoded) pdfStegoBase64Runs(decoded, out);
        }
        var literal = /\(((?:\\.|[^\\()])*)\)/g;
        while ((match = literal.exec(text)) !== null) {
            var value = pdfStegoLiteralText(match[1]);
            if (value) pdfStegoBase64Runs(value, out);
        }
    }

    function pdfStegoStreamRanges(text) {
        var ranges = [];
        var at = 0;
        while (at < text.length) {
            var streamAt = text.indexOf("stream", at);
            if (streamAt < 0) break;
            if (streamAt >= 3 && text.slice(streamAt - 3, streamAt) === "end") {
                at = streamAt + 6;
                continue;
            }
            var start = streamAt + 6;
            if (text.charAt(start) === "\r") start++;
            if (text.charAt(start) === "\n") start++;
            var dictAt = text.lastIndexOf("<<", streamAt);
            var objAt = text.lastIndexOf(" obj", streamAt);
            var dict = dictAt > objAt ? text.slice(dictAt, streamAt) : "";
            var lengthMatch = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
            var end = -1;
            if (lengthMatch) {
                var length = Number(lengthMatch[1]);
                if (length >= 0 && start + length <= text.length &&
                    /^\r?\n?endstream/.test(text.slice(start + length, start + length + 20))) {
                    end = start + length;
                }
            }
            if (end < 0) {
                end = text.indexOf("endstream", start);
                if (end < 0) break;
                if (text.charAt(end - 1) === "\n") end--;
                if (text.charAt(end - 1) === "\r") end--;
            }
            if (end > start) ranges.push({start: start, end: end, dictionary: dict});
            at = end + 9;
        }
        return ranges;
    }

    async function pdfStegoInflate(bytes) {
        if (typeof DecompressionStream !== "function" || bytes.length > PDFSTEGO_STREAM_LIMIT) return null;
        try {
            var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
            var out = new Uint8Array(await new Response(stream).arrayBuffer());
            return out.length <= PDFSTEGO_STREAM_LIMIT ? out : null;
        } catch (err) {
            return null;
        }
    }

    function pdfStegoBase64Bytes(text) {
        if (!text.length || text.length % 4 !== 0) return null;
        try {
            var binary = atob(text);
            var out = new Uint8Array(binary.length);
            for (var i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
            return out;
        } catch (err) {
            return null;
        }
    }

    async function pdfStegoExtract(input, password) {
        var bytes = toBytes(input);
        if (bytes.length < 5 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4]) !== "%PDF-") {
            fail("PDFStego's carrier must be a PDF file (the input does not start with %PDF-).");
        }
        var decoder = new TextDecoder("latin1");
        var text = decoder.decode(bytes);
        if (/\/Encrypt\b/.test(text)) {
            fail("This PDF is encrypted. PDFStego writes its payload into an unencrypted PDF; remove the PDF's own encryption first.");
        }

        var candidates = [];
        pdfStegoCollect(text, candidates);
        var ranges = pdfStegoStreamRanges(text);
        for (var r = 0; r < ranges.length; r++) {
            var range = ranges[r];
            var data = bytes.subarray(range.start, range.end);
            pdfStegoCollect(decoder.decode(data), candidates);
            if (/\/FlateDecode\b/.test(range.dictionary)) {
                var inflated = await pdfStegoInflate(data);
                if (inflated) pdfStegoCollect(decoder.decode(inflated), candidates);
            }
        }

        var unique = [];
        var seen = Object.create(null);
        for (var i = 0; i < candidates.length && unique.length < 4096; i++) {
            var candidate = candidates[i];
            if (candidate.length < PDFSTEGO_MIN_BASE64 || candidate.length % 4 !== 0 || seen[candidate]) continue;
            seen[candidate] = true;
            unique.push(candidate);
        }
        if (!unique.length) {
            fail("No PDFStego base64 payload was found. Use the PDF exactly as PDFStego wrote it; this operation does not read PDFs that were re-saved with their text layer flattened.");
        }

        var key = await pbkdf2Sha1(
            utf8Encode(password == null ? "" : String(password)),
            utf8Encode("barf"), 10000, 16);
        var subtle = webCryptoSubtle();
        var cryptoKey = await subtle.importKey("raw", key, {name: "AES-GCM"}, false, ["decrypt"]);
        for (var c = 0; c < unique.length; c++) {
            var blob = pdfStegoBase64Bytes(unique[c]);
            if (!blob || blob.length < 28) continue;
            var ciphertext = blob.subarray(28);
            var sealed = new Uint8Array(ciphertext.length + 16);
            sealed.set(ciphertext, 0);
            sealed.set(blob.subarray(12, 28), ciphertext.length);
            try {
                var plain = await subtle.decrypt(
                    {name: "AES-GCM", iv: blob.subarray(0, 12), tagLength: 128},
                    cryptoKey, sealed);
                if (plain.byteLength > MAX_OUTPUT) fail("The PDFStego payload is larger than this page will decode.");
                return toByteArray(new Uint8Array(plain));
            } catch (err) {
                // A base64 string elsewhere in the PDF will not authenticate.
            }
        }
        fail("No PDFStego payload could be decrypted. Check the password, and use the PDF exactly as PDFStego wrote it; GCM rejects a wrong key or an altered payload.");
    }

    /* --------------------------------------------------------------- pdf_hide
     * Nicolas Canceill's PDF HIDE 0.0 hides n-bit numerals in the numeric
     * operands of a content stream's TJ kerning arrays. After qpdf rewrites the
     * PDF in QDF mode, the encoder walks every line holding a TJ array. With the
     * original algorithm it seeds a logistic map from SHA-1(key) and only uses
     * values that are non-zero and at most 2^nbits; values below the redundancy
     * threshold are skipped. The first 20 used numerals are SHA-1(payload), the
     * next carry the payload and the last 20 are SHA-1(key); the decoder finds
     * that key marker, rebuilds the bits and verifies the payload hash.
     *
     * The -i improvement mode replaces the logistic map with Python's
     * random.Random(key), accepts any non-zero TJ value rather than only the
     * n-bit range, and normally shifts by zero instead of one. With
     * --custom-range it also restricts values to the LaTeX kerning range.
     * The key controls the sequence and marker, not encryption; a wrong key
     * normally fails the marker search, and a wrong setting fails CheckStr.
     */
    var PDFHIDE_STREAM_LIMIT = 64 * 1024 * 1024;

    function pdfHideDigestNums(bytes, nbits) {
        var digest = f5Sha1(bytes);
        var modulus = Math.pow(2, nbits);
        var nums = [];
        for (var i = 0; i < 20; i++) nums.push(digest[i] % modulus);
        return nums;
    }

    function pdfHideChaotic(flagNums) {
        var digits = "";
        for (var i = 0; i < flagNums.length; i++) digits += String(flagNums[i]);
        var x = parseFloat("0." + digits);
        return {
            next: function () {
                x = 3.8 * x * (1 - x);
                return x;
            }
        };
    }

    // Python's random.Random(str) seeds MT19937 from the UTF-8 string appended
    // to its SHA-512 digest. Python's seed conversion is version 2, then
    // init_by_array consumes the big-endian integer as little-endian words.
    async function pdfHidePythonRandom(seedText) {
        var seedBytes = utf8Encode(seedText);
        var digest = await sha512(seedBytes);
        var material = new Uint8Array(seedBytes.length + digest.length);
        material.set(seedBytes, 0);
        material.set(digest, seedBytes.length);
        var key = [];
        // int.from_bytes is big-endian, but init_by_array wants little-endian
        // 32-bit words. Read each group from the end in big-endian order; the
        // final short group at the front is a small high word, not shifted up.
        for (var end = material.length; end > 0;) {
            var start = Math.max(0, end - 4);
            var word = 0;
            for (var n = start; n < end; n++) word = (word << 8) | material[n];
            key.push(word >>> 0);
            end = start;
        }
        while (key.length && key[key.length - 1] === 0) key.pop();
        if (!key.length) key.push(0);

        var mt = new Uint32Array(624);
        var index = 624;

        function initGenrand(seed) {
            mt[0] = seed >>> 0;
            for (var j = 1; j < 624; j++) {
                var previous = mt[j - 1];
                mt[j] = (Math.imul(1812433253, previous ^ (previous >>> 30)) + j) >>> 0;
            }
            index = 624;
        }

        function initByArray(words) {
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
                mt[i] = (mt[(i + 397) % 624] ^ (y >>> 1) ^
                    ((y & 1) ? 0x9908b0df : 0)) >>> 0;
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

        initByArray(key);
        return {
            random: function () {
                var a = int32() >>> 5;
                var b = int32() >>> 6;
                return (a * 67108864 + b) / 9007199254740992;
            }
        };
    }

    function pdfHideLmgt(nbits, limit) {
        var m = 0;
        var n = Math.pow(2, nbits);
        var l = Math.abs(limit);
        while (m * n < l) m++;
        return limit < 0 ? -(m * n) : m * n;
    }

    function pdfHideGmlt(nbits, limit) {
        var m = 0;
        var n = Math.pow(2, nbits);
        var l = Math.abs(limit);
        while (m * n < l) m++;
        return limit < 0 ? -(m - 1) * n : (m - 1) * n;
    }

    function pdfHideInCustomRange(value, nbits) {
        return (value <= pdfHideLmgt(nbits, -250) && value > pdfHideGmlt(nbits, -333)) ||
            (value <= pdfHideLmgt(nbits, -334) && value > pdfHideGmlt(nbits, -450));
    }

    function pdfHideSameNums(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    function pdfHideScanLines(text, onValue) {
        var at = 0;
        while (at <= text.length) {
            var end = text.indexOf("\n", at);
            if (end < 0) end = text.length;
            var line = text.slice(at, end);
            if (line.charAt(line.length - 1) === "\r") line = line.slice(0, -1);
            // The vendor scans the whole line only when it holds a TJ array.
            if (/\[(.*)\][ ]?TJ/.test(line)) {
                var pattern = /[>)](-?[0-9]+)[<(]/g;
                var match;
                while ((match = pattern.exec(line)) !== null) onValue(Number(match[1]));
            }
            if (end === text.length) break;
            at = end + 1;
        }
    }

    function pdfHideBinary(nums, nbits) {
        var bits = "";
        var modulus = Math.pow(2, nbits);
        for (var i = 0; i < nums.length; i++) {
            bits += (nums[i] % modulus).toString(2).padStart(nbits, "0");
        }
        var remainder = bits.length % 8;
        if (remainder) {
            if (parseInt(bits.slice(0, remainder), 2) > 0) {
                bits = "0".repeat(8 - remainder) + bits;
            } else {
                bits = bits.slice(remainder);
            }
        }
        var out = new Uint8Array(bits.length / 8);
        for (var j = 0; j < out.length; j++) {
            out[j] = parseInt(bits.slice(j * 8, j * 8 + 8), 2);
        }
        return out;
    }

    /* ------------------------------------------------------------- pdf_hide writer
     * The same scan the extractor runs, with the used characters rewritten to carry the
     * CheckStr, the payload and the FlagStr. Numerals change width, so each affected
     * content stream is rebuilt rather than patched in place.
     */
    async function pdfHideEncode(input, keyArg, nbitsArg, redundancyArg, improveArg, customArg, payload) {
        var bytes = toBytes(input);
        if (bytes.length < 5 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4]) !== "%PDF-") {
            fail("pdf_hide's carrier must be a PDF file.");
        }
        var decoder = new TextDecoder("latin1");
        var text = decoder.decode(bytes);
        if (/\/Encrypt\b/.test(text)) fail("This PDF is encrypted; pdf_hide writes into an unencrypted PDF.");

        var key = keyArg == null ? "" : String(keyArg);
        var improve = Boolean(improveArg);
        var wantCustom = Boolean(customArg);
        var nbits = Number(nbitsArg == null ? 4 : nbitsArg);
        if (!Number.isFinite(nbits) || nbits !== Math.floor(nbits) || nbits < 1 || nbits > 8) {
            fail("pdf_hide's bit depth (-n) must be a whole number from 1 to 8.");
        }
        if (wantCustom) nbits = Math.min(nbits, 6);
        var redundancy = Number(redundancyArg == null ? 0.1 : redundancyArg);
        if (!Number.isFinite(redundancy) || redundancy < 0 || redundancy > 1) {
            fail("pdf_hide's redundancy (-r) must be between 0 and 1.");
        }
        var customrange = improve && wantCustom;
        var modulus = Math.pow(2, nbits);
        var nums = pdfHideDigestNums(utf8Encode(key), nbits);
        var ch = improve ? await pdfHidePythonRandom(key) : pdfHideChaotic(nums);

        // The characters the reader will use, in scan order, with their stream and offset.
        var ranges = pdfStegoStreamRanges(text);
        var streamTexts = [];
        var used = [];
        for (var r = 0; r < ranges.length; r++) {
            var range = ranges[r];
            var data = bytes.subarray(range.start, range.end);
            var streamText = decoder.decode(data);
            var flate = /\/FlateDecode\b/.test(range.dictionary) && data.length <= PDFHIDE_STREAM_LIMIT;
            if (flate) {
                var inflated = await pdfStegoInflate(data);
                if (inflated) streamText = decoder.decode(inflated);
            }
            streamTexts.push({text: streamText, flate: flate});
            (function (streamIndex) {
                var at = 0;
                var source = streamText;
                while (at <= source.length) {
                    var end = source.indexOf("\n", at);
                    if (end < 0) end = source.length;
                    var line = source.slice(at, end);
                    if (/\[(.*)\][ ]?TJ/.test(line)) {
                        var pattern = /[>)](-?[0-9]+)[<(]/g;
                        var match;
                        while ((match = pattern.exec(line)) !== null) {
                            var value = Number(match[1]);
                            var draw;
                            if (improve) {
                                do {
                                    draw = ch.random();
                                } while (draw === 0);
                            } else {
                                draw = ch.next();
                            }
                            if ((!improve && Math.abs(value) > modulus) || value === 0 ||
                                draw < redundancy || (customrange && !pdfHideInCustomRange(value, nbits))) {
                                continue;
                            }
                            // The numeral's text starts after the leading [>)] character.
                            var offset = at + match.index + 1;
                            used.push({stream: streamIndex, start: offset, length: match[1].length, value: Math.abs(value)});
                        }
                    }
                    if (end === source.length) break;
                    at = end + 1;
                }
            })(streamTexts.length - 1);
        }

        // CheckStr, the payload numerals and the FlagStr.
        var check = pdfHideDigestNums(payload, nbits);
        var bits = "";
        for (var i = 0; i < payload.length; i++) bits += payload[i].toString(2).padStart(8, "0");
        while (bits.length % nbits) bits = "0" + bits;
        var bodyNums = [];
        for (i = 0; i < bits.length; i += nbits) bodyNums.push(parseInt(bits.slice(i, i + nbits), 2));
        var targets = check.concat(bodyNums, nums);
        if (used.length < targets.length) {
            fail("This PDF has only " + used.length + " usable TJ numerals; " + targets.length + " are needed. Use a larger carrier or a lower bit depth.");
        }
        var normalrange = customrange ? 0 : 1;
        var edits = [];
        for (i = 0; i < targets.length; i++) {
            var wanted = targets[i] + normalrange;
            var entry = used[i];
            edits.push({stream: entry.stream, start: entry.start, length: entry.length, text: String(wanted)});
        }

        // Apply the edits per stream, back to front, then rebuild each stream.
        var out = text;
        for (var st = 0; st < streamTexts.length; st++) {
            var mine = edits.filter(function (e) { return e.stream === st; }).sort(function (a, b) { return b.start - a.start; });
            if (!mine.length) continue;
            var updated = streamTexts[st].text;
            for (i = 0; i < mine.length; i++) {
                var e = mine[i];
                updated = updated.slice(0, e.start) + e.text + updated.slice(e.start + e.length);
            }
            var newBytes = streamTexts[st].flate ? await CF_HIDE.zlibDeflate(CF_HIDE.utf8Encode(updated)) : CF_HIDE.utf8Encode(updated);
            var oldBytes = bytes.subarray(ranges[st].start, ranges[st].end);
            var oldText = decoder.decode(oldBytes);
            // Replace this stream's payload in the rebuilt PDF text.
            var atInOut = out.indexOf(oldText);
            if (atInOut < 0) fail("This PDF's stream could not be located for rewriting.");
            out = out.slice(0, atInOut) + decoder.decode(newBytes) + out.slice(atInOut + oldText.length);
            // Keep the dictionary's /Length in step when it is a plain number.
            var lengthMatch = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(ranges[st].dictionary);
            if (lengthMatch) {
                var dictStart = ranges[st].start - ranges[st].dictionary.length;
                var before = out.slice(0, dictStart);
                var dict = ranges[st].dictionary.replace(/\/Length\s+\d+/, "/Length " + newBytes.length);
                // Re-find the dictionary in the rebuilt text: the stream swap may have moved it.
                out = out.replace(ranges[st].dictionary, dict);
            }
        }
        var result = new Uint8Array(out.length);
        for (i = 0; i < out.length; i++) result[i] = out.charCodeAt(i) & 0xff;
        return result;
    }

    async function pdfHideExtract(input, keyArg, nbitsArg, redundancyArg, improveArg, customArg) {
        var bytes = toBytes(input);
        if (bytes.length < 5 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4]) !== "%PDF-") {
            fail("pdf_hide's carrier must be a PDF file (the input does not start with %PDF-).");
        }
        var decoder = new TextDecoder("latin1");
        var text = decoder.decode(bytes);
        if (/\/Encrypt\b/.test(text)) {
            fail("This PDF is encrypted. pdf_hide writes its payload into an unencrypted PDF; remove the PDF's own encryption first.");
        }

        var key = keyArg == null ? "" : String(keyArg);
        var improve = Boolean(improveArg);
        var wantCustom = Boolean(customArg);
        var nbits = Number(nbitsArg == null ? 4 : nbitsArg);
        if (!Number.isFinite(nbits) || nbits !== Math.floor(nbits) || nbits < 1 || nbits > 8) {
            fail("pdf_hide's bit depth (-n) must be a whole number from 1 to 8.");
        }
        // The vendor CLI clamps --custom-range to six bits before constructing
        // the decoder, although the range itself is only applied with -i.
        if (wantCustom) nbits = Math.min(nbits, 6);
        var redundancy = Number(redundancyArg == null ? 0.1 : redundancyArg);
        if (!Number.isFinite(redundancy) || redundancy < 0 || redundancy > 1) {
            fail("pdf_hide's redundancy (-r) must be between 0 and 1.");
        }
        var customrange = improve && wantCustom;
        var nums = pdfHideDigestNums(utf8Encode(key), nbits);
        var ch = improve ? await pdfHidePythonRandom(key) : pdfHideChaotic(nums);
        var modulus = Math.pow(2, nbits);
        var tjs = [];

        function scanValue(value) {
            var draw;
            if (improve) {
                do {
                    draw = ch.random();
                } while (draw === 0);
            } else {
                draw = ch.next();
            }
            if ((!improve && Math.abs(value) > modulus) || value === 0 ||
                draw < redundancy || (customrange && !pdfHideInCustomRange(value, nbits))) {
                return;
            }
            tjs.push(Math.abs(value));
        }

        var ranges = pdfStegoStreamRanges(text);
        for (var r = 0; r < ranges.length; r++) {
            var range = ranges[r];
            var data = bytes.subarray(range.start, range.end);
            var streamText = decoder.decode(data);
            if (/\/FlateDecode\b/.test(range.dictionary) && data.length <= PDFHIDE_STREAM_LIMIT) {
                var inflated = await pdfStegoInflate(data);
                if (inflated) streamText = decoder.decode(inflated);
            }
            pdfHideScanLines(streamText, scanValue);
        }
        if (!tjs.length) {
            fail("No pdf_hide TJ numerals were found. Use the PDF exactly as pdf_hide wrote it; this operation reads uncompressed content streams and Flate-compressed streams.");
        }

        var normalrange = customrange ? 0 : 1;
        for (var i = 0; i < tjs.length; i++) {
            tjs[i] = ((tjs[i] - normalrange) % modulus + modulus) % modulus;
        }

        var doubled = tjs.concat(tjs);
        var found = -1;
        for (var c = 0, at = 20; c < tjs.length; c++, at++) {
            if (pdfHideSameNums(doubled.slice(at, at + 20), nums)) {
                found = at;
                break;
            }
        }
        if (found < 0) {
            fail("No pdf_hide FlagStr was found. Check the key, bit depth, redundancy, Improvements and Custom range settings; the carrier must be the PDF pdf_hide wrote.");
        }

        var checkstr = doubled.slice(0, 20);
        var embedded = doubled.slice(20, found);
        var payload = pdfHideBinary(embedded, nbits);
        if (payload.length > MAX_OUTPUT) {
            fail("The pdf_hide payload is larger than this page will decode.");
        }
        if (!pdfHideSameNums(checkstr, pdfHideDigestNums(payload, nbits))) {
            fail("The pdf_hide CheckStr does not match. Check the key and settings, and use the PDF exactly as pdf_hide wrote it; re-saving or re-compressing the text layer can change the TJ values.");
        }
        return toByteArray(payload);
    }

    /* --------------------------------------------------------------- WavSteg
     * stego-lsb 1.7.4's WavSteg hides payload bytes in the least-significant
     * bits of the interleaved PCM samples. Its bit reader walks each sample's
     * raw little-endian bytes, takes the last n bits of the group (the low bits
     * of the most-significant byte, not of the sample integer), and packs them
     * most-significant bit first; Python's wave module means RIFF/WAVE integer
     * PCM only (8/16/24/32-bit samples, mono or multichannel). There is no
     * header, magic or length, so the -n and -b settings used to hide have to
     * be given to recovery. The default -n is 2; a -b of 0 here means the
     * carrier's whole LSB capacity, which is useful only as a scan.
     */
    function wavFourCC(bytes, offset) {
        return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    }

    function wavStegParse(input, label) {
        label = label || "WavSteg";
        var bytes = toBytes(input);
        if (bytes.length < 12 || wavFourCC(bytes, 0) !== "RIFF" || wavFourCC(bytes, 8) !== "WAVE") {
            fail(label + " needs a RIFF/WAVE file. Attach the WAV carrier the tool wrote, not a converted or re-exported copy.");
        }

        var format = null;
        var dataOffset = -1;
        var dataSize = 0;
        var at = 12;
        while (at + 8 <= bytes.length) {
            var id = wavFourCC(bytes, at);
            var size = readLE32(bytes, at + 4);
            var start = at + 8;
            if (start + size > bytes.length) {
                fail("The WAV file is truncated inside its \"" + id + "\" chunk.");
            }
            if (id === "fmt " && !format) {
                if (size < 16) fail("The WAV fmt chunk is too short to describe its samples.");
                var audioFormat = readLE16(bytes, start);
                var channels = readLE16(bytes, start + 2);
                var sampleRate = readLE32(bytes, start + 4);
                var blockAlign = readLE16(bytes, start + 12);
                var bitsPerSample = readLE16(bytes, start + 14);
                if (audioFormat === 0xfffe) {
                    if (size < 40 || readLE16(bytes, start + 16) < 22) {
                        fail("The WAV extensible format chunk is too short.");
                    }
                    var pcmGuid = [0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00,
                        0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71];
                    for (var g = 0; g < pcmGuid.length; g++) {
                        if (bytes[start + 24 + g] !== pcmGuid[g]) {
                            fail("This WAV uses an extensible sub-format other than integer PCM. " + label + " reads PCM samples only.");
                        }
                    }
                    audioFormat = 1;
                }
                if (audioFormat !== 1) {
                    fail("This WAV uses audio format 0x" + audioFormat.toString(16) + ". " + label + " reads integer PCM samples only (not float, A-law, mu-law or ADPCM).");
                }
                if (bitsPerSample !== 8 && bitsPerSample !== 16 && bitsPerSample !== 24 && bitsPerSample !== 32) {
                    fail(label + " supports 8, 16, 24 or 32 bits per sample; this WAV uses " + bitsPerSample + ".");
                }
                if (!channels || blockAlign !== channels * (bitsPerSample / 8)) {
                    fail("The WAV's channel count and block alignment do not agree with its sample width.");
                }
                format = {
                    channels: channels,
                    sampleRate: sampleRate,
                    bitsPerSample: bitsPerSample,
                    sampleBytes: bitsPerSample / 8,
                    blockAlign: blockAlign
                };
            } else if (id === "data" && dataOffset < 0) {
                dataOffset = start;
                dataSize = size;
            }
            at = start + size + (size & 1);
        }

        if (!format) fail("The WAV has no fmt chunk.");
        if (dataOffset < 0) fail("The WAV has no data chunk.");
        var frames = Math.floor(dataSize / format.blockAlign);
        if (!frames) fail("The WAV data chunk contains no complete sample frames.");
        return {
            bytes: bytes,
            dataOffset: dataOffset,
            dataSize: dataSize,
            sampleBytes: format.sampleBytes,
            sampleCount: frames * format.channels,
            channels: format.channels,
            sampleRate: format.sampleRate,
            bitsPerSample: format.bitsPerSample
        };
    }

    function wavStegFromWav(input, lsbArg, byteCountArg) {
        var wav = wavStegParse(input);
        var lsb = Number(lsbArg);
        if (!isFinite(lsb) || Math.floor(lsb) !== lsb || lsb < 1 || lsb > 8) {
            fail("Choose 1 to 8 LSBs per sample.");
        }
        var capacity = Math.floor(wav.sampleCount * lsb / 8);
        var count = byteCountArg == null ? 0 : Number(byteCountArg);
        if (!isFinite(count) || count < 0) fail("Bytes to recover must be zero or a positive whole number.");
        count = Math.floor(count);
        if (count === 0) count = capacity;
        if (!count) fail("This WAV has no complete sample frames to read.");
        if (count > capacity) {
            fail("This WAV carries at most " + capacity + " bytes at " + lsb +
                " LSBs per sample; the request was " + count + ".");
        }
        if (count > MAX_OUTPUT) fail("The requested WavSteg output is larger than this page will decode.");

        var out = new Uint8Array(count);
        var outAt = 0;
        var bitBuffer = 0;
        var bitCount = 0;
        for (var i = 0; i < wav.sampleCount && outAt < count; i++) {
            // WavSteg slices the last n bits off the raw little-endian sample
            // group, so for 16/24/32-bit audio this is the most-significant
            // byte's low bits, not the sample integer's least-significant bits.
            var low = wav.bytes[wav.dataOffset + (i + 1) * wav.sampleBytes - 1];
            for (var b = lsb - 1; b >= 0; b--) {
                bitBuffer = (bitBuffer << 1) | ((low >>> b) & 1);
                if (++bitCount === 8) {
                    out[outAt++] = bitBuffer;
                    bitBuffer = 0;
                    bitCount = 0;
                    if (outAt === count) break;
                }
            }
        }
        if (outAt !== count) {
            fail("The WAV data ended before the requested byte count could be read.");
        }
        return toByteArray(out);
    }

    /* -------------------------------------------------------------- HiddenWave
     * techchipnet's HiddenWave (HiddenWave.py / ExWave.py) writes one message
     * bit into the least-significant bit of every byte of the WAV's PCM data,
     * not one bit per sample. Eight bits make one character, most-significant
     * bit first, and the vendor encoder pads the message with '#' so its decoder
     * can stop at the first "###". There is no password, length prefix,
     * compression or signature. The scripts use Python's ord()/chr(), so the
     * recovered bytes are returned as Latin-1 text; ASCII is the normal case.
     */
    function hiddenWaveExtract(input) {
        var wav = wavStegParse(input, "HiddenWave");
        var scan = wav.sampleCount * wav.sampleBytes;
        var chars = [];
        var value = 0;
        var bitCount = 0;
        for (var i = 0; i < scan; i++) {
            value = (value << 1) | (wav.bytes[wav.dataOffset + i] & 1);
            if (++bitCount === 8) {
                chars.push(value);
                value = 0;
                bitCount = 0;
                var n = chars.length;
                if (n >= 3 && chars[n - 1] === 35 && chars[n - 2] === 35 && chars[n - 3] === 35) {
                    chars.length = n - 3;
                    var text = "";
                    for (var c = 0; c < chars.length; c++) text += String.fromCharCode(chars[c]);
                    return text;
                }
                if (n > MAX_OUTPUT) {
                    fail("The HiddenWave message is larger than this page will decode.");
                }
            }
        }
        fail("No HiddenWave end marker (###) was found in this WAV. Attach the WAV HiddenWave wrote, not the original cover; the vendor tool terminates its text with three hash characters.");
    }

    /* ---------------------------------------------------------------- Stegano
     * Stegano 3.0's LSB module (the stegano-lsb CLI, stegano.lsb.hide) writes
     * the message into the low bit of each pixel's red, green and blue
     * channels: three bits per pixel, most-significant bit first. The payload
     * opens with an ASCII decimal byte count and a colon, so the decoder stops
     * after that many message bytes. Without -g the pixels are visited in
     * identity order, n = 0, 1, 2, ... with col = n % width and row =
     * floor(n / width), i.e. scanline order. The -g sequences below (primes,
     * composites, triangular numbers, Fibonacci, logarithmic, LFSR) only change
     * that visiting order, and -s skips that many values first. There is no
     * password, encryption, compression or signature, and the vendor supports
     * UTF-8 and UTF-32LE only. Stegano's Fermat, Mersenne, Carmichael,
     * Ackermann and Shi-Tomasi orders are not offered: the first four cannot
     * address a useful number of pixels, and the last needs OpenCV corner
     * detection.
     */
    var STEGANO_GENERATORS = {
        "Default (identity)": "identity",
        "Triangular numbers": "triangular",
        "Eratosthenes (primes)": "eratosthenes",
        "Composite numbers": "composite",
        "Fibonacci": "fibonacci",
        "Logarithmic": "logarithmic",
        "LFSR": "lfsr"
    };

    // Stegano's polynomial taps, indexed by the LFSR register size (n).
    var STEGANO_LFSR_TAPS = {
        2: [2, 1], 3: [3, 1], 4: [4, 1], 5: [5, 2], 6: [6, 1], 7: [7, 1],
        8: [8, 4, 3, 2], 9: [9, 4], 10: [10, 3], 11: [11, 2],
        12: [12, 6, 4, 1], 13: [13, 4, 3, 1], 14: [14, 8, 6, 1], 15: [15, 1],
        16: [16, 12, 3, 1], 17: [17, 3], 18: [18, 7], 19: [19, 5, 2, 1],
        20: [20, 3], 21: [21, 2], 22: [22, 1], 23: [23, 5], 24: [24, 7, 2, 1],
        25: [25, 3], 26: [26, 6, 2, 1], 27: [27, 5, 2, 1], 28: [28, 3],
        29: [29, 2], 30: [30, 23, 2, 1], 31: [31, 3]
    };

    // The vendor's dictionary sieve, simplified to a growing trial-division
    // list: only the primes needed to visit the payload are ever computed.
    function steganoPrimeSource() {
        var primes = [2];
        var candidate = 3;
        var index = 0;
        return function () {
            while (index >= primes.length) {
                var value = candidate;
                candidate += 2;
                var prime = true;
                for (var p = 0; p < primes.length; p++) {
                    if (primes[p] * primes[p] > value) break;
                    if (value % primes[p] === 0) {
                        prime = false;
                        break;
                    }
                }
                if (prime) primes.push(value);
            }
            return primes[index++];
        };
    }

    function steganoLfsr(pixelCount) {
        var remaining = pixelCount;
        var size = 0;
        while (remaining > 1) {
            remaining = Math.floor(remaining / 2);
            size++;
        }
        var taps = STEGANO_LFSR_TAPS[size];
        if (!taps) {
            fail("The LFSR generator needs an image whose pixel count fits a supported register size (4 to 2^31 pixels).");
        }
        var state = [];
        for (var i = 0; i < size; i++) state.push(0);
        state[0] = 1;
        return function () {
            var feedback = 0;
            for (var t = 0; t < taps.length; t++) feedback ^= state[taps[t] - 1];
            state.pop();
            state.unshift(feedback);
            var value = 0;
            for (var bit = 0; bit < size; bit++) {
                if (state[bit]) value += Math.pow(2, bit);
            }
            return value;
        };
    }

    function steganoGenerator(kind, pixelCount) {
        var count = 0;
        var fibonacciA = 1;
        var fibonacciB = 2;
        var logarithmic = 1;
        var primeSource;
        var lastPrime = 3;
        var cursor = 4;
        var end = 3;
        switch (kind) {
        case "triangular":
            return function () {
                var value = count * (count + 1) / 2;
                count++;
                return value;
            };
        case "eratosthenes":
            return steganoPrimeSource();
        case "composite":
            primeSource = steganoPrimeSource();
            return function () {
                for (;;) {
                    if (cursor < end) return cursor++;
                    var prime = primeSource();
                    cursor = lastPrime + 1;
                    end = prime;
                    lastPrime = prime;
                }
            };
        case "fibonacci":
            return function () {
                var value = fibonacciA;
                fibonacciA = fibonacciB;
                fibonacciB = value + fibonacciB;
                return value;
            };
        case "logarithmic":
            return function () {
                var value = logarithmic;
                var exponent = Math.floor(Math.log10(value));
                while (Math.pow(10, exponent + 1) <= value) exponent++;
                while (exponent > 0 && Math.pow(10, exponent) > value) exponent--;
                logarithmic = value + Math.pow(10, exponent);
                return value;
            };
        case "lfsr":
            return steganoLfsr(pixelCount);
        default:
            return function () { return count++; };
        }
    }

    function steganoDecodeText(bytes, encoding) {
        var raw = new Uint8Array(bytes);
        if (String(encoding) === "UTF-32LE") {
            if (raw.length % 4) {
                fail("This image is not a Stegano carrier, or its generator or shift is wrong: the recovered UTF-32LE text is not a whole number of code units.");
            }
            var text = "";
            for (var i = 0; i < raw.length; i += 4) {
                var code = (raw[i] | (raw[i + 1] << 8) | (raw[i + 2] << 16) | (raw[i + 3] << 24)) >>> 0;
                if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
                    fail("This image is not a Stegano carrier, or its generator or shift is wrong: the recovered bytes are not valid UTF-32LE text.");
                }
                text += String.fromCodePoint(code);
            }
            return text;
        }
        try {
            return new TextDecoder("utf-8", {fatal: true}).decode(raw);
        } catch (err) {
            fail("This image is not a Stegano carrier, or its generator or shift is wrong: the recovered bytes are not valid UTF-8. If the message was hidden with -e UTF-32LE, choose that encoding.");
        }
    }

    async function extractStegano(input, generator, shift, encoding) {
        var image = lsbImageRgba(await decodeImage(toBytes(input), {
            premultiplyAlpha: "none", colorSpaceConversion: "none"
        }));
        var width = image.width;
        var height = image.height;
        var data = image.data;
        var label = STEGANO_GENERATORS[String(generator)] ? String(generator) : "Default (identity)";
        var kind = STEGANO_GENERATORS[label];
        var skip = Math.floor(Number(shift) || 0);
        if (skip < 0) skip = 0;
        var next = steganoGenerator(kind, width * height);
        for (var s = 0; s < skip; s++) next();

        var capacity = Math.floor(width * height * 3 / 8);
        var total = 0;
        var limit = -1;
        var prefixLength = 0;
        var prefix = "";
        var bytes = [];
        var value = 0;
        var bitCount = 0;
        var steps = 0;
        var maxSteps = width * height * 4 + 1024;
        while (steps++ < maxSteps) {
            var pixel = next();
            if (!isFinite(pixel) || pixel < 0 || pixel % 1 !== 0) {
                fail("The " + label + " generator produced an invalid pixel index for this image.");
            }
            var row = Math.floor(pixel / width);
            var col = pixel - row * width;
            if (row >= height) {
                fail("The " + label + " generator ran past this image's last row. Check the generator and shift, or the carrier may not be a Stegano image.");
            }
            var at = (row * width + col) * 4;
            for (var channel = 0; channel < 3; channel++) {
                value = (value << 1) | (data[at + channel] & 1);
                if (++bitCount < 8) continue;
                var byte = value;
                value = 0;
                bitCount = 0;
                total++;
                if (limit < 0) {
                    if (byte === 0x3a) {
                        if (!prefix.length) {
                            fail("This image is not a Stegano carrier: its length prefix has no digits before the colon.");
                        }
                        limit = Number(prefix);
                        prefixLength = prefix.length + 1;
                        if (limit > MAX_OUTPUT) fail("The Stegano message is larger than this page will decode.");
                        if (limit > capacity) {
                            fail("This image is not a Stegano carrier: its prefix asks for " + limit + " bytes, but one bit per colour channel holds at most " + capacity + ".");
                        }
                    } else if (byte >= 0x30 && byte <= 0x39) {
                        prefix += String.fromCharCode(byte);
                        if (prefix.length > 12) {
                            fail("This image does not begin with a plausible Stegano byte-count prefix. Check the generator and shift.");
                        }
                    } else {
                        fail("This image is not a Stegano carrier: it begins with 0x" + byte.toString(16) + " instead of an ASCII byte count and a colon. Check the generator and shift.");
                    }
                } else {
                    bytes.push(byte);
                }
                if (limit >= 0 && total - prefixLength === limit) {
                    return steganoDecodeText(bytes, encoding);
                }
            }
        }
        fail("No Stegano length prefix was found in this image. Attach the PNG or BMP stegano-lsb wrote, and choose the same generator and shift used to hide the message.");
    }

    /* ---------------------------------------------------------- WBSTEGO4OPEN
     * wbStego4open 4.3's plaintext carriers. The tool prepends a 24-bit
     * little-endian length to the hidden file, where the length counts the
     * three-byte extension plus the file bytes. It then either writes that
     * stream straight into the carrier or spreads it with DataFile.Distribute's
     * error-accumulator spacing. BMP carriers use the low bit of every pixel
     * byte; four-bit bitmaps use both nibbles, high then low. The compatible
     * text and HTML method inserts eight tab/space bytes before every line
     * ending (tab = 1), and PDF does the same before every CR outside an
     * obj...endobj pair. The standard text method replaces spaces and NULs with
     * the bits instead. The protected v4 header is detected and refused: its
     * Blowfish/Twofish/CAST/Rijndael layer is not publicly documented.
     */
    function wbStegoReadByte(reader) {
        var value = 0;
        for (var bit = 0; bit < 8; bit++) value = (value << 1) | reader.nextBit();
        return value;
    }

    function wbStegoBmpReader(input) {
        var bytes = toBytes(input);
        if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            fail("wbStego4open's BMP carrier must be a Windows bitmap with a BM signature.");
        }
        var dataOffset = readLE32(bytes, 10);
        var headerSize = readLE32(bytes, 14);
        if (headerSize < 40) fail("This BMP uses an OS/2 header wbStego4open does not write.");
        var width = readLE32(bytes, 18) | 0;
        var height = readLE32(bytes, 22) | 0;
        var bpp = readLE16(bytes, 28);
        var compression = readLE32(bytes, 30);
        if (!width || !height) fail("This BMP has no pixels.");
        if (compression !== 0) {
            fail("This BMP uses compression method " + compression +
                "; wbStego4open writes its payload into uncompressed 4-, 8- or 24-bit bitmaps.");
        }
        if (bpp !== 4 && bpp !== 8 && bpp !== 24) {
            fail("This BMP has " + bpp + " bits per pixel; wbStego4open's BMP carriers are 4-, 8- or 24-bit.");
        }
        var rowSize = Math.floor((bpp * width + 31) / 32) * 4;
        var imageSize = rowSize * Math.abs(height);
        if (dataOffset < 54 || dataOffset + imageSize > bytes.length) {
            fail("This BMP is truncated before the end of its pixel bytes.");
        }
        var data = bytes.subarray(dataOffset);
        var at = 0;
        var high = true;
        return {
            capacity: Math.floor(data.length * (bpp === 4 ? 2 : 1) / 8),
            nextBit: function () {
                if (at >= data.length) fail("This BMP ended before the wbStego4open payload was complete.");
                var bit;
                if (bpp === 4) {
                    bit = high ? ((data[at] >> 4) & 1) : (data[at] & 1);
                    high = !high;
                    if (high) at++;
                } else {
                    bit = data[at] & 1;
                    at++;
                }
                return bit;
            }
        };
    }

    function wbStegoTextReader(input, pdf) {
        var bytes = toBytes(input);
        var lineEnds = [];
        if (pdf) {
            var inObject = false;
            var tag = "";
            for (var p = 0; p < bytes.length; p++) {
                var b = bytes[p];
                if (!inObject) {
                    if (b === 0x0d) {
                        lineEnds.push(p);
                        tag = "";
                    } else {
                        tag = tag.length < 3 && (b | 0x20) === "obj".charCodeAt(tag.length)
                            ? tag + "obj".charAt(tag.length) : "";
                        if (tag === "obj") {
                            inObject = true;
                            tag = "";
                        }
                    }
                } else {
                    tag = tag.length < 6 && (b | 0x20) === "endobj".charCodeAt(tag.length)
                        ? tag + "endobj".charAt(tag.length) : "";
                    if (tag === "endobj") {
                        inObject = false;
                        tag = "";
                    }
                }
            }
        } else {
            for (var i = 0; i < bytes.length; i++) {
                if (bytes[i] === 0x0d) {
                    lineEnds.push(i);
                    if (i + 1 < bytes.length && bytes[i + 1] === 0x0a) i++;
                } else if (bytes[i] === 0x0a) {
                    lineEnds.push(i);
                }
            }
        }

        var line = 0;
        var bitAt = 0;
        var label = pdf ? "PDF" : "compatible text/HTML";
        return {
            capacity: lineEnds.length,
            nextBit: function () {
                if (line >= lineEnds.length) {
                    fail("This " + label + " carrier has no more line endings; the wbStego4open payload is incomplete.");
                }
                var end = lineEnds[line];
                if (end < 8) fail("This " + label + " carrier has a line ending too early for wbStego4open's eight-bit group.");
                var value = bytes[end - 8 + bitAt];
                if (value !== 0x09 && value !== 0x20) {
                    fail("This is not a wbStego4open " + label + " carrier: the eight bytes before a line ending are not tabs and spaces.");
                }
                bitAt++;
                if (bitAt === 8) {
                    bitAt = 0;
                    line++;
                }
                return value === 0x09 ? 1 : 0;
            }
        };
    }

    function wbStegoStandardReader(input) {
        var bytes = toBytes(input);
        var positions = [];
        for (var i = 0; i < bytes.length; i++) {
            if (bytes[i] === 0x00 || bytes[i] === 0x20) positions.push(i);
        }
        var at = 0;
        return {
            capacity: Math.floor(positions.length / 8),
            nextBit: function () {
                if (at >= positions.length) {
                    fail("This text carrier has no more spaces or NULs; the wbStego4open payload is incomplete.");
                }
                return bytes[positions[at++]] === 0x20 ? 1 : 0;
            }
        };
    }

    function wbStegoReadPayload(reader) {
        var b0 = wbStegoReadByte(reader);
        var b1 = wbStegoReadByte(reader);
        var b2 = wbStegoReadByte(reader);
        if (b0 === 0x00 && b1 === 0xff) {
            fail("This wbStego4open carrier is protected with a password. Only the tool's plaintext carriers are supported.");
        }
        var size = b0 | (b1 << 8) | (b2 << 16);
        if (size < 3) {
            fail("This file does not begin with a wbStego4open length: the first three bytes are " + size + ".");
        }
        if (size > MAX_OUTPUT) fail("The wbStego4open payload is larger than this page will decode.");
        if (size + 3 > reader.capacity) {
            fail("This file is not a wbStego4open carrier: its length asks for " + size +
                " bytes plus the three-byte extension, but the carrier holds at most " + reader.capacity + ".");
        }
        var payload = new Uint8Array(size);
        for (var i = 0; i < size; i++) payload[i] = wbStegoReadByte(reader);
        return payload;
    }

    function wbStegoEnvelope(data) {
        if (data.length < 3) fail("The wbStego4open header is shorter than its three-byte extension.");
        if (data[0] === 0x00 && data[1] === 0xff) {
            fail("This wbStego4open carrier is protected with a password. Only the tool's plaintext carriers are supported.");
        }
        var ext = "";
        var plausible = true;
        for (var i = 0; i < 3; i++) {
            if (data[i] < 0x20 || data[i] > 0x7e || data[i] === 0x2a || data[i] === 0x3f) plausible = false;
            else ext += String.fromCharCode(data[i]);
        }
        if (!plausible) {
            fail("This file does not begin with a plausible wbStego4open three-character extension.");
        }
        var slash = ext.indexOf("/");
        if (slash >= 0) ext = ext.slice(0, slash);
        return {extension: ext || "bin", body: data.subarray(3)};
    }

    function wbStegoDecodePayload(payload, capacity) {
        var directError;
        try {
            return wbStegoEnvelope(payload);
        } catch (err) {
            directError = err;
        }
        // A protected or pre-4.x header is a positive identification, not a
        // reason to try the distributed interpretation and return noise.
        if (/protected|2\.x\/3\.x/.test(directError.message)) throw directError;

        if (payload.length >= 6) {
            var innerSize = payload[0] | (payload[1] << 8) | (payload[2] << 16);
            if (innerSize >= 3 && innerSize <= capacity - 3) {
                var spacing = capacity / (innerSize + 5) - 1;
                if (spacing > 0) {
                    var plain = new Uint8Array(innerSize);
                    var at = 0;
                    var error = 0;
                    for (var i = 3; i < payload.length && at < innerSize; i++) {
                        if (error < 1) {
                            plain[at++] = payload[i];
                            error += spacing;
                        } else {
                            error -= 1;
                        }
                    }
                    if (at === innerSize) {
                        try {
                            return wbStegoEnvelope(plain);
                        } catch (err) { /* fall through to the direct error */ }
                    }
                }
            }
        }
        // The 2.x/3.x control byte uses the top two bits. Check it only after
        // both 4.x interpretations fail: an even-distributed 4.x payload can
        // begin with a printable byte such as 0x53 followed by its inner size.
        if (payload.length >= 3 && (payload[0] & 0xc0)) {
            fail("This looks like a wbStego 2.x/3.x carrier. Only wbStego4open 4.3 plaintext carriers are supported.");
        }
        throw directError;
    }

    function wbStegoExtractWith(reader) {
        var payload = wbStegoReadPayload(reader);
        var envelope = wbStegoDecodePayload(payload, reader.capacity);
        return toNamedFile(envelope.body, "wbstego." + envelope.extension, "wbstego.bin");
    }

    function wbStegoTry(input, mode) {
        if (mode === "BMP") return wbStegoExtractWith(wbStegoBmpReader(input));
        if (mode === "PDF") return wbStegoExtractWith(wbStegoTextReader(input, true));
        if (mode === "Text/HTML (compatible)") return wbStegoExtractWith(wbStegoTextReader(input, false));
        if (mode === "Text (standard)") return wbStegoExtractWith(wbStegoStandardReader(input));
        fail("Choose Auto, BMP, Text (standard), Text/HTML (compatible) or PDF as the carrier.");
    }

    function extractWbStego(input, carrier) {
        var bytes = toBytes(input);
        var mode = String(carrier == null ? "Auto" : carrier);
        if (mode === "Auto") {
            if (bytes.length >= 54 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
                mode = "BMP";
            } else if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 &&
                    bytes[2] === 0x44 && bytes[3] === 0x46) {
                mode = "PDF";
            }
        }
        if (mode !== "Auto") return wbStegoTry(bytes, mode);

        var firstError;
        try {
            return wbStegoTry(bytes, "Text/HTML (compatible)");
        } catch (err) {
            firstError = err;
        }
        try {
            return wbStegoTry(bytes, "Text (standard)");
        } catch (err) {
            throw firstError;
        }
    }

    /* ------------------------------------------------------------- StegCloak
     * StegCloak 1.1.1 (KuroLabs, MIT) hides UTF-8 text in a run of six
     * invisible code points placed before one word of the cover text:
     * U+200C, U+200D, U+2061, U+2062, U+2063 and U+2064. Two bits per character
     * use the first four; the last two replace repeated pairs in a Huffman
     * pre-pass. The run starts with a mode flag: encrypted with an HMAC,
     * encrypted, or plaintext. The message is LZUTF8-compressed UTF-8 text,
     * byte-complemented, then encrypted. The password and an 8-byte salt are
     * run through PBKDF2-HMAC-SHA512 (10,000 rounds, 48 bytes); the first 16
     * bytes are the AES-256-CTR IV and the last 32 the key. With integrity, a
     * 32-byte HMAC-SHA256 of the complemented compressed bytes follows the
     * salt and precedes the ciphertext.
     */
    var STEGCLOAK_ZWC = ["\u200c", "\u200d", "\u2061", "\u2062", "\u2063", "\u2064"];
    var STEGCLOAK_PAIRS = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];

    function stegcloakDetach(input) {
        var words = String(input).split(" ");
        var detached = "";
        for (var i = 0; i < words.length; i++) {
            var word = words[i];
            var hasInvisible = false;
            for (var j = 0; j < word.length; j++) {
                if (STEGCLOAK_ZWC.indexOf(word.charAt(j)) >= 0) {
                    hasInvisible = true;
                    break;
                }
            }
            if (!hasInvisible) continue;
            var limit = 0;
            while (limit < word.length && STEGCLOAK_ZWC.indexOf(word.charAt(limit)) >= 0) limit++;
            detached = word.slice(0, limit);
        }
        if (!detached) {
            fail("No StegCloak invisible stream was found. Copy the cover text exactly as StegCloak produced it; trimming or reflowing it can remove the zero-width characters.");
        }
        return detached;
    }

    function stegcloakExpand(stream) {
        var flag = stream.charAt(0);
        var index = STEGCLOAK_ZWC.indexOf(flag);
        if (index < 0 || index > 5) {
            fail("This zero-width run is not a StegCloak carrier: its compression flag is not one of StegCloak's six characters.");
        }
        var pair = STEGCLOAK_PAIRS[index];
        var out = stream.slice(1);
        // StegCloak's recursiveReplace applies the last pattern first: the two
        // extra symbols stand for doubled pairs of the flag's two characters.
        out = out.split(STEGCLOAK_ZWC[5]).join(STEGCLOAK_ZWC[pair[1]] + STEGCLOAK_ZWC[pair[1]]);
        out = out.split(STEGCLOAK_ZWC[4]).join(STEGCLOAK_ZWC[pair[0]] + STEGCLOAK_ZWC[pair[0]]);
        return out;
    }

    function stegcloakData(stream) {
        if (!stream) fail("The StegCloak stream is empty.");
        var flag = STEGCLOAK_ZWC.indexOf(stream.charAt(0));
        var mode;
        if (flag === 0) mode = {encrypt: true, integrity: true};
        else if (flag === 1) mode = {encrypt: true, integrity: false};
        else if (flag === 2) mode = {encrypt: false, integrity: false};
        else fail("This is not a StegCloak carrier: its first invisible character is not one of StegCloak's three mode flags.");

        var body = stream.slice(1);
        if (body.length % 4 !== 0) {
            fail("This StegCloak zero-width stream is truncated: its bit characters do not form whole bytes.");
        }
        var out = new Uint8Array(body.length / 4);
        for (var i = 0, at = 0; i < body.length; i += 4, at++) {
            var a = STEGCLOAK_ZWC.indexOf(body.charAt(i));
            var b = STEGCLOAK_ZWC.indexOf(body.charAt(i + 1));
            var c = STEGCLOAK_ZWC.indexOf(body.charAt(i + 2));
            var d = STEGCLOAK_ZWC.indexOf(body.charAt(i + 3));
            if (a < 0 || a > 3 || b < 0 || b > 3 || c < 0 || c > 3 || d < 0 || d > 3) {
                fail("This StegCloak zero-width stream is malformed: a data character is outside its four-symbol alphabet.");
            }
            out[at] = (a << 6) | (b << 4) | (c << 2) | d;
        }
        return {mode: mode, data: out};
    }

    function stegcloakAesCtr(data, key, iv) {
        if (key.length !== 32) fail("StegCloak needs a 32-byte AES-256 key.");
        if (iv.length !== 16) fail("StegCloak needs a 16-byte AES-CTR IV.");
        var roundKeys = aesExpandKeySize(key);
        var out = new Uint8Array(data.length);
        var counter = new Uint8Array(iv);
        for (var offset = 0; offset < data.length; offset += 16) {
            var keystream = aesEncryptBlockRounds(counter, roundKeys, 14);
            var limit = Math.min(16, data.length - offset);
            for (var i = 0; i < limit; i++) out[offset + i] = data[offset + i] ^ keystream[i];
            for (var c = 15; c >= 0; c--) {
                counter[c] = (counter[c] + 1) & 0xff;
                if (counter[c] !== 0) break;
            }
        }
        return out;
    }

    function lzutf8Decompress(input) {
        if (!input.length) return new Uint8Array(0);
        var capacity = Math.min(Math.max(input.length * 4, 1024), MAX_OUTPUT);
        var out = new Uint8Array(capacity);
        var at = 0;

        function emit(value) {
            if (at >= MAX_OUTPUT) fail("The StegCloak message is larger than this page will decode.");
            if (at === out.length) {
                var grown = Math.min(out.length * 2, MAX_OUTPUT);
                if (grown <= out.length) fail("The StegCloak message is larger than this page will decode.");
                var bigger = new Uint8Array(grown);
                bigger.set(out);
                out = bigger;
            }
            out[at++] = value;
        }

        for (var read = 0; read < input.length; read++) {
            var value = input[read];
            if ((value >>> 6) !== 3) {
                emit(value);
                continue;
            }

            var sequence = value >>> 5;
            if (read === input.length - 1 || (read === input.length - 2 && sequence === 7)) {
                fail("This StegCloak carrier's LZUTF8 stream ends in a truncated back-reference.");
            }
            // A literal UTF-8 lead byte is followed by a continuation byte, so
            // the next byte's top bit tells it apart from a match pointer.
            if ((input[read + 1] >>> 7) === 1) {
                emit(value);
                continue;
            }

            var matchLength = value & 31;
            var distance;
            if (sequence === 6) {
                distance = input[read + 1];
                read += 1;
            } else {
                distance = (input[read + 1] << 8) | input[read + 2];
                read += 2;
            }
            var from = at - distance;
            if (!distance || from < 0) {
                fail("This StegCloak carrier's LZUTF8 stream contains an invalid back-reference.");
            }
            for (var i = 0; i < matchLength; i++) emit(out[from + i]);
        }
        return out.subarray(0, at);
    }

    async function stegcloakPlain(data, password, encrypt, integrity) {
        if (!encrypt) return data;
        if (!password) {
            fail("This StegCloak carrier is password-protected. Enter the password used to hide it, or leave the password empty only for a carrier written with StegCloak's no-encryption option.");
        }
        var header = 8 + (integrity ? 32 : 0);
        if (data.length < header) fail("This StegCloak carrier is too short for its salt and encrypted payload.");
        var salt = data.subarray(0, 8);
        var mac = integrity ? data.subarray(8, 40) : null;
        var ciphertext = data.subarray(header);
        var derived = await pbkdf2Sha512(utf8Encode(password), salt, 10000, 48);
        var iv = derived.subarray(0, 16);
        var key = derived.subarray(16, 48);
        var plain = stegcloakAesCtr(ciphertext, key, iv);
        if (integrity) {
            var expected = await hmacSha256(key, plain);
            if (!equalBytes(expected, mac)) {
                fail("StegCloak's HMAC does not match. Check the password, and use the carrier exactly as StegCloak produced it.");
            }
        }
        return plain;
    }

    async function extractStegCloak(input, password) {
        var stream = stegcloakExpand(stegcloakDetach(input == null ? "" : String(input)));
        var decoded = stegcloakData(stream);
        var plain = await stegcloakPlain(decoded.data, password == null ? "" : String(password),
            decoded.mode.encrypt, decoded.mode.integrity);
        var compressed = new Uint8Array(plain.length);
        for (var i = 0; i < plain.length; i++) compressed[i] = (~plain[i]) & 0xff;
        return utf8Decode(lzutf8Decompress(compressed));
    }

    /* --------------------------------------- STEGIFY / CLOACKED / LSBSTEG
     * Three simple RGB LSB families, selected by the operation's Tool option.
     *
     * Stegify v1.2 (Dimitar Petrov, MIT) walks pixels x-then-y (not scanline
     * order), stores two bits per R/G/B channel, and starts the data at pixel 5.
     * The first five pixels hold 15 two-bit quarters of a little-endian quarter
     * count; the sixteenth quarter is not stored because the count is below 2^30.
     * There is no magic, length in bytes, password or checksum.
     *
     * Cloacked Pixel (livz, Python 2) stores its RGB LSBs in scanline order. The
     * first four bytes are a native little-endian encrypted length, followed by
     * IV + AES-256-CBC ciphertext (key = SHA-256(password), PKCS#7 padded to 32
     * bytes even though AES blocks are 16). Encryption is mandatory.
     *
     * LSBSteg (Robin David, MIT) stores a 64-bit big-endian length and then the
     * file's bytes, MSB first, in scanline order. It reads OpenCV's BGR channel
     * order and, when one bit plane is exhausted, wraps to the next bit plane.
     */
    function lsbImageRgba(image) {
        if (!image || !image.width || !image.height || !image.data) {
            fail("The input did not decode as an image with pixels.");
        }
        return image;
    }

    function lsbQuartersToByte(quarters, at) {
        return ((quarters[at] << 6) | (quarters[at + 1] << 4) |
            (quarters[at + 2] << 2) | quarters[at + 3]) & 0xff;
    }

    async function stegifyExtract(input) {
        var image = lsbImageRgba(await decodeImage(toBytes(input), {
            premultiplyAlpha: "none", colorSpaceConversion: "none"
        }));
        var width = image.width;
        var height = image.height;
        var data = image.data;
        var x;
        var y;
        var quarters = [];

        for (x = 0; x < width && quarters.length < 15; x++) {
            for (y = 0; y < height && quarters.length < 15; y++) {
                var headerAt = (y * width + x) * 4;
                quarters.push(data[headerAt] & 3, data[headerAt + 1] & 3, data[headerAt + 2] & 3);
            }
        }
        if (quarters.length < 15) fail("This image is too small for Stegify's five-pixel header.");
        // Stegify writes 15 quarters; the missing fourth quarter of the high byte
        // is always zero because the count cannot reach 2^30 in a useful image.
        quarters.push(0);
        var count = (lsbQuartersToByte(quarters, 0) |
            (lsbQuartersToByte(quarters, 4) << 8) |
            (lsbQuartersToByte(quarters, 8) << 16) |
            (lsbQuartersToByte(quarters, 12) << 24)) >>> 0;
        var capacity = Math.max(0, width * height - 5) * 3;
        if (!count) fail("This image has no Stegify payload (its quarter count is zero).");
        if (count > capacity) {
            fail("This image is not a Stegify carrier: its header asks for " + count +
                " quarters, but only " + capacity + " are available after the header.");
        }

        var payloadQuarters = [];
        var pixelIndex = 0;
        for (x = 0; x < width && payloadQuarters.length < count; x++) {
            for (y = 0; y < height && payloadQuarters.length < count; y++) {
                if (pixelIndex++ < 5) continue;
                var at = (y * width + x) * 4;
                payloadQuarters.push(data[at] & 3, data[at + 1] & 3, data[at + 2] & 3);
            }
        }
        payloadQuarters.length = count;
        while (payloadQuarters.length % 4) payloadQuarters.push(0);
        var out = new Uint8Array(payloadQuarters.length / 4);
        for (var i = 0; i < out.length; i++) out[i] = lsbQuartersToByte(payloadQuarters, i * 4);
        return toByteArray(out);
    }

    async function cloackedPixelExtract(input, password) {
        var image = lsbImageRgba(await decodeImage(toBytes(input), {
            premultiplyAlpha: "none", colorSpaceConversion: "none"
        }));
        var width = image.width;
        var height = image.height;
        var data = image.data;
        var x = 0;
        var y = 0;
        var channel = 0;

        function readBit() {
            var bit = data[(y * width + x) * 4 + channel] & 1;
            channel++;
            if (channel === 3) {
                channel = 0;
                x++;
                if (x === width) {
                    x = 0;
                    y++;
                    if (y === height) fail("This image ended before the Cloacked Pixel payload was complete.");
                }
            }
            return bit;
        }

        function readByte() {
            var value = 0;
            for (var bit = 0; bit < 8; bit++) value = (value << 1) | readBit();
            return value;
        }

        var length = readByte() | (readByte() << 8) | (readByte() << 16) | (readByte() << 24);
        if (length < 0) fail("This Cloacked Pixel carrier has a negative encrypted length.");
        var capacity = Math.floor(width * height * 3 / 8) - 4;
        if (length > capacity) {
            fail("This image is not a Cloacked Pixel carrier: its header asks for " + length +
                " encrypted bytes, but only " + Math.max(0, capacity) + " fit.");
        }
        if (length < 32) fail("This Cloacked Pixel carrier is too short for its IV and one AES block.");
        if (length > MAX_OUTPUT) fail("The Cloacked Pixel payload is larger than this page will decode.");

        var encrypted = new Uint8Array(length);
        for (var i = 0; i < length; i++) encrypted[i] = readByte();
        var key = await sha256(utf8Encode(password));
        var plain;
        try {
            plain = aes256CbcDecrypt(encrypted.subarray(16), key, encrypted.subarray(0, 16));
        } catch (err) {
            fail("Could not decrypt the Cloacked Pixel payload. Check the password.");
        }
        var pad = plain[plain.length - 1];
        if (!pad || pad > 32 || pad > plain.length) {
            fail("Could not decrypt the Cloacked Pixel payload. Check the password.");
        }
        for (var p = 0; p < pad; p++) {
            if (plain[plain.length - 1 - p] !== pad) {
                fail("Could not decrypt the Cloacked Pixel payload. Check the password.");
            }
        }
        return toByteArray(plain.subarray(0, plain.length - pad));
    }

    async function lsbstegExtract(input) {
        var image = lsbImageRgba(await decodeImage(toBytes(input), {
            premultiplyAlpha: "none", colorSpaceConversion: "none"
        }));
        var width = image.width;
        var height = image.height;
        var data = image.data;
        var x = 0;
        var y = 0;
        var channel = 0;
        var plane = 0;
        var channels = [2, 1, 0]; // OpenCV BGR order; RGBA stores RGB

        function readBit() {
            var bit = (data[(y * width + x) * 4 + channels[channel]] >> plane) & 1;
            channel++;
            if (channel === 3) {
                channel = 0;
                x++;
                if (x === width) {
                    x = 0;
                    y++;
                    if (y === height) {
                        y = 0;
                        if (plane === 7) fail("This image ended before the LSBSteg payload was complete.");
                        plane++;
                    }
                }
            }
            return bit;
        }

        var length = 0;
        for (var bit = 0; bit < 64; bit++) {
            length = length * 2 + readBit();
            if (length > MAX_OUTPUT) fail("The LSBSteg payload is larger than this page will decode.");
        }
        var capacity = Math.floor(width * height * 3 * 8 / 8) - 8;
        if (length > capacity) {
            fail("This image is not an LSBSteg carrier: its header asks for " + length +
                " bytes, but only " + Math.max(0, capacity) + " fit.");
        }

        var out = new Uint8Array(length);
        for (var i = 0; i < length; i++) {
            var value = 0;
            for (var b = 0; b < 8; b++) value = (value << 1) | readBit();
            out[i] = value;
        }
        return toByteArray(out);
    }

    async function extractLsbFamily(input, tool, password) {
        var selected = String(tool || "Stegify");
        if (selected === "Stegify") return stegifyExtract(input);
        if (selected === "Cloacked Pixel") return cloackedPixelExtract(input, password == null ? "" : password);
        if (selected === "LSBSteg") return lsbstegExtract(input);
        fail("Choose Stegify, Cloacked Pixel or LSBSteg as the tool.");
    }

    /* ------------------------------------------------------------- SILENTEYE
     * SilentEye 0.4.x hides a Data blob in the low bits of BMP or WAV samples, or
     * in the mean luminance of JPEG blocks. The BMP/WAV carrier opens with a
     * 32-bit little-endian length (the payload buffer's
     * size), read as chunks of n bits from each used colour/channel. The data is
     * that many bytes, distributed either inline (every pixel/sample) or
     * equidistantly over the carrier with the vendor's block walk. The buffer is
     * normally qCompress'ed (4-byte big-endian length plus a zlib stream) and is
     * prefixed with a format digit: 0 raw, 1 uint32, 2/3/4 text, 5 a name+'<'+
     * file. With a passphrase the buffer is instead qCompress(AES-CBC(...))
     * using a fixed key selected by AES-128/256 and an IV made from the first
     * 16 hex characters of MD5(passphrase). The BMP plug-in works in 24/32-bit
     * RGB; the WAV plug-in reads 8- or 16-bit PCM and -- because it reads each
     * 16-bit sample in the wrong byte order -- effectively uses the low bits of
     * the last byte of every sample group.
     */
    function silentEyeReadBmp(input) {
        var bytes = toBytes(input);
        if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            fail("SilentEye's BMP plug-in needs a Windows BMP file (no BM signature).");
        }
        var dataOffset = readLE32(bytes, 10);
        var headerSize = readLE32(bytes, 14);
        if (headerSize < 40) fail("This BMP uses an OS/2 header SilentEye's BMP plug-in does not write.");
        var width = readLE32(bytes, 18) | 0;
        var height = readLE32(bytes, 22) | 0;
        var bpp = readLE16(bytes, 28);
        var compression = readLE32(bytes, 30);
        if (width <= 0 || height === 0) fail("This BMP has no pixels.");
        if (compression !== 0) {
            fail("This BMP uses compression method " + compression + "; SilentEye reads uncompressed BI_RGB bitmaps.");
        }
        if (bpp !== 8 && bpp !== 24 && bpp !== 32) {
            fail("This BMP has " + bpp + " bits per pixel; SilentEye's BMP plug-in is read here for 8-, 24- and 32-bit images.");
        }
        var topDown = height < 0;
        if (topDown) height = -height;
        var rowSize = Math.floor((bpp * width + 31) / 32) * 4;
        if (dataOffset + rowSize * height > bytes.length) fail("This BMP is truncated before the end of its pixel rows.");

        var palette = null;
        if (bpp === 8) {
            var paletteAt = 14 + headerSize;
            var paletteSize = readLE32(bytes, 46);
            if (!paletteSize) paletteSize = 256;
            if (paletteAt + paletteSize * 4 > bytes.length) fail("This BMP's palette is truncated.");
            palette = new Uint8Array(paletteSize * 3);
            for (var p = 0; p < paletteSize; p++) {
                palette[p * 3] = bytes[paletteAt + p * 4 + 2];
                palette[p * 3 + 1] = bytes[paletteAt + p * 4 + 1];
                palette[p * 3 + 2] = bytes[paletteAt + p * 4];
            }
        }

        var pixels = new Uint8Array(width * height * 3);
        var pixelBytes = bpp / 8;
        for (var y = 0; y < height; y++) {
            var sourceRow = topDown ? y : height - 1 - y;
            var rowAt = dataOffset + sourceRow * rowSize;
            for (var x = 0; x < width; x++) {
                var at = rowAt + x * pixelBytes;
                var out = (y * width + x) * 3;
                if (bpp === 8) {
                    var index = bytes[at];
                    if (index * 3 + 2 >= palette.length) fail("This BMP pixel refers to a missing palette entry.");
                    pixels[out] = palette[index * 3];
                    pixels[out + 1] = palette[index * 3 + 1];
                    pixels[out + 2] = palette[index * 3 + 2];
                } else {
                    // BMP stores BGR(A); SilentEye's QImage pixel() exposes RGB.
                    pixels[out] = bytes[at + 2];
                    pixels[out + 1] = bytes[at + 1];
                    pixels[out + 2] = bytes[at];
                }
            }
        }
        return {width: width, height: height, pixels: pixels};
    }

    function silentEyeBitSink(limit) {
        var out = new Uint8Array(limit);
        var at = 0;
        var current = 0;
        var count = 0;
        return {
            push: function (value, width) {
                current |= (value & ((1 << width) - 1)) << count;
                count += width;
                while (count >= 8) {
                    if (at < limit) out[at++] = current & 0xff;
                    current >>>= 8;
                    count -= 8;
                }
            },
            bytes: function () { return out; },
            at: function () { return at; }
        };
    }

    function silentEyeImageFromRgba(rgba, width, height) {
        var pixels = new Uint8Array(width * height * 3);
        for (var i = 0, at = 0; i < rgba.length; i += 4, at += 3) {
            pixels[at] = rgba[i];
            pixels[at + 1] = rgba[i + 1];
            pixels[at + 2] = rgba[i + 2];
        }
        return {width: width, height: height, pixels: pixels};
    }

    function silentEyePngFlatPalette(bytes) {
        if (bytes.length < 33) return null;
        var at = 8, colorType = -1, entries = [];
        while (at + 12 <= bytes.length) {
            var length = readBE32(bytes, at);
            if (at + 12 + length > bytes.length) break;
            var type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
            if (type === "IHDR") {
                colorType = bytes[at + 17];
            } else if (type === "PLTE") {
                for (var i = 0; i + 2 < length; i += 3) {
                    entries.push((bytes[at + 8 + i] << 16) | (bytes[at + 9 + i] << 8) | bytes[at + 10 + i]);
                }
            } else if (type === "IDAT" || type === "IEND") {
                break;
            }
            at += 12 + length;
        }
        if (colorType !== 3 || !entries.length) return null;
        for (var e = 1; e < entries.length; e++) {
            if (entries[e] !== entries[0]) return null;
        }
        return {color: entries[0], count: entries.length};
    }

    function silentEyeBmpFromBytes(input, bits, colors, position, distribution) {
        return silentEyeBmpFromImage(silentEyeReadBmp(input), bits, colors, position, distribution);
    }

    function silentEyeBmpFromImage(image, bits, colors, position, distribution, label) {
        var carrierName = label || "BMP";
        var width = image.width;
        var height = image.height;
        var pixels = image.pixels;
        var used = [];
        for (var c = 0; c < 3; c++) {
            if (colors.toUpperCase().indexOf("RGB"[c]) >= 0) used.push(c);
        }
        if (!used.length) used = [0, 1, 2];
        var colorsUsed = used.length;
        var mask = (1 << bits) - 1;

        var headerPixels = Math.ceil(32 / (colorsUsed * bits));
        var startX = 0, startY = 0;
        if (position === "BOTTOM") {
            startX = Math.abs(headerPixels - width) % width;
            startY = height - Math.ceil((startX + headerPixels - 1) / width);
        } else if (position === "SIGNATURE") {
            startX = Math.floor(width * 0.95);
            startY = Math.floor(height * 0.95);
            if (((width - startX) + (height - startY) * width) < headerPixels) {
                fail("This " + carrierName + " is too small for SilentEye's signature header position.");
            }
        } else if (position !== "TOP") {
            fail("SilentEye's BMP plug-in has no header position called " + position + ".");
        }
        var endX = (startX + headerPixels - 1) % width;
        var endY = startY + Math.floor((startX + headerPixels - 1) / width);
        var header = silentEyeBitSink(4);
        var x = startX, y = startY, headerBits = 0;
        while (x < width && y < height && headerBits < 32) {
            for (var hi = 0; hi < used.length && headerBits < 32; hi++) {
                header.push(pixels[(y * width + x) * 3 + used[hi]] & mask, bits);
                headerBits += bits;
            }
            if (x === width - 1) y++;
            x = (x + 1) % width;
        }
        if (headerBits < 32) fail("This " + carrierName + " ended before SilentEye's 32-bit header was complete.");

        var size = readLE32(header.bytes(), 0);
        if (!size) fail("This " + carrierName + " has no SilentEye payload: the header's length is zero.");
        var capacity = Math.floor(bits * colorsUsed * (width * height - headerPixels) / 8);
        if (size > capacity) {
            fail("The " + carrierName + " header claims " + size + " bytes, more than this image can hold with these settings; it may not be a SilentEye carrier, or the options may be wrong.");
        }
        if (size > MAX_OUTPUT) fail("The SilentEye payload is larger than this page will decode.");

        var sizeNbPixel = headerPixels;
        var nbPixelAvailable = width * height - sizeNbPixel;
        var nbPixelData = Math.ceil((size * 8) / (colorsUsed * bits));
        var step = 1;
        if (distribution === "EQUI") {
            step = Math.floor(nbPixelAvailable / nbPixelData);
            if (step <= 0) step = 1;
        }
        var blockWidth = 0, blockHeight = 0, blockInnerPos = 0;
        if (step >= 9) {
            var squareLength = Math.floor(Math.sqrt(step));
            if (width < height) {
                var ratio = width / height;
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
            if (nextX >= width) {
                nextY += move >= 9 ? blockHeight : Math.floor(nextX / width);
            }
            return {x: nextX % width, y: nextY};
        }

        var pos = position === "TOP" ? {x: x, y: y} : {x: 0, y: 0};
        if (step >= 9) pos = {x: blockInnerPos, y: blockInnerPos};
        var sink = silentEyeBitSink(size);
        var totalBits = size * 8;
        var dataBits = 0;
        while (pos.x < width && pos.y < height && dataBits < totalBits) {
            if (insideHeader(pos.x, pos.y)) {
                pos = nextPosition(endX, endY, 1);
                continue;
            }
            for (var di = 0; di < used.length && dataBits < totalBits; di++) {
                sink.push(pixels[(pos.y * width + pos.x) * 3 + used[di]] & mask, bits);
                dataBits += bits;
            }
            if (dataBits < totalBits) pos = nextPosition(pos.x, pos.y, step);
        }
        if (sink.at() !== size) {
            fail("This " + carrierName + " ended before the whole SilentEye payload was recovered (the header claims " + size + " bytes).");
        }
        return sink.bytes();
    }

    /* SilentEye's JPEG plug-in hides one bit in each 8x8 block's mean luminance.
     * The passphrase does not encrypt anything here: MD5(passphrase) seeds k
     * stego tables, and each bit picks the table's interval for the block's MIV.
     * The vendor's own table generator is reproduced, including its use of
     * QChar::digitValue() for the first character and ASCII for the rest.
     * Empty passphrase means the vendor's "SilentEye" seed. Pixels come from the
     * decoded JPEG, so the carrier must not be re-saved.
     */
    function silentEyeJpegStegoTable(passphrase, k) {
        var key = String(passphrase == null ? "" : passphrase).trim() || "SilentEye";
        var hex = silentEyeHex(md5(utf8Encode(key)));
        var stSize = Math.ceil(255 / k);
        if (stSize % 2) stSize++;
        var tables = [];
        var pos = 0;
        // QChar::digitValue() - 48. For hex letters that is -38..-37, not the
        // ASCII-based value the vendor uses after the first character.
        var value = parseInt(hex.charAt(0), 16) - 48;
        for (var st = 0; st < k; st++) {
            var table = new Uint8Array(stSize);
            var n = 0, bit = 0;
            do {
                if (n < stSize) {
                    bit = value & 1;
                    table[n++] = bit;
                }
                if (n !== 0 && n < stSize) table[n++] = bit ? 0 : 1;
                if ((st * stSize + n) % 5 !== 0) value >>= 1;
                else if (pos + 1 < hex.length) value = hex.charCodeAt(++pos) - 48;
                else {
                    value = hex.charCodeAt(0) - 48;
                    pos = 0;
                }
            } while (n < stSize);
            tables.push(table);
        }

        var indexSize = Math.floor(stSize * k / 8);
        var index = new Uint8Array(indexSize);
        var packed = 0, at = 0;
        for (st = 0; st < k; st++) {
            for (var i = 0; i < stSize; i++) {
                packed = (packed << 1) + tables[st][i];
                if (st + i !== 0 && (st * stSize + i) % 8 === 0 && at !== indexSize) {
                    index[at++] = packed % k;
                    packed = 0;
                }
            }
        }

        var current = 0;
        return {
            bit: function (miv) {
                current = (current + 1) % index.length;
                return tables[index[current]][Math.floor(miv / k)];
            }
        };
    }

    function silentEyeJpegFromRgba(rgba, width, height, k, position, passphrase) {
        if (!width || !height) fail("This JPEG has no pixels.");
        var gridWidth = Math.ceil(width / 8);
        var gridHeight = Math.ceil(height / 8);
        var miv = new Float32Array(gridWidth * gridHeight);
        for (var by = 0; by < gridHeight; by++) {
            for (var bx = 0; bx < gridWidth; bx++) {
                var sum = 0, count = 0;
                for (var py = 0; py < 8; py++) {
                    var y = by * 8 + py;
                    for (var px = 0; px < 8; px++) {
                        var x = bx * 8 + px;
                        if (x >= width || y >= height) continue;
                        var offset = (y * width + x) * 4;
                        // The vendor converts QImage's RGB to YCbCr with these
                        // coefficients and averages the Y component.
                        sum += 0.299 * rgba[offset] + 0.587 * rgba[offset + 1] + 0.114 * rgba[offset + 2];
                        count++;
                    }
                }
                miv[by * gridWidth + bx] = count ? sum / count : -1;
            }
        }

        var startX = 0, startY = 0;
        if (position === "BOTTOM") {
            startX = Math.abs(32 - gridWidth) % gridWidth;
            startY = gridHeight - Math.ceil((startX + 31) / gridWidth);
            if (startY < 0) fail("This JPEG is too small for SilentEye's bottom header position.");
        } else if (position === "SIGNATURE") {
            startX = Math.floor(gridWidth * 0.95);
            startY = Math.floor(gridHeight * 0.95);
            if (((gridWidth - startX) + (gridHeight - startY) * gridWidth) < 32) {
                fail("This JPEG is too small for SilentEye's signature header position.");
            }
        } else if (position !== "TOP") {
            fail("SilentEye's JPEG plug-in has no header position called " + position + ".");
        }

        var endX = (startX + 31) % gridWidth;
        var endY = startY + Math.floor((startX + 31) / gridWidth);
        var table = silentEyeJpegStegoTable(passphrase, k);

        var x = startX, y = startY, header = 0, headerBits = 0;
        while (headerBits < 32 && x < gridWidth && y < gridHeight) {
            header |= table.bit(miv[y * gridWidth + x]) << headerBits;
            headerBits++;
            x++;
            if (x >= gridWidth) {
                x = 0;
                y++;
            }
        }
        if (headerBits < 32) fail("This JPEG ended before SilentEye's 32-bit header was complete.");
        var size = header >>> 0;
        if (!size) fail("This JPEG has no SilentEye payload: the header's length is zero.");

        var capacity = Math.floor((Math.floor(width * height / 64) - 32) / 8);
        if (size > capacity) {
            fail("The JPEG header claims " + size + " bytes, more than this image can hold with these settings; it may not be a SilentEye carrier, or the luminance interval, header position or passphrase may be wrong.");
        }
        if (size > MAX_OUTPUT) fail("The SilentEye payload is larger than this page will decode.");

        var step = Math.floor((gridWidth * gridHeight - 32) / (size * 8));
        if (step <= 0) step = 1;
        var blockWidth = 0, blockHeight = 0, blockInnerPos = 0;
        if (step >= 9) {
            var squareLength = Math.floor(Math.sqrt(step));
            if (gridWidth < gridHeight) {
                var ratio = gridWidth / gridHeight;
                blockWidth = Math.ceil(squareLength * ratio);
                blockHeight = Math.floor(blockWidth / ratio);
            } else {
                ratio = gridHeight / gridWidth;
                blockHeight = Math.ceil(squareLength * ratio);
                blockWidth = Math.floor(blockHeight / ratio);
            }
            blockInnerPos = Math.min(Math.floor(blockWidth / 2), Math.floor(blockHeight / 2));
        }

        if (position !== "TOP") {
            x = 0;
            y = 0;
        }
        if (step >= 9) {
            x = blockInnerPos;
            y = blockInnerPos;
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
            if (nextX >= gridWidth) {
                nextY += move >= 9 ? blockHeight : Math.floor(nextX / gridWidth);
            }
            return {x: nextX % gridWidth, y: nextY};
        }

        var out = new Uint8Array(size);
        var at = 0, current = 0, count = 0, dataBits = 0, totalBits = size * 8;
        while (x < gridWidth && y < gridHeight && dataBits < totalBits) {
            if (insideHeader(x, y)) {
                var skip = nextPosition(endX, endY, 1);
                x = skip.x;
                y = skip.y;
                continue;
            }
            current |= table.bit(miv[y * gridWidth + x]) << count;
            count++;
            dataBits++;
            if (count === 8) {
                out[at++] = current;
                current = 0;
                count = 0;
            }
            if (dataBits < totalBits) {
                var next = nextPosition(x, y, step);
                x = next.x;
                y = next.y;
            }
        }
        if (at !== size) {
            fail("This JPEG ended before the whole SilentEye payload was recovered (the header claims " + size + " bytes).");
        }
        return out;
    }

    function silentEyeWavFromBytes(input, bits, channelArg, position, distribution) {
        var wav = wavStegParse(input);
        if (wav.bitsPerSample !== 8 && wav.bitsPerSample !== 16) {
            fail("SilentEye's WAV plug-in reads 8- or 16-bit PCM; this WAV uses " + wav.bitsPerSample + "-bit samples.");
        }
        var channelsUsed = Number(channelArg);
        if (!isFinite(channelsUsed) || channelsUsed < 1) channelsUsed = 2;
        channelsUsed = Math.floor(channelsUsed);
        if (channelsUsed > wav.channels) channelsUsed = wav.channels;
        var frames = Math.floor(wav.sampleCount / wav.channels);
        if (!frames) fail("This WAV has no complete sample frames.");
        var mask = (1 << bits) - 1;
        var headerFrames = Math.ceil(32 / (channelsUsed * bits));

        function sampleLow(frame, channel) {
            // SilentEye reads 16-bit samples with the opposite byte order and
            // only takes the low bits, so the byte it actually uses is the last
            // byte of the little-endian group in the file. For 8-bit audio that
            // is the sample byte itself.
            var at = wav.dataOffset + (frame * wav.channels + channel) * wav.sampleBytes;
            return wav.bytes[at + wav.sampleBytes - 1];
        }

        var startFrame;
        if (position === "BEGINNING") startFrame = 0;
        else if (position === "ENDING") startFrame = frames - headerFrames;
        else fail("SilentEye's WAV plug-in has no header position called " + position + ".");
        if (startFrame < 0) fail("This WAV is too short for SilentEye's header.");

        var header = silentEyeBitSink(4);
        var headerBits = 0;
        for (var frame = startFrame; frame < frames && headerBits < 32; frame++) {
            for (var hc = 0; hc < channelsUsed && headerBits < 32; hc++) {
                header.push(sampleLow(frame, hc) & mask, bits);
                headerBits += bits;
            }
        }
        if (headerBits < 32) fail("This WAV ended before SilentEye's 32-bit header was complete.");
        var size = readLE32(header.bytes(), 0);
        if (!size) fail("This WAV has no SilentEye payload: the header's length is zero.");
        var capacity = Math.floor(frames * channelsUsed * bits / 8);
        if (size > capacity) {
            fail("The WAV header claims " + size + " bytes, more than this file can hold with these settings; it may not be a SilentEye carrier, or the options may be wrong.");
        }
        if (size > MAX_OUTPUT) fail("The SilentEye payload is larger than this page will decode.");

        var sampleDataNeed = Math.ceil((size * 8) / (channelsUsed * bits));
        var step = 1;
        if (distribution === "EQUI") {
            step = Math.floor(frames / sampleDataNeed);
            if (step <= 0) step = 1;
        }
        var dataFrame = position === "BEGINNING" ? headerFrames : 0;
        var sink = silentEyeBitSink(size);
        var totalBits = size * 8;
        var dataBits = 0;
        while (dataFrame < frames && dataBits < totalBits) {
            for (var dc = 0; dc < channelsUsed && dataBits < totalBits; dc++) {
                sink.push(sampleLow(dataFrame, dc) & mask, bits);
                dataBits += bits;
            }
            dataFrame += step;
        }
        if (sink.at() !== size) {
            fail("This WAV ended before the whole SilentEye payload was recovered (the header claims " + size + " bytes).");
        }
        return sink.bytes();
    }

    async function silentEyeUncompress(bytes) {
        if (bytes.length < 5) return null;
        var expected = readBE32(bytes, 0);
        if (!expected || expected > MAX_OUTPUT) return null;
        if (typeof DecompressionStream !== "function") return null;
        try {
            var stream = new Blob([bytes.subarray(4)]).stream().pipeThrough(new DecompressionStream("deflate"));
            var out = new Uint8Array(await new Response(stream).arrayBuffer());
            return out.length === expected ? out : null;
        } catch (err) {
            return null;
        }
    }

    function silentEyeParseData(bytes) {
        if (!bytes || !bytes.length) return null;
        var format = bytes[0];
        if (format < 0x30 || format > 0x35) return null;
        var body = bytes.subarray(1);
        if (!body.length) return null;
        if (format === 0x35) {
            var nameEnd = -1;
            for (var i = 0; i < body.length && i <= 1024; i++) {
                if (body[i] === 0x3c) { nameEnd = i; break; }
            }
            if (nameEnd <= 0) return null;
            for (i = 0; i < nameEnd; i++) {
                if (body[i] < 0x20 || body[i] === 0x7f) return null;
            }
            return {data: body.subarray(nameEnd + 1), name: body.subarray(0, nameEnd)};
        }
        if (format === 0x31) {
            return body.length >= 4 ? {data: body.subarray(0, 4)} : null;
        }
        if (format === 0x32) {
            try {
                new TextDecoder("utf-8", {fatal: true}).decode(body);
            } catch (err) {
                return null;
            }
        } else if (format === 0x34) {
            for (i = 0; i < body.length; i++) if (body[i] > 0x7f) return null;
        }
        return {data: body};
    }

    function silentEyeHex(bytes) {
        var digits = "0123456789abcdef";
        var out = "";
        for (var i = 0; i < bytes.length; i++) {
            out += digits[(bytes[i] >>> 4) & 0xf] + digits[bytes[i] & 0xf];
        }
        return out;
    }

    async function silentEyeAesDecrypt(ciphertext, passphrase, keyText) {
        if (!ciphertext.length || ciphertext.length % 16) return null;
        var iv = utf8Encode(silentEyeHex(md5(utf8Encode(passphrase))).slice(0, 16));
        var subtle = webCryptoSubtle();
        try {
            var key = await subtle.importKey("raw", utf8Encode(keyText), "AES-CBC", false, ["decrypt"]);
            var plain = await subtle.decrypt({name: "AES-CBC", iv: iv}, key, ciphertext);
            return new Uint8Array(plain);
        } catch (err) {
            return null;
        }
    }

    async function silentEyeDecode(buffer, carrier, pass) {
        var candidates = [buffer];
        var inflated = await silentEyeUncompress(buffer);
        if (inflated) candidates.unshift(inflated);

        // The JPEG plug-in's passphrase seeds the stego table; it is not an AES
        // key, so encrypted-carrier handling only applies to BMP and WAV.
        if (pass && carrier !== "JPEG") {
            var keys = ["Silent Eye Encryption AES256%/.?", "Silent Eye Encry"];
            for (var ci = 0; ci < candidates.length; ci++) {
                var encrypted = candidates[ci];
                if (encrypted.length && encrypted[0] >= 0x30 && encrypted[0] <= 0x35) encrypted = encrypted.subarray(1);
                for (var ki = 0; ki < keys.length; ki++) {
                    var plain = await silentEyeAesDecrypt(encrypted, pass, keys[ki]);
                    if (!plain) continue;
                    var parsed = silentEyeParseData(plain);
                    if (parsed) return toNamedFile(parsed.data, parsed.name ? utf8Decode(parsed.name) : "", "silenteye-message.txt");
                }
            }
            return null;
        }

        for (var i = 0; i < candidates.length; i++) {
            var direct = silentEyeParseData(candidates[i]);
            if (direct) return toNamedFile(direct.data, direct.name ? utf8Decode(direct.name) : "", "silenteye-message.txt");
        }
        return null;
    }

    async function silentEyeExtract(input, carrierArg, bitsArg, positionArg, distributionArg, colorsArg, channelsArg, passphrase, kArg) {
        var bytes = toBytes(input);
        var carrier = String(carrierArg == null ? "Auto" : carrierArg).toUpperCase();
        if (carrier === "AUTO") {
            if (bytes.length > 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) carrier = "BMP";
            else if (bytes.length > 12 && wavFourCC(bytes, 0) === "RIFF" && wavFourCC(bytes, 8) === "WAVE") carrier = "WAV";
            else if (bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8) carrier = "JPEG";
            else if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
                bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) carrier = "PNG";
            else fail("SilentEye Extract needs a BMP, WAV, JPEG or PNG carrier written by SilentEye's BMP, WAV or JPEG plug-in (this file is none of them).");
        }
        if (carrier !== "BMP" && carrier !== "WAV" && carrier !== "JPEG" && carrier !== "PNG") {
            fail("Choose Auto, BMP, WAV, JPEG or PNG as the SilentEye carrier type.");
        }
        var position = String(positionArg == null ? "Auto" : positionArg).toUpperCase();
        var autoPosition = position === "AUTO";
        var positions;
        if (carrier === "WAV") {
            if (position === "AUTO") positions = ["ENDING", "BEGINNING"];
            else if (position === "TOP") positions = ["BEGINNING"];
            else if (position === "BOTTOM") positions = ["ENDING"];
            else if (position === "SIGNATURE") fail("SilentEye's WAV plug-in has no signature header position; choose Top/beginning, Bottom/ending or Auto.");
            else positions = [position];
        } else if (autoPosition) {
            // The vendor's JPEG class starts on BOTTOM while its BMP plug-in is
            // usually written at SIGNATURE, so Auto tries each position the
            // plug-in supports and keeps the first output that parses as a
            // SilentEye blob.
            positions = ["SIGNATURE", "BOTTOM", "TOP"];
        } else {
            positions = [position];
        }
        var pass = passphrase == null ? "" : String(passphrase);
        var image = null;
        var bits = 0;
        var distribution = "EQUI";
        var k = 5;

        if (carrier === "JPEG") {
            k = kArg == null ? 5 : Number(kArg);
            if (!isFinite(k) || Math.floor(k) !== k || k < 2 || k > 40) {
                fail("SilentEye's JPEG plug-in uses a luminance interval from 2 to 40; choose a whole number in that range.");
            }
            if (!autoPosition && position !== "TOP" && position !== "BOTTOM" && position !== "SIGNATURE") {
                fail("SilentEye's JPEG plug-in has no header position called " + position + ".");
            }
            image = await decodeImage(bytes);
        } else {
            bits = Number(bitsArg);
            if (!isFinite(bits) || Math.floor(bits) !== bits || bits < 1 || bits > 6) {
                fail("SilentEye uses 1 to 6 bits per colour or sample channel; choose a whole number in that range.");
            }
            distribution = String(distributionArg == null ? "EQUI" : distributionArg).toUpperCase() === "INLINE" ? "INLINE" : "EQUI";
            if (carrier === "PNG") {
                // SilentEye has no PNG plug-in, so a PNG is read as the BMP
                // carrier it was converted from: PNG is lossless, so its RGB
                // pixels are the BMP plug-in's pixel values. An indexed PNG
                // whose palette paints every entry the same colour cannot
                // carry those pixels at all: the visible image is flat and the
                // only content is in the palette indices, which the vendor's
                // BMP plug-in never sees.
                var flatPalette = silentEyePngFlatPalette(bytes);
                if (flatPalette) {
                    var flatHex = ("00000" + flatPalette.color.toString(16)).slice(-6);
                    fail("This PNG is an indexed image whose " + flatPalette.count + " palette entries all map to #" + flatHex + ", so every pixel is the same colour and the pixels cannot hold SilentEye data. The image content sits in the palette indices, which SilentEye's BMP plug-in does not read; use the BMP, JPEG or WAV carrier SilentEye wrote, or a true-colour PNG conversion of it.");
                }
                var decoded = await decodeImage(bytes);
                image = silentEyeImageFromRgba(decoded.data, decoded.width, decoded.height);
            }
        }

        for (var pi = 0; pi < positions.length; pi++) {
            var buffer;
            try {
                if (carrier === "JPEG") {
                    buffer = silentEyeJpegFromRgba(image.data, image.width, image.height, k, positions[pi], pass);
                } else if (carrier === "BMP") {
                    buffer = silentEyeBmpFromBytes(bytes, bits, String(colorsArg || "RGB"), positions[pi], distribution);
                } else if (carrier === "PNG") {
                    buffer = silentEyeBmpFromImage(image, bits, String(colorsArg || "RGB"), positions[pi], distribution, "PNG");
                } else {
                    buffer = silentEyeWavFromBytes(bytes, bits, channelsArg, positions[pi], distribution);
                }
            } catch (err) {
                if (!autoPosition) throw err;
                continue;
            }
            var found = await silentEyeDecode(buffer, carrier, pass);
            if (found) return found;
        }

        if (pass && carrier !== "JPEG") {
            fail("This carrier does not decrypt to a SilentEye message with that passphrase and these options. Check the passphrase, the 1-6 bit count, header position, distribution, colours/channels and AES variant.");
        }
        if (carrier === "JPEG") {
            fail("This JPEG does not contain a SilentEye message with these options. Check the luminance interval, header position and passphrase; re-saving or re-compressing the image also destroys the payload.");
        }
        if (carrier === "PNG") {
            fail("This PNG does not contain a SilentEye message with these options. SilentEye writes BMP, WAV and JPEG carriers, so a PNG has to be a lossless conversion of the BMP carrier; check the 1-6 bit count, header position, distribution and colours/channels.");
        }
        fail("This carrier does not contain a SilentEye message with these options. Check the 1-6 bit count, header position, distribution and colours/channels; enable the passphrase field for an encrypted carrier.");
    }

    /* ---------------------------------------------------- PNG INDEX PLANE
     * An indexed PNG stores palette indices, not colours. When several palette
     * entries share a colour (or every entry does), the rendered image hides
     * the index plane, which is still a bitmap. Walk the chunks, inflate the
     * IDAT stream, undo the scanline filters and write the indices as an
     * 8-bit greyscale PNG: index 0 is black and the last palette entry white.
     * Non-interlaced 1-, 2-, 4- and 8-bit indexed PNGs are read here.
     */
    var PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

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

    async function pngIndexPlane(input) {
        var bytes = toBytes(input);
        if (bytes.length < 33 || !isPng(bytes)) fail("PNG Palette Index Reveal needs a PNG file.");
        var at = 8, width = 0, height = 0, depth = 0, colorType = -1, interlace = 0;
        var paletteSize = 0, idat = [];
        while (at + 12 <= bytes.length) {
            var length = readBE32(bytes, at);
            if (length > bytes.length - at - 12) fail("This PNG is truncated.");
            var type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
            var dataAt = at + 8;
            if (type === "IHDR") {
                if (length !== 13) fail("This PNG has a malformed IHDR chunk.");
                width = readBE32(bytes, dataAt);
                height = readBE32(bytes, dataAt + 4);
                depth = bytes[dataAt + 8];
                colorType = bytes[dataAt + 9];
                interlace = bytes[dataAt + 12];
            } else if (type === "PLTE") {
                paletteSize = Math.floor(length / 3);
            } else if (type === "IDAT") {
                idat.push(bytes.subarray(dataAt, dataAt + length));
            } else if (type === "IEND") {
                break;
            }
            at += 12 + length;
        }
        if (!width || !height) fail("This PNG has no image header.");
        if (colorType !== 3) fail("This PNG is not an indexed image (colour type " + colorType + "), so it has no palette indices to reveal.");
        if (depth !== 1 && depth !== 2 && depth !== 4 && depth !== 8) {
            fail("PNG Palette Index Reveal reads 1-, 2-, 4- and 8-bit indexed PNGs; this one uses " + depth + " bits per index.");
        }
        if (interlace) fail("PNG Palette Index Reveal does not read interlaced PNGs.");
        if (!paletteSize) fail("This PNG has no palette.");
        if (!idat.length) fail("This PNG has no image data.");
        var raw;
        try {
            var inflate = new Blob(idat).stream().pipeThrough(new DecompressionStream("deflate"));
            raw = new Uint8Array(await new Response(inflate).arrayBuffer());
        } catch (err) {
            fail("This PNG's image data could not be inflated.");
        }
        var stride = Math.ceil(width * depth / 8);
        var rowBytes = stride + 1;
        if (raw.length < height * rowBytes) fail("This PNG's image data is truncated.");
        var indices = new Uint8Array(width * height);
        var prev = new Uint8Array(stride);
        var row = new Uint8Array(stride);
        var mask = (1 << depth) - 1;
        for (var y = 0; y < height; y++) {
            var filter = raw[y * rowBytes];
            row.set(raw.subarray(y * rowBytes + 1, y * rowBytes + 1 + stride));
            for (var x = 0; x < stride; x++) {
                var left = x >= 1 ? row[x - 1] : 0;
                var up = prev[x];
                var upLeft = x >= 1 ? prev[x - 1] : 0;
                var value = row[x];
                if (filter === 1) value += left;
                else if (filter === 2) value += up;
                else if (filter === 3) value += (left + up) >> 1;
                else if (filter === 4) {
                    var p = left + up - upLeft;
                    var pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
                    value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
                } else if (filter !== 0) {
                    fail("This PNG uses an unknown scanline filter (" + filter + ").");
                }
                row[x] = value & 0xff;
            }
            for (var px = 0; px < width; px++) {
                var bit = px * depth;
                indices[y * width + px] = (row[bit >> 3] >> (8 - depth - (bit & 7))) & mask;
            }
            var swap = prev;
            prev = row;
            row = swap;
        }
        return {width: width, height: height, paletteSize: paletteSize, indices: indices};
    }

    async function revealPngPalette(input) {
        var plane = await pngIndexPlane(input);
        var maxIndex = Math.max(1, plane.paletteSize - 1);
        var grey = new Uint8Array(plane.width * plane.height);
        for (var i = 0; i < plane.indices.length; i++) {
            grey[i] = Math.min(255, Math.round(plane.indices[i] * 255 / maxIndex));
        }
        var raw = new Uint8Array(plane.height * (plane.width + 1));
        for (var y = 0; y < plane.height; y++) {
            raw[y * (plane.width + 1)] = 0;
            raw.set(grey.subarray(y * plane.width, (y + 1) * plane.width), y * (plane.width + 1) + 1);
        }
        var compressed = await pngDeflate(raw);
        var ihdr = new Uint8Array(13);
        writeBE32(ihdr, 0, plane.width);
        writeBE32(ihdr, 4, plane.height);
        ihdr[8] = 8;
        ihdr[9] = 0;
        var png = concatBytes(new Uint8Array(PNG_SIGNATURE), pngChunk("IHDR", ihdr), pngChunk("IDAT", compressed), pngChunk("IEND", new Uint8Array(0)));
        return toNamedFile(png, "palette-indices.png", "palette-indices.png");
    }

    /* --------------------------------------------------------------- STEGPY
     * stegpy 0.2.0 writes the stegv3 format. For PNG, BMP and WebP the carrier is
     * the image's red, green and blue bytes in reading order (Pillow's
     * convert("RGB"), so alpha is dropped); for WAV it is every byte after the
     * first 10,000; for JPEG it is the quantised DCT coefficients with the DC
     * term of every block skipped. For the byte carriers the first byte records
     * the bits per value in bits 4-5 (1, 2 or 4); for JPEG the low two bits of
     * the first AC coefficient hold a code (0 means 1, 1 means 2, 2 means 4).
     * The payload bytes are assembled from those low bits least-significant
     * chunk first. A message begins with
     * "stegv3", a 4-byte big-endian payload length and a 1-byte file-name length,
     * then the name and the payload. With a password the whole formatted message
     * is a Fernet token prefixed by a 16-byte salt: PBKDF2-HMAC-SHA256 with
     * 100,000 iterations derives the key, and the token itself is URL-safe
     * base64 over version + timestamp + IV + AES-128-CBC ciphertext + an
     * HMAC-SHA256 tag. GIF carriers keep the bits in palette indices, which the
     * browser's RGBA decode does not expose, so they are refused.
     */
    var STEGPY_MAGIC = "stegv3";
    var STEGPY_JPEG_OFFSETS = [
        1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12,
        19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35,
        42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58,
        59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63
    ];

    function stegpyBase64UrlDecode(bytes) {
        var out = [];
        var buffer = 0;
        var bits = 0;
        for (var i = 0; i < bytes.length; i++) {
            var code = bytes[i];
            var value;
            if (code >= 0x41 && code <= 0x5a) value = code - 0x41;
            else if (code >= 0x61 && code <= 0x7a) value = code - 0x47;
            else if (code >= 0x30 && code <= 0x39) value = code + 0x04;
            else if (code === 0x2d) value = 0x3e;
            else if (code === 0x5f) value = 0x3f;
            else if (code === 0x3d) continue;
            else return null;
            buffer = (buffer << 6) | value;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out.push((buffer >>> bits) & 0xff);
            }
        }
        return Uint8Array.from(out);
    }

    function stegpyFernetTokenLengths(token) {
        function valid(code) {
            return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) ||
                (code >= 0x30 && code <= 0x39) || code === 0x2d || code === 0x5f || code === 0x3d;
        }
        var maxEnd = 0;
        while (maxEnd < token.length && valid(token[maxEnd])) maxEnd++;
        var lengths = [];
        var paddingIndex = -1;
        for (var i = 0; i < maxEnd; i++) {
            if (token[i] === 0x3d) { paddingIndex = i; break; }
        }
        if (paddingIndex >= 0) {
            var paddingEnd = paddingIndex + 1;
            while (paddingEnd < maxEnd && token[paddingEnd] === 0x3d) paddingEnd++;
            if (paddingEnd <= maxEnd) lengths.push(paddingEnd);
        }
        for (var end = 4; end <= maxEnd; end += 4) lengths.push(end);
        return lengths;
    }

    async function stegpyFernetOpen(password, carrierData) {
        if (carrierData.length < 16 + 73) return null;
        var salt = carrierData.subarray(0, 16);
        var token = carrierData.subarray(16);
        var derived = await pbkdf2Sha256(utf8Encode(password), salt, 100000, 32);
        var signingKey = derived.subarray(0, 16);
        var encryptionKey = derived.subarray(16, 32);
        var subtle = webCryptoSubtle();
        var hmacKey = await subtle.importKey("raw", signingKey, {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
        var aesKey = await subtle.importKey("raw", encryptionKey, "AES-CBC", false, ["decrypt"]);
        var lengths = stegpyFernetTokenLengths(token);
        var seen = {};

        for (var i = 0; i < lengths.length; i++) {
            var length = lengths[i];
            if (seen[length]) continue;
            seen[length] = true;
            var raw = stegpyBase64UrlDecode(token.subarray(0, length));
            if (!raw || raw.length < 73 || raw[0] !== 0x80) continue;
            var body = raw.subarray(0, raw.length - 32);
            var signature = raw.subarray(raw.length - 32);
            var expected = new Uint8Array(await subtle.sign("HMAC", hmacKey, body));
            if (!equalBytes(expected, signature)) continue;
            var iv = body.subarray(9, 25);
            var ciphertext = body.subarray(25);
            if (!ciphertext.length || ciphertext.length % 16) continue;
            try {
                return new Uint8Array(await subtle.decrypt({name: "AES-CBC", iv: iv}, aesKey, ciphertext));
            } catch (err) {
                /* the tag matched but the padding did not: try another token boundary */
            }
        }
        return null;
    }

    async function stegpyOpenMessage(data, password) {
        if (password) {
            var plain = await stegpyFernetOpen(password, data);
            if (!plain) {
                fail("This carrier does not decrypt with that password. Check the password, or clear it for a carrier stegpy wrote without one.");
            }
            data = plain;
        }
        if (data.length < 11) {
            fail("This carrier is too short for a stegpy message header.");
        }
        var magic = "";
        for (var i = 0; i < 6; i++) magic += String.fromCharCode(data[i]);
        if (magic !== STEGPY_MAGIC) {
            fail("No stegpy message was found (the data does not start with \"stegv3\"). Check the carrier type, and use the file stegpy wrote rather than a re-saved copy.");
        }
        var length = readBE32(data, 6);
        var nameLength = data[10];
        if (length > MAX_OUTPUT) fail("The stegpy payload is larger than this page will decode.");
        var start = 11 + nameLength;
        if (start + length > data.length) {
            fail("The stegpy header claims " + length + " bytes, but this carrier ended before they were recovered.");
        }
        return {
            data: data.subarray(start, start + length),
            fileName: nameLength ? utf8Decode(data.subarray(11, start)) : ""
        };
    }

    async function stegpyDecodeFixed(values, bits, password) {
        var mask = (1 << bits) - 1;
        var divisor = 8 / bits;
        var capacity = Math.floor(values.length / divisor);
        if (!capacity) fail("This carrier has no complete stegpy byte to read.");
        var data = new Uint8Array(capacity);
        var at = 0;
        for (var i = 0; i < capacity; i++) {
            var value = 0;
            for (var chunk = 0; chunk < divisor; chunk++) {
                var carrier = values[at++];
                if (carrier < 0) carrier = -carrier;
                value |= (carrier & mask) << (bits * chunk);
            }
            data[i] = value;
        }
        return stegpyOpenMessage(data, password);
    }

    async function stegpyDecodeLsb(values, password) {
        if (!values.length) fail("This carrier has no bytes for stegpy to read.");
        var code = (values[0] & 48) >> 4;
        if (code > 2) {
            fail("This file does not look like a stegpy carrier: its first carrier byte does not hold a 1, 2 or 4 bit count.");
        }
        return stegpyDecodeFixed(values, 1 << code, password);
    }

    function stegpyJpegValues(decoded) {
        var components = decoded.components || [];
        if (!components.length) fail("This JPEG has no components to read.");
        var channels;
        if (components.length === 1) {
            channels = [components[0]];
        } else if (components.length === 3) {
            var byId = {};
            for (var c = 0; c < components.length; c++) byId[components[c].id] = components[c];
            channels = byId[1] && byId[2] && byId[3]
                ? [byId[1], byId[2], byId[3]]
                : [components[0], components[1], components[2]];
        } else {
            fail("stegpy's JPEG carriers are one- or three-component JPEGs; this one has " + components.length + " components.");
        }

        var total = 0;
        for (var i = 0; i < channels.length; i++) {
            total += 63 * channels[i].blocksPerLine * channels[i].blocksPerColumn;
        }
        var values = new Int32Array(total);
        var at = 0;
        for (i = 0; i < channels.length; i++) {
            var component = channels[i];
            for (var row = 0; row < component.blocksPerColumn; row++) {
                var line = component.blocks[row] || [];
                for (var col = 0; col < component.blocksPerLine; col++) {
                    var block = line[col];
                    for (var z = 0; z < 63; z++) {
                        values[at++] = block ? (block[STEGPY_JPEG_OFFSETS[z]] | 0) : 0;
                    }
                }
            }
        }
        return values;
    }

    async function stegpyFromJpeg(input, password) {
        var bytes = toBytes(input);
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            fail("Stegpy's JPEG carrier must be a JPEG file (no SOI marker).");
        }
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            fail("Could not read the JPEG's DCT coefficients: " + (err && err.message ? err.message : err));
        }
        var values = stegpyJpegValues(decoded);
        if (values.length < 64) fail("This JPEG has too few DCT coefficients for a stegpy message.");
        var code = Math.abs(values[0]) & 3;
        var bits = code === 0 ? 1 : code === 1 ? 2 : code === 2 ? 4 : 2;
        return stegpyDecodeFixed(values.subarray(1), bits, password);
    }

    /* ---------------------------------------------------------- STEGPY VIDEO
     * stegpy's video carrier is not a byte container: the tool decodes the host
     * to RGB frames, takes each 8x8 luminance block's (1,2) and (2,1) DCT
     * coefficients, and stores one bit by their order. The bit stream is
     * repeated nine times and majority-voted, then the same stegv3/Fernet
     * message layer is read. The browser supplies the H.264 decode through
     * WebCodecs; this code only demuxes the MP4 sample table and reads the Y
     * plane of each decoded frame. stegpy itself writes a plain MP4 with one
     * AVC video track, so no other container is claimed here.
     */
    function stegpyVideoBe16(bytes, offset) {
        return (bytes[offset] << 8) | bytes[offset + 1];
    }

    function stegpyVideoBe32(bytes, offset) {
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    }

    function stegpyVideoBe64(bytes, offset) {
        var high = stegpyVideoBe32(bytes, offset);
        if (high > 0x1fffff) fail("This MP4 box is too large for the browser's frame decoder.");
        return high * 4294967296 + stegpyVideoBe32(bytes, offset + 4);
    }

    function stegpyVideoFourCC(bytes, offset) {
        return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    }

    function stegpyVideoBoxes(bytes, start, end) {
        var boxes = [];
        var at = start;
        while (at + 8 <= end) {
            var size = stegpyVideoBe32(bytes, at);
            var type = stegpyVideoFourCC(bytes, at + 4);
            var header = 8;
            if (size === 1) {
                if (at + 16 > end) break;
                size = stegpyVideoBe64(bytes, at + 8);
                header = 16;
            } else if (size === 0) {
                size = end - at;
            }
            if (size < header || at + size > end) break;
            boxes.push({type: type, start: at, data: at + header, end: at + size});
            at += size;
        }
        return boxes;
    }

    function stegpyVideoChild(bytes, parent, type) {
        var boxes = stegpyVideoBoxes(bytes, parent.data, parent.end);
        for (var i = 0; i < boxes.length; i++) {
            if (boxes[i].type === type) return boxes[i];
        }
        return null;
    }

    function stegpyVideoPath(bytes, parent, types) {
        var box = parent;
        for (var i = 0; i < types.length; i++) {
            box = stegpyVideoChild(bytes, box, types[i]);
            if (!box) return null;
        }
        return box;
    }

    function stegpyVideoParseMp4(input) {
        var bytes = toBytes(input);
        if (bytes.length < 12 || stegpyVideoFourCC(bytes, 4) !== "ftyp") {
            fail("Stegpy's video carrier must be an MP4 or MOV file (no ftyp box).");
        }
        var top = stegpyVideoBoxes(bytes, 0, bytes.length);
        var moov = null;
        for (var i = 0; i < top.length; i++) {
            if (top[i].type === "moov") moov = top[i];
        }
        if (!moov) fail("This MP4 has no movie box, so its video samples cannot be read.");

        var tracks = stegpyVideoBoxes(bytes, moov.data, moov.end);
        var video = null;
        for (i = 0; i < tracks.length; i++) {
            if (tracks[i].type !== "trak") continue;
            var hdlr = stegpyVideoPath(bytes, tracks[i], ["mdia", "hdlr"]);
            if (hdlr && stegpyVideoFourCC(bytes, hdlr.data + 8) === "vide") {
                video = tracks[i];
                break;
            }
        }
        if (!video) fail("This MP4 has no video track.");

        var mdhd = stegpyVideoPath(bytes, video, ["mdia", "mdhd"]);
        var stbl = stegpyVideoPath(bytes, video, ["mdia", "minf", "stbl"]);
        if (!mdhd || !stbl) fail("This MP4's video track has no sample table.");
        var mdhdVersion = bytes[mdhd.data];
        var timescale = stegpyVideoBe32(bytes, mdhd.data + (mdhdVersion === 1 ? 20 : 12));
        if (!timescale) fail("This MP4's video track has no valid timescale.");

        var stsd = stegpyVideoChild(bytes, stbl, "stsd");
        if (!stsd) fail("This MP4 has no sample description box.");
        var entries = stegpyVideoBoxes(bytes, stsd.data + 8, stsd.end);
        var entry = entries.length ? entries[0] : null;
        if (!entry || (entry.type !== "avc1" && entry.type !== "avc3")) {
            fail("This MP4's video track is not AVC/H.264. Stegpy's video carrier uses H.264, and other codecs are not read here.");
        }
        if (entry.end - entry.data < 78) fail("This MP4's AVC sample entry is truncated.");
        var width = stegpyVideoBe16(bytes, entry.data + 24);
        var height = stegpyVideoBe16(bytes, entry.data + 26);
        var avcc = null;
        var entryChildren = stegpyVideoBoxes(bytes, entry.data + 78, entry.end);
        for (i = 0; i < entryChildren.length; i++) {
            if (entryChildren[i].type === "avcC") avcc = entryChildren[i];
        }
        if (!avcc || avcc.end - avcc.data < 4) fail("This MP4's AVC track has no decoder configuration.");
        if (!width || !height) fail("This MP4's AVC track has no frame dimensions.");
        var codec = entry.type + "." + [bytes[avcc.data + 1], bytes[avcc.data + 2], bytes[avcc.data + 3]]
            .map(function (value) { return (value < 16 ? "0" : "") + value.toString(16); }).join("");

        var stts = stegpyVideoChild(bytes, stbl, "stts");
        var stsc = stegpyVideoChild(bytes, stbl, "stsc");
        var stsz = stegpyVideoChild(bytes, stbl, "stsz");
        var stco = stegpyVideoChild(bytes, stbl, "stco") || stegpyVideoChild(bytes, stbl, "co64");
        var ctts = stegpyVideoChild(bytes, stbl, "ctts");
        var stss = stegpyVideoChild(bytes, stbl, "stss");
        if (!stts || !stsc || !stsz || !stco) {
            fail("This MP4 uses a fragmented or unusual sample layout that this extractor does not read.");
        }

        var sampleSize = stegpyVideoBe32(bytes, stsz.data + 4);
        var sampleCount = stegpyVideoBe32(bytes, stsz.data + 8);
        if (!sampleCount) fail("This MP4 has no video samples.");
        if (sampleCount > 10000000) fail("This MP4 has too many video samples for this page to decode.");
        var sizes = new Array(sampleCount);
        for (i = 0; i < sampleCount; i++) {
            sizes[i] = sampleSize || stegpyVideoBe32(bytes, stsz.data + 12 + i * 4);
            if (!sizes[i]) fail("This MP4 contains an empty video sample.");
        }

        var chunkCount = stegpyVideoBe32(bytes, stco.data + 4);
        var chunkOffsets = new Array(chunkCount);
        for (i = 0; i < chunkCount; i++) {
            chunkOffsets[i] = stco.type === "co64"
                ? stegpyVideoBe64(bytes, stco.data + 8 + i * 8)
                : stegpyVideoBe32(bytes, stco.data + 8 + i * 4);
        }
        var stscCount = stegpyVideoBe32(bytes, stsc.data + 4);
        var stscEntries = [];
        for (i = 0; i < stscCount; i++) {
            stscEntries.push({
                first: stegpyVideoBe32(bytes, stsc.data + 8 + i * 12),
                count: stegpyVideoBe32(bytes, stsc.data + 12 + i * 12)
            });
        }
        if (!stscEntries.length) fail("This MP4 has an empty sample-to-chunk table.");
        var offsets = new Array(sampleCount);
        var sampleAt = 0;
        for (var chunk = 0; chunk < chunkCount; chunk++) {
            var chosen = stscEntries[0];
            for (i = 0; i < stscEntries.length; i++) {
                if (stscEntries[i].first <= chunk + 1) chosen = stscEntries[i];
            }
            var chunkAt = chunkOffsets[chunk];
            for (var sample = 0; sample < chosen.count; sample++) {
                if (sampleAt >= sampleCount) fail("This MP4's chunk table has more samples than its size table.");
                offsets[sampleAt++] = chunkAt;
                chunkAt += sizes[sampleAt - 1];
            }
        }
        if (sampleAt !== sampleCount) fail("This MP4's chunk table does not cover every sample.");

        var durations = new Array(sampleCount);
        var dts = new Array(sampleCount);
        var sttsCount = stegpyVideoBe32(bytes, stts.data + 4);
        var at = 0;
        var tick = 0;
        for (i = 0; i < sttsCount; i++) {
            var count = stegpyVideoBe32(bytes, stts.data + 8 + i * 8);
            var delta = stegpyVideoBe32(bytes, stts.data + 12 + i * 8);
            for (var n = 0; n < count; n++) {
                if (at >= sampleCount) fail("This MP4's timing table has too many samples.");
                dts[at] = tick;
                durations[at] = delta;
                tick += delta;
                at++;
            }
        }
        if (at !== sampleCount) fail("This MP4's timing table does not cover every sample.");

        var composition = new Array(sampleCount);
        for (i = 0; i < sampleCount; i++) composition[i] = 0;
        if (ctts) {
            var cttsCount = stegpyVideoBe32(bytes, ctts.data + 4);
            var cttsAt = 0;
            for (i = 0; i < cttsCount; i++) {
                var cttsSamples = stegpyVideoBe32(bytes, ctts.data + 8 + i * 8);
                var cttsOffset = stegpyVideoBe32(bytes, ctts.data + 12 + i * 8);
                if (bytes[ctts.data] === 0 && cttsOffset >= 0x80000000) cttsOffset -= 0x100000000;
                for (n = 0; n < cttsSamples; n++) {
                    if (cttsAt >= sampleCount) fail("This MP4's composition table has too many samples.");
                    composition[cttsAt++] = cttsOffset;
                }
            }
        }

        var sync = null;
        if (stss) {
            sync = {};
            var syncCount = stegpyVideoBe32(bytes, stss.data + 4);
            for (i = 0; i < syncCount; i++) sync[stegpyVideoBe32(bytes, stss.data + 8 + i * 4)] = true;
        }
        var samples = new Array(sampleCount);
        for (i = 0; i < sampleCount; i++) {
            if (!sizes[i] || offsets[i] < 0 || offsets[i] + sizes[i] > bytes.length) {
                fail("This MP4 has a video sample outside the file.");
            }
            samples[i] = {
                index: i,
                offset: offsets[i],
                size: sizes[i],
                dts: dts[i],
                pts: dts[i] + composition[i],
                duration: durations[i],
                key: sync ? Boolean(sync[i + 1]) : true
            };
        }
        if (!samples[0].key) fail("This MP4 does not begin with a keyframe, so it cannot be decoded from the start.");

        return {
            bytes: bytes,
            width: width,
            height: height,
            timescale: timescale,
            codec: codec,
            description: bytes.subarray(avcc.data, avcc.end),
            samples: samples
        };
    }

    var STEGPY_VIDEO_DCT = (function () {
        var matrix = [];
        for (var u = 0; u < 8; u++) {
            matrix[u] = [];
            for (var x = 0; x < 8; x++) {
                matrix[u][x] = (u === 0 ? Math.sqrt(1 / 8) : Math.sqrt(2 / 8)) *
                    Math.cos(Math.PI * (2 * x + 1) * u / 16);
            }
        }
        return matrix;
    })();

    function stegpyVideoLumaBits(data, width, height, stride, start) {
        var blocksX = Math.floor(width / 8);
        var blocksY = Math.floor(height / 8);
        if (!blocksX || !blocksY) fail("This video's frames are too small for an 8x8 DCT block.");
        var bits = new Uint8Array(blocksX * blocksY);
        var at = 0;
        var matrix = STEGPY_VIDEO_DCT;
        for (var top = 0; top < blocksY * 8; top += 8) {
            for (var left = 0; left < blocksX * 8; left += 8) {
                var first = 0;
                var second = 0;
                for (var i = 0; i < 8; i++) {
                    var row = start + (top + i) * stride + left;
                    for (var j = 0; j < 8; j++) {
                        var value = data[row + j] - 128;
                        first += matrix[1][i] * matrix[2][j] * value;
                        second += matrix[2][i] * matrix[1][j] * value;
                    }
                }
                bits[at++] = first > second ? 1 : 0;
            }
        }
        return bits;
    }

    async function stegpyVideoFrameLuma(frame) {
        var format = String(frame.format || "");
        var buffer;
        var layout;
        try {
            buffer = new ArrayBuffer(frame.allocationSize());
            layout = await frame.copyTo(buffer);
        } catch (err) {
            fail("Could not read a decoded video frame: " + (err && err.message ? err.message : err));
        }
        var data = new Uint8Array(buffer);
        var rect = frame.visibleRect || {x: 0, y: 0, width: frame.codedWidth, height: frame.codedHeight};
        var x = rect.x || 0;
        var y = rect.y || 0;
        var width = rect.width | 0;
        var height = rect.height | 0;
        var plane = layout && layout[0] ? layout[0] : {offset: 0, stride: frame.codedWidth};
        var stride = plane.stride || frame.codedWidth;
        var start = (plane.offset || 0) + y * stride + x;

        if (format === "I420" || format === "I422" || format === "I444" ||
            format === "I420A" || format === "NV12" || format === "NV21") {
            return {data: data, width: width, height: height, stride: stride, start: start};
        }
        if (format === "RGBA" || format === "RGBX" || format === "BGRA" || format === "BGRX") {
            var luma = new Uint8Array(width * height);
            var bgr = format.charAt(0) === "B";
            for (var row = 0; row < height; row++) {
                for (var col = 0; col < width; col++) {
                    var at = start + row * stride + col * 4;
                    var r = bgr ? data[at + 2] : data[at];
                    var g = data[at + 1];
                    var b = bgr ? data[at] : data[at + 2];
                    luma[row * width + col] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
                }
            }
            return {data: luma, width: width, height: height, stride: width, start: 0};
        }
        fail("This browser decoded the video to " + (format || "an unknown") +
            " pixels; Stegpy's video extractor needs a YUV or RGB frame.");
    }

    async function stegpyVideoExtract(input, password) {
        if (typeof VideoDecoder !== "function" || typeof EncodedVideoChunk !== "function") {
            fail("Stegpy's video carrier needs the browser's WebCodecs VideoDecoder (Chromium supports it); this browser does not provide it. Use stegpy itself for this carrier.");
        }
        var video = stegpyVideoParseMp4(input);
        var config = {codec: video.codec, description: video.description};
        var support = null;
        try {
            support = await VideoDecoder.isConfigSupported(config);
        } catch (err) {
            support = null;
        }
        if (!support || !support.supported) {
            fail("This browser cannot decode the MP4's " + video.codec +
                " video. Stegpy's video extractor needs H.264 WebCodecs support.");
        }

        var pass = password == null ? "" : String(password);
        var message = [];
        var done = false;
        var decodeError = null;
        var repeated = 0;
        var repeatedCount = 0;
        var byteValue = 0;
        var bitCount = 0;

        function acceptByte(value) {
            message.push(value);
            if (!pass && message.length === 6) {
                var magic = "";
                for (var i = 0; i < 6; i++) magic += String.fromCharCode(message[i]);
                if (magic !== STEGPY_MAGIC) {
                    fail("No stegpy video message was found: the frame bits do not start with \"stegv3\". Use the video stegpy wrote, and check that the carrier is not a re-encoded or trimmed copy.");
                }
            }
            if (!pass && message.length >= 11) {
                var length = readBE32(message, 6);
                var nameLength = message[10];
                if (length > MAX_OUTPUT) fail("The stegpy video payload is larger than this page will decode.");
                var total = 11 + nameLength + length;
                if (total > MAX_OUTPUT + 4096) fail("The stegpy video payload is larger than this page will decode.");
                if (message.length >= total) done = true;
            }
            if (pass && message.length >= 16 + 73) {
                var equals = message.indexOf(0x3d, 16);
                if (equals >= 0 && (message.length - 16) % 4 === 0) done = true;
            }
            if (message.length > MAX_OUTPUT + 4096) {
                fail("The stegpy video payload is larger than this page will decode.");
            }
        }

        function acceptBit(bit) {
            repeated += bit;
            repeatedCount++;
            if (repeatedCount < 9) return;
            var value = repeated > 4 ? 1 : 0;
            repeated = 0;
            repeatedCount = 0;
            byteValue = (byteValue << 1) | value;
            bitCount++;
            if (bitCount === 8) {
                acceptByte(byteValue);
                byteValue = 0;
                bitCount = 0;
            }
        }

        var decoder = null;
        var chain = Promise.resolve();
        decoder = new VideoDecoder({
            output: function (frame) {
                if (done) {
                    frame.close();
                    return;
                }
                chain = chain.then(async function () {
                    if (done) {
                        frame.close();
                        return;
                    }
                    try {
                        var luma = await stegpyVideoFrameLuma(frame);
                        if (!decodeError && !done) {
                            var bits = stegpyVideoLumaBits(luma.data, luma.width, luma.height, luma.stride, luma.start);
                            for (var i = 0; i < bits.length && !done; i++) acceptBit(bits[i]);
                        }
                    } catch (err) {
                        decodeError = err;
                    } finally {
                        frame.close();
                    }
                });
            },
            error: function (err) {
                decodeError = err;
            }
        });
        try {
            decoder.configure(config);
        } catch (err) {
            fail("Could not configure the browser's video decoder: " + (err && err.message ? err.message : err));
        }

        try {
            for (var i = 0; i < video.samples.length; i++) {
                var sample = video.samples[i];
                decoder.decode(new EncodedVideoChunk({
                    type: sample.key ? "key" : "delta",
                    timestamp: sample.index,
                    duration: sample.duration,
                    data: video.bytes.subarray(sample.offset, sample.offset + sample.size)
                }));
                if (done) break;
            }
            if (!done) await decoder.flush();
        } catch (err) {
            decodeError = err;
        }
        if (decoder.state !== "closed") decoder.close();
        await chain.catch(function (err) { decodeError = err; });
        if (decodeError) {
            fail("Could not decode the video frames: " + (decodeError.message || decodeError));
        }
        if (!message.length) {
            fail("No stegpy video message was found in this carrier's frame data.");
        }
        return stegpyOpenMessage(Uint8Array.from(message), pass);
    }

    /* -------------------------------------------------------- stegpy writer
     * The message layer is stegv3 + BE32 length + name length + name + bytes, optionally
     * wrapped in a Fernet token (PBKDF2-HMAC-SHA256, AES-128-CBC, HMAC-SHA256) behind a
     * 16-byte salt. One-bit values keep the carrier's code nibble at zero.
     */
    function stegpyRandomBytes(count) {
        var out = new Uint8Array(count);
        var source = typeof globalThis !== "undefined" ? globalThis.crypto : null;
        if (source && typeof source.getRandomValues === "function") source.getRandomValues(out);
        else for (var i = 0; i < count; i++) out[i] = Math.floor(Math.random() * 256);
        return out;
    }

    function stegpyBase64UrlEncode(bytes) {
        var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        var out = "";
        var i;
        for (i = 0; i + 2 < bytes.length; i += 3) {
            var triple = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
            out += alphabet.charAt((triple >> 18) & 63) + alphabet.charAt((triple >> 12) & 63) +
                alphabet.charAt((triple >> 6) & 63) + alphabet.charAt(triple & 63);
        }
        var left = bytes.length - i;
        if (left === 1) {
            var one = bytes[i] << 16;
            out += alphabet.charAt((one >> 18) & 63) + alphabet.charAt((one >> 12) & 63);
        } else if (left === 2) {
            var two = (bytes[i] << 16) | (bytes[i + 1] << 8);
            out += alphabet.charAt((two >> 18) & 63) + alphabet.charAt((two >> 12) & 63) +
                alphabet.charAt((two >> 6) & 63);
        }
        return out;
    }

    async function stegpyMessage(payload, password) {
        var name = "payload.bin";
        var plain = new Uint8Array(6 + 4 + 1 + name.length + payload.length);
        for (var i = 0; i < 6; i++) plain[i] = STEGPY_MAGIC.charCodeAt(i);
        writeBE32(plain, 6, payload.length);
        plain[10] = name.length;
        for (i = 0; i < name.length; i++) plain[11 + i] = name.charCodeAt(i);
        plain.set(payload, 11 + name.length);
        var text = password == null ? "" : String(password);
        if (!text) return plain;

        var salt = stegpyRandomBytes(16);
        var derived = await pbkdf2Sha256(utf8Encode(text), salt, 100000, 32);
        var signingKey = derived.subarray(0, 16);
        var encryptionKey = derived.subarray(16, 32);
        var iv = stegpyRandomBytes(16);
        // AES-128-CBC through Web Crypto: the runtime's block helper is AES-256 only.
        var subtleAes = webCryptoSubtle();
        var aesKey = await subtleAes.importKey("raw", encryptionKey, "AES-CBC", false, ["encrypt"]);
        var ciphertext = new Uint8Array(await subtleAes.encrypt({name: "AES-CBC", iv: iv}, aesKey, plain));
        var body = new Uint8Array(1 + 8 + 16 + ciphertext.length);
        body[0] = 0x80;
        body.set(iv, 9);
        body.set(ciphertext, 25);
        var subtle = webCryptoSubtle();
        var hmacKey = await subtle.importKey("raw", signingKey, {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
        var mac = new Uint8Array(await subtle.sign("HMAC", hmacKey, body));
        var token = new Uint8Array(body.length + mac.length);
        token.set(body, 0);
        token.set(mac, body.length);
        var encoded = stegpyBase64UrlEncode(token);
        // The reader only tries token lengths that are a multiple of four, so the text
        // carries the usual base64 padding.
        while (encoded.length % 4) encoded += "=";
        var out = new Uint8Array(16 + encoded.length);
        out.set(salt, 0);
        for (i = 0; i < encoded.length; i++) out[16 + i] = encoded.charCodeAt(i);
        return out;
    }

    // One bit per carrier value, least-significant first, eight values to a byte.
    function stegpyWriteBits(values, data, start) {
        var at = start;
        for (var i = 0; i < data.length; i++) {
            for (var b = 0; b < 8; b++) {
                if (at >= values.length) fail("This carrier is too small for the stegpy message.");
                var bit = (data[i] >> b) & 1;
                values[at] = (values[at] & ~1) | bit;
                at++;
            }
        }
    }

    function stegpyJpegRefs(decoded) {
        var components = decoded.components || [];
        if (!components.length) fail("This JPEG has no components to read.");
        var channels;
        if (components.length === 1) channels = [components[0]];
        else if (components.length === 3) {
            var byId = {};
            for (var c = 0; c < components.length; c++) byId[components[c].id] = components[c];
            channels = byId[1] && byId[2] && byId[3]
                ? [byId[1], byId[2], byId[3]]
                : [components[0], components[1], components[2]];
        } else {
            fail("stegpy's JPEG carriers are one- or three-component JPEGs; this one has " + components.length + " components.");
        }
        var refs = [];
        for (var i = 0; i < channels.length; i++) {
            var component = channels[i];
            for (var row = 0; row < component.blocksPerColumn; row++) {
                var line = component.blocks[row] || [];
                for (var col = 0; col < component.blocksPerLine; col++) {
                    var block = line[col];
                    for (var z = 0; z < 63; z++) refs.push([block, STEGPY_JPEG_OFFSETS[z]]);
                }
            }
        }
        return refs;
    }

    async function stegpyExtract(input, carrierArg, password) {
        var bytes = toBytes(input);
        var carrier = String(carrierArg == null ? "Auto" : carrierArg).toUpperCase();
        var isPng = bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
        var isJpeg = bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
        var isWav = bytes.length > 12 && wavFourCC(bytes, 0) === "RIFF" && wavFourCC(bytes, 8) === "WAVE";
        var isWebp = bytes.length > 12 && wavFourCC(bytes, 0) === "RIFF" && wavFourCC(bytes, 8) === "WEBP";
        var isBmp = bytes.length > 2 && bytes[0] === 0x42 && bytes[1] === 0x4d;
        var isGif = bytes.length > 4 && wavFourCC(bytes, 0) === "GIF8";
        var isMp4 = bytes.length > 12 && wavFourCC(bytes, 4) === "ftyp";

        if (carrier === "AUTO") {
            if (isMp4) carrier = "VIDEO";
            else if (isPng) carrier = "PNG";
            else if (isJpeg) carrier = "JPEG";
            else if (isWav) carrier = "WAV";
            else if (isWebp) carrier = "WEBP";
            else if (isBmp) carrier = "BMP";
            else if (isGif) carrier = "GIF";
            else fail("Stegpy Extract needs a PNG, BMP, WebP, WAV, JPEG or stegpy video carrier (this file is none of them).");
        }
        if (carrier === "WAVE") carrier = "WAV";
        if (carrier !== "PNG" && carrier !== "BMP" && carrier !== "WEBP" && carrier !== "WAV" && carrier !== "JPEG" && carrier !== "GIF" && carrier !== "VIDEO") {
            fail("Choose Auto, PNG, BMP, WebP, WAV, JPEG or Video as the stegpy carrier type.");
        }
        var pass = password == null ? "" : String(password);
        if (carrier === "VIDEO") {
            if (!isMp4) fail("Stegpy Extract was set to Video, but this file is not an MP4 or MOV container.");
            var videoResult = await stegpyVideoExtract(bytes, pass);
            return toNamedFile(videoResult.data, videoResult.fileName, "stegpy-video.bin");
        }
        if (carrier === "GIF") {
            fail("stegpy's GIF carriers keep the message in palette indices, which the browser's RGBA decode does not expose. Convert the GIF to PNG without changing its colours, or use stegpy itself for that carrier.");
        }

        if (carrier === "JPEG") {
            if (!isJpeg) fail("Stegpy Extract was set to JPEG, but this file is not a JPEG.");
            var jpegResult = await stegpyFromJpeg(bytes, pass);
            return toNamedFile(jpegResult.data, jpegResult.fileName, "stegpy-extracted.bin");
        }
        if (carrier === "WAV") {
            if (!isWav) fail("Stegpy Extract was set to WAV, but this file is not a RIFF/WAVE file.");
            if (bytes.length <= 10000) {
                fail("This WAV is too short for stegpy's layout: it leaves the first 10,000 bytes alone and writes the message after them.");
            }
            var wavResult = await stegpyDecodeLsb(bytes.subarray(10000), pass);
            return toNamedFile(wavResult.data, wavResult.fileName, "stegpy-extracted.bin");
        }
        if (carrier === "PNG" && !isPng) fail("Stegpy Extract was set to PNG, but this file is not a PNG.");
        if (carrier === "BMP" && !isBmp) fail("Stegpy Extract was set to BMP, but this file is not a BMP.");
        if (carrier === "WEBP" && !isWebp) fail("Stegpy Extract was set to WebP, but this file is not a WebP.");

        var image = await decodeImage(bytes, {premultiplyAlpha: "none", colorSpaceConversion: "none"});
        var values = new Uint8Array(image.width * image.height * 3);
        for (var p = 0, v = 0; p < image.width * image.height; p++, v += 3) {
            values[v] = image.data[p * 4];
            values[v + 1] = image.data[p * 4 + 1];
            values[v + 2] = image.data[p * 4 + 2];
        }
        var imageResult = await stegpyDecodeLsb(values, pass);
        return toNamedFile(imageResult.data, imageResult.fileName, "stegpy-extracted.bin");
    }

    async function openStegoExtract(input, plugin, password) {
        var image = await decodeImage(toBytes(input));
        var result = await openStegoFromRgba(image.data, image.width, image.height, password, plugin);
        return toNamedFile(result.data, result.fileName, "openstego-extracted.bin");
    }

    /* -------------------------------------------------------------- DeepSound
     * DeepSound (Jospin) writes its header into the low nibbles of the raw PCM
     * bytes of a WAV data chunk, never into sample values: byte i of the header
     * uses carrier bytes 4i and 4i+2, high nibble first. That is the vendor's
     * "normal" layout even when the payload mode is low or high. Header byte 4
     * is the mode (2, 4 or 8 carrier bytes per payload byte), byte 5 is the
     * encryption flag and bytes 6..25 are the SHA-1 password check. DeepSound
     * 2.0 writes "DSCF" and derives the AES-256 key by zero-padding the ASCII
     * password to 32 bytes; 2.1+ writes "DSC2" and uses SHA-256 of the UTF-16LE
     * password, checking it with SHA-1 of the key encrypted under AES-256-CBC
     * with itself. File entries are "DSSF" + a 15-character name + up to five
     * extension characters + a big-endian uint32 length, the file bytes, then
     * padding whose final four bytes are "DSSF". Entry ciphertext is AES-256
     * ECB without padding. The vendor scans the first 352,800 data bytes one
     * byte at a time, so a losslessly transcoded carrier still works.
     */
    var DEEPSOUND_SCAN_LIMIT = 352800;

    function deepsoundAscii(bytes, offset, length) {
        var text = "";
        for (var i = 0; i < length; i++) {
            var value = bytes[offset + i];
            text += String.fromCharCode(value < 128 ? value : 63);
        }
        return text;
    }

    function deepsoundParseWav(input) {
        var bytes = toBytes(input);
        if (bytes.length < 12 || wavFourCC(bytes, 0) !== "RIFF" || wavFourCC(bytes, 8) !== "WAVE") {
            fail("DeepSound Extract needs a RIFF/WAVE file. Attach the WAV carrier DeepSound wrote, or a lossless PCM WAV conversion of it.");
        }
        var format = null;
        var dataOffset = -1;
        var dataSize = 0;
        var at = 12;
        while (at + 8 <= bytes.length) {
            var id = wavFourCC(bytes, at);
            var size = readLE32(bytes, at + 4);
            var start = at + 8;
            if (start + size > bytes.length) {
                fail("The WAV file is truncated inside its \"" + id + "\" chunk.");
            }
            if (id === "fmt " && !format) {
                if (size < 16) fail("The WAV fmt chunk is too short to describe its samples.");
                format = readLE16(bytes, start);
            } else if (id === "data" && dataOffset < 0) {
                dataOffset = start;
                dataSize = size;
            }
            at = start + size + (size & 1);
        }
        if (format == null) fail("The WAV has no fmt chunk.");
        if (format !== 1) {
            fail("DeepSound writes PCM (FormatTag 1) WAV carriers; this file uses audio format 0x" + format.toString(16) + ". Convert it to integer PCM without re-encoding the audio.");
        }
        if (dataOffset < 0) fail("The WAV has no data chunk.");
        if (dataSize < 104) fail("The WAV data chunk is too small to hold a DeepSound header.");
        return {bytes: bytes, dataOffset: dataOffset, dataSize: dataSize, kind: "WAV"};
    }

    // DeepSound stores its header in the PCM bytes, not in the container, so a
    // FLAC or APE carrier is decoded back to PCM first. The vendor itself does
    // the same: flac.exe -d, or its APEReader, writes a temporary WAV and the
    // coder scans the data chunk of that WAV.
    function deepsoundParseCarrier(input) {
        var bytes = toBytes(input);
        var at = 0;
        if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
            var tagSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) |
                ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
            at = 10 + tagSize + ((bytes[5] & 0x10) ? 10 : 0);
            if (at > bytes.length) at = 0;
        }
        var magic = at + 4 <= bytes.length ? wavFourCC(bytes, at) : "";
        if (magic === "RIFF" || magic === "fLaC" || magic === "MAC ") {
            if (magic === "fLaC") return deepsoundDecodeFlac(bytes);
            if (magic === "MAC ") return deepsoundDecodeApe(bytes);
        }
        if (bytes.length >= 12 && wavFourCC(bytes, 0) === "RIFF" && wavFourCC(bytes, 8) === "WAVE") {
            return deepsoundParseWav(bytes);
        }
        fail("DeepSound Extract reads the carrier formats DeepSound itself can write: PCM WAV, FLAC and Monkey's Audio APE. Attach the carrier DeepSound wrote, not the original cover.");
    }

    function deepsoundDecodeFlac(bytes) {
        var pcm;
        try {
            pcm = cfFlacDecode(bytes);
        } catch (err) {
            fail(String(err && err.message ? err.message : err));
        }
        if (pcm.length < 104) fail("This FLAC carrier is too short to hold a DeepSound header.");
        return {bytes: pcm, dataOffset: 0, dataSize: pcm.length, kind: "FLAC"};
    }

    function deepsoundDecodeApe(bytes) {
        var pcm;
        try {
            pcm = cfApeDecode(bytes);
        } catch (err) {
            fail(String(err && err.message ? err.message : err));
        }
        if (pcm.length < 104) fail("This APE carrier is too short to hold a DeepSound header.");
        return {bytes: pcm, dataOffset: 0, dataSize: pcm.length, kind: "APE"};
    }

    function deepsoundDecodeNormal(bytes, offset, count) {
        var out = new Uint8Array(count);
        for (var i = 0; i < count; i++) {
            var at = offset + i * 4;
            out[i] = ((bytes[at] & 0x0f) << 4) | (bytes[at + 2] & 0x0f);
        }
        return out;
    }

    function deepsoundMagic(bytes, offset, text) {
        for (var i = 0; i < text.length; i++) {
            if (bytes[offset + i] !== text.charCodeAt(i)) return false;
        }
        return true;
    }

    function deepsoundFindHeader(bytes, start, end, magic) {
        var window = Math.min(end - start, DEEPSOUND_SCAN_LIMIT);
        for (var i = 0; i + 104 <= window; i++) {
            var header = deepsoundDecodeNormal(bytes, start + i, 26);
            if (!deepsoundMagic(header, 0, magic)) continue;
            var mode = header[4];
            if ((mode !== 2 && mode !== 4 && mode !== 8) || (header[5] !== 0 && header[5] !== 1)) continue;
            return {offset: start + i, header: header, magic: magic};
        }
        return null;
    }

    function deepsoundDecodeMode(bytes, offset, count, mode) {
        var out = new Uint8Array(count);
        if (mode === 2) {
            for (var i = 0; i < count; i++) out[i] = bytes[offset + i * 2];
        } else if (mode === 4) {
            for (var j = 0; j < count; j++) {
                var at = offset + j * 4;
                out[j] = ((bytes[at] & 0x0f) << 4) | (bytes[at + 2] & 0x0f);
            }
        } else {
            for (var k = 0; k < count; k++) {
                var q = offset + k * 8;
                out[k] = ((bytes[q] & 3) << 6) | ((bytes[q + 2] & 3) << 4) |
                    ((bytes[q + 4] & 3) << 2) | (bytes[q + 6] & 3);
            }
        }
        return out;
    }

    function deepsoundAesEcbDecrypt(ciphertext, key) {
        if (!ciphertext.length || ciphertext.length % 16) {
            fail("The DeepSound ciphertext is not a whole number of 16-byte AES blocks.");
        }
        var roundKeys = aesExpandKey(key);
        var out = new Uint8Array(ciphertext.length);
        for (var offset = 0; offset < ciphertext.length; offset += 16) {
            out.set(aesDecryptBlock(ciphertext.subarray(offset, offset + 16), roundKeys), offset);
        }
        return out;
    }

    function deepsoundAesCbcPkcs7Encrypt(data, key) {
        var pad = 16 - (data.length % 16);
        var padded = new Uint8Array(data.length + pad);
        padded.set(data);
        padded.fill(pad, data.length);
        var roundKeys = aesExpandKey(key);
        var previous = key.subarray(0, 16);
        var out = new Uint8Array(padded.length);
        for (var offset = 0; offset < padded.length; offset += 16) {
            var block = new Uint8Array(16);
            for (var i = 0; i < 16; i++) block[i] = padded[offset + i] ^ previous[i];
            previous = aesEncryptBlockRounds(block, roundKeys, 14);
            out.set(previous, offset);
        }
        return out;
    }

    function deepsoundUtf16le(text) {
        var out = new Uint8Array(text.length * 2);
        for (var i = 0; i < text.length; i++) {
            var code = text.charCodeAt(i);
            out[i * 2] = code & 0xff;
            out[i * 2 + 1] = code >>> 8;
        }
        return out;
    }

    async function deepsoundKey(magic, password) {
        if (magic === "DSCF") {
            if (password.length > 32) {
                fail("DeepSound 2.0 (DSCF) passwords are at most 32 ASCII characters, the size of its AES-256 key buffer.");
            }
            var ascii = new Uint8Array(32);
            for (var i = 0; i < password.length; i++) {
                var code = password.charCodeAt(i);
                ascii[i] = code < 128 ? code : 63;
            }
            return {key: ascii, check: f5Sha1(ascii)};
        }
        var key = await sha256(deepsoundUtf16le(password));
        return {key: key, check: f5Sha1(deepsoundAesCbcPkcs7Encrypt(key, key))};
    }

    async function deepsoundExtract(input, passwordArg, fileArg) {
        var carrier = deepsoundParseCarrier(input);
        var bytes = carrier.bytes;
        var start = carrier.dataOffset;
        var end = start + carrier.dataSize;
        var found = deepsoundFindHeader(bytes, start, end, "DSC2") ||
            deepsoundFindHeader(bytes, start, end, "DSCF");
        if (!found) {
            fail("No DeepSound header was found in the first " + DEEPSOUND_SCAN_LIMIT +
                " PCM bytes of this " + carrier.kind + " carrier. Attach the file DeepSound wrote, not the original cover.");
        }

        var header = found.header;
        var mode = header[4];
        var encrypted = header[5] === 1;
        var password = passwordArg == null ? "" : String(passwordArg);
        var key = null;
        if (encrypted) {
            if (!password) {
                fail("This DeepSound carrier is encrypted. Enter the password that was used when the files were hidden.");
            }
            var derived = await deepsoundKey(found.magic, password);
            if (!equalBytes(derived.check, header.subarray(6, 26))) {
                fail("Wrong password for this DeepSound carrier: the header's SHA-1 key check did not match.");
            }
            key = derived.key;
        }

        var position = found.offset + (encrypted ? 104 : 24);
        var files = [];
        while (position + 32 * mode <= end) {
            var entryHeader = deepsoundDecodeMode(bytes, position, 32, mode);
            if (encrypted) entryHeader = deepsoundAesEcbDecrypt(entryHeader, key);
            if (!deepsoundMagic(entryHeader, 0, "DSSF")) break;

            var name = deepsoundAscii(entryHeader, 4, 20).replace(/^\0+|\0+$/g, "").replace(/\?/g, "X");
            var size = ((entryHeader[24] << 24) | (entryHeader[25] << 16) |
                (entryHeader[26] << 8) | entryHeader[27]) >>> 0;
            var padding = 16 - ((size + 4) % 16);
            var total = 32 + size + padding + 4;
            if (position + total * mode > end) {
                fail("The DeepSound carrier ends inside the hidden file \"" + name + "\".");
            }

            var entry = deepsoundDecodeMode(bytes, position, total, mode);
            if (encrypted) entry = deepsoundAesEcbDecrypt(entry, key);
            if (!deepsoundMagic(entry, total - 4, "DSSF")) {
                fail("The DeepSound file entry \"" + name + "\" does not end with its DSSF trailer; the carrier may be damaged or not a DeepSound 2.x file.");
            }
            files.push({name: name, data: entry.subarray(32, 32 + size)});
            position += total * mode;
            if (files.length > 4096) break;
        }

        if (!files.length) {
            fail("The DeepSound header is present, but no DSSF file entry follows it. The carrier may be truncated or damaged.");
        }

        var names = files.map(function (file) { return file.name; }).join(", ");
        var selector = fileArg == null ? "" : String(fileArg).trim();
        var chosen = null;
        if (selector) {
            if (/^\d+$/.test(selector)) {
                var index = parseInt(selector, 10);
                if (index < 1 || index > files.length) {
                    fail("DeepSound file " + index + " was requested, but this carrier holds " + files.length + ": " + names + ".");
                }
                chosen = files[index - 1];
            } else {
                var wanted = selector.toLowerCase();
                for (var f = 0; f < files.length; f++) {
                    if (files[f].name.toLowerCase() === wanted) {
                        chosen = files[f];
                        break;
                    }
                }
                if (!chosen) {
                    fail("No hidden file is named \"" + selector + "\" in this DeepSound carrier. It holds: " + names + ". Names are stored as up to 15 characters plus a five-character extension.");
                }
            }
        } else if (files.length > 1) {
            fail("This DeepSound carrier holds " + files.length + " files: " + names + ". Set the File argument to a name or a 1-based index to choose one.");
        } else {
            chosen = files[0];
        }
        return toNamedFile(chosen.data, chosen.name, "deepsound-extracted.bin");
    }

    function jphideExtract(input, passphrase) {
        return toByteArray(jphideFromJpeg(input, passphrase));
    }

    function jstegExtract(input) {
        return toByteArray(jstegFromJpeg(input));
    }

    function jstegShellExtract(input, password) {
        var result = jstegShellFromJpeg(input, password);
        return toNamedFile(result.data, result.name, "jsteg-shell.payload.bin");
    }

    function f5Extract(input, password) {
        return toByteArray(f5FromJpeg(input, password));
    }

    function wavstegExtract(input, lsb, byteCount) {
        return wavStegFromWav(input, lsb, byteCount);
    }

    /* ------------------------------------------------------------- STEGOSUITE
     * StegoSuite 0.9.4 uses one payload layer for every carrier. The payload is
     * the packed block stream, raw-deflated, then AES-256-CTR encrypted with a
     * PBKDF2-HMAC-SHA1 key (65,536 rounds) and a 16-byte salt prepended. The
     * three-byte big-endian header is the total payload size including itself.
     * BMP and PNG carriers spread three payload bits per point (red, green and
     * blue LSBs) over a password-shuffled point list with StegoSuite's
     * homogeneous-area filter. GIFShuffle carries the payload in the palette
     * permutation. JPEG uses StegoSuite's F5 variant, whose random stream is
     * seeded by the sum of the password's char codes rather than by a digest.
     */

    function stegosuiteSeed(password) {
        var hash = md5(utf8Encode(password == null ? "" : String(password)));
        var seed = 0n;
        for (var i = 0; i < 8; i++) seed = (seed << 8n) | BigInt(hash[i]);
        return seed;
    }

    function stegosuitePasswordRandom(password) {
        return javaRandom(stegosuiteSeed(password));
    }

    function stegosuiteShuffle(list, random) {
        // java.util.Collections.shuffle(List, Random).
        for (var i = list.length; i > 1; i--) {
            var j = random.nextInt(i);
            var swap = list[i - 1];
            list[i - 1] = list[j];
            list[j] = swap;
        }
        return list;
    }

    function stegosuiteBigIntBytes(value) {
        // java.math.BigInteger.toByteArray() for a positive value.
        if (value === 0n) return new Uint8Array([0]);
        var hex = value.toString(16);
        if (hex.length % 2) hex = "0" + hex;
        var out = new Uint8Array(hex.length / 2);
        for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        if (out[0] & 0x80) {
            var signed = new Uint8Array(out.length + 1);
            signed.set(out, 1);
            return signed;
        }
        return out;
    }

    function stegosuiteBmpRgba(input) {
        // ImageIO reads the BMP, and the Windows BMP plug-in is uncompressed RGB.
        // Keep the same pixels the browser decoder returns; the Node self-test has
        // no BMP decoder, so this small fallback covers the vendor carrier.
        var image = silentEyeReadBmp(input);
        var rgba = new Uint8Array(image.width * image.height * 4);
        for (var i = 0; i < image.width * image.height; i++) {
            rgba[i * 4] = image.pixels[i * 3];
            rgba[i * 4 + 1] = image.pixels[i * 3 + 1];
            rgba[i * 4 + 2] = image.pixels[i * 3 + 2];
            rgba[i * 4 + 3] = 255;
        }
        return {width: image.width, height: image.height, data: rgba};
    }

    function stegosuiteHomogeneousPoints(width, height, rgba) {
        // BMPPointFilterHomogeneous/PNGPointFilterHomogeneous. The vendor tests
        // only the four diagonal neighbours because the guard is `dX != x &&
        // dY != y`; reproduce that, including the 3x3 points it marks filtered.
        var filtered = new Uint8Array(width * height);
        if (width < 3 || height < 3) return filtered;
        var normalized = new Int32Array(width * height);
        for (var i = 0; i < width * height; i++) {
            var argb = ((rgba[i * 4 + 3] << 24) | (rgba[i * 4] << 16) |
                (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2]);
            normalized[i] = argb & ~0x010101;
        }
        for (var x = 1; x < width - 1; x++) {
            for (var y = 1; y < height - 1; y++) {
                var reference = normalized[y * width + x];
                if (normalized[(y - 1) * width + x - 1] !== reference ||
                    normalized[(y - 1) * width + x + 1] !== reference ||
                    normalized[(y + 1) * width + x - 1] !== reference ||
                    normalized[(y + 1) * width + x + 1] !== reference) continue;
                for (var dX = x - 1; dX <= x + 1; dX++) {
                    for (var dY = y - 1; dY <= y + 1; dY++) {
                        filtered[dY * width + dX] = 1;
                    }
                }
            }
        }
        return filtered;
    }

    function stegosuitePointOrder(width, height, filtered, password) {
        var count = 0;
        for (var i = 0; i < width * height; i++) if (!filtered[i]) count++;
        var points = new Int32Array(count);
        var at = 0;
        for (var y = 0; y < height; y++) {
            for (var x = 0; x < width; x++) {
                var index = y * width + x;
                if (!filtered[index]) points[at++] = index;
            }
        }
        return stegosuiteShuffle(points, stegosuitePasswordRandom(password));
    }

    function stegosuiteReadBitstream(nextBit) {
        var header = 0;
        var headerBits = 0;
        var data = null;
        var at = 0;
        var current = 0;
        var count = 0;
        for (;;) {
            var bit = nextBit();
            if (headerBits < 24) {
                header = (header << 1) | bit;
                headerBits++;
                if (headerBits === 24) {
                    if (header < 3) fail("This carrier's StegoSuite length header is too short; it may not be a StegoSuite carrier, or the password may be wrong.");
                    if (header - 3 > MAX_OUTPUT) fail("The StegoSuite payload is larger than this page will decode.");
                    data = new Uint8Array(header - 3);
                    if (!data.length) return data;
                }
            } else {
                current = (current << 1) | bit;
                if (++count === 8) {
                    data[at++] = current;
                    current = 0;
                    count = 0;
                    if (at === data.length) return data;
                }
            }
        }
    }

    async function stegosuiteImagePixels(input, kind) {
        var options = {premultiplyAlpha: "none", colorSpaceConversion: "none"};
        if (kind === "BMP") {
            try {
                return await decodeImage(toBytes(input), options);
            } catch (err) {
                return stegosuiteBmpRgba(input);
            }
        }
        return decodeImage(toBytes(input), options);
    }

    async function stegosuiteLsbExtract(input, password, kind) {
        var image = await stegosuiteImagePixels(input, kind);
        var width = image.width;
        var height = image.height;
        var data = image.data;
        var filtered = stegosuiteHomogeneousPoints(width, height, data);
        var points = stegosuitePointOrder(width, height, filtered, password);
        var pointAt = 0;
        var channel = 0;
        var payload = stegosuiteReadBitstream(function () {
            while (pointAt < points.length) {
                var point = points[pointAt];
                var bit = (data[point * 4 + channel] & 1);
                if (++channel === 3) {
                    channel = 0;
                    pointAt++;
                }
                return bit;
            }
            fail("This image ran out of StegoSuite points before the payload was complete; it may not be a StegoSuite carrier, or the password may be wrong.");
        });
        return stegosuiteDecodePayload(payload, password);
    }

    function stegosuiteGifColors(input) {
        var bytes = toBytes(input);
        if (bytes.length < 13 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) {
            fail("StegoSuite's GIF carrier needs a GIF87a or GIF89a file.");
        }
        var packed = bytes[10];
        if (!(packed & 0x80)) {
            fail("This GIF has no global colour table; StegoSuite writes a global palette for its palette carrier.");
        }
        var size = 2 << (packed & 0x07);
        if (13 + size * 3 > bytes.length) fail("This GIF's colour table is truncated.");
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
        if (colors.length < 2) fail("This GIF has fewer than two distinct palette colours, so it cannot be a GIFShuffle carrier.");
        return colors;
    }

    function stegosuiteRgbToLab(r, g, b) {
        var rr = r / 255.0, gg = g / 255.0, bb = b / 255.0;
        var X = 0.950470, Y = 1.0, Z = 1.088830;
        rr = rr <= 0.04045 ? rr / 12.92 : Math.pow((rr + 0.055) / 1.055, 2.4);
        gg = gg <= 0.04045 ? gg / 12.92 : Math.pow((gg + 0.055) / 1.055, 2.4);
        bb = bb <= 0.04045 ? bb / 12.92 : Math.pow((bb + 0.055) / 1.055, 2.4);
        var x = ((0.4124564 * rr) + (0.3575761 * gg) + (0.1804375 * bb)) / X;
        var y = ((0.2126729 * rr) + (0.7151522 * gg) + (0.0721750 * bb)) / Y;
        var z = ((0.0193339 * rr) + (0.1191920 * gg) + (0.9503041 * bb)) / Z;
        x = x > 0.008856 ? Math.pow(x, 1.0 / 3) : (7.787037 * x) + (4.0 / 29);
        y = y > 0.008856 ? Math.pow(y, 1.0 / 3) : (7.787037 * y) + (4.0 / 29);
        z = z > 0.008856 ? Math.pow(z, 1.0 / 3) : (7.787037 * z) + (4.0 / 29);
        return [(116 * y) - 16, 500 * (x - y), 200 * (y - z)];
    }

    function stegosuiteCiede2000(lab1, lab2) {
        var pi = Math.PI;
        var L1 = lab1[0], a1 = lab1[1], b1 = lab1[2];
        var L2 = lab2[0], a2 = lab2[1], b2 = lab2[2];
        var Cab1 = Math.sqrt((a1 * a1) + (b1 * b1));
        var Cab2 = Math.sqrt((a2 * a2) + (b2 * b2));
        var Cab = 0.5 * (Cab1 + Cab2);
        var G = 0.5 * (1 - Math.sqrt(Math.pow(Cab, 7) / (Math.pow(Cab, 7) + Math.pow(25, 7))));
        var ap1 = (1 + G) * a1, ap2 = (1 + G) * a2;
        var Cp1 = Math.sqrt((ap1 * ap1) + (b1 * b1));
        var Cp2 = Math.sqrt((ap2 * ap2) + (b2 * b2));
        var Cpp = Cp1 * Cp2;
        var hp1 = Math.atan2(b1, ap1);
        if (hp1 < 0) hp1 += 2 * pi;
        var hp2 = Math.atan2(b2, ap2);
        if (hp2 < 0) hp2 += 2 * pi;
        var dL = L2 - L1, dC = Cp2 - Cp1, dhp = hp2 - hp1;
        if (dhp > pi) dhp -= 2 * pi;
        if (dhp < -pi) dhp += 2 * pi;
        if (Cpp === 0) dhp = 0;
        var dH = 2 * Math.sqrt(Cpp) * Math.sin(dhp / 2);
        var Lp = 0.5 * (L1 + L2), Cp = 0.5 * (Cp1 + Cp2);
        var hp = 0.5 * (hp1 + hp2);
        if (Math.abs(hp1 - hp2) > pi) hp -= pi;
        if (hp < 0) hp += 2 * pi;
        if (Cpp === 0) hp = hp1 + hp2;
        var Lpm502 = (Lp - 50) * (Lp - 50);
        var Sl = 1 + ((0.015 * Lpm502) / Math.sqrt(20 + Lpm502));
        var Sc = 1 + (0.045 * Cp);
        var T = ((1 - (0.17 * Math.cos(hp - (pi / 6)))) + (0.24 * Math.cos(2 * hp)) +
            (0.32 * Math.cos((3 * hp) + (pi / 30)))) - (0.20 * Math.cos((4 * hp) - ((63 * pi) / 180)));
        var Sh = 1 + (0.015 * Cp * T);
        var ex = (((180 / pi) * hp) - 275) / 25;
        var delthetarad = ((30 * pi) / 180) * Math.exp(-1 * (ex * ex));
        var Rc = 2 * Math.sqrt(Math.pow(Cp, 7) / (Math.pow(Cp, 7) + Math.pow(25, 7)));
        var RT = -1 * Math.sin(2 * delthetarad) * Rc;
        dL = dL / Sl;
        dC = dC / Sc;
        dH = dH / Sh;
        return Math.sqrt((dL * dL) + (dC * dC) + (dH * dH) + (RT * dC * dH));
    }

    function stegosuiteSortColors(colors) {
        // ColorUtils.sortColors(distinct(colors), CIEDE_2000): for every possible
        // starting colour, walk to the nearest unvisited colour and keep the path
        // with the smallest total distance. Pair distances are cached because the
        // same pairs recur in every start's greedy walk.
        var n = colors.length;
        if (n < 2) return colors.slice();
        var labs = new Array(n);
        for (var i = 0; i < n; i++) {
            var color = colors[i];
            labs[i] = stegosuiteRgbToLab((color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff);
        }
        var distances = new Float64Array(n * n);
        for (i = 0; i < distances.length; i++) distances[i] = NaN;
        function distance(a, b) {
            var index = a * n + b;
            var value = distances[index];
            if (value !== value) {
                value = stegosuiteCiede2000(labs[a], labs[b]);
                distances[index] = value;
                distances[b * n + a] = value;
            }
            return value;
        }
        var best = null;
        var bestSum = Infinity;
        for (var base = 0; base < n; base++) {
            var remaining = new Int32Array(n - 1);
            var at = 0;
            for (i = 0; i < n; i++) if (i !== base) remaining[at++] = i;
            var sorted = new Int32Array(n);
            sorted[0] = base;
            var last = base;
            var sum = 0;
            var remainingCount = remaining.length;
            for (var step = 1; step < n; step++) {
                var bestIndex = 0;
                var bestDistance = Infinity;
                for (i = 0; i < remainingCount; i++) {
                    var currentDistance = distance(last, remaining[i]);
                    if (currentDistance < bestDistance) {
                        bestDistance = currentDistance;
                        bestIndex = i;
                    }
                }
                sum += bestDistance;
                last = remaining[bestIndex];
                sorted[step] = last;
                for (i = bestIndex; i + 1 < remainingCount; i++) remaining[i] = remaining[i + 1];
                remainingCount--;
            }
            if (sum < bestSum) {
                bestSum = sum;
                best = sorted;
            }
        }
        var out = new Array(n);
        for (i = 0; i < n; i++) out[i] = colors[best[i]];
        return out;
    }

    function stegosuiteGifShuffle(input, password) {
        var table = stegosuiteGifColors(input);
        var randomTable = stegosuiteShuffle(stegosuiteSortColors(table), stegosuitePasswordRandom(password));
        var n = table.length;
        var positions = new Map();
        for (var i = 0; i < n; i++) positions.set(table[i], i);
        var number = 0n;
        for (i = 0; i < n - 1; i++) {
            var color = randomTable[i];
            var pos = positions.get(color);
            number = number * BigInt(n - i) + BigInt(pos);
            for (var j = i + 1; j < n; j++) {
                var other = randomTable[j];
                var otherPos = positions.get(other);
                if (otherPos > pos) positions.set(other, otherPos - 1);
            }
        }
        var bytes = stegosuiteBigIntBytes(number);
        if (!bytes.length || bytes[0] !== 1) {
            fail("The GIF palette does not decode to a StegoSuite payload; the password may be wrong, or this may be a sorted-colour-table carrier rather than GIFShuffle.");
        }
        var payload = bytes.subarray(1);
        if (payload.length < 3) fail("The GIF palette payload is too short to contain a StegoSuite length header.");
        var total = (payload[0] << 16) | (payload[1] << 8) | payload[2];
        if (total < 3 || total > payload.length || total - 3 > MAX_OUTPUT) {
            fail("The GIF palette payload's StegoSuite length header is invalid; the password may be wrong.");
        }
        return stegosuiteDecodePayload(payload.subarray(3, total), password);
    }

    function stegosuiteF5Random(password) {
        var sum = 0;
        var text = password == null ? "" : String(password);
        for (var i = 0; i < text.length; i++) sum += text.charCodeAt(i);
        var random = javaRandom(BigInt(sum));
        function nextByte() {
            var byte = random.next(32) & 0xff;
            return byte > 127 ? byte - 256 : byte;
        }
        function nextValue(maxValue) {
            var value = nextByte() | (nextByte() << 8) | (nextByte() << 16) | (nextByte() << 24);
            var result = value % maxValue;
            if (result < 0) result += maxValue;
            return result;
        }
        return {nextByte: nextByte, nextValue: nextValue};
    }

    function stegosuiteF5Permutation(size, random) {
        var shuffled = new Int32Array(size);
        for (var i = 0; i < size; i++) shuffled[i] = i;
        var maxRandom = size;
        for (i = 0; i < size; i++) {
            var randomIndex = random.nextValue(maxRandom--);
            var swap = shuffled[randomIndex];
            shuffled[randomIndex] = shuffled[maxRandom];
            shuffled[maxRandom] = swap;
        }
        return shuffled;
    }

    function stegosuiteF5FromCoefficients(coefficients, password) {
        var size = coefficients.length;
        if (!size) fail("StegoSuite's F5 carrier needs a JPEG with DCT coefficients.");
        var random = stegosuiteF5Random(password);
        var permutation = stegosuiteF5Permutation(size, random);
        var header = 0, bits = 0, pos = 0;
        while (bits < 32) {
            if (pos >= size) fail("This JPEG ran out of coefficients before completing StegoSuite's F5 header; it may not be a StegoSuite carrier, or the password may be wrong.");
            var index = permutation[pos++];
            if ((index & 63) === 0) continue;
            var value = coefficients[index] | 0;
            if (value === 0) continue;
            header |= (value > 0 ? value & 1 : 1 - (value & 1)) << bits;
            bits++;
        }
        header ^= random.nextByte();
        header ^= random.nextByte() << 8;
        header ^= random.nextByte() << 16;
        header ^= random.nextByte() << 24;
        var k = (header >> 24) % 32;
        if (k < 0) k += 32;
        if (k > 7) fail("This JPEG does not contain a readable StegoSuite F5 header (matrix parameter " + k + "); it may not be a StegoSuite carrier, or the password may be wrong.");
        var length = header & 0x007fffff;
        if (length <= 0) fail("This JPEG has no StegoSuite F5 payload: the header's length field is zero.");
        if (length > MAX_OUTPUT) fail("The StegoSuite F5 payload is larger than this page will decode.");
        if (length > size) fail("The StegoSuite F5 header claims " + length + " bytes, more than this JPEG's coefficients can carry.");
        var output = new Uint8Array(length);
        var outAt = 0;
        var current = 0;
        var available = 0;
        var n = k === 0 ? 0 : (1 << k) - 1;
        function outputByte(value) {
            current |= value << available;
            if (++available === 8) {
                current ^= random.nextByte() & 0xff;
                output[outAt++] = current & 0xff;
                current = 0;
                available = 0;
            }
        }
        if (n > 0) {
            var startOfN = pos;
            while (outAt < length) {
                var hash = 0;
                var code = 1;
                while (code <= n) {
                    if (startOfN >= size) fail("The JPEG ended before the whole StegoSuite F5 payload was recovered (the header claims " + length + " bytes).");
                    var at = permutation[startOfN++];
                    if ((at & 63) === 0) continue;
                    var coefficient = coefficients[at] | 0;
                    if (coefficient === 0) continue;
                    if ((coefficient > 0 ? coefficient & 1 : 1 - (coefficient & 1)) === 1) hash ^= code;
                    code++;
                }
                for (var j = 0; j < k && outAt < length; j++) outputByte((hash >> j) & 1);
            }
        } else {
            while (outAt < length) {
                if (pos >= size) fail("The JPEG ended before the whole StegoSuite F5 payload was recovered (the header claims " + length + " bytes).");
                var index2 = permutation[pos++];
                if ((index2 & 63) === 0) continue;
                var value2 = coefficients[index2] | 0;
                if (value2 === 0) continue;
                outputByte(value2 > 0 ? value2 & 1 : 1 - (value2 & 1));
            }
        }
        return output;
    }

    function stegosuiteF5FromJpeg(input, password) {
        var bytes = toBytes(input);
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            fail("StegoSuite's F5 carrier needs a JPEG file (no SOI marker).");
        }
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            fail("Could not read the JPEG's DCT coefficients: " + (err && err.message ? err.message : err));
        }
        return stegosuiteF5FromCoefficients(f5Coefficients(decoded), password);
    }

    async function stegosuiteDecodePayload(payload, password) {
        if (payload.length < 16) fail("The StegoSuite payload is too short to contain a salt and ciphertext.");
        var salt = payload.subarray(0, 16);
        var cipher = payload.subarray(16);
        var key;
        try {
            key = await pbkdf2Sha1(utf8Encode(password == null ? "" : String(password)), salt, 65536, 32);
        } catch (err) {
            fail("Could not derive the StegoSuite key: " + (err && err.message ? err.message : err));
        }
        var plain;
        try {
            plain = stegcloakAesCtr(cipher, key, new Uint8Array(16));
        } catch (err) {
            fail("Could not decrypt the StegoSuite payload. Check the password.");
        }
        var packed;
        try {
            if (typeof DecompressionStream !== "function") fail("This browser cannot decompress the StegoSuite payload (DecompressionStream is missing).");
            var stream = new Blob([plain]).stream().pipeThrough(new DecompressionStream("deflate"));
            packed = new Uint8Array(await new Response(stream).arrayBuffer());
        } catch (err) {
            fail("Could not decompress the StegoSuite payload. Check the password.");
        }
        var files = [];
        var messageCount = 0;
        var at = 0;
        while (at < packed.length) {
            if (at + 5 > packed.length) fail("The StegoSuite block stream is truncated.");
            var type = packed[at];
            var size = readBE32(packed, at + 1);
            if (at + 5 + size > packed.length) fail("The StegoSuite block stream is truncated.");
            var block = packed.subarray(at + 5, at + 5 + size);
            at += 5 + size;
            if (type === 2) {
                var message = utf8Decode(block);
                var name = messageCount === 0 ? "message.txt" : "message-" + (messageCount + 1) + ".txt";
                messageCount++;
                files = files.concat(toNamedFile(utf8Encode(message), name, "message.txt"));
            } else if (type === 1) {
                if (block.length < 4) fail("The StegoSuite file block is truncated.");
                var nameLength = readBE32(block, 0);
                if (4 + nameLength > block.length) fail("The StegoSuite file name is truncated.");
                var fileName = utf8Decode(block.subarray(4, 4 + nameLength));
                files = files.concat(toNamedFile(block.subarray(4 + nameLength), fileName, "file.bin"));
            } else {
                fail("The StegoSuite payload contains an unknown block type (" + type + ").");
            }
        }
        if (!files.length) fail("The StegoSuite payload contains no message or files.");
        return files;
    }

    async function stegosuiteExtract(input, carrier, password) {
        var bytes = toBytes(input);
        var kind = String(carrier == null ? "Auto" : carrier);
        if (kind === "Auto") {
            if (bytes.length > 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) kind = "BMP";
            else if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) kind = "PNG";
            else if (bytes.length > 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) kind = "GIF";
            else if (bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8) kind = "JPEG";
            else fail("Auto could not identify a BMP, PNG, GIF or JPEG StegoSuite carrier.");
        }
        if (kind === "BMP" || kind === "PNG") return stegosuiteLsbExtract(bytes, password, kind);
        if (kind === "GIF") return stegosuiteGifShuffle(bytes, password);
        if (kind === "JPEG") {
            var payload = stegosuiteF5FromJpeg(bytes, password);
            if (payload.length < 3) fail("The StegoSuite F5 payload is too short to contain a length header.");
            var total = (payload[0] << 16) | (payload[1] << 8) | payload[2];
            if (total < 3 || total > payload.length) fail("The StegoSuite F5 length header is invalid.");
            return stegosuiteDecodePayload(payload.subarray(3, total), password);
        }
        fail("Choose Auto, BMP, PNG, GIF or JPEG as the StegoSuite carrier.");
    }

    // HStego 0.6.1 writes HS2 carriers as PNG, PGM, TIFF or JPEG. TIFF uses the
    // same spatial extractor; the narrow parser lives in hstego-image.js because
    // the worker has no reliable browser TIFF bitmap path.
    function hstegoCarrierKind(bytes) {
        if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
            bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d &&
            bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "PNG";
        if (bytes.length >= 2 && bytes[0] === 0x50 && (bytes[1] === 0x35 || bytes[1] === 0x32)) return "PGM";
        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return "JPEG";
        if (bytes.length >= 4 &&
            ((bytes[0] === 0x49 && bytes[1] === 0x49 && (bytes[2] === 0x2a || bytes[2] === 0x2b) && bytes[3] === 0x00) ||
             (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && (bytes[3] === 0x2a || bytes[3] === 0x2b)))) return "TIFF";
        return "";
    }

    async function hstegoExtract(input, carrier, password) {
        if (typeof CF_HSTEGO === "undefined" || !CF_HSTEGO ||
            typeof CF_HSTEGO.extractSpatial !== "function" ||
            typeof CF_HSTEGO.extractJpeg !== "function") {
            fail("HStego 0.6.1: the HStego decoder is not loaded.");
        }
        var bytes = toBytes(input);
        var selected = String(carrier == null ? "Auto" : carrier).trim().toUpperCase();
        var detected = hstegoCarrierKind(bytes);
        if (!selected || selected === "AUTO") {
            if (!detected) fail("HStego 0.6.1: Auto could not identify a PNG, PGM, TIFF or JPEG carrier.");
            selected = detected;
        }
        if (selected === "PNG" && detected !== "PNG") {
            fail("HStego 0.6.1: the Carrier option is PNG, but this file is not a PNG image.");
        }
        if (selected === "PGM" && detected !== "PGM") {
            fail("HStego 0.6.1: the Carrier option is PGM, but this file is not a PGM image.");
        }
        if (selected === "TIFF" && detected !== "TIFF") {
            fail("HStego 0.6.1: the Carrier option is TIFF, but this file is not a TIFF image.");
        }
        if (selected === "JPEG" && detected !== "JPEG") {
            fail("HStego 0.6.1: the Carrier option is JPEG, but this file is not a JPEG image.");
        }
        if (selected !== "PNG" && selected !== "PGM" && selected !== "TIFF" && selected !== "JPEG") {
            fail("HStego 0.6.1: choose Auto, PNG, PGM, TIFF or JPEG as the carrier.");
        }
        var result = selected === "JPEG"
            ? await CF_HSTEGO.extractJpeg(bytes, password)
            : await CF_HSTEGO.extractSpatial(bytes, password);
        return toNamedFile(result.data, "hstego.payload.bin", "hstego.payload.bin");
    }

    /* ----------------------------------------------------------------- StegX
     * StegX 1.1.0 (Heisenberk, GPL-3) appends a common signature after the
     * carrier data: method byte (0 = no user password, 1 = password), algorithm
     * byte (0 LSB, 1 EOF, 2 metadata, 3 EOC, 4 junk chunk), the payload length
     * (little-endian uint32), a one-byte name length, the name XORed with the
     * password and, for a carrier written without a user password, the 64-byte
     * password StegX generated. The payload is shuffled by a password-seeded
     * selection and then XORed with an LCG stream; payloads over 50,000 bytes
     * skip the shuffle, and the metadata modes skip the XOR. This reader covers
     * every carrier StegX 1.1.0 writes: BMP LSB/EOF/metadata, PNG EOF/metadata,
     * WAV LSB/EOF, AVI junk chunk, FLV EOF/EOC and MP3 LSB/EOF.
     */
    var STEGX_LENGTH_MAX = 50000;
    var STEGX_ALGO = {LSB: 0, EOF: 1, METADATA: 2, EOC: 3, JUNK: 4};
    var STEGX_MP3_BITRATES = [
        [],
        [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
        [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
    ];
    var STEGX_MP3_SAMPLE_RATES = [
        [],
        [44100, 48000, 32000, 0],
        [22050, 24000, 16000, 0]
    ];

    function stegxSeed(password) {
        var sum = 0;
        for (var i = 0; i < password.length; i++) {
            sum = (sum + (password.charCodeAt(i) & 0xff)) % 4294967295;
        }
        return sum >>> 0;
    }

    // StegX's LCG is rand.c's: 32-bit unsigned wraparound, then % UINT_MAX,
    // then % INT_MAX. UINT_MAX itself maps to zero before the second modulus.
    function stegxRandom(password) {
        var state = stegxSeed(password) >>> 0;
        return function () {
            state = (Math.imul(1103515245, state) + 12345) >>> 0;
            if (state === 4294967295) state = 0;
            return state % 2147483647;
        };
    }

    // The MP3 LSB path calls libc rand(), not rand.c's LCG. StegX's Linux
    // build uses glibc's 31-bit add-back generator: srandom() fills a 31-word
    // state, warms it up for 310 draws, then rand() returns each state sum >> 1.
    function stegxGlibcRandom(password) {
        var seed = stegxSeed(password);
        if (seed === 0) seed = 1;
        var state = new Int32Array(31);
        state[0] = seed | 0;
        for (var i = 1; i < state.length; i++) {
            var prev = state[i - 1];
            var hi = Math.trunc(prev / 127773);
            var lo = prev % 127773;
            var value = 16807 * lo - 2836 * hi;
            if (value < 0) value += 2147483647;
            state[i] = value | 0;
        }
        var fptr = 3;
        var rptr = 0;
        function next() {
            state[fptr] = (state[fptr] + state[rptr]) | 0;
            var result = state[fptr] >>> 1;
            fptr++;
            if (fptr >= state.length) {
                fptr = 0;
                rptr++;
            } else {
                rptr++;
                if (rptr >= state.length) rptr = 0;
            }
            return result;
        }
        for (i = 0; i < state.length * 10; i++) next();
        return next;
    }

    // protect_data() in extraction mode: pick the rang-th not-yet-used source
    // position and copy it to the next output position. The LCG is rewound to
    // the password seed for this call.
    function stegxUnshuffle(data, password) {
        var length = data.length;
        var out = new Uint8Array(length);
        var done = new Uint8Array(length);
        var rand = stegxRandom(password);
        var remaining = length + 1;
        for (var i = 0; i < length; i++) {
            var rang = rand() % (remaining - 1);
            var m = 0;
            while (done[m]) m++;
            var seen = 0;
            while (seen < rang) {
                if (!done[m]) seen++;
                m++;
            }
            while (done[m]) m++;
            out[i] = data[m];
            done[m] = 1;
            remaining--;
        }
        return out;
    }

    // The FLV EOC mode permutes the video-tag order with protect_data() in
    // insertion mode: permutation[m] is the original index stored at position
    // m. Extracting needs the same table.
    function stegxPermutation(length, password) {
        var perm = length < 256 ? new Uint8Array(length) : new Uint32Array(length);
        var done = new Uint8Array(length);
        var rand = stegxRandom(password);
        var remaining = length + 1;
        for (var i = 0; i < length; i++) {
            var rang = rand() % (remaining - 1);
            var m = 0;
            while (done[m]) m++;
            var seen = 0;
            while (seen < rang) {
                if (!done[m]) seen++;
                m++;
            }
            while (done[m]) m++;
            perm[m] = i;
            done[m] = 1;
            remaining--;
        }
        return perm;
    }

    function stegxXor(data, password) {
        var rand = stegxRandom(password);
        var out = new Uint8Array(data.length);
        for (var i = 0; i < data.length; i++) out[i] = data[i] ^ (rand() % 255);
        return out;
    }

    // The hide direction: protect_data() in insertion mode is the inverse of
    // stegxUnshuffle, and the signature block is built the way the reader parses it.
    function stegxShuffle(data, password) {
        var length = data.length;
        var out = new Uint8Array(length);
        var done = new Uint8Array(length);
        var rand = stegxRandom(password);
        var remaining = length + 1;
        for (var i = 0; i < length; i++) {
            var rang = rand() % (remaining - 1);
            var m = 0;
            while (done[m]) m++;
            var seen = 0;
            while (seen < rang) {
                if (!done[m]) seen++;
                m++;
            }
            while (done[m]) m++;
            out[m] = data[i];
            done[m] = 1;
            remaining--;
        }
        return out;
    }

    function stegxEncodePayload(plain, password) {
        // The reader XORs after unshuffling, so the encoder XORs first and shuffles after.
        if (plain.length > STEGX_LENGTH_MAX) return stegxXor(plain, password);
        return stegxShuffle(stegxXor(plain, password), password);
    }

    function stegxEncodeMetadata(plain, password) {
        if (plain.length > STEGX_LENGTH_MAX) return stegxXor(plain, password);
        return stegxShuffle(plain, password);
    }

    // Builds the signature block: method byte, algorithm byte, the LE32 payload length, the
    // name length and the password-XORed name, then the 64-character password StegX
    // generates when the user gave none. Returns the block and the password in use.
    function stegxBuildSignature(algo, length, name, userPassword) {
        var method = userPassword ? 1 : 0;
        var pass = userPassword || "";
        if (!pass) {
            var alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
            var pool = new Uint8Array(64);
            var source = typeof globalThis !== "undefined" ? globalThis.crypto : null;
            if (source && typeof source.getRandomValues === "function") source.getRandomValues(pool);
            else for (var r = 0; r < 64; r++) pool[r] = Math.floor(Math.random() * 256);
            for (var c = 0; c < 64; c++) pass += alphabet.charAt(pool[c] % alphabet.length);
        }
        var label = String(name == null ? "" : name);
        var bytes = [method, algo, length & 0xff, (length >>> 8) & 0xff, (length >>> 16) & 0xff,
            (length >>> 24) & 0xff, label.length];
        for (var i = 0; i < label.length; i++) {
            bytes.push(label.charCodeAt(i) ^ pass.charCodeAt(i % pass.length));
        }
        if (method === 0) {
            for (i = 0; i < 64; i++) bytes.push(pass.charCodeAt(i));
        }
        return {block: new Uint8Array(bytes), password: pass};
    }

    function stegxReadSignature(bytes, at, password, label) {
        if (at < 0 || at + 7 > bytes.length) {
            fail(label + ": the carrier has no StegX signature where its format says it should be.");
        }
        var method = bytes[at];
        var algo = bytes[at + 1];
        var length = readLE32(bytes, at + 2);
        var nameLength = bytes[at + 6];
        var nameStart = at + 7;
        if (nameStart + nameLength > bytes.length) {
            fail(label + ": the StegX signature is truncated inside the stored file name.");
        }
        var pass = password == null ? "" : String(password);
        if (method === 0) {
            if (nameStart + nameLength + 64 > bytes.length) {
                fail(label + ": the StegX signature is truncated inside its generated password.");
            }
            pass = "";
            for (var p = 0; p < 64; p++) {
                pass += String.fromCharCode(bytes[nameStart + nameLength + p]);
            }
        } else if (method === 1) {
            if (!pass.length) {
                fail(label + ": this carrier was written with a password. Enter the same password StegX used when hiding the file.");
            }
        } else {
            fail(label + ": the StegX method byte " + method + " is not a format this decoder knows.");
        }
        if (length === 0) fail(label + ": the StegX signature says the hidden file is empty.");
        if (length === 0xffffffff) fail(label + ": the StegX signature has an invalid payload length.");
        var name = "";
        for (var i = 0; i < nameLength; i++) {
            name += String.fromCharCode(bytes[nameStart + i] ^ pass.charCodeAt(i % pass.length));
        }
        var payloadOffset = nameStart + nameLength + (method === 0 ? 64 : 0);
        return {
            method: method,
            algo: algo,
            length: length,
            name: name.replace(/\0+/g, ""),
            password: pass,
            payloadOffset: payloadOffset
        };
    }

    function stegxDecodePayload(raw, length, password) {
        if (raw.length < length) fail("The StegX carrier ends before its declared payload length.");
        var data = raw.subarray(0, length);
        if (length > STEGX_LENGTH_MAX) return stegxXor(data, password);
        return stegxXor(stegxUnshuffle(data, password), password);
    }

    function stegxMetadataPayload(raw, length, password) {
        if (raw.length < length) fail("The StegX metadata carrier ends before its declared payload length.");
        var data = raw.subarray(0, length);
        if (length > STEGX_LENGTH_MAX) return stegxXor(data, password);
        return stegxUnshuffle(data, password);
    }

    function stegxBmpInfo(bytes) {
        if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            fail("StegX needs a BMP carrier. Attach the BMP StegX wrote, not a re-saved copy.");
        }
        var fileSize = readLE32(bytes, 2);
        var pixelOffset = readLE32(bytes, 10);
        if (fileSize < 14 || fileSize > bytes.length || pixelOffset < 14 || pixelOffset > fileSize) {
            fail("The BMP header does not point at a StegX signature inside the file.");
        }
        return {
            signatureOffset: fileSize,
            headerSize: pixelOffset,
            dataSize: fileSize - pixelOffset
        };
    }

    function stegxBmpLsbRandom(pixels, length, password) {
        if (pixels.length < length * 4) fail("The BMP has too few pixel bytes for its StegX payload.");
        var out = new Uint8Array(length);
        var done = new Uint8Array(pixels.length);
        var rand = stegxRandom(password);
        var remaining = pixels.length + 1;
        for (var i = 0; i < length; i++) {
            for (var j = 0; j < 4; j++) {
                var rang = rand() % (remaining - 1);
                var m = 0;
                while (done[m]) m++;
                var seen = 0;
                while (seen < rang) {
                    if (!done[m]) seen++;
                    m++;
                }
                while (done[m]) m++;
                done[m] = 1;
                remaining--;
                out[i] += (pixels[m] & 0x03) << (6 - 2 * j);
            }
        }
        return out;
    }

    function stegxLsbSequential(bytes, headerSize, length, password, label) {
        if (headerSize + length * 4 > bytes.length) fail("The " + label + " has too few data bytes for its StegX payload.");
        var out = new Uint8Array(length);
        var rand = stegxRandom(password);
        var at = headerSize;
        for (var i = 0; i < length; i++) {
            var value = 0;
            for (var j = 0; j < 4; j++) {
                var host = bytes[at++];
                value += (host & 0x03) << (6 - 2 * j);
            }
            out[i] = value ^ (rand() % 255);
        }
        return out;
    }

    function stegxPngInfo(bytes) {
        if (bytes.length < 20 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
            fail("StegX needs a PNG carrier. Attach the PNG StegX wrote, not a re-saved copy.");
        }
        var at = 8;
        var chunks = [];
        while (at + 12 <= bytes.length) {
            var size = readBE32(bytes, at);
            var type = wavFourCC(bytes, at + 4);
            var dataStart = at + 8;
            var dataEnd = dataStart + size;
            if (dataEnd + 4 > bytes.length) fail("The PNG is truncated inside its \"" + type + "\" chunk.");
            if (type === "IEND") return {signatureOffset: dataEnd + 4, chunks: chunks};
            chunks.push({type: type, dataStart: dataStart, dataEnd: dataEnd});
            at = dataEnd + 4;
        }
        fail("The PNG has no IEND chunk to end its data.");
    }

    function stegxPngMetadataPayload(bytes, info, signature) {
        // StegX stores the marker natively, so the bytes in the file are \"GETS\".
        var parts = [];
        var total = 0;
        for (var i = 0; i < info.chunks.length; i++) {
            var chunk = info.chunks[i];
            if (chunk.type !== "tEXt" || chunk.dataEnd - chunk.dataStart < 4) continue;
            if (wavFourCC(bytes, chunk.dataStart) !== "GETS") continue;
            parts.push(bytes.subarray(chunk.dataStart + 4, chunk.dataEnd));
            total += chunk.dataEnd - chunk.dataStart - 4;
        }
        if (total < signature.length) {
            fail("The StegX tEXt chunks do not hold the payload the signature declares.");
        }
        var merged = new Uint8Array(total);
        var at = 0;
        for (var p = 0; p < parts.length; p++) {
            merged.set(parts[p], at);
            at += parts[p].length;
        }
        return stegxMetadataPayload(merged, signature.length, signature.password);
    }

    function stegxWavInfo(bytes) {
        if (bytes.length < 44 || wavFourCC(bytes, 0) !== "RIFF" || wavFourCC(bytes, 8) !== "WAVE") {
            fail("StegX needs a WAV carrier: a RIFF file whose form type is WAVE. Attach the carrier StegX wrote, not a re-encoded copy.");
        }
        var at = 12;
        var pcm = false;
        while (at + 8 <= bytes.length) {
            var id = wavFourCC(bytes, at);
            var size = readLE32(bytes, at + 4);
            var dataStart = at + 8;
            var dataEnd = dataStart + size;
            if (dataEnd > bytes.length) fail("The WAV is truncated inside its \"" + id + "\" chunk.");
            if (id === "fmt ") {
                if (size < 2) fail("The WAV fmt chunk has no audio-format field.");
                pcm = readLE16(bytes, dataStart) === 1;
            } else if (id === "data") {
                if (size === 0) fail("The WAV data chunk is empty.");
                return {
                    signatureOffset: dataEnd,
                    headerSize: dataStart,
                    dataSize: size,
                    pcm: pcm
                };
            }
            at = dataEnd + (size & 1);
        }
        fail("The WAV has no data chunk to end its audio.");
    }

    function stegxMp3Header(header) {
        var masked = (header & 0xFFFE0000) >>> 0;
        return masked === 0xFFFA0000 || masked === 0xFFF20000;
    }

    function stegxMp3Tag(header) {
        return ((header & 0xFFFFFF00) >>> 0) === 0x54414700;
    }

    function stegxMp3Version(header) {
        var version = (header >>> 19) & 3;
        return version === 3 ? 1 : version === 2 ? 2 : 0;
    }

    function stegxMp3FrameSize(header) {
        var version = stegxMp3Version(header);
        if (!version) fail("This MPEG frame uses MPEG 2.5, which StegX's frame walk does not handle.");
        var bitrate = STEGX_MP3_BITRATES[version][(header >>> 12) & 0x0f];
        var sampleRate = STEGX_MP3_SAMPLE_RATES[version][(header >>> 10) & 3];
        if (!bitrate || !sampleRate) fail("The MP3 frame header has an invalid bitrate or sample rate.");
        return Math.floor((144000 * bitrate) / sampleRate) + ((header >>> 9) & 1);
    }

    function stegxMp3Info(bytes) {
        if (bytes.length < 4) fail("StegX needs an MP3 carrier: an ID3v2 tag or an MPEG Layer III frame. Attach the file StegX wrote, not a re-encoded copy.");
        var at;
        if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
            if (bytes.length < 10) fail("The ID3v2 tag header is truncated.");
            var size = readBE32(bytes, 6);
            var tagSize = (size & 0x7f) | ((size & 0x7f00) >>> 1) |
                ((size & 0x7f0000) >>> 2) | ((size & 0x7f000000) >>> 3);
            at = tagSize + 10;
            if (at + 4 > bytes.length) fail("The ID3v2 tag runs past the end of the file.");
        } else if (stegxMp3Header(readBE32(bytes, 0))) {
            at = 0;
        } else if (bytes.length >= 8 && stegxMp3Header(readBE32(bytes, 4))) {
            at = 4;
        } else {
            fail("StegX needs an MP3 carrier: an ID3v2 tag or an MPEG Layer III frame. Attach the file StegX wrote, not a re-encoded copy.");
        }
        var pos = at;
        var frames = 0;
        while (pos + 4 <= bytes.length) {
            var header = readBE32(bytes, pos);
            if (!stegxMp3Header(header)) break;
            var frameSize = stegxMp3FrameSize(header);
            if (frameSize < 4 || pos + frameSize > bytes.length) {
                fail("The MP3 frame at byte " + pos + " runs past the end of the file.");
            }
            pos += frameSize;
            frames++;
        }
        if (!frames) fail("The MP3 has no readable MPEG Layer III frames.");
        var eof;
        if (pos + 4 <= bytes.length) {
            var next = readBE32(bytes, pos);
            if (stegxMp3Tag(next)) {
                if (pos + 128 > bytes.length) fail("The MP3 ID3v1 tag is truncated.");
                eof = pos + 128;
            } else {
                eof = pos;
            }
        } else {
            eof = pos;
        }
        return {firstFrame: at, frames: frames, signatureOffset: eof};
    }

    function stegxMp3LsbPayload(bytes, info, signature) {
        if (signature.length * 8 > info.frames * 3) {
            fail("The MP3 has too few frame headers for its StegX payload.");
        }
        var out = new Uint8Array(signature.length);
        var rand = stegxGlibcRandom(signature.password);
        var at = info.firstFrame;
        var made = 0;
        var value = 0;
        var bits = 0;
        while (made < signature.length) {
            if (at + 4 > bytes.length) fail("The MP3 ends before the StegX payload is complete.");
            var header = readBE32(bytes, at);
            if (!stegxMp3Header(header)) fail("The MP3 frame headers stop before the StegX payload is complete.");
            var frameSize = stegxMp3FrameSize(header);
            if (frameSize < 4 || at + frameSize > bytes.length) {
                fail("The MP3 frame at byte " + at + " runs past the end of the file.");
            }
            var headerBits = [(header >>> 2) & 1, (header >>> 3) & 1, (header >>> 8) & 1];
            for (var i = 0; i < 3; i++) {
                value |= headerBits[i] << bits;
                bits++;
                if (bits === 8) {
                    out[made++] = (value ^ (rand() % 255)) & 0xff;
                    value = 0;
                    bits = 0;
                }
            }
            at += frameSize;
        }
        return out;
    }

    function stegxAviInfo(bytes) {
        if (bytes.length < 12 || wavFourCC(bytes, 0) !== "RIFF" || wavFourCC(bytes, 8) !== "AVI ") {
            fail("StegX needs an AVI carrier: a RIFF file whose form type is AVI. Attach the carrier StegX wrote, not a re-saved or re-muxed copy.");
        }
        return {signatureOffset: readLE32(bytes, 4) + 8};
    }

    function stegxFlvInfo(bytes) {
        if (bytes.length < 13 || wavFourCC(bytes, 0) !== "FLV\u0001") {
            fail("StegX needs an FLV carrier. Attach the FLV file StegX wrote, not a re-muxed or re-encoded copy.");
        }
        var headerSize = readBE32(bytes, 5);
        if (headerSize < 9 || headerSize + 4 > bytes.length) {
            fail("The FLV header size is invalid.");
        }
        var at = headerSize + 4;
        var videoTags = [];
        while (at + 11 <= bytes.length) {
            var type = bytes[at];
            if (type !== 8 && type !== 9 && type !== 18) break;
            var size = (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
            var dataStart = at + 11;
            var dataEnd = dataStart + size;
            if (dataEnd + 4 > bytes.length) fail("The FLV file is truncated inside a tag.");
            if (type === 9) {
                videoTags.push({start: at, dataStart: dataStart, dataEnd: dataEnd, size: size});
            }
            at = dataEnd + 4;
        }
        return {signatureOffset: at, videoTags: videoTags};
    }

    function stegxFlvEocPayload(bytes, info, signature) {
        var count = info.videoTags.length;
        if (!count) fail("The StegX FLV EOC carrier has no video tags to read.");
        var perTag = Math.floor(signature.length / count);
        var remainder = signature.length % count;
        if (perTag === 0) fail("The StegX FLV EOC payload is too short to be spread over this carrier's video tags.");
        var perm = count < 256 ? stegxPermutation(count, signature.password) : null;
        var out = new Uint8Array(signature.length);
        var written = 0;
        for (var block = 0; block < count; block++) {
            var tagIndex = block;
            if (perm) {
                tagIndex = 0;
                while (perm[tagIndex] !== block) tagIndex++;
            }
            var tag = info.videoTags[tagIndex];
            var length = block === count - 1 ? perTag + remainder : perTag;
            var start = tag.dataEnd - length;
            if (start < tag.dataStart) {
                fail("The StegX FLV EOC block in video tag " + (tagIndex + 1) + " is shorter than its declared share.");
            }
            var rand = stegxRandom(signature.password);
            for (var i = 0; i < length; i++) {
                out[written + i] = bytes[start + i] ^ (rand() % 255);
            }
            written += length;
        }
        return out;
    }

    function stegxExtract(input, carrier, password) {
        var bytes = toBytes(input);
        var selected = String(carrier == null ? "Auto" : carrier).trim();
        var kind = selected === "Auto" ? "" : selected;
        if (!kind) {
            if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || stegxMp3Header(readBE32(bytes, 0)))) kind = "MP3";
            else if (bytes.length >= 12 && wavFourCC(bytes, 0) === "RIFF" && wavFourCC(bytes, 8) === "WAVE") kind = "WAV";
            else if (bytes.length >= 12 && wavFourCC(bytes, 0) === "RIFF" && wavFourCC(bytes, 8) === "AVI ") kind = "AVI";
            else if (bytes.length >= 4 && wavFourCC(bytes, 0) === "FLV\u0001") kind = "FLV";
            else if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) kind = "BMP";
            else if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) kind = "PNG";
            else fail("StegX: Auto could not identify a BMP, PNG, WAV, AVI, FLV or MP3 carrier. Choose the carrier type, or attach the file StegX wrote.");
        }
        if (kind !== "AVI" && kind !== "FLV" && kind !== "BMP" && kind !== "PNG" && kind !== "WAV" && kind !== "MP3") {
            fail("StegX: choose Auto, BMP, PNG, WAV, AVI, FLV or MP3 as the carrier.");
        }
        if (kind === "BMP") {
            var bmp = stegxBmpInfo(bytes);
            var bmpSignature = stegxReadSignature(bytes, bmp.signatureOffset, password, "StegX BMP");
            var bmpData;
            if (bmpSignature.algo === STEGX_ALGO.LSB) {
                if (bmpSignature.length > STEGX_LENGTH_MAX || bmp.dataSize > STEGX_LENGTH_MAX) {
                    bmpData = stegxLsbSequential(
                        bytes.subarray(0, bmp.signatureOffset),
                        bmp.headerSize,
                        bmpSignature.length,
                        bmpSignature.password,
                        "BMP");
                } else {
                    bmpData = stegxBmpLsbRandom(
                        bytes.subarray(bmp.headerSize, bmp.signatureOffset),
                        bmpSignature.length,
                        bmpSignature.password);
                }
            } else if (bmpSignature.algo === STEGX_ALGO.EOF) {
                bmpData = stegxDecodePayload(
                    bytes.subarray(bmpSignature.payloadOffset),
                    bmpSignature.length,
                    bmpSignature.password);
            } else if (bmpSignature.algo === STEGX_ALGO.METADATA) {
                var bmpMetadataStart = bmp.headerSize - bmpSignature.length;
                if (bmpMetadataStart < 14) fail("The BMP header does not leave room for its StegX metadata payload.");
                bmpData = stegxMetadataPayload(
                    bytes.subarray(bmpMetadataStart),
                    bmpSignature.length,
                    bmpSignature.password);
            } else {
                fail("This BMP's StegX signature says algorithm " + bmpSignature.algo + ", not the LSB, EOF or metadata mode this reader handles.");
            }
            return toNamedFile(bmpData, bmpSignature.name, "stegx.payload.bin");
        }
        if (kind === "PNG") {
            var png = stegxPngInfo(bytes);
            var pngSignature = stegxReadSignature(bytes, png.signatureOffset, password, "StegX PNG");
            var pngData;
            if (pngSignature.algo === STEGX_ALGO.EOF) {
                pngData = stegxDecodePayload(
                    bytes.subarray(pngSignature.payloadOffset),
                    pngSignature.length,
                    pngSignature.password);
            } else if (pngSignature.algo === STEGX_ALGO.METADATA) {
                pngData = stegxPngMetadataPayload(bytes, png, pngSignature);
            } else {
                fail("This PNG's StegX signature says algorithm " + pngSignature.algo + ", not the EOF or metadata mode this reader handles.");
            }
            return toNamedFile(pngData, pngSignature.name, "stegx.payload.bin");
        }
        if (kind === "WAV") {
            var wav = stegxWavInfo(bytes);
            var wavSignature = stegxReadSignature(bytes, wav.signatureOffset, password, "StegX WAV");
            var wavData;
            if (wavSignature.algo === STEGX_ALGO.LSB) {
                if (!wav.pcm) {
                    fail("This WAV is not PCM audio, and StegX never writes the WAV LSB mode into a non-PCM stream.");
                }
                wavData = stegxLsbSequential(
                    bytes.subarray(0, wav.signatureOffset),
                    wav.headerSize,
                    wavSignature.length,
                    wavSignature.password,
                    "WAV");
            } else if (wavSignature.algo === STEGX_ALGO.EOF) {
                wavData = stegxDecodePayload(
                    bytes.subarray(wavSignature.payloadOffset),
                    wavSignature.length,
                    wavSignature.password);
            } else {
                fail("This WAV's StegX signature says algorithm " + wavSignature.algo + ", not the LSB or EOF mode this reader handles.");
            }
            return toNamedFile(wavData, wavSignature.name, "stegx.payload.bin");
        }
        if (kind === "MP3") {
            var mp3 = stegxMp3Info(bytes);
            var mp3Signature = stegxReadSignature(bytes, mp3.signatureOffset, password, "StegX MP3");
            var mp3Data;
            if (mp3Signature.algo === STEGX_ALGO.LSB) {
                mp3Data = stegxMp3LsbPayload(bytes, mp3, mp3Signature);
            } else if (mp3Signature.algo === STEGX_ALGO.EOF) {
                mp3Data = stegxDecodePayload(
                    bytes.subarray(mp3Signature.payloadOffset),
                    mp3Signature.length,
                    mp3Signature.password);
            } else {
                fail("This MP3's StegX signature says algorithm " + mp3Signature.algo + ", not the LSB or EOF mode this reader handles.");
            }
            return toNamedFile(mp3Data, mp3Signature.name, "stegx.payload.bin");
        }
        if (kind === "AVI") {
            var avi = stegxAviInfo(bytes);
            var aviSignatureOffset = avi.signatureOffset;
            if (aviSignatureOffset < 12 || aviSignatureOffset > bytes.length) {
                fail("The AVI RIFF size does not point at a StegX signature.");
            }
            if (aviSignatureOffset >= 4 && wavFourCC(bytes, aviSignatureOffset - 4) !== "JUNK") {
                fail("The AVI carrier has no StegX JUNK chunk at its RIFF end.");
            }
            var aviSignature = stegxReadSignature(bytes, aviSignatureOffset, password, "StegX AVI");
            if (aviSignature.algo !== STEGX_ALGO.JUNK) {
                fail("This AVI's StegX signature says algorithm " + aviSignature.algo + ", not the Junk-chunk mode this reader handles.");
            }
            var aviData = stegxDecodePayload(
                bytes.subarray(aviSignature.payloadOffset),
                aviSignature.length,
                aviSignature.password);
            return toNamedFile(aviData, aviSignature.name, "stegx.payload.bin");
        }
        var flv = stegxFlvInfo(bytes);
        var flvSignature = stegxReadSignature(bytes, flv.signatureOffset, password, "StegX FLV");
        var flvData;
        if (flvSignature.algo === STEGX_ALGO.EOF) {
            flvData = stegxDecodePayload(
                bytes.subarray(flvSignature.payloadOffset),
                flvSignature.length,
                flvSignature.password);
        } else if (flvSignature.algo === STEGX_ALGO.EOC) {
            flvData = stegxFlvEocPayload(bytes, flv, flvSignature);
        } else {
            fail("This FLV's StegX signature says algorithm " + flvSignature.algo + ", not the EOF or EOC mode this reader handles.");
        }
        return toNamedFile(flvData, flvSignature.name, "stegx.payload.bin");
    }

    /* ------------------------------------------------------------- MobiStego
     * The Android app writes two message bits into the low two bits of every
     * red, green and blue channel, row-major: four channels per byte, most
     * significant bits first. The text is framed by "@!#" and "#!@". A password
     * adds SHA-256(password) with AES-256-ECB/PKCS#5, stored as base64 with
     * Android's 76-column wrapping; the app's 512-pixel blocks change only how
     * the pixels are read, not their order.
     */
    var MOBISTEGO_START = [0x40, 0x21, 0x23];
    var MOBISTEGO_END = [0x23, 0x21, 0x40];

    function mobiStegoBase64Decode(text) {
        var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        var bits = "";
        var padding = 0;
        for (var i = 0; i < text.length; i++) {
            var c = text.charAt(i);
            if (c === "\r" || c === "\n" || c === " " || c === "\t") continue;
            if (c === "=") { padding++; continue; }
            if (padding) fail("MobiStego's encrypted message has data after its base64 padding.");
            var at = alphabet.indexOf(c);
            if (at < 0) fail("MobiStego's encrypted message is not valid base64.");
            bits += at.toString(2).padStart(6, "0");
        }
        if (padding > 2) fail("MobiStego's encrypted message has too much base64 padding.");
        var usable = bits.length - (bits.length % 8);
        var out = new Uint8Array(usable / 8);
        for (var b = 0; b < usable; b += 8) out[b / 8] = parseInt(bits.slice(b, b + 8), 2);
        return out;
    }

    async function mobiStegoExtract(input, passwordArg) {
        var image = lsbImageRgba(await decodeImage(toBytes(input), {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none"
        }));
        var data = image.data;
        var bytes = [];
        var acc = 0;
        var count = 0;
        var ended = false;
        for (var p = 0; p < data.length && !ended; p += 4) {
            for (var c = 0; c < 3; c++) {
                acc = (acc << 2) | (data[p + c] & 3);
                count += 2;
                if (count === 8) {
                    bytes.push(acc);
                    acc = 0;
                    count = 0;
                    var n = bytes.length;
                    if (n >= 3 && bytes[n - 3] === MOBISTEGO_END[0] &&
                        bytes[n - 2] === MOBISTEGO_END[1] && bytes[n - 1] === MOBISTEGO_END[2]) {
                        ended = true;
                    }
                }
            }
        }
        if (!ended) {
            fail("No MobiStego message was found (the #!@ marker is missing). Use the PNG MobiStego saved, not its JPEG copy or a re-saved image.");
        }
        if (bytes.length < 6 || bytes[0] !== MOBISTEGO_START[0] ||
            bytes[1] !== MOBISTEGO_START[1] || bytes[2] !== MOBISTEGO_START[2]) {
            fail("This image has MobiStego's bit layout but not its @!# marker.");
        }

        var text = utf8Decode(new Uint8Array(bytes.slice(3, bytes.length - 3)));
        var password = passwordArg == null ? "" : String(passwordArg);
        if (!password) return text;

        var ciphertext = mobiStegoBase64Decode(text);
        if (!ciphertext.length || ciphertext.length % 16) {
            fail("MobiStego's encrypted message is not a whole number of AES blocks.");
        }
        var key = await sha256(utf8Encode(password));
        var roundKeys = aesExpandKey(key);
        var plain = new Uint8Array(ciphertext.length);
        for (var offset = 0; offset < ciphertext.length; offset += 16) {
            plain.set(aesDecryptBlock(ciphertext.subarray(offset, offset + 16), roundKeys), offset);
        }
        var pad = plain[plain.length - 1];
        var valid = pad >= 1 && pad <= 16 && pad <= plain.length;
        for (var k = 0; valid && k < pad; k++) {
            if (plain[plain.length - 1 - k] !== pad) valid = false;
        }
        if (!valid) fail("Could not decrypt the MobiStego message. Check the password, or leave it empty for a carrier that has none.");
        return utf8Decode(plain.subarray(0, plain.length - pad));
    }

    /* ------------------------------------------------------- HIDE IN PICTURE
     * Hide In Picture 2.1 (Davi Tassinari de Figueiredo) stores a whole file
     * in an 8/24-bit BMP or a GIF. The first 8 bytes of the carrier are a
     * clear salt, then an 8-byte IV. Payload bits are scattered over the
     * picture bytes by an RC4-driven unique-position walk: the key is a
     * SHA-1 chain of 0x00 || password for the salt, then salt || password for
     * everything after it, and the walk reuses each picture byte for one bit
     * per pass, low bit first. The encrypted stream is CFB with Blowfish
     * (32-byte SHA-1-expanded key, 8-byte blocks) or Rijndael/AES-256
     * (16-byte blocks), and carries "HP" + version 20 + a flags byte, the
     * uncompressed size, compression method (always 0 in 2.1), a length and
     * the stored file name, a two-byte extra-field length, the file, and an
     * optional little-endian CRC-32. An 8-bit picture contributes the rank of
     * each palette colour in HIP's descending B,G,R order, colours included,
     * with duplicate colours sharing a rank; a 24-bit picture contributes its
     * B,G,R bytes. A transparent colour is skipped entirely; GIFs load theirs
     * from the Graphic Control Extension. The CFB stream is read in the same
     * chunk sizes the vendor uses.
     */
    var HIP_BIT_POS = 0x10000;
    var HIP_MAX_SAMPLES = 64 * 1000 * 1000;
    var HIP_ID = [0x48, 0x50, 20];

    function hipShaChain(key, length, leadZero) {
        var base = leadZero ? [0].concat(key) : key.slice();
        var out = [];
        while (out.length < length) {
            out = out.concat(Array.from(f5Sha1(Uint8Array.from(base.concat(out)))));
        }
        return out.slice(0, length);
    }

    function hipRc4State(key) {
        var state = new Uint8Array(256);
        for (var i = 0; i < 256; i++) state[i] = i;
        var j = 0;
        for (i = 0; i < 256; i++) {
            j = (j + state[i] + key[i % key.length]) & 0xff;
            var temp = state[i];
            state[i] = state[j];
            state[j] = temp;
        }
        return {state: state, a: 0, b: 0};
    }

    function hipRc4Byte(rc4) {
        rc4.a = (rc4.a + 1) & 0xff;
        rc4.b = (rc4.b + rc4.state[rc4.a]) & 0xff;
        var temp = rc4.state[rc4.a];
        rc4.state[rc4.a] = rc4.state[rc4.b];
        rc4.state[rc4.b] = temp;
        return rc4.state[(rc4.state[rc4.a] + rc4.state[rc4.b]) & 0xff];
    }

    function hipRandom(key, max) {
        var rc4 = hipRc4State(key);
        var numbers = [];
        var used = 0;
        function generate() {
            numbers = [];
            for (var i = 0; i < 1024; i++) {
                var value = 0;
                for (var k = 0; k < 4; k++) value |= hipRc4Byte(rc4) << (8 * k);
                numbers.push(((value >>> 0) % max) + 1);
            }
            used = 0;
        }
        generate();
        used = 256;
        return function () {
            if (used >= 1024) generate();
            return numbers[used++];
        };
    }

    function hipScatter(samples, password) {
        var data = samples;
        var dataLength = data.length;
        var bitsLeft = 0;
        var tableSize = 0;
        var table1 = [];
        var table2 = [];
        var currentBit = HIP_BIT_POS;
        var bitValue = 1;
        var random = hipRandom(hipShaChain(password, 256, true), dataLength);

        function initPositions() {
            bitsLeft = dataLength;
            tableSize = Math.ceil(Math.pow(dataLength, 1 / 3) / 2);
            if (tableSize < 1) tableSize = 1;
            var count1 = Math.ceil(dataLength / tableSize);
            table1 = new Array(count1);
            for (var i = 0; i < count1; i++) table1[i] = tableSize;
            var remainder1 = dataLength % tableSize;
            if (remainder1) table1[count1 - 1] = remainder1;
            var count2 = Math.ceil(table1.length / tableSize);
            table2 = new Array(count2);
            for (i = 0; i < count2; i++) table2[i] = tableSize * tableSize;
            var remainder2 = dataLength % (tableSize * tableSize);
            if (remainder2) table2[count2 - 1] = remainder2;
        }

        function findUnused() {
            var at = random();
            if (data[at - 1] < currentBit) return at;
            at++;
            if (at > dataLength) at = 1;
            if (data[at - 1] < currentBit) return at;
            at++;
            if (at > dataLength) at = 1;

            var t1 = Math.floor((at - 1) / tableSize) + 1;
            if (table1[t1 - 1] !== 0) {
                var end = t1 === table1.length ? dataLength : t1 * tableSize;
                for (var pos = at; pos <= end; pos++) {
                    if (data[pos - 1] < currentBit) return pos;
                }
            }
            t1++;
            if (t1 > table1.length) t1 = 1;
            var t2 = Math.floor((t1 - 1) / tableSize) + 1;
            if (table2[t2 - 1] !== 0) {
                var end1 = t2 === table2.length ? table1.length : t2 * tableSize;
                for (var pos1 = t1; pos1 <= end1; pos1++) {
                    if (table1[pos1 - 1] !== 0) {
                        var start = (pos1 - 1) * tableSize + 1;
                        var end2 = pos1 === table1.length ? dataLength : pos1 * tableSize;
                        for (pos = start; pos <= end2; pos++) {
                            if (data[pos - 1] < currentBit) return pos;
                        }
                        fail("The Hide In Picture carrier ended before the hidden data did; the password or carrier is wrong.");
                    }
                }
            }
            for (;;) {
                t2++;
                if (t2 > table2.length) t2 = 1;
                if (table2[t2 - 1] !== 0) {
                    var start1 = (t2 - 1) * tableSize + 1;
                    var end3 = t2 === table2.length ? table1.length : t2 * tableSize;
                    for (pos1 = start1; pos1 <= end3; pos1++) {
                        if (table1[pos1 - 1] !== 0) {
                            start = (pos1 - 1) * tableSize + 1;
                            end2 = pos1 === table1.length ? dataLength : pos1 * tableSize;
                            for (pos = start; pos <= end2; pos++) {
                                if (data[pos - 1] < currentBit) return pos;
                            }
                            fail("The Hide In Picture carrier ended before the hidden data did; the password or carrier is wrong.");
                        }
                    }
                }
            }
        }

        function nextPosition() {
            if (bitsLeft === 0) {
                currentBit += HIP_BIT_POS;
                bitValue *= 2;
                initPositions();
            }
            var pos = findUnused();
            var t1 = Math.floor((pos - 1) / tableSize) + 1;
            table1[t1 - 1]--;
            var t2 = Math.floor((t1 - 1) / tableSize) + 1;
            table2[t2 - 1]--;
            bitsLeft--;
            return pos;
        }

        initPositions();
        return {
            setKey: function (next) {
                random = hipRandom(hipShaChain(next, 256, true), dataLength);
            },
            readByte: function () {
                var value = 0;
                for (var bit = 0; bit < 8; bit++) {
                    var pos = nextPosition();
                    if (data[pos - 1] & bitValue) value |= 1 << bit;
                    data[pos - 1] += HIP_BIT_POS;
                }
                return value;
            },
            // The hide direction walks the same positions and sets the payload bit instead
            // of reading it, then marks the sample used the same way.
            writeByte: function (value) {
                for (var bit = 0; bit < 8; bit++) {
                    var pos = nextPosition();
                    if (value & (1 << bit)) data[pos - 1] |= bitValue;
                    else data[pos - 1] &= ~bitValue;
                    data[pos - 1] += HIP_BIT_POS;
                }
            }
        };
    }

    function hipCompareRgb(a, b) {
        for (var i = 0; i < 3; i++) {
            if (a[i] !== b[i]) return a[i] - b[i];
        }
        return 0;
    }

    // HIP's sort_pal: pick the highest remaining B,G,R colour each time and
    // put identical colours in the same rank. The rank is what the carrier's
    // pixels carry, not the palette index.
    function hipPaletteRanks(palette, transparent) {
        var work = [];
        for (var i = 0; i < palette.length; i++) work.push(palette[i] ? palette[i].slice() : null);
        if (transparent >= 0 && transparent < work.length) work[transparent] = null;
        var groups = [];
        var last = null;
        for (;;) {
            var best = -1;
            var current = [-1, -1, -1];
            for (i = 0; i < work.length; i++) {
                if (work[i] && hipCompareRgb(work[i], current) > 0) {
                    current = work[i];
                    best = i;
                }
            }
            if (best < 0) break;
            if (last && hipCompareRgb(current, last) === 0) groups[groups.length - 1].push(best);
            else groups.push([best]);
            last = current;
            work[best] = null;
        }
        var inverse = new Array(palette.length);
        for (i = 0; i < inverse.length; i++) inverse[i] = -1;
        for (i = 0; i < groups.length; i++) {
            for (var k = 0; k < groups[i].length; k++) inverse[groups[i][k]] = i;
        }
        return {groups: groups, inverse: inverse};
    }

    function hipHex(value, label) {
        var text = value == null ? "" : String(value).trim().replace(/^#/, "");
        if (!/^[0-9a-fA-F]+$/.test(text)) {
            fail("The " + label + " must be hex: two digits for a palette index or six for RRGGBB.");
        }
        return text;
    }

    function hipTransparent(value, palette, bits, fallback) {
        var text = value == null ? "" : String(value).trim();
        if (!text || /^(auto|none|no)$/i.test(text)) return fallback;
        text = hipHex(text, "Transparent colour");
        if (text.length === 2) {
            if (bits !== 8) {
                fail("A two-digit transparent colour is a palette index and only applies to 8-bit pictures; use RRGGBB for a 24-bit BMP.");
            }
            var index = parseInt(text, 16);
            if (index >= palette.length) fail("The transparent palette index is not in this picture's palette.");
            return index;
        }
        if (text.length !== 6) {
            fail("The Transparent colour must be two hex digits (palette index) or six hex digits (RRGGBB), or empty for none.");
        }
        var rgb = [parseInt(text.slice(4, 6), 16), parseInt(text.slice(2, 4), 16), parseInt(text.slice(0, 2), 16)];
        if (bits === 24) return rgb;
        for (var i = 0; i < palette.length; i++) {
            if (hipCompareRgb(palette[i], rgb) === 0) return i;
        }
        fail("That transparent colour is not in this picture's palette.");
    }

    function hipBmpCarrier(bytes, transparentArg) {
        if (bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            fail("The input does not start with BM, so it is not a BMP carrier.");
        }
        var dataOffset = readLE32(bytes, 10);
        var headerSize = readLE32(bytes, 14);
        var width, height, bits, paletteAt, entrySize, colors;
        if (headerSize === 12) {
            width = readLE16(bytes, 18);
            height = readLE16(bytes, 20);
            bits = readLE16(bytes, 24);
            paletteAt = 26;
            entrySize = 3;
            colors = 256;
        } else if (headerSize === 40) {
            width = readLE32(bytes, 18) | 0;
            height = readLE32(bytes, 22) | 0;
            bits = readLE16(bytes, 28);
            if (readLE16(bytes, 26) !== 1) fail("This BMP does not declare a single colour plane.");
            if (readLE32(bytes, 30) !== 0) fail("This BMP is compressed; Hide In Picture only writes uncompressed bitmaps.");
            paletteAt = 14 + headerSize;
            entrySize = 4;
            colors = readLE32(bytes, 46) || 256;
        } else {
            fail("This BMP uses an unknown header size (" + headerSize + ").");
        }
        if (headerSize === 12 && readLE16(bytes, 22) !== 1) fail("This BMP does not declare a single colour plane.");
        if (width <= 0 || height <= 0) {
            fail("This BMP is empty or top-down; Hide In Picture writes ordinary bottom-up bitmaps with positive dimensions.");
        }
        if (bits !== 8 && bits !== 24) {
            fail("Hide In Picture BMP carriers are 8- or 24-bit; this one uses " + bits + "-bit pixels.");
        }
        if (width * height > HIP_MAX_SAMPLES) fail("This BMP has more than 64 million pixels; it is too large for this page.");

        var palette = null;
        if (bits === 8) {
            if (colors > 256 || colors < 1) fail("This BMP's palette size is invalid.");
            if (paletteAt + colors * entrySize > bytes.length) fail("This BMP's palette is truncated.");
            palette = [];
            for (var i = 0; i < colors; i++) {
                var at = paletteAt + i * entrySize;
                palette.push([bytes[at], bytes[at + 1], bytes[at + 2]]);
            }
        }
        var transparent = palette ? hipTransparent(transparentArg, palette, bits, -1)
            : hipTransparent(transparentArg, [], bits, -1);
        var rowBytes = width * (bits / 8);
        var stride = (rowBytes + 3) & ~3;
        if (dataOffset + stride * height > bytes.length) fail("This BMP's pixel data is truncated.");

        var samples = [];
        var ranks = null;
        if (bits === 8) ranks = hipPaletteRanks(palette, transparent);
        var pixelAt, x, y, row;
        for (y = height - 1; y >= 0; y--) {
            row = dataOffset + y * stride;
            if (bits === 24) {
                for (x = 0; x < width; x++) {
                    pixelAt = row + x * 3;
                    if (Array.isArray(transparent) && hipCompareRgb([bytes[pixelAt], bytes[pixelAt + 1], bytes[pixelAt + 2]], transparent) === 0) continue;
                    samples.push(bytes[pixelAt], bytes[pixelAt + 1], bytes[pixelAt + 2]);
                }
            } else {
                for (x = 0; x < width; x++) {
                    var index = bytes[row + x];
                    if (index === transparent) continue;
                    if (ranks.inverse[index] < 0) fail("This BMP uses a palette entry that Hide In Picture could not have written.");
                    samples.push(ranks.inverse[index]);
                }
            }
        }
        return samples;
    }

    function hipLzw(data, minimumCode, expected) {
        if (minimumCode < 2 || minimumCode > 8) fail("This GIF uses an invalid LZW code size.");
        var clear = 1 << minimumCode;
        var end = clear + 1;
        var bits = minimumCode + 1;
        var dictionary = [];
        function reset() {
            dictionary = [];
            for (var i = 0; i < clear; i++) dictionary.push([i]);
            dictionary.push([]);
            dictionary.push([]);
            bits = minimumCode + 1;
        }
        reset();
        var at = 0, buffer = 0, available = 0, old = null;
        var out = [];
        while (out.length < expected) {
            while (available < bits) {
                if (at >= data.length) fail("This GIF's LZW stream ends before all pixels are decoded.");
                buffer |= data[at++] << available;
                available += 8;
            }
            var code = buffer & ((1 << bits) - 1);
            buffer >>>= bits;
            available -= bits;
            if (code === clear) {
                reset();
                old = null;
                continue;
            }
            if (code === end) break;
            var entry;
            if (code < dictionary.length) entry = dictionary[code];
            else if (code === dictionary.length && old) entry = old.concat(old[0]);
            else fail("This GIF has an invalid LZW code.");
            for (var i = 0; i < entry.length; i++) out.push(entry[i]);
            if (old) dictionary.push(old.concat(entry[0]));
            old = entry;
            if (dictionary.length === (1 << bits) && bits < 12) bits++;
        }
        if (out.length < expected) fail("This GIF's LZW stream decodes to fewer pixels than its image declares.");
        return out;
    }

    function hipGifCarrier(bytes, transparentArg) {
        if (bytes.length < 13 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) {
            fail("The input does not start with GIF, so it is not a GIF carrier.");
        }
        var at = 13;
        var palette = null;
        var packed = bytes[10];
        if (packed & 0x80) {
            var colors = 2 << (packed & 0x07);
            if (13 + colors * 3 > bytes.length) fail("This GIF's global colour table is truncated.");
            palette = [];
            for (var i = 0; i < colors; i++) {
                var colorAt = 13 + i * 3;
                palette.push([bytes[colorAt], bytes[colorAt + 1], bytes[colorAt + 2]]);
            }
            at = 13 + colors * 3;
        }
        var transparent = -1;
        var width = 0, height = 0, interlaced = false;
        for (;;) {
            if (at >= bytes.length) fail("This GIF ends before its image block.");
            var type = bytes[at++];
            if (type === 0x21) {
                var label = bytes[at++];
                if (label === 0xf9) {
                    var size = bytes[at++];
                    if (size !== 4) fail("This GIF has a malformed graphic control extension.");
                    var flags = bytes[at++];
                    at += 2;
                    var index = bytes[at++];
                    if (flags & 1) transparent = index;
                    if (bytes[at++] !== 0) fail("This GIF has a malformed graphic control extension.");
                } else {
                    while (bytes[at] !== 0) at += bytes[at] + 1;
                    at++;
                }
            } else if (type === 0x2c) {
                at += 4;
                width = readLE16(bytes, at); at += 2;
                height = readLE16(bytes, at); at += 2;
                var imageFlags = bytes[at++];
                interlaced = Boolean(imageFlags & 0x40);
                if (imageFlags & 0x80) {
                    var localColors = 2 << (imageFlags & 0x07);
                    if (at + localColors * 3 > bytes.length) fail("This GIF's local colour table is truncated.");
                    palette = [];
                    for (i = 0; i < localColors; i++) {
                        colorAt = at + i * 3;
                        palette.push([bytes[colorAt], bytes[colorAt + 1], bytes[colorAt + 2]]);
                    }
                    at += localColors * 3;
                }
                break;
            } else if (type === 0x3b) {
                fail("This GIF has no image block.");
            } else {
                fail("This GIF uses an unknown block type before its image.");
            }
        }
        if (!palette) fail("This GIF has no colour table.");
        if (!width || !height) fail("This GIF's image has no pixels.");
        if (width * height > HIP_MAX_SAMPLES) fail("This GIF has more than 64 million pixels; it is too large for this page.");
        var minimumCode = bytes[at++];
        var compressed = [];
        while (bytes[at] !== 0) {
            var blockSize = bytes[at++];
            if (at + blockSize > bytes.length) fail("This GIF's image data is truncated.");
            for (i = 0; i < blockSize; i++) compressed.push(bytes[at++]);
        }
        var pixels = hipLzw(compressed, minimumCode, width * height);
        if (interlaced) {
            var ordered = new Array(width * height);
            var starts = [0, 4, 2, 1];
            var steps = [8, 8, 4, 2];
            var sequence = 0;
            for (var step = 0; step < 4; step++) {
                for (var y = starts[step]; y < height; y += steps[step]) {
                    for (var x = 0; x < width; x++) ordered[y * width + x] = pixels[sequence++];
                }
            }
            pixels = ordered;
        }
        transparent = hipTransparent(transparentArg, palette, 8, transparent);
        var ranks = hipPaletteRanks(palette, transparent);
        var samples = [];
        for (i = 0; i < pixels.length; i++) {
            index = pixels[i];
            if (index === transparent) continue;
            if (ranks.inverse[index] < 0) fail("This GIF uses a palette entry that Hide In Picture could not have written.");
            samples.push(ranks.inverse[index]);
        }
        return samples;
    }

    function hipCrc32(bytes) {
        var crc = 0xffffffff;
        for (var i = 0; i < bytes.length; i++) {
            crc ^= bytes[i];
            for (var bit = 0; bit < 8; bit++) {
                crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
            }
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    function hipCipher(name, key) {
        if (name === "Blowfish") {
            var blowfish = bfExpandKey(Uint8Array.from(key));
            return {
                blockSize: 8,
                encrypt: function (block) {
                    var out = Uint8Array.from(block);
                    bfEncryptBytes(out, blowfish);
                    return out;
                }
            };
        }
        if (name === "Rijndael") {
            var rounds = aesExpandKey(Uint8Array.from(key));
            return {
                blockSize: 16,
                encrypt: function (block) {
                    return aesEncryptBlock(block, rounds);
                }
            };
        }
        fail("Choose Auto, Blowfish or Rijndael for the Hide In Picture cipher.");
    }

    // A byte-for-byte port of HIP's CFB decrypt_data, including its tail
    // behaviour, so chunk boundaries produce the same stream the vendor reads.
    function hipStream(cipher, iv) {
        var blockSize = cipher.blockSize;
        var vector = Array.from(cipher.encrypt(blockSize === 16 ? iv.concat(iv) : iv));
        var used = 0;
        return function (data) {
            var out = new Uint8Array(data.length);
            var i;
            if (used === blockSize) {
                vector = Array.from(cipher.encrypt(vector));
                used = 0;
            }
            if (used + data.length <= blockSize) {
                for (i = 0; i < data.length; i++) {
                    out[i] = data[i] ^ vector[used + i];
                    vector[used + i] = data[i];
                }
                used += data.length;
                return out;
            }
            var taken = blockSize - used;
            for (i = 0; i < taken; i++) {
                out[i] = data[i] ^ vector[used + i];
                vector[used + i] = data[i];
            }
            vector = Array.from(cipher.encrypt(vector));
            used = 0;
            var encBytes = taken;
            while (encBytes + blockSize <= data.length) {
                for (i = 0; i < blockSize; i++) {
                    out[encBytes + i] = data[encBytes + i] ^ vector[i];
                    vector[i] = data[encBytes + i];
                }
                vector = Array.from(cipher.encrypt(vector));
                encBytes += blockSize;
            }
            var tail = data.length - encBytes;
            for (i = 0; i < tail; i++) {
                out[encBytes + i] = data[encBytes + i] ^ vector[i];
                vector[i] = data[encBytes + i];
            }
            used = tail;
            return out;
        };
    }

    // CFB encryption: the same keystream schedule as hipStream, but the vector takes the
    // ciphertext byte the way HIP's own encrypt_data does.
    function hipEncryptStream(cipher, iv) {
        var blockSize = cipher.blockSize;
        var vector = Array.from(cipher.encrypt(blockSize === 16 ? iv.concat(iv) : iv));
        var used = 0;
        return function (data) {
            var out = new Uint8Array(data.length);
            var i;
            if (used === blockSize) {
                vector = Array.from(cipher.encrypt(vector));
                used = 0;
            }
            if (used + data.length <= blockSize) {
                for (i = 0; i < data.length; i++) {
                    out[i] = data[i] ^ vector[used + i];
                    vector[used + i] = out[i];
                }
                used += data.length;
                return out;
            }
            var taken = blockSize - used;
            for (i = 0; i < taken; i++) {
                out[i] = data[i] ^ vector[used + i];
                vector[used + i] = out[i];
            }
            vector = Array.from(cipher.encrypt(vector));
            used = 0;
            var encBytes = taken;
            while (encBytes + blockSize <= data.length) {
                for (i = 0; i < blockSize; i++) {
                    out[encBytes + i] = data[encBytes + i] ^ vector[i];
                    vector[i] = out[encBytes + i];
                }
                vector = Array.from(cipher.encrypt(vector));
                encBytes += blockSize;
            }
            var tail = data.length - encBytes;
            for (i = 0; i < tail; i++) {
                out[encBytes + i] = data[encBytes + i] ^ vector[i];
                vector[i] = out[encBytes + i];
            }
            used = tail;
            return out;
        };
    }

    function hideInPictureExtract(input, passwordArg, cipherArg, transparentArg) {
        var bytes = toBytes(input);
        var password = Array.from(utf8Encode(passwordArg == null ? "" : String(passwordArg)));
        var samples;
        if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
            samples = hipBmpCarrier(bytes, transparentArg);
        } else if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
            samples = hipGifCarrier(bytes, transparentArg);
        } else {
            fail("Hide In Picture carriers are BMP or GIF pictures; this input is neither.");
        }
        if (!samples.length) fail("This picture has no pixels left after its transparent colour, so it cannot hold a Hide In Picture payload.");

        var reader = hipScatter(samples, password);
        var salt = [];
        for (var i = 0; i < 8; i++) salt.push(reader.readByte());
        var key = salt.concat(password);
        reader.setKey(key);
        var iv = [];
        for (i = 0; i < 8; i++) iv.push(reader.readByte());
        var encryptedId = new Uint8Array(3);
        for (i = 0; i < 3; i++) encryptedId[i] = reader.readByte();

        var cipherName = cipherArg == null ? "Auto" : String(cipherArg);
        var expanded = hipShaChain(key, 32, false);
        var chosen = null;
        var names = cipherName === "Auto" ? ["Blowfish", "Rijndael"] : [cipherName];
        for (i = 0; i < names.length; i++) {
            var candidate = hipCipher(names[i], expanded);
            var probe = hipStream(candidate, iv)(encryptedId);
            if (probe[0] === HIP_ID[0] && probe[1] === HIP_ID[1] && probe[2] === HIP_ID[2]) {
                chosen = candidate;
                break;
            }
        }
        if (!chosen) {
            if (cipherName === "Auto") {
                fail("No Hide In Picture header was found. Check the password; a carrier hidden with a different password normally fails here. Use the BMP or GIF HIP saved, not a re-saved or converted copy.");
            }
            fail("No Hide In Picture header was found with the " + cipherName + " cipher. Check the password and cipher setting.");
        }

        var stream = hipStream(chosen, iv);
        var id = stream(encryptedId);
        if (id[0] !== HIP_ID[0] || id[1] !== HIP_ID[1] || id[2] !== HIP_ID[2]) {
            fail("The Hide In Picture header did not decrypt consistently. Check the password and cipher.");
        }
        function readCipher(count) {
            var data = new Uint8Array(count);
            for (var n = 0; n < count; n++) data[n] = reader.readByte();
            return stream(data);
        }

        var flags = readCipher(1)[0];
        if (flags & 0xfe) fail("This Hide In Picture header sets reserved flags, so it is not a HIP 2.1 file this decoder supports.");
        var sizeBytes = readCipher(4);
        var size = sizeBytes[0] + sizeBytes[1] * 0x100 + sizeBytes[2] * 0x10000 + sizeBytes[3] * 0x1000000;
        var compression = readCipher(1)[0];
        if (compression !== 0) {
            fail("This Hide In Picture file uses compression method " + compression + "; HIP 2.1 only writes uncompressed files.");
        }
        var nameLength = readCipher(1)[0];
        var nameBytes = readCipher(nameLength);
        var extraLengthBytes = readCipher(2);
        var extraLength = extraLengthBytes[0] + extraLengthBytes[1] * 0x100;
        readCipher(extraLength);
        if (size > MAX_OUTPUT) fail("The Hide In Picture payload is larger than this page will decode.");
        if (size > samples.length * 8) {
            fail("The Hide In Picture header asks for " + size + " bytes, more than this carrier can hold; the password or carrier is wrong.");
        }

        var payload = new Uint8Array(size);
        var done = 0;
        while (done < size) {
            var chunk = Math.min(4096, size - done);
            payload.set(readCipher(chunk), done);
            done += chunk;
        }
        if (flags & 1) {
            var crcBytes = readCipher(4);
            var stored = crcBytes[0] + crcBytes[1] * 0x100 + crcBytes[2] * 0x10000 + crcBytes[3] * 0x1000000;
            if (hipCrc32(payload) !== (stored >>> 0)) {
                fail("Hide In Picture's CRC-32 check failed, so the hidden file is corrupt or the carrier was modified.");
            }
        }
        return toNamedFile(payload, utf8Decode(nameBytes), "hip.payload.bin");
    }

    // QuickStego 1.2 (Cybernescence) hides text in a 24-bit uncompressed BMP. Each character
    // is stored in the least-significant bit of the R, G and B bytes of three pixels, walked
    // down each column from the top-left: pixel 1 carries bits 7,6,5, pixel 2 bits 4,3,2 and
    // pixel 3 only R,G for bits 1,0. The stream is "QCE_S message" + text + "end message".
    function quickStegoExtract(input) {
        var bytes = toBytes(input);
        if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            fail("QuickStego Extract reads the 24-bit BMP QuickStego saved; this input is not a BMP file.");
        }
        var pixelOffset = readLE32(bytes, 10);
        var dibSize = readLE32(bytes, 14);
        var width = readLE32(bytes, 18);
        var heightRaw = readLE32(bytes, 22);
        var planes = readLE16(bytes, 26);
        var bpp = readLE16(bytes, 28);
        var compression = readLE32(bytes, 30);
        if (dibSize < 40 || planes !== 1 || bpp !== 24 || compression !== 0) {
            fail("QuickStego writes 24-bit uncompressed BMP carriers only; this BMP has another pixel format.");
        }
        if (heightRaw <= 0) {
            fail("QuickStego carriers are bottom-up 24-bit BMPs; this image is top-down or has no height.");
        }
        var widthValue = width | 0, height = heightRaw | 0;
        if (widthValue <= 0) fail("This BMP has no width, so it cannot hold a QuickStego message.");
        var stride = (widthValue * 3 + 3) & ~3;
        if (pixelOffset + stride * height > bytes.length) {
            fail("This BMP's pixel data is truncated; use the original file QuickStego saved.");
        }
        var totalPixels = widthValue * height;
        var capacity = Math.floor(totalPixels / 3);
        var chars = [];
        var pixel = 0;
        var endAt = -1;
        function charAt(col, row) {
            var at = pixelOffset + (height - 1 - row) * stride + col * 3;
            return [bytes[at + 2], bytes[at + 1], bytes[at]];
        }
        for (var n = 0; n < capacity; n++) {
            var x = Math.floor(pixel / height), y = pixel % height;
            var p1 = charAt(x, y); pixel++;
            x = Math.floor(pixel / height); y = pixel % height;
            var p2 = charAt(x, y); pixel++;
            x = Math.floor(pixel / height); y = pixel % height;
            var p3 = charAt(x, y); pixel++;
            var value = ((p1[0] & 1) << 7) | ((p1[1] & 1) << 6) | ((p1[2] & 1) << 5) |
                ((p2[0] & 1) << 4) | ((p2[1] & 1) << 3) | ((p2[2] & 1) << 2) |
                ((p3[0] & 1) << 1) | (p3[1] & 1);
            chars.push(value);
            if (chars.length >= 24 && chars.length % 8 === 0) {
                var check = "";
                for (var k = Math.max(0, chars.length - 32); k < chars.length; k++) check += String.fromCharCode(chars[k]);
                var pos = check.indexOf("end message");
                if (pos >= 0) {
                    endAt = Math.max(0, chars.length - 32) + pos;
                    break;
                }
            }
        }
        var header = "QCE_S message";
        if (chars.length < header.length) {
            fail("This BMP is too small to contain a QuickStego message.");
        }
        var startText = "";
        for (var h = 0; h < header.length; h++) startText += String.fromCharCode(chars[h]);
        if (startText !== header) {
            fail("This image does not contain a QuickStego message (missing the QCE_S header). Use the 24-bit BMP QuickStego saved, not a re-saved or converted copy.");
        }
        if (endAt < 0) {
            fail("QuickStego's end marker was not found; the message is missing or the carrier was damaged.");
        }
        var text = "";
        for (var t = header.length; t < endAt; t++) text += String.fromCharCode(chars[t]);
        return text;
    }

    return {
        toBytes: toBytes,
        toNamedFile: toNamedFile,
        // The hide direction decodes a cover image the same way the extractors do, and
        // hashes a password the same way too.
        decodeImage: decodeImage,
        sha256: sha256,
        pbkdf2Sha1: pbkdf2Sha1,
        // The hide helpers for Hide In Picture and DIIT, which walk the same carriers
        // the extractors read.
        silentEyeReadBmp: silentEyeReadBmp,
        silentEyeImageFromRgba: silentEyeImageFromRgba,
        hipBmpCarrier: hipBmpCarrier,
        hipScatter: hipScatter,
        hipShaChain: hipShaChain,
        hipCipher: hipCipher,
        hipStream: hipStream,
        hipEncryptStream: hipEncryptStream,
        hipCrc32: hipCrc32,
        diitPng: diitPng,
        diitPasswordSeed: diitPasswordSeed,
        diitFilter: diitFilter,
        diitPixels: diitPixels,
        diitComparePixels: diitComparePixels,
        diitShotKey: diitShotKey,
        diitSequentialShots: diitSequentialShots,
        diitRandomShots: diitRandomShots,
        diitFilterShots: diitFilterShots,
        diitDynamicFilterShots: diitDynamicFilterShots,
        diitBattleShips: diitBattleShips,
        diitDynamicBattleShips: diitDynamicBattleShips,
        diitBattleShots: diitBattleShots,
        isPngInput: isPng,
        isZipInput: isZipInput,
        readZipEntries: readZipEntries,
        extractStegX: stegxExtract,
        stegxReadSignature: stegxReadSignature,
        stegxBuildSignature: stegxBuildSignature,
        stegxEncodePayload: stegxEncodePayload,
        stegxEncodeMetadata: stegxEncodeMetadata,
        stegxBmpInfo: stegxBmpInfo,
        stegxPngInfo: stegxPngInfo,
        stegxWavInfo: stegxWavInfo,
        stegxAviInfo: stegxAviInfo,
        stegxFlvInfo: stegxFlvInfo,
        stegxMp3Info: stegxMp3Info,
        stegxMetadataPayload: stegxMetadataPayload,
        stegxBmpLsbRandom: stegxBmpLsbRandom,
        stegxRandom: stegxRandom,
        stegxUnshuffle: stegxUnshuffle,
        extractHStego: hstegoExtract,
        md5: md5,
        desDecryptBlock: desDecryptBlock,
        desEncryptBlock: desEncryptBlock,
        desSubkeys: desSubkeys,
        pbeDecrypt: pbeDecrypt,
        javaRandom: javaRandom,
        passwordSeed: passwordSeed,
        openStegoFromRgba: openStegoFromRgba,
        jphideFromCoefficients: jphideFromCoefficients,
        jphideV05FromCoefficients: jphideV05FromCoefficients,
        jphideV05Pass: jphideV05Pass,
        jphideFromJpeg: jphideFromJpeg,
        jstegFromJpeg: jstegFromJpeg,
        jstegBitReader: jstegBitReader,
        jstegShellFromJpeg: jstegShellFromJpeg,
        jstegShellParse: jstegShellParse,
        jstegShellRc4: jstegShellRc4,
        f5Sha1: f5Sha1,
        f5Random: f5Random,
        f5Permutation: f5Permutation,
        f5Coefficients: f5Coefficients,
        f5FromCoefficients: f5FromCoefficients,
        f5FromJpeg: f5FromJpeg,
        jstegEncode: jstegEncode,
        outguessEncode: outguessEncode,
        snowDecryptor: snowDecryptor,
        snowEncryptor: snowEncryptor,
        steghideEncodeJpeg: steghideEncodeJpeg,
        steghideCarrierRefs: steghideCarrierRefs,
        steghideEmbedInto: steghideEmbedInto,
        jphideEncode: jphideEncode,
        jstegShellEncode: jstegShellEncode,
        f5Encode: f5Encode,
        snowExtract: snowExtract,
        extractGifshuffle: gifshuffleDecode,
        extractStegoLSB: stegolsbExtract,
        extractHide4PGP: hide4pgpExtract,
        extractDIIT: diitExtract,
        extractHideInPicture: hideInPictureExtract,
        wavStegParse: wavStegParse,
        wavStegFromWav: wavStegFromWav,
        snowIceKey: snowIceKey,
        snowIceEncryptBlock: snowIceEncryptBlock,
        lzo1xDecompress: lzo1xDecompress,
        bfExpandKey: bfExpandKey,
        bfEncryptBytes: bfEncryptBytes,
        bfDecryptBytes: bfDecryptBytes,
        bfDecryptNativeLE: bfDecryptNativeLE,
        extractOpenStego: openStegoExtract,
        extractJphide: jphideExtract,
        extractJsteg: jstegExtract,
        extractJstegShell: jstegShellExtract,
        extractF5: f5Extract,
        extractSteghide: steghideExtract,
        steghideFromJpeg: steghideFromJpeg,
        steghideFromCarrier: steghideFromCarrier,
        steghideJpegSamples: steghideJpegSamples,
        steghideBmpSamples: steghideBmpSamples,
        steghideWavSamples: steghideWavSamples,
        steghideAuSamples: steghideAuSamples,
        steghideSelector: steghideSelector,
        steghideKey: steghideKey,
        steghideCrc32: steghideCrc32,
        steghideRijndaelDecrypt: steghideRijndaelDecrypt,
        steghideTwofishDecrypt: steghideTwofishDecrypt,
        steghideTwofishSchedule: steghideTwofishSchedule,
        steghideBlowfishDecrypt: steghideBlowfishDecrypt,
        steghideCast128Decrypt: steghideCast128Decrypt,
        steghideDesDecrypt: steghideDesDecrypt,
        steghideTripleDesDecrypt: steghideTripleDesDecrypt,
        steghideRc2Decrypt: steghideRc2Decrypt,
        steghideArcfourDecrypt: steghideArcfourDecrypt,
        steghideCast256Decrypt: steghideCast256Decrypt,
        steghideGostDecrypt: steghideGostDecrypt,
        steghideLoki97Decrypt: steghideLoki97Decrypt,
        steghideSaferPlusDecrypt: steghideSaferPlusDecrypt,
        steghideSerpentDecrypt: steghideSerpentDecrypt,
        steghideXteaDecrypt: steghideXteaDecrypt,
        steghideWakeDecrypt: steghideWakeDecrypt,
        steghideEnigmaDecrypt: steghideEnigmaDecrypt,
        steghideThreewayDecrypt: steghideThreewayDecrypt,
        steghideSaferSk64Decrypt: steghideSaferSk64Decrypt,
        steghideSaferSk128Decrypt: steghideSaferSk128Decrypt,
        steghidePanamaDecrypt: steghidePanamaDecrypt,
        aesExpandKeySize: aesExpandKeySize,
        aesEncryptBlock: aesEncryptBlock,
        aesDecryptBlockRounds: aesDecryptBlockRounds,
        aesEncryptBlockRounds: aesEncryptBlockRounds,
        aesRijndaelCbcDecrypt: aesRijndaelCbcDecrypt,
        extractSilentEye: silentEyeExtract,
        silentEyeReadBmp: silentEyeReadBmp,
        silentEyeBmpFromBytes: silentEyeBmpFromBytes,
        silentEyeWavFromBytes: silentEyeWavFromBytes,
        silentEyeParseData: silentEyeParseData,
        silentEyeUncompress: silentEyeUncompress,
        silentEyeAesDecrypt: silentEyeAesDecrypt,
        silentEyeJpegStegoTable: silentEyeJpegStegoTable,
        silentEyeJpegFromRgba: silentEyeJpegFromRgba,
        revealPngPalette: revealPngPalette,
        extractWavSteg: wavstegExtract,
        extractHiddenWave: hiddenWaveExtract,
        extractStegano: extractStegano,
        extractWbStego: extractWbStego,
        extractStegCloak: extractStegCloak,
        stegcloakDetach: stegcloakDetach,
        stegcloakExpand: stegcloakExpand,
        stegcloakData: stegcloakData,
        stegcloakAesCtr: stegcloakAesCtr,
        lzutf8Decompress: lzutf8Decompress,
        pbkdf2Sha512: pbkdf2Sha512,
        hmacSha256: hmacSha256,
        steganoGenerator: steganoGenerator,
        extractLsbFamily: extractLsbFamily,
        extractDeepSound: deepsoundExtract,
        deepSoundParseWav: deepsoundParseWav,
        deepSoundParseCarrier: deepsoundParseCarrier,
        deepSoundFindHeader: deepsoundFindHeader,
        flacDecode: cfFlacDecode,
        apeDecode: cfApeDecode,
        extractStegpy: stegpyExtract,
        stegpyExtract: stegpyExtract,
        stegpyMessage: stegpyMessage,
        stegpyWriteBits: stegpyWriteBits,
        stegpyJpegRefs: stegpyJpegRefs,
        stegpyVideoParseMp4: stegpyVideoParseMp4,
        stegpyVideoLumaBits: stegpyVideoLumaBits,
        stegpyFromJpeg: stegpyFromJpeg,
        stegpyJpegValues: stegpyJpegValues,
        stegpyDecodeFixed: stegpyDecodeFixed,
        stegpyFernetOpen: stegpyFernetOpen,
        stegpyBase64UrlDecode: stegpyBase64UrlDecode,
        extractSnow: snowExtract,
        extractZwspSteg: extractZwspSteg,
        zwspStegMode: zwspStegMode,
        zwspStegDecode: zwspStegDecode,
        extractSteg: geezeeStegExtract,
        extractPdfStego: pdfStegoExtract,
        extractPdfHide: pdfHideExtract,
        pdfHideEncode: pdfHideEncode,
        pdfHidePythonRandom: pdfHidePythonRandom,
        extractStegoShare: stegoshareExtract,
        extractStegFS: stegfsExtract,
        stegfsParseSuperblock: stegfsParseSuperblock,
        stegfsNormalize: stegfsNormalize,
        sha512: sha512,
        outguessFromJpeg: outguessFromJpeg,
        aes256CbcDecrypt: aes256CbcDecrypt,
        aesExpandKey: aesExpandKey,
        aesDecryptBlock: aesDecryptBlock,
        stegoshareKey: stegoshareKey,
        stegoshareReadImage: stegoshareReadImage,
        stegoshareAssemble: stegoshareAssemble,
        stegosuiteSeed: stegosuiteSeed,
        stegosuitePasswordRandom: stegosuitePasswordRandom,
        stegosuiteBmpRgba: stegosuiteBmpRgba,
        stegosuiteHomogeneousPoints: stegosuiteHomogeneousPoints,
        stegosuitePointOrder: stegosuitePointOrder,
        stegosuiteReadBitstream: stegosuiteReadBitstream,
        stegosuiteSortColors: stegosuiteSortColors,
        stegosuiteCiede2000: stegosuiteCiede2000,
        stegosuiteGifColors: stegosuiteGifColors,
        stegosuiteGifShuffle: stegosuiteGifShuffle,
        stegosuiteF5Random: stegosuiteF5Random,
        stegosuiteF5Permutation: stegosuiteF5Permutation,
        stegosuiteF5FromCoefficients: stegosuiteF5FromCoefficients,
        stegosuiteF5FromJpeg: stegosuiteF5FromJpeg,
        stegosuiteDecodePayload: stegosuiteDecodePayload,
        extractStegoSuite: stegosuiteExtract,
        extractMobiStego: mobiStegoExtract,
        extractQuickStego: quickStegoExtract
    };
})();
