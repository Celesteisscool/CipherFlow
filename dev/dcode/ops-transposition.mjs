/* dCode transposition ciphers ----------------------------------------------------
 * Recreated from the published descriptions on dcode.fr: columnar transposition
 * (padded and irregular), Cadenus, Phillips, AMSCO, Redefence, Skip, Scytale,
 * Spiral and the turning grille. Myszkowski and Route are deliberately absent:
 * dCode has no page for Myszkowski, and the Route tool depends on an arbitrary
 * write/read path that cannot be reproduced without its path notation.
 */

const GROUP = "dCode · Transposition";

export const ops = [
    {
        name: "Columnar Transposition Encode (padded)",
        group: GROUP,
        description: "Columnar transposition with filler padding: the message is written in rows under the keyword, the last row is padded with the filler character, and the columns are read out in alphabetical order of the keyword letters. The Mode dropdown can also write by columns or read by rows.",
        args: [
            {name: "Key", type: "string", value: "COL"},
            {name: "Filler", type: "string", value: "X"},
            {name: "Keep punctuation", type: "boolean", value: true},
            {name: "Mode", type: "option", value: ["Write by rows, read by columns (by default)", "Write by rows, read by rows", "Write by columns, read by rows", "Write by columns, read by columns"]}
        ],
        run: (input, args) => transColumnarEncode(input, cfKeyLetters(args[0]).join("") || "A", cfChar(args[1], "X"), true, args[2] !== false, cfOption(args[3], ["Write by rows, read by columns (by default)", "Write by rows, read by rows", "Write by columns, read by rows", "Write by columns, read by columns"], "Write by rows, read by columns (by default)"))
    },
    {
        name: "Columnar Transposition Decode (padded)",
        group: GROUP,
        description: "Inverse of the padded columnar transposition: the ciphertext is dealt back into the columns in keyword order and the grid is read in the writing direction. Use the same Mode as the encoder.",
        args: [
            {name: "Key", type: "string", value: "COL"},
            {name: "Filler", type: "string", value: "X"},
            {name: "Keep punctuation", type: "boolean", value: true},
            {name: "Mode", type: "option", value: ["Write by rows, read by columns (by default)", "Write by rows, read by rows", "Write by columns, read by rows", "Write by columns, read by columns"]}
        ],
        run: (input, args) => transColumnarDecode(input, cfKeyLetters(args[0]).join("") || "A", cfChar(args[1], "X"), true, cfOption(args[3], ["Write by rows, read by columns (by default)", "Write by rows, read by rows", "Write by columns, read by rows", "Write by columns, read by columns"], "Write by rows, read by columns (by default)"))
    },
    {
        name: "Columnar Transposition Encode (irregular)",
        group: GROUP,
        description: "Columnar transposition without padding (dCode's \"Transposition Cipher\"): empty cells of the last row are skipped when the columns are read, so the ciphertext keeps the plaintext length.",
        args: [
            {name: "Key", type: "string", value: "CODE"},
            {name: "Keep punctuation", type: "boolean", value: true}
        ],
        run: (input, args) => transColumnarEncode(input, cfKeyLetters(args[0]).join("") || "A", "", false, args[1] !== false)
    },
    {
        name: "Columnar Transposition Decode (irregular)",
        group: GROUP,
        description: "Inverse of the unpadded columnar transposition.",
        args: [
            {name: "Key", type: "string", value: "CODE"},
            {name: "Keep punctuation", type: "boolean", value: true}
        ],
        run: (input, args) => transColumnarDecode(input, cfKeyLetters(args[0]).join("") || "A", "", false, args[1] !== false)
    },
    {
        name: "AMSCO Cipher Encode",
        group: GROUP,
        description: "AMSCO transposition: cells are filled row-wise with alternating group sizes (the cut sequence, normally 1,2), then the columns are read in keyword order. No padding is added.",
        args: [
            {name: "Key", type: "string", value: "KEY"},
            {name: "Cut sequence", type: "string", value: "1,2"}
        ],
        run: (input, args) => amscoEncode(input, cfKeyLetters(args[0]).join("") || "A", cfCuts(args[1]))
    },
    {
        name: "AMSCO Cipher Decode",
        group: GROUP,
        description: "AMSCO decoder: the cell sizes are recomputed from the cut sequence and the letters are dealt back into the grid.",
        args: [
            {name: "Key", type: "string", value: "KEY"},
            {name: "Cut sequence", type: "string", value: "1,2"}
        ],
        run: (input, args) => amscoDecode(input, cfKeyLetters(args[0]).join("") || "A", cfCuts(args[1]))
    },
    {
        name: "Redefence Cipher Encode",
        group: GROUP,
        description: "Redefence (keyed rail fence): the message is written in a zig-zag across as many rails as the key has letters, then the rails are read out in alphabetical order of the key letters.",
        args: [
            {name: "Key", type: "string", value: "ZIG"},
            {name: "Keep punctuation", type: "boolean", value: true}
        ],
        run: (input, args) => redefenceEncode(input, cfKeyLetters(args[0]).join("") || "A", args[1])
    },
    {
        name: "Redefence Cipher Decode",
        group: GROUP,
        description: "Redefence decoder: the rails are refilled in key order and the zig-zag is walked again.",
        args: [
            {name: "Key", type: "string", value: "ZIG"},
            {name: "Keep punctuation", type: "boolean", value: true}
        ],
        run: (input, args) => redefenceDecode(input, cfKeyLetters(args[0]).join("") || "A", args[1])
    },
    {
        name: "Skip Cipher Encode",
        group: GROUP,
        description: "Skip / jump cipher: starting at the given index, every n-th character is taken, wrapping around the text. With a skip value coprime with the length this is a complete permutation; otherwise the walk steps on to the next free slot.",
        args: [
            {name: "Skip", type: "number", value: 3},
            {name: "Start index", type: "number", value: 0},
            {name: "Ignore punctuation", type: "boolean", value: false}
        ],
        run: (input, args) => skipEncode(input, cfNumber(args[0], 3), cfNumber(args[1], 0), args[2] === true)
    },
    {
        name: "Skip Cipher Decode",
        group: GROUP,
        description: "Skip decoder: the same walk rebuilds the original order.",
        args: [
            {name: "Skip", type: "number", value: 3},
            {name: "Start index", type: "number", value: 0},
            {name: "Ignore punctuation", type: "boolean", value: false}
        ],
        run: (input, args) => skipDecode(input, cfNumber(args[0], 3), cfNumber(args[1], 0), args[2] === true)
    },
    {
        name: "Scytale Cipher Encode",
        group: GROUP,
        description: "Scytale: the message is wrapped around a rod with the given number of letters per turn and then read down the columns.",
        args: [
            {name: "Letters per turn", type: "number", value: 3},
            {name: "Filler", type: "string", value: "_"},
            {name: "Keep punctuation", type: "boolean", value: true},
            {name: "Size mode", type: "option", value: ["Number of letters per turn of band", "Number of turns of the band"]}
        ],
        run: (input, args) => scytaleEncode(input, cfNumber(args[0], 3), cfChar(args[1], "_"), cfOption(args[3], ["Number of letters per turn of band", "Number of turns of the band"], "Number of letters per turn of band"), args[2] !== false)
    },
    {
        name: "Scytale Cipher Decode",
        group: GROUP,
        description: "Scytale decoder: the columns are refilled and read row-wise, then trailing filler is removed.",
        args: [
            {name: "Letters per turn", type: "number", value: 3},
            {name: "Filler", type: "string", value: "_"},
            {name: "Keep punctuation", type: "boolean", value: true},
            {name: "Size mode", type: "option", value: ["Number of letters per turn of band", "Number of turns of the band"]}
        ],
        run: (input, args) => scytaleDecode(input, cfNumber(args[0], 3), cfChar(args[1], "_"), cfOption(args[3], ["Number of letters per turn of band", "Number of turns of the band"], "Number of letters per turn of band"), args[2] !== false)
    },
    {
        name: "Spiral Cipher Encode",
        group: GROUP,
        description: "Spiral cipher: dCode's worked example writes the message along an inward clockwise spiral from the top left and reads the grid by columns. All eight inward modes and all eight outward modes (from the centre) are available, with a row-wise or column-wise read.",
        args: [
            {name: "Spiral", type: "option", value: ["Inward from top-left, clockwise", "Inward from top-left, counterclockwise", "Inward from top-right, clockwise", "Inward from top-right, counterclockwise", "Inward from bottom-right, clockwise", "Inward from bottom-right, counterclockwise", "Inward from bottom-left, clockwise", "Inward from bottom-left, counterclockwise", "Outward, start by right, clockwise", "Outward, start by right, counterclockwise", "Outward, start by bottom, counterclockwise", "Outward, start by bottom, clockwise", "Outward, start by left, counterclockwise", "Outward, start by left, clockwise", "Outward, start by up, counterclockwise", "Outward, start by up, clockwise"]},
            {name: "Read", type: "option", value: ["Columns", "Rows"]},
            {name: "Filler", type: "string", value: "X"},
            {name: "Punctuation", type: "option", value: ["spaces and punctuation", "letters only"]}
        ],
        run: (input, args) => spiralEncode(input, cfOption(args[0], ["Inward from top-left, clockwise", "Inward from top-left, counterclockwise", "Inward from top-right, clockwise", "Inward from top-right, counterclockwise", "Inward from bottom-right, clockwise", "Inward from bottom-right, counterclockwise", "Inward from bottom-left, clockwise", "Inward from bottom-left, counterclockwise", "Outward, start by right, clockwise", "Outward, start by right, counterclockwise", "Outward, start by bottom, counterclockwise", "Outward, start by bottom, clockwise", "Outward, start by left, counterclockwise", "Outward, start by left, clockwise", "Outward, start by up, counterclockwise", "Outward, start by up, clockwise"], "Inward from top-left, clockwise"), cfOption(args[1], ["Columns", "Rows"], "Columns"), cfChar(args[2], "X"), cfOption(args[3], ["spaces and punctuation", "letters only"], "spaces and punctuation"))
    },
    {
        name: "Spiral Cipher Decode",
        group: GROUP,
        description: "Spiral decoder: the ciphertext is written back in the read order and then collected along the chosen spiral, inward or outward. Use the same mode, read order and filler as the encoder.",
        args: [
            {name: "Spiral", type: "option", value: ["Inward from top-left, clockwise", "Inward from top-left, counterclockwise", "Inward from top-right, clockwise", "Inward from top-right, counterclockwise", "Inward from bottom-right, clockwise", "Inward from bottom-right, counterclockwise", "Inward from bottom-left, clockwise", "Inward from bottom-left, counterclockwise", "Outward, start by right, clockwise", "Outward, start by right, counterclockwise", "Outward, start by bottom, counterclockwise", "Outward, start by bottom, clockwise", "Outward, start by left, counterclockwise", "Outward, start by left, clockwise", "Outward, start by up, counterclockwise", "Outward, start by up, clockwise"]},
            {name: "Read", type: "option", value: ["Columns", "Rows"]},
            {name: "Filler", type: "string", value: "X"},
            {name: "Punctuation", type: "option", value: ["spaces and punctuation", "letters only"]}
        ],
        run: (input, args) => spiralDecode(input, cfOption(args[0], ["Inward from top-left, clockwise", "Inward from top-left, counterclockwise", "Inward from top-right, clockwise", "Inward from top-right, counterclockwise", "Inward from bottom-right, clockwise", "Inward from bottom-right, counterclockwise", "Inward from bottom-left, clockwise", "Inward from bottom-left, counterclockwise", "Outward, start by right, clockwise", "Outward, start by right, counterclockwise", "Outward, start by bottom, counterclockwise", "Outward, start by bottom, clockwise", "Outward, start by left, counterclockwise", "Outward, start by left, clockwise", "Outward, start by up, counterclockwise", "Outward, start by up, clockwise"], "Inward from top-left, clockwise"), cfOption(args[1], ["Columns", "Rows"], "Columns"), cfChar(args[2], "X"))
    },
    {
        name: "Turning Grille Encode",
        group: GROUP,
        description: "Turning grille (Fleissner grille): a square mask with holes is rotated a quarter turn four times and the message fills the visible cells in reading order; the grid is then read row-wise. The mask must expose every cell exactly once across the four rotations, which is verified before use. Write holes as # and closed cells as .",
        args: [
            {name: "Grille mask", type: "string", value: "###.\n.#..\n....\n...."},
            {name: "Rotation", type: "option", value: ["Clockwise", "Counter-clockwise"]},
            {name: "Filler", type: "string", value: "X"},
            {name: "Charset", type: "option", value: ["only letters and digits", "all characters (but space)"]}
        ],
        run: (input, args) => grilleEncode(input, args[0], cfOption(args[1], ["Clockwise", "Counter-clockwise"], "Clockwise"), cfChar(args[2], "X"), cfOption(args[3], ["only letters and digits", "all characters (but space)"], "all characters (but space)"))
    },
    {
        name: "Turning Grille Decode",
        group: GROUP,
        description: "Turning grille decoder: the grid is rebuilt from the ciphertext and the four grille orientations are read in order. End can stop after the fourth rotation or as soon as all ciphertext letters have been read.",
        args: [
            {name: "Grille mask", type: "string", value: "###.\n.#..\n....\n...."},
            {name: "Rotation", type: "option", value: ["Clockwise", "Counter-clockwise"]},
            {name: "Filler", type: "string", value: "X"},
            {name: "Charset", type: "option", value: ["only letters and digits", "all characters (but space)"]},
            {name: "End", type: "option", value: ["After 4 rotations", "After all letters are done"]}
        ],
        run: (input, args) => grilleDecode(input, args[0], cfOption(args[1], ["Clockwise", "Counter-clockwise"], "Clockwise"), cfChar(args[2], "X"), cfOption(args[3], ["only letters and digits", "all characters (but space)"], "all characters (but space)"), cfOption(args[4], ["After 4 rotations", "After all letters are done"], "After 4 rotations"))
    },
    {
        name: "Cadenus Cipher Encode",
        group: GROUP,
        description: "dCode's Cadenus cipher: a columnar transposition over a grid whose rows are labelled by the chosen alphabet. The column keyword is deduplicated, each column is rotated so the row labelled by its own key letter comes first, the columns are then read in keyword order and every row is read across. Non-letters are dropped, text is upper-cased, and a short last block is padded with the filler.",
        args: [
            {name: "Column permutation key", type: "string", value: "KEY"},
            {name: "Alphabet indexing the rows", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVXYZ"},
            {name: "Filler", type: "string", value: "X"}
        ],
        run: (input, args) => cadenusRun(input, args[0], args[1], cfChar(args[2], "X"), false)
    },
    {
        name: "Cadenus Cipher Decode",
        group: GROUP,
        description: "Inverse Cadenus: the ciphertext is written into the keyword-ordered columns, returned to the original column order, rotated back down by the row index of each column's key letter, and read row-wise. Trailing filler is removed; use the same key, alphabet and filler as the encoder.",
        args: [
            {name: "Column permutation key", type: "string", value: "KEY"},
            {name: "Alphabet indexing the rows", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVXYZ"},
            {name: "Filler", type: "string", value: "X"}
        ],
        run: (input, args) => cadenusRun(input, args[0], args[1], cfChar(args[2], "X"), true)
    },
    {
        name: "Phillips Cipher Encode",
        group: GROUP,
        description: "Phillips cipher: eight 5x5 grids are made from one keyword by rotating the row order, blocks of the chosen size cycle through the grids, and every letter moves the chosen number of cells right and down with wraparound. The 5x5 alphabet omits Z, non-letters are dropped and text is upper-cased.",
        args: [
            {name: "Grid / keyword", type: "string", value: ""},
            {name: "Characters per block", type: "number", value: 5},
            {name: "Horizontal shift", type: "number", value: 1},
            {name: "Vertical shift", type: "number", value: 1}
        ],
        run: (input, args) => phillipsRun(input, args[0], cfNumber(args[1], 5), cfNumber(args[2], 1), cfNumber(args[3], 1), false)
    },
    {
        name: "Phillips Cipher Decode",
        group: GROUP,
        description: "Inverse Phillips: the same eight grids and block cycle are used, but each letter shifts left and up by the chosen amounts. Use the same grid keyword, block size and shifts as the encoder; a letter the grid does not contain decodes to a question mark.",
        args: [
            {name: "Grid / keyword", type: "string", value: ""},
            {name: "Characters per block", type: "number", value: 5},
            {name: "Horizontal shift", type: "number", value: 1},
            {name: "Vertical shift", type: "number", value: 1}
        ],
        run: (input, args) => phillipsRun(input, args[0], cfNumber(args[1], 5), cfNumber(args[2], 1), cfNumber(args[3], 1), true)
    }
];

const MASK = "###.\n.#..\n....\n....";

export const pairs = [
    {id: "columnar-padded", encode: "Columnar Transposition Encode (padded)", decode: "Columnar Transposition Decode (padded)", args: ["COL", "X", true, "Write by rows, read by columns (by default)"]},
    {id: "columnar-irregular", encode: "Columnar Transposition Encode (irregular)", decode: "Columnar Transposition Decode (irregular)", args: ["CODE", true]},
    {id: "amsco", encode: "AMSCO Cipher Encode", decode: "AMSCO Cipher Decode", args: ["KEY", "1,2"]},
    {id: "redefence", encode: "Redefence Cipher Encode", decode: "Redefence Cipher Decode", args: ["ZIG", true]},
    {id: "skip", encode: "Skip Cipher Encode", decode: "Skip Cipher Decode", args: [3, 0, false]},
    {id: "scytale", encode: "Scytale Cipher Encode", decode: "Scytale Cipher Decode", args: [3, "_", true, "Number of letters per turn of band"]},
    {id: "spiral", encode: "Spiral Cipher Encode", decode: "Spiral Cipher Decode", args: ["Inward from top-left, clockwise", "Columns", "X", "spaces and punctuation"]},
    {id: "grille", encode: "Turning Grille Encode", decode: "Turning Grille Decode", args: [MASK, "Clockwise", "X", "all characters (but space)"], sample: "ATTACKATDAWN1234"},
    {id: "cadenus", encode: "Cadenus Cipher Encode", decode: "Cadenus Cipher Decode", args: ["KEY", "ABCDEFGHIJKLMNOPQRSTUVXYZ", "X"], sample: "ATTACKATDAWNTIMESNODEEDITORCAFE"},
    {id: "phillips", encode: "Phillips Cipher Encode", decode: "Phillips Cipher Decode", args: ["", 5, 1, 1], sample: "ATTACKATDAWNTIMESNODEEDITORCAFE"}
];

export const checks = [
    {name: "Columnar Transposition Encode (padded)", input: "COLUMNS", args: {Key: "COL", Filler: "X"}, expected: "CUSLNXOMX"},
    {name: "Columnar Transposition Decode (padded)", input: "CUSLNXOMX", args: {Key: "COL", Filler: "X"}, expected: "COLUMNS"},
    // dCode's second worked example: the same grid read by rows gives CLOUNMSXX.
    {name: "Columnar Transposition Encode (padded)", input: "COLUMNS", args: {Key: "COL", Filler: "X", Mode: "Write by rows, read by rows"}, expected: "CLOUNMSXX"},
    {name: "Columnar Transposition Decode (padded)", input: "CLOUNMSXX", args: {Key: "COL", Filler: "X", Mode: "Write by rows, read by rows"}, expected: "COLUMNS"},
    {name: "Columnar Transposition Encode (irregular)", input: "MESSAGE", args: {Key: "CODE"}, expected: "MASESEG"},
    {name: "Columnar Transposition Decode (irregular)", input: "MASESEG", args: {Key: "CODE"}, expected: "MESSAGE"},
    {name: "AMSCO Cipher Encode", input: "DCODEAMSCO", args: {Key: "KEY", "Cut sequence": "1,2"}, expected: "COMDEAODSC"},
    {name: "AMSCO Cipher Decode", input: "COMDEAODSC", args: {Key: "KEY", "Cut sequence": "1,2"}, expected: "DCODEAMSCO"},
    {name: "Redefence Cipher Encode", input: "DCODEZIGZAG", args: {Key: "ZIG"}, expected: "OIGCDZGADEZ"},
    {name: "Redefence Cipher Decode", input: "OIGCDZGADEZ", args: {Key: "ZIG"}, expected: "DCODEZIGZAG"},
    {name: "Skip Cipher Encode", input: "DCODE", args: {Skip: 3, "Start index": 0}, expected: "DDCEO"},
    {name: "Skip Cipher Decode", input: "DDCEO", args: {Skip: 3, "Start index": 0}, expected: "DCODE"},
    {name: "Scytale Cipher Encode", input: "DCODE", args: {"Letters per turn": 3, Filler: "_"}, expected: "DDCEO_"},
    {name: "Scytale Cipher Decode", input: "DDCEO_", args: {"Letters per turn": 3, Filler: "_"}, expected: "DCODE"},
    {name: "Spiral Cipher Encode", input: "SPIRALS99", args: {Spiral: "Inward from top-left, clockwise", Read: "Columns", Filler: "X"}, expected: "S9SP9LIRA"},
    {name: "Spiral Cipher Decode", input: "S9SP9LIRA", args: {Spiral: "Inward from top-left, clockwise", Read: "Columns", Filler: "X"}, expected: "SPIRALS99"},
    // dCode's second example: an outward spiral from the centre, starting downwards
    // and turning counterclockwise, read by columns gives IC!NCYOLC.
    {name: "Spiral Cipher Encode", input: "CYCLONIC!", args: {Spiral: "Outward, start by bottom, counterclockwise", Read: "Columns", Filler: "X"}, expected: "IC!NCYOLC"},
    {name: "Spiral Cipher Decode", input: "IC!NCYOLC", args: {Spiral: "Outward, start by bottom, counterclockwise", Read: "Columns", Filler: "X"}, expected: "CYCLONIC!"},
    // Worked by hand from the mask: the four rotations expose cells
    // 0,1,2,5 / 3,6,7,11 / 10,13,14,15 / 4,8,9,12 in that fill order.
    {name: "Turning Grille Encode", input: "ATTACKATDAWN", args: {"Grille mask": MASK, Rotation: "Clockwise", Filler: "X"}, expected: "ATTCXAKAXXDTXAWN"},
    {name: "Turning Grille Decode", input: "ATTCXAKAXXDTXAWN", args: {"Grille mask": MASK, Rotation: "Clockwise", Filler: "X"}, expected: "ATTACKATDAWN"},
    {name: "Turning Grille Decode", input: "ATTCXAKAXXDTXAWN", args: {"Grille mask": MASK, Rotation: "Clockwise", Filler: "X", Charset: "all characters (but space)", End: "After all letters are done"}, expected: "ATTACKATDAWN"},
    // Both Cadenus vectors are dCode's own worked examples; the decrypt example uses
    // the descending alphabet printed on the same page.
    {name: "Cadenus Cipher Encode", input: "CADENUS REORDERS THE MESSAGE LETTERS BY ROTATING AND PERMUTING ITS COLUMNS BY USING A KEY", args: {"Column permutation key": "KEY", "Alphabet indexing the rows": "ABCDEFGHIJKLMNOPQRSTUVXYZ", Filler: "X"}, expected: "RRAHYYETDAIULAETPDSMSRIEAISNCGNUEESEUUBNNOTKTOCGMEDBSRSOTGEGETSAMLNSNREYRTI"},
    {name: "Cadenus Cipher Decode", input: "FOEDMOPUNBNOTNHOYHRITTCFSEEFSCOEUVSDYFILEENLRRATGTNCCDPTUOLSAEANIUUSLSEAHRH", args: {"Column permutation key": "KEY", "Alphabet indexing the rows": "ALPHBETZYXVUSRQONMKJIGFDC", Filler: "X"}, expected: "CADENUSUSESASHUFFLEDALPHABETTOCONTROLTHESHIFTSOFEVERYCOLUMNDURINGENCRYPTION"},
    {name: "Phillips Cipher Encode", input: "DCODEPHILLIPS", args: {"Grid / keyword": "", "Characters per block": 5, "Horizontal shift": 1, "Vertical shift": 1}, expected: "JIPJFVDERROVY"},
    {name: "Phillips Cipher Decode", input: "JIPJFVDERROVY", args: {"Grid / keyword": "", "Characters per block": 5, "Horizontal shift": 1, "Vertical shift": 1}, expected: "DCODEPHILLIPS"},
    // Keep punctuation: the punctuation stays in the grid instead of being dropped.
    {name: "Columnar Transposition Encode (padded)", input: "MESSAGE!", args: {Key: "COL", Filler: "X", "Keep punctuation": true}, expected: "MSESGXEA!"},
    {name: "Columnar Transposition Decode (padded)", input: "MSESGXEA!", args: {Key: "COL", Filler: "X", "Keep punctuation": true}, expected: "MESSAGE!"},
    {name: "Columnar Transposition Encode (padded)", input: "MESSAGE!", args: {Key: "COL", Filler: "X", "Keep punctuation": false}, expected: "MSESGXEAX"},
    {name: "Redefence Cipher Encode", input: "A,B", args: {Key: "ZIG", "Keep punctuation": true}, expected: "B,A"},
    {name: "Redefence Cipher Decode", input: "B,A", args: {Key: "ZIG", "Keep punctuation": true}, expected: "A,B"},
    // Ignore punctuation: the skip walks the letters and puts the punctuation back.
    {name: "Skip Cipher Encode", input: "A,B,C", args: {Skip: 2, "Start index": 0, "Ignore punctuation": true}, expected: "A,C,B"},
    {name: "Skip Cipher Decode", input: "A,C,B", args: {Skip: 2, "Start index": 0, "Ignore punctuation": true}, expected: "A,B,C"},
    // Size mode: two letters per turn versus two turns of the band.
    {name: "Scytale Cipher Encode", input: "ABCDEF", args: {"Letters per turn": 2, Filler: "_", "Keep punctuation": true, "Size mode": "Number of letters per turn of band"}, expected: "ACEBDF"},
    {name: "Scytale Cipher Encode", input: "ABCDEF", args: {"Letters per turn": 2, Filler: "_", "Keep punctuation": true, "Size mode": "Number of turns of the band"}, expected: "ADBECF"},
    // Letters only: the two spaces are dropped before the spiral is laid out.
    {name: "Spiral Cipher Encode", input: "A B C D", args: {Spiral: "Inward from top-left, clockwise", Read: "Columns", Filler: "X", Punctuation: "letters only"}, expected: "ADBC"},
    {name: "Spiral Cipher Decode", input: "ADBC", args: {Spiral: "Inward from top-left, clockwise", Read: "Columns", Filler: "X", Punctuation: "letters only"}, expected: "ABCD"},
    // Charset: the exclamation mark is dropped before the grille is filled.
    {name: "Turning Grille Encode", input: "ATTACK!", args: {"Grille mask": MASK, Rotation: "Clockwise", Filler: "X", Charset: "only letters and digits"}, expected: "ATTCXAKXXXXXXXXX"},
    {name: "Turning Grille Decode", input: "ATTCXAKXXXXXXXXX", args: {"Grille mask": MASK, Rotation: "Clockwise", Filler: "X", Charset: "only letters and digits"}, expected: "ATTACK"}
];
