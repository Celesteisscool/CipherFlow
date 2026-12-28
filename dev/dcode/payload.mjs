/* dCode module payload generator ---------------------------------------------------
 * Turns the operation specs in dev/dcode/ops-*.mjs into the plain script the
 * CyberChef worker evaluates at runtime (see the host hook in dev/build.mjs). The
 * same text is what dev/dcode/selftest.mjs runs in Node, so a cipher can be
 * exercised without launching a browser.
 *
 * The payload has to be self-contained: it may not import anything, because it is
 * delivered to the worker as a string and run with an indirect eval. Operation
 * bodies therefore reference the helpers from dev/dcode/runtime.js, which are
 * embedded at the top of the same script.
 *
 * Pairs whose names differ only by Encode/Decode are collapsed here into a single
 * "Tool (Encode/Decode)" operation with a trailing Direction switch. The old names
 * remain internal implementation bodies and are exported as legacy aliases so
 * saved graphs, recipes and the checks/pairs tables keep working.
 */
import fs from "node:fs";
import * as shift from "./ops-shift.mjs";
import * as transposition from "./ops-transposition.mjs";
import * as polygrammic from "./ops-polygrammic.mjs";
import * as text from "./ops-text.mjs";
import * as cachesleuth from "./ops-cachesleuth.mjs";
import * as cachesleuthCode from "./ops-cachesleuth-code.mjs";
import * as magic from "./ops-magic.mjs";

export const MODULE_NAME = "CipherFlowDcode";
export const BATCHES = [shift, transposition, polygrammic, text, cachesleuth, cachesleuthCode, magic];
// Helper files are concatenated in order; every `run` may use all of them.
export const RUNTIME_FILES = ["runtime.js", "runtime-transposition.js", "runtime-polygrammic.js", "runtime-english.js", "runtime-text.js", "runtime-cachesleuth.js", "runtime-cachesleuth-code.js"];

const DIRECTION_ARG = {name: "Direction", type: "option", value: ["Decode", "Encode"], defaultIndex: 0};

function baseOps() {
    return BATCHES.flatMap(batch => batch.ops || []);
}
function directionWords(name) {
    const encode = /\bEncode\b/.test(name);
    const decode = /\bDecode\b/.test(name);
    if (encode && !decode) return "Encode";
    if (decode && !encode) return "Decode";
    return null;
}
function directionPartner(name) {
    if (/\bEncode\b/.test(name) && !/\bDecode\b/.test(name)) return name.replace(/\bEncode\b/, "Decode");
    if (/\bDecode\b/.test(name) && !/\bEncode\b/.test(name)) return name.replace(/\bDecode\b/, "Encode");
    return null;
}
function toolNameFor(name) {
    return name.replace(/\b(?:Encode|Decode)\b/, "").replace(/\s+/g, " ").trim();
}
function mergedNameFor(name) {
    return `${toolNameFor(name)} (Encode/Decode)`;
}
function argDefault(arg) {
    const value = arg && arg.value;
    if (Array.isArray(value)) {
        const index = Number.isInteger(arg.defaultIndex) ? arg.defaultIndex : 0;
        const selected = value[index] != null ? value[index] : value[0];
        return selected && typeof selected === "object" ? (selected.value != null ? selected.value : selected.name) : selected;
    }
    return value;
}
function mergeArgs(baseArgs, extraArgs) {
    const out = [];
    const byName = new Map();
    for (const arg of baseArgs || []) {
        const copy = JSON.parse(JSON.stringify(arg));
        out.push(copy);
        byName.set(copy.name, copy);
    }
    for (const arg of extraArgs || []) {
        const existing = byName.get(arg.name);
        if (!existing) {
            const copy = JSON.parse(JSON.stringify(arg));
            out.push(copy);
            byName.set(copy.name, copy);
            continue;
        }
        if (existing.type === "option" && Array.isArray(existing.value) && Array.isArray(arg.value)) {
            const seen = new Set(existing.value.map(v => JSON.stringify(v)));
            for (const value of arg.value) {
                const key = JSON.stringify(value);
                if (!seen.has(key)) {
                    seen.add(key);
                    existing.value.push(JSON.parse(JSON.stringify(value)));
                }
            }
        }
    }
    return out;
}

let cachedPlan = null;
function buildPlan() {
    if (cachedPlan) return cachedPlan;
    const raw = baseOps();
    const byName = new Map(raw.map(spec => [spec.name, spec]));
    const consumed = new Set();
    const ops = [];
    const legacy = {};
    for (const spec of raw) {
        if (consumed.has(spec.name)) continue;
        const partnerName = directionPartner(spec.name);
        const partner = partnerName ? byName.get(partnerName) : null;
        if (!partner) {
            ops.push(spec);
            continue;
        }
        consumed.add(spec.name);
        consumed.add(partner.name);
        const encodeSpec = directionWords(spec.name) === "Encode" ? spec : partner;
        const decodeSpec = directionWords(spec.name) === "Decode" ? spec : partner;
        const name = mergedNameFor(decodeSpec.name);
        // The merged argument list starts with the default direction's arguments, then
        // adds any arguments the other direction declares. Shared option lists are unioned.
        const mergedArgs = mergeArgs(decodeSpec.args || [], encodeSpec.args || []);
        mergedArgs.push(Object.assign({}, DIRECTION_ARG, {defaultIndex: 0}));
        const directionInfo = dir => {
            const source = dir === "Encode" ? encodeSpec : decodeSpec;
            const args = source.args || [];
            return {
                op: source.name,
                args: args.map(arg => arg.name),
                defaults: args.map(argDefault),
                run: source.run
            };
        };
        const merged = {
            name,
            group: decodeSpec.group || encodeSpec.group,
            description: `Direction selects Encode or Decode. ${decodeSpec.description || encodeSpec.description || ""}`.trim(),
            args: mergedArgs,
            probeInput: (decodeSpec.probeInput !== undefined ? decodeSpec.probeInput : encodeSpec.probeInput),
            source: decodeSpec.source || encodeSpec.source,
            directions: {
                Decode: directionInfo("Decode"),
                Encode: directionInfo("Encode")
            }
        };
        if (decodeSpec.host || encodeSpec.host) merged.host = true;
        ops.push(merged);
        for (const [oldSpec, dir] of [[decodeSpec, "Decode"], [encodeSpec, "Encode"]]) {
            legacy[oldSpec.name] = {
                op: name,
                direction: dir,
                args: (oldSpec.args || []).map(arg => arg.name)
            };
        }
    }
    cachedPlan = {ops, legacy};
    return cachedPlan;
}

export function allOps() {
    return buildPlan().ops;
}
export function allLegacy() {
    return buildPlan().legacy;
}
export function allPairs() {
    return BATCHES.flatMap(batch => batch.pairs || []);
}
export function allChecks() {
    return BATCHES.flatMap(batch => batch.checks || []);
}

function fnSource(fn) {
    return String(fn);
}

function builtinWrapperSpecs() {
    let meta;
    try {
        meta = JSON.parse(fs.readFileSync(new URL("../meta.json", import.meta.url), "utf8"));
    } catch {
        return [];
    }
    const out = [];
    for (const [name, op] of Object.entries(meta.ops || {})) {
        if (!op || op.module !== MODULE_NAME || !op.targets) continue;
        out.push({
            name,
            description: op.description || "",
            args: op.args || [],
            defaultDirection: op.defaultDirection || "Decode",
            targets: op.targets
        });
    }
    return out;
}

export function renderModule() {
    const runtime = RUNTIME_FILES
        .map(file => fs.readFileSync(new URL("./" + file, import.meta.url), "utf8"))
        .join("\n");
    const ops = allOps();
    const specs = ops.map(spec => {
        if (spec.directions) {
            const dirs = Object.entries(spec.directions).map(([dir, info]) => `            ${JSON.stringify(dir)}: {
                args: ${JSON.stringify(info.args || [])},
                defaults: ${JSON.stringify(info.defaults || [])},
                run: ${fnSource(info.run)}
            }`).join(",\n");
            return `    {
        name: ${JSON.stringify(spec.name)},
        group: ${JSON.stringify(spec.group)},
        description: ${JSON.stringify(spec.description)},
        args: ${JSON.stringify(spec.args || [])},
        run: function (input, args) {
            return cfRunDirection(${JSON.stringify(spec.name)}, input, args);
        },
        directions: {
${dirs}
        }
    }`;
        }
        return `    {
        name: ${JSON.stringify(spec.name)},
        group: ${JSON.stringify(spec.group)},
        description: ${JSON.stringify(spec.description)},
        args: ${JSON.stringify(spec.args || [])},
        run: ${fnSource(spec.run)}
    }`;
    });
    const builtinSpecs = builtinWrapperSpecs();
    const builtinEntries = builtinSpecs.map(spec => `    {
        name: ${JSON.stringify(spec.name)},
        description: ${JSON.stringify(spec.description)},
        args: ${JSON.stringify(spec.args || [])},
        defaultDirection: ${JSON.stringify(spec.defaultDirection)},
        targets: ${JSON.stringify(spec.targets)}
    }`).join(",\n");
    return `/* CipherFlow dCode operations — generated by dev/dcode/payload.mjs. Do not edit. */
(function () {
'use strict';
${runtime}
var CF_MODULE = ${JSON.stringify(MODULE_NAME)};
function cfArgDefault(arg) {
    if (Array.isArray(arg.value)) {
        var index = Number.isInteger(arg.defaultIndex) ? arg.defaultIndex : 0;
        var selected = arg.value[index] != null ? arg.value[index] : arg.value[0];
        return selected && typeof selected === "object" ? (selected.value != null ? selected.value : selected.name) : selected;
    }
    return arg.value;
}
var CF_SPECS = [
${specs.join(",\n")}
];
var CF_BUILTIN_SPECS = [
${builtinEntries}
];
var CF_SPEC_BY_NAME = {};
var CF_BUILTIN_BY_NAME = {};
for (var cfSpecIndex = 0; cfSpecIndex < CF_SPECS.length; cfSpecIndex++) {
    CF_SPEC_BY_NAME[CF_SPECS[cfSpecIndex].name] = CF_SPECS[cfSpecIndex];
}
for (var cfBuiltinIndex = 0; cfBuiltinIndex < CF_BUILTIN_SPECS.length; cfBuiltinIndex++) {
    CF_BUILTIN_BY_NAME[CF_BUILTIN_SPECS[cfBuiltinIndex].name] = CF_BUILTIN_SPECS[cfBuiltinIndex];
}
function cfRunDirection(name, input, args) {
    var spec = CF_SPEC_BY_NAME[name];
    if (!spec || !spec.directions) return null;
    var list = args || [];
    var count = spec.args.length;
    var raw = list.length >= count ? list[count - 1] : "";
    var direction = raw === "Encode" ? "Encode" : raw === "Decode" ? "Decode" : "Decode";
    var target = spec.directions[direction] || spec.directions.Decode;
    var out = [];
    for (var j = 0; j < target.args.length; j++) {
        var argName = target.args[j];
        var idx = -1;
        for (var i = 0; i < spec.args.length - 1; i++) {
            if (spec.args[i].name === argName) { idx = i; break; }
        }
        var value = idx >= 0 ? list[idx] : undefined;
        if (value === undefined || value === null) {
            value = idx >= 0 ? cfArgDefault(spec.args[idx]) : (target.defaults ? target.defaults[j] : undefined);
        }
        out.push(value);
    }
    return target.run(String(input == null ? "" : input), out);
}
function cfDirectionFor(spec, list) {
    var count = spec.args.length;
    var raw = list && list.length >= count ? list[count - 1] : "";
    if (raw && spec.targets && spec.targets[raw]) return raw;
    return spec.defaultDirection;
}
function cfTarget(spec, direction) {
    var target = spec.targets[direction] || spec.targets[spec.defaultDirection];
    var modules = (self.OpModules = self.OpModules || {});
    var mod = modules[target.module];
    var cls = mod && mod[target.op];
    if (typeof cls !== "function") {
        throw new Error("The " + target.module + " module is required for " + spec.name + " (" + target.op + ").");
    }
    return {target: target, instance: new cls()};
}
function cfMappedArgs(spec, target, list) {
    var out = [];
    var names = target.args || [];
    for (var j = 0; j < names.length; j++) {
        var idx = -1;
        for (var i = 0; i < spec.args.length; i++) {
            if (spec.args[i].name === names[j]) { idx = i; break; }
        }
        var value = idx >= 0 && list ? list[idx] : undefined;
        if (value === undefined || value === null) {
            value = target.defaults && target.defaults[j] !== undefined ? target.defaults[j] : (idx >= 0 ? cfArgDefault(spec.args[idx]) : undefined);
        }
        out.push(value);
    }
    return out;
}
function cfRunBuiltin(spec, input, args) {
    var list = args || [];
    var direction = cfDirectionFor(spec, list);
    var resolved = cfTarget(spec, direction);
    var mapped = cfMappedArgs(spec, resolved.target, list);
    return resolved.instance.run(input, mapped);
}
var CF_REGISTRY = (self.OpModules = self.OpModules || {});
var CF_CONFIG = (self.OperationConfig = self.OperationConfig || {});
// Inherit the engine's own Operation base class when it is present, so
// presentType/present() and the argument plumbing behave exactly like the
// built-in operations. The Node self-test has no engine loaded and falls back to
// a minimal stand-in.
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
    return class CipherFlowDcodeOp extends CF_Base {
        constructor() {
            super();
            this.name = spec.name;
            this.module = CF_MODULE;
            this.inputType = "string";
            this.outputType = "string";
            this.args = spec.args;
        }
        run(input, args) {
            return spec.run(String(input == null ? "" : input), args || []);
        }
    };
}
function cfMakeBuiltinClass(spec) {
    return class CipherFlowMergedOp extends CF_Base {
        constructor() {
            super();
            this.name = spec.name;
            this.module = CF_MODULE;
            this.description = spec.description;
            this.args = spec.args;
        }
        cfDirection() {
            return cfDirectionFor(spec, this.ingValues || []);
        }
        get inputType() {
            var target = spec.targets[this.cfDirection()] || spec.targets[spec.defaultDirection];
            return target.inputType;
        }
        get outputType() {
            var target = spec.targets[this.cfDirection()] || spec.targets[spec.defaultDirection];
            return target.outputType;
        }
        get presentType() {
            var target = spec.targets[this.cfDirection()] || spec.targets[spec.defaultDirection];
            return target.outputType;
        }
        run(input, args) {
            return cfRunBuiltin(spec, input, args || this.ingValues || []);
        }
        present(data, args) {
            var list = args || this.ingValues || [];
            var direction = cfDirectionFor(spec, list);
            var resolved = cfTarget(spec, direction);
            var mapped = cfMappedArgs(spec, resolved.target, list);
            if (resolved.instance && typeof resolved.instance.present === "function") {
                return resolved.instance.present(data, mapped);
            }
            return data;
        }
        highlight(pos, args) {
            var list = args || this.ingValues || [];
            var direction = cfDirectionFor(spec, list);
            var resolved = cfTarget(spec, direction);
            var mapped = cfMappedArgs(spec, resolved.target, list);
            if (resolved.instance && typeof resolved.instance.highlight === "function") {
                return resolved.instance.highlight(pos, mapped);
            }
            return false;
        }
        highlightReverse(pos, args) {
            var list = args || this.ingValues || [];
            var direction = cfDirectionFor(spec, list);
            var resolved = cfTarget(spec, direction);
            var mapped = cfMappedArgs(spec, resolved.target, list);
            if (resolved.instance && typeof resolved.instance.highlightReverse === "function") {
                return resolved.instance.highlightReverse(pos, mapped);
            }
            return false;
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
        inputType: "string",
        outputType: "string",
        args: spec.args,
        flowControl: false
    };
}
for (var b = 0; b < CF_BUILTIN_SPECS.length; b++) {
    var bspec = CF_BUILTIN_SPECS[b];
    CF_CLASSES[bspec.name] = cfMakeBuiltinClass(bspec);
    var btarget = bspec.targets[bspec.defaultDirection] || bspec.targets[Object.keys(bspec.targets)[0]];
    CF_CONFIG[bspec.name] = {
        module: CF_MODULE,
        name: bspec.name,
        description: bspec.description,
        inputType: btarget.inputType,
        outputType: btarget.outputType,
        args: bspec.args,
        flowControl: false
    };
}
CF_REGISTRY[CF_MODULE] = CF_CLASSES;
})();
`;
}
