/* CipherFlow MP3Stego extraction ---------------------------------------------
 * MP3Stego 1.1.19 hides data while encoding MPEG-1 Layer III: the parity of
 * each granule/channel's side-info part2_3_length carries one bit, and a
 * SHA-1(password) generator chooses which of those bits to use. Extraction only
 * needs the frame headers and side info, not the Huffman data or the bit
 * reservoir, so this file does not contain an MP3 decoder.
 *
 * The selected bits are the compressed, encrypted payload: SHA-1(password)
 * supplies three DES keys at offsets 0, 6 and 12 of the digest's little-endian
 * word bytes, the cipher is 3DES-EDE in CBC mode with a zero IV, and the final
 * byte of the last block is the number of data bytes in that block. The
 * plaintext is a gzip stream. MP3Stego's 32-bit Windows build stores the
 * ciphertext length as a 4-byte little-endian size_t; that is the wire format
 * read here.
 */
var CF_MP3STEGO = (function () {
    "use strict";

    var BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
    var SAMPLE_RATES = [44100, 48000, 32000];
    var SIDE_INFO_MONO = 17;
    var SIDE_INFO_STEREO = 32;
    var MAX_CIPHERTEXT = 64 * 1024 * 1024;
    var MAX_OUTPUT = 64 * 1024 * 1024;

    function bad(message) {
        throw new Error("MP3Stego 1.1.19: " + message);
    }

    function readBE32(bytes, offset) {
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    }

    function readBits(bytes, bitPosition, count) {
        var value = 0;
        for (var i = 0; i < count; i++) {
            var at = bitPosition + i;
            value = value * 2 + ((bytes[at >>> 3] >>> (7 - (at & 7))) & 1);
        }
        return value;
    }

    /* MPEG-1 Layer III only: that is what MP3Stego 1.1.19's encoder writes.
     * The header is four bytes; a CRC follows it when the protection bit is 0. */
    function frameHeader(bytes, offset) {
        if (offset + 4 > bytes.length) return null;
        if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) return null;
        var versionBits = (bytes[offset + 1] >>> 3) & 3;
        var layerBits = (bytes[offset + 1] >>> 1) & 3;
        if (versionBits !== 3 || layerBits !== 1) return null;
        var bitrateIndex = (bytes[offset + 2] >>> 4) & 15;
        var rateIndex = (bytes[offset + 2] >>> 2) & 3;
        var padding = (bytes[offset + 2] >>> 1) & 1;
        if (bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return null;
        var bitrate = BITRATES[bitrateIndex];
        var sampleRate = SAMPLE_RATES[rateIndex];
        var frameLength = Math.floor(144000 * bitrate / sampleRate) + padding;
        var mono = ((bytes[offset + 3] >>> 6) & 3) === 3;
        var crc = (bytes[offset + 1] & 1) === 0;
        var sideInfoLength = mono ? SIDE_INFO_MONO : SIDE_INFO_STEREO;
        if (frameLength < 4 + (crc ? 2 : 0) + sideInfoLength) return null;
        return {
            frameLength: frameLength,
            mono: mono,
            channels: mono ? 1 : 2,
            crc: crc,
            sideInfoLength: sideInfoLength
        };
    }

    function skipId3(bytes) {
        if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
            return 0;
        }
        if (bytes[3] === 0xff || bytes[4] === 0xff ||
            (bytes[6] & 0x80) || (bytes[7] & 0x80) || (bytes[8] & 0x80) || (bytes[9] & 0x80)) {
            bad("the ID3v2 tag has an invalid size.");
        }
        var size = ((bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]) >>> 0;
        var end = 10 + size + ((bytes[5] & 0x10) ? 10 : 0);
        if (end > bytes.length) bad("the ID3v2 tag is truncated.");
        return end;
    }

    function findFirstFrame(bytes, start) {
        for (var at = start; at + 4 <= bytes.length; at++) {
            var header = frameHeader(bytes, at);
            if (!header) continue;
            var next = at + header.frameLength;
            if (next > bytes.length) continue;
            if (next + 4 <= bytes.length && !frameHeader(bytes, next)) continue;
            return at;
        }
        return -1;
    }

    /* Read the four part2_3_length fields in the decoder's granule/channel
     * order. MPEG-1 side info starts with main_data_begin, private bits and
     * four scfsi bits per channel; each granule then carries a fixed 59 bits
     * (12 part2_3, 9 big_values, 8 global_gain, 4 scalefac_compress, 1 window
     * flag, 22 switch/region/table bits and 3 trailing single bits). */
    function sideInfoParities(bytes, header, frameStart, parities) {
        var sideStart = frameStart + 4 + (header.crc ? 2 : 0);
        var frameEnd = Math.min(bytes.length, frameStart + header.frameLength);
        if (sideStart + header.sideInfoLength > frameEnd) {
            bad("a frame ends before its side information is complete.");
        }
        var position = sideStart * 8;
        position += 9;
        position += header.mono ? 5 : 3;
        position += header.channels * 4;
        for (var gr = 0; gr < 2; gr++) {
            for (var ch = 0; ch < header.channels; ch++) {
                if (position + 12 > frameEnd * 8) {
                    bad("a frame ends before its part2_3_length field is complete.");
                }
                parities.push(readBits(bytes, position, 12) & 1);
                position += 12 + 9 + 8 + 4 + 1 + 22 + 3;
            }
        }
    }

    function frameParities(bytes) {
        var start = skipId3(bytes);
        var at = findFirstFrame(bytes, start);
        if (at < 0) bad("the carrier is not an MPEG-1 Layer III file.");
        var parities = [];
        var frames = 0;
        while (at + 4 <= bytes.length) {
            var header = frameHeader(bytes, at);
            if (!header) break;
            sideInfoParities(bytes, header, at, parities);
            frames++;
            at += header.frameLength;
            if (at >= bytes.length) break;
            /* ID3v1 and APE tags may follow the audio. They do not carry a
             * frame and are not part of MP3Stego's selection stream. */
            if (at + 3 <= bytes.length && bytes[at] === 0x54 && bytes[at + 1] === 0x41 &&
                bytes[at + 2] === 0x47) break;
            if (at + 8 <= bytes.length && bytes[at] === 0x41 && bytes[at + 1] === 0x50 &&
                bytes[at + 2] === 0x45 && bytes[at + 3] === 0x54 && bytes[at + 4] === 0x41 &&
                bytes[at + 5] === 0x47) break;
        }
        if (!frames || parities.length < 64) {
            bad("the carrier is too short to contain an MP3Stego payload.");
        }
        return parities;
    }

    function sha1Words(bytes) {
        var digest = CF_STEGO.f5Sha1(bytes);
        return [
            readBE32(digest, 0), readBE32(digest, 4), readBE32(digest, 8),
            readBE32(digest, 12), readBE32(digest, 16)
        ];
    }

    function littleEndianBytes(words) {
        var out = new Uint8Array(20);
        for (var i = 0; i < 5; i++) {
            out[i * 4] = words[i] & 0xff;
            out[i * 4 + 1] = (words[i] >>> 8) & 0xff;
            out[i * 4 + 2] = (words[i] >>> 16) & 0xff;
            out[i * 4 + 3] = (words[i] >>> 24) & 0xff;
        }
        return out;
    }

    /* GetPseudoRandomBit() keeps the five SHA-1 words in host order and reads
     * them least-significant bit first. Every zero counts towards COUNT_MAX;
     * the third zero is skipped, which biases the stream towards embed bits.
     * When all five words are consumed, SHA-1(previous memory bytes | password)
     * replaces them. */
    function selectionState(passwordBytes) {
        var words = sha1Words(passwordBytes);
        return {
            password: passwordBytes,
            hash: words,
            material: littleEndianBytes(words),
            block: 0,
            bit: 0,
            zeros: 0
        };
    }

    function nextSelection(state) {
        for (;;) {
            var selected;
            if ((state.hash[state.block] >>> state.bit) & 1) {
                selected = 1;
            } else {
                state.zeros++;
                selected = 0;
            }
            state.bit++;
            if (state.bit === 32) {
                state.bit = 0;
                state.block++;
                if (state.block === 5) {
                    var input = new Uint8Array(20 + state.password.length);
                    input.set(state.material, 0);
                    input.set(state.password, 20);
                    state.hash = sha1Words(input);
                    state.material = littleEndianBytes(state.hash);
                    state.block = 0;
                }
            }
            if (state.zeros === 3) {
                state.zeros = 0;
                continue;
            }
            return selected;
        }
    }

    function tripleDesCbcDecrypt(cipher, keyMaterial) {
        if (!cipher.length || cipher.length % 8) bad("the encrypted payload length is invalid.");
        var k1 = keyMaterial.slice(0, 8);
        var k2 = keyMaterial.slice(6, 14);
        var k3 = keyMaterial.slice(12, 20);
        var s1 = CF_STEGO.desSubkeys(k1);
        var s2 = CF_STEGO.desSubkeys(k2);
        var s3 = CF_STEGO.desSubkeys(k3);
        var out = new Uint8Array(cipher.length);
        var previous = new Uint8Array(8);
        for (var offset = 0; offset < cipher.length; offset += 8) {
            var block = cipher.subarray(offset, offset + 8);
            var plain = CF_STEGO.desDecryptBlock(block, s3);
            plain = CF_STEGO.desEncryptBlock(plain, s2);
            plain = CF_STEGO.desDecryptBlock(plain, s1);
            for (var i = 0; i < 8; i++) out[offset + i] = plain[i] ^ previous[i];
            previous = block;
        }
        var padding = out[out.length - 1];
        if (padding > 7) bad("the password is wrong or the carrier has no MP3Stego payload.");
        return out.subarray(0, out.length - 8 + padding);
    }

    async function gunzip(bytes) {
        if (typeof DecompressionStream !== "function") {
            bad("this browser cannot decompress the gzip payload (DecompressionStream is missing).");
        }
        if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
            bad("the password is wrong or the carrier has no MP3Stego payload.");
        }
        var reader;
        try {
            reader = new Blob([bytes]).stream()
                .pipeThrough(new DecompressionStream("gzip")).getReader();
        } catch (err) {
            bad("could not start gzip decompression: " + (err && err.message ? err.message : err));
        }
        var chunks = [];
        var total = 0;
        for (;;) {
            var part = await reader.read();
            if (part.done) break;
            total += part.value.length;
            if (total > MAX_OUTPUT) bad("the decompressed payload is larger than 64 MiB.");
            chunks.push(part.value);
        }
        var out = new Uint8Array(total);
        var at = 0;
        for (var i = 0; i < chunks.length; i++) {
            out.set(chunks[i], at);
            at += chunks[i].length;
        }
        return out;
    }

    function selectedBitsToBytes(bits, offset, length) {
        var out = new Uint8Array(length);
        for (var i = 0; i < length; i++) {
            var value = 0;
            for (var j = 0; j < 8; j++) value |= bits[offset + i * 8 + j] << j;
            out[i] = value;
        }
        return out;
    }

    async function extract(input, password) {
        var bytes = CF_STEGO.toBytes(input);
        if (!bytes.length) bad("the carrier is empty.");
        var parities = frameParities(bytes);
        var pass = new TextEncoder().encode(password == null ? "" : String(password));
        var state = selectionState(pass);
        var keyMaterial = state.material.slice();
        var selected = [];
        var cipherLength = -1;
        var needed = 0;
        for (var i = 0; i < parities.length; i++) {
            if (nextSelection(state) !== 1) continue;
            selected.push(parities[i]);
            if (selected.length === 32 && cipherLength < 0) {
                var lengthBytes = selectedBitsToBytes(selected, 0, 4);
                cipherLength = (lengthBytes[0] | (lengthBytes[1] << 8) |
                    (lengthBytes[2] << 16) | (lengthBytes[3] << 24)) >>> 0;
                if (cipherLength < 8 || cipherLength > MAX_CIPHERTEXT) {
                    bad("the password is wrong or the carrier has no MP3Stego payload.");
                }
                needed = 32 + cipherLength * 8;
            }
            if (needed && selected.length >= needed) break;
        }
        if (cipherLength < 0) {
            bad("the carrier does not contain enough selected bits for an MP3Stego header.");
        }
        if (selected.length < needed) {
            bad("the carrier ends before the whole MP3Stego payload is present.");
        }
        var cipher = selectedBitsToBytes(selected, 32, cipherLength);
        var packed = tripleDesCbcDecrypt(cipher, keyMaterial);
        return await gunzip(packed);
    }

    return {
        extract: extract,
        frameParities: frameParities,
        selectionState: selectionState,
        nextSelection: nextSelection
    };
})();
