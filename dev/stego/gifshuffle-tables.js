/* Gifshuffle 2.0 Huffman lookup ------------------------------------------------
 * Gifshuffle's huffcode.h is byte-for-byte the same 256-code table that SNOW
 * 20130616 uses (both by Matthew Kwan). The generated worker already carries
 * CF_SNOW_HUFFCODE, so build the Gifshuffle decoder's map from that table rather
 * than duplicating the code strings. Loaded after snow-huffman.js and before
 * runtime.js in RUNTIME_FILES.
 */
var CF_GIFSHUFFLE_HUFFMAP = (function () {
    var map = Object.create(null);
    for (var i = 0; i < 256; i++) map[CF_SNOW_HUFFCODE[i]] = i;
    return map;
})();
