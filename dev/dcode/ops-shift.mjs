/* dCode poly-alphabetic ciphers -------------------------------------------------
 * Recreated from the published algorithm descriptions on dcode.fr (the tools
 * themselves are not embedded or fetched). Every `run` is self-contained: it may
 * only use the helpers from dev/dcode/runtime.js plus its own arguments, because
 * these functions are serialised into the worker module at build time.
 *
 * Checks are known-answer vectors. Where dCode's FAQ example contradicts the
 * alphabet table printed on the same page, the vector follows the table and the
 * description says so.
 */

const GROUP = "dCode · Poly-alphabetic";

export const ops = [
    {
        name: "ROT18",
        group: GROUP,
        description: "ROT18 is ROT13 over the letters plus ROT5 over the digits: A-Z and a-z rotate by 13, 0-9 by 5, and every other character passes through. Both rotations are their own inverses, so encoding and decoding are the same operation.",
        args: [],
        run: input => rot18Run(input)
    },
    {
        name: "Porta Cipher Encode",
        group: GROUP,
        description: "Porta cipher (Giambattista della Porta). The key letter selects one of 13 reversible alphabets; the substitution is its own inverse. Default alphabets are the ones printed on dcode.fr (first half rotated right); the ACA variant rotates left instead. Non-letters pass through and do not advance the key.",
        args: [
            {name: "Key", type: "string", value: "PORTA"},
            {name: "Alphabets", type: "option", value: ["Default (dCode)", "ACA variant"]}
        ],
        run: (input, args) => portaRun(input, args, cfOption(args[1], ["Default (dCode)", "ACA variant"], "Default (dCode)"))
    },
    {
        name: "Porta Cipher Decode",
        group: GROUP,
        description: "Porta decoder. Unlike the classic double-rotation table, dCode's default alphabets are not involutions, so each ciphertext letter is looked up inside the key's row.",
        args: [
            {name: "Key", type: "string", value: "PORTA"},
            {name: "Alphabets", type: "option", value: ["Default (dCode)", "ACA variant"]}
        ],
        run: (input, args) => portaRun(input, args, cfOption(args[1], ["Default (dCode)", "ACA variant"], "Default (dCode)"), true)
    },
    {
        name: "Beaufort Cipher Encode",
        group: GROUP,
        description: "Beaufort cipher: each ciphertext letter is (key - plaintext) modulo the alphabet length (the classic key-txt form); the German txt-key variant writes (plaintext - key) instead. The alphabet can be changed; characters outside it pass through and do not advance the key.",
        args: [
            {name: "Key", type: "string", value: "KEY"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Variant", type: "option", value: ["Beaufort classic (key-txt)", "German variant (txt-key)"]}
        ],
        run: (input, args) => beaufortRun(input, args[0], args[1], cfOption(args[2], ["Beaufort classic (key-txt)", "German variant (txt-key)"], "Beaufort classic (key-txt)"), false)
    },
    {
        name: "Beaufort Cipher Decode",
        group: GROUP,
        description: "Beaufort decoder: the classic form is reciprocal, while the German txt-key variant adds the key back to recover the plaintext. Use the same key, alphabet and variant as the encoder.",
        args: [
            {name: "Key", type: "string", value: "KEY"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Variant", type: "option", value: ["Beaufort classic (key-txt)", "German variant (txt-key)"]}
        ],
        run: (input, args) => beaufortRun(input, args[0], args[1], cfOption(args[2], ["Beaufort classic (key-txt)", "German variant (txt-key)"], "Beaufort classic (key-txt)"), true)
    },
    {
        name: "Variant Beaufort Cipher Encode",
        group: GROUP,
        description: "Variant Beaufort cipher: ciphertext = (plaintext - key) modulo 26.",
        args: [
            {name: "Key", type: "string", value: "KEY"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Variant", type: "option", value: ["German variant (txt-key)", "Beaufort classic (key-txt)", "Vigenere classic (txt+key)"]}
        ],
        run: (input, args) => variantBeaufortRun(input, args[0], args[1], cfOption(args[2], ["German variant (txt-key)", "Beaufort classic (key-txt)", "Vigenere classic (txt+key)"], "German variant (txt-key)"), false)
    },
    {
        name: "Variant Beaufort Cipher Decode",
        group: GROUP,
        description: "Variant Beaufort decoder: plaintext = (ciphertext + key) modulo 26.",
        args: [
            {name: "Key", type: "string", value: "KEY"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Variant", type: "option", value: ["German variant (txt-key)", "Beaufort classic (key-txt)", "Vigenere classic (txt+key)"]}
        ],
        run: (input, args) => variantBeaufortRun(input, args[0], args[1], cfOption(args[2], ["German variant (txt-key)", "Beaufort classic (key-txt)", "Vigenere classic (txt+key)"], "German variant (txt-key)"), true)
    },
    {
        name: "Gronsfeld Cipher Encode",
        group: GROUP,
        description: "Gronsfeld cipher: Vigenere with a numeric key. Each letter is shifted forward by the matching key digit, cycling the digits over the letters.",
        args: [
            {name: "Numeric key", type: "string", value: "1234"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
        ],
        run: (input, args) => gronsfeldRun(input, args[0], args[1], false)
    },
    {
        name: "Gronsfeld Cipher Decode",
        group: GROUP,
        description: "Gronsfeld decoder: each letter is shifted back by the matching key digit.",
        args: [
            {name: "Numeric key", type: "string", value: "1234"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
        ],
        run: (input, args) => gronsfeldRun(input, args[0], args[1], true)
    },
    {
        name: "Autoclave Cipher Encode",
        group: GROUP,
        description: "Autoclave (Vigenere autokey): the keystream is the initial key followed by the plaintext itself, so the key must be shorter than the message.",
        args: [
            {name: "Initial key", type: "string", value: "SECRET"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
        ],
        run: (input, args) => autoclaveRun(input, args[0], args[1], false)
    },
    {
        name: "Autoclave Cipher Decode",
        group: GROUP,
        description: "Autoclave decoder: each recovered plaintext letter extends the keystream.",
        args: [
            {name: "Initial key", type: "string", value: "SECRET"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
        ],
        run: (input, args) => autoclaveRun(input, args[0], args[1], true)
    },
    {
        name: "Trithemius Cipher Encode",
        group: GROUP,
        description: "Trithemius cipher: the first letter is shifted by 0, the next by 1, then 2, and so on, wrapping at 26.",
        args: [
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Initial shift", type: "number", value: 0},
            {name: "Evolution of the Shift", type: "option", value: ["Ascending ↗ (0,1,2,3,…)", "Descending ↘ (0,-1,-2,-3,…)"]}
        ],
        run: (input, args) => trithemiusRun(input, args[0], args[1], cfOption(args[2], ["Ascending ↗ (0,1,2,3,…)", "Descending ↘ (0,-1,-2,-3,…)"], "Ascending ↗ (0,1,2,3,…)"), false)
    },
    {
        name: "Trithemius Cipher Decode",
        group: GROUP,
        description: "Trithemius decoder: shifts of 0, 1, 2 ... are subtracted instead of added.",
        args: [
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Initial shift", type: "number", value: 0},
            {name: "Evolution of the Shift", type: "option", value: ["Ascending ↗ (0,1,2,3,…)", "Descending ↘ (0,-1,-2,-3,…)"]}
        ],
        run: (input, args) => trithemiusRun(input, args[0], args[1], cfOption(args[2], ["Ascending ↗ (0,1,2,3,…)", "Descending ↘ (0,-1,-2,-3,…)"], "Ascending ↗ (0,1,2,3,…)"), true)
    },
    {
        name: "Progressive Caesar Cipher Encode",
        group: GROUP,
        description: "Progressive Caesar: the shift grows by a fixed increment for every letter, starting from an initial shift.",
        args: [
            {name: "Increment (ratio N)", type: "number", value: 1},
            {name: "Initial shift", type: "number", value: 3},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Start at 0", type: "option", value: ["No", "Yes"]},
            {name: "Step", type: "option", value: ["Each character (/c)", "Each word (/w)", "Every N characters (/n)"]},
            {name: "Step length (N)", type: "number", value: 1}
        ],
        run: (input, args) => progressiveCaesarRun(input, args[2], args[0], cfOption(args[3], ["No", "Yes"], "No"), args[1], cfOption(args[4], ["Each character (/c)", "Each word (/w)", "Every N characters (/n)"], "Each character (/c)"), args[5], false)
    },
    {
        name: "Progressive Caesar Cipher Decode",
        group: GROUP,
        description: "Progressive Caesar decoder: the growing shift is subtracted.",
        args: [
            {name: "Increment (ratio N)", type: "number", value: 1},
            {name: "Initial shift", type: "number", value: 3},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Start at 0", type: "option", value: ["No", "Yes"]},
            {name: "Step", type: "option", value: ["Each character (/c)", "Each word (/w)", "Every N characters (/n)"]},
            {name: "Step length (N)", type: "number", value: 1}
        ],
        run: (input, args) => progressiveCaesarRun(input, args[2], args[0], cfOption(args[3], ["No", "Yes"], "No"), args[1], cfOption(args[4], ["Each character (/c)", "Each word (/w)", "Every N characters (/n)"], "Each character (/c)"), args[5], true)
    },
    {
        name: "Multiplicative Cipher Encode",
        group: GROUP,
        description: "Multiplicative cipher: each letter index is multiplied by the key modulo 26 (A = 0). Only keys coprime with 26 can be decoded.",
        args: [
            {name: "Key", type: "number", value: 17},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
        ],
        run: (input, args) => multiplicativeRun(input, args[0], args[1], false)
    },
    {
        name: "Multiplicative Cipher Decode",
        group: GROUP,
        description: "Multiplicative decoder: multiplies each letter index by the modular inverse of the key.",
        args: [
            {name: "Key", type: "number", value: 17},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
        ],
        run: (input, args) => multiplicativeRun(input, args[0], args[1], true)
    },
    {
        name: "Vigenere Multiplicative Cipher Encode",
        group: GROUP,
        description: "Vigenere multiplicative: the message numbers are multiplied by the key numbers, cycling the key. Input and key are plain numbers separated by any non-digit character.",
        args: [
            {name: "Numeric key", type: "string", value: "11,5,25"},
            {name: "Separator", type: "string", value: ","}
        ],
        run: (input, args) => vigenereMultiplicativeRun(input, args, false)
    },
    {
        name: "Vigenere Multiplicative Cipher Decode",
        group: GROUP,
        description: "Vigenere multiplicative decoder: each number is divided by the matching key number; every division must be exact.",
        args: [
            {name: "Numeric key", type: "string", value: "11,5,25"},
            {name: "Separator", type: "string", value: ","}
        ],
        run: (input, args) => vigenereMultiplicativeRun(input, args, true)
    },
    {
        name: "Vernam Cipher Encode",
        group: GROUP,
        description: "Vernam cipher / one-time pad over letters: the key (at least as long as the message) is added letter by letter modulo 26. Reusing a key breaks the pad, so keep it random and single-use.",
        args: [{name: "One-time key", type: "string", value: "KEYWO"}],
        run: (input, args) => vernamRun(input, args, false)
    },
    {
        name: "Vernam Cipher Decode",
        group: GROUP,
        description: "Vernam decoder: the key is subtracted letter by letter modulo 26.",
        args: [{name: "One-time key", type: "string", value: "KEYWO"}],
        run: (input, args) => vernamRun(input, args, true)
    },
    {
        name: "Chaocipher Encode",
        group: GROUP,
        description: "Chaocipher (John F. Byrne, 1918): two 26-letter alphabets that are re-shuffled after every letter — rotate the used letter to the front, then move position 2 (left alphabet) or 3 (right alphabet) to position 14.",
        args: [
            {name: "Left alphabet (cipher)", type: "string", value: "CHAOBDEFGIJKLMNPQRSTUVWXYZ"},
            {name: "Right alphabet (plain)", type: "string", value: "CIPHERABDFGJKLMNOQSTUVWXYZ"}
        ],
        run: (input, args) => chaocipher(input, args, false)
    },
    {
        name: "Chaocipher Decode",
        group: GROUP,
        description: "Chaocipher decoder: the same alphabet shuffling runs on the ciphertext instead of the plaintext.",
        args: [
            {name: "Left alphabet (cipher)", type: "string", value: "CHAOBDEFGIJKLMNPQRSTUVWXYZ"},
            {name: "Right alphabet (plain)", type: "string", value: "CIPHERABDFGJKLMNOQSTUVWXYZ"}
        ],
        run: (input, args) => chaocipher(input, args, true)
    },
    {
        name: "Solitaire Cipher Encode",
        group: GROUP,
        description: "Solitaire cipher (Bruce Schneier's deck cipher, used by the novel Cryptonomicon): a keystream is generated from a 54-card deck by moving the jokers, a triple cut, a count cut and an output card. The deck is listed by card value 1-52 plus jokers A and B.",
        args: [
            {name: "Card codes", type: "string", value: "1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,A,B"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Card codes are", type: "option", value: ["the deck of cards in initial position (from 1 to 52 + A + B)", "the generated keystream (sequence of cards as numbers from 1 to 52)"]}
        ],
        run: (input, args) => solitaireRun(input, args[0], args[1], cfOption(args[2], ["the deck of cards in initial position (from 1 to 52 + A + B)", "the generated keystream (sequence of cards as numbers from 1 to 52)"], "the deck of cards in initial position (from 1 to 52 + A + B)"), false)
    },
    {
        name: "Solitaire Cipher Decode",
        group: GROUP,
        description: "Solitaire decoder: the same deck keystream is subtracted instead of added.",
        args: [
            {name: "Card codes", type: "string", value: "1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,A,B"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Card codes are", type: "option", value: ["the deck of cards in initial position (from 1 to 52 + A + B)", "the generated keystream (sequence of cards as numbers from 1 to 52)"]}
        ],
        run: (input, args) => solitaireRun(input, args[0], args[1], cfOption(args[2], ["the deck of cards in initial position (from 1 to 52 + A + B)", "the generated keystream (sequence of cards as numbers from 1 to 52)"], "the deck of cards in initial position (from 1 to 52 + A + B)"), true)
    },
    {
        name: "Quagmire I Cipher Encode",
        group: GROUP,
        description: "dCode's Quagmire I (plan K1): the first keyword builds a mixed alphabet used to locate plaintext letters while the ciphertext alphabet stays standard. The indicator key repeats over the letters, each key letter is read in the standard alphabet, and the anchor letter fixes the reference column of the mixed alphabet (A by convention). Non-letters pass through and do not advance the key.",
        args: [
            {name: "Plaintext alphabet key", type: "string", value: "SECRET"},
            {name: "Indicator key", type: "string", value: "CODE"},
            {name: "Anchor letter", type: "string", value: "A"}
        ],
        run: (input, args) => quagmireRun(input, args[0], "", args[1], args[2], 1, false)
    },
    {
        name: "Quagmire I Cipher Decode",
        group: GROUP,
        description: "Inverse Quagmire I: each ciphertext letter is read in the standard alphabet, the key shift and anchor are removed, and the result is looked up in the mixed plaintext alphabet. Use the same keys and anchor as the encoder; non-letters pass through unchanged.",
        args: [
            {name: "Plaintext alphabet key", type: "string", value: "SECRET"},
            {name: "Indicator key", type: "string", value: "CODE"},
            {name: "Anchor letter", type: "string", value: "A"}
        ],
        run: (input, args) => quagmireRun(input, args[0], "", args[1], args[2], 1, true)
    },
    {
        name: "Quagmire II Cipher Encode",
        group: GROUP,
        description: "dCode's Quagmire II (plan K2): the plaintext alphabet stays standard while the first keyword builds the mixed ciphertext alphabet. The indicator key repeats over the letters, each key letter is located in the mixed alphabet, and the anchor letter fixes the reference column of the standard alphabet. Non-letters pass through and do not advance the key.",
        args: [
            {name: "Ciphertext alphabet key", type: "string", value: "SECRET"},
            {name: "Indicator key", type: "string", value: "CODE"},
            {name: "Anchor letter", type: "string", value: "A"}
        ],
        run: (input, args) => quagmireRun(input, args[0], "", args[1], args[2], 2, false)
    },
    {
        name: "Quagmire II Cipher Decode",
        group: GROUP,
        description: "Inverse Quagmire II: each ciphertext letter is located in the mixed alphabet, the key shift and anchor are removed, and the result is read from the standard plaintext alphabet. Use the same alphabet key and indicator key as the encoder.",
        args: [
            {name: "Ciphertext alphabet key", type: "string", value: "SECRET"},
            {name: "Indicator key", type: "string", value: "CODE"},
            {name: "Anchor letter", type: "string", value: "A"}
        ],
        run: (input, args) => quagmireRun(input, args[0], "", args[1], args[2], 2, true)
    },
    {
        name: "Quagmire III Cipher Encode",
        group: GROUP,
        description: "dCode's Quagmire III (plan K3): one mixed alphabet, built from the keyword, is used on both sides. Both the plaintext letter and the indicator key letter are located in that alphabet, and the anchor letter fixes the reference column. Non-letters pass through and do not advance the key.",
        args: [
            {name: "Alphabet key", type: "string", value: "SECRET"},
            {name: "Indicator key", type: "string", value: "CODE"},
            {name: "Anchor letter", type: "string", value: "A"}
        ],
        run: (input, args) => quagmireRun(input, args[0], "", args[1], args[2], 3, false)
    },
    {
        name: "Quagmire III Cipher Decode",
        group: GROUP,
        description: "Inverse Quagmire III: the ciphertext letter, the key letter and the anchor are all located in the same mixed alphabet; the shift is removed and the plaintext is read from that alphabet. Use the same keyword, indicator key and anchor as the encoder.",
        args: [
            {name: "Alphabet key", type: "string", value: "SECRET"},
            {name: "Indicator key", type: "string", value: "CODE"},
            {name: "Anchor letter", type: "string", value: "A"}
        ],
        run: (input, args) => quagmireRun(input, args[0], "", args[1], args[2], 3, true)
    },
    {
        name: "Quagmire IV Cipher Encode",
        group: GROUP,
        description: "dCode's Quagmire IV (plan K4): two keyed alphabets, one for the plaintext and one for the ciphertext. The indicator key repeats; its letters are located in the ciphertext alphabet, the anchor letter is read in the plaintext alphabet, and each row is aligned on that anchor column. Non-letters pass through and do not advance the key.",
        args: [
            {name: "Plaintext alphabet key", type: "string", value: "SECRET"},
            {name: "Ciphertext alphabet key", type: "string", value: "ALPHABET"},
            {name: "Indicator key", type: "string", value: "CODE"},
            {name: "Anchor letter", type: "string", value: "A"}
        ],
        run: (input, args) => quagmireRun(input, args[0], args[1], args[2], args[3], 4, false)
    },
    {
        name: "Quagmire IV Cipher Decode",
        group: GROUP,
        description: "Inverse Quagmire IV: the ciphertext letter, the indicator key letter and the anchor are resolved against the two keyed alphabets, and the plaintext letter is read from the plaintext alphabet. Use the same four parameters as the encoder.",
        args: [
            {name: "Plaintext alphabet key", type: "string", value: "SECRET"},
            {name: "Ciphertext alphabet key", type: "string", value: "ALPHABET"},
            {name: "Indicator key", type: "string", value: "CODE"},
            {name: "Anchor letter", type: "string", value: "A"}
        ],
        run: (input, args) => quagmireRun(input, args[0], args[1], args[2], args[3], 4, true)
    },
    {
        name: "Gromark Cipher Encode",
        group: GROUP,
        description: "Gromark (GRONsfeld + Mixed Alphabet + Running Key): the keyword builds a K2M mixed alphabet by writing it with the rest of A-Z in rows and reading the columns by keyword rank, while the primer extends into a Fibonacci mod-10 running key. Each letter's position plus its key digit is read from the mixed alphabet; non-letters pass through and do not consume the key.",
        args: [
            {name: "Keyword", type: "string", value: "ALPHABET"},
            {name: "Primer", type: "string", value: "54321"}
        ],
        run: (input, args) => gromarkRun(input, args[0], args[1], false)
    },
    {
        name: "Gromark Cipher Decode",
        group: GROUP,
        description: "Gromark decoder: the ciphertext letter's position in the mixed alphabet is found, the Fibonacci key digit is subtracted, and the result is read from the standard alphabet. Use the same keyword and primer as the encoder; non-letters pass through unchanged.",
        args: [
            {name: "Keyword", type: "string", value: "ALPHABET"},
            {name: "Primer", type: "string", value: "54321"}
        ],
        run: (input, args) => gromarkRun(input, args[0], args[1], true)
    },
    {
        name: "Alberti Cipher Encode",
        group: GROUP,
        description: "dCode's Alberti disk: the plaintext is read on the outer (large) disk and the aligned inner (small) letter is written. The inner disk starts at the initial shift and advances by the periodic increment after every period's worth of letters. The two disk strings define the alphabets and their case; unsupported characters pass through.",
        args: [
            {name: "Disk 1 (large ring)", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Disk 2 (small ring)", type: "string", value: "abcdefghijklmnopqrstuvwxyz"},
            {name: "Initial shift", type: "number", value: 0},
            {name: "Periodic increment", type: "number", value: 1},
            {name: "Period length", type: "number", value: 4}
        ],
        run: (input, args) => albertiRun(input, args[0], args[1], cfNumber(args[2], 0), cfNumber(args[4], 4), cfNumber(args[3], 1), false)
    },
    {
        name: "Alberti Cipher Decode",
        group: GROUP,
        description: "Inverse Alberti: the ciphertext is read on the inner disk and the aligned outer letter is written, with the same shift schedule moving backwards through the periods. Use the same disks, initial shift, increment and period as the encoder.",
        args: [
            {name: "Disk 1 (large ring)", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Disk 2 (small ring)", type: "string", value: "abcdefghijklmnopqrstuvwxyz"},
            {name: "Initial shift", type: "number", value: 0},
            {name: "Periodic increment", type: "number", value: 1},
            {name: "Period length", type: "number", value: 4}
        ],
        run: (input, args) => albertiRun(input, args[0], args[1], cfNumber(args[2], 0), cfNumber(args[4], 4), cfNumber(args[3], 1), true)
    },
    {
        name: "Bellaso Cipher Encode",
        group: GROUP,
        description: "dCode's Bellaso cipher: the generation key is split in two, each half is completed with the remaining alphabet letters, and the N alphabets rotate the second half by the chosen step. Every base-alphabet letter is assigned to one alphabet, and the cipher key selects one alphabet per word; each alphabet swaps letters half a turn apart, so the same operation decodes. Non-letters and word breaks are preserved.",
        args: [
            {name: "Cipher key", type: "string", value: "GIOVAN"},
            {name: "Alphabet used", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Number of alphabets", type: "number", value: 5},
            {name: "Shift between alphabets", type: "number", value: 1},
            {name: "Generation key", type: "string", value: "CHIAVEALFABETICA"}
        ],
        run: (input, args) => bellasoRun(input, args[0], args[1], cfNumber(args[2], 5), cfNumber(args[3], 1), args[4])
    },
    {
        name: "Bellaso Cipher Decode",
        group: GROUP,
        description: "Inverse Bellaso: the substitution is reciprocal, so the same alphabets and per-word key mapping are applied again. Use the same generation key, cipher key, alphabet, alphabet count and shift as the encoder.",
        args: [
            {name: "Cipher key", type: "string", value: "GIOVAN"},
            {name: "Alphabet used", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
            {name: "Number of alphabets", type: "number", value: 5},
            {name: "Shift between alphabets", type: "number", value: 1},
            {name: "Generation key", type: "string", value: "CHIAVEALFABETICA"}
        ],
        run: (input, args) => bellasoRun(input, args[0], args[1], cfNumber(args[2], 5), cfNumber(args[3], 1), args[4])
    },
    {
        name: "Rozier Cipher Encode",
        group: GROUP,
        description: "Rozier cipher: the key is first converted to a Vigenere key by replacing each letter with its difference from the next key letter modulo the alphabet, wrapping from the last letter to the first. The message is then Vigenere-encoded with that derived key; non-letters pass through and do not advance it.",
        args: [
            {name: "Initial key", type: "string", value: "KEY"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
        ],
        run: (input, args) => rozierRun(input, args[0], args[1], false)
    },
    {
        name: "Rozier Cipher Decode",
        group: GROUP,
        description: "Inverse Rozier: the same derived key is subtracted instead of added. Use the same initial key and alphabet as the encoder; non-letters pass through unchanged.",
        args: [
            {name: "Initial key", type: "string", value: "KEY"},
            {name: "Alphabet", type: "string", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
        ],
        run: (input, args) => rozierRun(input, args[0], args[1], true)
    },
    {
        name: "Wolseley Cipher Encode",
        group: GROUP,
        description: "Wolseley cipher: a keyed alphabet is built from the keyword over a 25-letter alphabet that omits J (V-removal, W-removal and the unusual 26-letter variant are also offered), then each letter is replaced by the one the same distance from the end, so the substitution is reciprocal. Unsupported letters pass through.",
        args: [
            {name: "Key (word)", type: "string", value: "SECRET"},
            {name: "Remove", type: "option", value: ["J (replaced by I)", "V (replaced by U)", "W (replaced by V)", "No letter"]}
        ],
        run: (input, args) => wolseleyRun(input, args[0], cfOption(args[1], ["J (replaced by I)", "V (replaced by U)", "W (replaced by V)", "No letter"], "J (replaced by I)"))
    },
    {
        name: "Wolseley Cipher Decode",
        group: GROUP,
        description: "Inverse Wolseley: the substitution is its own inverse, so the same key and removal option are applied again. A letter removed by the option (J, V or W) cannot be restored; unsupported letters pass through.",
        args: [
            {name: "Key (word)", type: "string", value: "SECRET"},
            {name: "Remove", type: "option", value: ["J (replaced by I)", "V (replaced by U)", "W (replaced by V)", "No letter"]}
        ],
        run: (input, args) => wolseleyRun(input, args[0], cfOption(args[1], ["J (replaced by I)", "V (replaced by U)", "W (replaced by V)", "No letter"], "J (replaced by I)"))
    }
];

export const pairs = [
    {id: "rot18", encode: "ROT18", decode: "ROT18", args: []},
    {id: "porta", encode: "Porta Cipher Encode", decode: "Porta Cipher Decode", args: ["PORTA", "Default (dCode)"]},
    {id: "beaufort", encode: "Beaufort Cipher Encode", decode: "Beaufort Cipher Decode", args: ["KEY", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Beaufort classic (key-txt)"]},
    {id: "variant-beaufort", encode: "Variant Beaufort Cipher Encode", decode: "Variant Beaufort Cipher Decode", args: ["KEY", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "German variant (txt-key)"]},
    {id: "gronsfeld", encode: "Gronsfeld Cipher Encode", decode: "Gronsfeld Cipher Decode", args: ["1234", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"]},
    {id: "autoclave", encode: "Autoclave Cipher Encode", decode: "Autoclave Cipher Decode", args: ["SECRET", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"]},
    {id: "trithemius", encode: "Trithemius Cipher Encode", decode: "Trithemius Cipher Decode", args: ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, "Ascending ↗ (0,1,2,3,…)"]},
    {id: "progressive-caesar", encode: "Progressive Caesar Cipher Encode", decode: "Progressive Caesar Cipher Decode", args: [1, 3, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "No", "Each character (/c)", 1]},
    {id: "multiplicative", encode: "Multiplicative Cipher Encode", decode: "Multiplicative Cipher Decode", args: [17, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"]},
    {id: "vigenere-multiplicative", encode: "Vigenere Multiplicative Cipher Encode", decode: "Vigenere Multiplicative Cipher Decode", args: ["11,5,25", ","], sample: "4,3,15,4,5", expected: "4,3,15,4,5"},
    {id: "vernam", encode: "Vernam Cipher Encode", decode: "Vernam Cipher Decode", args: ["KEYWO"], sample: "DCODE"},
    {id: "chaocipher", encode: "Chaocipher Encode", decode: "Chaocipher Decode", args: ["CHAOBDEFGIJKLMNPQRSTUVWXYZ", "CIPHERABDFGJKLMNOQSTUVWXYZ"]},
    {id: "solitaire", encode: "Solitaire Cipher Encode", decode: "Solitaire Cipher Decode", args: ["1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,A,B", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "the deck of cards in initial position (from 1 to 52 + A + B)"]},
    {id: "quagmire-1", encode: "Quagmire I Cipher Encode", decode: "Quagmire I Cipher Decode", args: ["SECRET", "CODE", "A"]},
    {id: "quagmire-2", encode: "Quagmire II Cipher Encode", decode: "Quagmire II Cipher Decode", args: ["SECRET", "CODE", "A"]},
    {id: "quagmire-3", encode: "Quagmire III Cipher Encode", decode: "Quagmire III Cipher Decode", args: ["SECRET", "CODE", "A"]},
    {id: "quagmire-4", encode: "Quagmire IV Cipher Encode", decode: "Quagmire IV Cipher Decode", args: ["SECRET", "ALPHABET", "CODE", "A"]},
    {id: "gromark", encode: "Gromark Cipher Encode", decode: "Gromark Cipher Decode", args: ["ALPHABET", "54321"]},
    {id: "alberti", encode: "Alberti Cipher Encode", decode: "Alberti Cipher Decode", args: ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", 1, 2, 3], sample: "DCODE"},
    {id: "bellaso", encode: "Bellaso Cipher Encode", decode: "Bellaso Cipher Decode", args: ["GIOVAN", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", 5, 1, "CHIAVEALFABETICA"]},
    {id: "rozier", encode: "Rozier Cipher Encode", decode: "Rozier Cipher Decode", args: ["KEY", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"]},
    {id: "wolseley", encode: "Wolseley Cipher Encode", decode: "Wolseley Cipher Decode", args: ["SECRET", "J (replaced by I)"]}
];

export const checks = [
    // ROT18 pairs: letters rotate by 13, digits by 5, punctuation is untouched.
    {name: "ROT18", input: "Hello, World! 123", args: {}, expected: "Uryyb, Jbeyq! 678"},
    {name: "ROT18", input: "Uryyb, Jbeyq! 678", args: {}, expected: "Hello, World! 123"},
    // dCode's FAQ example for Porta (DCODE + PORTA) contradicts the alphabet table
    // printed on that same page, so this vector is derived from the table.
    {name: "Porta Cipher Encode", input: "DCODE", args: {Key: "PORTA", Alphabets: "Default (dCode)"}, expected: "WVBUR"},
    {name: "Porta Cipher Encode", input: "DCODE", args: {Key: "PORTA", Alphabets: "ACA variant"}, expected: "XWBZR"},
    {name: "Porta Cipher Decode", input: "XWBZR", args: {Key: "PORTA", Alphabets: "ACA variant"}, expected: "DCODE"},
    {name: "Porta Cipher Decode", input: "WVBUR", args: {Key: "PORTA", Alphabets: "Default (dCode)"}, expected: "DCODE"},
    {name: "Beaufort Cipher Encode", input: "DCODE", args: {Key: "KEY"}, expected: "HCKHA"},
    {name: "Beaufort Cipher Decode", input: "HCKHA", args: {Key: "KEY"}, expected: "DCODE"},
    {name: "Variant Beaufort Cipher Encode", input: "DCODE", args: {Key: "KEY"}, expected: "TYQTA"},
    {name: "Variant Beaufort Cipher Decode", input: "TYQTA", args: {Key: "KEY"}, expected: "DCODE"},
    {name: "Gronsfeld Cipher Encode", input: "GRONSFELD", args: {"Numeric key": "1234"}, expected: "HTRRTHHPE"},
    {name: "Gronsfeld Cipher Decode", input: "HTRRTHHPE", args: {"Numeric key": "1234"}, expected: "GRONSFELD"},
    {name: "Autoclave Cipher Encode", input: "AUTOCLAVE", args: {"Initial key": "SECRET"}, expected: "SYVFGEAPX"},
    {name: "Autoclave Cipher Decode", input: "SYVFGEAPX", args: {"Initial key": "SECRET"}, expected: "AUTOCLAVE"},
    {name: "Trithemius Cipher Encode", input: "DCODE", args: {}, expected: "DDQGI"},
    {name: "Trithemius Cipher Decode", input: "DDQGI", args: {}, expected: "DCODE"},
    {name: "Progressive Caesar Cipher Encode", input: "AAA", args: {Increment: 1, "Initial shift": 3}, expected: "DEF"},
    {name: "Progressive Caesar Cipher Decode", input: "DEF", args: {Increment: 1, "Initial shift": 3}, expected: "AAA"},
    {name: "Multiplicative Cipher Encode", input: "DCODE", args: {Key: 17}, expected: "ZIEZQ"},
    {name: "Multiplicative Cipher Decode", input: "ZIEZQ", args: {Key: 17}, expected: "DCODE"},
    {name: "Vigenere Multiplicative Cipher Encode", input: "4,3,15,4,5", args: {"Numeric key": "11,5,25", Separator: ","}, expected: "44,15,375,44,25"},
    {name: "Vigenere Multiplicative Cipher Decode", input: "44,15,375,44,25", args: {"Numeric key": "11,5,25", Separator: ","}, expected: "4,3,15,4,5"},
    {name: "Vernam Cipher Encode", input: "DCODE", args: {"One-time key": "KEYWO"}, expected: "NGMZS"},
    {name: "Vernam Cipher Decode", input: "NGMZS", args: {"One-time key": "KEYWO"}, expected: "DCODE"},
    {name: "Chaocipher Encode", input: "DCODE", args: {"Left alphabet (cipher)": "CHAOBDEFGIJKLMNPQRSTUVWXYZ", "Right alphabet (plain)": "CIPHERABDFGJKLMNOQSTUVWXYZ"}, expected: "GZNDZ"},
    {name: "Chaocipher Decode", input: "GZNDZ", args: {"Left alphabet (cipher)": "CHAOBDEFGIJKLMNPQRSTUVWXYZ", "Right alphabet (plain)": "CIPHERABDFGJKLMNOQSTUVWXYZ"}, expected: "DCODE"},
    {name: "Solitaire Cipher Encode", input: "CRYPTONOMICON", args: {Deck: "1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,A,B"}, expected: "GOINBNFUQPWBG"},
    {name: "Solitaire Cipher Decode", input: "GOINBNFUQPWBG", args: {Deck: "1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,A,B"}, expected: "CRYPTONOMICON"},
    // All eight Quagmire vectors are the worked examples printed on the four dCode
    // pages; Gromark's pair is the page's GROMARK / ALPHABET / 54321 example.
    {name: "Quagmire I Cipher Encode", input: "DCODE", args: {"Plaintext alphabet key": "SECRET", "Indicator key": "CODE", "Anchor letter": "A"}, expected: "ELPGY"},
    {name: "Quagmire I Cipher Decode", input: "QDDIMUBA", args: {"Plaintext alphabet key": "SECRET", "Indicator key": "CODE", "Anchor letter": "A"}, expected: "QUAGMIRE"},
    {name: "Quagmire II Cipher Encode", input: "DCODE", args: {"Ciphertext alphabet key": "SECRET", "Indicator key": "CODE", "Anchor letter": "A"}, expected: "AQVTB"},
    {name: "Quagmire II Cipher Decode", input: "PIDDLZYA", args: {"Ciphertext alphabet key": "SECRET", "Indicator key": "CODE", "Anchor letter": "A"}, expected: "QUAGMIRE"},
    {name: "Quagmire III Cipher Encode", input: "DCODE", args: {"Alphabet key": "SECRET", "Indicator key": "CODE", "Anchor letter": "A"}, expected: "TLQRY"},
    {name: "Quagmire III Cipher Decode", input: "NBDAJXAX", args: {"Alphabet key": "SECRET", "Indicator key": "CODE", "Anchor letter": "A"}, expected: "QUAGMIRE"},
    {name: "Quagmire IV Cipher Encode", input: "DCODE", args: {"Plaintext alphabet key": "SECRET", "Ciphertext alphabet key": "ALPHABET", "Indicator key": "CODE", "Anchor letter": "A"}, expected: "FKUCH"},
    {name: "Quagmire IV Cipher Decode", input: "VEDFQWTL", args: {"Plaintext alphabet key": "SECRET", "Ciphertext alphabet key": "ALPHABET", "Indicator key": "CODE", "Anchor letter": "A"}, expected: "QUAGMIRE"},
    {name: "Gromark Cipher Encode", input: "GROMARK", args: {Keyword: "ALPHABET", Primer: "54321"}, expected: "HONYCAN"},
    {name: "Gromark Cipher Decode", input: "HONYCAN", args: {Keyword: "ALPHABET", Primer: "54321"}, expected: "GROMARK"},
    // The four pairs below are the worked examples on the dCode pages; Bellaso uses
    // the 20-letter Italian alphabet and its 5-alphabet generation key from the page.
    {name: "Alberti Cipher Encode", input: "DCODE", args: {"Disk 1 (large ring)": "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Disk 2 (small ring)": "abcdefghijklmnopqrstuvwxyz", "Initial shift": 1, "Periodic increment": 2, "Period length": 3}, expected: "edpgh"},
    {name: "Alberti Cipher Decode", input: "edpgh", args: {"Disk 1 (large ring)": "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Disk 2 (small ring)": "abcdefghijklmnopqrstuvwxyz", "Initial shift": 1, "Periodic increment": 2, "Period length": 3}, expected: "DCODE"},
    {name: "Bellaso Cipher Encode", input: "DCODE BELLASO", args: {"Cipher key": "GIOVAN", "Alphabet used": "ABCDEFGHILMNOPQRSTVX", "Number of alphabets": 5, "Shift between alphabets": 1, "Generation key": "CHIAVEALFABETICA"}, expected: "QLEQO HNOOPGL"},
    {name: "Bellaso Cipher Decode", input: "QLEQO HNOOPGL", args: {"Cipher key": "GIOVAN", "Alphabet used": "ABCDEFGHILMNOPQRSTVX", "Number of alphabets": 5, "Shift between alphabets": 1, "Generation key": "CHIAVEALFABETICA"}, expected: "DCODE BELLASO"},
    {name: "Rozier Cipher Encode", input: "ROZIER", args: {"Initial key": "DCODE", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}, expected: "QAOJDQ"},
    {name: "Rozier Cipher Decode", input: "QAOJDQ", args: {"Initial key": "DCODE", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}, expected: "ROZIER"},
    {name: "Wolseley Cipher Encode", input: "WOLSELEY", args: {"Key (word)": "SECRET", Remove: "J (replaced by I)"}, expected: "RFIZYIYE"},
    {name: "Wolseley Cipher Decode", input: "RFIZYIYE", args: {"Key (word)": "SECRET", Remove: "J (replaced by I)"}, expected: "WOLSELEY"},
    // New alphabet/variant arguments: German Beaufort is the txt-key form, and the
    // reversed 27-character alphabet proves the alphabet argument is really used.
    {name: "Beaufort Cipher Encode", input: "DCODE", args: {Key: "KEY", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", Variant: "German variant (txt-key)"}, expected: "TYQTA"},
    {name: "Beaufort Cipher Decode", input: "TYQTA", args: {Key: "KEY", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", Variant: "German variant (txt-key)"}, expected: "DCODE"},
    {name: "Beaufort Cipher Encode", input: "DCODE", args: {Key: "KEY", Alphabet: "ZYXWVUTSRQPONMLKJIHGFEDCBA_", Variant: "Beaufort classic (key-txt)"}, expected: "FAIFZ"},
    {name: "Variant Beaufort Cipher Encode", input: "DCODE", args: {Key: "KEY", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", Variant: "Vigenere classic (txt+key)"}, expected: "NGMNI"},
    {name: "Gronsfeld Cipher Encode", input: "DCODE", args: {"Numeric key": "1234", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ_"}, expected: "EERHF"},
    {name: "Trithemius Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Initial shift": 0, "Evolution of the Shift": "Descending ↘ (0,-1,-2,-3,…)"}, expected: "DBMAA"},
    {name: "Trithemius Cipher Encode", input: "DCODE", args: {Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Initial shift": 2, "Evolution of the Shift": "Ascending ↗ (0,1,2,3,…)"}, expected: "FFSIK"},
    {name: "Progressive Caesar Cipher Encode", input: "AB CD", args: {"Increment (ratio N)": 1, "Initial shift": 3, Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Start at 0": "No", Step: "Each word (/w)", "Step length (N)": 1}, expected: "DE GH"},
    {name: "Progressive Caesar Cipher Encode", input: "ABCD", args: {"Increment (ratio N)": 1, "Initial shift": 3, Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Start at 0": "Yes", Step: "Every N characters (/n)", "Step length (N)": 2}, expected: "ABDE"},
    {name: "Multiplicative Cipher Encode", input: "DCODE", args: {Key: 2, Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ_"}, expected: "GEBGI"},
    {name: "Solitaire Cipher Encode", input: "DCODE", args: {"Card codes": "1,2,3,4,5", Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Card codes are": "the generated keystream (sequence of cards as numbers from 1 to 52)"}, expected: "EERHJ"}
];
