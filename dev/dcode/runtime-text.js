/* Text-cipher helpers (dCode family) ---------------------------------------------
 * Ragbaby, Grandpre, Collon, Bazeries, homophonic substitution, triliteral,
 * slidefair, Swagman, Ubchi, route transposition, three-square, trifid and a
 * recreated Pollux. Embedded into the worker module by dev/dcode/payload.mjs,
 * after the other runtime files, so every function here is available to the
 * operation bodies.
 */

function cfLettersOnly(text) {
    return String(text == null ? "" : text).toUpperCase().split("").filter(ch => /[A-Z]/.test(ch)).join("");
}

/* ------------------------------------------------------------ Ragbaby
 * dCode's Ragbaby: the keyed alphabet is fixed for the whole message, each word is
 * numbered from 1, and the letter at position j of word i is shifted by i + j.
 */
function ragbabyAlphabet(keyword, alphabetValue, modeValue, sizeValue) {
    const size = String(sizeValue == null ? "" : sizeValue);
    const width = size.indexOf("36") >= 0 ? 36 : size.indexOf("24") >= 0 ? 24 : 26;
    const base = width === 36 ? CF_ALPHABET + "0123456789" : width === 24 ? CF_ALPHABET.replace(/[JX]/g, "") : CF_ALPHABET;
    const keywordMode = String(modeValue == null ? "" : modeValue).toLowerCase().indexOf("keyword") >= 0;
    if (keywordMode) {
        const key = [...new Set(String(keyword == null ? "" : keyword).toUpperCase().replace(/[^A-Z0-9]/g, ""))].join("");
        return {alpha: cfKeyedAlphabet(key, base, null), dropped: width === 24 ? "JX" : ""};
    }
    let alpha = String(alphabetValue == null ? "" : alphabetValue).toUpperCase().replace(width === 36 ? /[^A-Z0-9]/g : /[^A-Z]/g, "");
    if (!alpha) alpha = base;
    if (width === 24) alpha = alpha.split("").filter(ch => !"JX".includes(ch)).join("");
    return {alpha: [...new Set(alpha.split(""))].join(""), dropped: width === 24 ? "JX" : ""};
}
function ragbabyRun(text, keyword, alphabetValue, wordOffset, letterOffset, modeValue, sizeValue, decode) {
    const {alpha, dropped} = ragbabyAlphabet(keyword, alphabetValue, modeValue, sizeValue);
    if (alpha.length < 2) throw new Error("The Ragbaby alphabet needs at least two characters.");
    const wordShift = cfNumber(wordOffset, 1);
    const letterShift = cfNumber(letterOffset, 1);
    const parts = String(text == null ? "" : text).match(/[A-Za-z0-9]+|[^A-Za-z0-9]+/g) || [];
    let word = -1;
    return parts.map(part => {
        if (!/[A-Za-z0-9]/.test(part[0])) return part;
        word++;
        let out = "";
        let pos = 0;
        for (const ch of part) {
            const up = ch.toUpperCase();
            if (dropped.includes(up)) continue;   // the 24-letter alphabet has no J or X
            const at = alpha.indexOf(up);
            if (at < 0) continue;
            const shift = wordShift + word + letterShift * pos;
            out += cfApplyCase(ch, alpha[decode ? cfMod(at - shift, alpha.length) : cfMod(at + shift, alpha.length)]);
            pos++;
        }
        return out;
    }).join("");
}

// The letter a square cipher leaves out ("J>I" folds J into I, "Z omitted" drops Z).
function cfMergeFrom(merge) {
    const value = String(merge == null ? "J>I" : merge).toUpperCase();
    if (value.startsWith("Z OMITTED")) return "Z";
    return value.split(">")[0] || "";
}
function cfMergeFold(merge) {
    const value = String(merge == null ? "J>I" : merge).toUpperCase();
    if (value.startsWith("Z OMITTED")) return "";
    return value.split(">")[1] || "";
}

/* ------------------------------------------------------------ Grandpre
 * A 10x10 grid of letters. Each letter is written as the digit of its row followed
 * by the digit of its column, with the labels 1..9 then 0. Several cells can hold
 * the same letter, so the encoder takes the first one it finds (dCode picks among
 * the duplicates instead); the decoder is exact.
 */
function grandpreGrid(text) {
    const rows = String(text == null ? "" : text)
        .split(/[\n;|]+/)
        .map(row => row.toUpperCase().replace(/[^A-Z]/g, ""))
        .filter(row => row.length);
    if (rows.length !== 10 || rows.some(row => row.length !== 10)) {
        throw new Error("The Grandpre grid needs ten rows of ten letters.");
    }
    return rows;
}
function grandpreRun(text, gridText, separator, orderValue, decode) {
    const rows = grandpreGrid(gridText);
    const labels = "1234567890";
    const columnFirst = String(orderValue == null ? "" : orderValue).trim().toLowerCase().indexOf("column") === 0;
    if (decode) {
        const pairs = String(text == null ? "" : text).match(/[0-9]{2}/g);
        if (!pairs) throw new Error("The Grandpre decoder needs digit pairs, for example 73 09 78.");
        return pairs.map(pair => {
            const row = labels.indexOf(columnFirst ? pair[1] : pair[0]);
            const col = labels.indexOf(columnFirst ? pair[0] : pair[1]);
            if (row < 0 || col < 0) throw new Error(`“${pair}” is not a valid pair of grid labels.`);
            return rows[row][col];
        }).join("");
    }
    const sep = separator == null ? " " : String(separator);
    const out = [];
    for (const ch of cfLettersOnly(text)) {
        let found = null;
        for (let row = 0; row < 10 && !found; row++) {
            const col = rows[row].indexOf(ch);
            if (col >= 0) found = [row, col];
        }
        if (!found) throw new Error(`“${ch}” is not in the Grandpre grid.`);
        out.push(columnFirst ? labels[found[1]] + labels[found[0]] : labels[found[0]] + labels[found[1]]);
    }
    return out.join(sep);
}

/* ------------------------------------------------------------ Collon
 * Each letter of a block is encoded by the letter at the left edge of its row and
 * the letter at the bottom edge of its column; the block's row letters are written
 * first, then its column letters.
 */
function collonGrid(text) {
    const rows = String(text == null ? "" : text)
        .split(/[\n;|]+/)
        .map(row => row.toUpperCase().replace(/[^A-Z]/g, ""))
        .filter(row => row.length);
    if (rows.length !== 5 || rows.some(row => row.length !== 5)) {
        throw new Error("The Collon grid needs five rows of five letters.");
    }
    return rows;
}
function collonMode(modeValue) {
    const label = String(modeValue == null ? "" : modeValue);
    return {
        rowLast: label.indexOf("Last letter of the row") >= 0,
        colLast: label.indexOf("Last letter of the column") >= 0 || label.indexOf("Last letter of column") >= 0,
        colEdgeFirst: label.trim().startsWith("↓") || label.trim().startsWith("↑")
    };
}
function collonRun(text, gridText, n, modeValue, decode) {
    const rows = collonGrid(gridText);
    const size = Math.max(1, Math.round(cfNumber(n, 2)));
    const mode = collonMode(modeValue);
    const rowEdge = row => rows[row][mode.rowLast ? 4 : 0];
    const colEdge = col => rows[mode.colLast ? 4 : 0][col];
    const letters = cfLettersOnly(text);
    if (decode) {
        const out = [];
        for (let i = 0; i < letters.length; i += size * 2) {
            const block = letters.slice(i, i + size * 2);
            const half = Math.floor(block.length / 2);
            const rowEdges = mode.colEdgeFirst ? block.slice(half) : block.slice(0, half);
            const colEdges = mode.colEdgeFirst ? block.slice(0, half) : block.slice(half);
            for (let k = 0; k < rowEdges.length; k++) {
                const row = rows.findIndex((_, r) => rowEdge(r) === rowEdges[k]);
                const col = rows[0].split("").findIndex((_, c) => colEdge(c) === colEdges[k]);
                if (row < 0) throw new Error(`“${rowEdges[k]}” is not an edge letter of any grid row.`);
                if (col < 0) throw new Error(`“${colEdges[k]}” is not an edge letter of any grid column.`);
                out.push(rows[row][col]);
            }
        }
        return out.join("");
    }
    let out = "";
    for (let i = 0; i < letters.length; i += size) {
        const block = letters.slice(i, i + size);
        let rowGroup = "";
        let colGroup = "";
        for (const ch of block) {
            let found = null;
            for (let row = 0; row < 5 && !found; row++) {
                const col = rows[row].indexOf(ch);
                if (col >= 0) found = [row, col];
            }
            if (!found) throw new Error(`“${ch}” is not in the Collon grid.`);
            rowGroup += rowEdge(found[0]);
            colGroup += colEdge(found[1]);
        }
        out += mode.colEdgeFirst ? colGroup + rowGroup : rowGroup + colGroup;
    }
    return out;
}

/* ------------------------------------------------------------ Bazeries
 * Two 25-letter squares. The message is cut into groups whose sizes cycle through
 * the digits of N, every group is reversed, and then each letter is replaced by the
 * letter in the same position of the second square.
 */
function bazeriesSquare(alphabet, byColumns) {
    const alpha = String(alphabet == null ? "" : alphabet).toUpperCase().replace(/[^A-Z]/g, "");
    if (alpha.length !== 25) {
        throw new Error("Grid 1 needs exactly 25 letters: one letter of the alphabet is left out.");
    }
    if (!byColumns) return alpha;
    let out = "";
    for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 5; col++) out += alpha[col * 5 + row];
    }
    return out;
}
function bazeriesSizes(text, n) {
    const digits = String(n == null ? "" : n).split("").map(Number).filter(d => d >= 1 && d <= 9);
    if (!digits.length) throw new Error("N must contain at least one digit from 1 to 9 (for example 23).");
    const sizes = [];
    let left = text.length;
    let i = 0;
    while (left > 0) {
        const size = Math.min(digits[i % digits.length], left);
        sizes.push(size);
        left -= size;
        i++;
    }
    return sizes;
}
function bazeriesChunk(text, sizes) {
    const out = [];
    let at = 0;
    for (const size of sizes) {
        out.push(text.slice(at, at + size));
        at += size;
    }
    return out;
}
function bazeriesRun(text, n, gridAlphabet, keyword, decode) {
    const plain = bazeriesSquare(gridAlphabet, true);
    // The second square is built from the same 25-letter alphabet, so both grids
    // leave out the same letter of the alphabet.
    const cipher = cfKeyedAlphabet(String(keyword == null ? "" : keyword), plain.split("").sort().join(""), null);
    if (cipher.length !== 25) throw new Error("The second grid needs exactly 25 letters.");
    const letters = cfLettersOnly(text);
    const sizes = bazeriesSizes(letters, n);
    const groups = bazeriesChunk(letters, sizes).map(group => group.split("").reverse().join(""));
    return groups.map(group => group.split("").map(ch => {
        const from = decode ? cipher : plain;
        const to = decode ? plain : cipher;
        const idx = from.indexOf(ch);
        if (idx < 0) throw new Error(`“${ch}” is not in the ${decode ? "second" : "first"} grid.`);
        return to[idx];
    }).join("")).join("");
}

/* ------------------------------------------------------------ homophonic substitution
 * A correspondence table such as "A(45,96,17), B(37,60), C(05,88)". A letter may have
 * several substitutes; the encoder writes the first one it finds so the output is
 * reproducible, while dCode picks one at random. Decoding is exact.
 */
function homoTable(text) {
    const table = new Map();
    const source = String(text == null ? "" : text).toUpperCase();
    const re = /([A-Z0-9])\s*[([{:=]\s*([0-9][0-9,\s]*)/g;
    let match;
    while ((match = re.exec(source))) {
        const subs = match[2].split(/[^0-9]+/).filter(Boolean);
        if (subs.length) table.set(match[1], subs);
    }
    if (!table.size) throw new Error("The correspondence table is empty. Write it like A(45,96), B(37), C(05,88).");
    return table;
}
function homoRun(text, tableText, separator, keepCaseValue, decode, orderValue) {
    const table = homoTable(tableText);
    const sep = separator == null ? "," : String(separator);
    const keepCase = String(keepCaseValue == null ? "" : keepCaseValue).toLowerCase() === "yes";
    const random = String(orderValue == null ? "" : orderValue).toLowerCase().indexOf("random") >= 0;
    if (decode) {
        const numbers = String(text == null ? "" : text).split(/[^0-9]+/).filter(Boolean);
        if (!numbers.length) throw new Error("The homophonic decoder needs numbers, for example 45,60,88.");
        const lookup = new Map();
        for (const [letter, subs] of table) for (const sub of subs) lookup.set(String(Number(sub)), letter);
        return numbers.map(number => {
            const letter = lookup.get(String(Number(number)));
            if (!letter) throw new Error(`“${number}” is not in the correspondence table.`);
            return letter;
        }).join("");
    }
    const out = [];
    for (const ch of String(text == null ? "" : text)) {
        const up = ch.toUpperCase();
        if (!table.has(up)) {
            if (keepCase) out.push(ch);
            continue;
        }
        const subs = table.get(up);
        out.push(random ? subs[Math.floor(Math.random() * subs.length)] : subs[0]);
    }
    return out.join(sep);
}

/* ------------------------------------------------------------ triliteral
 * Every symbol of the alphabet gets a three-symbol code in base 3 (A=0, B=1, C=2).
 * Besides a custom alphabet, the six alphabets printed on dCode's page are built in:
 * the two base-3 tables and the named Frederici, Cardan, Vigenere and Wilkins tables.
 * Those named tables repeat a few trigrams (I/J, U/V, V/W), so decoding takes the first
 * letter printed for a repeated code and says so in the operation description.
 */
function cfTriliteralVariants() {
    return {
        "Base 3 (space=CCC)": "ABCDEFGHIJKLMNOPQRSTUVWXYZ ",
        "Base 3 (space=AAA)": " ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        Frederici: "A AAB, B AAC, C ABA, D ABB, E ABC, F ACA, G ACB, H ACC, I BBA, J BBA, K BBC, L BAB, M BAA, N BAC, O BCB, P BCA, Q BCC, R CCA, S CCB, T CAC, U CAA, V CAA, W CAB, X CBC, Y CBA, Z CBB",
        Cardan: "A AAC, B AAB, C ACA, D ACC, E ACB, F ABA, G ABC, H CAC, I ABB, J ABB, K CAB, L CAA, M CCA, N CCB, O CBA, P CBC, Q CBB, R BAA, S CCC, T BAC, U BAB, V BAB, W BAB, X BCA, Y BCC, Z BCB",
        Vigenere: "A BBA, B BAA, C BAC, D AAA, E AAC, F AAB, G ACA, H ACC, I ACB, J ACB, K ABA, L ABC, M ABB, N CCC, O CCA, P CCB, Q CAA, R CAC, S CAB, T CBA, U CBC, V CBC, W CBC, X CBB, Y BBB, Z BCB",
        Wilkins: "A AAA, B AAB, C AAC, D BAA, E BBA, F BBB, G BBC, H CAA, I CCA, J CCA, K CCB, L CCC, M ABA, N ABB, O ABC, P ACA, Q ACB, R ACC, S BCA, T BCB, U BCC, V BCC, W BAB, X CBA, Y CBB, Z CBC"
    };
}

function cfTriliteralTable(variant) {
    const raw = cfTriliteralVariants()[variant];
    if (raw == null) return null;
    if (variant === "Base 3 (space=CCC)" || variant === "Base 3 (space=AAA)") return {alphabet: raw};
    const forward = new Map();
    const reverse = new Map();
    for (const part of raw.split(", ")) {
        const [letter, code] = part.split(" ");
        forward.set(letter, code);
        if (!reverse.has(code)) reverse.set(code, letter);
    }
    return {forward, reverse};
}

// dCode's decoder can test ABC, ACB, BAC and the other symbol assignments. Picking one
// result means the host needs a score: common English pairs and trigrams, a vowel ratio
// and the dictionary words hidden in an unspaced reading separate the real order from the
// five wrong ones. The named alphabets have no space, so the word evidence matters more
// than it can for an ordinary sentence. Unknown trigram codes are penalised so a table
// miss cannot win on a few accidental pairs.
function cfTriliteralReads(text) {
    const s = String(text || "").toUpperCase();
    if (!s) return -1e9;
    let score = 0;
    for (const pair of ["TH", "HE", "IN", "ER", "AN", "RE", "ON", "AT", "EN", "ND", "TI", "ES", "OR", "TE", "OF", "ED", "IS", "IT", "AL", "AR", "ST", "TO", "NT", "NG", "SE", "HA", "AS", "OU", "IO", "LE", "VE", "CO", "ME", "DE", "HI", "RI", "RO", "IC", "NE", "EA", "RA", "CE", "LI", "CH", "LL", "BE", "MA", "SI", "OM", "UR"]) {
        let i = s.indexOf(pair);
        while (i >= 0) { score += 2; i = s.indexOf(pair, i + 1); }
    }
    for (const trigram of ["THE", "AND", "ING", "HER", "ERE", "ENT", "THA", "NTH", "WAS", "ETH", "FOR", "DTH", "HES", "VER", "HIS", "OFT", "ITH", "FTH", "STH", "OTH", "RES", "ONT", "ION", "TIO", "ATE", "ALL", "CON", "PRO", "COM", "EST", "STA", "AIN", "TER", "OUL", "OUN", "OMM", "COD", "ODE"]) {
        let i = s.indexOf(trigram);
        while (i >= 0) { score += 3; i = s.indexOf(trigram, i + 1); }
    }
    score += (s.match(/[AEIOU]/g) || []).length * 0.5;
    score += (s.match(/ /g) || []).length * 1.5;
    score -= (s.match(/\?/g) || []).length * 10;
    score += cfEnglishWordScore(s);
    return score;
}

function cfTriliteralDecode(text, alphabet, variant, symbols, order) {
    const table = cfTriliteralTable(variant);
    const alpha = table?.alphabet ?? String(alphabet == null || alphabet === "" ? CF_ALPHABET + " " : alphabet);
    const pattern = new RegExp(`[${symbols}]{3}`, "g");
    const codes = String(text == null ? "" : text).toUpperCase().match(pattern);
    if (!codes) throw new Error(`The triliteral decoder needs groups of three ${symbols.split("").join(", ")} characters.`);
    return codes.map(code => {
        const canonical = [...code].map(ch => "ABC"[order.indexOf("ABC"[symbols.indexOf(ch)])]).join("");
        if (table?.reverse) return table.reverse.get(canonical) || "?";
        const idx = [...canonical].reduce((n, ch) => n * 3 + "ABC".indexOf(ch), 0);
        if (idx >= alpha.length) throw new Error(`“${code}” is outside the alphabet.`);
        return alpha[idx];
    }).join("");
}

function triliteralRun(text, alphabet, separator, decode, variant, charset, permutations) {
    const symbols = charset === "1,2,3" ? "123" : charset === "0,1,2" ? "012" : "ABC";
    const chosen = String(variant == null || variant === "" ? "Custom (Alphabet below)" : variant);
    if (decode) {
        const variants = chosen === "Automatic detection"
            ? ["Base 3 (space=CCC)", "Base 3 (space=AAA)", "Frederici", "Cardan", "Vigenere", "Wilkins"]
            : [chosen];
        const orders = permutations || chosen === "Automatic detection"
            ? ["ABC", "ACB", "BAC", "BCA", "CAB", "CBA"]
            : ["ABC"];
        let best = null;
        let bestScore = -1e9;
        for (const v of variants) {
            for (const order of orders) {
                const out = cfTriliteralDecode(text, alphabet, v, symbols, order);
                const score = cfTriliteralReads(out);
                if (score > bestScore) { bestScore = score; best = out; }
            }
        }
        return best == null ? "" : best;
    }
    const table = cfTriliteralTable(chosen);
    const alpha = table?.alphabet ?? String(alphabet == null || alphabet === "" ? CF_ALPHABET + " " : alphabet);
    let out = [];
    for (const ch of String(text == null ? "" : text).toUpperCase()) {
        if (table?.forward) {
            const code = table.forward.get(ch);
            if (!code) continue;
            out.push([...code].map(c => symbols["ABC".indexOf(c)]).join(""));
            continue;
        }
        const idx = alpha.indexOf(ch);
        if (idx < 0) throw new Error(`“${ch}” is not in the triliteral alphabet.`);
        out.push(symbols[Math.floor(idx / 9)] + symbols[Math.floor(idx / 3) % 3] + symbols[idx % 3]);
    }
    return out.join(separator == null ? " " : String(separator));
}

/* ------------------------------------------------------------ slidefair
 * Each pair of letters is combined with one key letter: the second letter shifted
 * back by the key becomes the first ciphertext letter, the first letter shifted on
 * by the key becomes the second. Decoding swaps the shifts.
 */
function slidefairRun(text, key, alphabet, filler, decode) {
    const alpha = String(alphabet == null || alphabet === "" ? CF_ALPHABET : alphabet).toUpperCase();
    const size = alpha.length;
    if (size < 2) throw new Error("The alphabet needs at least two letters.");
    const keyLetters = cfKeyLetters(key).map(ch => alpha.indexOf(ch)).filter(idx => idx >= 0);
    if (!keyLetters.length) throw new Error("The slidefair key needs at least one letter that is in the alphabet.");
    const letters = cfLettersOnly(text).split("").filter(ch => alpha.includes(ch));
    if (!letters.length) return "";
    const pairs = [];
    for (let i = 0; i < letters.length; i += 2) {
        const a = letters[i];
        const b = letters[i + 1];
        if (b == null) pairs.push([a, String(filler == null ? "X" : filler).toUpperCase()[0] || "X"]);
        else pairs.push([a, b]);
    }
    let out = "";
    let pos = 0;
    for (const [a, b] of pairs) {
        const k = keyLetters[pos % keyLetters.length];
        pos++;
        const ia = alpha.indexOf(a);
        const ib = alpha.indexOf(b);
        if (ia < 0 || ib < 0) throw new Error(`“${ia < 0 ? a : b}” is not in the alphabet.`);
        // The pair is swapped and shifted, which makes the operation its own inverse:
        // encoding a ciphertext pair with the same key returns the plaintext pair.
        out += alpha[cfMod(ib - k, size)] + alpha[cfMod(ia + k, size)];
    }
    return out;
}

/* ------------------------------------------------------------ Swagman
 * The text is padded to a whole number of columns and written down the columns of a
 * grid; every row is then read in the order given by the key numbers of the row
 * (the key rows repeat if the message is taller than the key).
 */
function swagmanKey(text) {
    const rows = String(text == null ? "" : text)
        .split(/[\n;|]+/)
        .map(row => row.trim().split(/[^0-9]+/).filter(Boolean).map(Number))
        .filter(row => row.length);
    if (!rows.length) throw new Error("The Swagman key needs at least one row of numbers.");
    const size = rows[0].length;
    if (rows.some(row => row.length !== size)) throw new Error("Every row of the Swagman key must be the same length.");
    return rows;
}
function swagmanOrder(row) {
    return row.map((value, index) => ({value, index}))
        .sort((a, b) => (a.value === b.value ? a.index - b.index : a.value - b.value))
        .map(entry => entry.index);
}
function swagmanFill(padded, width) {
    if (padded.length % width) throw new Error("The text could not be padded to whole columns.");
    const height = padded.length / width;
    const grid = Array.from({length: height}, () => new Array(width).fill(""));
    let at = 0;
    for (let col = 0; col < width; col++) {
        for (let row = 0; row < height; row++) grid[row][col] = padded[at++];
    }
    return grid;
}
function swagmanRun(text, keyText, filler, decode) {
    const key = swagmanKey(keyText);
    const width = key[0].length;
    const fill = String(filler == null || filler === "" ? "X" : filler).toUpperCase();
    const source = String(text == null ? "" : text).toUpperCase();
    if (decode) {
        // Every row of the ciphertext was written in key order; scatter it back.
        const rows = cfChunks(source, width);
        if (source.length % width) throw new Error("The ciphertext length is not a whole number of columns.");
        const grid = rows.map((row, index) => {
            const cells = new Array(width).fill("");
            const order = swagmanOrder(key[index % key.length]);
            order.forEach((col, at) => { cells[col] = row[at]; });
            return cells;
        });
        let out = "";
        for (let col = 0; col < width; col++) {
            for (let row = 0; row < grid.length; row++) out += grid[row][col];
        }
        return out;
    }
    const grid = swagmanFill(cfPad(source, width, fill), width);
    return grid.map((row, index) => {
        const order = swagmanOrder(key[index % key.length]);
        return order.map(col => row[col] || "").join("");
    }).join("");
}

/* ------------------------------------------------------------ Ubchi
 * Columnar transposition, null letters appended, then the same transposition again.
 */
function ubchiRun(text, key, nullCount, nullLetter, decode) {
    const count = Math.max(0, Math.round(cfNumber(nullCount, 1)));
    const filler = String(nullLetter == null || nullLetter === "" ? "X" : nullLetter).toUpperCase()[0];
    const source = cfLettersOnly(text);
    const keyText = cfKeyLetters(key).join("");
    if (!keyText.length) throw new Error("Ubchi needs a keyword.");
    // An empty filler keeps the transposition irregular: the last column is short
    // instead of being padded to a full rectangle.
    if (decode) {
        const first = transColumnarDecode(source, keyText, "", false);
        const trimmed = count > 0 ? first.slice(0, Math.max(0, first.length - count)) : first;
        return transColumnarDecode(trimmed, keyText, "", false);
    }
    const once = transColumnarEncode(source, keyText, "", false);
    const padded = once + new Array(count).fill(filler).join("");
    return transColumnarEncode(padded, keyText, "", false);
}

/* ------------------------------------------------------------ route (grid writing/reading)
 * The text fills the grid along horizontal or vertical lines from the top-left, then
 * the ciphertext follows one of dCode's sixteen reading paths: horizontal/vertical,
 * straight lines or a serpentine route, starting at any corner. The default keeps the
 * original recreation's serpentine-column read.
 */
const ROUTE_READING_MODES = [
    "Horizontal Route from top-left", "Horizontal Lines from top-left",
    "Vertical Route from top-left", "Vertical Lines from top-left",
    "Horizontal Route from top-right", "Horizontal Lines from top-right",
    "Vertical Route from top-right", "Vertical Lines from top-right",
    "Horizontal Route from bottom-right", "Horizontal Lines from bottom-right",
    "Vertical Route from bottom-right", "Vertical Lines from bottom-right",
    "Horizontal Route from bottom-left", "Horizontal Lines from bottom-left",
    "Vertical Route from bottom-left", "Vertical Lines from bottom-left"
];
function routeCellPath(width, height, mode) {
    const match = /^(Horizontal|Vertical) (Route|Lines) from (top|bottom)-(left|right)$/.exec(String(mode == null ? "" : mode));
    const horizontal = match ? match[1] === "Horizontal" : false;
    const route = match ? match[2] === "Route" : true;
    const fromBottom = match ? match[3] === "bottom" : false;
    const fromRight = match ? match[4] === "right" : false;
    const cells = [];
    if (horizontal) {
        for (let i = 0; i < height; i++) {
            const row = fromBottom ? height - 1 - i : i;
            const reverse = route ? fromRight !== (i % 2 === 1) : fromRight;
            for (let j = 0; j < width; j++) cells.push([row, reverse ? width - 1 - j : j]);
        }
    } else {
        for (let i = 0; i < width; i++) {
            const col = fromRight ? width - 1 - i : i;
            const reverse = route ? fromBottom !== (i % 2 === 1) : fromBottom;
            for (let j = 0; j < height; j++) cells.push([reverse ? height - 1 - j : j, col]);
        }
    }
    return cells;
}
function routeWritePath(width, height, mode) {
    // The encoder offers two writing directions, both starting at the top-left.
    const vertical = String(mode == null ? "" : mode).toLowerCase().indexOf("vertical") >= 0;
    const cells = [];
    if (vertical) for (let c = 0; c < width; c++) for (let r = 0; r < height; r++) cells.push([r, c]);
    else for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) cells.push([r, c]);
    return cells;
}
function routeGridSize(text, columns, rows) {
    const width = Math.max(1, Math.round(cfNumber(columns, 4)));
    const height = Math.round(cfNumber(rows, 0));
    const fit = Math.max(1, Math.ceil(String(text).length / width));
    return {width, height: height > 0 ? Math.max(height, fit) : fit};
}
function routeRun(text, columns, rows, filler, writingValue, readingValue, decode) {
    const source = String(text == null ? "" : text);
    const fill = String(filler == null || filler === "" ? "." : filler);
    const {width, height} = routeGridSize(decode ? "" : source, columns, rows);
    const cells = width * height;
    if (!decode && source.length > cells) throw new Error(`The text needs a bigger grid than ${width}x${height}.`);
    if (decode && source.length !== cells) {
        throw new Error(`The ciphertext has ${source.length} characters but the ${width}x${height} grid holds ${cells}.`);
    }
    const writePath = routeWritePath(width, height, writingValue);
    const readPath = routeCellPath(width, height, readingValue);
    const grid = Array.from({length: height}, () => new Array(width).fill(fill));
    if (decode) {
        readPath.forEach(([r, c], i) => { grid[r][c] = source[i]; });
        return writePath.map(([r, c]) => grid[r][c]).join("");
    }
    const padded = source + new Array(Math.max(0, cells - source.length)).fill(fill).join("");
    writePath.forEach(([r, c], i) => { grid[r][c] = padded[i]; });
    return readPath.map(([r, c]) => grid[r][c]).join("");
}

/* ------------------------------------------------------------ three-square
 * Two keyed squares for the plaintext and one in the middle. The bigram order says
 * which square holds the first and second plaintext letters; the trigram order says
 * in which positions of the three-letter output the grid 1, 2 and 3 letters go.
 * Grid 1 contributes a letter from the first letter's column, grid 3 the intersection
 * of the first letter's row and the second letter's column, and grid 2 a letter from
 * the second letter's row. The page picks those two free letters at random; this
 * recreation takes the first of each column/row so the output is reproducible.
 */
function threeSquareRun(text, key1, key2, key3, merge, filler, decode, trigramOrderValue, bigramOrderValue) {
    const s1 = pgSquare(key1, merge);
    const s2 = pgSquare(key2, merge);
    const s3 = pgSquare(key3, merge);
    const fill = cfChar(filler, "X");
    const trigramOrder = String(cfOption(trigramOrderValue, ["1,3,2 (by default)", "1,2,3", "2,1,3", "2,3,1", "3,1,2", "3,2,1"], "1,3,2 (by default)")).replace(/[^0-9]/g, "");
    const bigramOrder = String(cfOption(bigramOrderValue, ["1,2 (by default)", "2,1"], "1,2 (by default)")).replace(/[^0-9]/g, "");
    const swapped = bigramOrder === "21";
    const letters = cfLettersOnly(text).split("").filter(ch => ch !== String(merge || "J>I").toUpperCase().split(">")[0]);
    if (decode) {
        let out = "";
        for (let i = 0; i + 2 < letters.length + 1; i += 3) {
            const triple = [letters[i], letters[i + 1], letters[i + 2]];
            if (triple[1] == null || triple[2] == null) throw new Error("A three-square ciphertext comes in groups of three letters.");
            const byGrid = {};
            trigramOrder.split("").forEach((grid, at) => { byGrid[Number(grid)] = triple[at]; });
            const in1 = s1.find(byGrid[1]);
            const in2 = s2.find(byGrid[2]);
            const mid = s3.find(byGrid[3]);
            if (!in1 || !in2 || !mid) throw new Error(`“${triple.join("")}” contains a letter that is not in the squares.`);
            // Default 1-2: grid 1 holds the first letter and grid 2 the second.
            // Swapped 2-1: grid 2 holds the first and grid 1 the second, so the
            // intersection is built from the second letter's row and the first's column.
            if (swapped) out += s2.at(in2.row, mid.col) + s1.at(mid.row, in1.col);
            else out += s1.at(mid.row, in1.col) + s2.at(in2.row, mid.col);
        }
        return out;
    }
    // Odd letters are completed with a filler taken from the second square.
    const stream = letters.slice();
    if (stream.length % 2) stream.push(fill);
    const out = [];
    for (let i = 0; i < stream.length; i += 2) {
        const a = stream[i];
        const b = stream[i + 1];
        const in1 = swapped ? s2.find(a) : s1.find(a);
        const in2 = swapped ? s1.find(b) : s2.find(b);
        if (!in1 || !in2) throw new Error(`“${!in1 ? a : b}” is not in the plaintext squares.`);
        const middle = swapped ? s3.at(in2.row, in1.col) : s3.at(in1.row, in2.col);
        const byGrid = {
            1: s1.at(0, swapped ? in2.col : in1.col),
            2: s2.at(swapped ? in1.row : in2.row, 0),
            3: middle
        };
        out.push(trigramOrder.split("").map(grid => byGrid[Number(grid)]).join(""));
    }
    return out.join("");
}

/* ------------------------------------------------------------ trifid
 * A 27-character cube. Each letter becomes three coordinates, the coordinates of a
 * group are read by rows and cut into new triplets, and each triplet names the
 * ciphertext letter.
 */
function trifidCube(alphabet) {
    const alpha = String(alphabet == null || alphabet === "" ? CF_ALPHABET + "_" : alphabet).toUpperCase();
    if (alpha.length !== 27) {
        throw new Error("The trifid alphabet needs exactly 27 characters (A-Z plus a separator).");
    }
    return alpha;
}
function trifidAlphabet(methodValue, keyword, alphabetValue) {
    const method = cfOption(methodValue, ["Use a Keyword to generate Grids", "Use the following grids"], "Use the following grids");
    if (method.indexOf("Keyword") >= 0) return cfKeyedAlphabet(keyword, CF_ALPHABET + "_");
    return trifidCube(alphabetValue);
}
function trifidFromTriple(alpha, triple) {
    const idx = triple[0] * 9 + triple[1] * 3 + triple[2];
    return alpha[idx];
}
function trifidCoordinates(alpha, ch) {
    const idx = alpha.indexOf(ch);
    if (idx < 0) throw new Error(`“${ch}” is not in the trifid alphabet.`);
    return [Math.floor(idx / 9), Math.floor(idx / 3) % 3, idx % 3];
}
function trifidRun(text, period, alphabet, decode, methodValue, keyword, showTrigrams) {
    const alpha = trifidAlphabet(methodValue, keyword, alphabet);
    const size = Math.max(1, Math.round(cfNumber(period, 5)));
    const letters = String(text == null ? "" : text).toUpperCase().split("").filter(ch => alpha.includes(ch));
    if (!letters.length) return "";
    let out = "";
    const numeric = [];
    for (let i = 0; i < letters.length; i += size) {
        const group = letters.slice(i, i + size);
        const n = group.length;
        const coords = group.map(ch => trifidCoordinates(alpha, ch));
        let rebuilt;
        if (decode) {
            // The ciphertext letters carry their coordinates in reading order, so put
            // them back into three rows of N before reading the original letters.
            const flat = coords.map(triple => triple.join("")).join("");
            const rows = [flat.slice(0, n), flat.slice(n, n * 2), flat.slice(n * 2)];
            rebuilt = group.map((_, k) => [Number(rows[0][k]), Number(rows[1][k]), Number(rows[2][k])]);
        } else {
            const rows = [[], [], []];
            for (const triple of coords) {
                rows[0].push(triple[0]);
                rows[1].push(triple[1]);
                rows[2].push(triple[2]);
            }
            const flat = rows[0].concat(rows[1], rows[2]).join("");
            rebuilt = cfChunks(flat, 3).map(digits => String(digits).split("").map(Number));
        }
        if (!decode) for (const triple of rebuilt) numeric.push(triple.map(digit => digit + 1).join(""));
        out += rebuilt.map(triple => trifidFromTriple(alpha, triple)).join("");
    }
    return !decode && showTrigrams === true ? out + "\n" + numeric.join(" ") : out;
}

/* ------------------------------------------------------------ Pollux
 * Morse symbols are hidden in pools of characters: one pool for dots, one for
 * dashes and one for the Morse letter separator. dCode chooses a random character
 * from the pool, this recreation takes the first one so the output is stable.
 */
var CF_POLLUX_POOLS = {
    "Alphanumeric pools": {dot: "0378AEFMOPQXYZ", dash: "145BCGJNRTW", space: "269DHIKLSUV"},
    "Numeric pools": {dot: "047", dash: "158", space: "2369"}
};
function polluxRun(text, poolName, dashValue, dotValue, spaceValue, decode) {
    const pools = CF_POLLUX_POOLS[poolName] || CF_POLLUX_POOLS["Alphanumeric pools"];
    const pick = (value, fallback) => String(value == null ? "" : value)[0] || fallback;
    const dash = pick(dashValue, pools.dash[0]);
    const dot = pick(dotValue, pools.dot[0]);
    const space = pick(spaceValue, pools.space[0]);
    if (decode) {
        let morse = "";
        for (const ch of String(text == null ? "" : text)) {
            if (ch === dot) morse += ".";
            else if (ch === dash) morse += "-";
            else if (ch === space) morse += " ";
        }
        return cfFromMorse(morse, " ", "  ");
    }
    const source = String(text == null ? "" : text).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!source) return "";
    const morse = cfToMorse(source, " ", "  ");
    let out = "";
    for (const ch of morse) {
        if (ch === ".") out += dot;
        else if (ch === "-") out += dash;
        else out += space;
    }
    return out;
}

/* ------------------------------------------------------------ ASCII shift
 * Codes 0-127 are shifted circularly; anything above the ASCII range is passed
 * through untouched so Unicode text survives an ASCII-only operation.
 */
function asciiShiftText(text, shift) {
    let out = "";
    for (const ch of String(text == null ? "" : text)) {
        const code = ch.codePointAt(0);
        out += code > 127 ? ch : String.fromCharCode(cfMod(code + shift, 128));
    }
    return out;
}
function asciiFormatCode(code, formatValue) {
    if (formatValue.indexOf("hex") >= 0) return code.toString(16).toUpperCase().padStart(2, "0");
    if (formatValue.indexOf("octal") >= 0) return code.toString(8).padStart(3, "0");
    if (formatValue.indexOf("binary") >= 0) return code.toString(2).padStart(8, "0");
    return String(code);
}
function asciiCodes(text, formatValue) {
    const base = formatValue.indexOf("hex") >= 0 ? 16 : formatValue.indexOf("octal") >= 0 ? 8 : formatValue.indexOf("binary") >= 0 ? 2 : 10;
    const pattern = base === 16 ? /[0-9A-Fa-f]+/g : base === 8 ? /[0-7]+/g : base === 2 ? /[01]+/g : /[0-9]+/g;
    const tokens = String(text).match(pattern) || [];
    if (!tokens.length) throw new Error("The chosen ASCII format produced no numbers to decode.");
    return tokens.map(token => parseInt(token, base));
}
function asciiShiftRun(input, shift, modeValue, charKey, formatValue, decode) {
    const text = String(input == null ? "" : input);
    const mode = String(modeValue == null ? "" : modeValue).toLowerCase();
    const format = String(formatValue == null ? "" : formatValue).toLowerCase();
    if (mode.indexOf("try all") >= 0) {
        const lines = [];
        for (let n = 1; n < 128; n++) {
            const candidate = asciiShiftText(text, decode ? -n : n);
            const printable = [...candidate].every(ch => {
                const code = ch.codePointAt(0);
                return code >= 32 && code <= 126;
            });
            if (printable) lines.push(`Shift ${n}: ${candidate}`);
        }
        return lines.join("\n");
    }
    let n;
    if (mode.indexOf("character") >= 0) {
        const keyChar = String(charKey == null ? "" : charKey);
        if (!keyChar.length) throw new Error("Give a character to use as the shift key.");
        n = keyChar.codePointAt(0);
    } else {
        n = Math.floor(cfNumber(shift, 1)) || 0;
    }
    const formatted = ["hex", "decimal", "octal", "binary", "integer"].some(name => format.indexOf(name) >= 0);
    if (formatted) {
        if (decode) {
            const codes = asciiCodes(text, format).map(code => cfMod(code - n, 128));
            return codes.map(code => String.fromCharCode(code)).join("");
        }
        const codes = [...text].map(ch => {
            const code = ch.codePointAt(0);
            if (code > 127) throw new Error("Numeric ASCII formats only accept characters in the 0-127 range.");
            return cfMod(code + n, 128);
        });
        return codes.map(code => asciiFormatCode(code, format)).join(" ");
    }
    return asciiShiftText(text, decode ? -n : n);
}

/* ------------------------------------------------------------ K6 / K7 codes
 * The page's four scissors: increasing or decreasing, wrapped to 1-26 or allowed
 * to run through zero into negative numbers. `d` is the distance from K, so the
 * scale always starts on the anchor whatever the alphabet position.
 */
function kCodeRun(input, anchor, variant, separator, leadingZeros, decode) {
    const sep = String(separator == null ? "" : separator);
    if (!sep) throw new Error("Choose a non-empty separator for the K6/K7 numbers.");
    const values = CF_ALPHABET.split("").map((_, i) => {
        const d = cfMod(i - 10, 26);
        if (variant === 1) return cfMod(anchor - 1 + d, 26) + 1;
        if (variant === 2) return d >= 16 ? anchor + d - 26 : anchor + d;
        if (variant === 3) return cfMod(anchor - d - 1, 26) + 1;
        return d >= 16 ? anchor - d + 26 : anchor - d;
    });
    if (decode) {
        const byValue = new Map(values.map((value, i) => [value, CF_ALPHABET[i]]));
        let out = "";
        for (const token of String(input == null ? "" : input).split(sep)) {
            const clean = token.trim();
            if (!clean) continue;
            const value = Number(clean);
            out += byValue.has(value) ? byValue.get(value) : "?";
        }
        return out;
    }
    const parts = [];
    for (const ch of String(input == null ? "" : input).toUpperCase()) {
        const at = CF_ALPHABET.indexOf(ch);
        if (at < 0) continue;
        let text = String(values[at]);
        if (leadingZeros && text.length === 1) text = "0" + text;
        parts.push(text);
    }
    return parts.join(sep);
}

/* ------------------------------------------------------------ Trithemius Ave Maria
 * The first page of the Polygraphia: 23 Latin letters, each with two words from
 * the two columns of the table. The columns alternate with each encoded letter.
 * Latin has no J, V or W here; they fold to I and U as the page states.
 */
const AVE_MARIA_WORDS = {
    A: ["deus", "clemens"], B: ["creator", "clementissimus"], C: ["conditor", "pius"],
    D: ["opifex", "piissimus"], E: ["dominus", "magnus"], F: ["dominator", "excelsus"],
    G: ["consolator", "maximus"], H: ["arbiter", "optimus"], I: ["iudex", "sapientissimus"],
    K: ["illuminator", "inuisibilis"], L: ["illustrator", "immortalis"], M: ["rector", "aeternus"],
    N: ["rex", "sempiternus"], O: ["imperator", "gloriosus"], P: ["gubernator", "fortissimus"],
    Q: ["factor", "sanctissimus"], R: ["fabricator", "incompraehensibilis"], S: ["conseruator", "omnipotens"],
    T: ["redemptor", "pacificus"], U: ["auctor", "misericors"], X: ["princeps", "misericordissimus"],
    Y: ["pastor", "conctipotens"], Z: ["moderator", "magnificus"]
};
const AVE_MARIA_REVERSE = new Map();
for (const letter of Object.keys(AVE_MARIA_WORDS)) {
    for (const word of AVE_MARIA_WORDS[letter]) AVE_MARIA_REVERSE.set(word, letter);
}
// The French variant printed on the same dCode page: one phrase per letter (J folds
// to I and V/W to U, as in the Latin table).
const AVE_MARIA_FRENCH = {
    A: "dans les cieux", B: "à tout jamais", C: "dans un monde sans fin", D: "en une infinité",
    E: "à perpétuité", F: "sempiternel", G: "durable", H: "sans cesse",
    I: "irrévocablement", J: "irrévocablement", K: "éternellement", L: "dans la gloire",
    M: "dans la lumière", N: "en paradis", O: "pour toujours", P: "dans la divinité",
    Q: "dans la déité", R: "dans la félicité", S: "dans son règne", T: "dans son royaume",
    U: "dans la béatitude", V: "dans la béatitude", W: "dans la béatitude",
    X: "dans la magnificence", Y: "au trône", Z: "pour l'éternité"
};
const AVE_MARIA_FRENCH_ENTRIES = Object.entries(AVE_MARIA_FRENCH)
    .map(([letter, phrase]) => ({letter, words: phrase.split(" ")}))
    .sort((a, b) => b.words.length - a.words.length);
function aveMariaFrenchDecode(text) {
    const clean = String(text == null ? "" : text).toLowerCase()
        .replace(/[’]/g, "'")
        .replace(/[^a-z\u00C0-\u00FF' ]+/g, " ")
        .replace(/\s+/g, " ").trim();
    if (!clean) return "";
    const tokens = clean.split(" ");
    let out = "";
    let at = 0;
    while (at < tokens.length) {
        let matched = null;
        for (const entry of AVE_MARIA_FRENCH_ENTRIES) {
            if (at + entry.words.length > tokens.length) continue;
            if (entry.words.every((word, k) => tokens[at + k] === word)) { matched = entry; break; }
        }
        if (matched) { out += matched.letter; at += matched.words.length; }
        else at++;
    }
    return out;
}
function aveMariaRun(input, separator, variantValue, decode) {
    const text = String(input == null ? "" : input);
    const sep = String(separator == null ? " " : separator);
    const variant = cfOption(variantValue, ["Latin (original)", "French"], "Latin (original)");
    if (variant === "French") {
        if (decode) return aveMariaFrenchDecode(text);
        const phrases = [];
        for (const raw of text.toUpperCase()) {
            const letter = raw === "J" ? "I" : raw === "V" || raw === "W" ? "U" : raw;
            if (AVE_MARIA_FRENCH[letter]) phrases.push(AVE_MARIA_FRENCH[letter]);
        }
        return phrases.join(sep);
    }
    if (!decode) {
        const words = [];
        for (const raw of text.toUpperCase()) {
            const letter = raw === "J" ? "I" : raw === "V" || raw === "W" ? "U" : raw;
            if (!AVE_MARIA_WORDS[letter]) continue;
            words.push(AVE_MARIA_WORDS[letter][words.length % 2]);
        }
        return words.join(sep);
    }
    let out = "";
    for (const token of text.match(/[A-Za-z\u00C0-\u00FF]+|[^A-Za-z\u00C0-\u00FF\s]+/g) || []) {
        const letter = /^[A-Za-z\u00C0-\u00FF]+$/.test(token) ? AVE_MARIA_REVERSE.get(token.toLowerCase()) : null;
        out += letter || (/^[A-Za-z\u00C0-\u00FF]+$/.test(token) ? "" : token);
    }
    return out;
}

/* ------------------------------------------------------------ Base100
 * Each UTF-8 byte becomes one emoji in U+1F3F7..U+1F4F6 (byte value added to the
 * base). Decoding keeps only code points in that range and reads the bytes back as
 * UTF-8; other characters, such as spaces added between emoji, are ignored.
 */
const BASE100_BASE = 0x1F3F7;
function base100Run(input, decode) {
    const text = String(input == null ? "" : input);
    if (!decode) {
        return Array.from(new TextEncoder().encode(text), byte => String.fromCodePoint(BASE100_BASE + byte)).join("");
    }
    const bytes = [];
    for (const ch of text) {
        const code = ch.codePointAt(0);
        if (code >= BASE100_BASE && code <= BASE100_BASE + 255) bytes.push(code - BASE100_BASE);
    }
    try {
        return new TextDecoder("utf-8", {fatal: true}).decode(new Uint8Array(bytes));
    } catch (error) {
        throw new Error("The Base100 symbols do not form a valid UTF-8 byte sequence.");
    }
}

/* ------------------------------------------------------------ Keyboard change
 * The page compares the printed 26-letter layout strings, so index 0 of AZERTY (A)
 * corresponds to index 0 of QWERTY (Q). The letter sequences match the CacheSleuth
 * keyboard option, which keeps both operations consistent.
 */
const KEYBOARD_LAYOUTS = {
    QWERTY: "qwertyuiopasdfghjklzxcvbnm",
    QWERTZ: "qwertzuiopasdfghjklyxcvbnm",
    AZERTY: "azertyuiopqsdfghjklmwxcvbn",
    DVORAK: "pyfgcrlaoeuidhtnsqjkxbmwvz",
    BEPO: "bépovdljzwauiectsrnmçêàyxkqghf",
    "ABC…XYZ (Alphabet)": "abcdefghijklmnopqrstuvwxyz"
};
const KEYBOARD_ROWS = {
    QWERTY: ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"],
    QWERTZ: ["1234567890", "qwertzuiop", "asdfghjkl", "yxcvbnm"],
    AZERTY: ["1234567890", "azertyuiop", "qsdfghjklm", "wxcvbn"],
    DVORAK: ["1234567890", "pyfgcrl", "aoeuidhtns", "qjkxbmwvz"],
    Colemak: ["1234567890", "qwfpgjluy", "arstdhneio", "zxcvbkm"]
};
function keyboardChangeRun(input, fromValue, toValue, decode) {
    const names = Object.keys(KEYBOARD_LAYOUTS).concat(["Case change (abc⇆ABC)"]);
    const fromName = cfOption(fromValue, names, "QWERTY");
    const toName = cfOption(toValue, names, "AZERTY");
    if (fromName.indexOf("Case change") >= 0 || toName.indexOf("Case change") >= 0) {
        let swapped = "";
        for (const ch of String(input == null ? "" : input)) {
            swapped += ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase();
        }
        return swapped;
    }
    const source = KEYBOARD_LAYOUTS[decode ? toName : fromName];
    const target = KEYBOARD_LAYOUTS[decode ? fromName : toName];
    let out = "";
    for (const ch of String(input == null ? "" : input)) {
        const at = source.indexOf(ch.toLowerCase());
        if (at < 0) { out += ch; continue; }
        const mapped = target[at];
        if (mapped == null) { out += ch; continue; }
        out += ch !== ch.toLowerCase() ? mapped.toUpperCase() : mapped;
    }
    return out;
}

/* ------------------------------------------------------------ Keyboard shift
 * Moves to the neighbouring key in the layout's physical rows. Left/right stay in
 * the row (wrapping when asked); up/down keep the character index in the row above
 * or below, and leave a character alone when that row is too short. Besides the four
 * fixed directions, dCode offers alternating pairs, directions that rotate a quarter
 * turn after every character, and a step of one to five keys.
 */
const KEYBOARD_SHIFT_DIRECTIONS = [
    "Right →", "Left ←", "Up ↑", "Bottom ↓",
    "Alternately Right then Left →,←", "Alternately Left then Right ←,→",
    "Alternately Up then Down ↑↓", "Alternately Down then Up ↓↑",
    "Right + Clockwise rotation →↻", "Left + Clockwise rotation ←↻",
    "Up + Clockwise rotation ↑↻", "Bottom + Clockwise rotation ↓↻",
    "Right + Anti-Clockwise rotation →↺", "Left + Anti-Clockwise rotation ←↺",
    "Up + Anti-Clockwise rotation ↑↺", "Bottom + Anti-Clockwise rotation ↓↺"
];
function keyboardShiftMode(value) {
    const v = String(value == null ? "" : value);
    // The first version of the node used the short names; keep saved graphs working.
    const aliases = {Right: "Right →", Left: "Left ←", Up: "Up ↑", Down: "Bottom ↓"};
    if (aliases[v]) return aliases[v];
    return cfOption(v, KEYBOARD_SHIFT_DIRECTIONS, "Right →");
}
function keyboardShiftAt(mode, index) {
    if (mode.indexOf("Alternately") === 0) {
        const pair = mode.indexOf("Right then Left") >= 0 ? ["Right", "Left"]
            : mode.indexOf("Left then Right") >= 0 ? ["Left", "Right"]
            : mode.indexOf("Up then Down") >= 0 ? ["Up", "Down"] : ["Down", "Up"];
        return pair[index % 2];
    }
    if (mode.indexOf("rotation") >= 0) {
        const start = mode.indexOf("Left") === 0 ? "Left" : mode.indexOf("Up") === 0 ? "Up" : mode.indexOf("Bottom") === 0 ? "Down" : "Right";
        const clockwise = mode.indexOf("Anti-Clockwise") < 0;
        const order = clockwise ? ["Right", "Down", "Left", "Up"] : ["Right", "Up", "Left", "Down"];
        return order[(order.indexOf(start) + index) % 4];
    }
    return mode.indexOf("Left") === 0 ? "Left" : mode.indexOf("Up") === 0 ? "Up" : mode.indexOf("Bottom") === 0 ? "Down" : "Right";
}
function keyboardShiftRun(input, layoutValue, directionValue, stepValue, wrapValue, alphanumValue, decode) {
    const names = Object.keys(KEYBOARD_ROWS);
    const rows = KEYBOARD_ROWS[cfOption(layoutValue, names, "QWERTY")];
    const mode = keyboardShiftMode(directionValue);
    const step = Math.min(5, Math.max(1, Math.round(cfNumber(stepValue, 1))));
    const wrap = cfOption(wrapValue, ["Yes", "No"], "Yes") === "Yes";
    const alphanum = String(alphanumValue == null ? "" : alphanumValue).toLowerCase() === "yes";
    let out = "";
    let index = 0;
    for (const ch of String(input == null ? "" : input)) {
        const direction = keyboardShiftAt(mode, index++);
        if (alphanum && !/[A-Za-z0-9]/.test(ch)) continue;
        const lower = ch.toLowerCase();
        let rowAt = -1;
        let colAt = -1;
        for (let r = 0; r < rows.length; r++) {
            const col = rows[r].indexOf(lower);
            if (col >= 0) { rowAt = r; colAt = col; break; }
        }
        if (rowAt < 0) { out += ch; continue; }
        const sign = decode ? -1 : 1;
        let mapped = null;
        if (direction === "Left" || direction === "Right") {
            const delta = (direction === "Right" ? 1 : -1) * step * sign;
            const col = colAt + delta;
            if (col >= 0 && col < rows[rowAt].length) mapped = rows[rowAt][col];
            else if (wrap) mapped = rows[rowAt][cfMod(col, rows[rowAt].length)];
        } else {
            // Vertical shifts stay on the letter rows; the digit row is not a cipher
            // letter, and skipping it keeps the wrap reversible and the case intact.
            if (rowAt === 0) { out += ch; continue; }
            const letterRows = rows.slice(1);
            const delta = (direction === "Down" ? 1 : -1) * step * sign;
            const row = wrap ? cfMod(rowAt - 1 + delta, letterRows.length) : rowAt - 1 + delta;
            if (row >= 0 && row < letterRows.length && colAt < letterRows[row].length) mapped = letterRows[row][colAt];
        }
        if (mapped == null) { out += ch; continue; }
        out += /[A-Z]/.test(ch) ? mapped.toUpperCase() : mapped;
    }
    return out;
}
