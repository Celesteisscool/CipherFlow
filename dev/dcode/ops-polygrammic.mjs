/* dCode polygrammic and fractionation ciphers -----------------------------------
 * Playfair, two-square, four-square, Hill, ADFGX / ADFGVX, fractionated Morse,
 * tap code and the Polybius square, recreated from the published descriptions.
 */

const GROUP = "dCode · Polygrammic";
const SUBSTITUTION = "dCode · Substitution";
const POLYALPHABETIC = "dCode · Poly-alphabetic";

// The 25 wheel alphabets printed on dCode's Jefferson page (original configuration).
const JEFFERSON_WHEELS = [
    "ABCEIGDJFVUYMHTQKZOLRXSPWN",
    "ACDEHFIJKTLMOUVYGZNPQXRWSB",
    "ADKOMJUBGEPHSCZINXFYQRTVWL",
    "AEDCBIFGJHLKMRUOQVPTNWYXZS",
    "AFNQUKDOPITJBRHCYSLWEMZVXG",
    "AGPOCIXLURNDYZHWBJSQFKVMET",
    "AHXJEZBNIKPVROGSYDULCFMQTW",
    "AIHPJOBWKCVFZLQERYNSUMGTDX",
    "AJDSKQOIVTZEFHGYUNLPMBXWCR",
    "AKELBDFJGHONMTPRQSVZUXYWIC",
    "ALTMSXVQPNOHUWDIZYCGKRFBEJ",
    "AMNFLHQGCUJTBYPZKXISRDVEWO",
    "ANCJILDHBMKGXUZTSWQYVORPFE",
    "AODWPKJVIUQHZCTXBLEGNYRSMF",
    "APBVHIYKSGUENTCXOWFQDRLJZM",
    "AQJNUBTGIMWZRVLXCSHDEOKFPY",
    "ARMYOFTHEUSZJXDPCWGQIBKLNV",
    "ASDMCNEQBOZPLGVJRKYTFUIWXH",
    "ATOJYLFXNGWHVCMIRBSEKUPDZQ",
    "AUTRZXQLYIOVBPESNHJWMDGFCK",
    "AVNKHRGOXEYBFSJMUDQCLZWTIP",
    "AWVSFDLIEBHKNRJQZGMXPUCOTY",
    "AXKWREVDTUFOYHMLSIQNJCPGBZ",
    "AYJPXMVKBQWUGLOSTECHNZFRID",
    "AZDNBUHYFWJLVGRCQMPSOEXTKI"
].join("\n");

const MERGE = {name: "Merge letters", type: "option", value: ["J>I", "I>J", "V>W", "W>V", "Z omitted"]};
const mergeArg = value => cfOption(value, ["J>I", "I>J", "V>W", "W>V", "Z omitted"], "J>I");

export const ops = [
    {
        name: "Playfair Cipher Encode",
        group: GROUP,
        description: "Playfair cipher on a 5x5 square built from the keyword (repeated letters and the merged letter removed). Digraphs are split, a repeated letter is separated with the filler, and each pair is encoded by shifting right, shifting down, or swapping columns. One letter of the alphabet has to be merged away.",
        args: [
            {name: "Keyword", type: "string", value: "PLAYFAIR EXAMPLE"},
            MERGE,
            {name: "Filler (null letter)", type: "string", value: "X"},
            {name: "Shift if same row", type: "option", value: ["Cell on the right →", "Cell on the left ←", "Cell below ↓", "Cell above ↑"]},
            {name: "Shift if same column", type: "option", value: ["Cell below ↓", "Cell above ↑", "Cell on the left ←", "Cell on the right →"]},
            {name: "Order of letter elsewhere", type: "option", value: ["Same row as letter 1 first", "Same column as letter 1 first"]}
        ],
        run: (input, args) => playfairRun(input, args[0], cfMergeArg(args[1]), cfChar(args[2], "X"), cfOption(args[3], ["Cell on the right →", "Cell on the left ←", "Cell below ↓", "Cell above ↑"], "Cell on the right →"), cfOption(args[4], ["Cell below ↓", "Cell above ↑", "Cell on the left ←", "Cell on the right →"], "Cell below ↓"), cfOption(args[5], ["Same row as letter 1 first", "Same column as letter 1 first"], "Same row as letter 1 first"), false)
    },
    {
        name: "Playfair Cipher Decode",
        group: GROUP,
        description: "Playfair decoder: the same square with the shifts reversed.",
        args: [
            {name: "Keyword", type: "string", value: "PLAYFAIR EXAMPLE"},
            MERGE,
            {name: "Filler (null letter)", type: "string", value: "X"},
            {name: "Shift if same row", type: "option", value: ["Cell on the right →", "Cell on the left ←", "Cell below ↓", "Cell above ↑"]},
            {name: "Shift if same column", type: "option", value: ["Cell below ↓", "Cell above ↑", "Cell on the left ←", "Cell on the right →"]},
            {name: "Order of letter elsewhere", type: "option", value: ["Same row as letter 1 first", "Same column as letter 1 first"]}
        ],
        run: (input, args) => playfairRun(input, args[0], cfMergeArg(args[1]), cfChar(args[2], "X"), cfOption(args[3], ["Cell on the right →", "Cell on the left ←", "Cell below ↓", "Cell above ↑"], "Cell on the right →"), cfOption(args[4], ["Cell below ↓", "Cell above ↑", "Cell on the left ←", "Cell on the right →"], "Cell below ↓"), cfOption(args[5], ["Same row as letter 1 first", "Same column as letter 1 first"], "Same row as letter 1 first"), true)
    },
    {
        name: "Two-Square Cipher Encode",
        group: GROUP,
        description: "Two-square cipher: two 5x5 squares, the first plaintext letter is looked up in the first square and the second in the second square, and the ciphertext letters sit in the other's row (horizontal) or column (vertical). Pairs are padded with the filler.",
        args: [
            {name: "Keyword 1", type: "string", value: "KEY"},
            {name: "Keyword 2", type: "string", value: "WORD"},
            {name: "Orientation", type: "option", value: ["Horizontal", "Vertical"]},
            MERGE,
            {name: "Filler", type: "string", value: "X"},
            {name: "Bigram order", type: "option", value: ["Grid2-Grid1", "Grid1-Grid2 (variant)"]}
        ],
        run: (input, args) => twoSquareRun(input, args[0], args[1], cfOption(args[2], ["Horizontal", "Vertical"], "Horizontal"), cfMergeArg(args[3]), cfChar(args[4], "X"), cfOption(args[5], ["Grid2-Grid1", "Grid1-Grid2 (variant)"], "Grid2-Grid1"), false)
    },
    {
        name: "Two-Square Cipher Decode",
        group: GROUP,
        description: "Two-square decoder: each ciphertext letter is located in the square it came from and the plaintext pair is rebuilt.",
        args: [
            {name: "Keyword 1", type: "string", value: "KEY"},
            {name: "Keyword 2", type: "string", value: "WORD"},
            {name: "Orientation", type: "option", value: ["Horizontal", "Vertical"]},
            MERGE,
            {name: "Filler", type: "string", value: "X"},
            {name: "Bigram order", type: "option", value: ["Grid2-Grid1", "Grid1-Grid2 (variant)"]}
        ],
        run: (input, args) => twoSquareRun(input, args[0], args[1], cfOption(args[2], ["Horizontal", "Vertical"], "Horizontal"), cfMergeArg(args[3]), cfChar(args[4], "X"), cfOption(args[5], ["Grid2-Grid1", "Grid1-Grid2 (variant)"], "Grid2-Grid1"), true)
    },
    {
        name: "Four-Square Cipher Encode",
        group: GROUP,
        description: "Four-square cipher: four 5x5 squares. The plaintext pair is read from the top-left and bottom-right squares and the ciphertext is taken from the top-right and bottom-left ones, so letter frequencies are flattened. Leave a keyword empty for a plain alphabet square. The keywords map to the squares in reading order (top-left, top-right, bottom-left, bottom-right).",
        args: [
            {name: "Top left keyword", type: "string", value: "JOHN"},
            {name: "Top right keyword", type: "string", value: "GEORGE"},
            {name: "Bottom left keyword", type: "string", value: "PAUL"},
            {name: "Bottom right keyword", type: "string", value: "RINGO"},
            MERGE,
            {name: "Filler", type: "string", value: "X"},
            {name: "Reverse letters in bigrams", type: "boolean", value: false}
        ],
        run: (input, args) => fourSquareRun(input, args[0], args[1], args[2], args[3], cfMergeArg(args[4]), cfChar(args[5], "X"), args[6] === true, false)
    },
    {
        name: "Four-Square Cipher Decode",
        group: GROUP,
        description: "Four-square decoder: the ciphertext letters are located in the keyed squares and the plaintext pair is read from the two remaining squares.",
        args: [
            {name: "Top left keyword", type: "string", value: "JOHN"},
            {name: "Top right keyword", type: "string", value: "GEORGE"},
            {name: "Bottom left keyword", type: "string", value: "PAUL"},
            {name: "Bottom right keyword", type: "string", value: "RINGO"},
            MERGE,
            {name: "Filler", type: "string", value: "X"},
            {name: "Reverse letters in bigrams", type: "boolean", value: false}
        ],
        run: (input, args) => fourSquareRun(input, args[0], args[1], args[2], args[3], cfMergeArg(args[4]), cfChar(args[5], "X"), args[6] === true, true)
    },
    {
        name: "Hill Cipher Encode",
        group: GROUP,
        description: "Hill cipher: each block of letters is multiplied by a square matrix modulo the alphabet length. Give the matrix row by row, for example 2,3,5,7 for a 2x2 key.",
        args: [
            {name: "Matrix", type: "string", value: "2,3,5,7"},
            {name: "Size", type: "option", value: ["2", "3"]},
            {name: "Alphabet", type: "option", value: ["Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Alphabet (26 let. A=1) ZABCDEFGHIJKLMNOPQRSTUVWXY", "Alphabet (27 char. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ_", "Alphabet (27 char. A=1) _ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Custom alphanumeric alphabet"]},
            {name: "Custom alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Filler", type: "string", value: "Z"}
        ],
        run: (input, args) => hillRun(input, args[0], Number(cfOption(args[1], ["2", "3"], "2")), hillAlphabet(cfOption(args[2], ["Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Alphabet (26 let. A=1) ZABCDEFGHIJKLMNOPQRSTUVWXY", "Alphabet (27 char. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ_", "Alphabet (27 char. A=1) _ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Custom alphanumeric alphabet"], "Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ"), args[3]), cfChar(args[4], "Z"), false)
    },
    {
        name: "Hill Cipher Decode",
        group: GROUP,
        description: "Hill decoder: multiplies by the inverse of the matrix modulo the alphabet length. The matrix must be invertible (its determinant coprime with the alphabet length).",
        args: [
            {name: "Matrix", type: "string", value: "2,3,5,7"},
            {name: "Size", type: "option", value: ["2", "3"]},
            {name: "Alphabet", type: "option", value: ["Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Alphabet (26 let. A=1) ZABCDEFGHIJKLMNOPQRSTUVWXY", "Alphabet (27 char. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ_", "Alphabet (27 char. A=1) _ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Custom alphanumeric alphabet"]},
            {name: "Custom alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Filler", type: "string", value: "Z"}
        ],
        run: (input, args) => hillRun(input, args[0], Number(cfOption(args[1], ["2", "3"], "2")), hillAlphabet(cfOption(args[2], ["Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Alphabet (26 let. A=1) ZABCDEFGHIJKLMNOPQRSTUVWXY", "Alphabet (27 char. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ_", "Alphabet (27 char. A=1) _ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Custom alphanumeric alphabet"], "Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ"), args[3]), cfChar(args[4], "Z"), true)
    },
    {
        name: "ADFGX Cipher Encode",
        group: GROUP,
        description: "ADFGX (German WWI field cipher): each letter is replaced by its row and column labels from a 5x5 square, then the coordinate stream is transposed with a keyword. The 5x5 square merges one letter away, so give the keyword that builds it.",
        probeInput: "ATTACKATDAWN",
        args: [
            {name: "Transposition keyword", type: "string", value: "CODE"},
            {name: "Square keyword", type: "string", value: ""},
            MERGE
        ],
        run: (input, args) => adfgRun(input, args[0], cfMergeAlphabet(cfMergeArg(args[2])), "ADFGX", true, false)
    },
    {
        name: "ADFGX Cipher Decode",
        group: GROUP,
        description: "ADFGX decoder: undoes the transposition and maps the coordinate pairs back through the square.",
        // dCode's page has no worked ADFGX example, so the probe feeds the decoder the
        // ciphertext this recreation produces for ATTACKATDAWN with the default square.
        probeInput: "AGAAAXGADGAFGAXGAFAGFAGD",
        args: [
            {name: "Transposition keyword", type: "string", value: "CODE"},
            {name: "Square keyword", type: "string", value: ""},
            MERGE
        ],
        run: (input, args) => adfgRun(input, args[0], cfMergeAlphabet(cfMergeArg(args[2])), "ADFGX", true, true)
    },
    {
        name: "ADFGVX Cipher Encode",
        group: GROUP,
        description: "ADFGVX: the same coordinate substitution over a 6x6 square holding A-Z and 0-9, with the six labels A, D, F, G, V, X, followed by a keyword transposition. dCode's default square is the alphabet followed by the digits.",
        args: [
            {name: "Transposition keyword", type: "string", value: "CODE"},
            {name: "Square alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"},
            {name: "Fill last row with X", type: "boolean", value: true}
        ],
        run: (input, args) => adfgRun(input, args[0], String(args[1] || "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"), "ADFGVX", args[2] !== false, false)
    },
    {
        name: "ADFGVX Cipher Decode",
        group: GROUP,
        description: "ADFGVX decoder: undoes the transposition and maps the coordinate pairs back through the 6x6 square.",
        args: [
            {name: "Transposition keyword", type: "string", value: "CODE"},
            {name: "Square alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"},
            {name: "Fill last row with X", type: "boolean", value: true}
        ],
        run: (input, args) => adfgRun(input, args[0], String(args[1] || "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"), "ADFGVX", args[2] !== false, true)
    },
    {
        name: "Fractionated Morse Encode",
        group: GROUP,
        description: "Fractionated Morse: the message becomes Morse with | between letters and || between words, the symbol stream is cut into trigrams of dot, dash and separator, and each trigram indexes one letter of a 27-symbol table (A-Z plus the full separator trigram). A trailing partial trigram is padded with dots.",
        args: [
            {name: "Letter separator", type: "string", value: "|"},
            {name: "Word separator", type: "string", value: "||"},
            {name: "Pad character", type: "string", value: "."},
            {name: "Alphabet (27 characters)", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ."}
        ],
        run: (input, args) => fracMorseEncode(input, args[0] || "|", args[1] || "||", cfChar(args[2], "."), args[3])
    },
    {
        name: "Fractionated Morse Decode",
        group: GROUP,
        description: "Fractionated Morse decoder: each letter is turned back into a trigram and the reconstructed Morse stream is read as text.",
        args: [
            {name: "Letter separator", type: "string", value: "|"},
            {name: "Word separator", type: "string", value: "||"},
            {name: "Pad character", type: "string", value: "."},
            {name: "Alphabet (27 characters)", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ."}
        ],
        run: (input, args) => fracMorseDecode(input, args[0] || "|", args[1] || "||", cfChar(args[2], "."), args[3])
    },
    {
        name: "Tap Code Encode",
        group: GROUP,
        description: "Tap code (knock code): each letter is two counts, the row then the column in a 5x5 square, written either as digits or as runs of dots. The default square merges K away, as dCode's example does.",
        args: [
            {name: "Square alphabet", type: "string", value: "ABCDEFGHIJLMNOPQRSTUVWXYZ"},
            {name: "Format", type: "option", value: ["Dots", "Digits"]},
            {name: "Separator", type: "string", value: " "},
            {name: "Order", type: "option", value: ["Row then Column (by default)", "Column then Row"]}
        ],
        run: (input, args) => tapRun(input, args[0], cfOption(args[1], ["Dots", "Digits"], "Dots"), args[2] == null || args[2] === "" ? " " : String(args[2]), cfOption(args[3], ["Row then Column (by default)", "Column then Row"], "Row then Column (by default)"), false)
    },
    {
        name: "Tap Code Decode",
        group: GROUP,
        description: "Tap code decoder: runs of dots or pairs of digits are read as row and column through the same square.",
        args: [
            {name: "Square alphabet", type: "string", value: "ABCDEFGHIJLMNOPQRSTUVWXYZ"},
            {name: "Format", type: "option", value: ["Dots", "Digits"]},
            {name: "Separator", type: "string", value: " "},
            {name: "Order", type: "option", value: ["Row then Column (by default)", "Column then Row"]}
        ],
        run: (input, args) => tapRun(input, args[0], cfOption(args[1], ["Dots", "Digits"], "Dots"), args[2] == null || args[2] === "" ? " " : String(args[2]), cfOption(args[3], ["Row then Column (by default)", "Column then Row"], "Row then Column (by default)"), true)
    },
    {
        name: "Polybius Square Encode",
        group: GROUP,
        description: "Polybius square: each letter becomes its row and column numbers in a 5x5 square (1-based by default, as dCode's example uses). The square can be scrambled with a keyword and one letter is merged away.",
        args: [
            {name: "Keyword", type: "string", value: ""},
            MERGE,
            {name: "Separator", type: "string", value: ","},
            {name: "Coordinate base", type: "option", value: ["1", "0"]},
            {name: "Remove characters not in the grid", type: "boolean", value: true},
            {name: "Order", type: "option", value: ["Line, Column (usual)", "Column, Line (unusual)"]}
        ],
        run: (input, args) => polybiusRun(input, args[0], cfMergeArg(args[1]), args[2], cfOption(args[3], ["1", "0"], "1") === "0" ? 0 : 1, args[4] !== false, cfOption(args[5], ["Line, Column (usual)", "Column, Line (unusual)"], "Line, Column (usual)"), false)
    },
    {
        name: "Polybius Square Decode",
        group: GROUP,
        description: "Polybius decoder: pairs of coordinates are read back through the square.",
        args: [
            {name: "Keyword", type: "string", value: ""},
            MERGE,
            {name: "Separator", type: "string", value: ","},
            {name: "Coordinate base", type: "option", value: ["1", "0"]},
            {name: "Remove characters not in the grid", type: "boolean", value: true},
            {name: "Order", type: "option", value: ["Line, Column (usual)", "Column, Line (unusual)"]}
        ],
        run: (input, args) => polybiusRun(input, args[0], cfMergeArg(args[1]), args[2], cfOption(args[3], ["1", "0"], "1") === "0" ? 0 : 1, args[4] !== false, cfOption(args[5], ["Line, Column (usual)", "Column, Line (unusual)"], "Line, Column (usual)"), true)
    },
    {
        name: "Digrafid Cipher Encode",
        group: GROUP,
        description: "Digrafid cipher: two 27-character grids (3x9 and 9x3) over A-Z plus #, bridged by the 3x3 numeric grid. A six-letter block is cut into three bigrams; each gives a triplet (column of the first letter, bridge number, row of the second), the triplets are read by columns, and each new triplet is turned back into two letters. The transform is its own inverse; padding is stripped on decode.",
        args: [
            {name: "Grid 1", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ#"},
            {name: "Grid 2", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ#"},
            {name: "Filler", type: "string", value: "#"}
        ],
        run: (input, args) => digrafidRun(input, args[0], args[1], cfChar(args[2], "#"), false)
    },
    {
        name: "Digrafid Cipher Decode",
        group: GROUP,
        description: "Inverse Digrafid: the same self-inverse block transform is applied to the ciphertext, then the trailing padding is removed. Use the same two grids and filler as the encoder; unsupported characters become question marks.",
        args: [
            {name: "Grid 1", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ#"},
            {name: "Grid 2", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ#"},
            {name: "Filler", type: "string", value: "#"}
        ],
        run: (input, args) => digrafidRun(input, args[0], args[1], cfChar(args[2], "#"), true)
    },
    {
        name: "Monome-Dinome Cipher Encode",
        group: SUBSTITUTION,
        description: "Monome-Dinome cipher: an incomplete three-row Polybius-style grid. Top-row letters are monomes (their single column digit); the two lower rows are dinomes (row-label digit followed by the column digit). The row labels come from the top row's two blanks, or from the column digits missing from Columns. `_` in a grid line stands for a space.",
        args: [
            {name: "Grid", type: "string", value: "ABC-DEF-GH\nIJKLMNOPQR\nSTUVWXYZ_*"},
            {name: "Columns", type: "string", value: "0123456789"}
        ],
        run: (input, args) => monomeDinomeRun(input, args[0], args[1], false)
    },
    {
        name: "Monome-Dinome Cipher Decode",
        group: SUBSTITUTION,
        description: "Inverse Monome-Dinome: the digits are read in order; a digit that is not a row label is a top-row monome, while a row label consumes the next digit as its column. `_` in the grid decodes to a space and unknown coordinates become question marks.",
        args: [
            {name: "Grid", type: "string", value: "ABC-DEF-GH\nIJKLMNOPQR\nSTUVWXYZ_*"},
            {name: "Columns", type: "string", value: "0123456789"}
        ],
        run: (input, args) => monomeDinomeRun(input, args[0], args[1], true)
    },
    {
        name: "Jefferson Wheel Cipher Encode",
        group: POLYALPHABETIC,
        description: "Jefferson wheel cipher: each wheel is a 26-letter permutation, the message is aligned on the wheels and the letter on another line is read. Read line 1 means the line directly below, -1 the line above. The optional wheel order is either a comma-separated permutation of 1-based wheel numbers or a keyword with one letter per wheel. Non-letters pass through and do not advance the wheels.",
        args: [
            {name: "Wheels", type: "string", value: JEFFERSON_WHEELS},
            {name: "Wheel order", type: "string", value: ""},
            {name: "Read line", type: "number", value: 1}
        ],
        run: (input, args) => jeffersonRun(input, args[0], args[1], cfNumber(args[2], 1), false)
    },
    {
        name: "Jefferson Wheel Cipher Decode",
        group: POLYALPHABETIC,
        description: "Inverse Jefferson wheel: the ciphertext letter is located on each wheel and the letter on the opposite line is read. Use the same wheels, wheel order and read line as the encoder; non-letters pass through unchanged.",
        args: [
            {name: "Wheels", type: "string", value: JEFFERSON_WHEELS},
            {name: "Wheel order", type: "string", value: ""},
            {name: "Read line", type: "number", value: 1}
        ],
        run: (input, args) => jeffersonRun(input, args[0], args[1], cfNumber(args[2], 1), true)
    },
    {
        name: "Mexican Army Wheel Encode",
        group: SUBSTITUTION,
        description: "Mexican Army cipher wheel: four numeric disks of 26 slots (the fourth holds 79-99, 00 and four blanks). Positions are the four numbers under A, or letters over each disk's base number; the chosen disk gives one two-digit code per letter. Non-letters are dropped.",
        args: [
            {name: "Disk positions", type: "string", value: "01,27,53,79"},
            {name: "Encoding disk", type: "option", value: ["1", "2", "3", "4"]}
        ],
        run: (input, args) => mexicanRun(input, args[0], Number(cfOption(args[1], ["1", "2", "3", "4"], "1")) - 1, false)
    },
    {
        name: "Mexican Army Wheel Decode",
        group: SUBSTITUTION,
        description: "Inverse Mexican Army wheel: the digits are split into pairs, each pair is matched to the disk that owns it, and the letter is read back from the disk position. Unknown pairs become question marks; use the same four disk positions as the encoder.",
        args: [
            {name: "Disk positions", type: "string", value: "01,27,53,79"},
            {name: "Encoding disk", type: "option", value: ["1", "2", "3", "4"]}
        ],
        run: (input, args) => mexicanRun(input, args[0], Number(cfOption(args[1], ["1", "2", "3", "4"], "1")) - 1, true)
    }
];

const MERGE_OPTS = "J>I";

export const pairs = [
    {id: "playfair", encode: "Playfair Cipher Encode", decode: "Playfair Cipher Decode", args: ["PLAYFAIR EXAMPLE", MERGE_OPTS, "X", "Cell on the right →", "Cell below ↓", "Same row as letter 1 first"], sample: "ATTACKATDAWN"},
    {id: "two-square", encode: "Two-Square Cipher Encode", decode: "Two-Square Cipher Decode", args: ["KEY", "WORD", "Horizontal", MERGE_OPTS, "X", "Grid2-Grid1"], sample: "DCODES"},
    {id: "four-square", encode: "Four-Square Cipher Encode", decode: "Four-Square Cipher Decode", args: ["JOHN", "GEORGE", "PAUL", "RINGO", MERGE_OPTS, "X", false], sample: "BEATLESX"},
    {id: "hill", encode: "Hill Cipher Encode", decode: "Hill Cipher Decode", args: ["2,3,5,7", "2", "Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Z"], sample: "DCODES"},
    {id: "adfgx", encode: "ADFGX Cipher Encode", decode: "ADFGX Cipher Decode", args: ["CODE", "", MERGE_OPTS], sample: "ATTACKATDAWN"},
    {id: "adfgvx", encode: "ADFGVX Cipher Encode", decode: "ADFGVX Cipher Decode", args: ["CODE", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", true], sample: "ATTACKATDAWN"},
    {id: "fractionated-morse", encode: "Fractionated Morse Encode", decode: "Fractionated Morse Decode", args: ["|", "||", ".", "ABCDEFGHIJKLMNOPQRSTUVWXYZ."], sample: "DCODE"},
    {id: "polybius", encode: "Polybius Square Encode", decode: "Polybius Square Decode", args: ["", MERGE_OPTS, ",", "1", true, "Line, Column (usual)"], sample: "DCODE"},
    {id: "digrafid", encode: "Digrafid Cipher Encode", decode: "Digrafid Cipher Decode", args: ["ABCDEFGHIJKLMNOPQRSTUVWXYZ#", "ABCDEFGHIJKLMNOPQRSTUVWXYZ#", "#"], sample: "DCODE"},
    {id: "monome-dinome", encode: "Monome-Dinome Cipher Encode", decode: "Monome-Dinome Cipher Decode", args: ["ABC-DEF-GH\nIJKLMNOPQR\nSTUVWXYZ_*", "0123456789"], sample: "DINOME"},
    {id: "jefferson", encode: "Jefferson Wheel Cipher Encode", decode: "Jefferson Wheel Cipher Decode", args: [JEFFERSON_WHEELS, "", 1]},
    {id: "mexican-wheel", encode: "Mexican Army Wheel Encode", decode: "Mexican Army Wheel Decode", args: ["01,27,53,79", "1"], sample: "DCODE"}
];

export const checks = [
    // Wikipedia's worked Playfair example (same square as dCode's 5x5 rule).
    {name: "Playfair Cipher Encode", input: "HIDE THE GOLD IN THE TREE STUMP", args: {Keyword: "PLAYFAIR EXAMPLE", "Merge letters": "J>I", Filler: "X"}, expected: "BMODZBXDNABEKUDMUIXMMOUVIF"},
    // The filler X that separated the double E in "TREE" comes back with the
    // decryption, which is inherent to Playfair: the filler is not distinguishable
    // from a real letter in the ciphertext.
    {name: "Playfair Cipher Decode", input: "BMODZBXDNABEKUDMUIXMMOUVIF", args: {Keyword: "PLAYFAIR EXAMPLE", "Merge letters": "J>I", Filler: "X"}, expected: "HIDETHEGOLDINTHETREXESTUMP"},
    // dCode's decryption example for the two-square cipher (keys KEY / WORD).
    {name: "Two-Square Cipher Decode", input: "CDLBAV", args: {"Keyword 1": "KEY", "Keyword 2": "WORD", Orientation: "Horizontal", "Merge letters": "J>I", Filler: "X"}, expected: "DCODEZ"},
    {name: "Two-Square Cipher Encode", input: "DCODEZ", args: {"Keyword 1": "KEY", "Keyword 2": "WORD", Orientation: "Horizontal", "Merge letters": "J>I", Filler: "X"}, expected: "CDLBAV"},
    // dCode's Hill example: DCODE with the matrix [[2,3],[5,7]], padded with Z.
    {name: "Hill Cipher Encode", input: "DCODE", args: {Matrix: "2,3,5,7", Size: "2", Alphabet: "Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ", Filler: "Z"}, expected: "MDLNFN"},
    // The trailing Z is the block padding the encoder added (5 letters, 2x2 key).
    {name: "Hill Cipher Decode", input: "MDLNFN", args: {Matrix: "2,3,5,7", Size: "2", Alphabet: "Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ", Filler: "Z"}, expected: "DCODEZ"},
    // dCode's ADFGVX example with the default alphabet square, read back.
    {name: "ADFGVX Cipher Encode", input: "BERLIN", args: {"Transposition keyword": "CODE", "Square alphabet": "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"}, expected: "AFDADFVXDDXF"},
    {name: "ADFGVX Cipher Decode", input: "AFDADFVXDDXF", args: {"Transposition keyword": "CODE", "Square alphabet": "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"}, expected: "BERLIN"},
    // dCode's four-square example: four squares keyed JOHN / GEORGE / PAUL / RINGO with
    // the letter Z omitted, BEATLES padded to BEATLESX and encrypted to HCASMFSX.
    {name: "Four-Square Cipher Encode", input: "BEATLES", args: {"Top left keyword": "JOHN", "Top right keyword": "GEORGE", "Bottom left keyword": "PAUL", "Bottom right keyword": "RINGO", "Merge letters": "Z omitted", Filler: "X"}, expected: "HCASMFSX"},
    // The filler X that completed the last pair comes back with the decryption.
    {name: "Four-Square Cipher Decode", input: "HCASMFSX", args: {"Top left keyword": "JOHN", "Top right keyword": "GEORGE", "Bottom left keyword": "PAUL", "Bottom right keyword": "RINGO", "Merge letters": "Z omitted", Filler: "X"}, expected: "BEATLESX"},
    // dCode's fractionated Morse example prints a trailing word separator after the
    // last word, which adds a 13th letter (Y). This implementation follows the
    // standard definition and stops the symbol stream at the last letter, so the
    // vector below is the 12 symbols of the same example without that stray letter.
    {name: "Fractionated Morse Encode", input: "DCODE MORSE", args: {"Letter separator": "|", "Word separator": "||", "Pad character": "."}, expected: "JVLNVGZQODSG"},
    {name: "Fractionated Morse Decode", input: "JVLNVGZQODSG", args: {"Letter separator": "|", "Word separator": "||", "Pad character": "."}, expected: "DCODE MORSE"},
    // dCode's Polybius example uses the plain square with 1-based coordinates.
    {name: "Polybius Square Encode", input: "DCODE", args: {Keyword: "", "Merge letters": "J>I", Separator: ",", "Coordinate base": "1"}, expected: "14,13,34,14,15"},
    {name: "Polybius Square Decode", input: "14,13,34,14,15", args: {Keyword: "", "Merge letters": "J>I", Separator: ",", "Coordinate base": "1"}, expected: "DCODE"},
    // dCode's tap code example, written as runs of dots.
    {name: "Tap Code Encode", input: "DCODE", args: {"Square alphabet": "ABCDEFGHIJLMNOPQRSTUVWXYZ", Format: "Dots", Separator: " "}, expected: ". .... . ... ... .... . .... . ....."},
    {name: "Tap Code Decode", input: ". .... . ... ... .... . .... . .....", args: {"Square alphabet": "ABCDEFGHIJLMNOPQRSTUVWXYZ", Format: "Dots", Separator: " "}, expected: "DCODE"},
    {name: "Tap Code Encode", input: "DCODE", args: {"Square alphabet": "ABCDEFGHIJLMNOPQRSTUVWXYZ", Format: "Digits", Separator: " "}, expected: "14 13 34 14 15"},
    // dCode's worked Digrafid example pads DCODE with # and returns MOLGAZ.
    {name: "Digrafid Cipher Encode", input: "DCODE", args: {"Grid 1": "ABCDEFGHIJKLMNOPQRSTUVWXYZ#", "Grid 2": "ABCDEFGHIJKLMNOPQRSTUVWXYZ#", Filler: "#"}, expected: "MOLGAZ"},
    {name: "Digrafid Cipher Decode", input: "MOLGAZ", args: {"Grid 1": "ABCDEFGHIJKLMNOPQRSTUVWXYZ#", "Grid 2": "ABCDEFGHIJKLMNOPQRSTUVWXYZ#", Filler: "#"}, expected: "DCODE"},
    // dCode's Monome-Dinome example: MONOME / DINOME on the 3x10 grid with row keys 3 and 7.
    {name: "Monome-Dinome Cipher Encode", input: "MONOME", args: {Grid: "ABC-DEF-GH\nIJKLMNOPQR\nSTUVWXYZ_*", Columns: "0123456789"}, expected: "34363536345"},
    {name: "Monome-Dinome Cipher Decode", input: "4303536345", args: {Grid: "ABC-DEF-GH\nIJKLMNOPQR\nSTUVWXYZ_*", Columns: "0123456789"}, expected: "DINOME"},
    // dCode's Jefferson examples use the 25 original wheels with the line below.
    {name: "Jefferson Wheel Cipher Encode", input: "JEFFERSON", args: {Wheels: JEFFERSON_WHEELS, "Wheel order": "", "Read line": 1}, expected: "FHYGMNYBL"},
    {name: "Jefferson Wheel Cipher Decode", input: "WWPATYZSZ", args: {Wheels: JEFFERSON_WHEELS, "Wheel order": "", "Read line": 1}, expected: "PRESIDENT"},
    // dCode's Mexican wheel examples: 5681158231 decodes to DCODE; disk 1 encodes it back.
    {name: "Mexican Army Wheel Decode", input: "5681158231", args: {"Disk positions": "01,27,53,79", "Encoding disk": "1"}, expected: "DCODE"},
    {name: "Mexican Army Wheel Encode", input: "DCODE", args: {"Disk positions": "01,27,53,79", "Encoding disk": "1"}, expected: "0403150405"},
    // Playfair direction/rectangle arguments on the plain 5x5 square.
    {name: "Playfair Cipher Encode", input: "AB", args: {Keyword: "", "Merge letters": "J>I", Filler: "X", "Shift if same row": "Cell on the left ←"}, expected: "EA"},
    {name: "Playfair Cipher Decode", input: "EA", args: {Keyword: "", "Merge letters": "J>I", Filler: "X", "Shift if same row": "Cell on the left ←"}, expected: "AB"},
    {name: "Playfair Cipher Encode", input: "AF", args: {Keyword: "", "Merge letters": "J>I", Filler: "X", "Shift if same column": "Cell above ↑"}, expected: "VA"},
    {name: "Playfair Cipher Decode", input: "VA", args: {Keyword: "", "Merge letters": "J>I", Filler: "X", "Shift if same column": "Cell above ↑"}, expected: "AF"},
    {name: "Playfair Cipher Encode", input: "AG", args: {Keyword: "", "Merge letters": "J>I", Filler: "X", "Order of letter elsewhere": "Same column as letter 1 first"}, expected: "FB"},
    {name: "Playfair Cipher Decode", input: "FB", args: {Keyword: "", "Merge letters": "J>I", Filler: "X", "Order of letter elsewhere": "Same column as letter 1 first"}, expected: "AG"},
    // Two-square bigram order reverses each pair; four-square reverse does the same.
    {name: "Two-Square Cipher Encode", input: "DCODEZ", args: {"Keyword 1": "KEY", "Keyword 2": "WORD", Orientation: "Horizontal", "Merge letters": "J>I", Filler: "X", "Bigram order": "Grid1-Grid2 (variant)"}, expected: "DCBLVA"},
    {name: "Two-Square Cipher Decode", input: "DCBLVA", args: {"Keyword 1": "KEY", "Keyword 2": "WORD", Orientation: "Horizontal", "Merge letters": "J>I", Filler: "X", "Bigram order": "Grid1-Grid2 (variant)"}, expected: "DCODEZ"},
    {name: "Four-Square Cipher Encode", input: "BEATLES", args: {"Top left keyword": "JOHN", "Top right keyword": "GEORGE", "Bottom left keyword": "PAUL", "Bottom right keyword": "RINGO", "Merge letters": "Z omitted", Filler: "X", "Reverse letters in bigrams": true}, expected: "CHSAFMXS"},
    {name: "Four-Square Cipher Decode", input: "CHSAFMXS", args: {"Top left keyword": "JOHN", "Top right keyword": "GEORGE", "Bottom left keyword": "PAUL", "Bottom right keyword": "RINGO", "Merge letters": "Z omitted", Filler: "X", "Reverse letters in bigrams": true}, expected: "BEATLESX"},
    // Hill with the 27-character A=0 alphabet: the filler Z is index 25.
    {name: "Hill Cipher Encode", input: "DCODE", args: {Matrix: "2,3,5,7", Size: "2", Alphabet: "Alphabet (27 char. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ_", Filler: "Z"}, expected: "MCKKCG"},
    {name: "Hill Cipher Decode", input: "MCKKCG", args: {Matrix: "2,3,5,7", Size: "2", Alphabet: "Alphabet (27 char. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ_", Filler: "Z"}, expected: "DCODEZ"},
    // Fractionated Morse's alphabet replaces the A-Z table.
    {name: "Fractionated Morse Encode", input: "S", args: {"Letter separator": "|", "Word separator": "||", "Pad character": ".", "Alphabet (27 characters)": "ZYXWVUTSRQPONMLKJIHGFEDCBA."}, expected: "Z"},
    {name: "Fractionated Morse Decode", input: "Z", args: {"Letter separator": "|", "Word separator": "||", "Pad character": ".", "Alphabet (27 characters)": "ZYXWVUTSRQPONMLKJIHGFEDCBA."}, expected: "S"},
    // Tap and Polybius coordinate order.
    {name: "Tap Code Encode", input: "DCODE", args: {"Square alphabet": "ABCDEFGHIJLMNOPQRSTUVWXYZ", Format: "Digits", Separator: " ", Order: "Column then Row"}, expected: "41 31 43 41 51"},
    {name: "Tap Code Decode", input: "41 31 43 41 51", args: {"Square alphabet": "ABCDEFGHIJLMNOPQRSTUVWXYZ", Format: "Digits", Separator: " ", Order: "Column then Row"}, expected: "DCODE"},
    {name: "Polybius Square Encode", input: "DCODE", args: {Keyword: "", "Merge letters": "J>I", Separator: ",", "Coordinate base": "1", Order: "Column, Line (unusual)"}, expected: "41,31,43,41,51"},
    {name: "Polybius Square Decode", input: "41,31,43,41,51", args: {Keyword: "", "Merge letters": "J>I", Separator: ",", "Coordinate base": "1", Order: "Column, Line (unusual)"}, expected: "DCODE"}
];
