/* Polygrammic / fractionation helpers (dCode family) -----------------------------
 * Embedded into the worker module by dev/dcode/payload.mjs, after the other
 * runtime files.
 */

/* ------------------------------------------------------------ shared square work */
// Read the "merge letters" dropdown ("J>I" means J is folded into I).
function cfMergeArg(value) {
    return cfOption(value, ["J>I", "I>J", "V>W", "W>V", "Z omitted"], "J>I");
}
function pgSquare(keyword, merge) {
    const alphabet = cfMergeAlphabet(merge);
    const square = cfSquare(cfKeyedAlphabet(keyword || "", alphabet, null), 5);
    if (!square) throw new Error("Could not build a 5x5 square from that keyword.");
    return square;
}
function pgPairs(text, filler, merge) {
    const mergeFrom = cfMergeFrom(merge);
    const letters = String(text).toUpperCase().split("").filter(ch => /[A-Z]/.test(ch) && ch !== mergeFrom).join("");
    const out = [];
    for (let i = 0; i < letters.length; i += 2) {
        const a = letters[i];
        let b = letters[i + 1];
        if (b == null) {
            b = filler;
            out.push([a, b]);
            continue;
        }
        if (a === b) {
            out.push([a, filler]);
            i--;  // the second letter is consumed by the next pair
        } else {
            out.push([a, b]);
        }
    }
    return out;
}
function pgUnpair(pairs) {
    return pairs.map(([a, b]) => a + b).join("");
}

/* ------------------------------------------------------------ Playfair */
var CF_PLAYFAIR_STEPS = {
    "Cell on the right →": [0, 1],
    "Cell on the left ←": [0, -1],
    "Cell below ↓": [1, 0],
    "Cell above ↑": [-1, 0]
};
function playfairShift(square, letter, step, decode) {
    const at = square.find(letter);
    if (!at) throw new Error(`${letter} is not in the square.`);
    const sign = decode ? -1 : 1;
    return square.at(at.row + step[0] * sign, at.col + step[1] * sign);
}
function playfairRun(text, keyword, merge, filler, rowShiftValue, colShiftValue, rectOrderValue, decode) {
    const square = pgSquare(keyword, merge);
    const pairs = pgPairs(text, filler, merge);
    const rowStep = CF_PLAYFAIR_STEPS[String(rowShiftValue)] || [0, 1];
    const colStep = CF_PLAYFAIR_STEPS[String(colShiftValue)] || [1, 0];
    const columnFirst = String(rectOrderValue == null ? "" : rectOrderValue).toLowerCase().indexOf("same column") >= 0;
    const out = pairs.map(([a, b]) => {
        const pa = square.find(a);
        const pb = square.find(b);
        if (!pa || !pb) throw new Error(`“${!pa ? a : b}” is not in the Playfair square.`);
        if (pa.row === pb.row) return playfairShift(square, a, rowStep, decode) + playfairShift(square, b, rowStep, decode);
        if (pa.col === pb.col) return playfairShift(square, a, colStep, decode) + playfairShift(square, b, colStep, decode);
        if (decode) {
            return columnFirst
                ? square.at(pb.row, pa.col) + square.at(pa.row, pb.col)
                : square.at(pa.row, pb.col) + square.at(pb.row, pa.col);
        }
        return columnFirst
            ? square.at(pb.row, pa.col) + square.at(pa.row, pb.col)
            : square.at(pa.row, pb.col) + square.at(pb.row, pa.col);
    });
    return pgUnpair(out);
}

/* ------------------------------------------------------------ Two-square
 * Horizontal (default): the plaintext letter of a pair is looked up in the first
 * square and the second letter in the second square; each ciphertext letter sits
 * in the other's row.
 */
function twoSquareRun(text, key1, key2, direction, merge, filler, bigramValue, decode) {
    const s1 = pgSquare(key1, merge);
    const s2 = pgSquare(key2, merge);
    const pairs = pgPairs(text, filler, merge);
    const grid1First = String(bigramValue == null ? "" : bigramValue).toLowerCase().indexOf("grid1-grid2") >= 0;
    const out = pairs.map(([a, b]) => {
        if (decode) {
            // C1 normally sits in square 2 and C2 in square 1; the variant swaps them.
            const c1 = (grid1First ? s1 : s2).find(a);
            const c2 = (grid1First ? s2 : s1).find(b);
            if (!c1 || !c2) throw new Error(`“${!c1 ? a : b}” is not in the two-square grids.`);
            if (!grid1First) {
                return direction === "Vertical"
                    ? s1.at(c2.row, c1.col) + s2.at(c1.row, c2.col)
                    : s1.at(c1.row, c2.col) + s2.at(c2.row, c1.col);
            }
            return direction === "Vertical"
                ? s1.at(c1.row, c2.col) + s2.at(c2.row, c1.col)
                : s1.at(c2.row, c1.col) + s2.at(c1.row, c2.col);
        }
        const pa = s1.find(a);
        const pb = s2.find(b);
        if (!pa || !pb) throw new Error(`“${!pa ? a : b}” is not in the two-square grids.`);
        const first = direction === "Vertical" ? s2.at(pb.row, pa.col) : s2.at(pa.row, pb.col);
        const second = direction === "Vertical" ? s1.at(pa.row, pb.col) : s1.at(pb.row, pa.col);
        return grid1First ? second + first : first + second;
    });
    return pgUnpair(out);
}

/* ------------------------------------------------------------ Four-square
 * Grids: top-left and bottom-right are the plain alphabets, top-right and
 * bottom-left are keyed. A digraph (a,b) maps to (TR[ra][cb], BL[rb][ca]).
 */
function fourSquareRun(text, keyTL, keyTR, keyBL, keyBR, merge, filler, reverseValue, decode) {
    const sTL = pgSquare(keyTL, merge);
    const sTR = pgSquare(keyTR, merge);
    const sBL = pgSquare(keyBL, merge);
    const sBR = pgSquare(keyBR, merge);
    const pairs = pgPairs(text, filler, merge);
    const reverse = reverseValue === true;
    const out = pairs.map(([a, b]) => {
        if (decode && reverse) { const first = a; a = b; b = first; }
        if (decode) {
            const ca = sTR.find(a);
            const cb = sBL.find(b);
            if (!ca || !cb) throw new Error(`“${!ca ? a : b}” is not in the keyed squares.`);
            return sTL.at(ca.row, cb.col) + sBR.at(cb.row, ca.col);
        }
        const pa = sTL.find(a);
        const pb = sBR.find(b);
        if (!pa || !pb) throw new Error(`“${!pa ? a : b}” is not in the plaintext squares.`);
        const c1 = sTR.at(pa.row, pb.col);
        const c2 = sBL.at(pb.row, pa.col);
        return reverse ? c2 + c1 : c1 + c2;
    });
    return pgUnpair(out);
}

/* ------------------------------------------------------------ Hill */
function hillMatrix(text, size) {
    const nums = String(text == null ? "" : text).split(/[^0-9]+/).filter(Boolean).map(Number);
    if (nums.length !== size * size) {
        throw new Error(`The matrix needs ${size * size} numbers for a ${size}x${size} key, for example 2,3,5,7.`);
    }
    return Array.from({length: size}, (_, r) => nums.slice(r * size, r * size + size));
}
function hillDet(matrix) {
    const n = matrix.length;
    if (n === 1) return matrix[0][0];
    if (n === 2) return matrix[0][0] * matrix[1][1] - matrix[0][1] * matrix[1][0];
    let det = 0;
    for (let c = 0; c < n; c++) {
        const minor = matrix.slice(1).map(row => row.filter((_, i) => i !== c));
        det += ((-1) ** c) * matrix[0][c] * hillDet(minor);
    }
    return det;
}
function hillInverse(matrix, modulus) {
    const n = matrix.length;
    const det = cfMod(hillDet(matrix), modulus);
    let inv = null;
    for (let x = 1; x < modulus; x++) if ((det * x) % modulus === 1) { inv = x; break; }
    if (inv == null) throw new Error(`This matrix is not invertible modulo ${modulus}, so it cannot be decoded.`);
    const cofactors = matrix.map((row, r) => row.map((_, c) => {
        const minor = matrix.filter((_, i) => i !== r).map(line => line.filter((_, j) => j !== c));
        const sign = ((r + c) % 2 === 0 ? 1 : -1);
        return cfMod(sign * hillDet(minor), modulus);
    }));
    // adjugate = transpose of the cofactor matrix
    return Array.from({length: n}, (_, r) => Array.from({length: n}, (_, c) => cfMod(cofactors[c][r] * inv, modulus)));
}
function hillMultiply(matrix, vector, modulus) {
    return matrix.map(row => cfMod(row.reduce((sum, value, i) => sum + value * vector[i], 0), modulus));
}
var CF_HILL_ALPHABETS = [
    ["Alphabet (26 let. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"],
    ["Alphabet (26 let. A=1) ZABCDEFGHIJKLMNOPQRSTUVWXY", "ZABCDEFGHIJKLMNOPQRSTUVWXY"],
    ["Alphabet (27 char. A=0) ABCDEFGHIJKLMNOPQRSTUVWXYZ_", "ABCDEFGHIJKLMNOPQRSTUVWXYZ_"],
    ["Alphabet (27 char. A=1) _ABCDEFGHIJKLMNOPQRSTUVWXYZ", "_ABCDEFGHIJKLMNOPQRSTUVWXYZ"]
];
function hillAlphabet(optionValue, customValue) {
    const label = String(optionValue == null ? "" : optionValue).toUpperCase();
    for (const [name, alpha] of CF_HILL_ALPHABETS) if (label.indexOf(name.toUpperCase()) >= 0) return alpha;
    const custom = String(customValue == null ? "" : customValue).toUpperCase();
    return custom || CF_ALPHABET;
}
function hillRun(text, matrixText, size, alphabet, filler, decode) {
    const alpha = String(alphabet || CF_ALPHABET).toUpperCase();
    if (alpha.length < 2) throw new Error("The alphabet needs at least two characters.");
    const matrix = hillMatrix(matrixText, size);
    const used = decode ? hillInverse(matrix, alpha.length) : matrix;
    const letters = String(text).toUpperCase().split("").filter(ch => alpha.includes(ch));
    while (letters.length % size !== 0) letters.push(filler);
    let out = "";
    for (let i = 0; i < letters.length; i += size) {
        const vector = letters.slice(i, i + size).map(ch => alpha.indexOf(ch));
        const product = hillMultiply(used, vector, alpha.length);
        out += product.map(index => alpha[index]).join("");
    }
    return out;
}

/* ------------------------------------------------------------ ADFGX / ADFGVX
 * Substitution with coordinate letters, followed by a columnar transposition.
 */
function adfgRun(text, keyword, alphabet, labels, fillValue, decode) {
    const alpha = String(alphabet);
    const size = Math.round(Math.sqrt(alpha.length));
    if (size * size !== alpha.length) throw new Error("The alphabet length must be a perfect square (25 for ADFGX, 36 for ADFGVX).");
    const square = cfSquare(alpha, size);
    const key = cfKeyLetters(keyword).join("");
    if (!key) throw new Error("Provide a transposition keyword.");
    const complete = fillValue !== false;
    if (decode) {
        const decoded = transColumnarDecode(text, key, "X", complete);
        let out = "";
        for (let i = 0; i + 1 < decoded.length; i += 2) {
            const r = labels.indexOf(decoded[i]);
            const c = labels.indexOf(decoded[i + 1]);
            if (r < 0 || c < 0) throw new Error(`“${decoded[i]}${decoded[i + 1]}” is not a valid coordinate pair for ${labels}.`);
            out += square.at(r, c);
        }
        return out;
    }
    let coordinates = "";
    for (const ch of String(text).toUpperCase()) {
        const at = square.find(ch);
        if (!at) continue;
        coordinates += labels[at.row] + labels[at.col];
    }
    return transColumnarEncode(coordinates, key, "X", complete);
}

/* ------------------------------------------------------------ Fractionated Morse
 * The Morse stream (with | between letters and || between words) is cut into
 * trigrams of . - | which index the 27-symbol table.
 */
function fracMorseTable() {
    const symbols = [".", "-", "|"];
    const table = [];
    for (const a of symbols) for (const b of symbols) for (const c of symbols) table.push(a + b + c);
    return table;
}
function fracMorseAlphabet(value) {
    const alpha = String(value == null || value === "" ? CF_ALPHABET + "." : value).toUpperCase();
    if (alpha.length !== 27) throw new Error("The fractionated Morse alphabet needs exactly 27 characters (A-Z plus the separator symbol).");
    return alpha;
}
function fracMorseEncode(text, letterSep, wordSep, filler, alphabetValue) {
    const stream = cfToMorse(text, letterSep, wordSep);
    const padded = cfPad(stream, 3, filler);
    const table = fracMorseTable();
    const alpha = fracMorseAlphabet(alphabetValue);
    let out = "";
    for (let i = 0; i < padded.length; i += 3) {
        const index = table.indexOf(padded.substr(i, 3));
        out += alpha[index];
    }
    return out;
}
function fracMorseDecode(text, letterSep, wordSep, filler, alphabetValue) {
    const table = fracMorseTable();
    const alpha = fracMorseAlphabet(alphabetValue);
    let stream = "";
    for (const ch of String(text).toUpperCase()) {
        const index = alpha.indexOf(ch);
        if (index < 0) continue;
        stream += index === 26 ? filler : table[index];
    }
    return cfFromMorse(stream, letterSep, wordSep);
}

/* ------------------------------------------------------------ Tap code
 * Two tap counts per letter (row then column), either as digits or as dots.
 */
function tapGrid(alphabet) {
    const alpha = String(alphabet || "ABCDEFGHIJLMNOPQRSTUVWXYZ").toUpperCase();
    const grid = cfSquare(cfKeyedAlphabet("", alpha, null), 5);
    if (!grid) throw new Error("The tap code alphabet must have 25 letters (one letter is merged away).");
    return grid;
}
function tapRun(text, alphabet, format, separator, orderValue, decode) {
    const grid = tapGrid(alphabet);
    const columnFirst = String(orderValue == null ? "" : orderValue).trim().toLowerCase().indexOf("column") === 0;
    if (decode) {
        const source = String(text);
        let out = "";
        if (format === "Dots") {
            // runs of dots: first run = row, second run = column, blank line = space
            const tokens = source.trim().split(/\s{2,}|\n/);
            for (const token of tokens) {
                const runs = token.trim().split(/\s+/).map(run => run.replace(/[^.]/g, "").length).filter(Boolean);
                for (let i = 0; i + 1 < runs.length; i += 2) {
                    const letter = columnFirst ? grid.at(runs[i + 1] - 1, runs[i] - 1) : grid.at(runs[i] - 1, runs[i + 1] - 1);
                    if (letter) out += letter;
                }
                out += " ";
            }
            return out.trim();
        }
        // Two digits per letter (row then column), whatever the separator.
        const digits = source.replace(/[^0-9]/g, "");
        for (let i = 0; i + 1 < digits.length; i += 2) {
            const letter = columnFirst
                ? grid.at(Number(digits[i + 1]) - 1, Number(digits[i]) - 1)
                : grid.at(Number(digits[i]) - 1, Number(digits[i + 1]) - 1);
            if (letter) out += letter;
        }
        return out;
    }
    const sep = separator == null || separator === "" ? " " : separator;
    const toDots = count => Array.from({length: count}, () => ".").join("");
    const parts = [];
    for (const ch of String(text).toUpperCase()) {
        const at = grid.find(ch);
        if (!at) continue;
        const row = columnFirst ? at.col + 1 : at.row + 1;
        const col = columnFirst ? at.row + 1 : at.col + 1;
        parts.push(format === "Dots" ? `${toDots(row)} ${toDots(col)}` : `${row}${col}`);
    }
    return parts.join(format === "Dots" ? sep : sep);
}

/* ------------------------------------------------------------ Polybius square */
function polybiusRun(text, keyword, merge, separator, base, removeOthersValue, orderValue, decode) {
    const alphabet = cfMergeAlphabet(merge);
    const square = cfSquare(cfKeyedAlphabet(keyword || "", alphabet, null), 5);
    if (!square) throw new Error("Could not build the Polybius square.");
    const b = base === 0 ? 0 : 1;
    const sep = separator == null || separator === "" ? "," : separator;
    const columnFirst = String(orderValue == null ? "" : orderValue).trim().toLowerCase().indexOf("column") === 0;
    if (decode) {
        // Coordinates are written two digits per letter ("14" = row 1, column 4),
        // so every digit is read in turn whatever the separator is.
        const digits = String(text).replace(/[^0-9]/g, "");
        let out = "";
        for (let i = 0; i + 1 < digits.length; i += 2) {
            const letter = columnFirst
                ? square.at(Number(digits[i + 1]) - b, Number(digits[i]) - b)
                : square.at(Number(digits[i]) - b, Number(digits[i + 1]) - b);
            if (letter) out += letter;
        }
        return out;
    }
    const keepOthers = removeOthersValue === false;
    const parts = [];
    for (const ch of String(text).toUpperCase()) {
        const at = square.find(ch);
        if (!at) {
            if (keepOthers) parts.push(ch);
            continue;
        }
        parts.push(columnFirst ? `${at.col + b}${at.row + b}` : `${at.row + b}${at.col + b}`);
    }
    return parts.join(sep);
}

/* ------------------------------------------------------------ Digrafid
 * Two 27-character grids (3x9 and 9x3) and the 3x3 numeric bridge grid. A
 * six-letter block becomes three (x, y, z) triplets, the triplets are read by
 * columns, and each new triplet is turned back into two letters. The transform is
 * its own inverse apart from the padding.
 */
function digrafidGrid(value) {
    const alpha = String(value == null ? "" : value).toUpperCase().replace(/[^A-Z#]/g, "");
    if (alpha.length !== 27 || new Set(alpha).size !== 27) throw new Error("Each Digrafid grid must hold 27 distinct characters (A-Z and #).");
    return alpha;
}
function digrafidRun(input, grid1Value, grid2Value, filler, decode) {
    const g1 = digrafidGrid(grid1Value);
    const g2 = digrafidGrid(grid2Value);
    const pad = cfChar(filler, "#");
    const source = String(input == null ? "" : input).toUpperCase().replace(/[^A-Z#]/g, "");
    let out = "";
    for (let at = 0; at < source.length; at += 6) {
        const block = source.slice(at, at + 6).padEnd(6, pad);
        const triplets = [];
        for (let b = 0; b < 3; b++) {
            const i1 = g1.indexOf(block[b * 2]);
            const i2 = g2.indexOf(block[b * 2 + 1]);
            if (i1 < 0 || i2 < 0) { triplets.length = 0; break; }
            triplets.push([i1 % 9 + 1, Math.floor(i1 / 9) * 3 + i2 % 3 + 1, Math.floor(i2 / 3) + 1]);
        }
        if (!triplets.length) { out += "?".repeat(block.length); continue; }
        for (let c = 0; c < 3; c++) {
            const x = triplets[0][c];
            const y = triplets[1][c];
            const z = triplets[2][c];
            const row = Math.floor((y - 1) / 3);
            const col = (y - 1) % 3;
            out += g1[row * 9 + x - 1] + g2[(z - 1) * 3 + col];
        }
    }
    if (decode) while (out.endsWith(pad)) out = out.slice(0, -1);
    return out;
}

/* ------------------------------------------------------------ Monome-Dinome
 * An incomplete three-row coordinate grid. Top-row letters are monomes (their
 * column digit); the two lower rows are dinomes (row-label digit plus column
 * digit). Row labels come from the top row's blanks or the column digits left
 * out of `Columns`. `_` stands for a space in a grid line.
 */
function monomeDinomeGrid(gridValue, columnsValue) {
    const lines = String(gridValue == null ? "" : gridValue).split(/\r?\n/).map(line => line.toUpperCase());
    if (lines.length !== 3) throw new Error("The grid must have exactly three lines.");
    const columns = String(columnsValue == null ? "" : columnsValue).replace(/[^0-9]/g, "");
    if (columns.length < 2 || new Set(columns).size !== columns.length) throw new Error("The column labels must be distinct digits.");
    for (const line of lines) if (line.length !== columns.length) throw new Error("Every grid line must have one character per column.");
    const blanks = [];
    for (let i = 0; i < lines[0].length; i++) if (lines[0][i] === "-") blanks.push(columns[i]);
    const missing = "0123456789".split("").filter(d => !columns.includes(d));
    const labels = [...new Set([...blanks, ...missing])];
    if (labels.length !== 2) throw new Error("The grid needs exactly two row labels, from top-row blanks or missing column digits.");
    return {lines, columns, labels};
}
function monomeDinomeRun(input, gridValue, columnsValue, decode) {
    const grid = monomeDinomeGrid(gridValue, columnsValue);
    if (decode) {
        const source = String(input == null ? "" : input).replace(/[^0-9]/g, "");
        let out = "";
        for (let i = 0; i < source.length;) {
            const row = grid.labels.indexOf(source[i]);
            if (row >= 0 && i + 1 < source.length) {
                const col = grid.columns.indexOf(source[i + 1]);
                out += col < 0 ? "?" : grid.lines[row + 1][col];
                i += 2;
            } else {
                const col = grid.columns.indexOf(source[i]);
                out += col < 0 ? "?" : grid.lines[0][col];
                i += 1;
            }
        }
        return out.replace(/_/g, " ");
    }
    let out = "";
    for (const raw of String(input == null ? "" : input).toUpperCase()) {
        const letter = raw === " " ? "_" : raw;
        for (let r = 0; r < 3; r++) {
            const col = grid.lines[r].indexOf(letter);
            if (col < 0) continue;
            out += r === 0 ? grid.columns[col] : grid.labels[r - 1] + grid.columns[col];
            break;
        }
    }
    return out;
}

/* ------------------------------------------------------------ Jefferson wheel
 * Each wheel is a 26-letter permutation. The message is aligned on one line and
 * the letter on the chosen line is read: readLine 1 is the line directly below,
 * -1 the line above. The optional order is a permutation of wheel numbers or a
 * keyword with one letter per wheel.
 */
function jeffersonRun(input, wheelsValue, orderValue, readLine, decode) {
    const wheels = String(wheelsValue == null ? "" : wheelsValue).split(/\r?\n/).map(wheel => wheel.trim().toUpperCase()).filter(Boolean);
    if (!wheels.length) throw new Error("At least one wheel is required.");
    for (const wheel of wheels) {
        if (wheel.length !== 26 || new Set(wheel).size !== 26 || /[^A-Z]/.test(wheel)) throw new Error("Every wheel must be a permutation of A-Z.");
    }
    const orderText = String(orderValue == null ? "" : orderValue).trim();
    let order = wheels.map((_, i) => i);
    if (orderText) {
        if (/^[0-9\s,;]+$/.test(orderText)) {
            order = orderText.split(/[^0-9]+/).filter(Boolean).map(n => Number(n) - 1);
            if (order.length !== wheels.length || new Set(order).size !== wheels.length || order.some(i => i < 0 || i >= wheels.length)) {
                throw new Error("The wheel order must list every wheel number once.");
            }
        } else {
            const letters = cfKeyLetters(orderText);
            if (letters.length !== wheels.length) throw new Error("A keyword wheel order must have one letter per wheel.");
            order = cfKeyOrder(letters.join(""));
        }
    }
    const offset = Math.floor(readLine) || 0;
    return cfWalk(input, (ch, p, pos) => {
        const wheel = wheels[order[pos % order.length]];
        const at = wheel.indexOf(ch.toUpperCase());
        if (at < 0) return ch;
        return cfApplyCase(ch, wheel[cfMod(at + (decode ? -offset : offset), 26)]);
    });
}

/* ------------------------------------------------------------ Mexican Army wheel
 * Four numeric disks of 26 slots (the fourth holds 79-99, 00 and four blanks).
 * A position is the number under A or a letter over the disk's base number; the
 * code under a letter is the slot at (start + letter offset). Decoding finds the
 * disk that owns each pair and walks back to the letter.
 */
const MEXICAN_DISKS = [
    Array.from({length: 26}, (_, i) => String(i + 1).padStart(2, "0")),
    Array.from({length: 26}, (_, i) => String(i + 27).padStart(2, "0")),
    Array.from({length: 26}, (_, i) => String(i + 53).padStart(2, "0")),
    [...Array.from({length: 21}, (_, i) => String(i + 79)), "00", null, null, null, null]
];
function mexicanStarts(value) {
    const text = String(value == null ? "" : value).trim();
    if (!text) return [0, 0, 0, 0];
    let tokens;
    if (/^[0-9]{8}$/.test(text)) tokens = [text.slice(0, 2), text.slice(2, 4), text.slice(4, 6), text.slice(6, 8)];
    else tokens = text.split(/[\s,;]+/).filter(Boolean);
    if (tokens.length !== 4) throw new Error("Give four disk positions: numbers or single letters.");
    return tokens.map((token, d) => {
        const disk = MEXICAN_DISKS[d];
        if (/^[0-9]{1,2}$/.test(token)) {
            const at = disk.indexOf(token.padStart(2, "0"));
            if (at < 0) throw new Error(`Disk ${d + 1} has no position ${token}.`);
            return at;
        }
        if (/^[A-Za-z]$/.test(token)) return cfMod(-cfIndex(token), disk.length);
        throw new Error("A disk position must be a number or a single letter.");
    });
}
function mexicanRun(input, positionValue, diskChoice, decode) {
    const starts = mexicanStarts(positionValue);
    if (decode) {
        const digits = String(input == null ? "" : input).replace(/[^0-9]/g, "");
        if (digits.length % 2) throw new Error("The Mexican wheel ciphertext must have an even number of digits.");
        let out = "";
        for (let i = 0; i < digits.length; i += 2) {
            const code = digits.slice(i, i + 2);
            let letter = "?";
            for (let d = 0; d < MEXICAN_DISKS.length; d++) {
                const at = MEXICAN_DISKS[d].indexOf(code);
                if (at >= 0) {
                    letter = CF_ALPHABET[cfMod(at - starts[d], 26)];
                    break;
                }
            }
            out += letter;
        }
        return out;
    }
    const choice = Math.min(3, Math.max(0, Math.floor(diskChoice) || 0));
    let out = "";
    for (const ch of String(input == null ? "" : input).toUpperCase()) {
        if (!/[A-Z]/.test(ch)) continue;
        const code = MEXICAN_DISKS[choice][cfMod(starts[choice] + CF_ALPHABET.indexOf(ch), 26)];
        if (code == null) throw new Error(`Disk ${choice + 1} has no code for ${ch}; choose another disk.`);
        out += code;
    }
    return out;
}
