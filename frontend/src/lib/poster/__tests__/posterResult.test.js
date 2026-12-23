// @vitest-environment jsdom
// Group: frontend-components. The result variant carries the score where the kick-off time stood (with the shoot-out
// when there was one), and pictures on a bucket's own host are read through this origin so the poster can be exported.
import { describe, expect, it, vi } from 'vitest';

const fixtures = vi.hoisted(() => ({ roster: [], loadImage: vi.fn(), drawPoster: vi.fn() }));
vi.mock('../../supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: async () => ({ data: fixtures.roster }) }) }) },
}));
vi.mock('../drawPoster', () => ({
  loadImage: fixtures.loadImage,
  loadPack: async () => ({}),
  drawPoster: fixtures.drawPoster,
}));

import { posterSlots } from '../posterSlots';
import { drawMatchPoster, sameOrigin } from '../posterFlow';

const match = { date: '2026-12-20T11:00:00Z', home: { name: 'A' }, away: { name: 'B' } };

describe('the result poster', () => {
  it('shows the full-time score and the shoot-out', () => {
    const slots = posterSlots({ ...match, status: 'completed', home_score: 2, away_score: 2, home_penalties: 4, away_penalties: 3 });
    expect(slots.variant).toBe('result');
    expect(slots.time).toBe('2 – 2');
    expect(slots.dateline).toBe('FULL TIME · 4–3 PENS · SUN 20 DEC');
    expect(slots).toMatchObject({ posterDay: 'Full time', posterTime: '2 – 2', posterDetail: '4–3 PENS' });
  });

  it('uses the chosen roster players and carries the saved pair or crest layout to full time', () => {
    const rosters = {
      home: [{ id: 'h1', image: '/one.png' }, { id: 'h2', image: '/two.png' }],
      away: [{ id: 'a1', image: '/three.png' }],
    };
    const chosen = posterSlots(match, rosters, { selection: { mode: 'manual', home: 'h2', away: 'a1' } });
    expect(chosen.home.player?.id).toBe('h2');
    expect(chosen.away.player?.id).toBe('a1');
    const result = { ...match, status: 'completed', poster_home_player: 'h2', poster_away_player: 'a1' };
    expect(posterSlots(result, rosters, { mode: 'keep' }).home.player?.id).toBe('h2');
    expect(posterSlots({ ...result, poster_layout: 'logos' }, rosters, { mode: 'keep' }).layout).toBe('logos');
    expect(posterSlots(match, rosters, { selection: { mode: 'crests' } }).layout).toBe('logos');
  });

  it('keeps the kick-off time before the match is played', () => {
    const slots = posterSlots({ ...match, status: 'scheduled' });
    expect(slots.variant).toBe('fixture');
    expect(slots.time).toBe('4:30 PM');
    expect(slots.dateline).toBe('SUN 20 DEC · IST');
    expect(slots).toMatchObject({ posterDay: 'Sunday', posterTime: '4:30 PM IST', posterDetail: '20 Dec' });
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

  it('tries a replacement for a broken saved portrait and falls back to crests when none loads', async () => {
    const entry = (team_id, id, image_url) => ({ team_entry: { team_id }, player: { id, first_name: id, image_url } });
    const fixture = { ...match, season_id: 's', home_team_id: 'h', away_team_id: 'a', poster_home_player: 'Jamie', poster_away_player: 'Alex' };
    fixtures.roster = [entry('h', 'Jamie', '/broken.png'), entry('h', 'Taylor', '/works.png'), entry('a', 'Alex', '/away.png')];
    fixtures.loadImage.mockImplementation(async (src) => { if (src === '/broken.png') throw new Error('missing'); });
    fixtures.drawPoster.mockResolvedValue({ png: new Blob(), jpeg: new Blob() });
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => 'blob:preview' }));
    try {
      const draw = (selection) => drawMatchPoster(fixture, { mode: 'keep', freshRosters: true, selection });
      const recovered = await draw();
      expect([recovered.slots.home.player.id, recovered.slots.away.player.id]).toEqual(['Taylor', 'Alex']);
      const preferred = { mode: 'manual', home: 'Jamie', away: 'Alex' };
      expect(await draw(preferred)).toMatchObject({
        slots: { layout: 'logos' }, portraitFallback: true, preference: preferred,
      });
      const saved = { ...fixture, status: 'completed', poster_layout: 'logos', poster_version: 2,
        preference: { mode: 'manual', home_player_id: 'Jamie', away_player_id: 'Alex' } };
      const redraw = () => drawMatchPoster(saved, { mode: 'keep', freshRosters: true });
      expect(await redraw()).toMatchObject({ slots: { layout: 'logos' }, preference: null, expectedVersion: 2 });
      fixtures.loadImage.mockResolvedValue(undefined);
      expect(await redraw()).toMatchObject({ slots: {
        layout: 'players', variant: 'result', home: { player: { id: 'Jamie' } }, away: { player: { id: 'Alex' } },
      } });
      fixtures.loadImage.mockImplementation(async (src) => { if (src === '/broken.png') throw new Error('missing'); });
      fixtures.roster.splice(1, 1);
      expect(await draw()).toMatchObject({ slots: { layout: 'logos' }, portraitFallback: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
