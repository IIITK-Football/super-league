// @vitest-environment jsdom
// Group: frontend-components. The result variant carries the score where the kick-off time stood (with the shoot-out
// when there was one), and pictures on a bucket's own host are read through this origin so the poster can be exported.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../supabase', () => ({ supabase: {} }));

import { posterSlots } from '../posterSlots';
import { sameOrigin } from '../posterFlow';

const match = { date: '2026-12-20T11:00:00Z', home: { name: 'A' }, away: { name: 'B' } };

describe('the result poster', () => {
  it('shows the full-time score and the shoot-out', () => {
    const slots = posterSlots({ ...match, status: 'completed', home_score: 2, away_score: 2, home_penalties: 4, away_penalties: 3 });
    expect(slots.variant).toBe('result');
    expect(slots.time).toBe('2 – 2');
    expect(slots.dateline).toBe('FULL TIME · 4–3 PENS · SUN 20 DEC');
  });

  it('keeps the kick-off time before the match is played', () => {
    const slots = posterSlots({ ...match, status: 'scheduled' });
    expect(slots.variant).toBe('fixture');
    expect(slots.time).toBe('4:30 PM');
    expect(slots.dateline).toBe('SUN 20 DEC · IST');
  });
});

describe('pictures for the canvas', () => {
  it('goes through this origin only for another host', () => {
    expect(sameOrigin('https://media.example.test/teams/a/logo.png', 'https://site.example.test'))
      .toMatch(/\/media\/poster-asset\?src=https%3A%2F%2Fmedia\.example\.test%2Fteams%2Fa%2Flogo\.png$/);
    for (const src of ['https://site.example.test/a.png', '/api/local-media/logos/a.png', 'data:image/png;base64,AA==', null]) {
      expect(sameOrigin(src, 'https://site.example.test')).toBe(src);
    }
  });
});
