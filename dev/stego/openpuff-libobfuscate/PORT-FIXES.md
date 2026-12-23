# Portability fixes in the vendored libObfuscate source

The C sources under `src/` and `include/` come from `tweqx/libObfuscate` at commit
`4fe7c5a9c3e19606d05a1bed39ce01d06c27eade` (see `README.md`, `COPYING` and
`LICENSE-EmbeddedSW.txt`).

One local portability change was needed for the wasm32 build with `clang -Oz`:

- `Mars.c`, `Rc6.c`, `Twofish.c`, `Cast256.c`, `Serpent.c`, `Saferp.c` and `Frog.c`
  originally defined `rotl`/`rotr` as raw shifts such as
  `((unsigned)(x) << (y) | (unsigned)(x) >> (32 - (y)))`. A variable rotation count
  of 0 or 32 makes the shift undefined in C. Clang 23 at `-O1`/`-Oz` then miscompiles
  MARS and RC6 (20-key encrypt/decrypt tests fail intermittently; `-O0` passes).
  Each macro now calls a masked 32-bit rotate helper (`cf_rotl32`/`cf_rotr32`) with
  the same modulo-32 behavior as an x86 rotate instruction.

No algorithm logic, tables or round structure was changed. `Multi` known vectors,
`CSPRNG` and `Scramble` remain unchanged, and the bridge self-test exercises the
full 16-cipher chain.
