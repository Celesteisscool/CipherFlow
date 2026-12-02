# Steganography tool candidates for CipherFlow — feasibility research

Date: 2026-11-27
Updated: 2026-12-01
Status: research plus implementation status. All shipped operations are
**extraction-only**; CipherFlow does not hide data.

> **2026-12-01 update:** JSteg-Shell extraction shipped in 1.0.4.5 as
> `JSteg-Shell Extract`. The JSteg note below records the earlier state; see
> [the live shortlist](stego-tools-candidates.md) for current status.
Scope: which stego tools are now in the **Steganography** category, how they
were built, and what is still missing.

---

## 1. Where the project stands

`dev/stego/ops.mjs` now ships **14 extraction operations**:

| Operation | Carrier | Needs | Fixtures |
| --- | --- | --- | --- |
| OpenStego Extract | PNG / BMP / GIF / JPEG | optional password, DES or AES + GZIP | 2 |
| JPHide / JPSeek Extract | JPEG | passphrase, Blowfish + LZO | 3 |
| JSteg Extract | JPEG | none | 1 |
| F5 Extract | JPEG | password (default `abc123`) | 1 |
| SilentEye Extract | BMP / WAV / JPEG | settings and optional passphrase, AES/zlib | 8 |
| Stegpy Extract | PNG / BMP / WebP / WAV / JPEG | optional password, Fernet | 9 |
| SNOW Extract | plain text | optional password and `-C`, ICE/Huffman | 4 |
| StegFS Extract | StegFS volume image | path + password | 4 |
| OutGuess Extract | JPEG | key (empty = default), `-e` | 5 |
| StegoShare Extract | PNG set (ZIP or single) | optional password | 3 |
| WavSteg Extract | WAV | LSBs per sample + byte count | 4 |
| DeepSound Extract | WAV / FLAC / APE | password + optional file name/index | 17 |
| Steghide Extract | JPEG / BMP / WAV / AU | passphrase, libmcrypt cipher set | 40 |
| Stegify/CloackedPixel/LSBSteg Extract | PNG / BMP | Tool selector; Cloacked Pixel password | 3 |

Shared pieces already in the tree:

- `dev/stego/jpeg-coeff.js` — vendored jpeg-js decoder that keeps the quantised
  DCT coefficients. JPHide, JSteg, F5, OutGuess, SilentEye's JPEG path and
  steghide's JPEG path use it.
- `dev/stego/flac-decode.js` — stand-alone RFC 9639 FLAC decoder (8–32-bit,
  mono/stereo, independent, left-side, right-side and mid-side frames).
- `dev/stego/ape-decode.js` — Monkey's Audio format 3990 decoder based on the
  MIT `ape-rs` implementation (8/16/24-bit, mono/stereo, silence and
  pseudo-stereo flags), with the licence notice retained.
- `dev/stego/snow-huffman.js`, `blowfish-tables.js`, `tier2-tables.js`,
  `tier3-tables.js` — SNOW's Huffman layer and the AES/Blowfish/other cipher
  tables used by SilentEye, Stegpy and steghide.
- `dev/stego/runtime.js` — import-free helpers serialised into the worker.
  WAV/RIFF, BMP palette, audio and image decoding live here.
- `dev/stego/payload.mjs` — builds the `CipherFlowStego` worker module. It now
  takes per-op `inputType`/`outputType`; SNOW is `string → string`, everything
  else is `ArrayBuffer → byteArray`.
- `dev/stego/selftest.mjs` — Node known-answer and round-trip checks:
  **339/339 passing** at this revision.
- `dev/stego/browser-test.mjs` — worker-level checks: **104/104 passing**.
- `dev/stego/fixtures/manifest.json` — **104 fixtures**, with the exact vendor
  command, version and licence for each one.

Two constraints still shape new work:

1. **Fixtures must come from the real vendor tool**, not from a hand-written
   carrier, or the "known answer" proves nothing. Vendor-produced carriers are
   recorded in the manifest; the recent DeepSound fixtures follow that rule.
2. **Operation bodies are serialised into worker text** — no imports. Only
   helpers already inside `runtime*.js` (or new runtime files) are available.

---

## 2. Shipped candidates

### 2.1 JSteg — DONE
- JPEG DCT carrier; no password. Five bits give the length-field width, then the
  length, then the file bytes.
- Reuses the existing coefficient scan. One op, one fixture.
- JSteg-Shell's filename and RC4-40 layer is now handled by the separate
  `JSteg-Shell Extract` operation added in 1.0.4.5; see the live shortlist.

### 2.2 SNOW — DONE
- Text carrier; trailing whitespace groups of up to seven spaces carry three
  bits each, with a tab as the start marker.
- Supports the optional ICE 1-bit CFB password and SNOW's Huffman `-C` mode.
- `payload.mjs` now passes `string` both in and out, so the earlier blocker is
  gone. Four fixtures, including compressed and encrypted cases.

### 2.3 WavSteg / stego-lsb — DONE
- WAV PCM LSB carrier. The shared RIFF/WAVE parser reads 8-, 16-, 24- and
  32-bit integer PCM, including `WAVE_FORMAT_EXTENSIBLE`.
- Takes the LSBs per sample and byte count used when hiding; no password or
  length field. Four fixtures.

### 2.4 F5 — DONE
- Faithful port of the original GPL F5 format, not the incompatible MIT
  `f5stegojs` format.
- Password-seeded Java SHA1PRNG permutation, XOR-padded 32-bit header, matrix
  coding, DC/zero skipping. Default password is `abc123`, as in `f5.jar`.
- One fixture.

### 2.5 SilentEye 0.4.x — DONE (BMP, WAV and JPEG)
- BMP/WAV LSB plug-ins: 1–6 bits, channel/colour selection, INLINE/EQUI
  distribution, top/bottom/signature headers, AES-128/256-CBC + zlib.
- JPEG plug-in: luminance-interval hiding with the MD5(passphrase) table seed.
- Eight fixtures cover the carriers and settings that were practical to vendor.

### 2.6 stegpy (stegv3) — DONE
- PNG, BMP, WebP, WAV and JPEG carriers; first carrier value gives the bit
  count; optional Fernet layer (PBKDF2-HMAC-SHA256, AES-128-CBC).
- GIF is explicitly refused, as stegpy itself does. Nine fixtures.

### 2.7 OutGuess 0.2–0.4 — DONE
- The earlier note expected 0.4 to need a separate operation. In practice 0.4
  kept the 0.2 carrier format, so the same operation covers it; the description
  says so.
- Key-seeded RC4 iterator, 16-bit header seed/length, optional `-e` error
  correction. Five fixtures.

### 2.8 steghide — DONE
- JPEG, BMP, WAV and AU carriers.
- Rebuilds the passphrase-seeded lazy Fisher–Yates permutation, the 24-bit
  header, and the libmcrypt cipher matrix: rijndael-128/192/256, Twofish,
  Blowfish, CAST-128/256, DES, Triple DES, RC2, XTEA, Serpent, SAFER-SK64/128,
  Threeway, Loki97, GOST, SAFER+, ArcFour, Panama, WAKE and Enigma, in the
  modes steghide writes.
- Optional zlib and CRC32. Forty fixtures, the largest set in the project.

### 2.9 DeepSound — DONE for WAV, FLAC and APE
- DeepSound's 26-byte header sits in the low nibbles of raw PCM bytes; the
  decoder scans the first 352,800 PCM bytes one byte at a time.
- WAV is read directly. FLAC and APE are decoded losslessly in the worker, then
  the same header scan runs.
- Both header versions: DSCF (2.0) zero-pads the ASCII password to a 32-byte
  AES key; DSC2 (2.1+) uses SHA-256 of the UTF-16LE password and verifies it
  with SHA-1 of the key encrypted under AES-256-CBC with itself.
- File entries are DSSF records; encrypted entries use AES-256 ECB without
  padding. A carrier can hold several files; the op takes a name or 1-based
  index, with blank meaning "the only file".
- Seventeen fixtures include normal and AES carriers, WAV, 16-bit FLAC/APE,
  24-bit FLAC/APE, and 24-bit + AES FLAC/APE.

#### DeepSound details worth keeping

- **24-bit support is real.** The vendor `WavFile` accepts 24-bit PCM; a
  vendor-produced 24-bit stereo carrier was transcoded to FLAC and APE, and
  both extract the payload. The 24-bit path also exposed two real decoder bugs:
  FIXED subframes were reading the residual before the warm-up samples
  (`8c98add`), and MID_SIDE frames were widening the mid channel as well as the
  side channel (`73d7387`). Both are fixed and verified against `flac -d`.
- **24-bit + AES is supported by the official engine.** `Steganography.dll`
  2.3.2606.28 encoded a 24-bit stereo carrier with `deepsound-pass`, analyzed
  it, and its own decoder returned the 256-byte payload byte-for-byte.
- **Multichannel FLAC/APE is not a valid DeepSound carrier.** DeepSound's
  `WavFile` requires `FormatTag == 1`, while FLAC needs
  `WAVE_FORMAT_EXTENSIBLE` above two channels; the APE 3990 codec is mono/stereo
  only (`mac` rejects six channels with error 1002). The worker's FLAC decoder
  can decode 6-channel 24-bit FLAC byte-exactly against `flac -d`, but shipping
  it as a DeepSound fixture would claim a carrier DeepSound cannot read.
- **Real-song test.** A 4:31 public-domain Chopin recording was converted to
  44.1 kHz/16-bit stereo, given a 512 KB payload by the official engine, and
  exported to FLAC (`flac -5`) and APE (`mac -c2000`). Both extract the payload
  exactly (FLAC 2,987 ms / 197 MB RSS; APE 11,179 ms / 225 MB RSS in Node), and
  both reference decoders reproduce the carrier's 47,890,656-byte PCM.
  The 46 MB source and 12 MB exports are not committed.
- **APE export caveat.** The old `mac` 3.99 build segfaults on a WAV containing
  a LIST chunk. Stripping metadata to a canonical WAV (PCM verified identical)
  makes the export work. This is a tool quirk, not a decoder issue.
- **Not done:** DeepSound MP3 (it is not a DeepSound output format), any
  encoding/hiding support, and a committed small MID_SIDE regression fixture.
  The real-song test is currently the only MID_SIDE coverage.

### 2.10 Stegify / Cloacked Pixel / LSBSteg — DONE
- One operation, **Stegify/CloackedPixel/LSBSteg Extract**, with a Tool selector
  for the three RGB-LSB families. It is extraction-only like the rest.
- **Stegify v1.2:** the first five pixels hold a 30-bit quarter count, two bits
  per R/G/B channel, followed by the file in x-then-y order. No signature or
  password.
- **Cloacked Pixel:** scanline RGB order; a native little-endian encrypted
  length, then a 16-byte IV and AES-256-CBC ciphertext. The key is
  SHA-256(password) and the plaintext is PKCS#7-padded to 32 bytes. The password
  is required.
- **LSBSteg:** a 64-bit big-endian length then the file bytes, MSB first, in
  OpenCV BGR order. It moves to the next bit plane when one is exhausted and has
  no password.
- Three fixtures share a 256-byte payload and cover all three tools, including
  a wrong-password rejection for Cloacked Pixel.
- **Fixture caveat:** Stegify and LSBSteg carriers came from the vendor tools.
  Cloacked Pixel is Python 2 upstream, so its carrier was made with a syntax- and
  bytes-only Python 3 copy of the same LSB/AES code; the manifest records this.
- **Coverage caveat:** LSBSteg is fixture-tested with PNG only. Its BMP path is
  implemented through the shared image decoder but has no committed fixture. A
  200,000-byte Stegify/LSBSteg stress test verified the multi-plane path in Node;
  those carriers are not committed.

### 2.11 Earlier operations, still shipped
OpenStego, JPHide/JPSeek, StegFS and StegoShare predate this research note and
remain extraction-only. Their formats and fixture provenance are unchanged.

---

## 3. Not shipped

### 3.1 wbStego4open — partial only
Plaintext BMP mode is feasible; the protected/Blowfish mode is not publicly
decryptable. Not implemented, because a decoder for the protected mode would be
guesswork and the plaintext mode is niche.

### 3.2 MP3Stego — XL, still out of scope
Needs an MP3 layer III decoder plus the bit-reservoir embedding path. Not a
candidate for an incremental addition.

### 3.3 Closed or undocumented formats
OpenPuff, QuickStego, SSuite Picsel, CryptoStego, StegoApp and S-Tools remain
not honest targets: their carrier layers are closed or undocumented. zsteg and
binwalk are analysers over arbitrary files, not single-format decoders; they
belong in the Help text's "native tools" sentence, not as nodes.

---

## 4. Shared plumbing

| Need | Status |
| --- | --- |
| Per-op input/output types in `dev/stego/payload.mjs` | DONE (SNOW uses `string → string`) |
| Minimal WAV/RIFF parser | DONE (8/16/24/32-bit integer PCM, extensible) |
| BMP palette-index reader | DONE |
| Rijndael/AES, Blowfish and related cipher ports | DONE |
| JPEG coefficient scan | DONE |

Nothing in the original plumbing table is still blocking a candidate. The
remaining work is coverage, not infrastructure.

---

## 5. Recommendation

The five originally recommended additions — JSteg, SNOW, WavSteg, F5 and
steghide — are all shipped, as are SilentEye, Stegpy, OutGuess 0.4, DeepSound
FLAC/APE and the Stegify/Cloacked Pixel/LSBSteg group. There is no high-value
extraction target left on this list.

If more work is wanted, in order:

1. **Add a small MID_SIDE FLAC regression fixture.** The real-song test found a
   real decoder bug, but the committed fixtures use left/right-side coding and
   would not catch a regression.
2. **Test a full-length AES carrier.** The 24-bit AES fixtures are short; a
   long encrypted stream would exercise the AES path across thousands of
   entries.
3. **wbStego plaintext BMP** only if there is actual demand; skip the protected
   mode.
4. **Do not add MP3Stego** or more closed-format decoders just to grow the list.

---

## 6. Licensing / fixture notes

- JSteg: original code is old/PDS; treat the paper-faithful port as clean-room
  and document it.
- SNOW: Apache-2.0 — safe.
- F5: GPL (original); `f5stegojs` is MIT but wire-incompatible, so it was not
  used.
- SilentEye: GPL-3. stegpy: MIT. steghide: GPL-2. zsteg: MIT.
- DeepSound: closed source. The format knowledge is reverse-engineered, and the
  fixtures are vendor-produced; FLAC uses RFC 9639, APE uses the MIT `ape-rs`
  port with its notice.
- Stegify: MIT. LSBSteg: MIT. Cloacked Pixel: no licence stated in its
  repository; its fixture was produced by the compatibility copy described in
  the manifest.
- Fixtures: vendor binary/class output, recorded in
  `dev/stego/fixtures/manifest.json` with the exact command and version. No
  hand-written carriers for known-answer tests. The one compatibility-copy
  fixture is called out above and in the manifest.
- The 24-bit DeepSound fixtures were made with `flac 1.5.0 -5` and a Monkey's
  Audio 3.99 `mac -c2000`; the source 24-bit WAVs are not committed. The
  encrypted fixtures use the vendor-engine password `deepsound-pass` and a
  256-byte payload.

---

## 7. Verification at this revision

- `node dev/stego/selftest.mjs` → 339/339 passed.
- `node dev/stego/browser-test.mjs` → 104/104 passed.
- `node dev/chess.test.mjs`, `node dev/dcode/selftest.mjs` and the symbol
  verifier are unaffected by the stego work and were not rerun for this note.
- `npm test` is an intentional stub that exits 1; it is not a test suite.

---

*Working note, tracked since 2026-11-30. Every tracked file is published.*
