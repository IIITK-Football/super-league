import { describe, expect, it } from 'vitest';
import { seasonLabel } from '../seasonLabel';

describe('seasonLabel', () => {
  it('drops the division name a season starts with', () => {
    expect(seasonLabel("Men's League 2026", "Men's League")).toBe('2026');
    expect(seasonLabel('Freshers Cup - Autumn 2026', 'Freshers Cup')).toBe('Autumn 2026');
    expect(seasonLabel('freshers cup: 2025', 'Freshers Cup')).toBe('2025');
  });
  it('keeps names that do not start with it, or are only it', () => {
    expect(seasonLabel('2026', 'Men\'s League')).toBe('2026');
    expect(seasonLabel('Spring 2026', 'Men\'s League')).toBe('Spring 2026');
    expect(seasonLabel('Men\'s League', 'Men\'s League')).toBe('Men\'s League');
    expect(seasonLabel('Anything', '')).toBe('Anything');
    expect(seasonLabel(undefined, 'x')).toBe('');
  });
});
