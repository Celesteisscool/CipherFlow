#ifndef CF_SHIM_STDIO_H
#define CF_SHIM_STDIO_H

#include <stddef.h>

typedef struct SHIM_FILE FILE;

FILE *fopen(const char *path, const char *mode);
size_t fread(void *ptr, size_t size, size_t count, FILE *stream);
int fclose(FILE *stream);

#endif
