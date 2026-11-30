/* CipherFlow Monkey's Audio (APE) decoder --------------------------------------
 * Plain script, concatenated ahead of runtime.js into the generated
 * CipherFlowStego worker module. It decodes an APE 3.99 (format 3990) file,
 * the format Monkey's Audio 4.x and DeepSound's bundled MACDll write, to the
 * little-endian PCM byte stream a WAV conversion would contain.
 *
 * The pipeline is pure integer arithmetic: a byte-swapped 32-bit stream is read
 * by an arithmetic range coder with Monkey's Audio's adaptive Rice model, the
 * residuals pass back through the adaptive FIR (NNFilter) stages and the
 * linear predictor, and stereo's mid/side decorrelation is undone last. The
 * implementation follows the published Monkey's Audio format description and
 * is a JavaScript port of the MIT-licensed ape-rs decoder
 * (https://github.com/lexicone42/ape-rs), keeping its fixed-width behaviour
 * for the predictors and Rice state.
 *
 * ape-rs is Copyright (c) 2026 lexicone42 and distributed under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
function cfApeDecode(input) {
    "use strict";

    function bad(message) {
        throw new Error("This APE carrier could not be decoded: " + message);
    }

    var bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

    function need(pos, count, what) {
        if (pos + count > bytes.length) bad("the file ends inside " + what + ".");
    }

    function u16(pos) {
        return bytes[pos] | (bytes[pos + 1] << 8);
    }

    function u32(pos) {
        return (bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16) | (bytes[pos + 3] << 24)) >>> 0;
    }

    var descStart = 0;
    if (!(bytes.length >= 4 && bytes[0] === 0x4d && bytes[1] === 0x41 && bytes[2] === 0x43 && bytes[3] === 0x20)) {
        if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
            var id3Size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) |
                ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
            descStart = 10 + id3Size + ((bytes[5] & 0x10) ? 10 : 0);
            need(descStart, 4, "the APE descriptor");
            if (!(bytes[descStart] === 0x4d && bytes[descStart + 1] === 0x41 &&
                bytes[descStart + 2] === 0x43 && bytes[descStart + 3] === 0x20)) {
                bad("it does not begin with the MAC signature.");
            }
        } else {
            bad("it does not begin with the MAC signature.");
        }
    }

    need(descStart, 52, "the APE descriptor");
    var version = u16(descStart + 4);
    if (version < 3990) {
        bad("it uses Monkey's Audio format " + version + "; this decoder reads the 3990 format written by Monkey's Audio 4.x and DeepSound's MACDll.");
    }
    var descriptorBytes = u32(descStart + 8);
    var headerBytes = u32(descStart + 12);
    var seekTableBytes = u32(descStart + 16);
    var headerDataBytes = u32(descStart + 20);
    var frameDataBytes = u32(descStart + 24);
    var frameDataBytesHigh = u32(descStart + 28);
    if (descriptorBytes < 52 || headerBytes < 24) bad("the descriptor or header size is too small.");
    if (seekTableBytes % 4) bad("the seek table size is not a multiple of four.");

    var headerStart = descStart + descriptorBytes;
    need(headerStart, 24, "the APE header");
    var compressionLevel = u16(headerStart);
    var blocksPerFrame = u32(headerStart + 4);
    var finalFrameBlocks = u32(headerStart + 8);
    var totalFrames = u32(headerStart + 12);
    var bitsPerSample = u16(headerStart + 16);
    var channels = u16(headerStart + 18);
    var sampleRate = u32(headerStart + 20);

    if (compressionLevel !== 1000 && compressionLevel !== 2000 && compressionLevel !== 3000 &&
        compressionLevel !== 4000 && compressionLevel !== 5000) {
        bad("it uses the unknown compression level " + compressionLevel + ".");
    }
    if (channels !== 1 && channels !== 2) bad("it has " + channels + " channels; only mono and stereo are supported.");
    if (bitsPerSample !== 8 && bitsPerSample !== 16 && bitsPerSample !== 24) {
        bad("it stores " + bitsPerSample + "-bit samples; only 8-, 16- and 24-bit APE files are supported.");
    }
    if (!blocksPerFrame) bad("the header gives a zero block size.");
    if (!totalFrames) bad("the header gives no audio frames.");

    var seekStart = headerStart + headerBytes;
    need(seekStart, seekTableBytes, "the seek table");
    var seekTable = new Array(seekTableBytes / 4);
    for (var s = 0; s < seekTable.length; s++) seekTable[s] = u32(seekStart + s * 4);
    var dataOffset = seekStart + seekTableBytes + headerDataBytes;
    if (dataOffset > bytes.length) bad("the audio data starts past the end of the file.");
    var totalFrameBytes = frameDataBytes + frameDataBytesHigh * 4294967296;

    var HISTORY_SIZE = 512;
    var PREDICTOR_SIZE = 50;
    var DELAY_A = [50, 34];
    var DELAY_B = [42, 26];
    var ADAPT_A = [18, 14];
    var ADAPT_B = [10, 5];
    var ORDERS = [0, 16, 64, 32, 16];
    var FRACBITS = [0, 11, 11, 10, 11];
    var ORDERS_2 = [0, 0, 0, 256, 256];
    var FRACBITS_2 = [0, 0, 0, 13, 13];
    var ORDERS_3 = [0, 0, 0, 0, 1280];
    var FRACBITS_3 = [0, 0, 0, 0, 15];
    var levelIndex = compressionLevel / 1000 - 1;

    function signOf(value) {
        return value < 0 ? 1 : value > 0 ? -1 : 0;
    }

    function clamp16(value) {
        return value < -32768 ? -32768 : value > 32767 ? 32767 : value;
    }

    function wrap16(value) {
        var wrapped = value & 0xffff;
        return wrapped >= 0x8000 ? wrapped - 0x10000 : wrapped;
    }

    var COUNTS = [0, 19578, 36160, 48417, 56323, 60899, 63265, 64435, 64971, 65232,
        65351, 65416, 65447, 65466, 65476, 65482, 65485, 65488, 65490, 65491, 65492, 65493];
    var COUNT_DIFFS = [19578, 16582, 12257, 7906, 4576, 2366, 1170, 536, 261, 119, 65,
        31, 19, 10, 6, 3, 3, 2, 1, 1, 1];

    function RangeDecoder(data, start) {
        this.data = data;
        this.pos = start;
        this.buffer = 0;
        this.low = 0;
        this.range = 128;
        this.help = 0;
        this.buffer = this.readByte();
        this.low = this.buffer >>> 1;
    }

    RangeDecoder.prototype.readByte = function () {
        return this.pos < this.data.length ? this.data[this.pos++] : 0;
    };

    RangeDecoder.prototype.normalize = function () {
        while (this.range <= 8388608) {
            this.buffer = ((this.buffer << 8) | this.readByte()) >>> 0;
            this.low = ((this.low << 8) | ((this.buffer >>> 1) & 0xff)) >>> 0;
            this.range = (this.range << 8) >>> 0;
        }
    };

    RangeDecoder.prototype.culshift = function (shift) {
        this.normalize();
        this.help = this.range >>> shift;
        return Math.floor(this.low / this.help);
    };

    RangeDecoder.prototype.culfreq = function (total) {
        this.normalize();
        this.help = Math.floor(this.range / total);
        return Math.floor(this.low / this.help);
    };

    RangeDecoder.prototype.update = function (symbol, lower) {
        this.low = (this.low - this.help * lower) >>> 0;
        this.range = (this.help * symbol) >>> 0;
    };

    RangeDecoder.prototype.bits = function (count) {
        var symbol = this.culshift(count);
        this.update(1, symbol);
        return symbol;
    };

    RangeDecoder.prototype.symbol = function () {
        var cf = this.culshift(16);
        if (cf > 65492) {
            var escaped = (cf - 65535 + 63) >>> 0;
            this.update(1, cf);
            return escaped;
        }
        var lo = 0;
        var hi = COUNTS.length - 1;
        while (lo < hi) {
            var mid = (lo + hi + 1) >> 1;
            if (COUNTS[mid] <= cf) lo = mid;
            else hi = mid - 1;
        }
        this.update(COUNT_DIFFS[lo], COUNTS[lo]);
        return lo;
    };

    function RiceState() {
        this.k = 10;
        this.ksum = 16384;
    }

    RiceState.prototype.pivot = function () {
        return Math.max(this.ksum >>> 5, 1);
    };

    RiceState.prototype.update = function (x) {
        var add = Math.floor(((x + 1) >>> 0) / 2);
        var subtract = (this.ksum + 16) >>> 5;
        this.ksum = (this.ksum + add - subtract) >>> 0;
        var limit = this.k ? Math.pow(2, this.k + 4) : 0;
        if (this.ksum < limit) this.k--;
        else if (this.ksum >= Math.pow(2, this.k + 5) && this.k < 24) this.k++;
    };

    RangeDecoder.prototype.value = function (rice) {
        var pivot = rice.pivot();
        var overflow = this.symbol();
        if (overflow === 63) {
            overflow = ((this.bits(16) * 65536) + this.bits(16)) >>> 0;
        }
        var base;
        if (pivot < 65536) {
            base = this.culfreq(pivot);
            this.update(1, base);
        } else {
            var baseHi = pivot;
            var extraBits = 0;
            while (baseHi > 0xffff) {
                baseHi = Math.floor(baseHi / 2);
                extraBits++;
            }
            var hiPart = this.culfreq(baseHi + 1);
            this.update(1, hiPart);
            var loPart = this.culfreq(Math.pow(2, extraBits));
            this.update(1, loPart);
            base = hiPart * Math.pow(2, extraBits) + loPart;
        }
        var folded = (base + Math.imul(overflow, pivot)) >>> 0;
        rice.update(folded);
        return folded & 1 ? ((folded >>> 1) + 1) | 0 : -((folded >>> 1) | 0);
    };

    function NNFilterStage(order, fracbits) {
        this.order = order;
        this.fracbits = fracbits;
        this.coeffs = new Array(order);
        this.history = new Array(order * 2 + HISTORY_SIZE);
        for (var i = 0; i < order; i++) this.coeffs[i] = 0;
        for (var j = 0; j < this.history.length; j++) this.history[j] = 0;
        this.delayPos = order * 2;
        this.adaptPos = order;
        this.avg = 0;
    }

    NNFilterStage.prototype.reset = function () {
        for (var i = 0; i < this.order; i++) this.coeffs[i] = 0;
        for (var j = 0; j < this.history.length; j++) this.history[j] = 0;
        this.delayPos = this.order * 2;
        this.adaptPos = this.order;
        this.avg = 0;
    };

    NNFilterStage.prototype.decompress = function (input) {
        if (!this.order) return input;
        var order = this.order;
        var dp = this.delayPos;
        var ap = this.adaptPos;
        var sign = signOf(input);
        var sum = 0;
        for (var i = 0; i < order; i++) {
            sum += this.coeffs[i] * this.history[dp - order + i];
            this.coeffs[i] = wrap16(this.coeffs[i] + this.history[ap - order + i] * sign);
        }
        // Monkey's Audio accumulates this dot product in a 32-bit int.
        var dot = sum | 0;
        var filtered = ((dot + Math.pow(2, this.fracbits - 1)) | 0) >> this.fracbits;
        var result = (filtered + input) | 0;
        this.history[dp] = clamp16(result);
        var absolute = Math.abs(result);
        var adapt = 0;
        if (absolute !== 0) {
            var shift = (absolute > this.avg * 3 ? 1 : 0) +
                (absolute > this.avg + Math.floor(this.avg / 3) ? 1 : 0);
            adapt = signOf(result) * (8 << shift);
        }
        this.history[ap] = adapt;
        this.avg = Math.max(0, Math.trunc(this.avg + Math.trunc((absolute - this.avg) / 16)));
        if (ap >= 1) this.history[ap - 1] = Math.floor(this.history[ap - 1] / 2);
        if (ap >= 2) this.history[ap - 2] = Math.floor(this.history[ap - 2] / 2);
        if (ap >= 8) this.history[ap - 8] = Math.floor(this.history[ap - 8] / 2);
        this.delayPos++;
        this.adaptPos++;
        if (this.delayPos >= order * 2 + HISTORY_SIZE) {
            var tail = this.delayPos - order * 2;
            for (var c = 0; c < order * 2; c++) this.history[c] = this.history[tail + c];
            this.delayPos = order * 2;
            this.adaptPos = order;
        }
        return result;
    };

    function NNFilter(fset) {
        this.stages = [];
        var order = ORDERS[fset];
        if (order) this.stages.push(new NNFilterStage(order, FRACBITS[fset]));
        order = ORDERS_2[fset];
        if (order) this.stages.push(new NNFilterStage(order, FRACBITS_2[fset]));
        order = ORDERS_3[fset];
        if (order) this.stages.push(new NNFilterStage(order, FRACBITS_3[fset]));
    }

    NNFilter.prototype.reset = function () {
        for (var i = 0; i < this.stages.length; i++) this.stages[i].reset();
    };

    NNFilter.prototype.decompress = function (value) {
        for (var i = 0; i < this.stages.length; i++) value = this.stages[i].decompress(value);
        return value;
    };

    function Predictor() {
        this.buf = new Array(HISTORY_SIZE + PREDICTOR_SIZE);
        for (var i = 0; i < this.buf.length; i++) this.buf[i] = 0;
        this.bufPos = 0;
        this.lastA = [0, 0];
        this.filterA = [0, 0];
        this.filterB = [0, 0];
        this.coeffsA = [[360, 317, -109, 98], [360, 317, -109, 98]];
        this.coeffsB = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    }

    Predictor.prototype.reset = function () {
        for (var i = 0; i < this.buf.length; i++) this.buf[i] = 0;
        this.bufPos = 0;
        this.lastA = [0, 0];
        this.filterA = [0, 0];
        this.filterB = [0, 0];
        this.coeffsA = [[360, 317, -109, 98], [360, 317, -109, 98]];
        this.coeffsB = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    };

    Predictor.prototype.advance = function () {
        this.bufPos++;
        if (this.bufPos >= HISTORY_SIZE) {
            for (var i = 0; i < PREDICTOR_SIZE; i++) this.buf[i] = this.buf[this.bufPos + i];
            for (var j = PREDICTOR_SIZE; j < this.buf.length; j++) this.buf[j] = 0;
            this.bufPos = 0;
        }
    };

    Predictor.prototype.decodeMono = function (input) {
        var bp = this.bufPos;
        this.buf[bp + DELAY_A[0]] = this.lastA[0];
        this.buf[bp + DELAY_A[0] - 1] = this.buf[bp + DELAY_A[0]] - this.buf[bp + DELAY_A[0] - 1];
        var predictionA = (Math.imul(this.buf[bp + DELAY_A[0]], this.coeffsA[0][0]) +
            Math.imul(this.buf[bp + DELAY_A[0] - 1], this.coeffsA[0][1]) +
            Math.imul(this.buf[bp + DELAY_A[0] - 2], this.coeffsA[0][2]) +
            Math.imul(this.buf[bp + DELAY_A[0] - 3], this.coeffsA[0][3])) | 0;
        var current = (input + (predictionA >> 10)) | 0;
        this.lastA[0] = current;
        this.buf[bp + ADAPT_A[0]] = signOf(this.buf[bp + DELAY_A[0]]);
        this.buf[bp + ADAPT_A[0] - 1] = signOf(this.buf[bp + DELAY_A[0] - 1]);
        var sign = signOf(input);
        if (sign) {
            for (var i = 0; i < 4; i++) {
                this.coeffsA[0][i] += this.buf[bp + ADAPT_A[0] - i] * sign;
            }
        }
        this.advance();
        this.filterA[0] = (current + (Math.imul(this.filterA[0], 31) >> 5)) | 0;
        return this.filterA[0];
    };

    Predictor.prototype.decodeStereo = function (inputY, inputX) {
        var y = this.updateFilter(inputY, 0, DELAY_A[0], DELAY_B[0], ADAPT_A[0], ADAPT_B[0]);
        var x = this.updateFilter(inputX, 1, DELAY_A[1], DELAY_B[1], ADAPT_A[1], ADAPT_B[1]);
        this.advance();
        var left = (x - Math.trunc(y / 2)) | 0;
        var right = (left + y) | 0;
        return [left, right];
    };

    Predictor.prototype.updateFilter = function (decoded, channel, delayA, delayB, adaptA, adaptB) {
        var bp = this.bufPos;
        this.buf[bp + delayA] = this.lastA[channel];
        this.buf[bp + adaptA] = signOf(this.buf[bp + delayA]);
        this.buf[bp + delayA - 1] = (this.buf[bp + delayA] - this.buf[bp + delayA - 1]) | 0;
        this.buf[bp + adaptA - 1] = signOf(this.buf[bp + delayA - 1]);
        var predictionA = (Math.imul(this.buf[bp + delayA], this.coeffsA[channel][0]) +
            Math.imul(this.buf[bp + delayA - 1], this.coeffsA[channel][1]) +
            Math.imul(this.buf[bp + delayA - 2], this.coeffsA[channel][2]) +
            Math.imul(this.buf[bp + delayA - 3], this.coeffsA[channel][3])) | 0;

        this.buf[bp + delayB] = (this.filterA[channel ^ 1] -
            (Math.imul(this.filterB[channel], 31) >> 5)) | 0;
        this.buf[bp + adaptB] = signOf(this.buf[bp + delayB]);
        this.buf[bp + delayB - 1] = (this.buf[bp + delayB] - this.buf[bp + delayB - 1]) | 0;
        this.buf[bp + adaptB - 1] = signOf(this.buf[bp + delayB - 1]);
        this.filterB[channel] = this.filterA[channel ^ 1];
        var predictionB = (Math.imul(this.buf[bp + delayB], this.coeffsB[channel][0]) +
            Math.imul(this.buf[bp + delayB - 1], this.coeffsB[channel][1]) +
            Math.imul(this.buf[bp + delayB - 2], this.coeffsB[channel][2]) +
            Math.imul(this.buf[bp + delayB - 3], this.coeffsB[channel][3]) +
            Math.imul(this.buf[bp + delayB - 4], this.coeffsB[channel][4])) | 0;

        this.lastA[channel] = (decoded + ((predictionA + (predictionB >> 1)) >> 10)) | 0;
        this.filterA[channel] = (this.lastA[channel] + (Math.imul(this.filterA[channel], 31) >> 5)) | 0;
        var sign = signOf(decoded);
        if (sign) {
            for (var i = 0; i < 4; i++) {
                this.coeffsA[channel][i] += this.buf[bp + adaptA - i] * sign;
                this.coeffsB[channel][i] += this.buf[bp + adaptB - i] * sign;
            }
            this.coeffsB[channel][4] += this.buf[bp + adaptB - 4] * sign;
        }
        return this.filterA[channel];
    };

    var width = bitsPerSample / 8;
    var modulus = Math.pow(2, bitsPerSample);
    var pcmChunks = [];
    var filters = [];
    for (var f = 0; f < channels; f++) filters.push(new NNFilter(levelIndex));
    var predictor = new Predictor();

    for (var frame = 0; frame < totalFrames; frame++) {
        var blocks = frame === totalFrames - 1 ? finalFrameBlocks : blocksPerFrame;
        if (!blocks) continue;
        if (frame >= seekTable.length) bad("the seek table has no entry for frame " + (frame + 1) + ".");
        var entry = seekTable[frame];
        var start = (entry & ~3) >>> 0;
        var align = entry & 3;
        var end = frame + 1 < totalFrames ? seekTable[frame + 1] :
            dataOffset + totalFrameBytes;
        if (end <= start || end > bytes.length) bad("frame " + (frame + 1) + " points outside the file.");

        var frameData = new Uint8Array(bytes.subarray(start, end));
        for (var word = 0; word + 4 <= frameData.length; word += 4) {
            var tmp = frameData[word];
            frameData[word] = frameData[word + 3];
            frameData[word + 3] = tmp;
            tmp = frameData[word + 1];
            frameData[word + 1] = frameData[word + 2];
            frameData[word + 2] = tmp;
        }
        var header = align;
        if (header + 4 > frameData.length) bad("frame " + (frame + 1) + " is too short for its header.");
        var crc = ((frameData[header] << 24) | (frameData[header + 1] << 16) |
            (frameData[header + 2] << 8) | frameData[header + 3]) >>> 0;
        header += 4;
        var frameFlags = 0;
        if (crc & 0x80000000) {
            if (header + 4 > frameData.length) bad("frame " + (frame + 1) + " has no frame flags.");
            frameFlags = ((frameData[header] << 24) | (frameData[header + 1] << 16) |
                (frameData[header + 2] << 8) | frameData[header + 3]) >>> 0;
            header += 4;
        }
        header += 1;
        if (header >= frameData.length) bad("frame " + (frame + 1) + " has no entropy data.");

        // Frame flags: 1 = mono silence, 3 = stereo silence, 4 = pseudo-stereo
        // (one coded channel copied to both outputs).
        var silent = channels === 1 ? (frameFlags & 3) !== 0 : (frameFlags & 3) === 3;
        var monoStream = channels === 1 || (frameFlags & 4) !== 0;
        var chunk = new Uint8Array(blocks * channels * width);
        var write = 0;
        if (!silent) {
            var reader = new RangeDecoder(frameData, header);
            var rice = [new RiceState(), new RiceState()];
            for (var r = 0; r < filters.length; r++) filters[r].reset();
            predictor.reset();

            for (var block = 0; block < blocks; block++) {
                if (monoStream) {
                    var mono = reader.value(rice[0]);
                    mono = filters[0].decompress(mono);
                    mono = predictor.decodeMono(mono);
                    write = putSample(chunk, write, mono, width, modulus);
                    if (channels === 2) write = putSample(chunk, write, mono, width, modulus);
                } else {
                    var y = reader.value(rice[0]);
                    y = filters[0].decompress(y);
                    var x = reader.value(rice[1]);
                    x = filters[1].decompress(x);
                    var pair = predictor.decodeStereo(y, x);
                    write = putSample(chunk, write, pair[0], width, modulus);
                    write = putSample(chunk, write, pair[1], width, modulus);
                }
            }
        } else {
            // Silence is zero samples, which is 0x80 per byte for 8-bit WAV output.
            for (var zero = 0; zero < blocks * channels; zero++) write = putSample(chunk, write, 0, width, modulus);
        }
        pcmChunks.push(chunk);
    }

    if (!pcmChunks.length) bad("the file contains no audio frames.");

    var total = 0;
    for (var c = 0; c < pcmChunks.length; c++) total += pcmChunks[c].length;
    var pcm = new Uint8Array(total);
    var offset = 0;
    for (var n = 0; n < pcmChunks.length; n++) {
        pcm.set(pcmChunks[n], offset);
        offset += pcmChunks[n].length;
    }
    return pcm;
}

function putSample(target, offset, sample, width, modulus) {
    if (width === 1) {
        var unsigned = sample + 128;
        target[offset] = unsigned < 0 ? 0 : unsigned > 255 ? 255 : unsigned;
        return offset + 1;
    }
    var value = sample < 0 ? sample + modulus : sample;
    for (var i = 0; i < width; i++) {
        target[offset + i] = value % 256;
        value = Math.floor(value / 256);
    }
    return offset + width;
}
