/* English word evidence (shared runtime) ----------------------------------------
 * Decoders that must choose between unspaced readings need more than letter pairs:
 * "KRAMPUSSAYSRELAX" and a scramble can have the same vowel ratio. This compact
 * common-word lexicon lets a decoder count the words a reading actually hides. It is
 * the same vocabulary Magic uses for its dictionary evidence, copied here because
 * worker operation bodies cannot import from the host page. Keep the two in step when
 * adding an everyday word. Embedded into the worker module by dev/dcode/payload.mjs.
 */

const CF_ENGLISH_WORDS = new Set((
    "able about above access account across act add address admin administrator after again against age  " +
    "ago agree air alert all allow allowed almost alone along already also although always among amount  " +
    "and another answer any anyone anything appear apply are area argue army around arrive art article  " +
    "ask attack away baby back bad bag ball bank bar base bat battle beat beautiful become bed been  " +
    "before begin behind being believe below beside best better between beyond bill bird bit black blood  " +
    "blue board boat body book born both bottom box boy break bridge bring brother brown buffer build  " +
    "burn business but buy call camera can capital car card care carry case castle cat catch cause cell  " +
    "center century certain certificate chair challenge chance change charge checksum child choice  " +
    "choose church cipher ciphertext city civil claim class clear client close cloud clue coach code  " +
    "cold college color column combination come command common company compare compass computer concern  " +
    "condition conference congratulations consider consumer contain continue cookie copper correct cost  " +
    "could country couple course court cover create crime culture cup current customer cut dark data  " +
    "database daughter dawn day days dead deal death debate debug decade decide decision decrypted  " +
    "decryption deep defense degree denied describe design despite detail determine develop did  " +
    "difference different difficult digest dinner direction director discover discuss disease doctor  " +
    "does dog done door down dragon draw dream drink drive drop drug during each eagle early earth east  " +
    "easy eat economic edge education editor effect effort eight either election else employee encrypted  " +
    "encryption end enemy energy enjoy enough enter entire environment especially establish even evening  " +
    "event ever every everyone everything evidence exactly example except experience explain exploit eye  " +
    "face fact factor fail failure fall false family far fast father fear federal feel feeling few field  " +
    "fight figure fill film final finally financial find fine finger finish fire firm first fish five  " +
    "flag floor fly focus follow food pizza burger soda foot footer for forbidden force foreign forget form former forward  " +
    "four fox free friend friends from front full fund future game garden general generation get girl  " +
    "give glass goal gold good goodbye government granted grass great green ground group grow growth  " +
    "guess gun guy had hair half hand hang happen happy hard has hash hat hate have having head header  " +
    "health heap hear heart heat heavy hello help her herself hidden high hill him himself hint his  " +
    "history hit hold home hope horse hospital hot hotel hour house however huge human hundred hunt  " +
    "hunter husband idea identify image imagine impact important improve include incorrect increase  " +
    "indeed individual industry info information insecure inside instead institution interest  " +
    "international interview into investment involve iron issue its itself job join jump jumps just keep  " +
    "kernel key kid kill kind king kitchen knight know knowledge land lands language large last late  " +
    "later laugh law lawyer lazy lead leader leaf learn least leave leaves left leg legal less let  " +
    "letter letters level lie life light like likely line list listen little live local lock locked  " +
    "login logout long look lose loss love low machine magic main maintain major man manage manager many  " +
    "map market material matter may maybe mean measure media medical meet meeting member memory men  " +
    "mention message method middle midnight might million mind minute miss mission model modern moment  " +
    "money month moon more morning most mother mountain mouth move movement movie much music must myself  " +
    "mystery name names nation national natural nature near nearly necessary need network never new news  " +
    "newspaper next nice night node none north not note nothing notice now number occur ocean offer office  " +
    "officer official often old once one only open operation opportunity option order organization other  " +
    "our out outside over overflow owner packet page pain painting paper parent part particular partner  " +
    "party pass passphrase password past patient pattern pay payload peace people perfect perform  " +
    "perhaps period permission person personal phone physical pick picture piece place places plaintext  " +
    "plan plane plant play player please point pointer police policy political poor popular population  " +
    "position possible power practice prepare present president pressure pretty prevent price prince  " +
    "princess private privileges probably problem process produce product program project property  " +
    "protect protocol prove provide public pull purpose push put puzzle quality queen query question  " +
    "quick quickly quite race radio rain raise ran range rat rate rather reach read ready real reality  " +
    "realize really reason receive recent recently recognize record reduce reflect region register  " +
    "relate relationship relax religious remain remember remove report represent require research  " +
    "resource respond response rest result return reveal rich riddle right rise risk river road rock  " +
    "role room root rule run safe salt same sat save say scene school science score script sea sealed  " +
    "search season seat second secret section secure security see seek seem sell send senior sense  " +
    "series serious serve server service session set seven several shake shall share she shield ship  " +
    "shoot short should shoulder show side sign signature significant silver similar simple simply since  " +
    "sing single sister sit site situation six size skill skin sky sleep small smile snow social society  " +
    "socket soldier solve solved some somebody someone something sometimes son song soon sorry sort  " +
    "sound source south space speak special specific speech spell spend sport spring stack staff stage  " +
    "stand standard star start state statement station stay steel step still stock stone stop store  " +
    "storm story strategy street strong structure student study stuff style subject success such  " +
    "suddenly sudo suffer suggest summer sun support sure surface sword system table take talk task tax  " +
    "teach teacher team technology television tell ten tend term terminal test text than thank thanks  " +
    "that the themselves theory there these they thing think third this those though thought thousand  " +
    "thread threat three through throughout throw thus time today together token tomorrow tonight too  " +
    "top total tough toward town trace trade traditional train training travel treasure treat treatment  " +
    "tree trial trip trouble true truth try turn two type under understand unit unlocked until upon use  " +
    "usually value various vault verified verify very victim view violence visible visit voice vote  " +
    "vulnerability wait wake walk wall want war warning was watch water way weapon wear week weight  " +
    "welcome well west whatever when where whether which while white who whole whom whose why wide wife  " +
    "will win wind window wish witch with within without wizard woman wonder word words work worker  " +
    "world worry would write writer wrong yard year yes yesterday yet you young yourself " +
    ""
).split(/\s+/).filter(Boolean));

// The inflections a sentence carries — "says", "jumped", "quickly" — are not separate
// entries in the list, so a word counts when one of its ordinary stems is known.
function cfEnglishKnownWord(word) {
    const w = String(word == null ? "" : word).toLowerCase();
    if (w.length < 3) return false;
    if (CF_ENGLISH_WORDS.has(w)) return true;
    return [
        w.replace(/ies$/, "y"),
        w.replace(/es$/, ""), w.replace(/s$/, ""),
        w.replace(/ed$/, ""), w.replace(/ed$/, "e"),
        w.replace(/ing$/, ""), w.replace(/ing$/, "e"),
        w.replace(/ly$/, ""), w.replace(/er$/, ""), w.replace(/est$/, "")
    ].some(stem => stem.length >= 3 && CF_ENGLISH_WORDS.has(stem));
}

// Points for the known words in a reading. Longer words are stronger evidence, and a
// run of letters is scanned greedily from the longest match so "THERE" is not counted
// as "THE" plus a stray "RE". Small values on purpose: this breaks a close call
// between candidate readings rather than deciding the cipher on its own.
function cfEnglishWordScore(text) {
    let score = 0;
    for (const run of String(text == null ? "" : text).toUpperCase().split(/[^A-Z]+/)) {
        let i = 0;
        while (i < run.length) {
            let hit = 0;
            for (let len = Math.min(10, run.length - i); len >= 3; len--) {
                if (cfEnglishKnownWord(run.slice(i, i + len))) { hit = len; break; }
            }
            if (hit) {
                score += hit >= 5 ? 8 : hit === 4 ? 6 : 4;
                i += hit;
            } else {
                i++;
            }
        }
    }
    return score;
}
