/* CipherFlow steganography module generator ----------------------------------
 * Turns dev/stego/ops.mjs plus the support tables into the plain script the
 * CyberChef worker evaluates at runtime, the same way dev/dcode/payload.mjs does
 * for the text operations. The payload must be self-contained: operation bodies
 * are delivered as text and may not import, so the runtime and its tables are
 * concatenated ahead of the operation classes.
 *
 * The generated module is committed only through assets/CipherFlowStego.js after
 * `node dev/build.mjs`; the dev/modules copy is a build input and is not committed.
 */
import fs from "node:fs";
import {ops} from "./ops.mjs";
import {hideOps} from "./ops-hide.mjs";

export const MODULE_NAME = "CipherFlowStego";
// Order matters only in that runtime.js reads the tables at call time, not load time.
// encode.js defines CF_HIDE, the hide-direction helper the operation dispatchers call.
export const RUNTIME_FILES = ["ltable.js", "blowfish-tables.js", "tier2-tables.js", "tier3-tables.js", "snow-huffman.js", "gifshuffle-tables.js", "jpeg-coeff.js", "flac-decode.js", "ape-decode.js", "encode.js", "runtime.js", "openpuff-crypto.js", "openpuff.js", "outguess-rebirth.js", "mp3stego.js", "hstego-tables.js", "hstego-image.js", "hstego-scrypt.js", "hstego.js", "stegx-support.js", "stegx-argon2.js", "stegx.js"];

// Every extraction operation gains a Direction argument as its LAST argument, so
// the fixture `values` arrays, lab recipes and Magic literals that predate it stay
// valid and default to Extract. The hide bodies live in ops-hide.mjs, keyed by
// operation name; the dispatcher below is serialized as source text.
const DIRECTION_ARG = {name: "Direction", type: "option", value: ["Extract", "Hide"], defaultIndex: 0};
// PNG Palette Index Reveal only rebuilds an indexed PNG's bitmap: there is nothing to hide.
const NO_DIRECTION = new Set(["PNG Palette Index Reveal"]);

function directionRun(spec, argCount) {
    const outType = spec.outputType || "byteArray";
    return `function (input, args) {
    var direction = args && args.length >= ${argCount} ? String(args[${argCount - 1}] || "Extract") : "Extract";
    // CyberChef's worker clones a byteArray dish through JSON, and JSON turns a
    // Uint8Array into a plain object that the next step rejects. A byteArray result
    // is therefore always handed back as a plain numeric array (the same convention
    // CF_STEGO.toByteArray follows), in both directions.
    function settle(value) {
        if (${JSON.stringify(outType)} !== "byteArray") return value;
        if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) {
            value = new Uint8Array(value);
        }
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView(value)) {
            var list = [];
            for (var i = 0; i < value.length; i++) list.push(value[i]);
            return list;
        }
        return value;
    }
    var result;
    if (direction !== "Hide") result = (${String(spec.run)})(input, args || []);
    else result = CF_HIDE.finishHide(${JSON.stringify(spec.name)}, ${JSON.stringify(outType)}, CF_HIDE.runHide(${JSON.stringify(spec.name)}, input, args || []));
    return result && typeof result.then === "function" ? result.then(settle) : settle(result);
}`;
}

export function allOps() {
    return ops.map(spec => {
        if (NO_DIRECTION.has(spec.name)) return spec;
        const args = (spec.args || []).concat([DIRECTION_ARG]);
        return Object.assign({}, spec, {
            args: args,
            run: directionRun(spec, args.length)
        });
    });
}

export function renderModule(options = {}) {
    const runtime = RUNTIME_FILES
        .map(file => fs.readFileSync(new URL("./" + file, import.meta.url), "utf8"))
        .join("\n");
    const hideBodies = Object.keys(hideOps)
        .map(name => `    ${JSON.stringify(name)}: ${String(hideOps[name])}`)
        .join(",\n");
    const specs = allOps().map(spec => ({
        name: spec.name,
        group: spec.group,
        description: spec.description,
        args: spec.args || [],
        inputType: spec.inputType || "ArrayBuffer",
        outputType: spec.outputType || "byteArray",
        run: String(spec.run)
    }));
    const internals = options.exposeInternals ? `
// Self-test hook: never present unless dev/stego/selftest.mjs asks for it.
self.CipherFlowStegoTest = {
    openpuffCrypto: CF_OPENPUFF_CRYPTO,
    openpuff: CF_OPENPUFF,
    hstego: CF_HSTEGO,
    stegxDelta: CF_STEGX,
    ogr: CF_OGR,
    mp3stego: CF_MP3STEGO,
    jpegCoefficients: cfDecodeJpegCoefficients,
    hide: CF_HIDE,
    stego: CF_STEGO,
    md5: CF_STEGO.md5,
    desDecryptBlock: CF_STEGO.desDecryptBlock,
    desEncryptBlock: CF_STEGO.desEncryptBlock,
    desSubkeys: CF_STEGO.desSubkeys,
    pbeDecrypt: CF_STEGO.pbeDecrypt,
    javaRandom: CF_STEGO.javaRandom,
    passwordSeed: CF_STEGO.passwordSeed,
    openStegoFromRgba: CF_STEGO.openStegoFromRgba,
    extractStegoShare: CF_STEGO.extractStegoShare,
    extractStegFS: CF_STEGO.extractStegFS,
    outguessFromJpeg: CF_STEGO.outguessFromJpeg,
    aes256CbcDecrypt: CF_STEGO.aes256CbcDecrypt,
    stegosuiteSeed: CF_STEGO.stegosuiteSeed,
    stegosuitePasswordRandom: CF_STEGO.stegosuitePasswordRandom,
    stegosuiteBmpRgba: CF_STEGO.stegosuiteBmpRgba,
    stegosuiteHomogeneousPoints: CF_STEGO.stegosuiteHomogeneousPoints,
    stegosuitePointOrder: CF_STEGO.stegosuitePointOrder,
    stegosuiteReadBitstream: CF_STEGO.stegosuiteReadBitstream,
    stegosuiteSortColors: CF_STEGO.stegosuiteSortColors,
    stegosuiteCiede2000: CF_STEGO.stegosuiteCiede2000,
    stegosuiteGifColors: CF_STEGO.stegosuiteGifColors,
    stegosuiteGifShuffle: CF_STEGO.stegosuiteGifShuffle,
    stegosuiteF5Random: CF_STEGO.stegosuiteF5Random,
    stegosuiteF5Permutation: CF_STEGO.stegosuiteF5Permutation,
    stegosuiteF5FromCoefficients: CF_STEGO.stegosuiteF5FromCoefficients,
    stegosuiteF5FromJpeg: CF_STEGO.stegosuiteF5FromJpeg,
    stegosuiteDecodePayload: CF_STEGO.stegosuiteDecodePayload,
    extractStegoSuite: CF_STEGO.extractStegoSuite,
    extractMobiStego: CF_STEGO.extractMobiStego,
    stegoshareKey: CF_STEGO.stegoshareKey,
    stegoshareReadImage: CF_STEGO.stegoshareReadImage,
    stegoshareAssemble: CF_STEGO.stegoshareAssemble,
    jphideFromCoefficients: CF_STEGO.jphideFromCoefficients,
    jphideV05FromCoefficients: CF_STEGO.jphideV05FromCoefficients,
    jphideV05Pass: CF_STEGO.jphideV05Pass,
    jphideFromJpeg: CF_STEGO.jphideFromJpeg,
    jstegFromJpeg: CF_STEGO.jstegFromJpeg,
    jstegBitReader: CF_STEGO.jstegBitReader,
    jstegShellFromJpeg: CF_STEGO.jstegShellFromJpeg,
    jstegShellParse: CF_STEGO.jstegShellParse,
    jstegShellRc4: CF_STEGO.jstegShellRc4,
    f5Sha1: CF_STEGO.f5Sha1,
    f5Random: CF_STEGO.f5Random,
    f5Permutation: CF_STEGO.f5Permutation,
    f5Coefficients: CF_STEGO.f5Coefficients,
    f5FromCoefficients: CF_STEGO.f5FromCoefficients,
    f5FromJpeg: CF_STEGO.f5FromJpeg,
    steghideFromJpeg: CF_STEGO.steghideFromJpeg,
    steghideFromCarrier: CF_STEGO.steghideFromCarrier,
    steghideJpegSamples: CF_STEGO.steghideJpegSamples,
    steghideBmpSamples: CF_STEGO.steghideBmpSamples,
    steghideWavSamples: CF_STEGO.steghideWavSamples,
    steghideAuSamples: CF_STEGO.steghideAuSamples,
    steghideSelector: CF_STEGO.steghideSelector,
    steghideKey: CF_STEGO.steghideKey,
    steghideCrc32: CF_STEGO.steghideCrc32,
    steghideRijndaelDecrypt: CF_STEGO.steghideRijndaelDecrypt,
    steghideTwofishDecrypt: CF_STEGO.steghideTwofishDecrypt,
    steghideTwofishSchedule: CF_STEGO.steghideTwofishSchedule,
    steghideBlowfishDecrypt: CF_STEGO.steghideBlowfishDecrypt,
    steghideCast128Decrypt: CF_STEGO.steghideCast128Decrypt,
    steghideDesDecrypt: CF_STEGO.steghideDesDecrypt,
    steghideTripleDesDecrypt: CF_STEGO.steghideTripleDesDecrypt,
    steghideRc2Decrypt: CF_STEGO.steghideRc2Decrypt,
    steghideArcfourDecrypt: CF_STEGO.steghideArcfourDecrypt,
    steghideCast256Decrypt: CF_STEGO.steghideCast256Decrypt,
    steghideGostDecrypt: CF_STEGO.steghideGostDecrypt,
    steghideLoki97Decrypt: CF_STEGO.steghideLoki97Decrypt,
    steghideSaferPlusDecrypt: CF_STEGO.steghideSaferPlusDecrypt,
    steghideSerpentDecrypt: CF_STEGO.steghideSerpentDecrypt,
    steghideXteaDecrypt: CF_STEGO.steghideXteaDecrypt,
    steghideWakeDecrypt: CF_STEGO.steghideWakeDecrypt,
    steghideEnigmaDecrypt: CF_STEGO.steghideEnigmaDecrypt,
    steghideThreewayDecrypt: CF_STEGO.steghideThreewayDecrypt,
    steghideSaferSk64Decrypt: CF_STEGO.steghideSaferSk64Decrypt,
    steghideSaferSk128Decrypt: CF_STEGO.steghideSaferSk128Decrypt,
    steghidePanamaDecrypt: CF_STEGO.steghidePanamaDecrypt,
    silentEyeReadBmp: CF_STEGO.silentEyeReadBmp,
    silentEyeBmpFromBytes: CF_STEGO.silentEyeBmpFromBytes,
    silentEyeWavFromBytes: CF_STEGO.silentEyeWavFromBytes,
    silentEyeParseData: CF_STEGO.silentEyeParseData,
    silentEyeUncompress: CF_STEGO.silentEyeUncompress,
    silentEyeAesDecrypt: CF_STEGO.silentEyeAesDecrypt,
    silentEyeJpegStegoTable: CF_STEGO.silentEyeJpegStegoTable,
    silentEyeJpegFromRgba: CF_STEGO.silentEyeJpegFromRgba,
    revealPngPalette: CF_STEGO.revealPngPalette,
    stegpyExtract: CF_STEGO.stegpyExtract,
    stegpyVideoParseMp4: CF_STEGO.stegpyVideoParseMp4,
    stegpyVideoLumaBits: CF_STEGO.stegpyVideoLumaBits,
    stegpyFromJpeg: CF_STEGO.stegpyFromJpeg,
    stegpyJpegValues: CF_STEGO.stegpyJpegValues,
    stegpyDecodeFixed: CF_STEGO.stegpyDecodeFixed,
    stegpyFernetOpen: CF_STEGO.stegpyFernetOpen,
    stegpyBase64UrlDecode: CF_STEGO.stegpyBase64UrlDecode,
    snowExtract: CF_STEGO.snowExtract,
    extractGifshuffle: CF_STEGO.extractGifshuffle,
    extractZwspSteg: CF_STEGO.extractZwspSteg,
    zwspStegMode: CF_STEGO.zwspStegMode,
    zwspStegDecode: CF_STEGO.zwspStegDecode,
    extractSteg: CF_STEGO.extractSteg,
    extractPdfStego: CF_STEGO.extractPdfStego,
    extractPdfHide: CF_STEGO.extractPdfHide,
    pdfHidePythonRandom: CF_STEGO.pdfHidePythonRandom,
    wavStegParse: CF_STEGO.wavStegParse,
    wavStegFromWav: CF_STEGO.wavStegFromWav,
    extractHiddenWave: CF_STEGO.extractHiddenWave,
    extractStegano: CF_STEGO.extractStegano,
    extractWbStego: CF_STEGO.extractWbStego,
    extractStegCloak: CF_STEGO.extractStegCloak,
    stegcloakDetach: CF_STEGO.stegcloakDetach,
    stegcloakExpand: CF_STEGO.stegcloakExpand,
    stegcloakData: CF_STEGO.stegcloakData,
    stegcloakAesCtr: CF_STEGO.stegcloakAesCtr,
    lzutf8Decompress: CF_STEGO.lzutf8Decompress,
    pbkdf2Sha512: CF_STEGO.pbkdf2Sha512,
    steganoGenerator: CF_STEGO.steganoGenerator,
    extractLsbFamily: CF_STEGO.extractLsbFamily,
    extractDeepSound: CF_STEGO.extractDeepSound,
    deepSoundParseWav: CF_STEGO.deepSoundParseWav,
    deepSoundParseCarrier: CF_STEGO.deepSoundParseCarrier,
    deepSoundFindHeader: CF_STEGO.deepSoundFindHeader,
    flacDecode: CF_STEGO.flacDecode,
    apeDecode: CF_STEGO.apeDecode,
    snowIceKey: CF_STEGO.snowIceKey,
    snowIceEncryptBlock: CF_STEGO.snowIceEncryptBlock,
    lzo1xDecompress: CF_STEGO.lzo1xDecompress,
    bfExpandKey: CF_STEGO.bfExpandKey,
    bfEncryptBytes: CF_STEGO.bfEncryptBytes,
    bfDecryptBytes: CF_STEGO.bfDecryptBytes,
    bfDecryptNativeLE: CF_STEGO.bfDecryptNativeLE
};
` : "";
    return `/* CipherFlow steganography operations — generated by dev/stego/payload.mjs. Do not edit. */
(function () {
'use strict';
${runtime}
${hideBodies ? `
// The Hide bodies, emitted from dev/stego/ops-hide.mjs.
CF_HIDE.setBodies({
${hideBodies}
});
` : ""}var CF_MODULE = ${JSON.stringify(MODULE_NAME)};
var CF_SPECS = [
${specs.map(spec => `    {
        name: ${JSON.stringify(spec.name)},
        group: ${JSON.stringify(spec.group)},
        description: ${JSON.stringify(spec.description)},
        args: ${JSON.stringify(spec.args)},
        inputType: ${JSON.stringify(spec.inputType)},
        outputType: ${JSON.stringify(spec.outputType)},
        run: ${spec.run}
    }`).join(",\n")}
];
var CF_REGISTRY = (self.OpModules = self.OpModules || {});
var CF_CONFIG = (self.OperationConfig = self.OperationConfig || {});
// Inherit the engine's own Operation base class when it is present, so the
// argument plumbing and presentation behave like a built-in operation. The Node
// self-test has no engine loaded and falls back to a minimal stand-in.
var CF_Base = (function () {
    try {
        var modules = CF_REGISTRY.Default || {};
        var names = Object.keys(modules);
        for (var i = 0; i < names.length; i++) {
            var cls = modules[names[i]];
            if (typeof cls !== "function") continue;
            var parent = Object.getPrototypeOf(cls);
            if (typeof parent === "function" && parent !== Function.prototype) return parent;
        }
    } catch (err) { /* fall through to the stand-in */ }
    return class {
        present(value) { return value; }
    };
})();
function cfMakeClass(spec) {
    return class CipherFlowStegoOp extends CF_Base {
        constructor() {
            super();
            this.name = spec.name;
            this.module = CF_MODULE;
            this.inputType = spec.inputType;
            this.outputType = spec.outputType;
            this.args = spec.args;
        }
        run(input, args) {
            return spec.run(input, args || []);
        }
    };
}
var CF_CLASSES = {};
for (var s = 0; s < CF_SPECS.length; s++) {
    var spec = CF_SPECS[s];
    CF_CLASSES[spec.name] = cfMakeClass(spec);
    CF_CONFIG[spec.name] = {
        module: CF_MODULE,
        name: spec.name,
        description: spec.description,
        inputType: spec.inputType,
        outputType: spec.outputType,
        args: spec.args,
        flowControl: false
    };
}
CF_REGISTRY[CF_MODULE] = CF_CLASSES;
${internals}})();
`;
}
