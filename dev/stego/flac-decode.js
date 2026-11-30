/* CipherFlow FLAC decoder ------------------------------------------------------
 * Plain script, concatenated ahead of runtime.js into the generated
 * CipherFlowStego worker module. It decodes a FLAC carrier to the same
 * little-endian PCM byte stream a lossless WAV conversion would contain, which
 * is what DeepSound's hidden header and entries are written into.
 *
 * Implements RFC 9639: STREAMINFO, CONSTANT / VERBATIM / FIXED / LPC
 * subframes, Rice-coded residuals with 4- and 5-bit parameters, wasted bits,
 * and the independent, left-side, right-side and mid-side channel assignments.
 * It reads 8-, 16-, 24- and 32-bit streams; 32-bit samples use plain Numbers,
 * so the mid/side arithmetic is not clamped to 32 bits. The output is standard
 * WAV sample encoding: unsigned bytes for 8-bit, two's-complement little
 * endian otherwise.
 */
function cfFlacDecode(bytes) {
    "use strict";

    function bad(message) {
        throw new Error("This FLAC carrier could not be decoded: " + message);
    }

    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);

    function at(pos, count, what) {
        if (pos + count > bytes.length) bad("the file ends inside " + what + ".");
    }

    function u16(pos) {
        return (bytes[pos] << 8) | bytes[pos + 1];
    }

    function u24(pos) {
        return (bytes[pos] << 16) | (bytes[pos + 1] << 8) | bytes[pos + 2];
    }

    var pos = 0;
    // An ID3v2 tag may precede the native stream; flac.exe writes none.
    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        var tagSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) |
            ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
        pos = 10 + tagSize;
        if (bytes[5] & 0x10) pos += 10;
    }
    at(pos, 4, "the stream marker");
    if (bytes[pos] !== 0x66 || bytes[pos + 1] !== 0x4c || bytes[pos + 2] !== 0x61 || bytes[pos + 3] !== 0x43) {
        bad("it does not begin with the fLaC stream marker.");
    }
    pos += 4;

    var streamInfo = null;
    while (true) {
        at(pos, 4, "a metadata block header");
        var metaHeader = bytes[pos];
        var metaType = metaHeader & 0x7f;
        var metaLength = u24(pos + 1);
        pos += 4;
        at(pos, metaLength, "a metadata block");
        if (metaType === 0) {
            if (metaLength < 34) bad("the STREAMINFO block is too short.");
            streamInfo = {
                minBlock: u16(pos),
                maxBlock: u16(pos + 2),
                sampleRate: (bytes[pos + 10] << 12) | (bytes[pos + 11] << 4) | (bytes[pos + 12] >> 4),
                channels: ((bytes[pos + 12] >> 1) & 7) + 1,
                bitsPerSample: (((bytes[pos + 12] & 1) << 4) | (bytes[pos + 13] >> 4)) + 1,
                totalSamples: (bytes[pos + 13] & 0x0f) * 4294967296 +
                    bytes[pos + 14] * 16777216 + (bytes[pos + 15] << 16) +
                    (bytes[pos + 16] << 8) + bytes[pos + 17]
            };
        }
        pos += metaLength;
        if (metaHeader & 0x80) break;
    }
    if (!streamInfo) bad("the file has no STREAMINFO block.");
    if (!streamInfo.sampleRate) bad("STREAMINFO gives a zero sample rate.");
    if (streamInfo.bitsPerSample < 4 || streamInfo.bitsPerSample > 32) {
        bad("STREAMINFO gives an unsupported sample size of " + streamInfo.bitsPerSample + " bits.");
    }
    if (streamInfo.minBlock < 16 || streamInfo.maxBlock < streamInfo.minBlock) {
        bad("STREAMINFO gives an invalid block size range.");
    }

    function BitReader(offset) {
        this.pos = offset;
        this.bit = 0;
    }

    BitReader.prototype.read = function (count) {
        var value = 0;
        while (count > 0) {
            if (this.pos >= bytes.length) bad("the audio data ends in the middle of a frame.");
            var available = 8 - this.bit;
            var take = available < count ? available : count;
            var shift = available - take;
            var mask = (1 << take) - 1;
            value = value * (1 << take) + ((bytes[this.pos] >> shift) & mask);
            this.bit += take;
            if (this.bit === 8) {
                this.bit = 0;
                this.pos++;
            }
            count -= take;
        }
        return value;
    };

    BitReader.prototype.readSigned = function (count) {
        var value = this.read(count);
        var half = Math.pow(2, count - 1);
        return value >= half ? value - half * 2 : value;
    };

    BitReader.prototype.readUnary = function () {
        var zeros = 0;
        while (this.read(1) === 0) {
            zeros++;
            if (zeros > 1 << 26) bad("a unary code is unreasonably long.");
        }
        return zeros;
    };

    BitReader.prototype.align = function () {
        if (this.bit) {
            this.bit = 0;
            this.pos++;
        }
    };

    function readResidual(reader, blockSize, predictorOrder) {
        var method = reader.read(2);
        if (method > 1) bad("a subframe uses a reserved residual coding method.");
        var parameterBits = method === 0 ? 4 : 5;
        var escape = (1 << parameterBits) - 1;
        var partitionOrder = reader.read(4);
        var partitions = 1 << partitionOrder;
        if (blockSize % partitions) bad("a residual partition does not divide the block evenly.");
        var perPartition = blockSize / partitions;
        var residual = new Array(blockSize - predictorOrder);
        var out = 0;
        for (var partition = 0; partition < partitions; partition++) {
            var count = perPartition - (partition === 0 ? predictorOrder : 0);
            if (count < 0) bad("a residual partition is shorter than the predictor order.");
            var parameter = reader.read(parameterBits);
            if (parameter === escape) {
                var rawBits = reader.read(5);
                for (var raw = 0; raw < count; raw++) {
                    residual[out++] = rawBits ? reader.readSigned(rawBits) : 0;
                }
            } else {
                var scale = Math.pow(2, parameter);
                for (var i = 0; i < count; i++) {
                    var quotient = reader.readUnary();
                    var remainder = parameter ? reader.read(parameter) : 0;
                    var folded = quotient * scale + remainder;
                    residual[out++] = folded % 2 ? -Math.floor(folded / 2) - 1 : Math.floor(folded / 2);
                }
            }
        }
        if (out !== residual.length) bad("a residual did not fill its subframe.");
        return residual;
    }

    function readSubframe(reader, blockSize, channelBits) {
        if (reader.read(1) !== 0) bad("a subframe is missing its zero padding bit.");
        var type = reader.read(6);
        var wasted = 0;
        if (reader.read(1)) wasted = reader.readUnary() + 1;
        var bits = channelBits - wasted;
        if (bits < 1) bad("a subframe wastes more bits than its samples hold.");

        var samples = new Array(blockSize);
        var i;
        if (type === 0) {
            var constant = reader.readSigned(bits);
            for (i = 0; i < blockSize; i++) samples[i] = constant;
        } else if (type === 1) {
            for (i = 0; i < blockSize; i++) samples[i] = reader.readSigned(bits);
        } else if (type >= 8 && type <= 12) {
            var fixedOrder = type - 8;
            for (i = 0; i < fixedOrder; i++) samples[i] = reader.readSigned(bits);
            var fixedResidual = readResidual(reader, blockSize, fixedOrder);
            for (i = fixedOrder; i < blockSize; i++) {
                var predicted;
                if (fixedOrder === 0) predicted = 0;
                else if (fixedOrder === 1) predicted = samples[i - 1];
                else if (fixedOrder === 2) predicted = 2 * samples[i - 1] - samples[i - 2];
                else if (fixedOrder === 3) predicted = 3 * samples[i - 1] - 3 * samples[i - 2] + samples[i - 3];
                else predicted = 4 * samples[i - 1] - 6 * samples[i - 2] + 4 * samples[i - 3] - samples[i - 4];
                samples[i] = fixedResidual[i - fixedOrder] + predicted;
            }
        } else if (type >= 32) {
            var lpcOrder = type - 31;
            for (i = 0; i < lpcOrder; i++) samples[i] = reader.readSigned(bits);
            var precision = reader.read(4) + 1;
            if (precision === 16) bad("an LPC subframe uses the reserved coefficient precision.");
            var shift = reader.readSigned(5);
            if (shift < 0) bad("an LPC subframe uses a negative coefficient shift.");
            var coefficients = new Array(lpcOrder);
            for (i = 0; i < lpcOrder; i++) coefficients[i] = reader.readSigned(precision);
            var lpcResidual = readResidual(reader, blockSize, lpcOrder);
            var divisor = Math.pow(2, shift);
            for (i = lpcOrder; i < blockSize; i++) {
                var sum = 0;
                for (var j = 0; j < lpcOrder; j++) sum += coefficients[j] * samples[i - 1 - j];
                samples[i] = lpcResidual[i - lpcOrder] + Math.floor(sum / divisor);
            }
        } else {
            bad("a subframe uses a reserved type (" + type + ").");
        }

        if (wasted) {
            var factor = Math.pow(2, wasted);
            for (i = 0; i < blockSize; i++) samples[i] *= factor;
        }
        return samples;
    }

    var bytesPerSample = Math.ceil(streamInfo.bitsPerSample / 8);
    var chunks = [];
    var produced = 0;
    var frameIndex = 0;

    while (pos + 2 <= bytes.length) {
        if (bytes[pos] !== 0xff || (bytes[pos + 1] & 0xfc) !== 0xf8) {
            var tail = bytes.subarray(pos);
            var tag = String.fromCharCode.apply(null, tail.subarray(0, Math.min(4, tail.length)));
            if (tag === "TAG+" || tag === "APET" || tag === "ID3" || (tail.length < 128 && !produced)) break;
            if (tail.length < 128) break;
            bad("frame " + (frameIndex + 1) + " does not start with the FLAC sync code.");
        }

        var reader = new BitReader(pos);
        if (reader.read(14) !== 0x3ffe) bad("frame " + (frameIndex + 1) + " has a bad sync code.");
        if (reader.read(1) !== 0) bad("frame " + (frameIndex + 1) + " has a nonzero reserved bit.");
        reader.read(1); // blocking strategy: fixed or variable block size
        var blockCode = reader.read(4);
        var rateCode = reader.read(4);
        var assignment = reader.read(4);
        var sizeCode = reader.read(3);
        if (reader.read(1) !== 0) bad("frame " + (frameIndex + 1) + " has a nonzero reserved bit.");

        if (blockCode === 0) bad("frame " + (frameIndex + 1) + " uses a reserved block size code.");
        // UTF-8 coded frame or sample number; the value is not needed.
        var first = reader.read(8);
        var extra = 0;
        if (first >= 0xc0) {
            while (first & (0x80 >> extra)) extra++;
            extra--;
            if (extra < 0 || extra > 6) bad("frame " + (frameIndex + 1) + " has an invalid frame number.");
            for (var e = 0; e < extra; e++) reader.read(8);
        } else if (first >= 0x80) {
            bad("frame " + (frameIndex + 1) + " has an invalid frame number.");
        }

        var blockSize;
        if (blockCode === 1) blockSize = 192;
        else if (blockCode >= 2 && blockCode <= 5) blockSize = 576 * Math.pow(2, blockCode - 2);
        else if (blockCode === 6) blockSize = reader.read(8) + 1;
        else if (blockCode === 7) blockSize = reader.read(16) + 1;
        else blockSize = 256 * Math.pow(2, blockCode - 8);

        if (rateCode === 12) reader.read(8);
        else if (rateCode === 13) reader.read(16);
        else if (rateCode === 14) reader.read(16);
        if (rateCode === 15) bad("frame " + (frameIndex + 1) + " uses a reserved sample rate code.");

        reader.read(8); // header CRC-8

        var bps = streamInfo.bitsPerSample;
        if (sizeCode === 1) bps = 8;
        else if (sizeCode === 2) bps = 12;
        else if (sizeCode === 3) bad("frame " + (frameIndex + 1) + " uses a reserved sample size.");
        else if (sizeCode === 4) bps = 16;
        else if (sizeCode === 5) bps = 20;
        else if (sizeCode === 6) bps = 24;
        else if (sizeCode === 7) bps = 32;

        var channels;
        if (assignment <= 7) channels = assignment + 1;
        else if (assignment <= 10) channels = 2;
        else bad("frame " + (frameIndex + 1) + " uses a reserved channel assignment.");
        if (channels !== streamInfo.channels) {
            bad("frame " + (frameIndex + 1) + " has " + channels + " channels, but STREAMINFO says " + streamInfo.channels + ".");
        }

        var subframes = new Array(channels);
        for (var channel = 0; channel < channels; channel++) {
            var channelBits = bps;
            if (assignment === 8 && channel === 1) channelBits++;
            else if (assignment === 9 && channel === 0) channelBits++;
            else if (assignment === 10 && channel === 1) channelBits++;
            subframes[channel] = readSubframe(reader, blockSize, channelBits);
        }
        reader.align();
        reader.read(16); // frame CRC-16

        var frameBytes = new Uint8Array(blockSize * channels * bytesPerSample);
        var write = 0;
        for (var s = 0; s < blockSize; s++) {
            var left = 0;
            var right = 0;
            if (assignment === 8) {
                left = subframes[0][s];
                right = left - subframes[1][s];
            } else if (assignment === 9) {
                right = subframes[1][s];
                left = right + subframes[0][s];
            } else if (assignment === 10) {
                var mid = subframes[0][s] * 2 + ((subframes[1][s] % 2) + 2) % 2;
                var side = subframes[1][s];
                left = Math.floor((mid + side) / 2);
                right = Math.floor((mid - side) / 2);
            } else {
                for (var c = 0; c < channels; c++) write = writeSample(frameBytes, write, subframes[c][s], bytesPerSample, bps);
                continue;
            }
            write = writeSample(frameBytes, write, left, bytesPerSample, bps);
            write = writeSample(frameBytes, write, right, bytesPerSample, bps);
        }

        chunks.push(frameBytes);
        produced += blockSize;
        pos = reader.pos;
        frameIndex++;
        if (streamInfo.totalSamples && produced >= streamInfo.totalSamples) break;
    }

    if (!frameIndex) bad("the file contains no audio frames.");

    var total = 0;
    for (var k = 0; k < chunks.length; k++) total += chunks[k].length;
    var pcm = new Uint8Array(total);
    var offset = 0;
    for (var n = 0; n < chunks.length; n++) {
        pcm.set(chunks[n], offset);
        offset += chunks[n].length;
    }
    return pcm;
}

function writeSample(target, offset, sample, width, bits) {
    if (width === 1) {
        var unsigned = sample + 128;
        target[offset] = unsigned < 0 ? 0 : unsigned > 255 ? 255 : unsigned;
        return offset + 1;
    }
    // A 12- or 20-bit FLAC stream is stored in a 16- or 24-bit WAV container,
    // so a negative sample is written sign-extended to the container width.
    var modulus = Math.pow(2, width * 8);
    var value = sample < 0 ? sample + modulus : sample;
    for (var i = 0; i < width; i++) {
        target[offset + i] = value % 256;
        value = Math.floor(value / 256);
    }
    return offset + width;
}
