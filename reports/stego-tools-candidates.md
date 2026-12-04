# Stego tools — research shortlist

Date: 2026-12-02
Scope: extraction decoders for the **Steganography** category.

This began as desk research. It now records the completed JSteg-Shell, StegX,
zwsp-steg, Steg, PDFStego, pdf_hide, MobiStego, StegX (Delta-Sec), Gifshuffle,
StegoLSB, Hide4PGP, DIIT, Hide In Picture and stegpy video work and the
remaining shortlist. The baseline below is 34 operations in the working tree
(24 at 1.0.4.6 plus Steg, PDFStego, pdf_hide, MobiStego, StegX (Delta-Sec),
Gifshuffle, StegoLSB, Hide4PGP, DIIT and Hide In Picture); stegpy video is a
carrier option on `Stegpy Extract`, not a new operation.

Difficulty follows the existing checklist: **Easy** = small format, no crypto ·
**Medium** = one carrier plus light crypto/generators · **Hard** = new codec or
several carriers · **XL** = substantial decoder work.

## Baseline

Already shipped (24 operations at 1.0.4.6): OpenStego, JPHide/JPSeek, JSteg,
JSteg-Shell, F5, SilentEye, Stegpy, SNOW, StegFS, OutGuess, StegoShare,
WavSteg, HiddenWave, Stegano, wbStego4open, StegCloak, DeepSound, Steghide,
Stegify/Cloacked Pixel/LSBSteg, StegoSuite, HStego, MP3Stego, StegX and
zwsp-steg. The working tree adds Steg as the 25th, PDFStego as the 26th,
pdf_hide as the 27th, MobiStego as the 28th, StegX (Delta-Sec) as the 29th,
Gifshuffle as the 30th, StegoLSB as the 31st, Hide4PGP as the 32nd, DIIT as the
33rd and Hide In Picture as the 34th.

Every image, audio and PDF format with a mainstream open-source tool is
covered, including two independent PDF text-layer formats (base64 AES-GCM via
PDFStego, `TJ` kerning via pdf_hide), and stegpy's frame-DCT video mode is read
in Chromium. The remaining gaps are **video containers other than stegpy's
MP4/MOV output** and **more text alphabets**; mobile-app LSB coverage is now
MobiStego plus the PNG/JPEG paths already in the catalog.

## Candidates

No open candidates remain from the original shortlist.

### Completed

| Tool | Carrier / method | Source & license | Completed in |
|---|---|---|---|
| **stegpy video** (master) | MP4/MOV H.264 frame DCT: one bit per 8x8 luminance block, nine repeats, stegv3/Fernet | Python, MIT | **working tree** — `Stegpy Extract` Video carrier; vendor plain and encrypted MP4 fixtures pass in Chromium WebCodecs; MKV, WebM and AVI are refused |
| **StegX (Delta-Sec)** | PNG LSB: Argon2id/PBKDF2, v2/v3 AES-256-GCM, optional ChaCha20, matrix, Laplacian adaptive, tar | Python, MIT | **working tree** — added as `StegX (Delta-Sec) Extract`; v2/v3, KDF, matrix, dual, adaptive, codec, tar, split/decoy and legacy fixtures |
| **StegX** (Heisenberk) | AVI JUNK chunk, FLV EOF/EOC, MP3 LSB/EOF, BMP/PNG/WAV LSB/EOF/metadata | C++/Qt, GPL-3, CLI + GUI + library, 588 commits | **1.0.4.4** — shipped as `StegX Extract`; every carrier is decoded |
| **JSteg-Shell** (Korejwa) | JSteg JPEG walk with optional RC4-40, stored filename and `korejwa`/`cMk4`/`cMk5` trailer | Freeware VB4 UI over BSD-like JSteg; format documented by Provos and the 2.0 extraction code | **1.0.4.5** — shipped as `JSteg-Shell Extract`; legacy, RC4-40, cMk4 and cMk5 fixtures |
| **zwsp-steg** (offdev) | Text: 3-symbol (`ZWSP`/`ZWNJ`/`ZWJ`) or 5-symbol zero-width alphabet, no crypto | Pure JS, Apache-2.0, npm package | **working tree** — added as `zwsp-steg Extract`; 3- and 5-symbol fixtures |
| **Steg** (geezee) | Text: eight space-like characters, three bits each | D language, GPL-3 | **working tree** — added as `Steg Extract`; vendor CLI fixture covers all eight characters |
| **PDFStego** (aagallag) | PDF text layer: AES-128-GCM ciphertext as base64 | C++/PoDoFo, GPL-3 | **working tree** — added as `PDFStego Extract`; vendor CLI fixture |
| **pdf_hide** (ncanceill) | PDF: payload in `TJ` operator kerning values | Python, GPL-3 | **working tree** — added as `pdf_hide Extract`; vendor fixtures cover the original logistic-map, `-i` and `-i --custom-range` modes |
| **MobiStego** (paspao) | PNG: RGB two-LSB, password, downsampling | Android, open source | **working tree** — added as `MobiStego Extract`; APK-derived fixtures for plaintext, password and UTF-8 |
| **Gifshuffle** (Matthew Kwan) | GIF palette permutation: factoradic message with optional Huffman `-C`, ICE password layer and legacy `-1` ordering | C, source released | **working tree** — `Gifshuffle Extract`; plain, compressed, ICE and legacy fixtures |
| **StegoLSB** (Ryan Gibson) | PNG/BMP channel LSBs with a capacity-width length tag | Python, MIT | **working tree** — `StegoLSB Image Extract`; RGB 1/2-bit, RGBA 2-bit and BMP 2-bit fixtures |
| **Hide4PGP** (Heinz Repp) | BMP/WAV/VOC low bits with an 8-bit linear CFB scramble | Pascal/C, source available | **working tree** — `Hide4PGP Extract`; 24-bit BMP, palette BMP, 16-bit WAV and 8-bit VOC fixtures |
| **DIIT** (Kathryn Hempstalk) | PNG channel bits with BlindHide, HideSeek, FilterFirst, BattleSteg and DynamicBattleSteg walks | Java, GPL-2 | **working tree** — `DIIT Extract`; five algorithm fixtures |
| **Hide In Picture** (Davi Tassinari de Figueiredo) | BMP/GIF scatter with Blowfish or Rijndael CFB, optional CRC-32 and transparent-colour skip | C, GPL-2 | **working tree** — `Hide In Picture Extract`; Blowfish+CRC, Rijndael, 8-bit BMP and transparent GIF fixtures |

### Gifshuffle, StegoLSB, Hide4PGP, DIIT and Hide In Picture

These five close the BMP/GIF palette and plain-LSB gaps. Each vendor wrote a
fresh procedural cover and re-read its own carrier before the fixture was
committed.

- **Gifshuffle 2.0** (<https://www.darkside.com.au/gifshuffle/>): the plain carrier came from
  `./gifshuffle -Q -f gifshuffle.payload.bin cover.gif gifshuffle-plain.gif`;
  the same command with `-C`, `-C -p gifshuffle-pass` and
  `-C -p gifshuffle-pass -1` made the other three. Each was checked with
  `./gifshuffle -Q [flags] carrier.gif verify.bin`.
- **stego-lsb 1.7.4** (<https://github.com/ragibson/Steganography>): the RGB carrier came from
  `stegolsb steglsb -h -i covers/rgb.png -s stegolsb.payload.bin -o stegolsb-rgb-n2.png -n 2`;
  the same CLI wrote the RGB one-bit, RGBA two-bit and BMP two-bit variants,
  and `stegolsb steglsb -r -i ... -o verify.bin -n N` recovered each one.
- **Hide4PGP 2.0** (<http://www.heinz-repp.onlinehome.de/Hide4PGP.htm>):
  `Hide4PGP covers/pal8.bmp hide4pgp.payload.bin` rewrote the carrier in place;
  the 24-bit BMP, 16-bit WAV and 8-bit VOC variants were made the same way and
  each was checked with `Hide4PGP -q -x carrier verify.bin`.
- **DIIT 1.5** (<https://github.com/drkatnz/diit>): `Harness.java`, compiled against the vendor
  `diit/` classes, ran `encode BlindHide(0,3)` (and HideSeek, FilterFirst,
  BattleSteg and DynamicBattleSteg) over a 320x240 cover with
  `browser-diit-pass`; a fresh JVM decoded every carrier.
- **Hide In Picture 2.1** (<https://sourceforge.net/projects/hide-in-picture/>): under DOSBox 0.74-3,
  `hip h COVER24.BMP PAYLOAD.BIN OUT.BMP -pbrowser-hip-pass -ea -c -y -q -fhip-payload.bin`
  made the Blowfish+CRC carrier; `-eb -C` made Rijndael without CRC, and the
  same command over 8-bit BMP and transparent GIF covers made the other two.
  `hip r carrier verify.bin -pbrowser-hip-pass` recovered every payload.

### StegX (Heisenberk)

Shipped in 1.0.4.4 as `StegX Extract`. It covers AVI through JUNK chunks, FLV
through EOF and end-of-chunk variants, MP3 LSB/EOF, and the BMP/PNG/WAV LSB,
EOF and metadata modes. The LSB and EOF paths reuse walks the worker already
has; the new work was RIFF/AVI and FLV container parsing.

The exact framing inside JUNK chunks and FLV EOC was **not in the README**, so
it was read from the vendor source before implementation. The vendor CLI
produced and round-tripped all 17 fixtures.

### JSteg-Shell

Shipped in 1.0.4.5 as `JSteg-Shell Extract`. It adds the three things `JSteg
Extract` leaves out: optional RC4-40 (a five-byte XOR-folded key), an optional
stored filename, and a final `korejwa`, `cMk4` or `cMk5` trailer. The JSteg
length header remains the framing; the trailer is the password check.

The four fixtures cover legacy `korejwa`, RC4-40, `cMk4` and `cMk5`. The JPEG
layer came from Upham's `jpeg-jsteg-v4` `cjpeg`; the Shell wrapper was built by
a Python harness because the 1.0A/2.0 Windows GUI cannot run headlessly. The
manifest records the framing and the 64-bit `getrepwidth()` fix needed to build
the vendor encoder on LP64. The `cMk4`/`cMk5` filename layouts are inferred from
the 2.0 extraction code, not from a recovered GUI-written carrier.

### zwsp-steg

Added as `zwsp-steg Extract` (working tree; the version is not bumped yet). The
vendor maps each UTF-16 code unit to a fixed run of invisible characters: 11
base-3 digits using U+200B/U+200C/U+200D, or 7 base-5 digits in full mode with
U+200E/U+200F added. Decoding concatenates every alphabet character and ignores
the visible cover. There is no header, length, terminator, password or
checksum; Auto chooses full mode when U+200E or U+200F is present, otherwise
the 3-symbol alphabet.

The two fixtures were encoded by the npm package at 1.0.1. A harness added the
same visible harbour sentence before each vendor stream; the vendor decoder
round-tripped both carriers byte-for-byte. The 5-symbol fixture contains both
full-mode marks, so Auto is covered as well as the explicit mode.

### Steg (geezee)

Added as `Steg Extract` (working tree; the version is not bumped yet). The
vendor replaces ASCII spaces in a cover with eight space-like characters;
each carries three bits, so the message is ASCII or UTF-8 text. Decoding scans
every character, ignores non-spaces, groups the bits into bytes and stops at
the first NUL. There is no header, length, password or checksum.

The fixture was built from vendor HEAD 7797236 with DMD 2.114.0, compiling the
sources directly because the Makefile's old link flags fail on current DMD.
The vendor decoder round-tripped the carrier byte-for-byte after dropping the
CLI's final newline. The carrier uses all eight characters; its cover is not
committed.

### PDFStego

`PDFStego` is shipped in the working tree as `PDFStego Extract`. It hides an
AES-128-GCM ciphertext as base64 in the PDF text layer, and extraction is base64
+ GCM once the text is found. The vendor CLI writes the base64 as a hex string
at font size 0 in a Flate-compressed content stream; the decoder inflates the
streams, decodes literal and hex strings, and verifies the GCM tag.

### pdf_hide

Added as `pdf_hide Extract` (working tree; the version is not bumped yet). It is
a genuinely different PDF format from `PDFStego`: the payload is not a string in
the text layer but a sequence of `TJ` kerning operands. The decoder scans
Flate-compressed and uncompressed content streams and takes the numeric operands
that sit between strings inside each `[...]TJ` array, then maps them back to
bits; 1–8 bits per operand are supported.

The key is hashed with SHA-1; its first 20 digest bytes, each reduced modulo
`2^nbits`, are the vendor's key numerals. Concatenated as `0.<digits>`, they
seed the carrier's logistic map (`x → 3.8·x·(1−x)`). Every draw picks the next
`TJ` operand; zero values and draws below the redundancy threshold are
skipped, as are values wider than `2^nbits` outside `-i`. `-i` replaces the
map with CPython's `random.Random(key)`, and `-i --custom-range` keeps only
LaTeX-style kerning values in `-450..-334` and `-333..-250` (the vendor CLI
clamps `nbits` to 6).

The payload is framed by two 20-numeral markers: the first 20 bytes of
SHA-1(payload) reduced modulo `2^nbits` open the carrier as `CheckStr`, the
payload's `nbits`-wide numerals sit between the markers, and the key numerals
close it as `FlagStr`. Decoding finds `FlagStr`, unpacks the numerals before
it and verifies `CheckStr`.

The `-i` path reproduces CPython's `random.seed(str)`, including the 64-bit
seed-word order, and was verified against CPython 3.14 draws. Three fixtures
cover the original, `-i` and `-i --custom-range` (`nbits=6`) modes with a
shared 66-byte payload.

The fixtures come from the vendor's `pdf_algo.PDF_stego` embed driven by a
Python harness. The vendor CLI shells out to `qpdf` to uncompress and recompress
the content stream; because `qpdf` is not installed those copy-equivalent steps
were patched. The vendor's own `PDF_stego.extract` returned each payload
byte-for-byte.

### MobiStego

Shipped in the working tree as `MobiStego Extract`. The Android app writes two
LSBs per RGB channel with an optional AES layer and downsamples the cover; the
fixtures were produced by the vendor LSB2bit classes through a Java harness,
not by this runtime.

### stegpy video

Shipped in the working tree as the `Video` carrier option on `Stegpy Extract`.
stegpy master decodes its host to RGB frames and writes one bit into the order
of the (1,2) and (2,1) luminance DCT coefficients of each 8x8 block, repeating
each bit nine times. CipherFlow demuxes the MP4 sample table and uses the
browser's WebCodecs H.264 decoder, so it works in Chromium and reports a clear
error where `VideoDecoder` is unavailable. stegpy always writes its output as
MP4; re-encoded MKV, WebM and AVI carriers are not demuxed here.

## Skipped

- **OpenPuff** — carrier layer is closed even though libObfuscate source is
  published; the other video/FLV/PDF route.
- **StegoApp, QuickStego, SSuite Picsel** — closed or custom insertion methods.
- **CryptoStego v3** — current release is a neural-network codec (AGPL plus
  model files); only the older v1.8 LSB/DCT mode is rule-based.
- **PixelKnot** — an F5 clone for Android; the F5 op already covers the
  interesting part.
- **StegoForge** — a 20-method toolkit, not one carrier format.
- **StegoVeritas, zsteg, stegdetect** — detectors/steganalysis, not payload
  formats.
- **AppendX** — plain EOF append, no vendor framing to reproduce.

## Recommended order

1. **MobiStego** — only if mobile-app coverage is wanted; the fixture harness is
   the expensive part.

No other entry here is worth the fixture cost: with `pdf_hide` shipped the
project has two independent PDF text-layer formats, a second PDF format is
redundant, and the rest are closed formats or video codecs the worker cannot
decode reliably.

## Caveats

- The AVI/FLV framing details were not documented in StegX's README; they were
  read from the vendor source before implementation.
- StegX (Heisenberk) and PDFStego are GPL-3, so reimplementing from the
  documented format matters more than with the MIT tools.
- The two StegX projects are unrelated; keep the vendor name in the operation
  description if either is added.
- No vendor tool was run and no fixture was produced for the remaining
  candidates above. The completed JSteg-Shell, StegX, Steg, PDFStego and
  pdf_hide entries are backed by fixtures; JSteg-Shell's Shell wrapper and
  pdf_hide's carrier are harness-built rather than GUI-produced (pdf_hide
  because `qpdf` is not installed).

## Sources

- <https://github.com/Heisenberk/StegX>
- <https://github.com/Delta-Sec/StegX>
- <https://github.com/offdev/zwsp-steg-js>
- <https://github.com/geezee/steg>
- <https://github.com/aagallag/PDFStego>
- <https://github.com/ncanceill/pdf_hide>
- <https://github.com/paspao/MobiStego>
- <https://www.darkside.com.au/gifshuffle/>
- <https://github.com/ragibson/Steganography>
- <http://www.heinz-repp.onlinehome.de/Hide4PGP.htm>
- <https://github.com/drkatnz/diit>
- <https://sourceforge.net/projects/hide-in-picture/>
- <https://github.com/izcoser/stegpy>
- <https://daniellerch.me/stego/intro/tools-en>
- Provos & Honeyman, *Detecting Steganographic Content on the Internet* (2001)
