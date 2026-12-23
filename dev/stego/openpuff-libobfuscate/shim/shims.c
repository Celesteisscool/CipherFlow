/* Minimal freestanding libc shims for the libObfuscate wasm32 build.
 * The allocator grows linear memory and reuses freed blocks, so a 2 MB payload
 * and repeated calls on one instance do not exhaust memory. */

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

void *memset(void *dst, int c, size_t n) {
    unsigned char *p = (unsigned char *)dst;
    while (n--) *p++ = (unsigned char)c;
    return dst;
}

void *memcpy(void *dst, const void *src, size_t n) {
    unsigned char *d = (unsigned char *)dst;
    const unsigned char *s = (const unsigned char *)src;
    while (n--) *d++ = *s++;
    return dst;
}

void *memmove(void *dst, const void *src, size_t n) {
    unsigned char *d = (unsigned char *)dst;
    const unsigned char *s = (const unsigned char *)src;
    if (d < s) {
        while (n--) *d++ = *s++;
    } else {
        d += n;
        s += n;
        while (n--) *--d = *--s;
    }
    return dst;
}

int memcmp(const void *a, const void *b, size_t n) {
    const unsigned char *p = (const unsigned char *)a;
    const unsigned char *q = (const unsigned char *)b;
    while (n--) {
        if (*p != *q) return (int)*p - (int)*q;
        p++;
        q++;
    }
    return 0;
}

size_t strlen(const char *s) {
    const char *p = s;
    while (*p) p++;
    return (size_t)(p - s);
}

/* ---- growable, reusable block allocator ------------------------------- */

extern unsigned char __heap_base;

typedef struct CFBlock {
    uint32_t size;        /* total block bytes, including this 16-byte header */
    uint32_t magic;       /* CF_BLOCK_MAGIC while allocated, 0 while free */
    struct CFBlock *next; /* free-list link */
    uint32_t pad;
} CFBlock;

#define CF_BLOCK_MAGIC 0x4346424Cu
#define CF_HEADER 16u
#define CF_MIN_SPLIT (CF_HEADER + 16u)

static CFBlock *cf_free_list = 0;
static uintptr_t cf_heap_end = 0;

typedef char cf_block_size_check[(sizeof(CFBlock) == CF_HEADER) ? 1 : -1];

static uintptr_t cf_align16(uintptr_t value) {
    return (value + 15u) & ~(uintptr_t)15u;
}

static int cf_ensure_memory(uintptr_t needed_end) {
    uintptr_t memory_end = (uintptr_t)__builtin_wasm_memory_size(0) << 16;
    if (needed_end <= memory_end) return 1;
    uintptr_t pages = (needed_end - memory_end + 65535u) >> 16;
    if (pages == 0 || pages > 65535u) return 0;
    size_t result = __builtin_wasm_memory_grow(0, (size_t)pages);
    if (result == (size_t)-1) return 0;
    return 1;
}

static CFBlock *cf_take_free(uint32_t need) {
    CFBlock **link = &cf_free_list;
    while (*link) {
        CFBlock *block = *link;
        if (block->size >= need) {
            *link = block->next;
            block->next = 0;
            if (block->size >= need + CF_MIN_SPLIT) {
                CFBlock *rest = (CFBlock *)((uint8_t *)block + need);
                rest->size = block->size - need;
                rest->magic = 0;
                rest->next = cf_free_list;
                rest->pad = 0;
                cf_free_list = rest;
                block->size = need;
            }
            return block;
        }
        link = &block->next;
    }
    return 0;
}

void *malloc(size_t n) {
    if (n > 0x7ffffff0u) return 0;
    uint32_t payload = (uint32_t)(n ? n : 1u);
    uint32_t aligned = (payload + 15u) & ~15u;
    if (aligned < payload) return 0;
    uint32_t need = CF_HEADER + aligned;
    if (need < CF_HEADER) return 0;

    CFBlock *block = cf_take_free(need);
    if (!block) {
        if (!cf_heap_end) {
            cf_heap_end = cf_align16((uintptr_t)&__heap_base);
        }
        uintptr_t block_addr = cf_heap_end;
        uintptr_t next = block_addr + need;
        if (next < block_addr) return 0;
        if (cf_heap_end && next == block_addr) return 0;
        if (!cf_ensure_memory(next)) return 0;
        cf_heap_end = next;
        block = (CFBlock *)block_addr;
        block->size = need;
        block->next = 0;
        block->pad = 0;
    }
    block->magic = CF_BLOCK_MAGIC;
    return (uint8_t *)block + CF_HEADER;
}

void free(void *ptr) {
    if (!ptr) return;
    CFBlock *block = (CFBlock *)((uint8_t *)ptr - CF_HEADER);
    if (block->magic != CF_BLOCK_MAGIC || !block->size) return;
    block->magic = 0;
    block->next = 0;
    uintptr_t start = (uintptr_t)block;
    uintptr_t end = start + block->size;

    if (end == cf_heap_end) {
        cf_heap_end = start;
        /* Reclaim any free blocks that now touch the top of the heap. */
        int merged = 1;
        while (merged) {
            merged = 0;
            CFBlock **link = &cf_free_list;
            while (*link) {
                CFBlock *free_block = *link;
                uintptr_t free_end = (uintptr_t)free_block + free_block->size;
                if (free_end == cf_heap_end) {
                    cf_heap_end = (uintptr_t)free_block;
                    *link = free_block->next;
                    merged = 1;
                    break;
                }
                link = &free_block->next;
            }
        }
        return;
    }

    block->next = cf_free_list;
    cf_free_list = block;
}

void *calloc(size_t count, size_t size) {
    if (count && size > 0x7ffffff0u / count) return 0;
    size_t total = count * size;
    void *ptr = malloc(total);
    if (ptr) memset(ptr, 0, total);
    return ptr;
}

/* The library's random-autoseed path reads /dev/random; it is not exported or
 * used by the bridge. Keep link-time stubs so the unused object still links. */
struct SHIM_FILE {
    int unused;
};
static struct SHIM_FILE shim_file;

FILE *fopen(const char *path, const char *mode) {
    (void)path;
    (void)mode;
    return &shim_file;
}

size_t fread(void *ptr, size_t size, size_t count, FILE *stream) {
    (void)ptr;
    (void)size;
    (void)count;
    (void)stream;
    return 0;
}

int fclose(FILE *stream) {
    (void)stream;
    return 0;
}
