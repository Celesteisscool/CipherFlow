# CipherFlow

An offline **node-based CyberChef** editor: drop operations onto a canvas, wire them into a
graph, and run several inputs through the chain. Everything — the engine, the operations, the
steganography decoders, the symbol art — runs locally in web workers. Nothing is uploaded.

The app is three pages plus a shared `assets/` folder. The root `index.html` is the Simple
page: paste something and **Run Magic** tries the whole library on it. The node editor is
`Advanced/index.html`, which carries the canvas, the palette and the operation catalogue;
`Simple/index.html` is a redirect kept for the old URL. The CyberChef worker, its operation
modules, the symbol alphabets, the test plan, the Bad Apple video and the DOOM engine are
fetched from `assets/` the first time a feature needs them, then cached by the browser. There
is nothing to install and no CDN, and once those files are cached the app works offline.

**Live site:** <https://cipherflow.org/>

## What's in it

- **785 operations.** CyberChef 11.5.0's catalogue, plus 246 operations recreated in the style
  of dCode and CacheSleuth and 35 extractors for real steganography tools' carriers. Every
  operation argument gets its own port, so a key, IV, password, number or dropdown can be typed
  in or wired from another node.
- **Bundles and functions.** A bundle carries a list on one wire; operations downstream run once
  per entry, arguments zip or broadcast, and Compact / Expand / Pick / Fork build and split the
  lists. Functions are graphs of your own with up to 32 inputs and 32 outputs, placeable like
  any other node and saved inside the graph file.
- **Magic.** Wire data in and Magic sweeps the whole library over it — every Caesar shift
  included, minus a short removal list for noise, checksums and non-deterministic output —
  scores the results, and ranks them; click a row to send that result downstream.
- **357 symbol alphabets and 12,080 glyphs.** Pigpen, the dancing men, Ogham, the Voynich hand,
  Dothraki, Teyvat, Wingdings and the alphabets dCode and CacheSleuth publish art for, searchable
  and filterable by tag. A symbol node is a transcription surface: click tiles to spell a reading,
  or type it in.
- **Steganalysis and steganography.** PNG Chunks, PDF Scan, Image Info, Spectrogram and Audio
  Levels inspect containers and media; the Spectrogram card also takes its own audio file when
  nothing is wired in. The Steganography category reads carriers written by
  OpenStego, JPHide / JPSeek, JSteg, JSteg-Shell, F5, SilentEye, stegpy (including its MP4
  video mode), MobiStego, SNOW, zwsp-steg, Steg, PDFStego, pdf_hide, StegFS, OutGuess,
  StegoShare, WavSteg, HiddenWave, Stegano, wbStego4open, StegCloak, DeepSound, steghide,
  StegoSuite, HStego, MP3Stego, StegX, Gifshuffle, Hide In Picture, Hide4PGP, DIIT, StegoLSB
  and Stegify / Cloacked Pixel / LSBSteg, keeping the recovered file's name where the carrier
  stores one.
- **A verification lab.** Known-answer vectors from CyberChef's own test suite, live probes,
  graph-wiring checks, and a real vendor carrier for every steganography extractor, run from
  the flask button.
- **Examples.** Ready-made graphs for Base64, Morse, JWTs, AES, symbol alphabets and a
  steganography gallery with carriers from the tools above.
- **DOOM in Silly Stuff.** The shareware DOOM (Episode 1) runs in a card of its own: press
  Start, then click the screen and play. Nothing is wired in or out — it is there for the fun of it.

The **?** in the node list opens the full reference, and a seven-step tour walks through the
canvas the first time the page is opened.

## Run it locally

Serve the repository root over HTTP (opening `index.html` with `file://` does not work, because
the app runs the engine in web workers):

```bash
node dev/serve.mjs 8788
# Simple:      http://127.0.0.1:8788/
# Node editor: http://127.0.0.1:8788/Advanced/
```

Serve the folder, not `index.html` alone: the server must also expose `assets/`, or the engine
worker and its modules will 404.

## Deploy

GitHub Pages publishes the site through `.github/workflows/pages.yml`, which uploads the
repository root as the Pages artifact on every push to `main`; pushing the rebuilt `index.html`,
`Advanced/index.html` and `Simple/index.html` together with `assets/` publishes it. The tracked
`.nojekyll` makes Pages serve the files verbatim instead of running them through Jekyll.
Everything committed to `main` is public at the origin above, so keep working notes out of the
tree.

The node editor shell is **3.86 MB** (1.59 MB Brotli); the root Simple page is about
**14 KB**. `assets/` is about **82 MB** in total, but it is not
one download: the worker is 6.0 MB, the 25 operation modules are about 31.6 MB combined (only
the modules a recipe names are fetched), the symbol art is 25.9 MB in one `glyphs.json` (only
when a symbol alphabet is opened), the test plan is 2.0 MB (only when the lab is opened), the
Bad Apple video is 4.7 MB (only when that node is placed) and the DOOM engine is 5.6 MB (only
when that node is started). GitHub Pages serves all of it compressed, so the first use of each
feature pays for its file once; after that it is cached and runs offline.

## Repository layout

```
index.html            the Simple page (root)
Advanced/index.html   the node editor shell (deployed with assets/)
Simple/index.html     redirect from the old /Simple/ URL to the root
assets/               worker, operation modules, glyph art, test plan, Bad Apple PV, DOOM engine
dev/app.js            UI source: canvas, nodes, wiring, run loop
dev/styles.css        UI source: styles
dev/simple.js         UI source: the Simple page
dev/simple.css        UI source: Simple page styles
dev/magic-core.js     Magic scoring and ranking, shared by both pages
dev/magic-identify.js signature hints used by Magic
dev/share-link.js     share-link encoding, shared by both pages
dev/dcode/            recreated dCode/CacheSleuth operations (payload + runtime + ops)
dev/stego/            steganography extractors, decoders and tool fixtures
dev/symbols/          symbol alphabets: shipped glyph art, tag vocabulary, source verifier
dev/build.mjs         writes index.html, Advanced/index.html, Simple/index.html and assets/
                      from the sources and extracted worker
dev/gen-meta.mjs      builds the operation catalogue + test plan
dev/fetch-inputs.mjs  reconstructs the two extracted build inputs
dev/serve.mjs         tiny dev static server (dev only, not part of the app)
dev/collect-*.mjs     scripts that collect the operation fixtures/tests used by gen-meta
dev/chess.js          pure chess rules for the Chess node; dev/chess.test.mjs checks them
dev/testregister-stub.mjs
```

## Rebuilding the pages

The build reads two extracted inputs that are generated from a CyberChef 11.5.0 production
build and are **not committed** (they are large and reproducible):

- `dev/modules/modules/*.js` — the per-operation module dumps
- `/tmp/chefworker.js` — the extracted CyberChef worker (`dev/build.mjs` requires it)

`dev/fetch-inputs.mjs` writes both. It takes a real prod build when one is on disk
(`CYBERCHEF_PROD`, else `node_modules/cyberchef/build/prod`) and otherwise reconstructs them
from the committed `assets/` tree, which is that same build — so a fresh clone can build.

Generated files that are also not committed: `dev/cc-tests.json` (from `collect-entry.mjs`),
`dev/meta.json` and `dev/testplan.json` (from `gen-meta.mjs`).

```bash
npm install
node dev/fetch-inputs.mjs    # -> dev/modules/modules/*.js, /tmp/chefworker.js
node dev/collect-entry.mjs   # -> dev/cc-tests.json
node dev/gen-meta.mjs        # -> dev/meta.json, dev/testplan.json (rerun after op/arg changes)
node dev/build.mjs           # -> index.html, Advanced/index.html, Simple/index.html, assets/
```

The release number lives in `package.json` as `w.x.y.z` and `dev/build.mjs` writes it into
the rebuilt pages; never edit the number in a built page.

## Checks

There is no general test suite (`npm test` is a stub). The checks that exist:

```bash
node dev/chess.test.mjs                 # perft, FEN round-trips, replay, illegal moves
node dev/dcode/selftest.mjs [filter]    # known answers + encode/decode roundtrips
node dev/stego/selftest.mjs             # extractor fixtures, roundtrips, file names
node dev/stego/hstego-selftest.mjs      # HStego HS2 primitives and header vectors
node dev/stego/hstego-spatial-selftest.mjs
node dev/stego/hstego-jpeg-selftest.mjs
node dev/symbols/verify-source.mjs [slug ...] [--dcode]
node dev/magic-bench.mjs [--sample N]   # headless Magic corpus benchmark, top-1 / top-3
node dev/stego/browser-test.mjs         # Playwright: real nodes against tool carriers
node dev/stego/live-test.mjs            # the same against the deployed site
```

`verify-source.mjs` fetches each glyph from the source that publishes it; CacheSleuth
mismatches fail the run, while dCode pages drift and `--dcode` findings are informational.

## License

CipherFlow is free software: you can redistribute it and/or modify it under the
terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See [`LICENSE`](LICENSE) for the full text and [`NOTICE`](NOTICE) for
third-party acknowledgements.

Source: <https://github.com/Celesteisscool/CipherFlow>

## Credits

Built on [CyberChef](https://github.com/gchq/CyberChef) (Apache-2.0). Some operation
behaviour was modelled on [dCode](https://www.dcode.fr/) and
[CacheSleuth](https://www.cachesleuth.com/) for reference. The Magic scorer's common
English word list comes from [SCOWL](http://wordlist.aspell.net/) (permissive; see
[`NOTICE`](NOTICE)).
