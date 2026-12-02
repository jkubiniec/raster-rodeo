// Raster Rodeo's fixed-size adapter for the public-domain minih264 encoder.
#include <stddef.h>
#include <stdint.h>
#define MINIH264_IMPLEMENTATION
#define H264E_SVC_API 0
#define H264E_MAX_THREADS 0
#define H264E_ENABLE_DENOISE 0
#include "minih264e.h"


// Keep this freestanding module independent of a C runtime or WASI imports.
void *memset(void *dst, int value, size_t n) {
    unsigned char *p = dst;
    for (size_t i = 0; i < n; i++) p[i] = (unsigned char)value;
    return dst;
}
void *memcpy(void *dst, const void *src, size_t n) {
    unsigned char *p = dst; const unsigned char *q = src;
    for (size_t i = 0; i < n; i++) p[i] = q[i];
    return dst;
}
void *memmove(void *dst, const void *src, size_t n) {
    unsigned char *p = dst; const unsigned char *q = src;
    if ((uintptr_t)p <= (uintptr_t)q) return memcpy(p, q, n);
    while (n) { --n; p[n] = q[n]; }
    return dst;
}

extern unsigned char __heap_base;
static uintptr_t cursor;
static void *allocate(size_t n) {
    uintptr_t start = cursor ? cursor : (uintptr_t)&__heap_base;
    start = (start + 15) & ~(uintptr_t)15;
    if (n > 96*1024*1024 - start) return NULL;
    uintptr_t end = start + n;
    size_t required = (end + 65535) / 65536;
    size_t pages = __builtin_wasm_memory_size(0);
    if (required > pages && __builtin_wasm_memory_grow(0, required-pages) == (size_t)-1) return NULL;
    cursor = end;
    return (void *)start;
}

static H264E_persist_t *encoder;
static H264E_scratch_t *scratch;
static H264E_io_yuv_t frame;
static unsigned char *rgba, *output;
static int width, height, outsize;

// One WebAssembly instance serves one movie and keeps bounded working buffers.
unsigned char *setup(int w, int h, int fps) {
    if (rgba || w < 2 || h < 2 || (w | h) & 1 || w > 1920 || h > 1920 || fps < 1 || fps > 120) return NULL;
    H264E_create_param_t cfg = {0};
    cfg.width = width = w;
    cfg.height = height = h;
    cfg.gop = fps * 2;
    cfg.const_input_flag = 1; // Supports visible dimensions other than multiples of 16.
    int persistSize, scratchSize;
    if (H264E_sizeof(&cfg, &persistSize, &scratchSize)) return NULL;
    encoder = allocate(persistSize);
    scratch = allocate(scratchSize);
    int pixels = w * h;
    unsigned char *planes = allocate(pixels * 3 / 2);
    rgba = allocate(pixels * 4);
    if (!encoder || !scratch || !planes || !rgba || H264E_init(encoder, &cfg)) return NULL;
    frame.yuv[0] = planes;
    frame.yuv[1] = planes + pixels;
    frame.yuv[2] = planes + pixels + pixels / 4;
    frame.stride[0] = w;
    frame.stride[1] = frame.stride[2] = w / 2;
    return rgba;
}

// Limited-range BT.601 luma with chroma averaged over each 2×2 pixel block.
int encode(int key, int targetBytes) {
    int uv = 0;
    for (int y = 0; y < height; y += 2) {
        for (int x = 0; x < width; x += 2) {
            int r = 0, g = 0, b = 0;
            for (int row = 0; row < 2; ++row) {
                int offset = (y + row) * width + x;
                for (int col = 0; col < 2; ++col) {
                    const unsigned char *p = rgba + (offset + col) * 4;
                    frame.yuv[0][offset + col] = 16 + ((66*p[0]+129*p[1]+25*p[2]+128) >> 8);
                    r += p[0]; g += p[1]; b += p[2];
                }
            }
            frame.yuv[1][uv] = 128 + ((-38*r-74*g+112*b+512) >> 10);
            frame.yuv[2][uv] = 128 + ((112*r-94*g-18*b+512) >> 10);
            uv++;
        }
    }
    H264E_run_param_t params = {0};
    params.encode_speed = 8;
    params.frame_type = key ? H264E_FRAME_TYPE_KEY : H264E_FRAME_TYPE_P;
    params.desired_frame_bytes = targetBytes;
    params.qp_min = 18;
    params.qp_max = 34;
    if (H264E_encode(encoder, scratch, &params, &frame, &output, &outsize)) return 0;
    return outsize;
}
unsigned char *sample(void) { return output; }
