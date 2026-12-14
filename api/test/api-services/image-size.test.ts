// Group: api-services. The image-size reader takes the pixel size from the PNG, JPEG and WebP headers without decoding.
import { describe, expect, it } from 'vitest';
import { imageSize } from '../../src/lib/posterImage';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n: number) => [(n >>> 8) & 255, n & 255];
const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

const png = (w: number, h: number) =>
  bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), 'IHDR', be32(w), be32(h), [8, 6, 0, 0, 0], [0, 0, 0, 0]);
// A JPEG with an APP0 segment first (so the reader must skip it), then the frame marker given.
const jpeg = (w: number, h: number, marker = 0xc0) =>
  bytes([0xff, 0xd8], [0xff, 0xe0, 0, 16], 'JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0], [0xff, marker], be16(17), [8], be16(h), be16(w), [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
const riff = (chunk: number[] | Uint8Array) => bytes('RIFF', le32(4 + chunk.length), 'WEBP', [...chunk]);
const vp8 = (w: number, h: number) => riff(bytes('VP8 ', le32(10), [0x30, 0x01, 0x00], [0x9d, 0x01, 0x2a], le16(w), le16(h)));
const vp8l = (w: number, h: number) => riff(bytes('VP8L', le32(5), [0x2f], le32(((w - 1) | ((h - 1) << 14)) >>> 0)));
const vp8x = (w: number, h: number) => riff(bytes('VP8X', le32(10), [0, 0, 0, 0], le24(w - 1), le24(h - 1)));

describe('imageSize', () => {
  it('reads a PNG header', () => {
    expect(imageSize(png(1024, 512))).toEqual({ width: 1024, height: 512 });
    expect(imageSize(png(1200, 630))).toEqual({ width: 1200, height: 630 });
  });

  it.each([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc9, 0xcf])('reads a JPEG whose frame marker is %i after another segment', (marker) => {
    expect(imageSize(jpeg(1024, 512, marker))).toEqual({ width: 1024, height: 512 });
  });

  it('skips the DHT marker, which is not a frame', () => {
    const dht = bytes([0xff, 0xd8], [0xff, 0xc4, 0, 4, 0, 0], [0xff, 0xc0], be16(17), [8], be16(512), be16(1024), [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
    expect(imageSize(dht)).toEqual({ width: 1024, height: 512 });
  });

  it('reads WebP lossy (VP8), lossless (VP8L) and extended (VP8X)', () => {
    expect(imageSize(vp8(1024, 512))).toEqual({ width: 1024, height: 512 });
    expect(imageSize(vp8l(1024, 512))).toEqual({ width: 1024, height: 512 });
    expect(imageSize(vp8x(1024, 512))).toEqual({ width: 1024, height: 512 });
    expect(imageSize(vp8l(1200, 630))).toEqual({ width: 1200, height: 630 });
    expect(imageSize(vp8x(16384, 1))).toEqual({ width: 16384, height: 1 });
  });

  it('answers null for a truncated header, a scan with no frame, and other formats', () => {
    expect(imageSize(png(1, 1).slice(0, 20))).toBeNull();
    expect(imageSize(jpeg(1024, 512).slice(0, 24))).toBeNull();
    expect(imageSize(bytes([0xff, 0xd8], [0xff, 0xda, 0, 4, 0, 0]))).toBeNull();
    expect(imageSize(vp8(1024, 512).slice(0, 26))).toBeNull();
    expect(imageSize(bytes('GIF89a', [0, 4, 0, 2], new Array(20).fill(0)))).toBeNull();
    expect(imageSize(new Uint8Array(0))).toBeNull();
  });
});
