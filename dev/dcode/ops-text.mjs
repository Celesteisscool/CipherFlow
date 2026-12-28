/* dCode text ciphers ------------------------------------------------------------
 * Ragbaby, Grandpre, Collon, Bazeries, homophonic substitution, triliteral,
 * slidefair, Swagman, Ubchi, route transposition, three-square, trifid, Pollux,
 * ASCII shift, K6, K7, the Trithemius Ave Maria, Base100, keyboard change and
 * keyboard shift, recreated from the published descriptions on dcode.fr (the
 * site's code is not embedded or fetched).
 *
 * Known-answer vectors come from the worked examples on the dCode pages. Where a
 * page's example depends on a random choice (homophonic substitutes, the random
 * letters of three-square, Pollux's character pools), the vector pins the direction
 * that is deterministic and the other direction is covered by a roundtrip pair.
 */

const SUBSTITUTION = "dCode · Substitution";
const FRACTIONATION = "dCode · Fractionation";
const TRANSPOSITION = "dCode · Transposition";
const POLYGRAMMIC = "dCode · Polygrammic";

const GRANDPRE_GRID = "VOLUPTUEUX\nINQUIETUDE\nMAJESTUEUX\nOBLIGEANCE\nUNIFORMITE\nTWICKENHAM\nINGOLSTADT\nEINSIEDELN\nRYMKIEWICZ\nSHREWSBURY";
const SWAGMAN_KEY = "1 3 2 4\n3 4 1 2\n2 1 4 3\n4 2 3 1";
const K_VARIANTS = ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"];
const TRILITERAL_VARIANTS = ["Custom (Alphabet below)", "Base 3 (space=CCC)", "Base 3 (space=AAA)", "Frederici", "Cardan", "Vigenere", "Wilkins"];
const TRILITERAL_DECODE_VARIANTS = ["Automatic detection", ...TRILITERAL_VARIANTS];
const TRILITERAL_CHARSETS = ["A,B,C (default)", "1,2,3", "0,1,2"];

export const ops = [
    /* ---------------------------------------------------------------- Ragbaby */
    {
        name: "Ragbaby Cipher Encode",
        group: SUBSTITUTION,
        description: "Ragbaby cipher: every word adds the word offset to the shift and every letter position adds the letter offset, so the same letter encodes differently in every word. The alphabet can be generated from the keyword (26 letters, the original 24 without J and X, or 36 alphanumeric) or used directly; characters outside it are dropped.",
        args: [
            {name: "Keyword", type: "string", value: "SECRET"},
            {name: "Keyed alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Word offset", type: "number", value: 1},
            {name: "Letter offset", type: "number", value: 1},
            {name: "Mode", type: "option", value: ["Alphabet generated from a keyword", "Use directly this alphabet"]},
            {name: "Alphabet size", type: "option", value: ["26 letters (A-Z)", "24 letters (Original, without J and X)", "36 alphanumeric characters (A-Z0-9)"]}
        ],
        run: (input, args) => ragbabyRun(input, args[0], args[1], args[2], args[3], cfOption(args[4], ["Alphabet generated from a keyword", "Use directly this alphabet"], "Alphabet generated from a keyword"), cfOption(args[5], ["26 letters (A-Z)", "24 letters (Original, without J and X)", "36 alphanumeric characters (A-Z0-9)"], "26 letters (A-Z)"), false)
    },
    {
        name: "Ragbaby Cipher Decode",
        group: SUBSTITUTION,
        description: "Ragbaby decoder: the word offset, word number and letter position are subtracted from each letter instead of added. Use the same keyword or keyed alphabet, offsets and alphabet size as the encoder.",
        args: [
            {name: "Keyword", type: "string", value: "SECRET"},
            {name: "Keyed alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Word offset", type: "number", value: 1},
            {name: "Letter offset", type: "number", value: 1},
            {name: "Mode", type: "option", value: ["Alphabet generated from a keyword", "Use directly this alphabet"]},
            {name: "Alphabet size", type: "option", value: ["26 letters (A-Z)", "24 letters (Original, without J and X)", "36 alphanumeric characters (A-Z0-9)"]}
        ],
        run: (input, args) => ragbabyRun(input, args[0], args[1], args[2], args[3], cfOption(args[4], ["Alphabet generated from a keyword", "Use directly this alphabet"], "Alphabet generated from a keyword"), cfOption(args[5], ["26 letters (A-Z)", "24 letters (Original, without J and X)", "36 alphanumeric characters (A-Z0-9)"], "26 letters (A-Z)"), true)
    },

    /* ---------------------------------------------------------------- Grandpre */
    {
        name: "Grandpre Cipher Encode",
        group: SUBSTITUTION,
        description: "Grandpre cipher: every letter is replaced by the two labels of its cell in a 10x10 grid (rows and columns labelled 1-9 then 0). A letter can appear in several cells, so this recreation always takes the first one, while dCode picks among the duplicates.",
        args: [
            {name: "Grid", type: "string", value: GRANDPRE_GRID},
            {name: "Separator", type: "string", value: " "},
            {name: "Order", type: "option", value: ["Row-Column (by default)", "Column-Row (rare)"]}
        ],
        run: (input, args) => grandpreRun(input, args[0], args[1], cfOption(args[2], ["Row-Column (by default)", "Column-Row (rare)"], "Row-Column (by default)"), false)
    },
    {
        name: "Grandpre Cipher Decode",
        group: SUBSTITUTION,
        description: "Grandpre decoder: each pair of labels is looked up in the grid (row label first, then column label). Decoding is exact, so this is the direction dCode's worked example pins down.",
        args: [
            {name: "Grid", type: "string", value: GRANDPRE_GRID},
            {name: "Separator", type: "string", value: " "},
            {name: "Order", type: "option", value: ["Row-Column (by default)", "Column-Row (rare)"]}
        ],
        run: (input, args) => grandpreRun(input, args[0], args[1], cfOption(args[2], ["Row-Column (by default)", "Column-Row (rare)"], "Row-Column (by default)"), true)
    },

    /* ---------------------------------------------------------------- Collon */
    {
        name: "Collon Cipher Encode",
        group: SUBSTITUTION,
        description: "Collon cipher: the text is cut into blocks of N letters and each block is written as the first letter of every row it uses, followed by the last letter of every column it uses.",
        args: [
            {name: "Grid", type: "string", value: "ABCDE\nFGHIK\nLMNOP\nQRSTU\nVWXYZ"},
            {name: "Block size", type: "number", value: 2},
            {name: "Coordinates in the grid", type: "option", value: ["← First letter of the row - ↓ Last letter of column", "→ Last letter of the row - ↓ Last letter of the column", "← First letter of the row - ↑ First letter of column", "→ Last letter of the row - ↑ First letter of column", "↓ Last letter of the column - → Last letter of the row", "↓ Last letter of column - ← First letter of the row", "↑ First letter of column - → Last letter of the row", "↑ First letter of column - ← First letter of the row"]}
        ],
        run: (input, args) => collonRun(input, args[0], args[1], cfOption(args[2], ["← First letter of the row - ↓ Last letter of column", "→ Last letter of the row - ↓ Last letter of the column", "← First letter of the row - ↑ First letter of column", "→ Last letter of the row - ↑ First letter of column", "↓ Last letter of the column - → Last letter of the row", "↓ Last letter of column - ← First letter of the row", "↑ First letter of column - → Last letter of the row", "↑ First letter of column - ← First letter of the row"], "← First letter of the row - ↓ Last letter of column"), false)
    },
    {
        name: "Collon Cipher Decode",
        group: SUBSTITUTION,
        description: "Collon decoder: every block of 2N ciphertext letters is halved, the first half gives the rows and the second half the columns of the grid.",
        args: [
            {name: "Grid", type: "string", value: "ABCDE\nFGHIK\nLMNOP\nQRSTU\nVWXYZ"},
            {name: "Block size", type: "number", value: 2},
            {name: "Coordinates in the grid", type: "option", value: ["← First letter of the row - ↓ Last letter of column", "→ Last letter of the row - ↓ Last letter of the column", "← First letter of the row - ↑ First letter of column", "→ Last letter of the row - ↑ First letter of column", "↓ Last letter of the column - → Last letter of the row", "↓ Last letter of column - ← First letter of the row", "↑ First letter of column - → Last letter of the row", "↑ First letter of column - ← First letter of the row"]}
        ],
        run: (input, args) => collonRun(input, args[0], args[1], cfOption(args[2], ["← First letter of the row - ↓ Last letter of column", "→ Last letter of the row - ↓ Last letter of the column", "← First letter of the row - ↑ First letter of column", "→ Last letter of the row - ↑ First letter of column", "↓ Last letter of the column - → Last letter of the row", "↓ Last letter of column - ← First letter of the row", "↑ First letter of column - → Last letter of the row", "↑ First letter of column - ← First letter of the row"], "← First letter of the row - ↓ Last letter of column"), true)
    },

    /* ---------------------------------------------------------------- Bazeries */
    {
        name: "Bazeries Cipher Encode",
        group: SUBSTITUTION,
        description: "Bazeries cipher: the message is cut into groups whose sizes cycle through the digits of N, each group is reversed, and every letter is then replaced by the letter at the same position of a second, keyword-built square.",
        args: [
            {name: "N (group sizes)", type: "string", value: "23"},
            {name: "Grid 1 alphabet", type: "string", value: "ABCDEFGHIKLMNOPQRSTUVWXYZ"},
            {name: "Grid 2 keyword", type: "string", value: "TWENTYTHREE"}
        ],
        run: (input, args) => bazeriesRun(input, args[0], args[1], args[2], false)
    },
    {
        name: "Bazeries Cipher Decode",
        group: SUBSTITUTION,
        description: "Bazeries decoder: the substitution is read back from the second square into the first, then each group is reversed again using the same group sizes.",
        // A probe needs ciphertext of this cipher: DCODE with the default grids.
        probeInput: "DLSLO",
        args: [
            {name: "N (group sizes)", type: "string", value: "23"},
            {name: "Grid 1 alphabet", type: "string", value: "ABCDEFGHIKLMNOPQRSTUVWXYZ"},
            {name: "Grid 2 keyword", type: "string", value: "TWENTYTHREE"}
        ],
        run: (input, args) => bazeriesRun(input, args[0], args[1], args[2], true)
    },

    /* ---------------------------------------------------------------- homophonic */
    {
        name: "Homophonic Substitution Encode",
        group: SUBSTITUTION,
        description: "Homophonic substitution: every letter of a correspondence table can have several numbers and the encoder picks one, which flattens the frequencies. Order chooses between dCode's random pick and the reproducible first number of each list.",
        args: [
            {name: "Correspondence table", type: "string", value: "A(45,96,17), B(37,60), C(05,88)"},
            {name: "Separator", type: "string", value: ","},
            {name: "Keep case and special characters", type: "boolean", value: false},
            {name: "Order", type: "option", value: ["Take a random item", "Keep order (1st then 2nd, etc.)"]}
        ],
        run: (input, args) => homoRun(input, args[0], args[1], args[2] === true ? "Yes" : "No", false, cfOption(args[3], ["Take a random item", "Keep order (1st then 2nd, etc.)"], "Keep order (1st then 2nd, etc.)"))
    },
    {
        name: "Homophonic Substitution Decode",
        group: SUBSTITUTION,
        description: "Homophonic decoder: every number of the ciphertext is looked up in the correspondence table, which is exact because each number belongs to a single letter. The encoder's Order choice does not affect decoding.",
        args: [
            {name: "Correspondence table", type: "string", value: "A(45,96,17), B(37,60), C(05,88)"},
            {name: "Separator", type: "string", value: ","},
            {name: "Keep case and special characters", type: "boolean", value: false}
        ],
        run: (input, args) => homoRun(input, args[0], args[1], args[2] === true ? "Yes" : "No", true)
    },

    /* ---------------------------------------------------------------- triliteral */
    {
        name: "Triliteral Cipher Encode",
        group: FRACTIONATION,
        description: "Triliteral cipher: every symbol of the alphabet is written as three symbols, counting in base 3. Pick one of dCode's six alphabets — Base 3 with the space at CCC or AAA, Frederici, Cardan, Vigenere or Wilkins — or Custom to use the Alphabet box; Characters used writes the triplets as A,B,C, 1,2,3 or 0,1,2. The named tables have no space, so characters outside their letters are skipped. dCode's example DCODE is ABA AAC BBC ABA ABB with Base 3 (space=CCC).",
        args: [
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ "},
            {name: "Separator", type: "string", value: " "},
            {name: "Alphabet/Variant", type: "option", value: TRILITERAL_VARIANTS},
            {name: "Characters used", type: "option", value: TRILITERAL_CHARSETS}
        ],
        run: (input, args) => triliteralRun(input, args[0], args[1], false, args[2], args[3])
    },
    {
        name: "Triliteral Cipher Decode",
        group: FRACTIONATION,
        description: "Triliteral decoder: every group of three symbols is read in base 3 and looked up in the chosen alphabet. Automatic detection tries all six dCode alphabets; Test characters permutation also tries the six symbol orders (ABC, ACB, BAC, …) and returns the reading with the best English letter pairs and dictionary words, which is what separates the named alphabets whose output has no spaces. With a named alphabet, a trigram that its table repeats (I/J, U/V or V/W) decodes to the first letter printed on dCode's page.",
        args: [
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ "},
            {name: "Separator", type: "string", value: " "},
            {name: "Alphabet/Variant", type: "option", value: TRILITERAL_DECODE_VARIANTS},
            {name: "Characters used", type: "option", value: TRILITERAL_CHARSETS},
            {name: "Test characters permutation", type: "boolean", value: false}
        ],
        run: (input, args) => triliteralRun(input, args[0], args[1], true, args[2], args[3], args[4])
    },

    /* ---------------------------------------------------------------- slidefair */
    {
        name: "Slidefair Cipher Encode",
        group: "dCode · Poly-alphabetic",
        description: "Slidefair cipher: the message is taken in pairs and one key letter is used per pair. The second letter of the pair, shifted back by the key, becomes the first ciphertext letter, and the first letter shifted on by the key becomes the second.",
        args: [
            {name: "Key", type: "string", value: "ABC"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Filler", type: "string", value: "X"}
        ],
        run: (input, args) => slidefairRun(input, args[0], args[1], args[2], false)
    },
    {
        name: "Slidefair Cipher Decode",
        group: "dCode · Poly-alphabetic",
        description: "Slidefair decoder: the two shifts are swapped, so the second ciphertext letter shifted back gives the first plaintext letter and the first ciphertext letter shifted on gives the second.",
        args: [
            {name: "Key", type: "string", value: "ABC"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Filler", type: "string", value: "X"}
        ],
        run: (input, args) => slidefairRun(input, args[0], args[1], args[2], true)
    },

    /* ---------------------------------------------------------------- Swagman */
    {
        name: "Swagman Cipher Encode",
        group: TRANSPOSITION,
        description: "Swagman cipher: the text is padded and written down the columns of the grid, then every row is read in the order of the key numbers of that row (the key rows repeat when the message is taller than the key).",
        args: [
            {name: "Key grid", type: "string", value: SWAGMAN_KEY},
            {name: "Null letter", type: "string", value: "X"}
        ],
        run: (input, args) => swagmanRun(input, args[0], args[1], false)
    },
    {
        name: "Swagman Cipher Decode",
        group: TRANSPOSITION,
        description: "Swagman decoder: every ciphertext row is scattered back into the columns named by the key numbers and the plaintext is then read down the columns.",
        args: [
            {name: "Key grid", type: "string", value: SWAGMAN_KEY},
            {name: "Null letter", type: "string", value: "X"}
        ],
        run: (input, args) => swagmanRun(input, args[0], args[1], true)
    },

    /* ---------------------------------------------------------------- Ubchi */
    {
        name: "Ubchi Cipher Encode",
        group: TRANSPOSITION,
        description: "Ubchi cipher (Korean, used by German agents in WWI): the text is written under the keyword and the columns are read in alphabetical order of the key, null letters are appended, and the same transposition is applied a second time.",
        args: [
            {name: "Keyword", type: "string", value: "UBER"},
            {name: "Null letters", type: "number", value: 1},
            {name: "Null letter", type: "string", value: "X"}
        ],
        run: (input, args) => ubchiRun(input, args[0], args[1], args[2], false)
    },
    {
        name: "Ubchi Cipher Decode",
        group: TRANSPOSITION,
        description: "Ubchi decoder: undoes both transpositions and drops the null letters that were appended between them.",
        args: [
            {name: "Keyword", type: "string", value: "UBER"},
            {name: "Null letters", type: "number", value: 1},
            {name: "Null letter", type: "string", value: "X"}
        ],
        run: (input, args) => ubchiRun(input, args[0], args[1], args[2], true)
    },

    /* ---------------------------------------------------------------- route */
    {
        name: "Route Cipher Encode",
        group: TRANSPOSITION,
        description: "Route cipher: the text fills the grid along horizontal or vertical lines from the top-left and the ciphertext follows one of dCode's sixteen reading paths (horizontal or vertical, straight lines or a serpentine route, from any corner). The default keeps the original serpentine-column read; the filler completes the last row.",
        args: [
            {name: "Columns", type: "number", value: 4},
            {name: "Rows (0 = as many as needed)", type: "number", value: 3},
            {name: "Filler", type: "string", value: "."},
            {name: "Writing mode", type: "option", value: ["Horizontal Lines from top-left", "Vertical Lines from top-left"]},
            {name: "Reading mode", type: "option", value: ["Horizontal Route from top-left", "Horizontal Lines from top-left", "Vertical Route from top-left", "Vertical Lines from top-left", "Horizontal Route from top-right", "Horizontal Lines from top-right", "Vertical Route from top-right", "Vertical Lines from top-right", "Horizontal Route from bottom-right", "Horizontal Lines from bottom-right", "Vertical Route from bottom-right", "Vertical Lines from bottom-right", "Horizontal Route from bottom-left", "Horizontal Lines from bottom-left", "Vertical Route from bottom-left", "Vertical Lines from bottom-left"]}
        ],
        run: (input, args) => routeRun(input, args[0], args[1], args[2], cfOption(args[3], ["Horizontal Lines from top-left", "Vertical Lines from top-left"], "Horizontal Lines from top-left"), cfOption(args[4], ["Horizontal Route from top-left", "Horizontal Lines from top-left", "Vertical Route from top-left", "Vertical Lines from top-left", "Horizontal Route from top-right", "Horizontal Lines from top-right", "Vertical Route from top-right", "Vertical Lines from top-right", "Horizontal Route from bottom-right", "Horizontal Lines from bottom-right", "Vertical Route from bottom-right", "Vertical Lines from bottom-right", "Horizontal Route from bottom-left", "Horizontal Lines from bottom-left", "Vertical Route from bottom-left", "Vertical Lines from bottom-left"], "Vertical Route from top-left"), false)
    },
    {
        name: "Route Cipher Decode",
        group: TRANSPOSITION,
        description: "Route decoder: the ciphertext is laid along the chosen reading path and the plaintext is read in the writing direction. Use the same grid size, writing mode and reading mode as the encoder.",
        // A probe needs exactly the cells of the grid: DCODEROUTE on 4x3.
        probeInput: "DETERCOO..UD",
        args: [
            {name: "Columns", type: "number", value: 4},
            {name: "Rows (0 = as many as needed)", type: "number", value: 3},
            {name: "Filler", type: "string", value: "."},
            {name: "Writing mode", type: "option", value: ["Horizontal Lines from top-left", "Vertical Lines from top-left"]},
            {name: "Reading mode", type: "option", value: ["Horizontal Route from top-left", "Horizontal Lines from top-left", "Vertical Route from top-left", "Vertical Lines from top-left", "Horizontal Route from top-right", "Horizontal Lines from top-right", "Vertical Route from top-right", "Vertical Lines from top-right", "Horizontal Route from bottom-right", "Horizontal Lines from bottom-right", "Vertical Route from bottom-right", "Vertical Lines from bottom-right", "Horizontal Route from bottom-left", "Horizontal Lines from bottom-left", "Vertical Route from bottom-left", "Vertical Lines from bottom-left"]}
        ],
        run: (input, args) => routeRun(input, args[0], args[1], args[2], cfOption(args[3], ["Horizontal Lines from top-left", "Vertical Lines from top-left"], "Horizontal Lines from top-left"), cfOption(args[4], ["Horizontal Route from top-left", "Horizontal Lines from top-left", "Vertical Route from top-left", "Vertical Lines from top-left", "Horizontal Route from top-right", "Horizontal Lines from top-right", "Vertical Route from top-right", "Vertical Lines from top-right", "Horizontal Route from bottom-right", "Horizontal Lines from bottom-right", "Vertical Route from bottom-right", "Vertical Lines from bottom-right", "Horizontal Route from bottom-left", "Horizontal Lines from bottom-left", "Vertical Route from bottom-left", "Vertical Lines from bottom-left"], "Vertical Route from top-left"), true)
    },

    /* ---------------------------------------------------------------- three-square */
    {
        name: "Three-Square Cipher Encode",
        group: POLYGRAMMIC,
        description: "Three-square cipher: the first plaintext letter selects a column of the first square and the second letter a row of the second square; the middle square returns the ciphertext letter. The letters written around that pair are free choices, so this recreation takes the first letter of the column and of the row, while dCode picks them at random. The bigram order swaps the two lookup squares and the trigram order rearranges the three output letters.",
        args: [
            {name: "Keyword 1", type: "string", value: "ONE"},
            {name: "Keyword 2", type: "string", value: "TWO"},
            {name: "Keyword 3 (middle)", type: "string", value: "THREE"},
            {name: "Merge letters", type: "option", value: ["J>I", "I>J", "V>W", "W>V", "Z omitted"]},
            {name: "Filler", type: "string", value: "X"},
            {name: "Grid order for trigram", type: "option", value: ["1,3,2 (by default)", "1,2,3", "2,1,3", "2,3,1", "3,1,2", "3,2,1"]},
            {name: "Letter order for bigram", type: "option", value: ["1,2 (by default)", "2,1"]}
        ],
        run: (input, args) => threeSquareRun(input, args[0], args[1], args[2], cfMergeArg(args[3]), args[4], false, cfOption(args[5], ["1,3,2 (by default)", "1,2,3", "2,1,3", "2,3,1", "3,1,2", "3,2,1"], "1,3,2 (by default)"), cfOption(args[6], ["1,2 (by default)", "2,1"], "1,2 (by default)"))
    },
    {
        name: "Three-Square Cipher Decode",
        group: POLYGRAMMIC,
        description: "Three-square decoder: the trigram order says which output letter comes from which square, and the bigram order says which square holds the first and second plaintext letters. Decoding is exact, because only the row and column of the middle letter matter.",
        args: [
            {name: "Keyword 1", type: "string", value: "ONE"},
            {name: "Keyword 2", type: "string", value: "TWO"},
            {name: "Keyword 3 (middle)", type: "string", value: "THREE"},
            {name: "Merge letters", type: "option", value: ["J>I", "I>J", "V>W", "W>V", "Z omitted"]},
            {name: "Filler", type: "string", value: "X"},
            {name: "Grid order for trigram", type: "option", value: ["1,3,2 (by default)", "1,2,3", "2,1,3", "2,3,1", "3,1,2", "3,2,1"]},
            {name: "Letter order for bigram", type: "option", value: ["1,2 (by default)", "2,1"]}
        ],
        run: (input, args) => threeSquareRun(input, args[0], args[1], args[2], cfMergeArg(args[3]), args[4], true, cfOption(args[5], ["1,3,2 (by default)", "1,2,3", "2,1,3", "2,3,1", "3,1,2", "3,2,1"], "1,3,2 (by default)"), cfOption(args[6], ["1,2 (by default)", "2,1"], "1,2 (by default)"))
    },

    /* ---------------------------------------------------------------- trifid */
    {
        name: "Trifid Cipher Encode",
        group: FRACTIONATION,
        description: "Trifid cipher (Delastelle): a 27-character cube gives every letter three coordinates; the coordinates of a group of N letters are written as three rows, read back by columns and cut into new triplets, which name the ciphertext letters. The cube can be the 27-character alphabet or a keyed alphabet generated from a keyword; Show numeric trigrams appends the 1-based coordinate triplets on a second line.",
        args: [
            {name: "Group size (N)", type: "number", value: 5},
            {name: "Alphabet (27 characters)", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ_"},
            {name: "Method", type: "option", value: ["Use a Keyword to generate Grids", "Use the following grids"]},
            {name: "Keyword", type: "string", value: "DELASTELLE"},
            {name: "Show numeric trigrams", type: "boolean", value: false}
        ],
        run: (input, args) => trifidRun(input, args[0], args[1], false, cfOption(args[2], ["Use a Keyword to generate Grids", "Use the following grids"], "Use the following grids"), args[3], args[4] === true)
    },
    {
        name: "Trifid Cipher Decode",
        group: FRACTIONATION,
        description: "Trifid decoder: the coordinates of a ciphertext group are read back into the three rows and every triplet names a plaintext letter. Use the same cube: the 27-character alphabet or the same keyword-generated grids.",
        args: [
            {name: "Group size (N)", type: "number", value: 5},
            {name: "Alphabet (27 characters)", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ_"},
            {name: "Method", type: "option", value: ["Use a Keyword to generate Grids", "Use the following grids"]},
            {name: "Keyword", type: "string", value: "DELASTELLE"}
        ],
        run: (input, args) => trifidRun(input, args[0], args[1], true, cfOption(args[2], ["Use a Keyword to generate Grids", "Use the following grids"], "Use the following grids"), args[3], false)
    },

    /* ---------------------------------------------------------------- Pollux */
    {
        name: "Pollux Cipher Encode",
        group: FRACTIONATION,
        description: "Pollux cipher: the text is written in Morse, then every dot, dash and letter separator is replaced by a character of its own pool. dCode draws a random character from each pool, this recreation takes the first character of the pool so the output is reproducible.",
        args: [
            {name: "Character pools", type: "option", value: ["Alphanumeric pools", "Numeric pools"]},
            {name: "Dash replacement", type: "string", value: ""},
            {name: "Dot replacement", type: "string", value: ""},
            {name: "Space replacement", type: "string", value: ""}
        ],
        run: (input, args) => polluxRun(input, cfOption(args[0], ["Alphanumeric pools", "Numeric pools"], "Alphanumeric pools"), args[1], args[2], args[3], false)
    },
    {
        name: "Pollux Cipher Decode",
        group: FRACTIONATION,
        description: "Pollux decoder: every ciphertext character is turned back into a dot, a dash or a separator by the pools, and the Morse stream is read as letters.",
        args: [
            {name: "Character pools", type: "option", value: ["Alphanumeric pools", "Numeric pools"]},
            {name: "Dash replacement", type: "string", value: ""},
            {name: "Dot replacement", type: "string", value: ""},
            {name: "Space replacement", type: "string", value: ""}
        ],
        run: (input, args) => polluxRun(input, cfOption(args[0], ["Alphanumeric pools", "Numeric pools"], "Alphanumeric pools"), args[1], args[2], args[3], true)
    },
    {
        name: "ASCII Shift Encode",
        group: SUBSTITUTION,
        description: "ASCII shift: every ASCII character (codes 0-127) is moved by a fixed offset, circularly, so a code past 127 returns to 0 and a negative offset moves backwards. Characters above 127 pass through unchanged.",
        args: [
            {name: "Shift", type: "number", value: 1},
            {name: "Mode", type: "option", value: ["Use a shift (number) of", "Use the character (as key)", "Try all possible shifts (from 1 to 127)"]},
            {name: "Character key", type: "string", value: "A"},
            {name: "ASCII format", type: "option", value: ["String of Printable Characters (ASCII/Unicode)", "Hexadecimal 00-7F-FF", "Decimal 0-127-255", "Octal 000-177-377", "Binary 00000000-11111111", "Integer number"]}
        ],
        run: (input, args) => asciiShiftRun(input, cfNumber(args[0], 1), cfOption(args[1], ["Use a shift (number) of", "Use the character (as key)", "Try all possible shifts (from 1 to 127)"], "Use a shift (number) of"), args[2], cfOption(args[3], ["String of Printable Characters (ASCII/Unicode)", "Hexadecimal 00-7F-FF", "Decimal 0-127-255", "Octal 000-177-377", "Binary 00000000-11111111", "Integer number"], "String of Printable Characters (ASCII/Unicode)"), false)
    },
    {
        name: "ASCII Shift Decode",
        group: SUBSTITUTION,
        description: "Inverse ASCII shift: the same circular shift is applied with the offset negated, so decoding uses the offset that produced the ciphertext.",
        args: [
            {name: "Shift", type: "number", value: 1},
            {name: "Mode", type: "option", value: ["Use a shift (number) of", "Use the character (as key)", "Try all possible shifts (from 1 to 127)"]},
            {name: "Character key", type: "string", value: "A"},
            {name: "ASCII format", type: "option", value: ["String of Printable Characters (ASCII/Unicode)", "Hexadecimal 00-7F-FF", "Decimal 0-127-255", "Octal 000-177-377", "Binary 00000000-11111111", "Integer number"]}
        ],
        run: (input, args) => asciiShiftRun(input, cfNumber(args[0], 1), cfOption(args[1], ["Use a shift (number) of", "Use the character (as key)", "Try all possible shifts (from 1 to 127)"], "Use a shift (number) of"), args[2], cfOption(args[3], ["String of Printable Characters (ASCII/Unicode)", "Hexadecimal 00-7F-FF", "Decimal 0-127-255", "Octal 000-177-377", "Binary 00000000-11111111", "Integer number"], "String of Printable Characters (ASCII/Unicode)"), true)
    },
    {
        name: "K6 Code Encode",
        group: SUBSTITUTION,
        description: "K6 code: writes each letter as a number on a scale anchored at K=6. Choose one of the four published variants: increasing or decreasing, wrapped to 1-26 or allowed to run through zero into negative numbers. The separator joins the numbers and Leading zeros pads one-digit positive values.",
        args: [
            {name: "Variant", type: "option", value: K_VARIANTS},
            {name: "Separator", type: "string", value: " "},
            {name: "Leading zeros", type: "option", value: ["No", "Yes"]}
        ],
        run: (input, args) => kCodeRun(input, 6, ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"].indexOf(cfOption(args[0], ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"], "Increasing")) + 1, args[1], cfOption(args[2], ["No", "Yes"], "No") === "Yes", false)
    },
    {
        name: "K6 Code Decode",
        group: SUBSTITUTION,
        description: "Inverse K6 code: splits the numbers on the separator and turns each one back into its letter under the chosen variant. Unknown numbers become question marks.",
        args: [
            {name: "Variant", type: "option", value: K_VARIANTS},
            {name: "Separator", type: "string", value: " "},
            {name: "Leading zeros", type: "option", value: ["No", "Yes"]}
        ],
        run: (input, args) => kCodeRun(input, 6, ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"].indexOf(cfOption(args[0], ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"], "Increasing")) + 1, args[1], cfOption(args[2], ["No", "Yes"], "No") === "Yes", true)
    },
    {
        name: "K7 Code Encode",
        group: SUBSTITUTION,
        description: "K7 code: the K6 scale moved one step, anchored at K=7, with the same four published variants. The separator joins the numbers and Leading zeros pads one-digit positive values.",
        args: [
            {name: "Variant", type: "option", value: K_VARIANTS},
            {name: "Separator", type: "string", value: " "},
            {name: "Leading zeros", type: "option", value: ["No", "Yes"]}
        ],
        run: (input, args) => kCodeRun(input, 7, ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"].indexOf(cfOption(args[0], ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"], "Increasing")) + 1, args[1], cfOption(args[2], ["No", "Yes"], "No") === "Yes", false)
    },
    {
        name: "K7 Code Decode",
        group: SUBSTITUTION,
        description: "Inverse K7 code: splits the numbers on the separator and turns each one back into its letter under the chosen variant. Unknown numbers become question marks.",
        args: [
            {name: "Variant", type: "option", value: K_VARIANTS},
            {name: "Separator", type: "string", value: " "},
            {name: "Leading zeros", type: "option", value: ["No", "Yes"]}
        ],
        run: (input, args) => kCodeRun(input, 7, ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"].indexOf(cfOption(args[0], ["Increasing", "Increasing (negative values)", "Decreasing", "Decreasing (negative values)"], "Increasing")) + 1, args[1], cfOption(args[2], ["No", "Yes"], "No") === "Yes", true)
    },
    {
        name: "Trithemius Ave Maria Encode",
        group: SUBSTITUTION,
        description: "Trithemius Ave Maria: replaces each letter with one of two Latin words from the first page of the Polygraphia, alternating the two columns so the result reads as a litany. The French variant uses the one-phrase-per-letter table printed on the same dCode page. The alphabet has no J, V or W; they fold to I and U. Non-letters are not encoded.",
        args: [
            {name: "Separator", type: "string", value: " "},
            {name: "Variant", type: "option", value: ["Latin (original)", "French"]}
        ],
        run: (input, args) => aveMariaRun(input, args[0], cfOption(args[1], ["Latin (original)", "French"], "Latin (original)"), false)
    },
    {
        name: "Trithemius Ave Maria Decode",
        group: SUBSTITUTION,
        description: "Inverse Trithemius Ave Maria: matches each Latin word case-insensitively against both columns of the first Polygraphia page, or each French phrase against the French table, and writes its letter. Punctuation is passed through and unrecognised words are ignored, as the page's decoder does.",
        args: [
            {name: "Separator", type: "string", value: " "},
            {name: "Variant", type: "option", value: ["Latin (original)", "French"]}
        ],
        run: (input, args) => aveMariaRun(input, args[0], cfOption(args[1], ["Latin (original)", "French"], "Latin (original)"), true)
    },
    {
        name: "Base100 Encode",
        group: SUBSTITUTION,
        description: "Base100 (Base💯): encodes the text as UTF-8 and represents every byte as one emoji, adding the byte value to U+1F3F7 (the range U+1F3F7..U+1F4F6). A Unicode character can therefore produce several emoji.",
        args: [],
        run: (input) => base100Run(input, false)
    },
    {
        name: "Base100 Decode",
        group: SUBSTITUTION,
        description: "Inverse Base100: subtracts U+1F3F7 from each emoji in the range to recover the bytes, ignores other characters, and decodes the bytes as UTF-8. Invalid UTF-8 is reported rather than corrupted.",
        args: [],
        run: (input) => base100Run(input, true)
    },
    {
        name: "Keyboard Change Encode",
        group: SUBSTITUTION,
        description: "Keyboard layout change: maps each letter to the same position in another printed layout, as if the same physical key were pressed under a different layout. QWERTY, QWERTZ, AZERTY, DVORAK and BEPO are supported; case is preserved and non-letters pass through. BEPO's printed string includes its accented keys.",
        args: [
            {name: "From layout", type: "option", value: ["QWERTY", "QWERTZ", "AZERTY", "DVORAK", "BEPO", "ABC…XYZ (Alphabet)", "Case change (abc⇆ABC)"]},
            {name: "To layout", type: "option", value: ["QWERTY", "QWERTZ", "AZERTY", "DVORAK", "BEPO", "ABC…XYZ (Alphabet)", "Case change (abc⇆ABC)"]}
        ],
        run: (input, args) => keyboardChangeRun(input, args[0], args[1], false)
    },
    {
        name: "Keyboard Change Decode",
        group: SUBSTITUTION,
        description: "Inverse keyboard layout change: applies the same positional substitution with the source and target layouts reversed; case is preserved and non-letters pass through. BEPO's printed string includes its accented keys.",
        args: [
            {name: "From layout", type: "option", value: ["QWERTY", "QWERTZ", "AZERTY", "DVORAK", "BEPO", "ABC…XYZ (Alphabet)", "Case change (abc⇆ABC)"]},
            {name: "To layout", type: "option", value: ["QWERTY", "QWERTZ", "AZERTY", "DVORAK", "BEPO", "ABC…XYZ (Alphabet)", "Case change (abc⇆ABC)"]}
        ],
        run: (input, args) => keyboardChangeRun(input, args[0], args[1], true)
    },
    {
        name: "Keyboard Shift Encode",
        group: SUBSTITUTION,
        description: "Keyboard shift: replaces each key with its neighbour on the chosen physical layout (QWERTY, QWERTZ, AZERTY, DVORAK, Colemak). Besides the four fixed directions, the shift can alternate left/right or up/down, rotate a quarter turn after every character, and move one to five keys per step. Left/right can wrap within a row; up/down wrap through the letter rows (skipping the digit row) and keep the character's index. Case is preserved.",
        args: [
            {name: "Layout", type: "option", value: ["QWERTY", "QWERTZ", "AZERTY", "DVORAK", "Colemak"]},
            {name: "Shift direction", type: "option", value: ["Right →", "Left ←", "Up ↑", "Bottom ↓", "Alternately Right then Left →,←", "Alternately Left then Right ←,→", "Alternately Up then Down ↑↓", "Alternately Down then Up ↓↑", "Right + Clockwise rotation →↻", "Left + Clockwise rotation ←↻", "Up + Clockwise rotation ↑↻", "Bottom + Clockwise rotation ↓↻", "Right + Anti-Clockwise rotation →↺", "Left + Anti-Clockwise rotation ←↺", "Up + Anti-Clockwise rotation ↑↺", "Bottom + Anti-Clockwise rotation ↓↺"]},
            {name: "Step", type: "number", value: 1},
            {name: "Wrap at row ends", type: "option", value: ["Yes", "No"]},
            {name: "Use only alphanumeric characters", type: "boolean", value: false}
        ],
        run: (input, args) => keyboardShiftRun(input, args[0], args[1], args[2], args[3], args[4] === true ? "Yes" : "No", false)
    },
    {
        name: "Keyboard Shift Decode",
        group: SUBSTITUTION,
        description: "Inverse keyboard shift: applies the opposite movement on the same layout, keeping the same alternating/rotating direction pattern, step and wrap rule; case is preserved and non-letters pass through.",
        args: [
            {name: "Layout", type: "option", value: ["QWERTY", "QWERTZ", "AZERTY", "DVORAK", "Colemak"]},
            {name: "Shift direction", type: "option", value: ["Right →", "Left ←", "Up ↑", "Bottom ↓", "Alternately Right then Left →,←", "Alternately Left then Right ←,→", "Alternately Up then Down ↑↓", "Alternately Down then Up ↓↑", "Right + Clockwise rotation →↻", "Left + Clockwise rotation ←↻", "Up + Clockwise rotation ↑↻", "Bottom + Clockwise rotation ↓↻", "Right + Anti-Clockwise rotation →↺", "Left + Anti-Clockwise rotation ←↺", "Up + Anti-Clockwise rotation ↑↺", "Bottom + Anti-Clockwise rotation ↓↺"]},
            {name: "Step", type: "number", value: 1},
            {name: "Wrap at row ends", type: "option", value: ["Yes", "No"]},
            {name: "Use only alphanumeric characters", type: "boolean", value: false}
        ],
        run: (input, args) => keyboardShiftRun(input, args[0], args[1], args[2], args[3], args[4] === true ? "Yes" : "No", true)
    }
];

const POLLUX_POOLS = ["Alphanumeric pools"];
const TRIFID = [5, "ABCDEFGHIJKLMNOPQRSTUVWXYZ_"];

export const pairs = [
    {id: "ragbaby", encode: "Ragbaby Cipher Encode", decode: "Ragbaby Cipher Decode", args: ["", "SECRTABDFGHIJKLMNOPQUVWXYZ", 1, 1, "Use directly this alphabet", "26 letters (A-Z)"], sample: "ATTACKATDAWN"},
    {id: "grandpre", encode: "Grandpre Cipher Encode", decode: "Grandpre Cipher Decode", args: [GRANDPRE_GRID, " ", "Row-Column (by default)"], sample: "GRANDPRE"},
    {id: "collon", encode: "Collon Cipher Encode", decode: "Collon Cipher Decode", args: ["ABCDE\nFGHIK\nLMNOP\nQRSTU\nVWXYZ", 2, "← First letter of the row - ↓ Last letter of column"], sample: "DCODE"},
    {id: "bazeries", encode: "Bazeries Cipher Encode", decode: "Bazeries Cipher Decode", args: ["23", "ABCDEFGHIKLMNOPQRSTUVWXYZ", "TWENTYTHREE"], sample: "DCODEZ"},
    {id: "homophonic", encode: "Homophonic Substitution Encode", decode: "Homophonic Substitution Decode", args: ["A(45,96,17), B(37,60), C(05,88)", ",", false, "Keep order (1st then 2nd, etc.)"], sample: "ABC"},
    {id: "triliteral", encode: "Triliteral Cipher Encode", decode: "Triliteral Cipher Decode", args: ["ABCDEFGHIJKLMNOPQRSTUVWXYZ ", " ", "Base 3 (space=CCC)"], sample: "DCODE"},
    {id: "slidefair", encode: "Slidefair Cipher Encode", decode: "Slidefair Cipher Decode", args: ["ABC", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "X"], sample: "MESSAGES"},
    {id: "swagman", encode: "Swagman Cipher Encode", decode: "Swagman Cipher Decode", args: [SWAGMAN_KEY, "X"], sample: "DCODESWAGMANCIPH"},
    {id: "ubchi", encode: "Ubchi Cipher Encode", decode: "Ubchi Cipher Decode", args: ["UBER", 1, "X"], sample: "SECRET"},
    {id: "route", encode: "Route Cipher Encode", decode: "Route Cipher Decode", args: [4, 3, ".", "Horizontal Lines from top-left", "Vertical Route from top-left"], sample: "DCODEROUTEAB"},
    {id: "threesquare", encode: "Three-Square Cipher Encode", decode: "Three-Square Cipher Decode", args: ["ONE", "TWO", "THREE", "Z omitted", "X", "1,3,2 (by default)", "1,2 (by default)"], sample: "MESSAGES"},
    {id: "trifid", encode: "Trifid Cipher Encode", decode: "Trifid Cipher Decode", args: [5, "ABCDEFGHIJKLMNOPQRSTUVWXYZ_", "Use the following grids", "DELASTELLE", false], sample: "SECRET"},
    {id: "pollux", encode: "Pollux Cipher Encode", decode: "Pollux Cipher Decode", args: ["Alphanumeric pools", "", "", ""], sample: "CASTOR"},
    {id: "ascii-shift", encode: "ASCII Shift Encode", decode: "ASCII Shift Decode", args: [1, "Use a shift (number) of", "A", "String of Printable Characters (ASCII/Unicode)"], sample: "DCODE"},
    {id: "k6", encode: "K6 Code Encode", decode: "K6 Code Decode", args: ["Increasing", "/", "No"], sample: "DCODE"},
    {id: "k7", encode: "K7 Code Encode", decode: "K7 Code Decode", args: ["Increasing", ".", "No"], sample: "DCODE"},
    {id: "ave-maria", encode: "Trithemius Ave Maria Encode", decode: "Trithemius Ave Maria Decode", args: [" ", "Latin (original)"], sample: "DCODE"},
    {id: "base100", encode: "Base100 Encode", decode: "Base100 Decode", args: []},
    {id: "keyboard-change", encode: "Keyboard Change Encode", decode: "Keyboard Change Decode", args: ["QWERTY", "AZERTY"]},
    {id: "keyboard-shift", encode: "Keyboard Shift Encode", decode: "Keyboard Shift Decode", args: ["QWERTY", "Right →", 1, "Yes", false], sample: "DCODE"},
    {id: "columnar-vh", encode: "Columnar Transposition Encode (padded)", decode: "Columnar Transposition Decode (padded)", args: ["COL", "X", true, "Write by columns, read by rows"], sample: "MESSAGE!"},
    {id: "columnar-vv", encode: "Columnar Transposition Encode (padded)", decode: "Columnar Transposition Decode (padded)", args: ["COL", "X", true, "Write by columns, read by columns"], sample: "MESSAGE!"},
    {id: "route-horizontal", encode: "Route Cipher Encode", decode: "Route Cipher Decode", args: [4, 3, ".", "Horizontal Lines from top-left", "Horizontal Route from top-left"], sample: "DCODEROUTEAB"},
    {id: "route-vertical", encode: "Route Cipher Encode", decode: "Route Cipher Decode", args: [4, 3, ".", "Vertical Lines from top-left", "Horizontal Lines from top-left"], sample: "DCODEROUTEAB"},
    {id: "spiral-outward", encode: "Spiral Cipher Encode", decode: "Spiral Cipher Decode", args: ["Outward, start by bottom, counterclockwise", "Columns", "X", "spaces and punctuation"], sample: "CYCLONIC!"},
    {id: "threesquare-123", encode: "Three-Square Cipher Encode", decode: "Three-Square Cipher Decode", args: ["ONE", "TWO", "THREE", "Z omitted", "X", "1,2,3", "1,2 (by default)"], sample: "MESSAGES"},
    {id: "threesquare-21", encode: "Three-Square Cipher Encode", decode: "Three-Square Cipher Decode", args: ["ONE", "TWO", "THREE", "Z omitted", "X", "1,3,2 (by default)", "2,1"], sample: "MESSAGES"},
    {id: "trifid-keyword", encode: "Trifid Cipher Encode", decode: "Trifid Cipher Decode", args: [5, "ABCDEFGHIJKLMNOPQRSTUVWXYZ_", "Use a Keyword to generate Grids", "DELASTELLE", false], sample: "SECRET"},
    {id: "ave-maria-french", encode: "Trithemius Ave Maria Encode", decode: "Trithemius Ave Maria Decode", args: [" ", "French"], sample: "DCODE"},
    {id: "keyboard-change-bepo", encode: "Keyboard Change Encode", decode: "Keyboard Change Decode", args: ["QWERTY", "BEPO"], sample: "QWAZ"},
    {id: "keyboard-shift-alternating", encode: "Keyboard Shift Encode", decode: "Keyboard Shift Decode", args: ["QWERTY", "Alternately Right then Left →,←", 1, "Yes", false], sample: "DCODE"},
    {id: "keyboard-shift-rotating", encode: "Keyboard Shift Encode", decode: "Keyboard Shift Decode", args: ["QWERTY", "Right + Clockwise rotation →↻", 1, "Yes", false], sample: "DCODE"}
];

export const checks = [
    // dCode's Ragbaby example, which is printed with the original 24-letter alphabet.
    {name: "Ragbaby Cipher Encode", input: "RAG BABY", args: {"Keyed alphabet": "ALPHBETCDFGIKMNOQRSUVWYZ", Mode: "Use directly this alphabet", "Alphabet size": "24 letters (Original, without J and X)"}, expected: "SPM THDH"},
    // dCode's Grandpre example grid and its decryption example.
    {name: "Grandpre Cipher Decode", input: "73 09 78 22 29 15 03 88", args: {Grid: GRANDPRE_GRID, Separator: " "}, expected: "GRANDPRE"},
    // dCode's Collon examples (N=2 with one grid, N=3 with another).
    {name: "Collon Cipher Encode", input: "DCODE", args: {Grid: "ABCDE\nFGHIK\nLMNOP\nQRSTU\nVWXYZ", "Block size": 2}, expected: "AAYXLAYYAZ"},
    {name: "Collon Cipher Decode", input: "AKKXZVKKKVZY", args: {Grid: "ABCDE\nFGHIJ\nKLMNO\nPQRST\nUVXYZ", "Block size": 3}, expected: "COLLON"},
    // dCode's Bazeries example (N=23, grids from the alphabet and TWENTYTHREE).
    {name: "Bazeries Cipher Encode", input: "DCODE", args: {"N (group sizes)": "23", "Grid 1 alphabet": "ABCDEFGHIKLMNOPQRSTUVWXYZ", "Grid 2 keyword": "TWENTYTHREE"}, expected: "DLSLO"},
    // dCode's homophonic decryption example.
    {name: "Homophonic Substitution Decode", input: "34,25,10", args: {"Correspondence table": "A(87,34,11), B(25,80), C(10,55)", Separator: ","}, expected: "ABC"},
    // dCode's triliteral example: DCODE is written as base 3 triplets.
    {name: "Triliteral Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " "}, expected: "ABA AAC BBC ABA ABB"},
    {name: "Triliteral Cipher Decode", input: "ABA AAC BBC ABA ABB", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Base 3 (space=CCC)"}, expected: "DCODE"},
    // The six alphabets printed on the dCode page, and the three symbol sets.
    {name: "Triliteral Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Base 3 (space=AAA)"}, expected: "ABB ABA BCA ABB ABC"},
    {name: "Triliteral Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Frederici"}, expected: "ABB ABA BCB ABB ABC"},
    {name: "Triliteral Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Cardan"}, expected: "ACC ACA CBA ACC ACB"},
    {name: "Triliteral Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Vigenere"}, expected: "AAA BAC CCA AAA AAC"},
    {name: "Triliteral Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Wilkins"}, expected: "BAA AAC ABC BAA BBA"},
    {name: "Triliteral Cipher Decode", input: "ABB ABA BCB ABB ABC", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Frederici"}, expected: "DCODE"},
    {name: "Triliteral Cipher Decode", input: "ACC ACA CBA ACC ACB", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Cardan"}, expected: "DCODE"},
    {name: "Triliteral Cipher Decode", input: "AAA BAC CCA AAA AAC", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Vigenere"}, expected: "DCODE"},
    {name: "Triliteral Cipher Decode", input: "BAA AAC ABC BAA BBA", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Wilkins"}, expected: "DCODE"},
    {name: "Triliteral Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Characters used": "1,2,3"}, expected: "121 113 223 121 122"},
    {name: "Triliteral Cipher Decode", input: "121 113 223 121 122", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Base 3 (space=CCC)", "Characters used": "1,2,3"}, expected: "DCODE"},
    {name: "Triliteral Cipher Decode", input: "ACA AAB CCB ACA ACC", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Test characters permutation": true}, expected: "DCODE"},
    {name: "Triliteral Cipher Decode", input: "ABB ABA BCB ABB ABC", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Automatic detection"}, expected: "DCODE"},
    // A longer multi-word probe for automatic detection: the phrase is encoded with the
    // space at AAA, so the decoder has to choose the variant and the symbol order itself.
    // The correct reading scores 68.0 against 19.5 for the runner-up.
    {name: "Triliteral Cipher Decode", input: "CAC CAA BAA BBA BAA CAC ABC CAA AAB BBA AAA ABA BAA BCB ACC ABC CAA AAA AAB CBA CAC BCA BBB AAB CAC BAA ABA AAA ABB ABC CAC ABC ABA CAC BAA BCA BBC AAA CBC BCA CAA BAC CAB", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Automatic detection"}, expected: "TRILITERAL CIPHER AUTOMATIC DETECTION WORKS"},
    // Cardan's table has no space, so the plaintext is one run: the word evidence must
    // find SAYS and RELAX instead of preferring a scramble with a better vowel ratio.
    {name: "Triliteral Cipher Decode", input: "CAB BAA AAC CCA CBC BAB CCC CCC AAC BCC CCC BAA ACB CAA AAC BCA", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ", Separator: " ", "Alphabet/Variant": "Automatic detection"}, expected: "KRAMPUSSAYSRELAX"},
    // dCode's slidefair example (key ABC, the last pair padded with X).
    {name: "Slidefair Cipher Encode", input: "MESSAGE", args: {Key: "ABC", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", Filler: "X"}, expected: "EMRTECXE"},
    {name: "Slidefair Cipher Decode", input: "EMRTECXE", args: {Key: "ABC", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", Filler: "X"}, expected: "MESSAGEX"},
    // dCode's Swagman example (4x4 key, 18 letters padded to 20 with X).
    {name: "Swagman Cipher Encode", input: "DCODESWAGMANCIPHER", args: {"Key grid": SWAGMAN_KEY, "Null letter": "X"}, expected: "DASHNECWAORCXGIDEPMX"},
    // dCode's trifid example: the coordinates of SECRET in the 27-character cube,
    // read by rows and cut into triplets, spell out SJLKZT (the page prints the same
    // triplets with 1-based digits: 311 211 213 212 332 312).
    {name: "Trifid Cipher Encode", input: "SECRET", args: {"Group size (N)": 5, "Alphabet (27 characters)": "ABCDEFGHIJKLMNOPQRSTUVWXYZ_", Method: "Use the following grids"}, expected: "SJLKZT"},
    {name: "Trifid Cipher Decode", input: "SJLKZT", args: {"Group size (N)": 5, "Alphabet (27 characters)": "ABCDEFGHIJKLMNOPQRSTUVWXYZ_", Method: "Use the following grids"}, expected: "SECRET"},
    // dCode's Ubchi example: SECRET under the key UBER with one null letter.
    {name: "Ubchi Cipher Encode", input: "SECRET", args: {Keyword: "UBER", "Null letters": 1, "Null letter": "X"}, expected: "TECXRES"},
    // dCode's route example: DCODEROUTE on a 4x3 grid read as a serpentine column.
    {name: "Route Cipher Encode", input: "DCODEROUTE", args: {Columns: 4, Rows: 3, Filler: ".", "Reading mode": "Vertical Route from top-left"}, expected: "DETERCOO..UD"},
    // dCode's three-square ciphertext (keys ONE / TWO / THREE) read back. The last
    // letter is the padding the encoder added, which decoding cannot tell apart from
    // a real letter; it is whatever letter of the second square the encoder chose.
    {name: "Three-Square Cipher Decode", input: "TKDGNVSAFRAV", args: {"Keyword 1": "ONE", "Keyword 2": "TWO", "Keyword 3 (middle)": "THREE", "Merge letters": "Z omitted", Filler: "X"}, expected: "MESSAGEY"},
    // dCode's ASCII shift example: A (65) shifted by 40 becomes i (105).
    {name: "ASCII Shift Encode", input: "A", args: {Shift: 40}, expected: "i"},
    {name: "ASCII Shift Decode", input: "i", args: {Shift: 40}, expected: "A"},
    // dCode's K6 example: DCODE is 25/24/10/25/26 on the increasing scale.
    {name: "K6 Code Encode", input: "DCODE", args: {Variant: "Increasing", Separator: "/", "Leading zeros": "No"}, expected: "25/24/10/25/26"},
    {name: "K6 Code Decode", input: "25/24/10/25/26", args: {Variant: "Increasing", Separator: "/", "Leading zeros": "No"}, expected: "DCODE"},
    // The negative variant puts A at -4 and E at 0.
    {name: "K6 Code Encode", input: "AE", args: {Variant: "Increasing (negative values)", Separator: "/", "Leading zeros": "No"}, expected: "-4/0"},
    // dCode's K7 example: DCODE is 26.25.11.26.1 on the increasing scale.
    {name: "K7 Code Encode", input: "DCODE", args: {Variant: "Increasing", Separator: ".", "Leading zeros": "No"}, expected: "26.25.11.26.1"},
    {name: "K7 Code Decode", input: "26.25.11.26.1", args: {Variant: "Increasing", Separator: ".", "Leading zeros": "No"}, expected: "DCODE"},
    // The decreasing negative variant puts A at 17 and E at 13.
    {name: "K7 Code Encode", input: "AE", args: {Variant: "Decreasing (negative values)", Separator: ".", "Leading zeros": "No"}, expected: "17.13"},
    // dCode's Ave Maria example for DCODE, with the two columns alternating.
    {name: "Trithemius Ave Maria Encode", input: "DCODE", args: {Separator: " "}, expected: "opifex pius imperator piissimus dominus"},
    {name: "Trithemius Ave Maria Decode", input: "Opifex pius Imperator piissimus Dominus", args: {Separator: " "}, expected: "DCODE"},
    // dCode's Base100 example: Base100 encodes to these seven emoji; byte 65 is U+1F438.
    {name: "Base100 Encode", input: "Base100", args: {}, expected: "🐹👘👪👜🐨🐧🐧"},
    {name: "Base100 Encode", input: "A", args: {}, expected: "🐸"},
    // The page's UTF-8 example: these four bytes are the emoji U+1F4AF (💯).
    {name: "Base100 Decode", input: "📧💖💉💦", args: {}, expected: "💯"},
    // dCode's keyboard-change example: AZERTY A is the key printed Q on QWERTY.
    {name: "Keyboard Change Encode", input: "AZERTY", args: {"From layout": "AZERTY", "To layout": "QWERTY"}, expected: "QWERTY"},
    {name: "Keyboard Change Decode", input: "QWERTY", args: {"From layout": "AZERTY", "To layout": "QWERTY"}, expected: "AZERTY"},
    // dCode's keyboard-shift example: DCODE one key right on QWERTY is FVPFR.
    {name: "Keyboard Shift Encode", input: "DCODE", args: {Layout: "QWERTY", "Shift direction": "Right →", "Wrap at row ends": "Yes"}, expected: "FVPFR"},
    {name: "Keyboard Shift Decode", input: "FVPFR", args: {Layout: "QWERTY", "Shift direction": "Right →", "Wrap at row ends": "Yes"}, expected: "DCODE"},
    // Up/down use the same character index in the adjacent row.
    {name: "Keyboard Shift Encode", input: "ADG", args: {Layout: "QWERTY", "Shift direction": "Bottom ↓", "Wrap at row ends": "Yes"}, expected: "ZCB"},
    {name: "Keyboard Shift Decode", input: "ZCB", args: {Layout: "QWERTY", "Shift direction": "Bottom ↓", "Wrap at row ends": "Yes"}, expected: "ADG"},
    // Wrapping: M is the last bottom-row key, so right wraps to Z, or stays with wrap off.
    {name: "Keyboard Shift Encode", input: "M", args: {Layout: "QWERTY", "Shift direction": "Right →", "Wrap at row ends": "Yes"}, expected: "Z"},
    {name: "Keyboard Shift Encode", input: "M", args: {Layout: "QWERTY", "Shift direction": "Right →", "Wrap at row ends": "No"}, expected: "M"},
    // New arguments: a keyword-built 36-character alphabet (the digit cases prove the
    // alphanumeric alphabet is used), the column-row order, and the edge modes.
    {name: "Ragbaby Cipher Encode", input: "ABC123", args: {Keyword: "SECRET", Mode: "Alphabet generated from a keyword", "Alphabet size": "36 alphanumeric characters (A-Z0-9)"}, expected: "BFA579"},
    {name: "Grandpre Cipher Decode", input: "37 90 87 22 92 51 30 88", args: {Grid: GRANDPRE_GRID, Separator: " ", Order: "Column-Row (rare)"}, expected: "GRANDPRE"},
    {name: "Collon Cipher Encode", input: "A", args: {Grid: "ABCDE\nFGHIK\nLMNOP\nQRSTU\nVWXYZ", "Block size": 1, "Coordinates in the grid": "→ Last letter of the row - ↓ Last letter of the column"}, expected: "EV"},
    {name: "Collon Cipher Encode", input: "A", args: {Grid: "ABCDE\nFGHIK\nLMNOP\nQRSTU\nVWXYZ", "Block size": 1, "Coordinates in the grid": "↓ Last letter of the column - → Last letter of the row"}, expected: "VE"},
    {name: "Collon Cipher Decode", input: "VE", args: {Grid: "ABCDE\nFGHIK\nLMNOP\nQRSTU\nVWXYZ", "Block size": 1, "Coordinates in the grid": "↓ Last letter of the column - → Last letter of the row"}, expected: "A"},
    // Keep case leaves characters the table does not list, and Pollux's custom symbols
    // replace the pools entirely.
    {name: "Homophonic Substitution Encode", input: "Ab!", args: {"Correspondence table": "A(45,96,17), B(37,60), C(05,88)", Separator: ",", "Keep case and special characters": true, Order: "Keep order (1st then 2nd, etc.)"}, expected: "45,37,!"},
    {name: "Pollux Cipher Encode", input: "E", args: {"Character pools": "Alphanumeric pools", "Dash replacement": "-", "Dot replacement": "#", "Space replacement": "|"}, expected: "#"},
    {name: "Pollux Cipher Decode", input: "#", args: {"Character pools": "Alphanumeric pools", "Dash replacement": "-", "Dot replacement": "#", "Space replacement": "|"}, expected: "E"},
    // ASCII character key ("!" is 33) and the hexadecimal format.
    {name: "ASCII Shift Encode", input: "A", args: {Shift: 1, Mode: "Use the character (as key)", "Character key": "!", "ASCII format": "String of Printable Characters (ASCII/Unicode)"}, expected: "b"},
    {name: "ASCII Shift Encode", input: "AB", args: {Shift: 1, Mode: "Use a shift (number) of", "Character key": "A", "ASCII format": "Hexadecimal 00-7F-FF"}, expected: "42 43"},
    {name: "ASCII Shift Decode", input: "42 43", args: {Shift: 1, Mode: "Use a shift (number) of", "Character key": "A", "ASCII format": "Hexadecimal 00-7F-FF"}, expected: "AB"},
    // DVORAK and the case-change layout, plus the alphanumeric filter.
    {name: "Keyboard Change Encode", input: "Q", args: {"From layout": "QWERTY", "To layout": "DVORAK"}, expected: "P"},
    {name: "Keyboard Change Encode", input: "AbC", args: {"From layout": "QWERTY", "To layout": "Case change (abc⇆ABC)"}, expected: "aBc"},
    {name: "Keyboard Shift Encode", input: "D", args: {Layout: "DVORAK", "Shift direction": "Right →", "Wrap at row ends": "Yes"}, expected: "H"},
    {name: "Keyboard Shift Encode", input: "D!", args: {Layout: "QWERTY", "Shift direction": "Right →", "Wrap at row ends": "Yes", "Use only alphanumeric characters": true}, expected: "F"},
    // Columnar's other two modes: writing down columns and reading either rows or columns.
    {name: "Columnar Transposition Encode (padded)", input: "MESSAGE!", args: {Key: "COL", Filler: "X", Mode: "Write by columns, read by rows"}, expected: "MESE!ASXG"},
    {name: "Columnar Transposition Decode (padded)", input: "MESE!ASXG", args: {Key: "COL", Filler: "X", Mode: "Write by columns, read by rows"}, expected: "MESSAGE!"},
    {name: "Columnar Transposition Encode (padded)", input: "MESSAGE!", args: {Key: "COL", Filler: "X", Mode: "Write by columns, read by columns"}, expected: "MESE!XSAG"},
    {name: "Columnar Transposition Decode (padded)", input: "MESE!XSAG", args: {Key: "COL", Filler: "X", Mode: "Write by columns, read by columns"}, expected: "MESSAGE!"},
    // Route: the horizontal serpentine read of the same 4x3 grid.
    {name: "Route Cipher Encode", input: "DCODEROUTEAB", args: {Columns: 4, Rows: 3, Filler: ".", "Writing mode": "Horizontal Lines from top-left", "Reading mode": "Horizontal Route from top-left"}, expected: "DCODUORETEAB"},
    {name: "Route Cipher Decode", input: "DCODUORETEAB", args: {Columns: 4, Rows: 3, Filler: ".", "Writing mode": "Horizontal Lines from top-left", "Reading mode": "Horizontal Route from top-left"}, expected: "DCODEROUTEAB"},
    // Three-square: a different trigram order and the swapped bigram lookup.
    {name: "Three-Square Cipher Encode", input: "MESSAGE", args: {"Keyword 1": "ONE", "Keyword 2": "TWO", "Keyword 3 (middle)": "THREE", "Merge letters": "Z omitted", Filler: "X", "Grid order for trigram": "1,2,3"}, expected: "BCKASNACAESE"},
    {name: "Three-Square Cipher Decode", input: "BCKASNACAESE", args: {"Keyword 1": "ONE", "Keyword 2": "TWO", "Keyword 3 (middle)": "THREE", "Merge letters": "Z omitted", Filler: "X", "Grid order for trigram": "1,2,3"}, expected: "MESSAGEX"},
    {name: "Three-Square Cipher Encode", input: "MESSAGE", args: {"Keyword 1": "ONE", "Keyword 2": "TWO", "Keyword 3 (middle)": "THREE", "Merge letters": "Z omitted", Filler: "X", "Letter order for bigram": "2,1"}, expected: "ETMANSAFTAWC"},
    {name: "Three-Square Cipher Decode", input: "ETMANSAFTAWC", args: {"Keyword 1": "ONE", "Keyword 2": "TWO", "Keyword 3 (middle)": "THREE", "Merge letters": "Z omitted", Filler: "X", "Letter order for bigram": "2,1"}, expected: "MESSAGEX"},
    // Trifid: the keyword-generated cube and the page's numeric ciphertext trigrams.
    {name: "Trifid Cipher Encode", input: "SECRET", args: {"Group size (N)": 5, Method: "Use a Keyword to generate Grids", Keyword: "DELASTELLE"}, expected: "DRBSKT"},
    {name: "Trifid Cipher Decode", input: "DRBSKT", args: {"Group size (N)": 5, Method: "Use a Keyword to generate Grids", Keyword: "DELASTELLE"}, expected: "SECRET"},
    {name: "Trifid Cipher Encode", input: "SECRET", args: {"Group size (N)": 5, Method: "Use the following grids", "Alphabet (27 characters)": "ABCDEFGHIJKLMNOPQRSTUVWXYZ_", "Show numeric trigrams": true}, expected: "SJLKZT\n311 211 213 212 332 312"},
    // The French Ave Maria table from the same page.
    {name: "Trithemius Ave Maria Encode", input: "DCODE", args: {Separator: " ", Variant: "French"}, expected: "en une infinité dans un monde sans fin pour toujours en une infinité à perpétuité"},
    {name: "Trithemius Ave Maria Decode", input: "en une infinité dans un monde sans fin pour toujours en une infinité à perpétuité", args: {Separator: " ", Variant: "French"}, expected: "DCODE"},
    // BEPO's accented positional map.
    {name: "Keyboard Change Encode", input: "QWAZ", args: {"From layout": "QWERTY", "To layout": "BEPO"}, expected: "BÉAM"},
    {name: "Keyboard Change Decode", input: "BÉAM", args: {"From layout": "QWERTY", "To layout": "BEPO"}, expected: "QWAZ"},
    {name: "Keyboard Change Encode", input: "BÉPO", args: {"From layout": "BEPO", "To layout": "QWERTY"}, expected: "QWER"},
    {name: "Keyboard Change Decode", input: "QWER", args: {"From layout": "BEPO", "To layout": "QWERTY"}, expected: "BÉPO"},
    // Keyboard shift: alternating, rotating and multi-key steps.
    {name: "Keyboard Shift Encode", input: "DCODE", args: {Layout: "QWERTY", "Shift direction": "Alternately Right then Left →,←", "Wrap at row ends": "Yes"}, expected: "FXPSR"},
    {name: "Keyboard Shift Decode", input: "FXPSR", args: {Layout: "QWERTY", "Shift direction": "Alternately Right then Left →,←", "Wrap at row ends": "Yes"}, expected: "DCODE"},
    {name: "Keyboard Shift Encode", input: "DCODE", args: {Layout: "QWERTY", "Shift direction": "Right + Clockwise rotation →↻", "Wrap at row ends": "Yes"}, expected: "FEIER"},
    {name: "Keyboard Shift Decode", input: "FEIER", args: {Layout: "QWERTY", "Shift direction": "Right + Clockwise rotation →↻", "Wrap at row ends": "Yes"}, expected: "DCODE"},
    {name: "Keyboard Shift Encode", input: "DCODE", args: {Layout: "QWERTY", "Shift direction": "Right →", Step: 2, "Wrap at row ends": "Yes"}, expected: "GBQGT"},
    {name: "Keyboard Shift Decode", input: "GBQGT", args: {Layout: "QWERTY", "Shift direction": "Right →", Step: 2, "Wrap at row ends": "Yes"}, expected: "DCODE"}
];
