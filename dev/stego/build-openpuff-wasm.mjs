/* Builds dev/stego/openpuff-crypto.js from the vendored tweqx/libObfuscate C source.
 *
 *   node dev/stego/build-openpuff-wasm.mjs
 *
 * Requires clang and wasm-ld with wasm32 support. The normal dev/build.mjs does not
 * run this script; the generated openpuff-crypto.js is committed.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASE = path.join(ROOT, "dev/stego/openpuff-libobfuscate");
const OUT = path.join(ROOT, "dev/stego/openpuff-crypto.js");
const SOURCE_COMMIT = "4fe7c5a9c3e19606d05a1bed39ce01d06c27eade";

// Rename the upstream libObfuscate entry points while compiling, so the exported
// C ABI helpers in shim/openpuff_glue.c can keep the names listed in the plan.
const RENAMED = [
    "Multi_setkey",
    "Multi_CBC_encrypt",
    "Multi_CBC_decrypt",
    "Scramble_seed",
    "Seg_scramble",
    "Seg_descramble",
    "Scramble_end",
    "CSPRNG_set_seed",
    "CSPRNG_get_byte",
    "CSPRNG_get_word",
    "CSPRNG_get_dword",
    "CSPRNG_array_init",
];

const EXPORTED_FUNCTIONS = [
    "cf_alloc",
    "cf_free",
    "cf_multi_ctx_size",
    "cf_scramble_ctx_size",
    "cf_csprng_ctx_size",
    "Multi_setkey",
    "Multi_CBC_encrypt",
    "Multi_CBC_decrypt",
    "Scramble_seed",
    "Seg_scramble",
    "Seg_descramble",
    "Scramble_end",
    "CSPRNG_set_seed",
    "CSPRNG_get_byte",
    "CSPRNG_get_word",
    "CSPRNG_get_dword",
    "CSPRNG_array_init",
];

const WRAPPER = `var CF_OPENPUFF_CRYPTO = (function () {
    "use strict";
    var HASH_SHA512 = 0;
    var HASH_SKEIN512 = 3;
    var BASE64 = [
__BASE64__
    ].join("");
    var cachedModule = null;
    var encoder = (typeof TextEncoder !== "undefined") ? new TextEncoder() : null;

    function decodeBase64(text) {
        var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        var padding = 0;
        if (text.length >= 2 && text.charAt(text.length - 1) === "=") padding++;
        if (text.length >= 2 && text.charAt(text.length - 2) === "=") padding++;
        var out = new Uint8Array(((text.length * 3) >> 2) - padding);
        var outPos = 0;
        var buffer = 0;
        var bits = 0;
        for (var i = 0; i < text.length; i++) {
            var ch = text.charAt(i);
            if (ch === "=") break;
            var value = alphabet.indexOf(ch);
            if (value < 0) continue;
            buffer = (buffer << 6) | value;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out[outPos++] = (buffer >> bits) & 0xff;
            }
        }
        if (outPos !== out.length) return out.subarray(0, outPos);
        return out;
    }

    function getModule() {
        if (!cachedModule) {
            var bytes = decodeBase64(BASE64);
            cachedModule = new WebAssembly.Module(bytes);
        }
        return cachedModule;
    }

    function toBytes(value, label) {
        if (value instanceof Uint8Array) return value;
        if (value instanceof ArrayBuffer) return new Uint8Array(value);
        if (ArrayBuffer.isView(value)) {
            return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        }
        if (Array.isArray(value)) return Uint8Array.from(value);
        throw new TypeError("OpenPuff crypto: " + label + " must be bytes");
    }

    function passwordBytes(value, label) {
        var bytes;
        if (typeof value === "string") {
            if (encoder) {
                bytes = encoder.encode(value);
            } else {
                var chars = [];
                for (var i = 0; i < value.length; i++) {
                    var code = value.charCodeAt(i);
                    if (code > 0xff) throw new Error("OpenPuff crypto: " + label + " is not byte text");
                    chars.push(code);
                }
                bytes = new Uint8Array(chars);
            }
        } else {
            bytes = toBytes(value, label);
        }
        if (bytes.length > 32) {
            throw new Error("OpenPuff crypto: " + label + " length must be 0-32 bytes");
        }
        for (var j = 0; j < bytes.length; j++) {
            if (bytes[j] === 0) {
                throw new Error("OpenPuff crypto: " + label + " must not contain NUL");
            }
        }
        return bytes;
    }

    function ivsBytes(value) {
        var bytes = toBytes(value, "ivs256");
        if (bytes.length !== 256) {
            throw new Error("OpenPuff crypto: ivs256 must be 256 bytes");
        }
        return bytes;
    }

    function toNonce(value) {
        if (typeof value !== "number" || !isFinite(value) || Math.floor(value) !== value ||
            value < 0 || value > 0xffffffff) {
            throw new TypeError("OpenPuff crypto: nonce must be an unsigned 32-bit integer");
        }
        return value >>> 0;
    }

    function Engine(instance) {
        this._exports = instance.exports;
        this._memory = instance.exports.memory;
    }

    Engine.prototype._allocBytes = function (bytes) {
        var len = bytes ? bytes.length : 0;
        var ptr = this._exports.cf_alloc(len || 1);
        if (!ptr) throw new Error("OpenPuff crypto: out of memory");
        if (len) new Uint8Array(this._memory.buffer, ptr, len).set(bytes);
        return ptr;
    };

    Engine.prototype._check = function (status, operation) {
        if (status === 0) return;
        var reason = status === 1 ? "out of memory" : status === 2 ? "invalid argument" : status === 3 ? "stopped" : "error " + status;
        throw new Error("OpenPuff crypto: " + operation + " failed (" + reason + ")");
    };

    Engine.prototype._multi = function (data, ivs256, passwordA, passwordB, nonce, decrypt) {
        var bytes = toBytes(data, "data");
        if (bytes.length % 16 !== 0) {
            throw new Error("OpenPuff crypto: data length must be a multiple of 16 bytes");
        }
        var ivs = ivsBytes(ivs256);
        var passA = passwordBytes(passwordA, "passwordA");
        var passB = passwordBytes(passwordB, "passwordB");
        var nonceValue = toNonce(nonce);
        if (bytes.length === 0) return new Uint8Array(0);
        var ex = this._exports;
        var ctx = 0, dataPtr = 0, ivPtr = 0, aPtr = 0, bPtr = 0;
        try {
            ctx = ex.cf_alloc(ex.cf_multi_ctx_size());
            if (!ctx) throw new Error("OpenPuff crypto: out of memory");
            dataPtr = this._allocBytes(bytes);
            ivPtr = this._allocBytes(ivs);
            aPtr = this._allocBytes(passA);
            bPtr = this._allocBytes(passB);
            var status = ex.Multi_setkey(ctx, ivPtr, aPtr, passA.length, bPtr, passB.length, nonceValue);
            this._check(status, "Multi_setkey");
            status = decrypt
                ? ex.Multi_CBC_decrypt(ctx, bytes.length, dataPtr)
                : ex.Multi_CBC_encrypt(ctx, bytes.length, dataPtr);
            this._check(status, decrypt ? "Multi_CBC_decrypt" : "Multi_CBC_encrypt");
            return new Uint8Array(new Uint8Array(this._memory.buffer, dataPtr, bytes.length));
        } finally {
            if (dataPtr) ex.cf_free(dataPtr);
            if (ivPtr) ex.cf_free(ivPtr);
            if (aPtr) ex.cf_free(aPtr);
            if (bPtr) ex.cf_free(bPtr);
            if (ctx) ex.cf_free(ctx);
        }
    };

    Engine.prototype.multiEncrypt = function (data, ivs256, passwordA, passwordB, nonce) {
        return this._multi(data, ivs256, passwordA, passwordB, nonce, false);
    };

    Engine.prototype.multiDecrypt = function (data, ivs256, passwordA, passwordB, nonce) {
        return this._multi(data, ivs256, passwordA, passwordB, nonce, true);
    };

    Engine.prototype._scramble = function (data, password, nonce, descramble) {
        var bytes = toBytes(data, "data");
        var pass = passwordBytes(password, "password");
        var nonceValue = toNonce(nonce);
        if (bytes.length === 0) return new Uint8Array(0);
        var ex = this._exports;
        var ctx = 0, dataPtr = 0, passPtr = 0, seeded = false;
        try {
            ctx = ex.cf_alloc(ex.cf_scramble_ctx_size());
            if (!ctx) throw new Error("OpenPuff crypto: out of memory");
            dataPtr = this._allocBytes(bytes);
            passPtr = this._allocBytes(pass);
            var status = ex.Scramble_seed(ctx, bytes.length, passPtr, pass.length, nonceValue);
            this._check(status, "Scramble_seed");
            seeded = true;
            status = descramble ? ex.Seg_descramble(ctx, dataPtr) : ex.Seg_scramble(ctx, dataPtr);
            this._check(status, descramble ? "Seg_descramble" : "Seg_scramble");
            return new Uint8Array(new Uint8Array(this._memory.buffer, dataPtr, bytes.length));
        } finally {
            if (ctx && seeded) ex.Scramble_end(ctx);
            if (dataPtr) ex.cf_free(dataPtr);
            if (passPtr) ex.cf_free(passPtr);
            if (ctx) ex.cf_free(ctx);
        }
    };

    Engine.prototype.scramble = function (data, password, nonce) {
        return this._scramble(data, password, nonce, false);
    };

    Engine.prototype.descramble = function (data, password, nonce) {
        return this._scramble(data, password, nonce, true);
    };

    Engine.prototype.newCsprng = function (hashName, password, nonce) {
        var name = String(hashName).toUpperCase();
        var hashEnum;
        if (name === "SHA512") hashEnum = HASH_SHA512;
        else if (name === "SKEIN512") hashEnum = HASH_SKEIN512;
        else throw new Error("OpenPuff crypto: unsupported hash " + hashName);
        var pass = passwordBytes(password, "password");
        var nonceValue = toNonce(nonce);
        var ex = this._exports;
        var ctx = ex.cf_alloc(ex.cf_csprng_ctx_size());
        if (!ctx) throw new Error("OpenPuff crypto: out of memory");
        var passPtr = 0;
        try {
            passPtr = this._allocBytes(pass);
            ex.CSPRNG_set_seed(ctx, hashEnum, passPtr, pass.length, nonceValue);
        } catch (err) {
            ex.cf_free(ctx);
            throw err;
        } finally {
            if (passPtr) ex.cf_free(passPtr);
        }
        return {
            nextByte: function () {
                return ex.CSPRNG_get_byte(ctx) & 0xff;
            },
            nextWord: function () {
                return ex.CSPRNG_get_word(ctx) & 0xffff;
            },
            nextDword: function () {
                return ex.CSPRNG_get_dword(ctx) >>> 0;
            }
        };
    };

    async function create() {
        var module = getModule();
        var instance = new WebAssembly.Instance(module, {});
        return new Engine(instance);
    }

    return { create: create };
})();
`;

function main() {
    const includeDir = path.join(BASE, "include");
    const shimDir = path.join(BASE, "shim");
    const srcDir = path.join(BASE, "src");
    const sources = fs.readdirSync(srcDir).filter((name) => name.endsWith(".c")).sort()
        .map((name) => path.join(srcDir, name));
    sources.push(path.join(shimDir, "shims.c"));
    sources.push(path.join(shimDir, "openpuff_glue.c"));

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cf-openpuff-wasm-"));
    try {
        const objects = [];
        const common = [
            "--target=wasm32",
            "-Oz",
            "-nostdlib",
            "-ffreestanding",
            "-fno-builtin",
            "-ffunction-sections",
            "-fdata-sections",
            "-I", includeDir,
            "-I", shimDir,
            ...RENAMED.map((name) => `-D${name}=libObfuscate_${name}`),
        ];
        for (const source of sources) {
            const object = path.join(tmpDir, path.basename(source, ".c") + ".o");
            execFileSync("clang", [...common, "-c", source, "-o", object], { cwd: ROOT, stdio: "inherit" });
            objects.push(object);
        }

        const wasmPath = path.join(tmpDir, "openpuff-crypto.wasm");
        const linkArgs = [
            "--no-entry",
            "--export-memory",
            "--gc-sections",
            ...EXPORTED_FUNCTIONS.map((name) => `--export=${name}`),
            "-o", wasmPath,
            ...objects,
        ];
        execFileSync("wasm-ld", linkArgs, { cwd: ROOT, stdio: "inherit" });

        const wasm = fs.readFileSync(wasmPath);
        const module = new WebAssembly.Module(wasm);
        const imports = WebAssembly.Module.imports(module);
        if (imports.length) {
            throw new Error("WASM module has imports: " + imports.map((item) => item.module + "." + item.name).join(", "));
        }
        const exports = WebAssembly.Module.exports(module).map((item) => item.name);
        const requiredExports = ["memory", ...EXPORTED_FUNCTIONS];
        for (const name of requiredExports) {
            if (!exports.includes(name)) throw new Error("WASM module is missing export: " + name);
        }

        const wasmSha = crypto.createHash("sha256").update(wasm).digest("hex");
        const header = `/* CipherFlow OpenPuff crypto bridge — generated by dev/stego/build-openpuff-wasm.mjs. Do not edit.
 * Source: tweqx/libObfuscate commit ${SOURCE_COMMIT} (vendored under dev/stego/openpuff-libobfuscate/).
 * License: EmbeddedSW libObfuscate v2.00, LGPL-3.0 (see LICENSES/LGPL-3.0.txt); tweqx POSIX/GPL-3.0
 * modifications (see dev/stego/openpuff-libobfuscate/COPYING and README.md).
 * WASM: ${wasm.length} bytes, SHA-256 ${wasmSha}; no imports.
 */
`;
        const b64 = wasm.toString("base64");
        const b64Lines = (b64.match(/.{1,100}/g) || []).map((line) => `        "${line}"`).join(",\n");
        const wrapper = WRAPPER.replace("__BASE64__", b64Lines);
        fs.writeFileSync(OUT, header + wrapper);
        console.log(`wrote dev/stego/openpuff-crypto.js (wasm ${wasm.length} bytes, sha256 ${wasmSha})`);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

main();
