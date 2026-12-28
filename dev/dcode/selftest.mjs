/* Runs every dCode recreation in Node, exactly as the worker will ------------------
 * The generated module text is evaluated with a stub `self`, the operation classes
 * are instantiated through the same registry lookup the engine uses, and each
 * known-answer check plus each encode/decode roundtrip is executed. This is the
 * fast development loop for the cipher algorithms: `node dev/dcode/selftest.mjs`.
 */
import {MODULE_NAME, allChecks, allLegacy, allOps, allPairs, renderModule} from "./payload.mjs";

const source = renderModule();
globalThis.self = {OperationConfig: {}, OpModules: {}, postMessage() {}};
(0, eval)(source);

const registry = globalThis.self.OpModules[MODULE_NAME];
if (!registry) throw new Error("The generated module did not register any operations.");
const config = globalThis.self.OperationConfig;

const byName = new Map(allOps().map(spec => [spec.name, spec]));
const legacy = allLegacy();

function argDefault(arg) {
    if (Array.isArray(arg.value)) {
        const index = Number.isInteger(arg.defaultIndex) ? arg.defaultIndex : 0;
        const selected = arg.value[index] != null ? arg.value[index] : arg.value[0];
        return selected && typeof selected === "object" ? (selected.value != null ? selected.value : selected.name) : selected;
    }
    return arg.value;
}
function argsFor(spec, overrides = {}, direction = "") {
    const values = spec.args.map(argDefault);
    const info = direction && spec.directions && spec.directions[direction];
    if (info) {
        (info.args || []).forEach((name, i) => {
            const idx = spec.args.findIndex(arg => arg.name === name);
            if (idx >= 0) values[idx] = info.defaults[i];
        });
    }
    for (const [name, value] of Object.entries(overrides || {})) {
        const idx = spec.args.findIndex(arg => arg.name === name);
        if (idx >= 0) values[idx] = value;
    }
    if (direction) {
        const dirIdx = spec.args.findIndex(arg => arg.name === "Direction");
        if (dirIdx >= 0) values[dirIdx] = direction;
    }
    return values;
}

function call(name, input, overrides = {}) {
    const leg = legacy[name] || null;
    const targetName = leg ? leg.op : name;
    const spec = byName.get(targetName);
    if (!spec) throw new Error(`Unknown operation ${name}`);
    const cls = registry[targetName];
    if (!cls) throw new Error(`${targetName} was not registered by the module`);
    return new cls().run(String(input), argsFor(spec, overrides, leg ? leg.direction : ""));
}

const filter = process.argv[2] || "";
let failures = 0;
let executed = 0;

function report(kind, name, detail) {
    failures++;
    console.log(`FAIL  [${kind}] ${name}\n      ${detail}`);
}

console.log(`module: ${MODULE_NAME} — ${allOps().length} operations, ${allChecks().length} known-answer checks`);

for (const check of allChecks()) {
    if (filter && !check.name.toLowerCase().includes(filter.toLowerCase())) continue;
    executed++;
    let actual;
    try {
        actual = call(check.name, check.input, check.args || {});
    } catch (err) {
        report("check", check.name, `threw ${err.message}`);
        continue;
    }
    if (actual !== check.expected) {
        report("check", check.name, `input ${JSON.stringify(check.input)} args ${JSON.stringify(check.args)} → ${JSON.stringify(actual)}, expected ${JSON.stringify(check.expected)}`);
    }
}

const SAMPLE = "Attack at dawn 13 times, node editor! Café";
for (const pair of allPairs()) {
    if (filter && !pair.id.includes(filter.toLowerCase())) continue;
    executed++;
    const encLeg = legacy[pair.encode] || null;
    const encNames = encLeg ? encLeg.args : (byName.get(pair.encode)?.args || []).map(arg => arg.name);
    const overrides = {};
    encNames.forEach((name, i) => { overrides[name] = pair.args[i]; });
    const sample = pair.sample || SAMPLE;
    let encoded;
    try {
        encoded = call(pair.encode, sample, overrides);
        const decoded = call(pair.decode, encoded, overrides);
        const expected = pair.expected || sample;
        if (decoded !== expected) {
            report("roundtrip", pair.id, `${JSON.stringify(sample)} → ${JSON.stringify(encoded)} → ${JSON.stringify(decoded)}, expected ${JSON.stringify(expected)}`);
        }
    } catch (err) {
        report("roundtrip", pair.id, `threw ${err.message}`);
    }
}

const checkedNames = new Set([
    ...allChecks().map(c => legacy[c.name]?.op || c.name),
    ...allPairs().flatMap(pair => [pair.encode, pair.decode].map(name => legacy[name]?.op || name))
]);
for (const spec of allOps()) {
    if (!config[spec.name]) report("config", spec.name, "missing from OperationConfig");
    if (!spec.description || spec.description.length < 30) report("config", spec.name, "description is too short");
    if (spec.host) continue;  // host-run operations (Magic) are checked by the page
    if (!checkedNames.has(spec.name)) report("coverage", spec.name, "no known-answer check and no roundtrip pair");
}

console.log(failures ? `\n${failures} problem(s) across ${executed} executed check(s)` : `\nall ${executed} checks passed`);
process.exit(failures ? 1 : 0);
