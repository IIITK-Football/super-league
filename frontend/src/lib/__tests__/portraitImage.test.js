import { describe, expect, it, vi } from 'vitest';
import { portraitCropRectangle } from '../portraitImage';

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
