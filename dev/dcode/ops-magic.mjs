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
        description: "Magic finds the single operation that best explains an input and ranks what comes back. It never builds a recipe or chains steps: you pick one row and that result becomes the node's output. Typed or computed text is swept by the cipher library — Caesar shifts, the Affine and Rail Fence key spaces, and the rest — plus every keyed cipher when a Key is supplied. A text file gets that same cipher pass and the text steganography decoders. A binary file is swept only by the extractors that read its carrier, each with its own tool, algorithm and bit-depth choices; the two kinds never mix, so a ciphertext is not handed to a carrier decoder that can only refuse it, and a carrier is not buried under cipher guesses. Search depth is a 1–10 slider. 1 stops after the base pass. 2 adds the deep families only when the base ranking is weak — no reading result clearly better than the input. 3–5 always add them: ROT18 and the other ROT variants, alternate encodings and alphabets, transposition widths, Vigenère and Beaufort key recovery with the common-key and Gronsfeld lists, and the Morse, Bacon and Tap variants. 6–9 add operation-config sweeps for operations whose full combination count fits 8, 16, 32 or 64. 10 is exhaustive: every dropdown value and toggle of every eligible operation is tried, and every combination is tried where the operation has at most 256. A larger space is covered one argument at a time, because the full Cartesian product is astronomical — SIGABA alone has more than 10^22 configurations. The base pass runs the ordinary catalogue once; the deep pass adds only families that fit the input's shape. Each result is scored on how much it reads like real output. English is judged by printable characters, letter frequencies, common letter pairs, dictionary words, word shape and sentence structure. For non-Latin text, Unicode script coherence, shape, structure and entropy are judged instead, and no language label is added. Code and configuration need two independent code signals, and JSON must carry real strings. File signatures, PEM envelopes, documents, URLs, email and IP addresses, and timestamps count as structure. A refusal, an operation's error, or a result with nothing visible in it is dropped; analysis and chart reports are not findings. Every row has a confidence tier. Confirmed is a validated stego extraction or carrier, or a structural, recovered-key or high-scoring plaintext that reads and gains on the input. Likely reads, scores at least 55 and gains on the input. Possible reads and gains but is weaker, or is structural below the Confirmed bar. Runners-up are plausible near misses that are not findings. The list is sorted strictly by score; findings and runners-up fill it up to the requested count, and a warning says when nothing is convincing. Show top is how many rows the card lists, up to 100, so a confident answer does not shorten it, and two operations that land on the same text share one row. The seven options are Show top, Scope, Include slow operations, Key, Include encoders, Search depth and Include stego. Scope chooses every module, only loaded modules or only the core set. Every operation node is swept by default, including the slow, random and network ones, with fifteen exceptions: Syntax highlighter, ROT47 Brute Force, Convert to NATO alphabet, To HTML Entity, Generate Lorem Ipsum, Numberwang, From UNIX Timestamp, Convert data units, CSV to JSON, Automated Validation Test Op, Bombe, Multiple Bombe, Colossus, Raw Inflate and DNS over HTTPS. The first thirteen are never useful as a Magic row. Bombe, Multiple Bombe and Colossus need a crib, rotor wiring and a plugboard that Magic has no fields for, so their defaults only return validation text. Raw Inflate has no header or checksum and can inflate arbitrary text into an unbounded buffer, so it is never swept. DNS over HTTPS needs a network lookup and can stall a sweep. Operations whose output changes between runs are never swept either: random generators, key generation, random salts or IVs, the clock, shuffles and the colour-palette randomiser. Checksum operations are never swept. Turn Include slow operations off to leave the slow, random and network ones out. Include stego controls both the text decoders and the binary extractors; turn it off to keep a carrier away from them. Encoders are swept too, below the decodes and capped at 20, with conversions named To … capped at 15; they are never Confirmed or Likely; turn Include encoders off to hide them. The sweep has no total time cap. The card reports how many operations have run and keeps ranking rows as they arrive; Run becomes Stop while the graph is running, and Stop keeps the rows found so far with a Stopped warning. A worker that goes two minutes without reporting progress is treated as wedged and restarted.",
        args: [
            {name: "Show top", type: "number", value: 10},
            {name: "Scope", type: "option", value: ["Everything (loads every module)", "Loaded modules only", "Core module only"]},
            {name: "Include slow operations", type: "boolean", value: true},
            // A key the sweep may use. Left empty, Magic runs exactly as it always did; wired
            // or typed, the keyed ciphers are swept with it as well (see runMagicNode).
            {name: "Key", type: "string", value: ""},
            // On by default: Magic sweeps every operation, encoders included. Switch it off
            // to keep the encoder nodes out of the sweep and the ranking.
            {name: "Include encoders", type: "boolean", value: true},
            // Appended so saved graphs keep their first five values. 1 is the base pass only;
            // 2 adds the deep pass when the base ranking is weak; 3–5 always run the deep
            // families; 6–9 add progressively wider operation-config sweeps; 10 is the
            // exhaustive sweep. Old Auto/Shallow only/Deep only values migrate in the host.
            {name: "Search depth", type: "range", value: 5, min: 1, max: 10, step: 1},
            // Steganography is on by default because a file input usually needs it. Turning
            // it off keeps a binary carrier away from every extractor.
            {name: "Include stego", type: "boolean", value: true}
        ],
        run: (input, args) => input
    }
];

export const pairs = [];
export const checks = [];
