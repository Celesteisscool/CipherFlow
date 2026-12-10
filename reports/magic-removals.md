# Magic sweep removals

Operations excluded from the CipherFlow Magic sweep as of 2026-12-10. They are not removed
from the app; each one still exists as a node. The lists live in `dev/magic-core.js` as
`MAGIC_SWEEP_EXCLUDE`, `MAGIC_NONDETERMINISTIC` and `MAGIC_CHECKSUM`, all checked through
`magicSweepExcluded()` in the base, deep and config planners.

Total: **35 operations**.

## Content exclusions — 9

Operations that restate, label or tabulate the input instead of revealing anything.

1. Syntax highlighter
2. ROT47 Brute Force
3. Convert to NATO alphabet
4. To HTML Entity
5. Generate Lorem Ipsum
6. Numberwang
7. From UNIX Timestamp
8. Convert data units
9. CSV to JSON

## Network exclusion — 1

A lookup that can stall the whole sweep on a slow or blocked resolver.

1. DNS over HTTPS

## Non-deterministic output — 15

Operations whose output changes between runs: random generators, key generation, random
salts or IVs, the clock, shuffles and the colour-palette randomiser.

1. Bcrypt
2. Fernet Encrypt
3. Generate ECDSA Key Pair
4. Generate PGP Key Pair
5. Generate RSA Key Pair
6. Generate TOTP
7. Generate UUID
8. Get Time
9. Homophonic Substitution Encode
10. Pseudo-Random Integer Generator
11. Pseudo-Random Number Generator
12. Pseudo-Random Prime Generator
13. Randomize Colour Palette
14. Shuffle
15. XKCD Random Number

## Checksums — 10

Operations that reduce the input to a short fingerprint, leaving nothing for the sweep to
read back.

1. Adler-32 Checksum
2. CRC Checksum
3. Fletcher-8 Checksum
4. Fletcher-16 Checksum
5. Fletcher-32 Checksum
6. Fletcher-64 Checksum
7. Generate all checksums
8. Luhn Checksum
9. TCP/IP Checksum
10. XOR Checksum

## Not removed, only lowered

- `ROT47` — operation prior of −10, applied as a ×0.90 score multiplier.
- `Affine Cipher Decode` and `Affine Cipher Encode` — operation prior of −10, applied as a ×0.90
  score multiplier.
- `Change IP format` — operation prior of −10, applied as a ×0.90 score multiplier; it shows the
  same address in another notation rather than revealing a message.
- `SIGABA` — operation prior of −5, applied as a ×0.95 score multiplier.
- `Book Cipher Decode` — operation prior of −25, applied as a ×0.75 score multiplier; its default
  book is a sample paragraph, so free text with a stray number can read by accident.
- Any `To …` conversion — score cap of 15, below the general encoder cap.
- Other encoders — score cap of 20.
- Hashes such as `MD5`, `SHA2`, `HMAC`, `Generate all hashes` and `Analyse hash` are still swept.
