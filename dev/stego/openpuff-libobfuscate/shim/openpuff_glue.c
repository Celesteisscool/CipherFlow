/* C ABI helpers exported by the libObfuscate wasm32 bridge.
 *
 * The upstream libObfuscate symbols are renamed with -D flags while compiling
 * these vendored sources (for example Multi_setkey -> libObfuscate_Multi_setkey).
 * This file wraps them with flat pointer/length helpers, zero-pads every password
 * to 32 bytes, and returns OBFUNC_RETV status codes. Callers pass fresh context
 * storage from cf_alloc() to each Multi operation; the JS bridge frees it after
 * one encrypt/decrypt call. */

#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "CommonDef.h"
#include "CSPRNG.h"
#include "Multi.h"
#include "Scramble.h"

/* Undo the build-time renames so the exported helper names match the bridge API. */
#undef Multi_setkey
#undef Multi_CBC_encrypt
#undef Multi_CBC_decrypt
#undef Scramble_seed
#undef Seg_scramble
#undef Seg_descramble
#undef Scramble_end
#undef CSPRNG_set_seed
#undef CSPRNG_get_byte
#undef CSPRNG_get_word
#undef CSPRNG_get_dword
#undef CSPRNG_array_init

void *cf_alloc(uint32_t size) {
    return malloc((size_t)size);
}

void cf_free(void *ptr) {
    free(ptr);
}

uint32_t cf_multi_ctx_size(void) {
    return (uint32_t)sizeof(MULTI_DATA);
}

uint32_t cf_scramble_ctx_size(void) {
    return (uint32_t)sizeof(SCRAMBLE_DATA);
}

uint32_t cf_csprng_ctx_size(void) {
    return (uint32_t)sizeof(CSPRNG_DATA);
}

static uint32_t copy_password(uint8_t out[MAX_PASSW_SIZE], const uint8_t *src,
                              uint32_t len) {
    memset(out, 0, MAX_PASSW_SIZE);
    if (!src && len > 0) return OBFUNC_INVALID;
    if (len > MAX_PASSW_SIZE) return OBFUNC_INVALID;
    if (len > 0) memcpy(out, src, len);
    return OBFUNC_OK;
}

uint32_t Multi_setkey(uint8_t *ctx, const uint8_t *ivs, const uint8_t *passw1,
                      uint32_t passw1Len, const uint8_t *passw2,
                      uint32_t passw2Len, uint32_t nonce) {
    if (!ctx || !ivs) return OBFUNC_INVALID;
    uint8_t a[MAX_PASSW_SIZE];
    uint8_t b[MAX_PASSW_SIZE];
    uint32_t status = copy_password(a, passw1, passw1Len);
    if (status != OBFUNC_OK) return status;
    status = copy_password(b, passw2, passw2Len);
    if (status != OBFUNC_OK) return status;
    libObfuscate_Multi_setkey((MULTI_DATA *)ctx, ivs, a, b, nonce);
    return OBFUNC_OK;
}

uint32_t Multi_CBC_encrypt(uint8_t *ctx, uint32_t len, uint8_t *buf) {
    if (!ctx || !buf) return OBFUNC_INVALID;
    return (uint32_t)libObfuscate_Multi_CBC_encrypt((MULTI_DATA *)ctx, len, buf,
                                                    0, 0, 0, 0);
}

uint32_t Multi_CBC_decrypt(uint8_t *ctx, uint32_t len, uint8_t *buf) {
    if (!ctx || !buf) return OBFUNC_INVALID;
    return (uint32_t)libObfuscate_Multi_CBC_decrypt((MULTI_DATA *)ctx, len, buf,
                                                    0, 0, 0, 0);
}

uint32_t Scramble_seed(uint8_t *ctx, uint32_t len, const uint8_t *passw,
                       uint32_t passwLen, uint32_t nonce) {
    if (!ctx) return OBFUNC_INVALID;
    uint8_t p[MAX_PASSW_SIZE];
    uint32_t status = copy_password(p, passw, passwLen);
    if (status != OBFUNC_OK) return status;
    return (uint32_t)libObfuscate_Scramble_seed((SCRAMBLE_DATA *)ctx, len, p,
                                                nonce);
}

uint32_t Seg_scramble(uint8_t *ctx, uint8_t *buf) {
    if (!ctx || !buf) return OBFUNC_INVALID;
    return (uint32_t)libObfuscate_Seg_scramble((SCRAMBLE_DATA *)ctx, buf, 0, 0,
                                              0, 0);
}

uint32_t Seg_descramble(uint8_t *ctx, uint8_t *buf) {
    if (!ctx || !buf) return OBFUNC_INVALID;
    return (uint32_t)libObfuscate_Seg_descramble((SCRAMBLE_DATA *)ctx, buf, 0,
                                                0, 0, 0);
}

void Scramble_end(uint8_t *ctx) {
    if (ctx) libObfuscate_Scramble_end((SCRAMBLE_DATA *)ctx);
}

void CSPRNG_set_seed(uint8_t *ctx, uint32_t hashEnum, const uint8_t *passw,
                     uint32_t passwLen, uint32_t nonce) {
    if (!ctx) return;
    uint8_t p[MAX_PASSW_SIZE];
    if (copy_password(p, passw, passwLen) != OBFUNC_OK) {
        memset(p, 0, sizeof(p));
    }
    if (hashEnum != SHA512_HASH && hashEnum != SKEIN512_HASH) {
        hashEnum = SHA512_HASH;
    }
    libObfuscate_CSPRNG_set_seed((CSPRNG_DATA *)ctx, (ENUM_HASH)hashEnum, p,
                                 nonce);
}

uint32_t CSPRNG_get_byte(uint8_t *ctx) {
    if (!ctx) return 0;
    return (uint32_t)libObfuscate_CSPRNG_get_byte((CSPRNG_DATA *)ctx);
}

uint32_t CSPRNG_get_word(uint8_t *ctx) {
    if (!ctx) return 0;
    return (uint32_t)libObfuscate_CSPRNG_get_word((CSPRNG_DATA *)ctx);
}

uint32_t CSPRNG_get_dword(uint8_t *ctx) {
    if (!ctx) return 0;
    return (uint32_t)libObfuscate_CSPRNG_get_dword((CSPRNG_DATA *)ctx);
}

void CSPRNG_array_init(uint8_t *ctx, uint32_t max, uint8_t *buf) {
    if (!ctx || !buf) return;
    libObfuscate_CSPRNG_array_init((CSPRNG_DATA *)ctx, max, buf);
}
