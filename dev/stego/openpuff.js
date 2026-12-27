/* CipherFlow OpenPuff extraction runtime ----------------------------------------
 * Import-free plain script, concatenated into the generated CipherFlowStego worker
 * module after openpuff-crypto.js. It reconstructs the 4.01 and 4.00 carrier rules
 * recovered from the vendor fixtures (see plans/2026-12-22-openpuff-node.md, Step 3,
 * .buffy/work/openpuff-recon/recovered-mp4.md for the MP4/M4A rule,
 * .buffy/work/openpuff-recon/recovered-3gpp.md for the 3GPP rule,
 * .buffy/work/openpuff-recon/recovered-jpeg.md for the JPEG rule,
 * .buffy/work/openpuff-recon/recovered-aiff.md for the AIFF rule,
 * .buffy/work/openpuff-recon/recovered-bmp.md for the Bitmap (BMP/DIB) rule,
 * .buffy/work/openpuff-recon/recovered-flv.md for the FLV rule,
 * .buffy/work/openpuff-recon/recovered-tga.md for the TGA rule,
 * .buffy/work/openpuff-recon/recovered-mp3.md for the MP3 rule,
 * .buffy/work/openpuff-recon/recovered-mpg.md for the MPG I/II rule,
 * .buffy/work/openpuff-recon/recovered-vob.md for the VOB rule (shared with MPG),
 * .buffy/work/openpuff-recon/recovered-au.md for the Next/Sun (Sun/NeXT AU) rule,
 * .buffy/work/openpuff-recon/recovered-pcx.md for the PCX rule,
 * .buffy/work/openpuff-recon/recovered-pdf.md for the PDF rule,
 * .buffy/work/openpuff-recon/recovered-swf.md for the SWF rule, and
 * .buffy/work/openpuff-recon/recovered-wav.md for the WAVE rule):
 *
 *   - PNG, JPEG, MP4/M4A, 3GPP, AIFF, Bitmap, FLV, TGA, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF and WAVE carriers use a shared decoded-carrier
 *     interface: label, kind, selectedCount and forEachSelectedBit(callback). PNG is 8-bit non-interlaced
 *     RGB/RGBA (alpha is ignored); walk rows, pixels, channels R,G,B, select samples
 *     with 8 <= v <= 247 and read v & 1;
 *   - JPEG is pre-validated as a single interleaved baseline Huffman SOF0 stream
 *     (8-bit, 1..4 components, sampling h/v 1..2, grayscale h==v, defined DHT tables,
 *     Ss=0/Se=63, one frame/scan, EOI) and decoded with cfDecodeJpegCoefficients. Walk
 *     MCU-interleaved blocks in scan component order (each component vertical then
 *     horizontal), AC coefficients in zigzag order 1..63 (DC skipped); select
 *     |quantized v| >= 16 and read the raw JPEG amplitude LSB
 *     (abs(v) & 1) ^ (v < 0 ? 1 : 0). S is the selected count and whitening seed;
 *     the trailing S % 13 bits are ignored. Padded edge MCU blocks participate;
 *   - MP4/M4A and 3GPP share a direct bounds-checked ISO BMFF walk. Content
 *     recognition selects 3GPP only for an ftyp box at offset 0 whose major brand
 *     starts 3gp or 3g2; other ISO BMFF inputs use the MP4/M4A path with the same
 *     parser/bit rule. Every recognized leaf box selects 24 bits from bytes 1..3 of
 *     its first FullBox word; then each selected non-last chunk (chunks sorted by
 *     carrier offset) contributes the 8 bits of the one inserted gap byte at
 *     chunk.offset + chunk.size. Sample payload bytes are never selected or copied.
 *     co64, iloc and stz2 are rejected unsupported;
 *   - AIFF is recognized by content as case-insensitive FORM + AIFF; FORM/AIFC is
 *     rejected, not accepted. A direct bounds-checked big-endian IFF parser requires
 *     one 18-byte COMM (channels/frames nonzero, 16-bit PCM) before one SSND whose
 *     size is exactly 8 + channels * frames * 2, ignores the sample-rate, SSND offset
 *     and blockSize values, accepts even optional chunks and trailing bytes, and
 *     rejects odd optional chunks/padding, duplicate/misordered/missing chunks, bad
 *     sizes and non-16-bit/AIFC shapes as structural errors. Walk all SSND samples in
 *     big-endian interleaved file order, share the WAV predicate
 *     popcount(((s & 0x7fff) >>> 3)) in 1..10 and read s & 1; both versions use the
 *     same parser and bit rule;
 *   - Next/Sun (Sun/NeXT AU) is recognized by content as a 4-byte case-insensitive
 *     ".snd" magic (never by filename extension; .au/.snd are picker hints only).
 *     A direct bounds-checked big-endian parser reads u32BE dataOffset (>= 24 and
 *     < fileSize, may be odd), u32BE dataSize (nonzero, even, or 0xffffffff with even
 *     remainder, non-overflowing and <= fileSize), and u32BE encoding 3 (16-bit linear
 *     PCM). sampleRate and channels are read for reporting only (never validated or
 *     used, so there is no unsupported-channels error); annotation bytes before
 *     dataOffset and trailing bytes after the effective data are accepted/ignored.
 *     Walk big-endian signed 16-bit interleaved samples in file order (no channel
 *     split), share the WAV predicate popcount(((s & 0x7fff) >>> 3)) in 1..10 and read
 *     s & 1; both versions use the same parser and bit rule. Structural faults are
 *     specific fatal Next/Sun errors; a valid plain carrier reaches the generic error.
 *     The trailing S % 13 selected bits are ignored;
 *   - PCX is recognized by content only as the ZSoft manufacturer byte 0x0A at offset 0
 *     (never by filename extension; .pcx is a picker hint only). Any 0x0A-prefixed input
 *     routes to the PCX parser so malformed inputs fail with specific fatal PCX errors.
 *     A direct bounds-checked parser validates header version 0..5, encoding 0
 *     (uncompressed) or 1 (RLE), positive inclusive dimensions, exact
 *     BytesPerLine == (width + 1) & ~1, and a 256 MB decoded-byte limit; bitsPerPixel,
 *     header planes, palette, reserved, DPI, PaletteInfo, screen dimensions, filler, EOF
 *     palette and trailing bytes are ignored. It always decodes height * 3 * BytesPerLine
 *     bytes as fixed R/G/B plane rows (runs may cross plane rows inside one image row but
 *     not image-row boundaries; count 0 and overshoot are structural). Selected bits are
 *     active pixels only: if every active pixel has R=G=B the Mono branch selects one
 *     sample per active pixel, otherwise rows top-down, columns left-to-right, channels
 *     interleaved R,G,B. Samples are selected with 8 <= v <= 247 and read v & 1; the
 *     trailing S % 13 bits are ignored. Both versions use the same parser and bit rule.
 *     Add requires nonzero capacity at the Minimum bit selection (>= 128 bits = 16 CARRIER
 *     bytes): 4.01 uses floor(unwh/8)&~0x7f, 4.00 subtracts the 2984-bit reservation
 *     first; version-specific/zero-capacity faults are specific fatal PCX errors;
 *   - PDF is recognized by content only (never by filename extension; .pdf/.PDF are picker
 *     hints only): any input containing ASCII "%PDF-" anywhere, or a headerless indirect-object
 *     header plus endobj/endstream, routes to the PDF parser; strong non-PDF carrier magics
 *     keep the earlier dispatch order and are not reclassified. Header presence and version
 *     are ignored; leading junk, xref, trailer, startxref, %%EOF, filters, DecodeParms,
 *     encryption and object contents are not validated for acceptance. The direct
 *     bounds-checked tokenizer reads file bytes in order; % is a delimiter and comment text is
 *     tokenized, not skipped (a standalone top-level comment obj opens the object state so the
 *     next real obj opening is ignored until endobj), while literal strings, hex strings, names
 *     and stream data are skipped. It selects one EOL byte immediately after top-level keyword
 *     token obj, keyword token endobj, and keyword token endstream only for the end of a
 *     validated stream (CR = 1, LF = 0; CRLF is one collapsed slot; space/tab after a
 *     keyword is not selected). A direct /Length stream skips the declared bytes, allows one
 *     EOL and requires endstream (bad length, overflow or missing endstream are structural);
 *     an indirect /Length reference jumps to endstream and does not select that endstream EOL.
 *     A stream keyword must be followed by LF or CRLF (bare CR is structural); unclosed objects
 *     and object tokens after the final %%EOF are structural; zero selectable positions are a
 *     specific PDF too-small error. Add admission uses capacity at Minimum (divisor 8) >= 128
 *     bits: 4.01 has no reservation, 4.00 reserves 2984 bits first. Both versions use the same
 *     parser and bit rule; the trailing S % 13 selected bits are ignored. See
 *     `.buffy/work/openpuff-recon/recovered-pdf.md`;
 *   - SWF is recognized by content only as an FWS, CWS or ZWS signature at offset 0
 *     (never by filename extension; .swf/.SWF/.Swf are picker hints only). Only
 *     uncompressed FWS is accepted: CWS and ZWS are structural unsupported-format
 *     refusals with no zlib/LZMA body decode. The direct bounds-checked parser requires
 *     the 8-byte header with u32LE fileLength equal to the input length, a bit-packed
 *     stage RECT (5-bit nbits, four signed values, byte padding), u16LE frameRate and
 *     frameCount (ignored), then a short/long tag walk through a required End tag
 *     (code 0); trailing bytes after End are ignored. Unknown tags are opaque. Shape
 *     tags 2/22/32/83 parse a RECT at payload offset 2; DefineSound tag 14 parses its
 *     7-byte header and, for soundFormat 2 MP3, sequential MPEG1/2/2.5 Layer III
 *     protection=1 frames (mono/stereo side-info lengths; CRC or unsupported frames stop
 *     the frame walk). Selected bits are streamed from the input view, MSB-first: stage
 *     RECT padding bits, then tags in file order — shape RECT padding bits, and every
 *     complete DefineSound MP3 main-data byte after skipping the first main-data byte of
 *     each frame except the last frame. The trailing S % 13 selected bits are ignored.
 *     Both versions use the same parser and bit rule. Add admission rejects a
 *     structurally valid SWF whose Minimum-selection capacity is 0 bytes with a specific
 *     too-small error (4.01 has no reservation; 4.00 reserves 2984 bits first). See
 *     `.buffy/work/openpuff-recon/recovered-swf.md`;
 *   - Bitmap is recognized by content as a little-endian BM file header (headerless DIB
 *     is rejected). A direct bounds-checked BMP/DIB parser accepts exactly the recovered
 *     BITMAPCOREHEADER (12), BITMAPINFOHEADER (40), BITMAPV4HEADER (108) and
 *     BITMAPV5HEADER (124) sizes: 24/32-bit (12-byte core 24-bit only), planes 1,
 *     positive bottom-up height, BI_RGB for 24/32-bit and 24-bit BI_BITFIELDS with masks
 *     ignored; palette/16-bit/RLE/top-down/headerless/malformed inputs and 32-bit masked
 *     compression are structural Bitmap errors. The pixel offset must not overlap headers;
 *     rows are 4-byte padded (padding, gap and trailing bytes ignored) and walked in file
 *     row order (bottom-up) with file channels B,G,R and alpha skipped. Eligibility is
 *     8 <= v <= 247 and bit v & 1; the trailing S % 13 bits are ignored. 24-bit all-equal
 *     grayscale takes the Mono branch (decoder reads B only); 32-bit B=G=R=0 Mono has no
 *     eligible bits and is rejected. Both versions use the same parser and bit rule;
 *   - FLV is recognized by content as bytes 0..2 "FLV" (version >= 1, flags and the
 *     dataOffset field ignored, bytes 9..12 PreviousTagSize0 zero, tags from offset 13).
 *     A direct bounds-checked parser requires 11-byte tag headers, 24-bit DataSize,
 *     payload and 4-byte PreviousTagSize == DataSize + 11 to exact EOF; tag type,
 *     timestamp, StreamID, codecs and payload shapes are unrestricted and malformed
 *     truncation/size/previous-size errors are specific fatal FLV errors while valid
 *     plain or small carriers fail generically. Selected bits are all tags' 24-bit
 *     StreamIDs in file order (MSB-first), then unused MP3 reservoir gap bits from MP3
 *     audio tags (type 8, high nibble 0x20): concatenate payloads after the FLV audio
 *     header, parse MPEG1 Layer III frames/side info, merge used intervals
 *     [R*8 - main_data_begin*8, + sum(part2_3_length)), take the complement (zero-length
 *     used intervals still split gaps at their position), keep only gaps wholly inside
 *     one frame and ending at or before the last frame's main-data start, drop a gap
 *     ending on a frame boundary unless the used interval ending at its start belongs to
 *     the frame containing the gap (the leading bit-0 gap is kept), and start any gap
 *     that begins on a frame boundary 8 bits later; read MSB-first. S seeds whitening
 *     and trailing S % 13 bits are ignored; both versions use the same parser and bit
 *     rule;
 *   - TGA is recognized by content only (never by filename extension; .tga/.TGA/.Tga
 *     and .vda/.icb/.vst are picker hints only) as an 18+ byte input whose image type
 *     byte 2 is 2/3/10/11 with a compatible pixel depth byte 16: 24 or 32 for
 *     true-color types 2/10, 8 for grayscale types 3/11. Color-map fields, origins,
 *     descriptor, image ID and body/trailing bytes are not part of the predicate. The
 *     TGA check runs after the strong PNG/JPEG/3GPP/MP4/AIFF/Bitmap/FLV magics and
 *     before the MPG/MP3/Next/Sun/PCX/PDF/SWF/ZIP checks (so an image ID length 0x0A
 *     or embedded MP3/MPG/PDF markers stay TGA). A direct bounds-checked parser reads
 *     the 18-byte little-endian header, starts the body at 18 + image ID length, and
 *     ignores colorMapType/all color-map fields (palette bytes become pixel bytes),
 *     xOrigin/yOrigin and descriptor bits. Only image types 2/3 (uncompressed) and
 *     10/11 (RLE) at depths 24/32 (true-color) or 8 (grayscale) are accepted;
 *     uncompressed bodies need width*height*bytesPerPixel bytes; RLE is a flat pixel
 *     stream (packets 1..128 pixels, may cross scanlines or overshoot the last pixel;
 *     overshoot is validated and ignored, consumed packets stop at width*height pixels,
 *     remaining bytes are trailing). No footer validation: trailing/footer/extension
 *     bytes are preserved and ignored. File and decoded pixel sizes are capped at
 *     256 MB; width or height 0 parses with S=0 and fails Minimum admission. Selected
 *     bits are decoded pixels in file order (descriptor/origin never flip/reorder),
 *     channels B,G,R for 24-bit and B,G,R skipping alpha for 32-bit (no Mono collapse),
 *     one sample per pixel for 8-bit; eligible samples are 8 <= v <= 247 and the bit
 *     is v & 1. S seeds whitening and the trailing S % 13 bits are ignored. Both
 *     versions use the same parser and bit rule. Add admission requires Minimum
 *     capacity (divisor 8) >= 128 bits (16 CARRIER bytes): 4.01 has no reservation,
 *     4.00 requires unwh >= 2984 and reserves 2984 bits first; Auto admits if either
 *     version admits. Structural faults are specific fatal `OpenPuff: Carrier N: TGA
 *     ...` errors; a valid plain carrier reaches the generic error. See
 *     `.buffy/work/openpuff-recon/recovered-tga.md`;
 *   - MP3 is recognized by content: leading ID3v2 tag bytes, an MPEG audio sync with a
 *     nonzero layer, or a bounded leading scan for a complete unprotected Layer III frame.
 *     A direct bounds-checked parser accepts optional leading ID3v2.2/2.3/2.4 tags
 *     (syncsafe size, footer) then sequential MPEG1/2/2.5 Layer III frames with protection
 *     bit 1 (CRC refused structurally), valid bitrate/sample-rate tables and fixed version
 *     and channel side-info layout; leading garbage within a 256-byte sync scan, trailing
 *     tags/bytes and a truncated final frame after a complete frame are ignored, and
 *     inter-frame garbage stops a structurally valid prefix. Side info gives main_data_begin
 *     and part2_3_length sums (MPEG1: 9/5/3/4/2xchannels; MPEG2/2.5: 8/1/2/1xchannels).
 *     Selected bits are the merged main-data gaps before the last frame's main-data start
 *     that lie wholly inside one frame or equal one whole unused frame range, skipping
 *     global bits 0..7 and reading ascending MSB-first. S seeds whitening and trailing
 *     S % 13 bits are ignored; both versions use the same parser and bit rule;
 *   - MPG I/II and VOB are recognized by content as an MPEG-1/MPEG-2 Program Stream:
 *     a leading 00 00 01 start code with a recovered Program Stream block id (pack start BA
 *     and the other accepted block ids, including BF private_stream_2/DVD navigation; raw
 *     MPEG elementary video/audio and transport streams are not recognized). VOB and MPG
 *     are byte-indistinguishable profile/extension presets over this same parser and bit
 *     rule (recovered-vob.md; .vob is a picker hint only), so VOB bytes use the shared MPG
 *     Program Stream path with no separate vob kind. The direct bounds-checked walker
 *     requires pack blocks (MPEG-1 top nibble 0010, 12-byte header; MPEG-2 top bits 01,
 *     14-byte header plus byte13&7 stuffing bytes), fixed 18-byte system headers (header
 *     length field ignored), packet headers with ids BC, BD, BE, BF, C0..EF or FF advanced
 *     by 6+declared 16-bit length without an EOF fit check (final packets may run past EOF),
 *     rejects invalid ids, and stops at B9 program_end_code ignoring trailing bytes. PES
 *     headers, optional fields, payloads, PSM/private/padding/private_stream_2 navigation
 *     blocks and end/trailing bytes are never parsed or selected. Leading/inter-packet/
 *     trailing garbage and bad framing are specific fatal MPG errors; a structurally valid
 *     plain carrier reaches the generic error. Selected bits are in file block order,
 *     MSB-first: MPEG-1 pack (6,0),(8,0),(9,7),(11,0); MPEG-2 pack
 *     (6,2),(8,2),(9,0),(12,1),(12,0),(13,7..3), then every bit (MSB-first) of each pack
 *     stuffing byte; system header (using the preceding pack format) (6,7),(8,0),(10,5)
 *     plus byte 11 bits 7..0 (MPEG-1) or bits 6..0 (MPEG-2). Both versions use the same
 *     parser and bit rule; the existing S % 13 trailing handling applies;
 *   - WAVE is recognized by content as case-insensitive RIFF (bytes 0..3) + WAVE
 *     (bytes 8..11), never by filename extension; a short RIFF prefix (<12 bytes) routes
 *     to the WAV parser for a specific truncated-header error, while RIFF/AVI,
 *     RIFF/WEBP and other forms are not WAVE content. A direct bounds-checked
 *     little-endian parser validates u32LE riffSize bounds (high bit clear, >= 4,
 *     8 + riffSize <= file length) and walks chunks case-insensitively from offset 12 to
 *     the declared end with u32LE sizes and no word padding; fmt must appear once before
 *     one data chunk, unknown chunks are allowed before/between/after, and the walk must
 *     end exactly at the declared end. fmt size is even and >= 14; format tag must be 1
 *     (uncompressed PCM); channels >= 1; blockAlign must equal channels * 2;
 *     sampleRate, byteRate and bitsPerSample are ignored (fmt size 14 has no bits field
 *     and a bits-8 mutation still decodes). Data size must be nonzero; samples are
 *     floor(dataSize / 2) little-endian interleaved 16-bit words in file order, sharing
 *     the WAV predicate popcount(((s & 0x7fff) >>> 3)) in 1..10 and reading s & 1; bytes
 *     after the declared RIFF end are ignored. Both versions use the same parser and bit
 *     rule. Add admission requires Minimum capacity (divisor 8) >= 128 bits (16 CARRIER
 *     bytes): 4.01 has no reservation, 4.00 reserves 2984 bits first and Auto admits if
 *     either version admits. Structural faults are specific fatal WAVE errors; a valid
 *     plain carrier reaches the generic error. The trailing S % 13 selected bits are
 *     ignored. See `.buffy/work/openpuff-recon/recovered-wav.md`;
 *   - SKEIN512-whitened 13-to-6-bit table sharing the custom CRC polynomial
 *     0x02608EDB; data bits on residue 0, decoy bits on residue 1, filler elsewhere;
 *   - 4.01 has no IV prefix and a raw deterministic per-carrier IV; 4.00 reserves
 *     2984 bits and carries a 256-byte encrypted IV at the start of the stream;
 *   - one key chain shared by data and decoy: descramble with Password C and Multi
 *     decrypt with Passwords A and B;
 *   - 10-byte little-endian embedded file header (u16 name length, u32 content
 *     length, u32 custom CRC), content CRC checked before returning a File.
 *
 * The node editor packs its ordered carrier rows into the CFOP envelope with
 * packOpenPuffCarriers in dev/app.js (Step 6); unpackCarriers below is the matching
 * reader. Keep the two headers in sync: "CFOP", u16LE version 1, u16LE carrier count,
 * u32LE reserved 0, then for each carrier u32LE length followed by its bytes.
 */
var CF_OPENPUFF = (function () {
    "use strict";

    var MAX_CARRIERS = 16;
    var MAX_CARRIER_BYTES = 256 * 1024 * 1024;
    var MAX_FILE_BYTES = 256 * 1024 * 1024;
    // Local safety cap for inflated PNG data. A compressed image may declare
    // enormous dimensions; reject it before inflating or allocating pixels.
    var MAX_PIXEL_BYTES = 1024 * 1024 * 1024;
    // JPEG decode caps: match the coefficient decoder's 100 MP / 512 MB limits
    // before it allocates block grids or starts entropy decoding.
    var MAX_JPEG_PIXELS = 100 * 1000 * 1000;
    var MAX_JPEG_COEFF_BYTES = 512 * 1024 * 1024;
    // Bitmap carriers are walked directly without copying pixel rows; reject absurd
    // declared dimensions before any pixel loop. A 256 MB 24-bit BMP has < 90M pixels.
    var MAX_BMP_PIXELS = 100 * 1000 * 1000;
    var BIT_LEVELS = ["Minimum", "Very Low", "Low", "Medium", "High", "Very High", "Maximum"];
    var VERSIONS = ["Auto", "4.01", "4.00"];
    var MODES = ["Auto", "Data only", "Decoy only"];
    var DIVISORS = {"Minimum": 8, "Very Low": 7, "Low": 6, "Medium": 5, "High": 4, "Very High": 3, "Maximum": 2};
    var BASE_KEY = 0x502239C3;
    var CRC_POLY = 0x02608EDB;
    var GENERIC_DETAIL = "no embedded file matched the selected version, mode, passwords, carrier order and bit selection level (or the carriers are damaged).";

    // The 20 six-position CRC-bit rows used to assemble each whitened 6-bit value.
    // Corrected against the 4.01 binary table at VA 0x45a5bc; shared by 4.01 and 4.00.
    var ASSEMBLY = [
        [0, 2, 13, 17, 19, 27], [0, 4, 11, 16, 18, 28], [0, 4, 12, 18, 26, 28], [0, 7, 11, 12, 14, 16],
        [1, 4, 11, 15, 26, 27], [1, 4, 11, 15, 26, 30], [1, 4, 11, 15, 27, 30], [1, 4, 11, 26, 27, 30],
        [1, 12, 16, 18, 26, 31], [2, 3, 10, 12, 27, 31], [2, 8, 10, 12, 27, 31], [2, 13, 16, 17, 27, 30],
        [3, 10, 12, 17, 27, 31], [4, 11, 15, 18, 26, 27], [4, 11, 15, 26, 27, 30], [8, 10, 14, 15, 23, 26],
        [8, 12, 20, 22, 24, 31], [10, 14, 15, 23, 26, 29], [11, 15, 18, 26, 27, 29], [11, 17, 19, 27, 28, 30]
    ];

    // Fixed 16x16 Multi IV constants used only to decrypt the 4.00 carrier IV.
    var FIXED_IVS = hexBytes(
        "cda011e58382e5b284639ec64954ddd7" +
        "2ff48b6658f74b661910f20586510764" +
        "0e81a10719d19e9651c75af3ca724a43" +
        "75d357c7629726b407853ff499f48871" +
        "a78766d767c48774dc851fc2f8a274c4" +
        "98747be0b10049c0ce46a834eed04746" +
        "85e78bd1baa198048fe2101659a32c76" +
        "cd64904694d50a8500564a961af216e2" +
        "a6d1fe45e0d665101842b297e16652e2" +
        "2da3b3643ec34f5269c746819462b575" +
        "d830ee85d021bd24e1443cc473770ad2" +
        "3ac063d1a122589013369df0980607f1" +
        "1c4355f5f6f721d0402709252f71d231" +
        "a5226ac6914766c3e725c62617e17af3" +
        "d7d5c006a921f6147e1464831c15ab32" +
        "c066b823c0f6df62a7c7603788d1ef95"
    );

    function failOpenPuff(detail) {
        throw new Error("OpenPuff: " + detail);
    }

    function failFatal(detail) {
        var err = new Error("OpenPuff: " + detail);
        err.cfOpenpuffFatal = true;
        throw err;
    }

    function hexBytes(hex) {
        var out = new Uint8Array(hex.length / 2);
        for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
        return out;
    }

    function readLE16(bytes, offset) {
        return bytes[offset] | (bytes[offset + 1] << 8);
    }

    function writeLE16(out, offset, value) {
        out[offset] = value & 0xff;
        out[offset + 1] = (value >>> 8) & 0xff;
    }

    function readLE32(bytes, offset) {
        return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
    }

    function writeLE32(out, offset, value) {
        out[offset] = value & 0xff;
        out[offset + 1] = (value >>> 8) & 0xff;
        out[offset + 2] = (value >>> 16) & 0xff;
        out[offset + 3] = (value >>> 24) & 0xff;
    }

    function readBE32(bytes, offset) {
        return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    }

    function readBE16(bytes, offset) {
        return (bytes[offset] << 8) | bytes[offset + 1];
    }

    function toUint8(value, label) {
        if (value instanceof Uint8Array) return value;
        if (value instanceof ArrayBuffer) return new Uint8Array(value);
        if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(value)) {
            return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        }
        if (value && value.buffer instanceof ArrayBuffer) {
            return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength || value.buffer.byteLength);
        }
        failOpenPuff(label + " must be a binary PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP stream.");
    }

    function concatBytes(parts) {
        var total = 0;
        for (var i = 0; i < parts.length; i++) total += parts[i].length;
        var out = new Uint8Array(total);
        var at = 0;
        for (i = 0; i < parts.length; i++) {
            out.set(parts[i], at);
            at += parts[i].length;
        }
        return out;
    }

    /* ------------------------------------------------------- CFOP carrier envelope
     * Keep in sync with packOpenPuffCarriers in dev/app.js (Step 6).
     */
    function packCarriers(carriers) {
        if (!Array.isArray(carriers)) failOpenPuff("carriers must be an ordered array.");
        var count = carriers.length;
        if (count < 1) failOpenPuff("no carriers were supplied.");
        if (count > MAX_CARRIERS) failOpenPuff("too many carriers (" + count + "); the limit is " + MAX_CARRIERS + ".");
        var parts = [];
        var total = 12;
        for (var i = 0; i < count; i++) {
            var bytes = toUint8(carriers[i], "Carrier " + (i + 1));
            if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff("Carrier " + (i + 1) + " is larger than 256 MB.");
            total += 4 + bytes.length;
            parts.push(bytes);
        }
        var out;
        try {
            out = new Uint8Array(total);
        } catch (err) {
            failOpenPuff("CFOP carrier envelope is too large to build.");
        }
        out[0] = 0x43;
        out[1] = 0x46;
        out[2] = 0x4f;
        out[3] = 0x50;
        writeLE16(out, 4, 1);
        writeLE16(out, 6, count);
        writeLE32(out, 8, 0);
        var at = 12;
        for (i = 0; i < count; i++) {
            writeLE32(out, at, parts[i].length);
            at += 4;
            out.set(parts[i], at);
            at += parts[i].length;
        }
        return out;
    }

    function unpackCarriers(input) {
        var bytes = toUint8(input, "CFOP carrier envelope");
        if (bytes.length < 12) failOpenPuff("CFOP carrier envelope is truncated (missing 12-byte header).");
        if (bytes[0] !== 0x43 || bytes[1] !== 0x46 || bytes[2] !== 0x4f || bytes[3] !== 0x50) {
            failOpenPuff("CFOP carrier envelope has bad magic.");
        }
        var version = readLE16(bytes, 4);
        if (version !== 1) failOpenPuff("unsupported CFOP carrier envelope version " + version + ".");
        var count = readLE16(bytes, 6);
        if (count < 1 || count > MAX_CARRIERS) {
            failOpenPuff("CFOP carrier envelope has invalid carrier count " + count + " (must be 1-" + MAX_CARRIERS + ").");
        }
        if (readLE32(bytes, 8) !== 0) failOpenPuff("CFOP carrier envelope reserved field is not zero.");
        var carriers = [];
        var at = 12;
        for (var i = 0; i < count; i++) {
            if (at + 4 > bytes.length) {
                failOpenPuff("CFOP carrier envelope is truncated at carrier " + (i + 1) + " length.");
            }
            var length = readLE32(bytes, at);
            at += 4;
            if (length > MAX_CARRIER_BYTES) {
                failOpenPuff("CFOP carrier envelope carrier " + (i + 1) + " is larger than 256 MB.");
            }
            if (at + length > bytes.length) {
                failOpenPuff("CFOP carrier envelope is truncated in carrier " + (i + 1) + " data.");
            }
            carriers.push(bytes.subarray(at, at + length));
            at += length;
        }
        if (at !== bytes.length) {
            failOpenPuff("CFOP carrier envelope has " + (bytes.length - at) + " trailing bytes.");
        }
        return carriers;
    }

    /* --------------------------------------------------------- argument validation
     * Passwords are passed to the WASM bridge as validated ASCII strings; its C
     * glue copies each one into a 32-byte zero-filled buffer, which is OpenPuff's
     * exact zero-padded password representation. No hide-time Hamming check here.
     */
    function checkPassword(value, label, required) {
        var text = value == null ? "" : value;
        if (typeof text !== "string") failOpenPuff("Password " + label + " must be a string.");
        if (text === "") {
            if (required) failOpenPuff("Password " + label + " is required.");
            return "";
        }
        if (text.length < 8 || text.length > 32) {
            failOpenPuff("Password " + label + " must be 8 to 32 characters long.");
        }
        for (var i = 0; i < text.length; i++) {
            var code = text.charCodeAt(i);
            if (code === 0) failOpenPuff("Password " + label + " must not contain a NUL character.");
            if (code < 0x20 || code > 0x7e) {
                failOpenPuff("Password " + label + " must use printable ASCII characters (0x20-0x7E) only.");
            }
        }
        return text;
    }

    function validateOptions(options) {
        var opts = options && typeof options === "object" ? options : {};
        var pwdA = checkPassword(opts.passwordA, "A", true);
        var pwdB = checkPassword(opts.passwordB, "B", false);
        var pwdC = checkPassword(opts.passwordC, "C", false);
        var bitLevel = opts.bitLevel == null ? "Medium" : opts.bitLevel;
        if (typeof bitLevel !== "string" || BIT_LEVELS.indexOf(bitLevel) < 0) {
            failOpenPuff("invalid bit selection \"" + String(bitLevel) + "\"; use one of: " + BIT_LEVELS.join(", ") + ".");
        }
        var version = opts.version == null ? "Auto" : opts.version;
        if (typeof version !== "string" || VERSIONS.indexOf(version) < 0) {
            failOpenPuff("invalid version \"" + String(version) + "\"; use one of: " + VERSIONS.join(", ") + ".");
        }
        var mode = opts.mode == null ? "Auto" : opts.mode;
        if (typeof mode !== "string" || MODES.indexOf(mode) < 0) {
            failOpenPuff("invalid mode \"" + String(mode) + "\"; use one of: " + MODES.join(", ") + ".");
        }
        return {
            pwdA: pwdA,
            pwdB: pwdB || pwdA,
            pwdC: pwdC || pwdA,
            bitLevel: bitLevel,
            version: version,
            mode: mode
        };
    }

    function chooseResults(dataFile, decoyFile, mode) {
        var selected = mode == null ? "Auto" : mode;
        if (typeof selected !== "string" || MODES.indexOf(selected) < 0) {
            failOpenPuff("invalid mode \"" + String(selected) + "\".");
        }
        if (selected === "Data only") return dataFile ? [dataFile] : null;
        if (selected === "Decoy only") return decoyFile ? [decoyFile] : null;
        if (dataFile && decoyFile) return [dataFile, decoyFile];
        if (dataFile) return [dataFile];
        if (decoyFile) return [decoyFile];
        return null;
    }

    /* ------------------------------------------------------------ PNG carrier decode
     * Parse chunks directly and inflate IDAT; no canvas or pngjs conversion.
     */
    function failPng(label, detail) {
        failFatal(label + ": " + detail);
    }

    function unsupportedPng(label, reason) {
        failPng(label, "unsupported PNG variant (" + reason + "); this extractor supports only 8-bit non-interlaced RGB or RGBA PNG carriers.");
    }

    async function inflateZlibLimited(bytes, maxBytes, label) {
        if (typeof DecompressionStream !== "function") {
            failOpenPuff(label + ": this browser cannot decompress PNG data (DecompressionStream is missing).");
        }
        var reader;
        try {
            reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
        } catch (err) {
            failPng(label, "malformed or truncated PNG (invalid IDAT stream).");
        }
        var chunks = [];
        var total = 0;
        var limitHit = false;
        try {
            for (;;) {
                var part = await reader.read();
                if (part.done) break;
                var chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
                total += chunk.length;
                if (total > maxBytes) {
                    limitHit = true;
                    try { await reader.cancel(); } catch (cancelErr) { /* stream already closed */ }
                    break;
                }
                chunks.push(chunk);
            }
        } catch (err) {
            failPng(label, "malformed or truncated PNG (invalid IDAT stream).");
        }
        if (limitHit) failPng(label, "malformed PNG (image data is larger than the dimensions require).");
        var out = new Uint8Array(total);
        var at = 0;
        for (var i = 0; i < chunks.length; i++) {
            out.set(chunks[i], at);
            at += chunks[i].length;
        }
        return out;
    }

    async function decodePng(bytes, label) {
        if (!CF_STEGO.isPngInput(bytes)) failPng(label, "this input is not a PNG.");
        var pos = 8;
        var ihdr = null;
        var idat = [];
        var sawIend = false;
        var firstChunk = true;
        while (pos < bytes.length) {
            if (pos + 12 > bytes.length) failPng(label, "malformed or truncated PNG (truncated chunk header).");
            var length = readBE32(bytes, pos);
            if (pos + 12 + length > bytes.length) failPng(label, "malformed or truncated PNG (chunk runs past the end).");
            var type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
            var dataStart = pos + 8;
            var dataEnd = dataStart + length;
            if (firstChunk) {
                firstChunk = false;
                if (type !== "IHDR" || length < 13) failPng(label, "malformed PNG (missing IHDR).");
            }
            if (type === "IHDR") {
                if (ihdr) failPng(label, "malformed PNG (duplicate IHDR).");
                if (length !== 13) failPng(label, "malformed PNG (bad IHDR length).");
                var width = readBE32(bytes, dataStart);
                var height = readBE32(bytes, dataStart + 4);
                var bitDepth = bytes[dataStart + 8];
                var colorType = bytes[dataStart + 9];
                var compression = bytes[dataStart + 10];
                var filter = bytes[dataStart + 11];
                var interlace = bytes[dataStart + 12];
                if (width === 0 || height === 0) failPng(label, "malformed PNG (zero image dimension).");
                if (bitDepth !== 8) unsupportedPng(label, bitDepth + "-bit samples");
                if (colorType !== 2 && colorType !== 6) {
                    var kind = colorType === 0 ? "grayscale" : colorType === 3 ? "palette" :
                        colorType === 4 ? "grayscale with alpha" : "colour type " + colorType;
                    unsupportedPng(label, kind);
                }
                if (compression !== 0) unsupportedPng(label, "compression method " + compression);
                if (filter !== 0) unsupportedPng(label, "filter method " + filter);
                if (interlace !== 0) unsupportedPng(label, "interlaced");
                var bpp = colorType === 6 ? 4 : 3;
                var stride = width * bpp;
                var rowSize = stride + 1;
                if (height > Math.floor(MAX_PIXEL_BYTES / rowSize)) {
                    failPng(label, "PNG pixel data exceeds the local 1 GiB decode limit.");
                }
                ihdr = {width: width, height: height, bpp: bpp, stride: stride, rowSize: rowSize};
            } else if (type === "IDAT") {
                if (!ihdr) failPng(label, "malformed PNG (IDAT before IHDR).");
                idat.push(bytes.subarray(dataStart, dataEnd));
            } else if (type === "IEND") {
                sawIend = true;
                break;
            }
            pos = dataEnd + 4;
        }
        if (!ihdr) failPng(label, "malformed or truncated PNG (missing IHDR).");
        if (!sawIend) failPng(label, "malformed or truncated PNG (missing IEND).");
        if (!idat.length) failPng(label, "malformed or truncated PNG (missing IDAT).");
        var expectedRaw = ihdr.height * ihdr.rowSize;
        var raw = await inflateZlibLimited(concatBytes(idat), expectedRaw, label);
        if (raw.length !== expectedRaw) failPng(label, "malformed or truncated PNG (image data has the wrong length).");
        var pixels = new Uint8Array(ihdr.height * ihdr.stride);
        for (var y = 0; y < ihdr.height; y++) {
            var rawRow = y * ihdr.rowSize;
            var ft = raw[rawRow];
            if (ft > 4) failPng(label, "malformed PNG (unknown scanline filter " + ft + ").");
            var src = rawRow + 1;
            var dst = y * ihdr.stride;
            var prev = dst - ihdr.stride;
            for (var x = 0; x < ihdr.stride; x++) {
                var a = x >= ihdr.bpp ? pixels[dst + x - ihdr.bpp] : 0;
                var b = y > 0 ? pixels[prev + x] : 0;
                var c = (y > 0 && x >= ihdr.bpp) ? pixels[prev + x - ihdr.bpp] : 0;
                var predictor;
                switch (ft) {
                    case 0: predictor = 0; break;
                    case 1: predictor = a; break;
                    case 2: predictor = b; break;
                    case 3: predictor = (a + b) >> 1; break;
                    default:
                        var p = a + b - c;
                        var pa = p > a ? p - a : a - p;
                        var pb = p > b ? p - b : b - p;
                        var pc = p > c ? p - c : c - p;
                        predictor = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
                        break;
                }
                pixels[dst + x] = (raw[src + x] + predictor) & 0xff;
            }
        }
        return {width: ihdr.width, height: ihdr.height, bpp: ihdr.bpp, stride: ihdr.stride, pixels: pixels};
    }

    function makePngCarrier(label, png) {
        var pixels = png.pixels;
        var bpp = png.bpp;
        return {
            label: label,
            kind: "png",
            width: png.width,
            height: png.height,
            bpp: bpp,
            stride: png.stride,
            pixels: pixels,
            forEachSelectedBit: function (callback) {
                var count = 0;
                for (var i = 0; i < pixels.length; i += bpp) {
                    for (var ch = 0; ch < 3; ch++) {
                        var v = pixels[i + ch];
                        if (v < 8 || v > 247) continue;
                        if (callback) callback(v & 1);
                        count++;
                    }
                }
                return count;
            }
        };
    }

    function countCarrierBits(carrier) {
        return carrier.forEachSelectedBit(null);
    }

    /* ------------------------------------------------------------ JPEG carrier decode
     * Baseline Huffman JPEG carriers are pre-validated against the recovered marker
     * contract, then decoded to quantized DCT blocks with cfDecodeJpegCoefficients.
     * No canvas, WebCodecs or external decoder is used.
     */
    var JPEG_SOF_NAMES = {
        0xC1: "SOF1 extended sequential",
        0xC2: "SOF2 progressive",
        0xC3: "SOF3 lossless",
        0xC5: "SOF5 differential sequential",
        0xC6: "SOF6 differential progressive",
        0xC7: "SOF7 differential lossless",
        0xC9: "SOF9 arithmetic sequential",
        0xCA: "SOF10 arithmetic progressive",
        0xCB: "SOF11 arithmetic lossless",
        0xCD: "SOF13 differential arithmetic sequential",
        0xCE: "SOF14 differential arithmetic progressive",
        0xCF: "SOF15 differential arithmetic lossless"
    };
    var JPEG_DCT_ZIGZAG = [
        0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
        12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
        35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
        58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63
    ];

    function failJpeg(label, detail) {
        failFatal(label + ": " + detail);
    }

    function isJpegInput(bytes) {
        return !!bytes && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }

    function jpegSegment(bytes, markerOffset, label, name) {
        if (markerOffset + 4 > bytes.length) {
            failJpeg(label, "truncated JPEG " + name + " segment at offset " + markerOffset + ".");
        }
        var length = readBE16(bytes, markerOffset + 2);
        if (length < 2) {
            failJpeg(label, "JPEG " + name + " segment at offset " + markerOffset + " has invalid marker length " + length + ".");
        }
        if (markerOffset + 2 + length > bytes.length) {
            failJpeg(label, "JPEG " + name + " segment at offset " + markerOffset + " extends past the end of the input.");
        }
        return {length: length, end: markerOffset + 2 + length, payloadOffset: markerOffset + 4, payloadLength: length - 2};
    }

    function jpegScanEnd(bytes, start, label) {
        var i = start;
        while (i < bytes.length) {
            if (bytes[i] !== 0xff) { i++; continue; }
            if (i + 1 >= bytes.length) {
                failJpeg(label, "JPEG scan at offset " + start + " ends with a truncated marker prefix.");
            }
            var code = bytes[i + 1];
            if (code === 0x00 || (code >= 0xd0 && code <= 0xd7)) { i += 2; continue; }
            return i;
        }
        failJpeg(label, "JPEG scan at offset " + start + " is truncated before the next marker/EOI.");
    }

    function validateJpegHuffmanCounts(counts, label, offset) {
        var used = 0;
        for (var bits = 1; bits <= 16; bits++) {
            used <<= 1;
            if (counts[bits - 1] > (1 << bits) - used) {
                failJpeg(label, "JPEG DHT table at offset " + offset + " is oversubscribed at code length " + bits + ".");
            }
            used += counts[bits - 1];
        }
    }

    // Recovered marker contract shared by 4.01 and 4.00 (see recovered-jpeg.md).
    function parseJpegCarrier(bytes, label) {
        if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            failJpeg(label, "JPEG is missing its SOI marker (FF D8) at offset 0.");
        }
        var dhtDc = [];
        var dhtAc = [];
        for (var t = 0; t < 16; t++) { dhtDc.push(false); dhtAc.push(false); }
        var frame = null;
        var scan = null;
        var scanComponents = [];
        var dri = null;
        var eoiFound = false;
        var trailingBytes = 0;
        var pos = 2;
        while (pos < bytes.length) {
            if (pos + 2 > bytes.length) {
                failJpeg(label, "JPEG is truncated in a marker at offset " + pos + ".");
            }
            if (bytes[pos] !== 0xff) {
                failJpeg(label, "JPEG expected a marker prefix FF at offset " + pos + ", found 0x" + bytes[pos].toString(16) + ".");
            }
            var markerOffset = pos;
            var code = bytes[pos + 1];
            pos += 2;
            if (code === 0xd8) {
                failJpeg(label, "JPEG has an unexpected SOI marker at offset " + markerOffset + ".");
            }
            if (code === 0xd9) {
                eoiFound = true;
                trailingBytes = bytes.length - pos;
                break;
            }
            if (JPEG_SOF_NAMES[code]) {
                failJpeg(label, "JPEG uses unsupported " + JPEG_SOF_NAMES[code] + " marker FF" + code.toString(16).toUpperCase() + "; only baseline SOF0 is supported.");
            }
            if (code === 0xc0) {
                var sof = jpegSegment(bytes, markerOffset, label, "SOF0");
                if (frame) failJpeg(label, "JPEG has more than one SOF0 frame; only a single frame is supported.");
                var p = sof.payloadOffset;
                if (sof.payloadLength < 6) failJpeg(label, "JPEG SOF0 segment is too short for its frame header.");
                var precision = bytes[p];
                if (precision !== 8) {
                    failJpeg(label, "JPEG SOF0 precision is " + precision + " bits; only 8-bit baseline JPEG is supported.");
                }
                var height = readBE16(bytes, p + 1);
                var width = readBE16(bytes, p + 3);
                if (width === 0 || height === 0) {
                    failJpeg(label, "JPEG SOF0 has invalid dimensions " + width + "x" + height + ".");
                }
                var ncomp = bytes[p + 5];
                if (ncomp < 1 || ncomp > 4) {
                    failJpeg(label, "JPEG SOF0 has " + ncomp + " components; OpenPuff supports 1 to 4.");
                }
                if (sof.payloadLength < 6 + 3 * ncomp) {
                    failJpeg(label, "JPEG SOF0 payload is too short for " + ncomp + " components.");
                }
                var components = [];
                for (var ci = 0; ci < ncomp; ci++) {
                    var base = p + 6 + 3 * ci;
                    var id = bytes[base];
                    var hv = bytes[base + 1];
                    var h = hv >> 4, v = hv & 0x0f;
                    if (h < 1 || h > 2 || v < 1 || v > 2) {
                        failJpeg(label, "JPEG SOF0 component " + id + " has unsupported sampling " + h + "x" + v + "; h and v must be 1 or 2.");
                    }
                    if (ncomp === 1 && h !== v) {
                        failJpeg(label, "JPEG grayscale SOF0 component " + id + " must have equal h/v sampling, got " + h + "x" + v + ".");
                    }
                    for (var di = 0; di < components.length; di++) {
                        if (components[di].id === id) failJpeg(label, "JPEG SOF0 repeats component id " + id + ".");
                    }
                    components.push({id: id, h: h, v: v, quantId: bytes[base + 2]});
                }
                var maxH = 1, maxV = 1;
                for (ci = 0; ci < components.length; ci++) {
                    if (components[ci].h > maxH) maxH = components[ci].h;
                    if (components[ci].v > maxV) maxV = components[ci].v;
                }
                if (width * height > MAX_JPEG_PIXELS) {
                    failJpeg(label, "JPEG dimensions " + width + "x" + height + " exceed the local 100 megapixel decode limit.");
                }
                var mcuCols = Math.ceil(width / (8 * maxH));
                var mcuRows = Math.ceil(height / (8 * maxV));
                var blockCount = 0;
                for (ci = 0; ci < components.length; ci++) {
                    blockCount += (mcuCols * components[ci].h) * (mcuRows * components[ci].v);
                }
                if (blockCount > Math.floor(MAX_JPEG_COEFF_BYTES / 256)) {
                    failJpeg(label, "JPEG coefficient blocks (" + blockCount + ") exceed the local 512 MB decode limit.");
                }
                frame = {width: width, height: height, components: components, maxH: maxH, maxV: maxV};
                pos = sof.end;
                continue;
            }
            if (code === 0xc4) {
                var dht = jpegSegment(bytes, markerOffset, label, "DHT");
                var hoff = dht.payloadOffset;
                var hend = dht.end;
                while (hoff < hend) {
                    if (hend - hoff < 17) failJpeg(label, "JPEG DHT table at offset " + hoff + " is too short for its counts header.");
                    var spec = bytes[hoff];
                    if ((spec & 0xe0) !== 0) {
                        failJpeg(label, "JPEG DHT table spec 0x" + spec.toString(16) + " at offset " + hoff + " has reserved bits set.");
                    }
                    var tableClass = (spec >> 4) & 1;
                    var tableId = spec & 0x0f;
                    var counts = [];
                    var countSum = 0;
                    for (var bi = 0; bi < 16; bi++) {
                        var c = bytes[hoff + 1 + bi];
                        counts.push(c);
                        countSum += c;
                    }
                    if (hend - hoff < 17 + countSum) {
                        failJpeg(label, "JPEG DHT table at offset " + hoff + " is truncated for " + countSum + " symbols.");
                    }
                    validateJpegHuffmanCounts(counts, label, hoff);
                    if (tableClass === 0) dhtDc[tableId] = true; else dhtAc[tableId] = true;
                    hoff += 17 + countSum;
                }
                pos = dht.end;
                continue;
            }
            if (code === 0xdb) {
                var dqt = jpegSegment(bytes, markerOffset, label, "DQT");
                pos = dqt.end;
                continue;
            }
            if (code === 0xdd) {
                var driSeg = jpegSegment(bytes, markerOffset, label, "DRI");
                if (driSeg.length !== 4) {
                    failJpeg(label, "JPEG DRI segment at offset " + markerOffset + " must have length 4, got " + driSeg.length + ".");
                }
                dri = readBE16(bytes, driSeg.payloadOffset);
                pos = driSeg.end;
                continue;
            }
            if (code === 0xda) {
                var sos = jpegSegment(bytes, markerOffset, label, "SOS");
                if (scan) failJpeg(label, "JPEG has multiple SOS scans; only one interleaved baseline scan is supported.");
                if (!frame) failJpeg(label, "JPEG SOS appears before any SOF0 frame.");
                var sp = sos.payloadOffset;
                if (sos.payloadLength < 4) failJpeg(label, "JPEG SOS segment is too short for its scan header.");
                var ns = bytes[sp];
                if (ns < 1 || ns > 4 || ns > frame.components.length) {
                    failJpeg(label, "JPEG SOS declares " + ns + " scan components; expected 1 to " + Math.min(4, frame.components.length) + ".");
                }
                if (sos.payloadLength < 4 + 2 * ns) {
                    failJpeg(label, "JPEG SOS payload is too short for " + ns + " scan components.");
                }
                var ss = bytes[sp + 1 + 2 * ns];
                var se = bytes[sp + 2 + 2 * ns];
                if (ss !== 0 || se !== 0x3f) {
                    failJpeg(label, "JPEG SOS spectral selection Ss=" + ss + " Se=" + se + " is not baseline (expected 0..63).");
                }
                if (ns !== frame.components.length) {
                    failJpeg(label, "JPEG SOS has " + ns + " component(s) for a " + frame.components.length + "-component frame; only a single interleaved scan is supported.");
                }
                var sosComps = [];
                for (var si = 0; si < ns; si++) {
                    var sid = bytes[sp + 1 + 2 * si];
                    var tableSpec = bytes[sp + 2 + 2 * si];
                    var foundComp = null;
                    for (var fi = 0; fi < frame.components.length; fi++) {
                        if (frame.components[fi].id === sid) { foundComp = frame.components[fi]; break; }
                    }
                    if (!foundComp) failJpeg(label, "JPEG SOS references frame component id " + sid + " that is not in SOF0.");
                    for (var si2 = 0; si2 < sosComps.length; si2++) {
                        if (sosComps[si2].id === sid) failJpeg(label, "JPEG SOS repeats component id " + sid + ".");
                    }
                    var dcId = tableSpec >> 4;
                    var acId = tableSpec & 0x0f;
                    if (!dhtDc[dcId] || !dhtAc[acId]) {
                        failJpeg(label, "JPEG SOS component " + sid + " references undefined Huffman table(s) DC=" + dcId + " AC=" + acId + ".");
                    }
                    sosComps.push(foundComp);
                }
                var scanStart = sos.end;
                var scanEnd = jpegScanEnd(bytes, scanStart, label);
                scanComponents = sosComps;
                scan = {start: scanStart, end: scanEnd};
                pos = scanEnd;
                continue;
            }
            if (code === 0xe0) {
                var app0 = jpegSegment(bytes, markerOffset, label, "APP0");
                pos = app0.end;
                continue;
            }
            if ((code >= 0x02 && code <= 0xbf) || (code >= 0xe1 && code <= 0xfe)) {
                var genericName = code >= 0xe1 && code <= 0xef ? "APP" + (code - 0xe0) : (code === 0xfe ? "COM" : "marker FF" + code.toString(16).toUpperCase());
                var genericSeg = jpegSegment(bytes, markerOffset, label, genericName);
                pos = genericSeg.end;
                continue;
            }
            failJpeg(label, "JPEG uses unsupported marker FF" + code.toString(16).toUpperCase() + " at offset " + markerOffset + ".");
        }
        if (!eoiFound) failJpeg(label, "JPEG is missing its EOI marker (FF D9).");
        if (!frame) failJpeg(label, "JPEG is missing its required SOF0 baseline frame marker.");
        if (!scan) failJpeg(label, "JPEG is missing its required SOS scan marker.");
        return {
            width: frame.width,
            height: frame.height,
            components: frame.components,
            maxH: frame.maxH,
            maxV: frame.maxV,
            scanComponents: scanComponents,
            dri: dri,
            trailingBytes: trailingBytes
        };
    }

    function makeJpegCarrier(label, bytes) {
        var structure = parseJpegCarrier(bytes, label);
        var decoded;
        try {
            decoded = cfDecodeJpegCoefficients(bytes);
        } catch (err) {
            failJpeg(label, "JPEG entropy/coefficient decode failed: " + (err && err.message ? err.message : String(err)));
        }
        if (!decoded || !decoded.components || decoded.components.length !== structure.components.length ||
            decoded.width !== structure.width || decoded.height !== structure.height) {
            failJpeg(label, "JPEG coefficient decode did not match the SOF0 frame.");
        }
        var byId = {};
        for (var i = 0; i < decoded.components.length; i++) byId[decoded.components[i].id] = decoded.components[i];
        var ordered = [];
        for (i = 0; i < structure.scanComponents.length; i++) {
            var sc = structure.scanComponents[i];
            var dcomp = byId[sc.id];
            if (!dcomp || dcomp.h !== sc.h || dcomp.v !== sc.v) {
                failJpeg(label, "JPEG coefficient decoder component " + sc.id + " disagrees with SOF0/SOS.");
            }
            ordered.push(dcomp);
        }
        var mcuCols = Math.ceil(decoded.width / (8 * structure.maxH));
        var mcuRows = Math.ceil(decoded.height / (8 * structure.maxV));
        function forEachSelectedBit(callback) {
            var count = 0;
            for (var mr = 0; mr < mcuRows; mr++) {
                for (var mc = 0; mc < mcuCols; mc++) {
                    for (var ci = 0; ci < ordered.length; ci++) {
                        var comp = ordered[ci];
                        for (var v = 0; v < comp.v; v++) {
                            var row = comp.blocks[mr * comp.v + v];
                            for (var h = 0; h < comp.h; h++) {
                                var block = row && row[mc * comp.h + h];
                                if (!block) continue;
                                for (var k = 1; k < 64; k++) {
                                    var val = block[JPEG_DCT_ZIGZAG[k]];
                                    var mag = val < 0 ? -val : val;
                                    if (mag < 16) continue;
                                    var bit = (mag & 1) ^ (val < 0 ? 1 : 0);
                                    if (callback) callback(bit);
                                    count++;
                                }
                            }
                        }
                    }
                }
            }
            return count;
        }
        return {
            label: label,
            kind: "jpeg",
            width: decoded.width,
            height: decoded.height,
            maxH: structure.maxH,
            maxV: structure.maxV,
            mcuColumns: mcuCols,
            mcuRows: mcuRows,
            components: ordered,
            forEachSelectedBit: forEachSelectedBit
        };
    }

    /* ------------------------------------------- MP4/M4A and 3GPP carrier decode
     * Shared direct ISO BMFF walker (no library, canvas or copy of the file).
     * 3GPP and MP4/M4A share the recovered parser/bit contract exactly
     * (recovered-3gpp.md / recovered-mp4.md). Runtime content recognition selects
     * 3GPP for ftyp major brands starting 3gp or 3g2 and MP4/M4A otherwise.
     */
    var MP4_CONTAINERS = ["dinf", "edts", "mdia", "meco", "meta", "mfra", "minf", "moof", "moov", "mvex", "stbl", "tfad", "traf", "trak", "udta"];
    var MP4_LEAVES = ["co64", "cprt", "ctts", "dref", "elst", "hdlr", "hmhd", "iinf", "iloc", "iods", "ipro", "mdhd", "mehd", "mere", "meta", "mfhd", "mfro", "mvhd", "padb", "pdin", "pitm", "sbgp", "sdtp", "sgpd", "sidx", "smhd", "stco", "stdp", "stsc", "stsd", "stsh", "stss", "stsz", "stts", "stz2", "subs", "tfma", "tfra", "trex", "tsel"];
    var MP4_UNSUPPORTED = ["co64", "iloc", "stz2"];
    // Bound parser work/allocation on large carriers; real fixtures are thousands
    // of boxes/chunks, not millions.
    var MAX_ISO_BMFF_BOXES = 4 * 1024 * 1024;
    var MAX_ISO_BMFF_CHUNKS = 4 * 1024 * 1024;

    function failMp4(label, detail) {
        failFatal(label + ": " + detail);
    }

    function failIsoBmff(label, format, detail) {
        failFatal(label + ": " + format + " " + detail);
    }

    function ftypMajorBrand(bytes) {
        if (!bytes || bytes.length < 12) return null;
        if (bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) return null;
        var size = readBE32(bytes, 0);
        var payload = 8;
        if (size === 1) {
            if (bytes.length < 20) return null;
            var high = readBE32(bytes, 8);
            var low = readBE32(bytes, 12);
            if (high === 0 && low < 20) return null;
            payload = 16;
        } else if (size !== 0 && size < 16) {
            return null;
        }
        if (payload + 8 > bytes.length) return null;
        return String.fromCharCode(bytes[payload], bytes[payload + 1], bytes[payload + 2], bytes[payload + 3]);
    }

    function is3gppInput(bytes) {
        var major = ftypMajorBrand(bytes);
        return major !== null && (major.indexOf("3gp") === 0 || major.indexOf("3g2") === 0);
    }

    function isMp4Input(bytes) {
        if (!bytes || bytes.length < 8) return false;
        if (bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) return false;
        if (is3gppInput(bytes)) return false;
        var size = readBE32(bytes, 0);
        if (size === 0) return true;
        if (size === 1) {
            if (bytes.length < 16) return false;
            var high = readBE32(bytes, 8);
            var low = readBE32(bytes, 12);
            return high === 0 && low >= 16;
        }
        return size >= 8;
    }

    function parseIsoBmffRange(bytes, start, end, depth, currentTrack, ctx, label, format) {
        if (depth > 32) failIsoBmff(label, format, "box nesting is deeper than 32 levels.");
        var o = start;
        while (o < end) {
            if (ctx.boxCount >= MAX_ISO_BMFF_BOXES) failIsoBmff(label, format, "has too many boxes.");
            ctx.boxCount++;
            if (end - o < 8) failIsoBmff(label, format, "truncated box header at offset " + o + ".");
            var size = readBE32(bytes, o);
            var type = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
            var hdr = 8;
            if (size === 1) {
                if (end - o < 16) failIsoBmff(label, format, "truncated largesize box at offset " + o + ".");
                var high = readBE32(bytes, o + 8);
                var low = readBE32(bytes, o + 12);
                if (high !== 0) failIsoBmff(label, format, "box \"" + type + "\" size is out of range.");
                size = low;
                hdr = 16;
                if (size < 16) failIsoBmff(label, format, "box \"" + type + "\" has invalid largesize " + size + ".");
            } else if (size === 0) {
                size = end - o;
            } else if (size < 8) {
                failIsoBmff(label, format, "box \"" + type + "\" at offset " + o + " has invalid size " + size + ".");
            }
            if (o + size > end) failIsoBmff(label, format, "box \"" + type + "\" at offset " + o + " extends past its parent.");
            var payload = o + hdr;
            var boxEnd = o + size;
            if (depth === 0 && o === 0) ctx.firstType = type;
            if (depth === 0) {
                if (type === "ftyp") ctx.topFtyp = true;
                else if (type === "moov") ctx.topMoov = true;
                else if (type === "mdat") ctx.topMdat = true;
            }
            if (MP4_UNSUPPORTED.indexOf(type) >= 0) {
                failIsoBmff(label, format, type + " box is not supported by OpenPuff.");
            }
            if (type === "mdat") ctx.mdats.push({start: payload, end: boxEnd});
            if (MP4_LEAVES.indexOf(type) >= 0) {
                if (payload + 4 > boxEnd) failIsoBmff(label, format, type + " box is too short for its fullbox word.");
                ctx.leafOffsets.push(payload);
            }
            if (type === "trak") {
                if (currentTrack) failIsoBmff(label, format, "has a nested trak box.");
                ctx.trackCount++;
                if (ctx.trackCount > 32) failIsoBmff(label, format, "has more than 32 tracks (maximum is 32).");
                var track = {stsc: null, stco: null, stsz: null};
                parseIsoBmffRange(bytes, payload, boxEnd, depth + 1, track, ctx, label, format);
                if (track.stsc && track.stco && track.stsz) ctx.tracks.push(track);
            } else if (MP4_CONTAINERS.indexOf(type) >= 0) {
                var childStart = type === "meta" ? payload + 4 : payload;
                if (childStart > boxEnd) failIsoBmff(label, format, type + " box is too short.");
                parseIsoBmffRange(bytes, childStart, boxEnd, depth + 1, currentTrack, ctx, label, format);
            } else if (type === "stsz" || type === "stco" || type === "stsc") {
                if (!currentTrack) failIsoBmff(label, format, type + " box is outside a trak.");
                if (currentTrack[type]) failIsoBmff(label, format, "trak has duplicate " + type + " boxes.");
                if (type === "stsz") {
                    if (payload + 12 > boxEnd) failIsoBmff(label, format, "stsz box is truncated.");
                    var fixed = readBE32(bytes, payload + 4);
                    var sampleCount = readBE32(bytes, payload + 8);
                    if (!fixed && sampleCount > Math.floor((boxEnd - payload - 12) / 4)) {
                        failIsoBmff(label, format, "stsz box is truncated.");
                    }
                    currentTrack.stsz = {fixedSize: fixed, sampleCount: sampleCount, dataStart: payload + 12};
                } else if (type === "stco") {
                    if (payload + 8 > boxEnd) failIsoBmff(label, format, "stco box is truncated.");
                    var chunkCount = readBE32(bytes, payload + 4);
                    if (chunkCount > Math.floor((boxEnd - payload - 8) / 4)) failIsoBmff(label, format, "stco box is truncated.");
                    currentTrack.stco = {entryCount: chunkCount, dataStart: payload + 8};
                } else {
                    if (payload + 8 > boxEnd) failIsoBmff(label, format, "stsc box is truncated.");
                    var entryCount = readBE32(bytes, payload + 4);
                    if (entryCount > Math.floor((boxEnd - payload - 8) / 12)) failIsoBmff(label, format, "stsc box is truncated.");
                    currentTrack.stsc = {entryCount: entryCount, dataStart: payload + 8};
                }
            }
            o = boxEnd;
        }
    }

    function mp4StscValid(bytes, track) {
        var stsc = track.stsc, stco = track.stco, stsz = track.stsz;
        var n = stsc.entryCount, nChunks = stco.entryCount, nSamples = stsz.sampleCount;
        if (n < 1 || nChunks < 1) return false;
        var prevFirst = 0, prevSpc = 0, sum = 0;
        for (var i = 0; i < n; i++) {
            var base = stsc.dataStart + 12 * i;
            var first = readBE32(bytes, base);
            var spc = readBE32(bytes, base + 4);
            if (i === 0) {
                if (first !== 1) return false;
            } else {
                if (first <= prevFirst) return false;
                var count = first - prevFirst;
                if (prevSpc > 0 && count > Math.floor(9007199254740991 / prevSpc)) return false;
                sum += count * prevSpc;
                if (sum > 9007199254740991) return false;
            }
            if (first > nChunks) return false;
            prevFirst = first;
            prevSpc = spc;
        }
        var lastCount = nChunks - prevFirst + 1;
        if (lastCount < 1) return false;
        if (prevSpc > 0 && lastCount > Math.floor(9007199254740991 / prevSpc)) return false;
        sum += lastCount * prevSpc;
        return sum <= 9007199254740991 && sum === nSamples;
    }

    function mp4FillTrackChunks(bytes, track, chunkOffsets, chunkSizes, cursor, label, format) {
        var stsc = track.stsc, stco = track.stco, stsz = track.stsz;
        var nChunks = stco.entryCount;
        var entryIndex = 0;
        var spc = readBE32(bytes, stsc.dataStart + 4);
        var nextFirst = stsc.entryCount > 1 ? readBE32(bytes, stsc.dataStart + 12) : -1;
        var sampleIndex = 0;
        for (var ci = 0; ci < nChunks; ci++) {
            while (entryIndex + 1 < stsc.entryCount && nextFirst <= ci + 1) {
                entryIndex++;
                spc = readBE32(bytes, stsc.dataStart + 12 * entryIndex + 4);
                nextFirst = entryIndex + 1 < stsc.entryCount ? readBE32(bytes, stsc.dataStart + 12 * (entryIndex + 1)) : -1;
            }
            var size = 0;
            if (stsz.fixedSize) {
                if (spc > 0 && stsz.fixedSize > Math.floor(9007199254740991 / spc)) {
                    failIsoBmff(label, format, "sample size total is out of range.");
                }
                size = stsz.fixedSize * spc;
                sampleIndex += spc;
                if (sampleIndex > stsz.sampleCount) failIsoBmff(label, format, "sample table is shorter than stsc/stco describe.");
            } else {
                if (spc > stsz.sampleCount - sampleIndex) failIsoBmff(label, format, "sample table is shorter than stsc/stco describe.");
                for (var k = 0; k < spc; k++) {
                    size += readBE32(bytes, stsz.dataStart + 4 * sampleIndex);
                    if (size > 9007199254740991) failIsoBmff(label, format, "sample size total is out of range.");
                    sampleIndex++;
                }
            }
            if (size > 0xffffffff) failIsoBmff(label, format, "sample range is out of range.");
            if (cursor >= chunkOffsets.length) failIsoBmff(label, format, "sample table is inconsistent.");
            chunkOffsets[cursor] = readBE32(bytes, stco.dataStart + 4 * ci);
            chunkSizes[cursor] = size;
            cursor++;
        }
        if (sampleIndex !== stsz.sampleCount) failIsoBmff(label, format, "sample table has unassigned samples.");
        return cursor;
    }

    function makeIsoCarrier(label, bytes, leafOffsets, gapPositions, kind) {
        return {
            label: label,
            kind: kind,
            leafOffsets: leafOffsets,
            gapPositions: gapPositions,
            forEachSelectedBit: function (callback) {
                var count = 0;
                for (var i = 0; i < leafOffsets.length; i++) {
                    var p = leafOffsets[i];
                    for (var j = 1; j <= 3; j++) {
                        var v = bytes[p + j];
                        for (var k = 7; k >= 0; k--) {
                            if (callback) callback((v >> k) & 1);
                            count++;
                        }
                    }
                }
                for (var g = 0; g < gapPositions.length; g++) {
                    var gapByte = bytes[gapPositions[g]];
                    for (var bk = 7; bk >= 0; bk--) {
                        if (callback) callback((gapByte >> bk) & 1);
                        count++;
                    }
                }
                return count;
            }
        };
    }

    function parseIsoBmffCarrier(bytes, label, kind) {
        var format = kind === "3gpp" ? "3GPP" : "MP4";
        var ctx = {firstType: "", topFtyp: false, topMoov: false, topMdat: false, trackCount: 0, tracks: [], mdats: [], leafOffsets: [], boxCount: 0};
        parseIsoBmffRange(bytes, 0, bytes.length, 0, null, ctx, label, format);
        if (ctx.firstType !== "ftyp" || !ctx.topFtyp) failIsoBmff(label, format, "does not start with an ftyp box at offset 0.");
        if (!ctx.topMoov) failIsoBmff(label, format, "is missing its required moov box.");
        if (!ctx.topMdat) failIsoBmff(label, format, "is missing its required mdat box.");
        if (!ctx.tracks.length) failIsoBmff(label, format, "has no usable sample table/chunks.");
        var usable = [];
        var totalChunks = 0;
        for (var t = 0; t < ctx.tracks.length; t++) {
            var track = ctx.tracks[t];
            if (!mp4StscValid(bytes, track)) continue;
            usable.push(track);
            totalChunks += track.stco.entryCount;
            if (totalChunks > 0xffffffff) failIsoBmff(label, format, "sample table is too large.");
            if (totalChunks > MAX_ISO_BMFF_CHUNKS) failIsoBmff(label, format, "sample table has too many chunks.");
        }
        if (!usable.length || totalChunks < 1) failIsoBmff(label, format, "has no usable sample table/chunks.");
        var chunkOffsets = new Uint32Array(totalChunks);
        var chunkSizes = new Uint32Array(totalChunks);
        var cursor = 0;
        for (t = 0; t < usable.length; t++) {
            cursor = mp4FillTrackChunks(bytes, usable[t], chunkOffsets, chunkSizes, cursor, label, format);
        }
        if (cursor !== totalChunks) failIsoBmff(label, format, "sample table is inconsistent.");
        for (var c = 0; c < totalChunks; c++) {
            var off = chunkOffsets[c], chunkSize = chunkSizes[c];
            var inside = false;
            for (var m = 0; m < ctx.mdats.length; m++) {
                if (off >= ctx.mdats[m].start && off + chunkSize <= ctx.mdats[m].end) {
                    inside = true;
                    break;
                }
            }
            if (!inside) failIsoBmff(label, format, "sample range is outside mdat.");
        }
        var order = new Uint32Array(totalChunks);
        for (c = 0; c < totalChunks; c++) order[c] = c;
        order.sort(function (a, b) {
            var diff = chunkOffsets[a] - chunkOffsets[b];
            return diff || (a - b);
        });
        var gaps = [];
        for (var k = 0; k + 1 < totalChunks; k++) {
            var ia = order[k], ib = order[k + 1];
            var gapOffset = chunkOffsets[ia], gapChunkSize = chunkSizes[ia];
            if (gapOffset + gapChunkSize + 1 > chunkOffsets[ib]) continue;
            var gapPos = gapOffset + gapChunkSize;
            for (m = 0; m < ctx.mdats.length; m++) {
                if (gapPos >= ctx.mdats[m].start && gapPos < ctx.mdats[m].end) {
                    gaps.push(gapPos);
                    break;
                }
            }
        }
        var leafOffsets = new Uint32Array(ctx.leafOffsets.length);
        for (var l = 0; l < ctx.leafOffsets.length; l++) leafOffsets[l] = ctx.leafOffsets[l];
        var gapPositions = new Uint32Array(gaps.length);
        for (var g = 0; g < gaps.length; g++) gapPositions[g] = gaps[g];
        return makeIsoCarrier(label, bytes, leafOffsets, gapPositions, kind);
    }

    /* ------------------------------------------------------------ AIFF carrier decode
     * Direct big-endian IFF parser and shared sample walker (recovered-aiff.md).
     * No library and no selected-bit array: forEachSelectedBit walks SSND samples
     * directly and is used both for selectedCount and for whitening/reading.
     */
    var MAX_AIFF_SAMPLES = 128 * 1024 * 1024;

    function failAiff(label, detail) {
        failFatal(label + ": AIFF " + detail);
    }

    function asciiUpper(bytes, offset, length) {
        var out = "";
        for (var i = 0; i < length; i++) {
            var c = bytes[offset + i];
            if (c >= 0x61 && c <= 0x7a) c -= 0x20;
            out += String.fromCharCode(c);
        }
        return out;
    }

    // Exact recovered content recognition: case-insensitive FORM + AIFF.
    function isAiffInput(bytes) {
        return !!bytes && bytes.length >= 12 &&
            asciiUpper(bytes, 0, 4) === "FORM" &&
            asciiUpper(bytes, 8, 4) === "AIFF";
    }

    // Route any FORM-prefixed input to the AIFF parser so truncated, malformed and
    // AIFF-C/FORM-type inputs fail as specific AIFF structural errors, not as generic
    // unknown carriers. isAiffInput is the exact valid FORM+AIFF recognition above.
    function isAiffFamilyInput(bytes) {
        if (isAiffInput(bytes)) return true;
        return !!bytes && bytes.length >= 4 && asciiUpper(bytes, 0, 4) === "FORM";
    }

    function parseAiffCarrier(bytes, label) {
        if (!bytes || bytes.length < 12) {
            failAiff(label, "truncated header (" + (bytes ? bytes.length : 0) + " bytes, need 12).");
        }
        if (asciiUpper(bytes, 0, 4) !== "FORM") {
            failAiff(label, "missing FORM magic at offset 0.");
        }
        var formType = asciiUpper(bytes, 8, 4);
        if (formType === "AIFC") {
            failAiff(label, "AIFF-C (FORM/AIFC) is not supported; only AIFF is accepted.");
        }
        if (formType !== "AIFF") {
            failAiff(label, "FORM type is not AIFF.");
        }
        var formSize = readBE32(bytes, 4);
        if (formSize >= 0x80000000) {
            failAiff(label, "FORM size " + formSize + " has the high bit set.");
        }
        var declaredEnd = formSize + 8;
        if (declaredEnd < 12) {
            failAiff(label, "FORM size " + formSize + " is smaller than the 12-byte header.");
        }
        if (declaredEnd > bytes.length) {
            failAiff(label, "FORM size " + formSize + " exceeds file length " + bytes.length + ".");
        }
        var pos = 12;
        var commSeen = false;
        var ssndSeen = false;
        var channels = 0;
        var sampleFrames = 0;
        var sampleSize = 0;
        var soundStart = -1;
        var soundBytes = 0;
        var sampleCount = 0;
        while (pos < declaredEnd) {
            if (declaredEnd - pos < 8) {
                failAiff(label, "truncated chunk header at offset " + pos + " before FORM end " + declaredEnd + ".");
            }
            var chunkId = asciiUpper(bytes, pos, 4);
            var size = readBE32(bytes, pos + 4);
            if (size >= 0x80000000) {
                failAiff(label, "chunk \"" + chunkId + "\" at offset " + pos + " has high-bit size " + size + ".");
            }
            var payloadStart = pos + 8;
            if (size > declaredEnd - payloadStart) {
                failAiff(label, "chunk \"" + chunkId + "\" at offset " + pos + " with size " + size + " extends past FORM end " + declaredEnd + ".");
            }
            if (chunkId === "COMM") {
                if (commSeen) failAiff(label, "duplicate COMM chunk at offset " + pos + ".");
                if (size !== 18) {
                    failAiff(label, "COMM chunk size " + size + " at offset " + pos + " is not 18.");
                }
                channels = readBE16(bytes, payloadStart);
                sampleFrames = readBE32(bytes, payloadStart + 2);
                sampleSize = readBE16(bytes, payloadStart + 6);
                if (channels === 0) failAiff(label, "COMM channels is 0.");
                if (sampleFrames === 0) failAiff(label, "COMM sampleFrames is 0.");
                if (sampleSize !== 16) {
                    failAiff(label, "COMM sampleSize " + sampleSize + " is not 16-bit PCM.");
                }
                // The 10-byte 80-bit extended sampleRate at payloadStart+8 is ignored.
                commSeen = true;
                pos = payloadStart + size;
            } else if (chunkId === "SSND") {
                if (ssndSeen) failAiff(label, "duplicate SSND chunk at offset " + pos + ".");
                if (!commSeen) failAiff(label, "SSND chunk appears before COMM at offset " + pos + ".");
                if (size < 8) {
                    failAiff(label, "SSND chunk size " + size + " at offset " + pos + " is smaller than 8.");
                }
                var expectedSamples = channels * sampleFrames;
                if (!isFinite(expectedSamples) || expectedSamples > MAX_AIFF_SAMPLES) {
                    failAiff(label, "COMM channels*sampleFrames exceeds the local sample limit.");
                }
                var expectedSoundBytes = expectedSamples * 2;
                if (size - 8 !== expectedSoundBytes) {
                    failAiff(label, "SSND chunk size " + size + " does not match COMM " + channels + "*" + sampleFrames + "*2 + 8 = " + (expectedSoundBytes + 8) + ".");
                }
                // SSND offset (payloadStart) and blockSize (payloadStart+4) are ignored;
                // sound data starts immediately after the 8-byte prefix.
                soundStart = payloadStart + 8;
                soundBytes = expectedSoundBytes;
                sampleCount = expectedSamples;
                ssndSeen = true;
                pos = payloadStart + size;
            } else {
                // OpenPuff skips an unknown chunk payload without consuming an IFF pad
                // byte, so even optional chunks are accepted but conforming odd optional
                // chunks desynchronize the walk. Reject odd sizes as unsupported layout.
                if (size & 1) {
                    failAiff(label, "odd-sized unknown chunk \"" + chunkId + "\" (size " + size + ") with IFF padding is not accepted.");
                }
                pos = payloadStart + size;
            }
        }
        if (pos !== declaredEnd) {
            failAiff(label, "chunk walk ended at " + pos + ", not FORM end " + declaredEnd + ".");
        }
        if (!commSeen) failAiff(label, "missing required COMM chunk.");
        if (!ssndSeen) failAiff(label, "missing required SSND chunk.");
        return {
            channels: channels,
            sampleFrames: sampleFrames,
            sampleSize: sampleSize,
            soundStart: soundStart,
            soundBytes: soundBytes,
            sampleCount: sampleCount
        };
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit. Samples are
    // 16-bit signed big-endian, interleaved in file order; the predicate matches WAV:
    // v = (s & 0x7fff) >>> 3, select s & 1 when popcount(v) is 1..10.
    function aiffForEachSelectedBit(bytes, soundStart, sampleCount, callback) {
        var count = 0;
        var end = soundStart + sampleCount * 2;
        for (var at = soundStart; at < end; at += 2) {
            var sample = (bytes[at] << 8) | bytes[at + 1];
            var v = (sample & 0x7fff) >>> 3;
            var ones = 0;
            var x = v;
            while (x) { x &= x - 1; ones++; }
            if (ones >= 1 && ones <= 10) {
                if (callback) callback(sample & 1);
                count++;
            }
        }
        return count;
    }

    function makeAiffCarrier(label, bytes) {
        var structure = parseAiffCarrier(bytes, label);
        return {
            label: label,
            kind: "aiff",
            channels: structure.channels,
            sampleFrames: structure.sampleFrames,
            sampleSize: structure.sampleSize,
            soundStart: structure.soundStart,
            soundBytes: structure.soundBytes,
            sampleCount: structure.sampleCount,
            forEachSelectedBit: function (callback) {
                return aiffForEachSelectedBit(bytes, structure.soundStart, structure.sampleCount, callback);
            }
        };
    }

    /* ---------------------------------------------------------- Bitmap carrier decode
     * Direct little-endian BMP/DIB parser and streaming selected-bit walker
     * (recovered-bmp.md). No library, canvas or pixel copy: forEachSelectedBit walks
     * the input bytes directly with the shared predicate for counting and reading.
     */
    function failBmp(label, detail) {
        failFatal(label + ": Bitmap " + detail);
    }

    // Content recognition: only a BM file header is recognized; headerless DIB is not.
    // Any BM-prefixed input routes to the Bitmap parser so truncated/malformed BMPs get
    // specific Bitmap structural errors instead of the invalid-carrier message.
    function isBmpInput(bytes) {
        return !!bytes && bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d;
    }

    function parseBmpCarrier(bytes, label) {
        if (!bytes || bytes.length < 14) {
            failBmp(label, "file shorter than 14-byte BM file header (" + (bytes ? bytes.length : 0) + " bytes).");
        }
        if (bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
            failBmp(label, "missing BM signature at offset 0.");
        }
        var declaredFileSize = readLE32(bytes, 2);
        var reserved = readLE32(bytes, 6);
        var pixelOffset = readLE32(bytes, 10);
        if (bytes.length < 18) {
            failBmp(label, "truncated DIB header size at offset 14.");
        }
        var dibSize = readLE32(bytes, 14);
        if (dibSize !== 12 && dibSize !== 40 && dibSize !== 108 && dibSize !== 124) {
            failBmp(label, "unsupported DIB header size " + dibSize + " (accepted: 12, 40, 108, 124).");
        }
        var headerEnd = 14 + dibSize;
        if (bytes.length < headerEnd) {
            failBmp(label, "truncated " + dibSize + "-byte DIB header (" + bytes.length + " < " + headerEnd + ").");
        }
        var width, height, planes, bpp, compression = 0, imageSize = 0;
        if (dibSize === 12) {
            width = readLE16(bytes, 18);
            height = readLE16(bytes, 20);
            planes = readLE16(bytes, 22);
            bpp = readLE16(bytes, 24);
        } else {
            width = readLE32(bytes, 18) | 0;
            height = readLE32(bytes, 22) | 0;
            planes = readLE16(bytes, 26);
            bpp = readLE16(bytes, 28);
            compression = readLE32(bytes, 30);
            imageSize = readLE32(bytes, 34);
        }
        if (!(width > 0)) failBmp(label, "width " + width + " is not positive.");
        if (!(height > 0)) {
            if (dibSize !== 12 && height < 0) {
                failBmp(label, "negative/top-down height " + height + " is not supported.");
            }
            failBmp(label, "height " + height + " is not positive.");
        }
        if (planes !== 1) failBmp(label, "planes " + planes + " is not 1.");
        if (bpp !== 24 && bpp !== 32) failBmp(label, "bpp " + bpp + " is not 24 or 32.");
        if (dibSize === 12 && bpp !== 24) {
            failBmp(label, "BITMAPCOREHEADER requires 24-bit bpp (got " + bpp + ").");
        }
        if (dibSize !== 12 && compression !== 0 && !(compression === 3 && bpp === 24)) {
            var compressionName = compression === 3 ? "BI_BITFIELDS" :
                compression === 6 ? "BI_ALPHABITFIELDS" : "compression " + compression;
            failBmp(label, "unsupported compression " + compressionName + " for " + bpp +
                "-bit bitmap (accepted: BI_RGB; 24-bit BI_BITFIELDS is walked as BGR with masks ignored).");
        }
        var pixelCount = width * height;
        if (!Number.isSafeInteger(pixelCount) || pixelCount > MAX_BMP_PIXELS) {
            failBmp(label, "bitmap dimensions " + width + "x" + height + " exceed the local pixel limit.");
        }
        var bytesPerPixel = bpp / 8;
        var rowBytes = width * bytesPerPixel;
        var pad = (4 - (rowBytes % 4)) % 4;
        var stride = rowBytes + pad;
        var pixelBytes = stride * height;
        if (!Number.isSafeInteger(rowBytes) || !Number.isSafeInteger(stride) || !Number.isSafeInteger(pixelBytes)) {
            failBmp(label, "bitmap pixel array size overflows local limits.");
        }
        if (pixelOffset < headerEnd) {
            failBmp(label, "pixel offset " + pixelOffset + " overlaps headers (" + pixelOffset + " < " + headerEnd + ").");
        }
        var pixelEnd = pixelOffset + pixelBytes;
        if (!Number.isSafeInteger(pixelEnd) || pixelEnd > bytes.length) {
            failBmp(label, "pixel rows end at " + pixelEnd + ", past file length " + bytes.length + ".");
        }
        // Shared Mono choice: 24-bit all-equal pixels use B only; 32-bit default masks
        // compare raw masked values, true only for B=G=R=0 (alpha ignored).
        var mono = true;
        for (var row = 0; row < height && mono; row++) {
            var rowStart = pixelOffset + row * stride;
            for (var x = 0; x < width; x++) {
                var off = rowStart + x * bytesPerPixel;
                if (bytesPerPixel === 3) {
                    if (bytes[off] !== bytes[off + 1] || bytes[off] !== bytes[off + 2]) {
                        mono = false;
                        break;
                    }
                } else if (bytes[off] !== 0 || bytes[off + 1] !== 0 || bytes[off + 2] !== 0) {
                    mono = false;
                    break;
                }
            }
        }
        return {
            declaredFileSize: declaredFileSize,
            reserved: reserved,
            pixelOffset: pixelOffset,
            dibSize: dibSize,
            headerEnd: headerEnd,
            width: width,
            height: height,
            planes: planes,
            bpp: bpp,
            compression: compression,
            imageSize: imageSize,
            bytesPerPixel: bytesPerPixel,
            rowBytes: rowBytes,
            stride: stride,
            pad: pad,
            pixelEnd: pixelEnd,
            trailingBytes: bytes.length - pixelEnd,
            mono: mono,
            orientation: "bottom-up"
        };
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit. File rows
    // are walked bottom-up in file order, columns left-to-right, file channels B,G,R
    // (alpha skipped); Mono selects only B. Eligible iff 8 <= v <= 247, bit = v & 1.
    function bmpForEachSelectedBit(bytes, structure, callback) {
        var count = 0;
        var channels = structure.mono ? 1 : 3;
        for (var row = 0; row < structure.height; row++) {
            var rowStart = structure.pixelOffset + row * structure.stride;
            for (var x = 0; x < structure.width; x++) {
                var off = rowStart + x * structure.bytesPerPixel;
                for (var ch = 0; ch < channels; ch++) {
                    var v = bytes[off + ch];
                    if (v < 8 || v > 247) continue;
                    if (callback) callback(v & 1);
                    count++;
                }
            }
        }
        return count;
    }

    function makeBmpCarrier(label, bytes) {
        var structure = parseBmpCarrier(bytes, label);
        return {
            label: label,
            kind: "bmp",
            width: structure.width,
            height: structure.height,
            bpp: structure.bpp,
            dibSize: structure.dibSize,
            compression: structure.compression,
            pixelOffset: structure.pixelOffset,
            stride: structure.stride,
            pad: structure.pad,
            mono: structure.mono,
            orientation: structure.orientation,
            forEachSelectedBit: function (callback) {
                return bmpForEachSelectedBit(bytes, structure, callback);
            }
        };
    }

    /* --------------------------------------------------------- Next/Sun carrier decode
     * Direct big-endian Sun/NeXT AU parser and streaming selected-bit walker
     * (recovered-au.md). No library, audio decoder or selected-bit array: one shared
     * predicate/walker streams selected bits directly from the input view.
     */
    function failAu(label, detail) {
        failFatal(label + ": Next/Sun " + detail);
    }

    function asciiLower(c) {
        return c >= 0x41 && c <= 0x5a ? c + 0x20 : c;
    }

    // Content recognition: 4-byte case-insensitive ".snd" magic only. Extensions
    // (.au/.snd) are picker hints and are never used. Any .snd-prefixed input routes
    // to the Next/Sun parser so malformed/truncated carriers fail as specific
    // structural errors rather than the generic invalid-carrier message.
    function isAuInput(bytes) {
        return !!bytes && bytes.length >= 4 && bytes[0] === 0x2e &&
            asciiLower(bytes[1]) === 0x73 && asciiLower(bytes[2]) === 0x6e &&
            asciiLower(bytes[3]) === 0x64;
    }

    function parseAuCarrier(bytes, label) {
        if (!bytes || bytes.length < 4) {
            failAu(label, "truncated header (" + (bytes ? bytes.length : 0) + " bytes, need 4-byte .snd magic).");
        }
        if (!isAuInput(bytes)) {
            failAu(label, "missing .snd magic at offset 0.");
        }
        if (bytes.length < 8) failAu(label, "truncated dataOffset word at offset 4.");
        var dataOffset = readBE32(bytes, 4);
        if (dataOffset < 24) {
            failAu(label, "dataOffset " + dataOffset + " is below the 24-byte header size.");
        }
        if (dataOffset >= bytes.length) {
            failAu(label, "dataOffset " + dataOffset + " must be less than file length " + bytes.length + ".");
        }
        if (bytes.length < 12) failAu(label, "truncated dataSize word at offset 8.");
        var declaredDataSize = readBE32(bytes, 8);
        if (declaredDataSize === 0) failAu(label, "dataSize is 0.");
        if (bytes.length < 16) failAu(label, "truncated encoding word at offset 12.");
        var encoding = readBE32(bytes, 12);
        if (encoding !== 3) {
            failAu(label, "unsupported encoding " + encoding + " (only 3 = 16-bit linear PCM is accepted).");
        }
        var dataSize;
        if (declaredDataSize === 0xffffffff) {
            dataSize = bytes.length - dataOffset;
            if (dataSize & 1) {
                failAu(label, "unknown dataSize 0xffffffff leaves an odd byte count " + dataSize + " after dataOffset.");
            }
        } else {
            if (declaredDataSize & 1) failAu(label, "dataSize " + declaredDataSize + " is odd.");
            var declaredEnd = dataOffset + declaredDataSize;
            if (!Number.isSafeInteger(declaredEnd) || declaredEnd < dataOffset ||
                declaredEnd > 0xffffffff || declaredEnd > bytes.length) {
                failAu(label, "dataOffset " + dataOffset + " + dataSize " + declaredDataSize +
                    " exceeds file length " + bytes.length + ".");
            }
            dataSize = declaredDataSize;
        }
        // The vendor parser skips bytes 16..dataOffset-1 completely: sampleRate and
        // channels are never validated or used and annotation bytes are ignored.
        // Trailing bytes after dataOffset+dataSize are ignored as well. Because
        // dataOffset >= 24 and dataOffset < bytes.length, bytes 16..23 always exist.
        var sampleRate = readBE32(bytes, 16);
        var channels = readBE32(bytes, 20);
        var dataEnd = dataOffset + dataSize;
        return {
            dataOffset: dataOffset,
            declaredDataSize: declaredDataSize,
            dataSize: dataSize,
            dataSizeUnknown: declaredDataSize === 0xffffffff,
            encoding: encoding,
            sampleRate: sampleRate,
            channels: channels,
            annotationBytes: dataOffset - 24,
            dataStart: dataOffset,
            dataEnd: dataEnd,
            trailingBytes: bytes.length - dataEnd,
            sampleCount: dataSize / 2
        };
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit. Samples
    // are big-endian signed 16-bit in file order with no channel split:
    // v = (s & 0x7fff) >>> 3; select s & 1 when popcount(v) is 1..10 (same as WAV/AIFF).
    function auForEachSelectedBit(bytes, structure, callback) {
        var count = 0;
        var end = structure.dataStart + structure.dataSize;
        for (var at = structure.dataStart; at < end; at += 2) {
            var sample = (bytes[at] << 8) | bytes[at + 1];
            var v = (sample & 0x7fff) >>> 3;
            var ones = 0;
            var x = v;
            while (x) { x &= x - 1; ones++; }
            if (ones >= 1 && ones <= 10) {
                if (callback) callback(sample & 1);
                count++;
            }
        }
        return count;
    }

    function makeAuCarrier(label, bytes) {
        var structure = parseAuCarrier(bytes, label);
        return {
            label: label,
            kind: "au",
            dataOffset: structure.dataOffset,
            declaredDataSize: structure.declaredDataSize,
            dataSize: structure.dataSize,
            dataSizeUnknown: structure.dataSizeUnknown,
            encoding: structure.encoding,
            sampleRate: structure.sampleRate,
            channels: structure.channels,
            annotationBytes: structure.annotationBytes,
            trailingBytes: structure.trailingBytes,
            sampleCount: structure.sampleCount,
            forEachSelectedBit: function (callback) {
                return auForEachSelectedBit(bytes, structure, callback);
            }
        };
    }

    /* -------------------------------------------------------------- PCX carrier decode
     * Direct bounds-checked ZSoft PCX parser and streaming selected-bit walker
     * (recovered-pcx.md). No image decoder, library, selected-bit array or full decoded
     * image: validation and Mono detection walk one bounded image-row buffer, and
     * counting/extraction re-walk the input view row by row. Both versions share the
     * same parser and bit rule.
     */
    var MAX_PCX_DECODED_BYTES = 256 * 1024 * 1024;
    var MAX_PCX_HEADER_BYTES = 128;

    function failPcx(label, detail) {
        failFatal(label + ": PCX " + detail);
    }

    // Content recognition: ZSoft manufacturer byte 0x0A at offset 0 only. Extensions
    // (.pcx/.PCX) are picker hints and are never used. A 0x0A-prefixed malformed input
    // routes to the PCX parser so it fails with a specific structural error.
    function isPcxInput(bytes) {
        return !!bytes && bytes.length >= 1 && bytes[0] === 0x0a;
    }

    // Walk every decoded image row without retaining the full image. For uncompressed
    // carriers the callback receives a view into the input; for RLE it receives the same
    // reusable bounded row buffer (3 * BytesPerLine bytes). Returns the raw data end
    // offset (trailing bytes after it are ignored) and validates every RLE row.
    function pcxWalkRows(bytes, structure, label, onRow) {
        var height = structure.height;
        var bpl = structure.bytesPerLine;
        var rowBytes = structure.rowBytes;
        var y, out;
        if (structure.encoding === 0) {
            for (y = 0; y < height; y++) {
                var start = structure.dataStart + y * rowBytes;
                onRow(bytes.subarray(start, start + rowBytes), y);
            }
            return structure.dataStart + height * rowBytes;
        }
        var row = new Uint8Array(rowBytes);
        var pos = structure.dataStart;
        var n = bytes.length;
        for (y = 0; y < height; y++) {
            out = 0;
            while (out < rowBytes) {
                if (pos >= n) {
                    failPcx(label, "truncated RLE data in image row " + y + " (decoded " + out + " of " + rowBytes + " bytes).");
                }
                var ctrl = bytes[pos++];
                if (ctrl >= 0xc0) {
                    var count = ctrl & 0x3f;
                    if (count === 0) {
                        failPcx(label, "invalid RLE count 0 (0xC0 token) in image row " + y + ".");
                    }
                    if (pos >= n) {
                        failPcx(label, "truncated RLE run value in image row " + y + ".");
                    }
                    var val = bytes[pos++];
                    if (out + count > rowBytes) {
                        failPcx(label, "RLE run of " + count + " bytes overshoots the " + rowBytes +
                            "-byte image row " + y + " (" + (rowBytes - out) +
                            " bytes remain; runs may not cross image-row boundaries).");
                    }
                    row.fill(val, out, out + count);
                    out += count;
                } else {
                    row[out++] = ctrl;
                }
            }
            onRow(row, y);
        }
        return pos;
    }

    function parsePcxCarrier(bytes, label) {
        var n = bytes.length;
        if (n < MAX_PCX_HEADER_BYTES) {
            failPcx(label, "truncated 128-byte PCX header (" + n + " bytes).");
        }
        if (!isPcxInput(bytes)) {
            failPcx(label, "missing ZSoft manufacturer byte 0x0A at offset 0 (got 0x" +
                (bytes[0] < 16 ? "0" : "") + bytes[0].toString(16) + ").");
        }
        var version = bytes[1];
        if (version > 5) {
            failPcx(label, "unsupported version " + version + " (accepted versions are 0..5).");
        }
        var encoding = bytes[2];
        if (encoding !== 0 && encoding !== 1) {
            failPcx(label, "unsupported encoding " + encoding +
                " (only 0 = uncompressed and 1 = RLE are accepted).");
        }
        var bitsPerPixel = bytes[3];
        var xMin = readLE16(bytes, 4);
        var yMin = readLE16(bytes, 6);
        var xMax = readLE16(bytes, 8);
        var yMax = readLE16(bytes, 10);
        var width = xMax - xMin + 1;
        var height = yMax - yMin + 1;
        if (width <= 0) {
            failPcx(label, "width is " + width + " (XMin=" + xMin + ", XMax=" + xMax + "; width must be > 0).");
        }
        if (height <= 0) {
            failPcx(label, "height is " + height + " (YMin=" + yMin + ", YMax=" + yMax + "; height must be > 0).");
        }
        var bpl = readLE16(bytes, 66);
        var expectedBpl = (width + 1) & ~1;
        if (bpl !== expectedBpl) {
            failPcx(label, "BytesPerLine " + bpl + " does not equal the required even-rounded width " +
                expectedBpl + " (width " + width + ").");
        }
        var rowBytes = 3 * bpl;
        var decodedBytes = height * rowBytes;
        if (!Number.isSafeInteger(decodedBytes) || decodedBytes > MAX_PCX_DECODED_BYTES) {
            failPcx(label, "decoded image size " + decodedBytes + " bytes exceeds limit " +
                MAX_PCX_DECODED_BYTES + ".");
        }
        if (encoding === 0 && n - MAX_PCX_HEADER_BYTES < decodedBytes) {
            failPcx(label, "truncated uncompressed pixel data (" + (n - MAX_PCX_HEADER_BYTES) +
                " bytes available, need " + decodedBytes + ").");
        }
        var structure = {
            label: label,
            version: version,
            encoding: encoding,
            bitsPerPixel: bitsPerPixel,
            planes: bytes[65],
            width: width,
            height: height,
            bytesPerLine: bpl,
            rowBytes: rowBytes,
            dataStart: MAX_PCX_HEADER_BYTES,
            decodedBytes: decodedBytes,
            mono: true
        };
        var dataEnd = pcxWalkRows(bytes, structure, label, function (row) {
            if (!structure.mono) return;
            for (var x = 0; x < width; x++) {
                var r = row[x];
                if (r !== row[bpl + x] || r !== row[2 * bpl + x]) {
                    structure.mono = false;
                    break;
                }
            }
        });
        structure.dataEnd = dataEnd;
        structure.trailingBytes = n - dataEnd;
        return structure;
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit. Only active
    // pixels (x < width) participate; row padding, header, palette, RLE bytes and
    // trailing bytes never select. Mono (every active pixel R=G=B) selects one sample
    // per active pixel from plane 0; normal mode walks pixel-interleaved R,G,B.
    function pcxForEachSelectedBit(bytes, structure, callback) {
        var width = structure.width;
        var bpl = structure.bytesPerLine;
        var mono = structure.mono;
        var count = 0;
        pcxWalkRows(bytes, structure, structure.label, function (row, y) {
            var x, plane, v;
            if (mono) {
                for (x = 0; x < width; x++) {
                    v = row[x];
                    if (v < 8 || v > 247) continue;
                    if (callback) callback(v & 1);
                    count++;
                }
            } else {
                for (x = 0; x < width; x++) {
                    for (plane = 0; plane < 3; plane++) {
                        v = row[plane * bpl + x];
                        if (v < 8 || v > 247) continue;
                        if (callback) callback(v & 1);
                        count++;
                    }
                }
            }
        });
        return count;
    }

    function makePcxCarrier(label, bytes) {
        var structure = parsePcxCarrier(bytes, label);
        return {
            label: label,
            kind: "pcx",
            version: structure.version,
            encoding: structure.encoding,
            bitsPerPixel: structure.bitsPerPixel,
            planes: structure.planes,
            width: structure.width,
            height: structure.height,
            bytesPerLine: structure.bytesPerLine,
            rowBytes: structure.rowBytes,
            decodedBytes: structure.decodedBytes,
            mono: structure.mono,
            trailingBytes: structure.trailingBytes,
            forEachSelectedBit: function (callback) {
                return pcxForEachSelectedBit(bytes, structure, callback);
            }
        };
    }

    // OpenPuff Add checks capacity at the Minimum bit selection (divisor 8): a zero
    // result sets warning flag 0x04 ("at least 16 CARRIER bytes per carrier"), independent
    // of the selected bit level. 4.01 has no reservation; 4.00 reserves 2984 bits first.
    function pcxMinimumCapacityBits(selectedCount, version) {
        var unwh = Math.floor(selectedCount / 13) * 6;
        var div = DIVISORS.Minimum;
        if (version === "4.01") return Math.floor(unwh / div) & ~0x7f;
        if (unwh < 2984) return 0;
        return Math.floor((unwh - 2984) / div) & ~0x7f;
    }

    function checkPcxMinimumCapacity(label, selectedCount, version) {
        if (version === "Auto") {
            if (pcxMinimumCapacityBits(selectedCount, "4.01") > 0 ||
                pcxMinimumCapacityBits(selectedCount, "4.00") > 0) return;
        } else if (pcxMinimumCapacityBits(selectedCount, version) > 0) {
            return;
        }
        failPcx(label, "carrier capacity at Minimum bit selection is 0 bytes (<16 CARRIER bytes per carrier).");
    }

    /* -------------------------------------------------------------- PDF carrier decode
     * Direct bounds-checked PDF syntax tokenizer and streaming selected-bit walker
     * (recovered-pdf.md). No PDF library, renderer, decompressor, full parsed document
     * copy or selected-bit array: the tokenizer scans the input view in file byte order
     * and streams selected EOL bits to the callback. Both versions share the same parser
     * and bit rule.
     */
    var MAX_PDF_OBJECTS = 1000000;
    var MAX_PDF_STREAMS = 100000;
    var MAX_PDF_SELECTED_BITS = 64 * 1024 * 1024;
    var MAX_PDF_TOKENS = 16 * 1024 * 1024;
    var MAX_PDF_NESTING_DEPTH = 1024;
    var MAX_PDF_STRING_BYTES = 64 * 1024 * 1024;
    var MAX_PDF_STREAM_LENGTH = MAX_CARRIER_BYTES;

    function failPdf(label, detail) {
        failFatal(label + ": PDF " + detail);
    }

    function isPdfWhitespaceByte(c) {
        return c === 0x00 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20;
    }

    function isPdfDelimiterByte(c) {
        return c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d ||
            c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25;
    }

    function pdfByteIsAscii(bytes, offset, text) {
        if (offset < 0 || offset + text.length > bytes.length) return false;
        for (var j = 0; j < text.length; j++) {
            if (bytes[offset + j] !== text.charCodeAt(j)) return false;
        }
        return true;
    }

    function pdfContainsAscii(bytes, text, from) {
        var n = bytes.length;
        var len = text.length;
        var pos = from || 0;
        if (len === 0 || n < len) return false;
        var first = text.charCodeAt(0);
        while (pos <= n - len) {
            var idx = bytes.indexOf(first, pos);
            if (idx < 0 || idx > n - len) return false;
            if (pdfByteIsAscii(bytes, idx, text)) return true;
            pos = idx + 1;
        }
        return false;
    }

    // Literal keyword match with a token boundary after it (whitespace, delimiter or EOF).
    function pdfKeywordAt(bytes, offset, text) {
        if (!pdfByteIsAscii(bytes, offset, text)) return false;
        var after = offset + text.length;
        if (after >= bytes.length) return true;
        var c = bytes[after];
        return isPdfWhitespaceByte(c) || isPdfDelimiterByte(c);
    }

    function pdfFindKeywordToken(bytes, text, from) {
        var n = bytes.length;
        var len = text.length;
        var pos = from;
        if (len === 0 || n < len) return -1;
        var first = text.charCodeAt(0);
        while (pos <= n - len) {
            var idx = bytes.indexOf(first, pos);
            if (idx < 0 || idx > n - len) return -1;
            var prevOk = idx === 0 || isPdfWhitespaceByte(bytes[idx - 1]) || isPdfDelimiterByte(bytes[idx - 1]);
            if (prevOk && pdfKeywordAt(bytes, idx, text)) return idx;
            pos = idx + 1;
        }
        return -1;
    }

    // All-digit token -> number clamped above MAX_PDF_STREAM_LENGTH; null for any non-digit.
    function pdfDigitTokenValue(bytes, start, end) {
        if (end <= start) return null;
        var value = 0;
        for (var j = start; j < end; j++) {
            var c = bytes[j];
            if (c < 0x30 || c > 0x39) return null;
            if (value <= MAX_PDF_STREAM_LENGTH) {
                var d = c - 0x30;
                if (value > (MAX_PDF_STREAM_LENGTH - d) / 10) value = MAX_PDF_STREAM_LENGTH + 1;
                else value = value * 10 + d;
            }
        }
        return value;
    }

    // Headerless fallback for content recognition: /\d+\s+\d+\s+obj(?:\r|\n|\s|<)/ without a
    // full-file string copy. Strong carrier magics are excluded by isPdfInput.
    function pdfHasHeaderlessObject(bytes) {
        var n = bytes.length;
        var pos = 0;
        while (pos + 3 < n) {
            var idx = bytes.indexOf(0x6f, pos);
            if (idx < 0 || idx + 3 >= n) return false;
            if (bytes[idx + 1] === 0x62 && bytes[idx + 2] === 0x6a) {
                var after = bytes[idx + 3];
                if (isPdfWhitespaceByte(after) || after === 0x3c) {
                    var q = idx - 1;
                    if (q >= 0 && isPdfWhitespaceByte(bytes[q])) {
                        while (q >= 0 && isPdfWhitespaceByte(bytes[q])) q--;
                        var d2end = q;
                        while (q >= 0 && bytes[q] >= 0x30 && bytes[q] <= 0x39) q--;
                        var d2start = q + 1;
                        if (d2start <= d2end && q >= 0 && isPdfWhitespaceByte(bytes[q])) {
                            while (q >= 0 && isPdfWhitespaceByte(bytes[q])) q--;
                            var d1end = q;
                            while (q >= 0 && bytes[q] >= 0x30 && bytes[q] <= 0x39) q--;
                            if (q + 1 <= d1end) return true;
                        }
                    }
                }
            }
            pos = idx + 1;
        }
        return false;
    }

    // Content recognition: %PDF- anywhere, or headerless indirect-object syntax plus a PDF end
    // marker. Extensions (.pdf/.PDF) are picker hints and never used. Strong non-PDF carrier
    // magics keep the existing dispatch order intact; a matching malformed input routes here.
    function isPdfInput(bytes) {
        if (!bytes || bytes.length === 0) return false;
        var n = bytes.length;
        if (CF_STEGO.isZipInput(bytes)) return false;
        if (isSwfInput(bytes)) return false;
        if (n >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
            bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return false;
        if (n >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return false;
        if (n >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return false;
        if (n >= 4 && asciiUpper(bytes, 0, 4) === "FORM") return false;
        if (n >= 4 && asciiUpper(bytes, 0, 4) === ".SND") return false;
        if (n >= 4 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return false;
        if (n >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return false;
        if (n >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return false;
        if (n >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) return false;
        if (n >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return false;
        if (n >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return false;
        if (n >= 4 && bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 &&
            (bytes[3] === 0xba || bytes[3] === 0xb3)) return false;
        if (bytes[0] === 0x0a) return false;
        if (pdfContainsAscii(bytes, "%PDF-", 0)) return true;
        return pdfHasHeaderlessObject(bytes) &&
            (pdfContainsAscii(bytes, "endobj", 0) || pdfContainsAscii(bytes, "endstream", 0));
    }

    // One shared bounds-checked tokenizer/walker for validation/counting and bit streaming.
    // Returns selectedCount plus bounded object/stream counts; no selected-bit array or
    // parsed-document copy is allocated.
    function pdfScanSelectedBits(bytes, label, callback) {
        var n = bytes.length;
        if (n > MAX_CARRIER_BYTES) {
            failPdf(label, "file size " + n + " exceeds the 256 MB limit.");
        }
        var selectedCount = 0;
        var objectCount = 0;
        var streamCount = 0;
        var tokenCount = 0;
        var openObjects = 0;
        var lastObjOffset = -1;
        var lastEofEnd = -1;
        var trailingToken = null;
        var pdfLength = null;
        var lengthState = 0; // 0 none, 1 expect first number, 2 direct candidate set, 3 expect R
        var expectEndstream = false;
        var i = 0;

        function emitBit(bit) {
            selectedCount++;
            if (selectedCount > MAX_PDF_SELECTED_BITS) {
                failPdf(label, "selected-bit count exceeds local limit " + MAX_PDF_SELECTED_BITS + ".");
            }
            if (callback) callback(bit);
        }

        function emitKeywordEol(after) {
            if (after >= n) return after;
            var c = bytes[after];
            if (c === 0x0d) {
                if (after + 1 < n && bytes[after + 1] === 0x0a) {
                    emitBit(1);
                    return after + 2;
                }
                emitBit(1);
                return after + 1;
            }
            if (c === 0x0a) {
                emitBit(0);
                return after + 1;
            }
            return after;
        }

        function cancelLengthPending() {
            if (lengthState !== 0) lengthState = 0;
        }

        function resetLength() {
            pdfLength = null;
            lengthState = 0;
        }

        while (i < n) {
            var c = bytes[i];
            if (isPdfWhitespaceByte(c)) {
                i++;
                continue;
            }
            if (c === 0x25) { // '%' is a delimiter: vendor tokenizes comment text; %%EOF tracked here
                cancelLengthPending();
                if (i + 5 <= n && bytes[i] === 0x25 && bytes[i + 1] === 0x25 &&
                    bytes[i + 2] === 0x45 && bytes[i + 3] === 0x4f && bytes[i + 4] === 0x46) {
                    lastEofEnd = i + 5;
                    trailingToken = null;
                }
                i++;
                continue;
            }
            if (c === 0x28) { // literal string with nested parentheses and backslash escapes
                cancelLengthPending();
                var strStart = i;
                var depth = 1;
                i++;
                while (i < n && depth > 0) {
                    var b = bytes[i];
                    if (b === 0x5c) {
                        i += 2;
                        if (i - strStart > MAX_PDF_STRING_BYTES) {
                            failPdf(label, "literal string at offset " + strStart +
                                " exceeds local size limit " + MAX_PDF_STRING_BYTES + " bytes.");
                        }
                        continue;
                    }
                    if (b === 0x28) {
                        depth++;
                        if (depth > MAX_PDF_NESTING_DEPTH) {
                            failPdf(label, "literal string nesting depth exceeds local limit " +
                                MAX_PDF_NESTING_DEPTH + " at offset " + i + ".");
                        }
                    } else if (b === 0x29) {
                        depth--;
                    }
                    i++;
                    if (i - strStart > MAX_PDF_STRING_BYTES) {
                        failPdf(label, "literal string at offset " + strStart +
                            " exceeds local size limit " + MAX_PDF_STRING_BYTES + " bytes.");
                    }
                }
                continue;
            }
            if (c === 0x3c) { // << delimiter or hex string
                cancelLengthPending();
                if (i + 1 < n && bytes[i + 1] === 0x3c) {
                    i += 2;
                    continue;
                }
                var hexStart = i;
                i++;
                while (i < n && bytes[i] !== 0x3e) {
                    i++;
                    if (i - hexStart > MAX_PDF_STRING_BYTES) {
                        failPdf(label, "hex string at offset " + hexStart +
                            " exceeds local size limit " + MAX_PDF_STRING_BYTES + " bytes.");
                    }
                }
                if (i < n) i++;
                continue;
            }
            if (c === 0x3e) { // >> delimiter or lone >
                cancelLengthPending();
                if (i + 1 < n && bytes[i + 1] === 0x3e) i += 2; else i++;
                continue;
            }
            if (c === 0x2f) { // name token; track exact /Length for stream handling
                var nameStart = i;
                i++;
                while (i < n && !isPdfWhitespaceByte(bytes[i]) && !isPdfDelimiterByte(bytes[i])) i++;
                if (i - nameStart === 7 && pdfByteIsAscii(bytes, nameStart, "/Length")) {
                    pdfLength = null;
                    lengthState = 1;
                } else {
                    cancelLengthPending();
                }
                continue;
            }
            if (c === 0x29 || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d) {
                cancelLengthPending();
                i++;
                continue;
            }
            // Regular token: keyword, number or other atom split by whitespace/delimiters.
            var start = i;
            while (i < n && !isPdfWhitespaceByte(bytes[i]) && !isPdfDelimiterByte(bytes[i])) i++;
            if (i === start) {
                cancelLengthPending();
                i++;
                continue;
            }
            tokenCount++;
            if (tokenCount > MAX_PDF_TOKENS) {
                failPdf(label, "token count exceeds local limit " + MAX_PDF_TOKENS + ".");
            }
            var tokenEnd = i;
            var numericValue = pdfDigitTokenValue(bytes, start, tokenEnd);
            if (numericValue !== null) {
                if (lengthState === 1) {
                    pdfLength = {kind: "direct", value: numericValue};
                    lengthState = 2;
                } else if (lengthState === 2) {
                    lengthState = 3;
                } else if (lengthState === 3) {
                    lengthState = 0;
                }
                continue;
            }
            if (lengthState === 3 && tokenEnd - start === 1 && bytes[start] === 0x52) {
                pdfLength = {kind: "indirect"};
                lengthState = 0;
            } else if (lengthState !== 0) {
                lengthState = 0;
            }
            if (tokenEnd - start === 3 && pdfByteIsAscii(bytes, start, "obj")) {
                // Only a top-level obj opens an object; keyword-like obj tokens inside an open
                // object (including comment text) are ignored until endobj closes it.
                if (openObjects === 0) {
                    if (lastEofEnd >= 0 && !trailingToken) trailingToken = {token: "obj", offset: start};
                    objectCount++;
                    if (objectCount > MAX_PDF_OBJECTS) {
                        failPdf(label, "object count exceeds local limit " + MAX_PDF_OBJECTS + ".");
                    }
                    openObjects++;
                    lastObjOffset = start;
                    resetLength();
                    i = emitKeywordEol(tokenEnd);
                }
                continue;
            }
            if (tokenEnd - start === 6 && pdfByteIsAscii(bytes, start, "endobj")) {
                if (lastEofEnd >= 0 && !trailingToken) trailingToken = {token: "endobj", offset: start};
                if (openObjects === 0) {
                    failPdf(label, "endobj at offset " + start + " has no open object.");
                }
                openObjects--;
                resetLength();
                i = emitKeywordEol(tokenEnd);
                continue;
            }
            if (tokenEnd - start === 9 && pdfByteIsAscii(bytes, start, "endstream")) {
                if (lastEofEnd >= 0 && !trailingToken) trailingToken = {token: "endstream", offset: start};
                if (expectEndstream) {
                    expectEndstream = false;
                    i = emitKeywordEol(tokenEnd);
                }
                continue;
            }
            if (tokenEnd - start === 6 && pdfByteIsAscii(bytes, start, "stream")) {
                var streamOffset = start;
                var afterStream = tokenEnd;
                var dataStart;
                if (afterStream < n && bytes[afterStream] === 0x0a) {
                    dataStart = afterStream + 1;
                } else if (afterStream + 1 < n && bytes[afterStream] === 0x0d &&
                    bytes[afterStream + 1] === 0x0a) {
                    dataStart = afterStream + 2;
                } else {
                    failPdf(label, "stream keyword at offset " + streamOffset +
                        " must be followed by LF or CRLF (bare CR stream EOL is unsupported).");
                }
                streamCount++;
                if (streamCount > MAX_PDF_STREAMS) {
                    failPdf(label, "stream count exceeds local limit " + MAX_PDF_STREAMS + ".");
                }
                if (!pdfLength) {
                    failPdf(label, "stream at offset " + streamOffset + " is missing /Length.");
                }
                if (pdfLength.kind === "indirect") {
                    var endPos = pdfFindKeywordToken(bytes, "endstream", dataStart);
                    if (endPos < 0) {
                        failPdf(label, "stream at offset " + streamOffset + " is missing endstream.");
                    }
                    i = endPos + 9;
                    if (i + 1 < n && bytes[i] === 0x0d && bytes[i + 1] === 0x0a) i += 2;
                    else if (i < n && (bytes[i] === 0x0d || bytes[i] === 0x0a)) i += 1;
                    resetLength();
                    continue;
                }
                var len = pdfLength.value;
                if (typeof len !== "number" || !isFinite(len) || len < 0 || len > MAX_PDF_STREAM_LENGTH) {
                    failPdf(label, "stream at offset " + streamOffset +
                        " has invalid or over-limit /Length " + len + ".");
                }
                var dataEnd = dataStart + len;
                if (dataEnd > n) {
                    failPdf(label, "stream at offset " + streamOffset + " /Length " + len +
                        " overflows the end of file (" + n + " bytes available; bad or truncated stream).");
                }
                var p = dataEnd;
                if (p + 1 < n && bytes[p] === 0x0d && bytes[p + 1] === 0x0a) p += 2;
                else if (p < n && (bytes[p] === 0x0d || bytes[p] === 0x0a)) p += 1;
                if (!pdfKeywordAt(bytes, p, "endstream")) {
                    failPdf(label, "stream at offset " + streamOffset + " /Length " + len +
                        " does not end at endstream (bad direct /Length or missing endstream).");
                }
                resetLength();
                expectEndstream = true;
                i = p;
                continue;
            }
        }
        if (openObjects > 0) {
            failPdf(label, "indirect object at offset " + lastObjOffset +
                " is not closed by endobj before EOF (unclosed object).");
        }
        if (lastEofEnd >= 0 && trailingToken) {
            failPdf(label, "trailing object token '" + trailingToken.token +
                "' after final %%EOF at offset " + trailingToken.offset + " is unsupported.");
        }
        if (selectedCount === 0) {
            failPdf(label, "has no selectable bit positions (no obj/endobj/endstream line endings; too small / tooSmall).");
        }
        return {selectedCount: selectedCount, objectCount: objectCount, streamCount: streamCount};
    }

    function parsePdfCarrier(bytes, label) {
        return pdfScanSelectedBits(bytes, label, null);
    }

    function makePdfCarrier(label, bytes) {
        var structure = parsePdfCarrier(bytes, label);
        return {
            label: label,
            kind: "pdf",
            objectCount: structure.objectCount,
            streamCount: structure.streamCount,
            forEachSelectedBit: function (callback) {
                if (!callback) return structure.selectedCount;
                return pdfScanSelectedBits(bytes, label, callback).selectedCount;
            }
        };
    }

    // OpenPuff Add checks capacity at the Minimum bit selection (divisor 8): >= 128 bits
    // (16 CARRIER bytes), independent of the selected level. 4.01 has no reservation;
    // 4.00 reserves 2984 bits first. Auto admits if either version admits.
    function pdfMinimumCapacityBits(selectedCount, version) {
        var unwh = Math.floor(selectedCount / 13) * 6;
        var div = DIVISORS.Minimum;
        if (version === "4.01") return Math.floor(unwh / div) & ~0x7f;
        if (unwh < 2984) return 0;
        return Math.floor((unwh - 2984) / div) & ~0x7f;
    }

    function checkPdfMinimumCapacity(label, selectedCount, version) {
        if (version === "Auto") {
            if (pdfMinimumCapacityBits(selectedCount, "4.01") >= 128 ||
                pdfMinimumCapacityBits(selectedCount, "4.00") >= 128) return;
        } else if (pdfMinimumCapacityBits(selectedCount, version) >= 128) {
            return;
        }
        failPdf(label, "carrier capacity at Minimum bit selection is 0 bytes (<16 CARRIER bytes per carrier; too small).");
    }

    /* ------------------------------------------------------------ SWF carrier decode
     * Direct bounds-checked SWF parser and streaming selected-bit walker
     * (recovered-swf.md). No compression, renderer or selected-bit array: selected
     * bits are streamed from the input view during the tag walk. Both versions use
     * the same parser and bit rule; only Minimum-capacity admission differs.
     */
    var SWF_RECT_TAG_CODES = [2, 22, 32, 83];
    var SWF_DEFINE_SOUND_TAG = 14;
    var SWF_END_TAG = 0;
    var SWF_MINIMUM_ADMISSIBLE_BITS = 128;
    var MAX_SWF_TAGS = 4 * 1024 * 1024;
    var MAX_SWF_MP3_FRAMES = 4 * 1024 * 1024;
    var SWF_MPEG1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 192, 224, 256, 320];
    var SWF_MPEG2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

    function failSwf(label, detail) {
        failFatal(label + ": SWF " + detail);
    }

    // Content recognition: exact FWS/CWS/ZWS signature at offset 0 only. Extensions
    // (.swf/.SWF/.Swf) are picker hints and never used. All three signatures route
    // to the SWF parser; CWS/ZWS are then refused structurally before any body parse.
    function isSwfInput(bytes) {
        if (!bytes || bytes.length < 3 || bytes[1] !== 0x57 || bytes[2] !== 0x53) return false;
        var c = bytes[0];
        return c === 0x46 || c === 0x43 || c === 0x5a;
    }

    function swfReadUnsigned(bytes, bitPos, count) {
        var value = 0;
        for (var i = 0; i < count; i++) {
            var pos = bitPos + i;
            var byte = bytes[Math.floor(pos / 8)];
            value = value * 2 + ((byte >>> (7 - (pos % 8))) & 1);
        }
        return value;
    }

    function swfReadRect(bytes, rectOffset, limit, label, where) {
        if (rectOffset >= bytes.length || rectOffset >= limit) {
            failSwf(label, "truncated " + where + " RECT at offset " + rectOffset + ".");
        }
        var bitStart = rectOffset * 8;
        if (bitStart + 5 > bytes.length * 8) {
            failSwf(label, "truncated " + where + " RECT bit width at offset " + rectOffset + ".");
        }
        var nbits = swfReadUnsigned(bytes, bitStart, 5);
        var totalBits = 5 + 4 * nbits;
        var lenBytes = Math.ceil(totalBits / 8);
        if (rectOffset + lenBytes > limit || rectOffset + lenBytes > bytes.length) {
            failSwf(label, "truncated " + where + " RECT (" + lenBytes + " bytes at offset " + rectOffset + ").");
        }
        return {
            offset: rectOffset,
            nbits: nbits,
            totalBits: totalBits,
            lenBytes: lenBytes,
            padStartBit: bitStart + totalBits,
            padBits: lenBytes * 8 - totalBits
        };
    }

    function swfEmitRectPad(bytes, rect, emit) {
        for (var j = 0; j < rect.padBits; j++) {
            var pos = rect.padStartBit + j;
            emit((bytes[Math.floor(pos / 8)] >>> (7 - (pos % 8))) & 1);
        }
    }

    function swfMp3HeaderAt(bytes, pos, dataEnd) {
        if (pos + 4 > dataEnd) return null;
        var b0 = bytes[pos], b1 = bytes[pos + 1], b2 = bytes[pos + 2], b3 = bytes[pos + 3];
        if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
        var version = (b1 >>> 3) & 3;
        var layer = (b1 >>> 1) & 3;
        var protection = b1 & 1;
        if (layer !== 1 || version === 1 || protection !== 1) return null;
        var bitrateIndex = (b2 >>> 4) & 0x0f;
        var rateIndex = (b2 >>> 2) & 3;
        var padding = (b2 >>> 1) & 1;
        var bitrate = version === 3 ? SWF_MPEG1_BITRATES[bitrateIndex] : SWF_MPEG2_BITRATES[bitrateIndex];
        var rate;
        if (version === 3) rate = rateIndex === 0 ? 44100 : rateIndex === 1 ? 48000 : rateIndex === 2 ? 32000 : 0;
        else if (version === 2) rate = rateIndex === 0 ? 22050 : rateIndex === 1 ? 24000 : rateIndex === 2 ? 16000 : 0;
        else rate = rateIndex === 0 ? 11025 : rateIndex === 1 ? 12000 : rateIndex === 2 ? 8000 : 0;
        if (!bitrate || !rate) return null;
        var frameLen = Math.floor((version === 3 ? 144 : 72) * bitrate * 1000 / rate) + padding;
        if (frameLen < 4 || pos + frameLen > dataEnd) return null;
        var mode = (b3 >>> 6) & 3;
        var mono = mode === 3;
        var sideLen = version === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
        if (4 + sideLen > frameLen) return null;
        return {frameLen: frameLen, mainDataStart: pos + 4 + sideLen};
    }

    function swfWalkDefineSoundMp3(bytes, dataStart, dataEnd, label, emit) {
        var pos = dataStart;
        var frameCount = 0;
        var lastFrameStart = -1;
        while (pos + 4 <= dataEnd) {
            var header = swfMp3HeaderAt(bytes, pos, dataEnd);
            if (!header) break;
            if (frameCount >= MAX_SWF_MP3_FRAMES) {
                failSwf(label, "has too many MP3 frames in a DefineSound tag (local limit " + MAX_SWF_MP3_FRAMES + ").");
            }
            frameCount++;
            lastFrameStart = pos;
            pos += header.frameLen;
        }
        if (frameCount >= 2) {
            var emitPos = dataStart;
            while (emitPos < lastFrameStart) {
                var frameHeader = swfMp3HeaderAt(bytes, emitPos, dataEnd);
                if (!frameHeader) break;
                var first = frameHeader.mainDataStart + 1;
                var end = emitPos + frameHeader.frameLen;
                for (var off = first; off < end; off++) {
                    var value = bytes[off];
                    for (var bit = 7; bit >= 0; bit--) emit((value >>> bit) & 1);
                }
                emitPos = end;
            }
        }
        return frameCount;
    }

    function swfWalkSelectedBits(bytes, label, callback) {
        var n = bytes.length;
        if (n === 0) failSwf(label, "file is empty.");
        if (n > MAX_CARRIER_BYTES) failSwf(label, "is larger than 256 MB.");
        if (n < 8) {
            failSwf(label, "truncated header (" + n + " bytes, need 8-byte FWS header).");
        }
        if (!isSwfInput(bytes)) {
            failSwf(label, "missing FWS signature at offset 0.");
        }
        var signature = String.fromCharCode(bytes[0], bytes[1], bytes[2]);
        if (signature === "CWS" || signature === "ZWS") {
            failSwf(label, "compressed " + signature +
                " signature is unsupported; only uncompressed FWS is accepted (no zlib/LZMA body decode).");
        }
        var fileLength = readLE32(bytes, 4);
        if (fileLength !== n) {
            failSwf(label, "declared fileLength " + fileLength + " does not equal actual length " + n + ".");
        }
        if (n < 9) failSwf(label, "truncated body (no RECT/frame fields).");
        var selectedCount = 0;
        function emit(bit) {
            if (callback) callback(bit);
            selectedCount++;
        }
        var stage = swfReadRect(bytes, 8, n, label, "stage");
        var frameOffset = 8 + stage.lenBytes;
        if (frameOffset + 4 > n) {
            failSwf(label, "truncated frame rate/frame count after stage RECT.");
        }
        var cursor = frameOffset + 4;
        swfEmitRectPad(bytes, stage, emit);
        var tagCount = 0;
        var mp3FrameCount = 0;
        var endFound = false;
        while (cursor < n) {
            if (tagCount >= MAX_SWF_TAGS) {
                failSwf(label, "has too many tags (local limit " + MAX_SWF_TAGS + ").");
            }
            if (cursor + 2 > n) failSwf(label, "truncated tag header at offset " + cursor + ".");
            var headerOffset = cursor;
            var tagHeader = readLE16(bytes, cursor);
            cursor += 2;
            var code = tagHeader >>> 6;
            var shortLen = tagHeader & 0x3f;
            var len = shortLen;
            if (shortLen === 0x3f) {
                if (cursor + 4 > n) failSwf(label, "truncated long tag length at offset " + cursor + ".");
                len = readLE32(bytes, cursor);
                cursor += 4;
            }
            var payloadStart = cursor;
            if (len > n - payloadStart) {
                failSwf(label, "tag " + tagCount + " (code " + code + ") payload length " + len +
                    " overruns file at offset " + headerOffset + ".");
            }
            var payloadEnd = payloadStart + len;
            if (SWF_RECT_TAG_CODES.indexOf(code) >= 0) {
                if (len < 2) {
                    failSwf(label, "shape tag " + code + " payload too short for character ID (offset " + headerOffset + ").");
                }
                var shapeRect = swfReadRect(bytes, payloadStart + 2, payloadEnd, label, "shape tag " + code + " payload");
                swfEmitRectPad(bytes, shapeRect, emit);
            } else if (code === SWF_DEFINE_SOUND_TAG) {
                if (len < 7) {
                    failSwf(label, "DefineSound tag payload too short (" + len +
                        " bytes, need 7-byte header) at offset " + headerOffset + ".");
                }
                var flags = bytes[payloadStart + 2];
                var soundFormat = (flags >>> 4) & 0x0f;
                if (soundFormat === 2 && len > 7) {
                    mp3FrameCount += swfWalkDefineSoundMp3(bytes, payloadStart + 7, payloadEnd, label, emit);
                }
            }
            tagCount++;
            cursor = payloadEnd;
            if (code === SWF_END_TAG) {
                endFound = true;
                break;
            }
        }
        if (!endFound) failSwf(label, "tag walk ended without an End tag (code 0).");
        return {
            selectedCount: selectedCount,
            tagCount: tagCount,
            mp3FrameCount: mp3FrameCount,
            signature: signature,
            version: bytes[3],
            fileLength: fileLength
        };
    }

    function parseSwfCarrier(bytes, label) {
        return swfWalkSelectedBits(bytes, label, null);
    }

    function makeSwfCarrier(label, bytes) {
        var structure = parseSwfCarrier(bytes, label);
        return {
            label: label,
            kind: "swf",
            signature: structure.signature,
            version: structure.version,
            fileLength: structure.fileLength,
            tagCount: structure.tagCount,
            mp3FrameCount: structure.mp3FrameCount,
            forEachSelectedBit: function (callback) {
                if (!callback) return structure.selectedCount;
                return swfWalkSelectedBits(bytes, label, callback).selectedCount;
            }
        };
    }

    // OpenPuff Add checks capacity at the Minimum bit selection (divisor 8): a zero
    // result is the too-small warning (<16 CARRIER bytes per carrier), independent of
    // the selected bit level. 4.01 has no reservation; 4.00 reserves 2984 bits first.
    function swfMinimumCapacityBits(selectedCount, version) {
        var unwh = Math.floor(selectedCount / 13) * 6;
        var div = DIVISORS.Minimum;
        if (version === "4.01") return Math.floor(unwh / div) & ~0x7f;
        if (unwh < 2984) return 0;
        return Math.floor((unwh - 2984) / div) & ~0x7f;
    }

    function checkSwfMinimumCapacity(label, selectedCount, version) {
        if (version === "Auto") {
            if (swfMinimumCapacityBits(selectedCount, "4.01") >= SWF_MINIMUM_ADMISSIBLE_BITS ||
                swfMinimumCapacityBits(selectedCount, "4.00") >= SWF_MINIMUM_ADMISSIBLE_BITS) return;
        } else if (swfMinimumCapacityBits(selectedCount, version) >= SWF_MINIMUM_ADMISSIBLE_BITS) {
            return;
        }
        failSwf(label, "carrier capacity at Minimum bit selection is 0 bytes (<16 CARRIER bytes per carrier; too small).");
    }

    /* ------------------------------------------------------------ FLV carrier decode
     * Direct bounds-checked FLV container parser and streaming selected-bit walker
     * (recovered-flv.md). No media/video decoder and no selected-bit array: selected
     * bits are each tag's 24 StreamID bits in file order, followed by the kept unused
     * MP3 reservoir gap bits. MP3 frames are analyzed from the concatenated FLV MP3
     * audio payloads (type 8, high nibble 0x20); zero-length used intervals split raw
     * gaps, only gaps inside one frame and ending at or before the last frame's main-data
     * start are kept, boundary-ending gaps require their ending used interval's owner to
     * match the gap's frame, and gaps starting on a frame boundary skip 8 bits. Both
     * versions use the same parser and bit rule.
     */
    var MAX_FLV_TAGS = 4 * 1024 * 1024;
    var MAX_FLV_MP3_FRAMES = 1024 * 1024;
    var FLV_MP3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 192, 224, 256, 320];
    var FLV_MP3_SAMPLERATES = [44100, 48000, 32000];

    function failFlv(label, detail) {
        failFatal(label + ": FLV " + detail);
    }

    // Content recognition: only the exact FLV signature routes to the FLV parser.
    function isFlvInput(bytes) {
        return !!bytes && bytes.length >= 3 &&
            bytes[0] === 0x46 && bytes[1] === 0x4c && bytes[2] === 0x56;
    }

    function parseFlvCarrier(bytes, label) {
        if (!bytes || bytes.length < 9) {
            failFlv(label, "file shorter than 9-byte FLV header (" + (bytes ? bytes.length : 0) + " bytes).");
        }
        if (!isFlvInput(bytes)) {
            failFlv(label, "missing FLV signature at offset 0.");
        }
        if (bytes[3] < 1) {
            failFlv(label, "version 0 is not supported.");
        }
        if (bytes.length < 13) {
            failFlv(label, "truncated FLV header/PreviousTagSize0 (" + bytes.length + " bytes).");
        }
        var previousTagSize0 = readBE32(bytes, 9);
        if (previousTagSize0 !== 0) {
            failFlv(label, "PreviousTagSize0 at bytes 9..12 must be zero (got " + previousTagSize0 + ").");
        }
        var streamIdStarts = [];
        var mp3ChunkStart = [];
        var mp3ChunkEnd = [];
        var mp3ChunkFile = [];
        var mp3Total = 0;
        var tagCount = 0;
        var off = 13;
        while (off < bytes.length) {
            if (bytes.length - off < 11) {
                failFlv(label, "truncated tag header at offset " + off + ".");
            }
            var type = bytes[off];
            var dataSize = (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
            var payloadStart = off + 11;
            var payloadEnd = payloadStart + dataSize;
            if (payloadEnd > bytes.length) {
                failFlv(label, "tag " + tagCount + " data size " + dataSize + " overruns file.");
            }
            if (bytes.length - payloadEnd < 4) {
                failFlv(label, "truncated PreviousTagSize after tag " + tagCount + ".");
            }
            var previousTagSize = readBE32(bytes, payloadEnd);
            if (previousTagSize !== dataSize + 11) {
                failFlv(label, "tag " + tagCount + " PreviousTagSize " + previousTagSize +
                    " != DataSize+11 (" + (dataSize + 11) + ").");
            }
            if (tagCount >= MAX_FLV_TAGS) {
                failFlv(label, "has too many tags (local limit " + MAX_FLV_TAGS + ").");
            }
            streamIdStarts.push(off);
            tagCount++;
            if (type === 8 && dataSize > 1 && (bytes[payloadStart] & 0xf0) === 0x20) {
                var chunkLen = dataSize - 1;
                mp3ChunkStart.push(mp3Total);
                mp3ChunkEnd.push(mp3Total + chunkLen);
                mp3ChunkFile.push(payloadStart + 1);
                mp3Total += chunkLen;
            }
            off = payloadEnd + 4;
        }
        return {
            bytes: bytes,
            label: label,
            streamIdStarts: streamIdStarts,
            tagCount: tagCount,
            mp3ChunkStart: mp3ChunkStart,
            mp3ChunkEnd: mp3ChunkEnd,
            mp3ChunkFile: mp3ChunkFile,
            mp3Total: mp3Total
        };
    }

    function parseFlvMp3(structure, label) {
        var bytes = structure.bytes;
        var chunkStart = structure.mp3ChunkStart;
        var chunkEnd = structure.mp3ChunkEnd;
        var chunkFile = structure.mp3ChunkFile;
        var mp3Total = structure.mp3Total;
        if (!chunkStart.length || mp3Total < 4) {
            return {
                frameCount: 0, frameR: [], frameL: [], frameMainStart: [],
                gaps: [], gapBitCount: 0
            };
        }
        var chunkIndex = 0;
        function mp3ByteAt(pos) {
            while (chunkIndex + 1 < chunkStart.length && pos >= chunkEnd[chunkIndex]) chunkIndex++;
            return bytes[chunkFile[chunkIndex] + (pos - chunkStart[chunkIndex])];
        }
        var frameR = [];
        var frameL = [];
        var frameMainStart = [];
        var frameUsedStart = [];
        var frameUsedEnd = [];
        var pos = 0;
        var R = 0;
        var frameCount = 0;
        while (pos + 4 <= mp3Total) {
            if (frameCount >= MAX_FLV_MP3_FRAMES) {
                failFlv(label, "has too many MP3 frames (local limit " + MAX_FLV_MP3_FRAMES + ").");
            }
            var b0 = mp3ByteAt(pos);
            var b1 = mp3ByteAt(pos + 1);
            var b2 = mp3ByteAt(pos + 2);
            var b3 = mp3ByteAt(pos + 3);
            if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) break;
            var version = (b1 >>> 3) & 3;
            var layer = (b1 >>> 1) & 3;
            var protection = b1 & 1;
            if (version !== 3 || layer !== 1) break;
            var bitrate = FLV_MP3_BITRATES[(b2 >>> 4) & 15];
            var sampleRate = FLV_MP3_SAMPLERATES[(b2 >>> 2) & 3];
            var padding = (b2 >>> 1) & 1;
            if (!bitrate || sampleRate === undefined) break;
            var frameLen = Math.floor(144 * bitrate * 1000 / sampleRate) + padding;
            if (frameLen < 4 || pos + frameLen > mp3Total) break;
            var crcBytes = protection === 0 ? 2 : 0;
            var mode = (b3 >>> 6) & 3;
            var nch = mode === 3 ? 1 : 2;
            var sideLen = nch === 1 ? 17 : 32;
            var mainDataOffset = 4 + crcBytes + sideLen;
            if (mainDataOffset > frameLen) break;
            var sideStart = pos + 4 + crcBytes;
            var sideBit = 0;
            function readSideBits(n) {
                var value = 0;
                for (var q = 0; q < n; q++) {
                    var sidePos = sideStart + (sideBit >>> 3);
                    var sideVal = mp3ByteAt(sidePos);
                    value = (value << 1) | ((sideVal >>> (7 - (sideBit & 7))) & 1);
                    sideBit++;
                }
                return value;
            }
            var mainDataBegin = readSideBits(9);
            sideBit += nch === 1 ? 5 : 3;
            sideBit += nch * 4;
            var part2_3_length = 0;
            for (var gr = 0; gr < 2; gr++) {
                for (var ch = 0; ch < nch; ch++) {
                    part2_3_length += readSideBits(12);
                    sideBit += 47;
                }
            }
            var L = frameLen - mainDataOffset;
            frameR.push(R);
            frameL.push(L);
            frameMainStart.push(pos + mainDataOffset);
            frameUsedStart.push(R * 8 - mainDataBegin * 8);
            frameUsedEnd.push(R * 8 - mainDataBegin * 8 + part2_3_length);
            frameCount++;
            R += L;
            pos += frameLen;
        }
        var totalBits = R * 8;
        var used = [];
        var endOwners = Object.create(null);
        var splitPoints = [];
        function addEndOwner(bit, owner) {
            var existing = endOwners[bit];
            if (existing === undefined) endOwners[bit] = owner;
            else if (typeof existing === "number") {
                if (existing !== owner) endOwners[bit] = [existing, owner];
            } else if (existing.indexOf(owner) < 0) {
                existing.push(owner);
            }
        }
        function hasEndOwner(bit, owner) {
            var existing = endOwners[bit];
            if (existing === undefined) return false;
            if (typeof existing === "number") return existing === owner;
            for (var q = 0; q < existing.length; q++) {
                if (existing[q] === owner) return true;
            }
            return false;
        }
        function frameOfBit(g) {
            var lo = 0, hi = frameCount - 1;
            while (lo < hi) {
                var mid = (lo + hi + 1) >> 1;
                if (frameR[mid] * 8 <= g) lo = mid;
                else hi = mid - 1;
            }
            return lo;
        }
        function isBoundaryBit(g) {
            if ((g & 7) !== 0) return false;
            var byte = g >>> 3;
            if (byte === R) return true;
            var lo = 0, hi = frameCount - 1;
            while (lo <= hi) {
                var mid = (lo + hi) >> 1;
                var r = frameR[mid];
                if (r === byte) return true;
                if (r < byte) lo = mid + 1;
                else hi = mid - 1;
            }
            return false;
        }
        var i;
        for (i = 0; i < frameCount; i++) {
            var a0 = frameUsedStart[i];
            var a = a0 < 0 ? 0 : a0;
            var e0 = frameUsedEnd[i];
            var b = e0 > totalBits ? totalBits : e0;
            if (b > a) {
                used.push([a, b]);
                addEndOwner(b, i);
            } else if (a > 0 && a < totalBits) {
                // Zero-length used intervals still split raw gaps at their position.
                splitPoints.push(a);
            }
        }
        used.sort(function (x, y) { return x[0] - y[0]; });
        var merged = [];
        for (i = 0; i < used.length; i++) {
            a = used[i][0];
            b = used[i][1];
            if (!merged.length || a > merged[merged.length - 1][1]) {
                merged.push([a, b]);
            } else if (b > merged[merged.length - 1][1]) {
                merged[merged.length - 1][1] = b;
            }
        }
        var rawGaps = [];
        var cur = 0;
        for (i = 0; i < merged.length; i++) {
            a = merged[i][0];
            b = merged[i][1];
            if (a > cur) rawGaps.push([cur, a]);
            if (b > cur) cur = b;
        }
        if (cur < totalBits) rawGaps.push([cur, totalBits]);
        for (i = 0; i < splitPoints.length; i++) {
            var x = splitPoints[i];
            var next = [];
            for (var j = 0; j < rawGaps.length; j++) {
                var ga = rawGaps[j][0];
                var gb = rawGaps[j][1];
                if (x > ga && x < gb) next.push([ga, x], [x, gb]);
                else next.push([ga, gb]);
            }
            rawGaps = next;
        }
        var cutoff = frameCount >= 1 ? frameR[frameCount - 1] * 8 : 0;
        var gaps = [];
        var gapBitCount = 0;
        for (i = 0; i < rawGaps.length; i++) {
            ga = rawGaps[i][0];
            gb = rawGaps[i][1];
            if (!(gb > ga) || gb > cutoff) continue;
            var gapFrame = frameOfBit(ga);
            if (gapFrame !== frameOfBit(gb - 1)) continue;
            if (ga !== 0 && gb !== totalBits && isBoundaryBit(gb) && !hasEndOwner(ga, gapFrame)) continue;
            if (isBoundaryBit(ga)) ga += 8;
            if (gb > ga) {
                gaps.push([ga, gb]);
                gapBitCount += gb - ga;
            }
        }
        return {
            frameCount: frameCount, frameR: frameR, frameL: frameL,
            frameMainStart: frameMainStart, gaps: gaps, gapBitCount: gapBitCount
        };
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit.
    function flvForEachSelectedBit(bytes, structure, mp3, callback) {
        var count = 0;
        var i, j, k, v;
        for (i = 0; i < structure.streamIdStarts.length; i++) {
            var sidStart = structure.streamIdStarts[i] + 8;
            for (j = 0; j < 3; j++) {
                v = bytes[sidStart + j];
                for (k = 7; k >= 0; k--) {
                    if (callback) callback((v >>> k) & 1);
                    count++;
                }
            }
        }
        if (!mp3.gaps.length) return count;
        var chunkStart = structure.mp3ChunkStart;
        var chunkEnd = structure.mp3ChunkEnd;
        var chunkFile = structure.mp3ChunkFile;
        var frameIndex = 0;
        var chunkIndex = 0;
        for (var gi = 0; gi < mp3.gaps.length; gi++) {
            var ga = mp3.gaps[gi][0];
            var gb = mp3.gaps[gi][1];
            for (var g = ga; g < gb; g++) {
                var byteIndex = Math.floor(g / 8);
                while (frameIndex + 1 < mp3.frameCount && byteIndex >= mp3.frameR[frameIndex + 1]) {
                    frameIndex++;
                }
                var frameDataByte = byteIndex - mp3.frameR[frameIndex];
                var mp3Pos = mp3.frameMainStart[frameIndex] + frameDataByte;
                while (chunkIndex + 1 < chunkStart.length && mp3Pos >= chunkEnd[chunkIndex]) {
                    chunkIndex++;
                }
                var filePos = chunkFile[chunkIndex] + (mp3Pos - chunkStart[chunkIndex]);
                var bitPos = 7 - (g & 7);
                if (callback) callback((bytes[filePos] >>> bitPos) & 1);
                count++;
            }
        }
        return count;
    }

    function makeFlvCarrier(label, bytes) {
        var structure = parseFlvCarrier(bytes, label);
        var mp3 = parseFlvMp3(structure, label);
        return {
            label: label,
            kind: "flv",
            tagCount: structure.tagCount,
            mp3FrameCount: mp3.frameCount,
            mp3GapBitCount: mp3.gapBitCount,
            forEachSelectedBit: function (callback) {
                return flvForEachSelectedBit(bytes, structure, mp3, callback);
            }
        };
    }


    /* ------------------------------------------------------------ WAVE carrier decode
     * Direct little-endian RIFF/WAVE parser and streaming selected-bit walker
     * (recovered-wav.md). No audio decoder, library or selected-bit array: one shared
     * predicate/walker streams selected bits directly from the input view.
     */
    var WAV_MINIMUM_ADMISSIBLE_BITS = 128;

    function failWav(label, detail) {
        failFatal(label + ": WAVE " + detail);
    }

    // Content recognition: case-insensitive RIFF at 0 plus WAVE at 8. A short RIFF
    // prefix (<12 bytes) routes to the WAV parser so it fails with a specific
    // truncated-header error. RIFF/AVI and RIFF/WEBP (length >= 12, other form types)
    // are never WAVE content.
    function isWavInput(bytes) {
        if (!bytes || bytes.length < 4) return false;
        if (asciiUpper(bytes, 0, 4) !== "RIFF") return false;
        if (bytes.length < 12) return true;
        return asciiUpper(bytes, 8, 4) === "WAVE";
    }

    function isWavContent(bytes) {
        return !!bytes && bytes.length >= 12 &&
            asciiUpper(bytes, 0, 4) === "RIFF" &&
            asciiUpper(bytes, 8, 4) === "WAVE";
    }

    function parseWavCarrier(bytes, label) {
        if (!bytes || bytes.length < 12) {
            failWav(label, "truncated header (" + (bytes ? bytes.length : 0) + " bytes, need 12-byte RIFF/WAVE header).");
        }
        if (asciiUpper(bytes, 0, 4) !== "RIFF") {
            failWav(label, "missing RIFF magic at offset 0.");
        }
        var riffSize = readLE32(bytes, 4);
        if (riffSize & 0x80000000) {
            failWav(label, "RIFF size " + riffSize + " has the high bit set.");
        }
        if (riffSize < 4) {
            failWav(label, "RIFF size " + riffSize + " is smaller than 4.");
        }
        var declaredEnd = 8 + riffSize;
        if (!Number.isSafeInteger(declaredEnd) || declaredEnd > bytes.length) {
            failWav(label, "RIFF size " + riffSize + " exceeds file length " + bytes.length + ".");
        }
        if (asciiUpper(bytes, 8, 4) !== "WAVE") {
            failWav(label, "form type at offset 8 is not WAVE.");
        }
        var pos = 12;
        var fmt = null;
        var data = null;
        var fmtCount = 0;
        var dataCount = 0;
        while (pos < declaredEnd) {
            if (declaredEnd - pos < 8) {
                failWav(label, "truncated chunk header at offset " + pos + " before RIFF end " + declaredEnd + ".");
            }
            var id = asciiUpper(bytes, pos, 4);
            var size = readLE32(bytes, pos + 4);
            var dataStart = pos + 8;
            var dataEnd = dataStart + size;
            if (!Number.isSafeInteger(dataEnd) || dataEnd > declaredEnd) {
                failWav(label, "chunk at offset " + pos + " with size " + size + " extends past RIFF end " + declaredEnd + ".");
            }
            if (id === "FMT ") {
                fmtCount++;
                if (fmtCount > 1) failWav(label, "duplicate fmt chunk at offset " + pos + ".");
                if ((size & 1) !== 0 || size < 14) {
                    failWav(label, "fmt chunk size " + size + " at offset " + pos + " is not even and >= 14.");
                }
                var formatTag = readLE16(bytes, dataStart);
                var channels = readLE16(bytes, dataStart + 2);
                var sampleRate = readLE32(bytes, dataStart + 4);
                var byteRate = readLE32(bytes, dataStart + 8);
                var blockAlign = readLE16(bytes, dataStart + 12);
                var bitsPerSample = size >= 16 ? readLE16(bytes, dataStart + 14) : null;
                if (formatTag !== 1) {
                    failWav(label, "fmt format tag " + formatTag + " is not 1 (uncompressed PCM).");
                }
                if (channels < 1) {
                    failWav(label, "fmt channels is 0.");
                }
                if (blockAlign !== channels * 2) {
                    failWav(label, "fmt blockAlign " + blockAlign + " does not equal channels*2 (" + (channels * 2) + ").");
                }
                fmt = {
                    offset: pos, size: size, formatTag: formatTag, channels: channels,
                    sampleRate: sampleRate, byteRate: byteRate, blockAlign: blockAlign,
                    bitsPerSample: bitsPerSample
                };
            } else if (id === "DATA") {
                dataCount++;
                if (dataCount > 1) failWav(label, "duplicate data chunk at offset " + pos + ".");
                if (fmt === null) failWav(label, "data chunk appears before fmt chunk at offset " + pos + ".");
                data = {offset: pos, size: size, dataStart: dataStart, dataEnd: dataEnd};
            }
            pos = dataEnd;
        }
        if (pos !== declaredEnd) {
            failWav(label, "chunk walk ended at " + pos + ", declared RIFF end " + declaredEnd + ".");
        }
        if (fmt === null) failWav(label, "missing fmt chunk.");
        if (data === null) failWav(label, "missing data chunk.");
        if (data.size === 0) failWav(label, "data chunk is empty.");
        return {
            riffSize: riffSize,
            declaredEnd: declaredEnd,
            fmt: fmt,
            data: data,
            dataStart: data.dataStart,
            dataSize: data.size,
            dataEnd: data.dataEnd,
            trailingBytes: bytes.length - declaredEnd,
            sampleCount: Math.floor(data.size / 2)
        };
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit. Samples
    // are little-endian signed 16-bit in file order with no channel split:
    // v = (s & 0x7fff) >>> 3; select s & 1 when popcount(v) is 1..10.
    function wavForEachSelectedBit(bytes, structure, callback) {
        var count = 0;
        var end = structure.dataStart + structure.dataSize;
        for (var at = structure.dataStart; at + 1 < end; at += 2) {
            var sample = bytes[at] | (bytes[at + 1] << 8);
            var v = (sample & 0x7fff) >>> 3;
            var ones = 0;
            var x = v;
            while (x) { x &= x - 1; ones++; }
            if (ones >= 1 && ones <= 10) {
                if (callback) callback(sample & 1);
                count++;
            }
        }
        return count;
    }

    function makeWavCarrier(label, bytes) {
        var structure = parseWavCarrier(bytes, label);
        return {
            label: label,
            kind: "wav",
            riffSize: structure.riffSize,
            declaredEnd: structure.declaredEnd,
            fmt: structure.fmt,
            dataSize: structure.dataSize,
            trailingBytes: structure.trailingBytes,
            sampleCount: structure.sampleCount,
            forEachSelectedBit: function (callback) {
                return wavForEachSelectedBit(bytes, structure, callback);
            }
        };
    }

    // OpenPuff Add checks capacity at the Minimum bit selection (divisor 8): >= 128 bits
    // (16 CARRIER bytes), independent of the selected level. 4.01 has no reservation;
    // 4.00 requires unwh >= 2984 and reserves 2984 bits first. Auto admits if either
    // version admits.
    function wavMinimumCapacityBits(selectedCount, version) {
        var unwh = Math.floor(selectedCount / 13) * 6;
        var div = DIVISORS.Minimum;
        if (version === "4.01") return Math.floor(unwh / div) & ~0x7f;
        if (unwh < 2984) return 0;
        return Math.floor((unwh - 2984) / div) & ~0x7f;
    }

    function checkWavMinimumCapacity(label, selectedCount, version) {
        if (version === "Auto") {
            if (wavMinimumCapacityBits(selectedCount, "4.01") >= WAV_MINIMUM_ADMISSIBLE_BITS ||
                wavMinimumCapacityBits(selectedCount, "4.00") >= WAV_MINIMUM_ADMISSIBLE_BITS) return;
        } else if (wavMinimumCapacityBits(selectedCount, version) >= WAV_MINIMUM_ADMISSIBLE_BITS) {
            return;
        }
        failWav(label, "carrier capacity at Minimum bit selection is 0 bytes (<16 CARRIER bytes per carrier; too small).");
    }

    /* ------------------------------------------------------------ TGA carrier decode
     * Direct bounds-checked TGA parser and streaming selected-bit walker
     * (recovered-tga.md). No image decoder, library, selected-bit array or full decoded
     * image: validation walks one reusable pixel view, counting/extraction re-walk the
     * input view pixel by pixel. Content recognition is the header-only predicate:
     * length >= 18, imageType in 2/3/10/11 and depth 24/32 (true-color) or 8
     * (grayscale); color-map fields, origins, descriptor, image ID and body/trailing
     * bytes are ignored by recognition. Extensions are picker hints only. Both versions
     * use the same parser and bit rule; only Minimum-capacity admission differs.
     */
    var TGA_HEADER_BYTES = 18;
    var MAX_TGA_DECODED_BYTES = 256 * 1024 * 1024;
    var TGA_MINIMUM_ADMISSIBLE_BITS = 128;
    var TGA_FOOTER_SIGNATURE = "TRUEVISION-XFILE.\u0000";

    function failTga(label, detail) {
        failFatal(label + ": TGA " + detail);
    }

    // Content recognition: 18+ bytes, image type 2/3/10/11 and compatible depth
    // (24/32 for types 2/10, 8 for types 3/11). Header-only with no filename use;
    // a matching malformed input routes to the TGA parser for a specific error.
    function isTgaInput(bytes) {
        if (!bytes || bytes.length < TGA_HEADER_BYTES) return false;
        var imageType = bytes[2];
        var depth = bytes[16];
        if (imageType === 2 || imageType === 10) return depth === 24 || depth === 32;
        if (imageType === 3 || imageType === 11) return depth === 8;
        return false;
    }

    function tgaFooterPresent(bytes) {
        var n = bytes.length;
        if (n < 26) return false;
        var start = n - TGA_FOOTER_SIGNATURE.length;
        for (var i = 0; i < TGA_FOOTER_SIGNATURE.length; i++) {
            if (bytes[start + i] !== TGA_FOOTER_SIGNATURE.charCodeAt(i)) return false;
        }
        return true;
    }

    // Walk decoded pixel bytes in file order without retaining the full image. Each
    // callback gets the input view and pixel offset so uncompressed and RLE bodies share
    // one bounds-checked stream. RLE is a flat pixel stream (packets 1..128 pixels may
    // cross scanlines and the final packet may overshoot; overshoot pixels are validated
    // and ignored after width*height pixels). Returns the offset after consumed pixel
    // bytes.
    function tgaWalkPixels(bytes, structure, label, onPixel) {
        var n = bytes.length;
        var bpp = structure.bytesPerPixel;
        var pixelCount = structure.pixelCount;
        var pos = structure.bodyStart;
        var p, ctrl, count, i;
        if (!structure.rle) {
            for (p = 0; p < pixelCount; p++) {
                onPixel(bytes, pos);
                pos += bpp;
            }
            return pos;
        }
        var pixelsDone = 0;
        while (pixelsDone < pixelCount) {
            if (pos >= n) {
                failTga(label, "truncated RLE data: EOF before packet header at decoded pixel " +
                    Math.min(pixelsDone, pixelCount) + "/" + pixelCount + ".");
            }
            ctrl = bytes[pos++];
            count = (ctrl & 0x7f) + 1;
            if (ctrl & 0x80) {
                if (pos + bpp > n) {
                    failTga(label, "truncated RLE run pixel at decoded pixel " +
                        Math.min(pixelsDone, pixelCount) + "/" + pixelCount +
                        " (need " + bpp + " bytes).");
                }
                var runStart = pos;
                pos += bpp;
                var runCount = Math.min(count, pixelCount - pixelsDone);
                for (i = 0; i < runCount; i++) onPixel(bytes, runStart);
                pixelsDone += runCount;
            } else {
                var need = count * bpp;
                if (pos + need > n) {
                    failTga(label, "truncated RLE raw packet at decoded pixel " +
                        Math.min(pixelsDone, pixelCount) + "/" + pixelCount +
                        " (need " + need + " bytes, have " + (n - pos) + ").");
                }
                var rawStart = pos;
                var rawCount = Math.min(count, pixelCount - pixelsDone);
                for (i = 0; i < rawCount; i++) onPixel(bytes, rawStart + i * bpp);
                pos += need;
                pixelsDone += rawCount;
            }
        }
        return pos;
    }

    function parseTgaCarrier(bytes, label) {
        var n = bytes ? bytes.length : 0;
        if (!bytes || n < TGA_HEADER_BYTES) {
            failTga(label, "truncated 18-byte TGA header (" + n + " bytes).");
        }
        var idLength = bytes[0];
        var colorMapType = bytes[1];
        var imageType = bytes[2];
        var width = readLE16(bytes, 12);
        var height = readLE16(bytes, 14);
        var pixelDepth = bytes[16];
        var descriptor = bytes[17];
        if (imageType !== 2 && imageType !== 3 && imageType !== 10 && imageType !== 11) {
            failTga(label, "unsupported image type " + imageType +
                " (only 2/3/10/11 true-color/grayscale uncompressed/RLE are accepted).");
        }
        var trueColor = imageType === 2 || imageType === 10;
        if (trueColor && pixelDepth !== 24 && pixelDepth !== 32) {
            failTga(label, "unsupported pixel depth " + pixelDepth +
                " for true-color image type " + imageType + " (only 24 or 32).");
        }
        if (!trueColor && pixelDepth !== 8) {
            failTga(label, "unsupported pixel depth " + pixelDepth +
                " for grayscale image type " + imageType + " (only 8).");
        }
        if (n > MAX_CARRIER_BYTES) {
            failTga(label, "file size " + n + " exceeds the 256 MB limit.");
        }
        var rle = imageType === 10 || imageType === 11;
        var bytesPerPixel = pixelDepth / 8;
        var pixelCount = width * height;
        var expectedPixelBytes = pixelCount * bytesPerPixel;
        if (expectedPixelBytes > MAX_TGA_DECODED_BYTES) {
            failTga(label, "decoded pixel size " + expectedPixelBytes +
                " exceeds the 256 MB limit (" + width + "x" + height + "x" + pixelDepth + ").");
        }
        var bodyStart = TGA_HEADER_BYTES + idLength;
        if (bodyStart > n) {
            failTga(label, "image ID length " + idLength +
                " runs past the end of the input (" + n + " bytes).");
        }
        if (!rle) {
            var available = n - bodyStart;
            if (available < expectedPixelBytes) {
                failTga(label, "truncated pixel data (" + available +
                    " bytes after header/ID, need " + expectedPixelBytes +
                    " for " + width + "x" + height + "x" + pixelDepth + ").");
            }
        }
        var structure = {
            label: label,
            idLength: idLength,
            colorMapType: colorMapType,
            imageType: imageType,
            rle: rle,
            width: width,
            height: height,
            pixelDepth: pixelDepth,
            descriptor: descriptor,
            bytesPerPixel: bytesPerPixel,
            pixelCount: pixelCount,
            expectedPixelBytes: expectedPixelBytes,
            bodyStart: bodyStart
        };
        var dataEnd = tgaWalkPixels(bytes, structure, label, function () {});
        structure.dataEnd = dataEnd;
        structure.trailingBytes = n - dataEnd;
        structure.footerPresent = tgaFooterPresent(bytes);
        return structure;
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit: decoded
    // pixels in file order, channels B,G,R for 24-bit and B,G,R skipping alpha for
    // 32-bit, one sample for 8-bit (no Mono collapse for 24/32-bit). Descriptor/origin
    // never reorder pixels. Eligible samples are 8 <= v <= 247 and bit is v & 1.
    function tgaForEachSelectedBit(bytes, structure, callback) {
        var bpp = structure.bytesPerPixel;
        var channels = bpp === 1 ? 1 : 3;
        var count = 0;
        tgaWalkPixels(bytes, structure, structure.label, function (buf, pixelPos) {
            for (var c = 0; c < channels; c++) {
                var v = buf[pixelPos + c];
                if (v < 8 || v > 247) continue;
                if (callback) callback(v & 1);
                count++;
            }
        });
        return count;
    }

    function makeTgaCarrier(label, bytes) {
        var structure = parseTgaCarrier(bytes, label);
        return {
            label: label,
            kind: "tga",
            idLength: structure.idLength,
            colorMapType: structure.colorMapType,
            imageType: structure.imageType,
            rle: structure.rle,
            width: structure.width,
            height: structure.height,
            pixelDepth: structure.pixelDepth,
            descriptor: structure.descriptor,
            bytesPerPixel: structure.bytesPerPixel,
            pixelCount: structure.pixelCount,
            expectedPixelBytes: structure.expectedPixelBytes,
            trailingBytes: structure.trailingBytes,
            footerPresent: structure.footerPresent,
            forEachSelectedBit: function (callback) {
                return tgaForEachSelectedBit(bytes, structure, callback);
            }
        };
    }

    // OpenPuff Add checks capacity at the Minimum bit selection (divisor 8): >= 128 bits
    // (16 CARRIER bytes), independent of the selected level. 4.01 has no reservation;
    // 4.00 requires unwh >= 2984 and reserves 2984 bits first. Auto admits if either
    // version admits.
    function tgaMinimumCapacityBits(selectedCount, version) {
        var unwh = Math.floor(selectedCount / 13) * 6;
        var div = DIVISORS.Minimum;
        if (version === "4.01") return Math.floor(unwh / div) & ~0x7f;
        if (unwh < 2984) return 0;
        return Math.floor((unwh - 2984) / div) & ~0x7f;
    }

    function checkTgaMinimumCapacity(label, selectedCount, version) {
        if (version === "Auto") {
            if (tgaMinimumCapacityBits(selectedCount, "4.01") >= TGA_MINIMUM_ADMISSIBLE_BITS ||
                tgaMinimumCapacityBits(selectedCount, "4.00") >= TGA_MINIMUM_ADMISSIBLE_BITS) return;
        } else if (tgaMinimumCapacityBits(selectedCount, version) >= TGA_MINIMUM_ADMISSIBLE_BITS) {
            return;
        }
        failTga(label, "carrier capacity at Minimum bit selection is 0 bytes (<16 CARRIER bytes per carrier; too small).");
    }

    /* ------------------------------------------------------------ MP3 carrier decode
     * Direct bounds-checked standalone MP3 parser and streaming selected-bit walker
     * (recovered-mp3.md). Optional leading ID3v2 tags, then sequential MPEG1/2/2.5
     * Layer III frames; selected bits are kept unused main-data reservoir gaps,
     * streamed without materializing a selected-bit array. Both versions use the same
     * parser and bit rule.
     */
    var MAX_MP3_FRAMES = 1024 * 1024;
    var MAX_MP3_ID3_TAGS = 65536;
    var MP3_BITRATES_MPEG1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    var MP3_BITRATES_MPEG2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
    var MP3_SAMPLERATES = [
        [11025, 12000, 8000, 0],
        null,
        [22050, 24000, 16000, 0],
        [44100, 48000, 32000, 0]
    ];

    function failMp3(label, detail) {
        failFatal(label + ": MP3 " + detail);
    }

    // Parse the 4-byte header fields without the protection-bit check; returns null
    // for reserved/invalid layer, version, bitrate or sample-rate fields.
    function readMp3HeaderAt(bytes, pos) {
        if (pos < 0 || pos + 4 > bytes.length) return null;
        var b0 = bytes[pos];
        var b1 = bytes[pos + 1];
        var b2 = bytes[pos + 2];
        var b3 = bytes[pos + 3];
        if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
        var version = (b1 >>> 3) & 3;
        var layer = (b1 >>> 1) & 3;
        if (version === 1 || layer !== 1) return null;
        var bitrateIndex = (b2 >>> 4) & 15;
        var sampleIndex = (b2 >>> 2) & 3;
        if (bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) return null;
        var sampleRate = MP3_SAMPLERATES[version][sampleIndex];
        if (!sampleRate) return null;
        var bitrate = (version === 3 ? MP3_BITRATES_MPEG1 : MP3_BITRATES_MPEG2)[bitrateIndex];
        if (!bitrate) return null;
        var padding = (b2 >>> 1) & 1;
        var frameLen = Math.floor((version === 3 ? 144 : 72) * bitrate * 1000 / sampleRate) + padding;
        if (frameLen < 4) return null;
        var mode = (b3 >>> 6) & 3;
        var sideLen = version === 3 ? (mode === 3 ? 17 : 32) : (mode === 3 ? 9 : 17);
        var mainDataOffset = 4 + sideLen;
        if (mainDataOffset > frameLen) return null;
        return {
            version: version,
            protection: b1 & 1,
            layer: layer,
            sampleRate: sampleRate,
            bitrate: bitrate,
            padding: padding,
            mode: mode,
            sideLen: sideLen,
            frameLen: frameLen,
            mainDataOffset: mainDataOffset
        };
    }

    // Content recognition: leading ID3 prefix, an MPEG audio sync with a nonzero
    // layer (ADTS/AAC has layer 00 and is excluded), or a bounded leading scan for
    // the first complete unprotected Layer III frame. Standard containers (PNG/JPEG/
    // MP4/3GPP/AIFF/BMP/FLV) are dispatched before this check; PCX (0x0A) and ZIP are
    // handled after the MP3 and Next/Sun checks.
    function isMp3Input(bytes) {
        if (!bytes) return false;
        // A ZIP header followed by stored MP3 frames is still a ZIP carrier; the
        // ZIP row expansion path handles its entries separately. A strong SWF header
        // must not be swallowed by the leading-scan MP3 frame check either.
        if (CF_STEGO.isZipInput(bytes)) return false;
        if (isSwfInput(bytes)) return false;
        var n = bytes.length;
        if (n >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
        if (n >= 4 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && ((bytes[1] >>> 1) & 3) !== 0) return true;
        var limit = Math.min(n, 256);
        for (var i = 0; i < limit; i++) {
            var h = readMp3HeaderAt(bytes, i);
            if (h && h.protection === 1 && i + h.frameLen <= n) return true;
        }
        return false;
    }

    function parseMp3SideInfo(bytes, sideStart, header) {
        var nch = header.mode === 3 ? 1 : 2;
        var lsf = header.version !== 3;
        var sideBit = 0;
        function readBits(n) {
            var value = 0;
            for (var q = 0; q < n; q++) {
                var b = bytes[sideStart + (sideBit >>> 3)];
                value = (value << 1) | ((b >>> (7 - (sideBit & 7))) & 1);
                sideBit++;
            }
            return value;
        }
        var mainDataBegin = readBits(lsf ? 8 : 9);
        var sum = 0;
        var ch;
        if (lsf) {
            sideBit += nch === 1 ? 1 : 2;
            for (ch = 0; ch < nch; ch++) {
                sum += readBits(12);
                sideBit += 51;
            }
        } else {
            sideBit += nch === 1 ? 5 : 3;
            sideBit += nch * 4;
            for (var gr = 0; gr < 2; gr++) {
                for (ch = 0; ch < nch; ch++) {
                    sum += readBits(12);
                    sideBit += 47;
                }
            }
        }
        return {mdb: mainDataBegin, sum: sum};
    }

    function parseMp3Carrier(bytes, label) {
        var n = bytes.length;
        if (n === 0) failMp3(label, "file is empty.");
        var pos = 0;
        var tagCount = 0;
        while (pos + 3 <= n && bytes[pos] === 0x49 && bytes[pos + 1] === 0x44 && bytes[pos + 2] === 0x33) {
            if (pos + 10 > n) {
                failMp3(label, "truncated ID3v2 header at offset " + pos + ".");
            }
            var ver = bytes[pos + 3];
            var flags = bytes[pos + 5];
            if (ver < 2 || ver > 4) {
                failMp3(label, "unsupported ID3v2 version " + ver + " at offset " + pos + ".");
            }
            if (tagCount >= MAX_MP3_ID3_TAGS) {
                failMp3(label, "has too many ID3v2 tags (local limit " + MAX_MP3_ID3_TAGS + ").");
            }
            var size = ((bytes[pos + 6] & 0x7f) << 21) | ((bytes[pos + 7] & 0x7f) << 14) |
                ((bytes[pos + 8] & 0x7f) << 7) | (bytes[pos + 9] & 0x7f);
            var footer = ver === 4 && (flags & 0x10) ? 10 : 0;
            var total = 10 + size + footer;
            if (pos + total > n) {
                failMp3(label, "ID3v2 tag at offset " + pos + " declares " + total + " bytes, past end of file.");
            }
            tagCount++;
            pos += total;
        }
        var framePos = -1;
        var scanLimit = pos + 256;
        for (var i = pos; i + 4 <= n && i < scanLimit; i++) {
            var scanHeader = readMp3HeaderAt(bytes, i);
            if (scanHeader && scanHeader.protection === 1 && i + scanHeader.frameLen <= n) {
                framePos = i;
                break;
            }
        }
        if (framePos < 0) {
            failMp3(label, "no valid MPEG Layer III frame header found.");
        }
        var frames = [];
        var firstVersion = -1;
        var firstSideLen = -1;
        var R = 0;
        while (framePos + 4 <= n) {
            if (frames.length >= MAX_MP3_FRAMES) {
                failMp3(label, "has too many MP3 frames (local limit " + MAX_MP3_FRAMES + ").");
            }
            var header = readMp3HeaderAt(bytes, framePos);
            if (!header) break;
            if (header.protection !== 1) {
                failMp3(label, "protected/CRC frame at offset " + framePos + " is unsupported.");
            }
            if (framePos + header.frameLen > n) break;
            if (firstVersion < 0) {
                firstVersion = header.version;
                firstSideLen = header.sideLen;
            } else if (header.version !== firstVersion) {
                failMp3(label, "frame version changes at offset " + framePos + ".");
            } else if (header.sideLen !== firstSideLen) {
                failMp3(label, "channel side-info layout changes at offset " + framePos + ".");
            }
            var sideStart = framePos + 4;
            if (sideStart + header.sideLen > framePos + header.frameLen || sideStart + header.sideLen > n) {
                failMp3(label, "side info overruns frame at offset " + framePos + ".");
            }
            var side = parseMp3SideInfo(bytes, sideStart, header);
            var L = header.frameLen - header.mainDataOffset;
            frames.push({
                offset: framePos,
                len: header.frameLen,
                mainStart: framePos + header.mainDataOffset,
                L: L,
                R: R,
                mdb: side.mdb,
                sum: side.sum
            });
            R += L;
            framePos += header.frameLen;
        }
        if (!frames.length) {
            failMp3(label, "no complete MPEG Layer III frames.");
        }
        return {bytes: bytes, label: label, tagCount: tagCount, frameCount: frames.length, frames: frames, totalBits: R * 8};
    }

    function mp3FrameIndexForByte(frames, byte) {
        var lo = 0;
        var hi = frames.length;
        while (lo + 1 < hi) {
            var mid = (lo + hi) >> 1;
            if (frames[mid].R <= byte) lo = mid;
            else hi = mid;
        }
        return lo;
    }

    function buildMp3Gaps(structure) {
        var frames = structure.frames;
        var totalBits = structure.totalBits;
        var used = [];
        var i;
        for (i = 0; i < frames.length; i++) {
            var a = frames[i].R * 8 - frames[i].mdb * 8;
            var b = a + frames[i].sum;
            if (a < 0) a = 0;
            if (b > totalBits) b = totalBits;
            if (b > a) used.push([a, b]);
        }
        used.sort(function (x, y) { return x[0] - y[0]; });
        var merged = [];
        for (i = 0; i < used.length; i++) {
            a = used[i][0];
            b = used[i][1];
            if (!merged.length || a > merged[merged.length - 1][1]) {
                merged.push([a, b]);
            } else if (b > merged[merged.length - 1][1]) {
                merged[merged.length - 1][1] = b;
            }
        }
        var cutoff1 = frames[frames.length - 1].R * 8;
        var gaps = [];
        function consider(ga, gb) {
            if (gb <= ga || gb > cutoff1) return;
            var f0idx = mp3FrameIndexForByte(frames, ga >>> 3);
            var fEndIdx = mp3FrameIndexForByte(frames, gb >>> 3);
            var f0 = frames[f0idx];
            var wholeFrameUnused = ga === f0.R * 8 && gb === (f0.R + f0.L) * 8;
            if (f0idx !== fEndIdx && !wholeFrameUnused) return;
            if (ga < 8) ga = Math.min(8, gb);
            if (ga < gb) gaps.push([ga, gb]);
        }
        var cur = 0;
        for (i = 0; i < merged.length; i++) {
            a = merged[i][0];
            b = merged[i][1];
            if (a > cur) consider(cur, a);
            if (b > cur) cur = b;
        }
        if (cur < totalBits) consider(cur, totalBits);
        return gaps;
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit.
    function mp3ForEachSelectedBit(structure, gaps, callback) {
        var bytes = structure.bytes;
        var frames = structure.frames;
        var count = 0;
        var frameIndex = 0;
        for (var gi = 0; gi < gaps.length; gi++) {
            var ga = gaps[gi][0];
            var gb = gaps[gi][1];
            for (var g = ga; g < gb; g++) {
                var byteIndex = g >>> 3;
                while (frameIndex + 1 < frames.length && byteIndex >= frames[frameIndex + 1].R) {
                    frameIndex++;
                }
                var frame = frames[frameIndex];
                var filePos = frame.mainStart + (byteIndex - frame.R);
                if (callback) callback((bytes[filePos] >>> (7 - (g & 7))) & 1);
                count++;
            }
        }
        return count;
    }

    function makeMp3Carrier(label, bytes) {
        var structure = parseMp3Carrier(bytes, label);
        var gaps = buildMp3Gaps(structure);
        var gapBitCount = 0;
        for (var i = 0; i < gaps.length; i++) gapBitCount += gaps[i][1] - gaps[i][0];
        return {
            label: label,
            kind: "mp3",
            tagCount: structure.tagCount,
            mp3FrameCount: structure.frameCount,
            mp3GapBitCount: gapBitCount,
            forEachSelectedBit: function (callback) {
                return mp3ForEachSelectedBit(structure, gaps, callback);
            }
        };
    }

    /* ---------------------------------------------------- MPG I/II / VOB carrier decode
     * Direct bounds-checked MPEG-1/MPEG-2 Program Stream parser and streaming
     * selected-bit walker (recovered-mpg.md, recovered-vob.md). VOB and MPG are
     * profile/extension presets over this same rule: the runtime receives bytes
     * only, so VOB content takes this shared Program Stream path (kind "mpg")
     * with no separate content predicate. Well-framed 0xBF private_stream_2 /
     * DVD navigation packets are accepted opaque and emit no selected bits.
     * No codec, media or payload copy is used: packet headers are skipped by
     * their declared 16-bit lengths and selected bits stream from the input view.
     */
    var MAX_MPG_BLOCKS = 16 * 1024 * 1024;
    var MPG_PACK1_POS = [[6, 0], [8, 0], [9, 7], [11, 0]];
    var MPG_PACK2_POS = [[6, 2], [8, 2], [9, 0], [12, 1], [12, 0], [13, 7], [13, 6], [13, 5], [13, 4], [13, 3]];
    var MPG_SYS1_POS = [[6, 7], [8, 0], [10, 5], [11, 7], [11, 6], [11, 5], [11, 4], [11, 3], [11, 2], [11, 1], [11, 0]];
    var MPG_SYS2_POS = [[6, 7], [8, 0], [10, 5], [11, 6], [11, 5], [11, 4], [11, 3], [11, 2], [11, 1], [11, 0]];

    function failMpg(label, detail) {
        failFatal(label + ": MPG " + detail);
    }

    // Content recognition: Program Stream block start code. Raw MPEG video (B3),
    // MPEG transport streams and audio frames do not match this prefix/block set.
    // A bounded leading scan also finds a valid pack header after leading garbage
    // or a damaged first start code, so those cases reach the specific MPG parser
    // error instead of being misread by the bounded MP3 scan.
    function isMpgInput(bytes) {
        if (!bytes || bytes.length < 4) return false;
        // A ZIP header followed by stored MPG bytes is still a ZIP carrier; the ZIP
        // row expansion path handles its entries separately (as MP3 does). A strong
        // SWF header must not be swallowed by the bounded leading MPG start-code scan.
        if (CF_STEGO.isZipInput(bytes)) return false;
        if (isSwfInput(bytes)) return false;
        if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1) {
            var id = bytes[3];
            if (id === 0xba || id === 0xbb || id === 0xbc || id === 0xbd || id === 0xbe ||
                id === 0xbf || (id >= 0xc0 && id <= 0xef) || id === 0xff) return true;
        }
        var limit = Math.min(bytes.length - 5, 128);
        for (var i = 1; i <= limit; i++) {
            if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1 && bytes[i + 3] === 0xba) {
                var b4 = bytes[i + 4];
                if ((b4 >>> 6) === 1 || (b4 >>> 4) === 2) return true;
            }
        }
        return false;
    }

    // Raw MPEG-1/2 video elementary streams start with a sequence header (00 00 01 B3).
    // They are not Program Stream carriers; recognize them before the MP3 leading scan
    // can mistake embedded payload bytes for audio frames and reject them specifically.
    function isMpegVideoElementaryInput(bytes) {
        return !!bytes && bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0xb3;
    }

    // One shared bounds-checked walker used by validation/counting and bit streaming.
    // Calls onPack(offset, format, stuffingLength) and onSystem(offset, format) when
    // supplied; returns block and selected-bit counts. Packet payloads and internals
    // are skipped by 6 + declared 16-bit length with no EOF fit check (the final packet
    // may run past EOF and the walk then succeeds). B9 stops the walk and ignores trailing.
    function mpgWalk(bytes, label, onPack, onSystem) {
        var n = bytes.length;
        if (n === 0) failMpg(label, "file is empty.");
        var pos = 0;
        var blocks = 0;
        var packCount = 0;
        var systemCount = 0;
        var selectedCount = 0;
        var lastFmt = 1; // fallback only for a leading system header; valid streams start with a pack
        while (pos < n) {
            if (++blocks > MAX_MPG_BLOCKS) {
                failMpg(label, "has too many Program Stream blocks (local limit " + MAX_MPG_BLOCKS + ").");
            }
            if (pos + 4 > n) {
                failMpg(label, "truncated start code at offset " + pos + ".");
            }
            if (bytes[pos] !== 0 || bytes[pos + 1] !== 0 || bytes[pos + 2] !== 1) {
                failMpg(label, "missing 00 00 01 start code at offset " + pos + ".");
            }
            var id = bytes[pos + 3];
            if (id === 0xba) {
                if (pos + 5 > n) failMpg(label, "truncated pack header at offset " + pos + ".");
                var b4 = bytes[pos + 4];
                var fmt, headerLen, stuffing = 0;
                if ((b4 >>> 6) === 1) {
                    if (pos + 14 > n) {
                        failMpg(label, "truncated MPEG-2 pack header at offset " + pos + ".");
                    }
                    stuffing = bytes[pos + 13] & 7;
                    if (pos + 14 + stuffing > n) {
                        failMpg(label, "truncated MPEG-2 pack stuffing at offset " + pos + ".");
                    }
                    fmt = 2;
                    headerLen = 14 + stuffing;
                    selectedCount += 10 + stuffing * 8;
                } else if ((b4 >>> 4) === 2) {
                    if (pos + 12 > n) {
                        failMpg(label, "truncated MPEG-1 pack header at offset " + pos + ".");
                    }
                    fmt = 1;
                    headerLen = 12;
                    selectedCount += 4;
                } else {
                    failMpg(label, "invalid pack header format bits at offset " + pos + ".");
                }
                lastFmt = fmt;
                packCount++;
                if (onPack) onPack(pos, fmt, stuffing);
                pos += headerLen;
            } else if (id === 0xbb) {
                if (pos + 18 > n) {
                    failMpg(label, "truncated system header at offset " + pos + " (need 18 bytes).");
                }
                systemCount++;
                selectedCount += lastFmt === 2 ? 10 : 11;
                if (onSystem) onSystem(pos, lastFmt === 2 ? 2 : 1);
                pos += 18;
            } else if (id === 0xb9) {
                pos += 4;
                break;
            } else {
                var allowed = id === 0xbc || id === 0xbd || id === 0xbe || id === 0xbf ||
                    (id >= 0xc0 && id <= 0xef) || id === 0xff;
                if (!allowed) {
                    failMpg(label, "unsupported stream_id 0x" + (id < 16 ? "0" : "") + id.toString(16) + " at offset " + pos + ".");
                }
                if (pos + 6 > n) {
                    failMpg(label, "truncated packet header at offset " + pos + ".");
                }
                var packetLength = (bytes[pos + 4] << 8) | bytes[pos + 5];
                pos += 6 + packetLength;
            }
        }
        return {packCount: packCount, systemCount: systemCount, selectedCount: selectedCount};
    }

    // One shared predicate/walker for selectedCount and forEachSelectedBit: walks
    // the validated stream from the input view and streams each selected bit MSB-first.
    function mpgForEachSelectedBit(bytes, label, callback) {
        var count = 0;
        function emit(byteIndex, bitIndex) {
            if (callback) callback((bytes[byteIndex] >>> bitIndex) & 1);
            count++;
        }
        mpgWalk(bytes, label, function (offset, format, stuffing) {
            var pos = format === 1 ? MPG_PACK1_POS : MPG_PACK2_POS;
            for (var i = 0; i < pos.length; i++) emit(offset + pos[i][0], pos[i][1]);
            if (format === 2) {
                for (var j = 0; j < stuffing; j++) {
                    var stuffOffset = offset + 14 + j;
                    for (var bit = 7; bit >= 0; bit--) emit(stuffOffset, bit);
                }
            }
        }, function (offset, format) {
            var pos = format === 2 ? MPG_SYS2_POS : MPG_SYS1_POS;
            for (var i = 0; i < pos.length; i++) emit(offset + pos[i][0], pos[i][1]);
        });
        return count;
    }

    function parseMpgCarrier(bytes, label) {
        if (!bytes || bytes.length === 0) failMpg(label, "file is empty.");
        if (!isMpgInput(bytes)) failMpg(label, "this input is not an MPEG-1/MPEG-2 Program Stream.");
        var structure = mpgWalk(bytes, label, null, null);
        // Recovered Add contract: at least 16 carrier bytes of capacity at Medium.
        var unwhBits = Math.floor(structure.selectedCount / 13) * 6;
        var mediumBits = Math.floor(Math.floor(unwhBits / 5) / 128) * 128;
        if (mediumBits < 128) {
            failMpg(label, "carrier is too small (" + (mediumBits / 8) + " carrier bytes at Medium; minimum 16).");
        }
        return {packCount: structure.packCount, systemCount: structure.systemCount, selectedCount: structure.selectedCount};
    }

    function makeMpgCarrier(label, bytes) {
        var structure = parseMpgCarrier(bytes, label);
        return {
            label: label,
            kind: "mpg",
            packCount: structure.packCount,
            systemCount: structure.systemCount,
            forEachSelectedBit: function (callback) {
                return mpgForEachSelectedBit(bytes, label, callback);
            }
        };
    }

    /* ------------------------------------------------- whitening, framing, crypto */
    function whiteningTable(selectedCount, eng) {
        var seedText = String(selectedCount);
        while (seedText.length < 10) seedText = "0" + seedText;
        var rng = eng.newCsprng("SKEIN512", seedText, selectedCount >>> 0);
        var masks = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        var assigned = 0;
        while (assigned < 13) {
            var index = rng.nextDword() % 13;
            if (masks[index] === 0) {
                masks[index] = (1 << assigned) >>> 0;
                assigned++;
            }
        }
        var order = ASSEMBLY[rng.nextByte() % 20];
        var table = new Uint8Array(8192);
        for (var i = 0; i < 8192; i++) {
            var crc = 0xffffffff;
            for (var j = 0; j < 13; j++) {
                var bit = (i & masks[j]) !== 0 ? 1 : 0;
                if ((((crc >>> 31) & 1) ^ bit) === 1) crc = ((((crc ^ CRC_POLY) << 1) | 1)) >>> 0;
                else crc = (crc << 1) >>> 0;
            }
            var value = 0;
            for (var k = 0; k < 6; k++) if ((crc & (1 << order[k])) !== 0) value |= 1 << k;
            table[i] = value;
        }
        return table;
    }

    function unwhitenCarrier(carrier, eng) {
        var selectedCount = carrier.selectedCount;
        var outBits = Math.floor(selectedCount / 13) * 6;
        var out = new Uint8Array(Math.ceil(outBits / 8));
        var table = whiteningTable(selectedCount, eng);
        var chunk = 0;
        var have = 0;
        var outPos = 0;
        carrier.forEachSelectedBit(function (bit) {
            chunk = (chunk << 1) | bit;
            have++;
            if (have === 13) {
                var value = table[chunk];
                for (var b = 5; b >= 0; b--) {
                    if ((value >>> b) & 1) out[outPos >> 3] |= 1 << (7 - (outPos & 7));
                    outPos++;
                }
                chunk = 0;
                have = 0;
            }
        });
        return {bytes: out, length: outBits};
    }

    function packBits(bytes, start, count) {
        var out = new Uint8Array(count / 8);
        for (var i = 0; i < count; i++) {
            var index = start + i;
            if ((bytes[index >> 3] >>> (7 - (index & 7))) & 1) out[i >> 3] |= 1 << (7 - (i & 7));
        }
        return out;
    }

    function extractStream(bytes, start, n, div, residue) {
        var out = new Uint8Array(n / 8);
        for (var i = 0; i < n; i++) {
            var index = start + i * div + residue;
            if ((bytes[index >> 3] >>> (7 - (index & 7))) & 1) out[i >> 3] |= 1 << (7 - (i & 7));
        }
        return out;
    }

    function weightedSum(iv) {
        var sum = 0;
        for (var i = 0; i < 256; i++) {
            var b = iv[i];
            if (i & 1) sum = (sum + (b << 8)) & 0xffff;
            else sum = (sum + b) & 0xffff;
        }
        return sum;
    }

    function padKey(key) {
        var text = String(key >>> 0);
        while (text.length < 10) text = "0" + text;
        return text;
    }

    function openpuffCrc(bytes) {
        var crc = 0xffffffff;
        for (var i = 0; i < bytes.length; i++) {
            var b = bytes[i];
            for (var k = 7; k >= 0; k--) {
                var bit = (b >> k) & 1;
                if ((((crc >>> 31) & 1) ^ bit) === 1) crc = ((((crc ^ CRC_POLY) << 1) | 1)) >>> 0;
                else crc = (crc << 1) >>> 0;
            }
        }
        return crc >>> 0;
    }

    function latin1Decode(bytes) {
        var out = "";
        for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    }

    // Parse one decrypted data or decoy stream. Returns a File when the header and
    // custom CRC validate, or null when the stream is not a valid embedded file.
    // An over-256 MB declared file is a specific error only when the stream is
    // actually long enough to contain it; otherwise it is just a failed stream.
    function parseEmbeddedStream(input) {
        var stream = toUint8(input, "Embedded stream");
        if (stream.length < 10) return null;
        var nameLength = readLE16(stream, 0);
        var contentLength = readLE32(stream, 2);
        var storedCrc = readLE32(stream, 6);
        if (contentLength > MAX_FILE_BYTES) {
            if (10 + nameLength + contentLength <= stream.length) {
                failFatal("recovered file is larger than 256 MB.");
            }
            return null;
        }
        var total = 10 + nameLength + contentLength;
        if (total > stream.length) return null;
        var nameBytes = stream.subarray(10, 10 + nameLength);
        var content = stream.subarray(10 + nameLength, total);
        if (openpuffCrc(content) !== storedCrc) return null;
        var name;
        try {
            name = new TextDecoder("utf-8", {fatal: true}).decode(nameBytes);
        } catch (err) {
            name = latin1Decode(nameBytes);
        }
        var files = CF_STEGO.toNamedFile(content, name, "openpuff-extracted.bin");
        return files[0];
    }

    async function tryVersion(version, carriers, pwd) {
        var div = DIVISORS[pwd.bitLevel];
        var dataParts = [];
        var decoyParts = [];
        var eng;
        try {
            eng = await CF_OPENPUFF_CRYPTO.create();
        } catch (err) {
            return null;
        }
        var prekey = 0;
        try {
            for (var ci = 0; ci < carriers.length; ci++) {
                var carrier = carriers[ci];
                var unwhBits = Math.floor(carrier.selectedCount / 13) * 6;
                var n, dataStart;
                if (version === "4.01") {
                    n = Math.floor(unwhBits / div) & ~0x7f;
                    if (n <= 0 || (n - 1) * div + 2 > unwhBits) return null;
                    dataStart = 0;
                } else {
                    if (unwhBits < 2984) return null;
                    n = Math.floor((unwhBits - 2984) / div) & ~0x7f;
                    if (n <= 0 || 2048 + (n - 1) * div + 2 > unwhBits) return null;
                    dataStart = 2048;
                }
                var unwh = unwhitenCarrier(carrier, eng);
                var key = (prekey * 0x10000 + BASE_KEY + ci) >>> 0;
                var iv;
                if (version === "4.01") {
                    iv = new Uint8Array(256);
                    iv.fill(ci & 0xff);
                } else {
                    var encIv = packBits(unwh.bytes, 0, 2048);
                    var keyPwd = padKey(key);
                    iv = eng.multiDecrypt(eng.descramble(encIv, keyPwd, key), FIXED_IVS, keyPwd, keyPwd, key);
                    if (!iv || iv.length !== 256) return null;
                }
                var dataBuf = extractStream(unwh.bytes, dataStart, n, div, 0);
                var decoyBuf = extractStream(unwh.bytes, dataStart, n, div, 1);
                var dataDec = eng.multiDecrypt(eng.descramble(dataBuf, pwd.pwdC, key), iv, pwd.pwdA, pwd.pwdB, key);
                var decoyDec = eng.multiDecrypt(eng.descramble(decoyBuf, pwd.pwdC, key), iv, pwd.pwdA, pwd.pwdB, key);
                if (!dataDec || dataDec.length !== n / 8 || !decoyDec || decoyDec.length !== n / 8) return null;
                dataParts.push(dataDec);
                decoyParts.push(decoyDec);
                prekey = (prekey + weightedSum(iv)) & 0xffff;
            }
        } catch (err) {
            if (err && err.cfOpenpuffFatal) throw err;
            return null;
        }
        var dataStream = concatBytes(dataParts);
        var decoyStream = concatBytes(decoyParts);
        var dataFile = null;
        var decoyFile = null;
        try {
            if (pwd.mode === "Data only") {
                dataFile = parseEmbeddedStream(dataStream);
            } else if (pwd.mode === "Decoy only") {
                decoyFile = parseEmbeddedStream(decoyStream);
            } else {
                dataFile = parseEmbeddedStream(dataStream);
                decoyFile = parseEmbeddedStream(decoyStream);
            }
        } catch (err) {
            if (err && err.cfOpenpuffFatal) throw err;
            return null;
        }
        return chooseResults(dataFile, decoyFile, pwd.mode);
    }

    /* --------------------------------------------------- carrier expansion and core */
    async function prepareCarriers(carriers) {
        if (!Array.isArray(carriers)) failOpenPuff("carriers must be an ordered array.");
        if (!carriers.length) failOpenPuff("no carriers were supplied.");
        if (carriers.length > MAX_CARRIERS) {
            failOpenPuff("too many carriers (" + carriers.length + "); the limit is " + MAX_CARRIERS + ".");
        }
        var list = [];
        for (var row = 0; row < carriers.length; row++) {
            var label = "Carrier " + (row + 1);
            var bytes = toUint8(carriers[row], label);
            if (bytes.length === 0) failOpenPuff(label + " is empty.");
            if (CF_STEGO.isPngInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "png"});
            } else if (isJpegInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "jpeg"});
            } else if (is3gppInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "3gpp"});
            } else if (isMp4Input(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "mp4"});
            } else if (isAiffFamilyInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "aiff"});
            } else if (isBmpInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "bmp"});
            } else if (isFlvInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "flv"});
            } else if (isTgaInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "tga"});
            } else if (isWavInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "wav"});
            } else if (isMpgInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                // VOB-profile carriers are the same Program Stream bytes; VOB is a preset/alias.
                list.push({label: label, bytes: bytes, kind: "mpg"});
            } else if (isMpegVideoElementaryInput(bytes)) {
                failMpg(label, "raw MPEG elementary video streams are not supported.");
            } else if (isMp3Input(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "mp3"});
            } else if (isAuInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "au"});
            } else if (isPcxInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "pcx"});
            } else if (isPdfInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "pdf"});
            } else if (isSwfInput(bytes)) {
                if (bytes.length > MAX_CARRIER_BYTES) failOpenPuff(label + " is larger than 256 MB.");
                list.push({label: label, bytes: bytes, kind: "swf"});
            } else if (CF_STEGO.isZipInput(bytes)) {
                var entries;
                try {
                    entries = await CF_STEGO.readZipEntries(bytes, {strict: true, maxEntrySize: MAX_CARRIER_BYTES});
                } catch (err) {
                    var message = err && err.message ? err.message : String(err);
                    if (message.indexOf("OpenPuff:") === 0) throw err;
                    failOpenPuff(label + " ZIP: " + message);
                }
                var supportedCount = 0;
                for (var e = 0; e < entries.length; e++) {
                    var entry = entries[e];
                    var entryKind = "";
                    if (CF_STEGO.isPngInput(entry.data)) entryKind = "png";
                    else if (isJpegInput(entry.data)) entryKind = "jpeg";
                    else if (is3gppInput(entry.data)) entryKind = "3gpp";
                    else if (isMp4Input(entry.data)) entryKind = "mp4";
                    else if (isAiffFamilyInput(entry.data)) entryKind = "aiff";
                    else if (isBmpInput(entry.data)) entryKind = "bmp";
                    else if (isFlvInput(entry.data)) entryKind = "flv";
                    else if (isTgaInput(entry.data)) entryKind = "tga";
                    else if (isWavInput(entry.data)) entryKind = "wav";
                    else if (isMpgInput(entry.data)) entryKind = "mpg"; // includes VOB-content entries
                    else if (isMpegVideoElementaryInput(entry.data)) continue;
                    else if (isMp3Input(entry.data)) entryKind = "mp3";
                    else if (isAuInput(entry.data)) entryKind = "au";
                    else if (isPcxInput(entry.data)) entryKind = "pcx";
                    else if (isPdfInput(entry.data)) entryKind = "pdf";
                    else if (isSwfInput(entry.data)) entryKind = "swf";
                    if (!entryKind) continue;
                    if (entry.data.length > MAX_CARRIER_BYTES) {
                        failOpenPuff(label + " ZIP entry \"" + entry.name + "\" is larger than 256 MB.");
                    }
                    if (list.length >= MAX_CARRIERS) {
                        failOpenPuff("too many carriers after expanding ZIP rows; the limit is " + MAX_CARRIERS + ".");
                    }
                    list.push({label: label + " ZIP entry \"" + entry.name + "\"", bytes: entry.data, kind: entryKind});
                    supportedCount++;
                }
                if (!supportedCount) {
                    failOpenPuff(label + " ZIP contains no PNG entries and no MP4 entries, and no JPEG entries. It also contains no 3GPP entries. It also contains no AIFF entries. It also contains no Bitmap entries. It also contains no FLV entries. It also contains no MP3 entries. It also contains no MPG entries. It also contains no Next/Sun entries. It also contains no PCX entries. It also contains no PDF entries. It also contains no SWF entries. It also contains no TGA entries. It also contains no VOB entries. It also contains no WAVE entries.");
                }
            } else {
                failOpenPuff(label + " must be a PNG, JPEG, MP4, 3GPP, AIFF, Bitmap, FLV, MP3, MPG, VOB, Next/Sun, PCX, PDF, SWF, TGA, WAVE or ZIP file.");
            }
            if (list.length > MAX_CARRIERS) {
                failOpenPuff("too many carriers; the limit is " + MAX_CARRIERS + ".");
            }
        }
        return list;
    }

    async function extractCarriers(carriers, options) {
        var pwd = validateOptions(options);
        var prepared = await prepareCarriers(carriers);
        var decoded = [];
        for (var i = 0; i < prepared.length; i++) {
            var carrier;
            try {
                if (prepared[i].kind === "mp4") {
                    carrier = parseIsoBmffCarrier(prepared[i].bytes, prepared[i].label, "mp4");
                } else if (prepared[i].kind === "3gpp") {
                    carrier = parseIsoBmffCarrier(prepared[i].bytes, prepared[i].label, "3gpp");
                } else if (prepared[i].kind === "jpeg") {
                    carrier = makeJpegCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "aiff") {
                    carrier = makeAiffCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "au") {
                    carrier = makeAuCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "tga") {
                    carrier = makeTgaCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "wav") {
                    carrier = makeWavCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "pcx") {
                    carrier = makePcxCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "pdf") {
                    carrier = makePdfCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "swf") {
                    carrier = makeSwfCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "bmp") {
                    carrier = makeBmpCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "flv") {
                    carrier = makeFlvCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "mpg") {
                    carrier = makeMpgCarrier(prepared[i].label, prepared[i].bytes);
                } else if (prepared[i].kind === "mp3") {
                    carrier = makeMp3Carrier(prepared[i].label, prepared[i].bytes);
                } else {
                    var png = await decodePng(prepared[i].bytes, prepared[i].label);
                    carrier = makePngCarrier(prepared[i].label, png);
                }
            } catch (err) {
                if (err && (err.cfOpenpuffFatal || String(err.message || "").indexOf("OpenPuff:") === 0)) throw err;
                if (prepared[i].kind === "mp4") failMp4(prepared[i].label, "malformed or truncated MP4.");
                if (prepared[i].kind === "3gpp") failFatal(prepared[i].label + ": malformed or truncated 3GPP.");
                if (prepared[i].kind === "jpeg") failJpeg(prepared[i].label, "malformed or truncated JPEG.");
                if (prepared[i].kind === "aiff") failAiff(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "au") failAu(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "tga") failTga(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "wav") failWav(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "pcx") failPcx(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "pdf") failPdf(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "swf") failSwf(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "bmp") failBmp(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "flv") failFlv(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "mp3") failMp3(prepared[i].label, "malformed or truncated carrier.");
                if (prepared[i].kind === "mpg") failMpg(prepared[i].label, "malformed or truncated carrier.");
                failOpenPuff(prepared[i].label + ": malformed or truncated PNG.");
            }
            carrier.selectedCount = countCarrierBits(carrier);
            if (carrier.kind === "bmp" && carrier.selectedCount === 0) {
                failBmp(prepared[i].label, "no eligible pixel values (zero-capacity bitmap).");
            }
            if (carrier.kind === "tga") {
                checkTgaMinimumCapacity(prepared[i].label, carrier.selectedCount, pwd.version);
            }
            if (carrier.kind === "wav") {
                checkWavMinimumCapacity(prepared[i].label, carrier.selectedCount, pwd.version);
            }
            if (carrier.kind === "pcx") {
                checkPcxMinimumCapacity(prepared[i].label, carrier.selectedCount, pwd.version);
            }
            if (carrier.kind === "pdf") {
                checkPdfMinimumCapacity(prepared[i].label, carrier.selectedCount, pwd.version);
            }
            if (carrier.kind === "swf") {
                checkSwfMinimumCapacity(prepared[i].label, carrier.selectedCount, pwd.version);
            }
            decoded.push(carrier);
        }
        var versions = pwd.version === "Auto" ? ["4.01", "4.00"] : [pwd.version];
        for (var v = 0; v < versions.length; v++) {
            var result = await tryVersion(versions[v], decoded, pwd);
            if (result && result.length) return result;
        }
        failOpenPuff(GENERIC_DETAIL);
    }

    async function extractInput(input, options) {
        var bytes = toUint8(input, "Input");
        if (bytes.length >= 4 && bytes[0] === 0x43 && bytes[1] === 0x46 && bytes[2] === 0x4f && bytes[3] === 0x50) {
            return extractCarriers(unpackCarriers(bytes), options);
        }
        return extractCarriers([bytes], options);
    }

    return {
        extractCarriers: extractCarriers,
        extractInput: extractInput,
        chooseResults: chooseResults,
        packCarriers: packCarriers,
        unpackCarriers: unpackCarriers,
        parseEmbeddedStream: parseEmbeddedStream,
        MAX_CARRIERS: MAX_CARRIERS,
        MAX_CARRIER_BYTES: MAX_CARRIER_BYTES,
        MAX_FILE_BYTES: MAX_FILE_BYTES,
        BIT_LEVELS: BIT_LEVELS,
        VERSIONS: VERSIONS,
        MODES: MODES
    };
})();
