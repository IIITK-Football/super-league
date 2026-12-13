// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shrinkImage } from '../shrinkImage';

const file = (type, size, name = 'a.png') => new File([new Uint8Array(size)], name, { type });
const drawn = [];
function browser(width, height, encoded) {
  window.createImageBitmap = vi.fn(async () => ({ width, height, close: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), drawImage: (_b, _x, _y, w, h) => drawn.push([w, h]) });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function toBlob(done, type) { done(new Blob([new Uint8Array(encoded)], { type })); });
}

afterEach(() => { vi.restoreAllMocks(); delete window.createImageBitmap; drawn.length = 0; });

describe('shrinkImage', () => {
  it('scales a large logo down, keeping its shape and PNG', async () => {
    browser(2048, 1024, 100);
    const out = await shrinkImage(file('image/png', 5000), { maxSide: 256 });
    expect(drawn).toEqual([[256, 128]]);
    expect([out.type, out.name, out.size]).toEqual(['image/png', 'a.png', 100]);
  });

  it('leaves a small logo alone and never enlarges', async () => {
    browser(200, 200, 100);
    const original = file('image/png', 5000);
    expect(await shrinkImage(original, { maxSide: 256 })).toBe(original);
    expect(drawn).toEqual([]);
  });

  it('re-encodes a heavy photograph as JPEG at the same size', async () => {
    browser(1024, 512, 1000);
    const out = await shrinkImage(file('image/png', 800 * 1024, 'cover.png'), { maxSide: 1600, photo: true });
    expect(drawn).toEqual([[1024, 512]]);
    expect([out.type, out.name]).toEqual(['image/jpeg', 'cover.jpg']);
  });

  it('keeps the original when the browser cannot read it, or the result is no smaller', async () => {
    const original = file('image/png', 500 * 1024);
    expect(await shrinkImage(original, { maxSide: 256 })).toBe(original);
    browser(1000, 1000, 600 * 1024);
    expect(await shrinkImage(original, { maxSide: 256 })).toBe(original);
    const animation = file('image/gif', 900 * 1024, 'a.gif');
    expect(await shrinkImage(animation, { maxSide: 256, photo: true })).toBe(animation);
  });
});
