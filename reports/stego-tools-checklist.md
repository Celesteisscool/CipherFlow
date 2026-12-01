# New stego targets — short checklist

Date: 2026-11-30 (updated 2026-12-01)
Scope: extraction decoders for the **Steganography** category. None of these
were among the 14 operations already shipped in `dev/stego/ops.mjs` when this
list was written; HiddenWave, Stegano, wbStego4open, StegCloak, StegoSuite,
HStego and MP3Stego have since been implemented, so the list is complete.

Difficulty: **Easy** = small format, no crypto · **Medium** = one carrier plus
light crypto/generators · **Hard** = new codec or several carriers · **XL** =
substantial decoder work.

- [x] **HiddenWave** — **Easy** — <https://github.com/techchipnet/HiddenWave>
  WAV PCM carrier: one payload bit per frame byte, terminated by `###`, no
  password. The vendor encoder/decoder are about 60 lines each, so the main
  work is reusing the existing WAV walk and adding a fixture. Implemented as
  `HiddenWave Extract` on 2026-11-30.

- [x] **Stegano** — **Medium** — <https://github.com/cedricbonhomme/Stegano>
  PNG/BMP LSB (the library also has a WAV path), default RGB raster order with
  an ASCII `<byte-length>:` prefix. The `lsb-set` generator modes (Sieve of
  Eratosthenes, Fibonacci, etc.) add a selector but no crypto. Pure Python,
  GPL-3. Implemented as `Stegano Extract` on 2026-11-30 with the identity,
  triangular, eratosthenes, composite, fibonacci, logarithmic and LFSR orders,
  the shift option and UTF-8/UTF-32LE decoding.

- [x] **wbStego4open** — **Medium** — <https://bailer.at/wbstego/pr_4ixopen.htm>
  Plaintext carriers only: 16/256/24-bit BMP, text/HTML and PDF. Delphi/Kylix
  source is published. The protected Blowfish/Twofish/CAST/AES mode is not
  publicly documented, so scope the op to plaintext carriers. Implemented as
  `wbStego4open Extract` on 2026-11-30: uncompressed 4-, 8- and 24-bit BMPs,
  standard and compatible text/HTML, PDF, even distribution, and protected
  carriers refused. The fixtures come from the vendor 4.3 source core compiled
  with Free Pascal, plus zsteg's public plaintext and protected samples.

- [x] **StegCloak** — **Hard** — <https://github.com/KuroLabs/stegcloak>
  Text carrier: zero-width alphabet, LZUTF8 compression, AES-256-CTR and an
  optional HMAC. Pure JavaScript under MIT. Implemented as `StegCloak Extract`
  on 2026-11-30: the six-code-point alphabet, LZUTF8 decompression, the
  PBKDF2-HMAC-SHA512/AES-256-CTR layer, the optional HMAC-SHA256 and the
  no-encryption mode. Fixtures come from the released 1.1.1 npm package in all
  three modes, including a UTF-8 payload.

- [x] **StegoSuite** — **Hard** — <https://codeberg.org/tob/stegosuite>
  BMP/PNG LSB, GIF colour-table shuffle and JPEG F5 behind an AES-wrapped
  payload with noise-aware pixel selection. Implemented as `StegoSuite Extract`
  on 2026-12-01: the shared three-byte length + zlib DEFLATE payload layer,
  PBKDF2-HMAC-SHA1/AES-256-CTR decryption, BMP/PNG point filtering and
  password-seeded point shuffle, GIFShuffle palette recovery, StegoSuite's F5
  JPEG variant, Auto/manual carrier selection, and message/file output names.
  The sorted-colour-table GIF fallback is not read yet; GIFShuffle is. Fixtures
  come from a headless harness built from the vendor 0.9.4 source, and the
  vendor F5 extractor confirmed the JPEG payload byte-for-byte.

- [x] **HStego** — **XL** — <https://github.com/daniellerch/hstego>
  Adaptive S-UNIWARD for bitmaps and J-UNIWARD for JPEG with syndrome-trellis
  coding. Implemented as `HStego Extract` on 2026-12-01 for the HS2 format:
  scrypt (N=2^18, r=8, p=1) keys, AES-256-EAX header/payload decryption,
  Python-seeded pixel/coefficient ordering, syndrome-trellis extraction,
  PNG/PGM/TIFF spatial and JPEG DCT carriers, Auto/manual carrier selection,
  and the fixed `hstego.payload.bin` output name. The TIFF reader accepts
  uncompressed 8-bit classic TIFFs with grayscale, RGB or RGBA samples, single
  or multiple strips, and ignores alpha; compressed, tiled, 16-bit, palette,
  CMYK and multi-page TIFFs are refused. Hardened on 2026-12-01 with fuzzed
  headers, truncation sweeps, a 64 MiB payload cap, the 100 MiB input cap and
  the spatial/JPEG pixel caps. Fixtures come from HStego 0.6.1
  (`bf71f6e`), including a 509x513 non-MCU-aligned JPEG; the vendor extractor
  read every carrier back byte-for-byte. Plan:
  [HStego Extract — phased implementation plan](hstego-plan.md).

- [x] **MP3Stego** — **XL** — <https://www.petitcolas.net/steganography/mp3stego>
  MPEG-1 Layer III carrier: one payload bit per granule/channel in the parity
  of the side-information `part2_3_length`, selected by a SHA-1(password)
  generator, with a 3DES-EDE-CBC and gzip payload layer. Implemented as
  `MP3Stego Extract` on 2026-12-01 and shipped in 1.0.3.6: only the frame
  headers and side information are read, so no audio decoding or bit-reservoir
  path is needed. Fixtures are the vendor 1.1.19 mono (32 kbps, 70-byte text)
  and stereo (128 kbps, 48-byte binary) carriers; the vendor decoder returned
  both payloads byte-for-byte.

## Skipped

- **Spam Mimic** (<https://www.spammimic.com/>) — no published source or format;
  reproducing its sentence tables would be reverse engineering.
- **OpenPuff, QuickStego, SSuite Picsel, CryptoStego, S-Tools, Camouflage,
  Xiao Steganography** — closed or undocumented carrier layers.
- **StegoForge** (<https://github.com/Nour833/StegoForge>) — a 20-method
  toolkit, not one carrier format to target.

For every checklist item the fixture must come from the real vendor tool or,
where the vendor GUI cannot run headlessly, a harness that uses the vendor's own
source algorithms; the exact command and version are recorded in
`dev/stego/fixtures/manifest.json`, and the operation stays extraction-only.
