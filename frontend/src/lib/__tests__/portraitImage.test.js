// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { isSvgBlob, portraitCropRectangle, sizedSvg } from '../portraitImage';

vi.mock('../supabase', () => ({ supabase: {} }));

describe('portrait crop geometry', () => {
  it('preserves fractional positions on a source that is smaller than the output', () => {
    const area = { x: 17.75, y: 11.25, width: 42.5, height: 42.5 * 211 / 137 };
    const frame = portraitCropRectangle(211, 137, area, 0);
    expect(frame.side).toBeCloseTo(89.675);
    expect(frame.x).toBeCloseTo(37.4525);
    expect(frame.y).toBeCloseTo(15.4125);
  });

  it('uses the rotated image bounds and keeps the whole crop inside the photo', () => {
    expect(portraitCropRectangle(211, 137, { x: -0.01, y: 90, width: 100, height: 100 }, 90)).toEqual({
      side: 137, x: 0, y: 74, rotatedWidth: 137, rotatedHeight: 211,
    });
  });

  it('keeps a one-pixel source crop usable at higher zoom', () => {
    const frame = portraitCropRectangle(1, 1, { x: 33.33, y: 33.33, width: 33.33, height: 33.33 }, 0);
    expect(frame.side).toBeCloseTo(1 / 3);
  });
});

describe('vector portraits', () => {
  it('gives a viewBox-only SVG a real size, long side 1000, so it frames like a photo', () => {
    const sized = sizedSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>');
    expect(sized.width).toBe(1000);
    expect(sized.height).toBe(1000);
    expect(sized.markup).toContain('width="1000"');
    expect(sized.markup).toContain('height="1000"');
  });

  it('keeps the ratio of a wide viewBox', () => {
    const sized = sizedSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"></svg>');
    expect([sized.width, sized.height]).toEqual([1000, 500]);
  });

  it('falls back to the declared width and height, and refuses an SVG with neither', () => {
    expect(sizedSvg('<svg xmlns="http://www.w3.org/2000/svg" width="50" height="100"></svg>')).toMatchObject({ width: 500, height: 1000 });
    expect(() => sizedSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toThrow();
    expect(() => sizedSvg('not an image')).toThrow();
  });

  it('recognises SVG by type or by content, and leaves photos alone', async () => {
    expect(await isSvgBlob(new Blob(['<svg></svg>'], { type: 'image/svg+xml' }))).toBe(true);
    expect(await isSvgBlob(new Blob(['<?xml version="1.0"?><svg viewBox="0 0 1 1"/>'], { type: '' }))).toBe(true);
    expect(await isSvgBlob(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' }))).toBe(false);
  });
});
