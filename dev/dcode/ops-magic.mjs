/* CipherFlow's own Magic operation -----------------------------------------------
 * Magic is not a transform: the host page intercepts this node, runs every other
 * operation in the library over its input inside the engine worker, scores the
 * results and lists up to as many as the node asks for (see the Magic section of
 * dev/app.js). The operation below exists so the node has metadata, a palette entry and a harmless
 * fallback: if it is ever run directly it simply passes its input through.
 */

const GROUP = "CipherFlow · Magic";

export const ops = [
    {
        name: "Magic",
        host: true,
        group: GROUP,
        description: "Runs only the operations that can read the input and ranks what comes back. Typed or computed text is swept by the cipher library — the Caesar shifts from 1 to 25, the Affine and Rail Fence key spaces, and the rest — plus every keyed cipher when a Key is supplied. A text file is swept by that same cipher pass and by the text steganography decoders; a binary file is swept only by the extractors that read its carrier, each with its own tool, algorithm and bit-depth choices. The two kinds never mix, so a ciphertext is never handed to a carrier decoder that can only refuse it and a carrier is never buried under cipher guesses. A failed operation is never a result: its error is recorded and its untouched input is not scored. Each success is scored on how much it reads like real output — printable characters, English letter frequencies, common letter pairs, dictionary words, word shape and structure — with JSON, documents, PEM envelopes, file signatures, URLs, addresses and timestamps counting as structure. Encoders, results with no real words and very short results are capped. Findings come first, then only the plausible runners-up; Show top is an upper bound, so a sweep with three useful rows returns three. Encoders are off by default because they only restate the input; Include encoders adds them below the decodes, still capped at 30. Show top, Scope, Include slow operations, Key and Include encoders are the five options: Scope chooses all modules, only loaded modules or only the core set; slow, random or network operations run only with Include slow operations; analysis and chart operations are never probed, and brute-force tables are never offered. Two operations that land on the same text share one row, and clicking a row sends its output downstream.",
        args: [
            {name: "Show top", type: "number", value: 10},
            {name: "Scope", type: "option", value: ["Everything (loads every module)", "Loaded modules only", "Core module only"]},
            {name: "Include slow operations", type: "boolean", value: false},
            // A key the sweep may use. Left empty, Magic runs exactly as it always did; wired
            // or typed, the keyed ciphers are swept with it as well (see runMagicNode).
            {name: "Key", type: "string", value: ""},
            // Off by default: an encoder only restates the input. Switch it on to see them.
            {name: "Include encoders", type: "boolean", value: false}
        ],
        run: (input, args) => input
    }
];

export const pairs = [];
export const checks = [];
