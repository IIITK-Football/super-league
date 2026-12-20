import { describe, expect, it, vi } from 'vitest';
import { istParts, pickPlayer, pictured, posterSlots, randomIndex } from '../posterSlots';
import { boxOf, fitText, layoutSlots, placeImage } from '../layout';
import { fitJpeg } from '../fitJpeg';
import { loadPack, plateFile } from '../drawPoster';
import floodlight from '../../../../public/share-templates/floodlight/template.json';

const roster = (side, n) => Array.from({ length: n }, (_, i) => ({ id: `${side}${i}`, image: `/api/media/p/${side}${i}.png` }));
const match = {
  id: 'm1', date: '2026-12-20T11:00:00Z', venue: 'Main turf',
  home: { id: 'h', name: 'Taverner\'s Unit', short_name: 'TAVERNER', logo_url: 'data:h', team_color: '#2E4D78' },
  away: { id: 'a', name: 'The Dogs', short_name: 'DOGS', logo_url: 'data:a' },
  division: { name: 'Ridge Cup' }, season: { name: '2026' }, stage: { name: 'Group A' },
};
// A deterministic source of 32-bit words.
const sequence = (...words) => { let i = 0; return () => words[i++ % words.length]; };

describe('randomIndex', () => {
  it('rejects the uneven top of the range so every index is equally likely', () => {
    const limit = Math.floor(0x100000000 / 3) * 3;
    // The first word is in the rejected sliver, the second decides.
    expect(randomIndex(3, sequence(limit, 4))).toBe(1);
  });
  it('is roughly uniform with the real generator', () => {
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < 20000; i += 1) counts[randomIndex(5)] += 1;
    for (const c of counts) expect(Math.abs(c - 4000)).toBeLessThan(400);
  });
  it('refuses an empty choice', () => expect(() => randomIndex(0)).toThrow(RangeError));
});

describe('pickPlayer', () => {
  it('only picks players with a portrait', () => {
    const pool = [{ id: 'x', image: '' }, { id: 'y', image: null }, { id: 'z', image: '/z.png' }];
    expect(pickPlayer(pool).id).toBe('z');
    expect(pickPlayer([{ id: 'x', image: '' }])).toBeNull();
  });
  it('new players leaves out the current one when there is anyone else', () => {
    const pool = roster('h', 2);
    for (let i = 0; i < 20; i += 1) expect(pickPlayer(pool, { current: 'h0' }).id).toBe('h1');
    expect(pickPlayer(roster('h', 1), { current: 'h0' }).id).toBe('h0');
  });
  it('refresh keeps the current player while they still qualify', () => {
    expect(pickPlayer(roster('h', 4), { current: 'h2', mode: 'keep' }).id).toBe('h2');
    expect(['h0', 'h1']).toContain(pickPlayer(roster('h', 2), { current: 'gone', mode: 'keep' }).id);
  });
});

describe('posterSlots', () => {
  it('pictures one player per side and words the fixture in IST', () => {
    const slots = posterSlots(match, { home: roster('h', 3), away: roster('a', 3) }, { random: sequence(1, 2) });
    expect(slots.layout).toBe('players');
    expect(pictured(slots)).toEqual({ home: 'h1', away: 'a2' });
    expect([slots.home.color, slots.away.color]).toEqual(['#2E4D78', null]);
    expect(slots).toMatchObject({ variant: 'fixture', date: 'SUN 20 DEC', time: '4:30 PM', zone: 'IST', dateline: 'SUN 20 DEC · IST', kicker: 'Group A', footer: 'Ridge Cup · 2026', title: 'Taverner\'s Unit v The Dogs' });
  });
  it('falls back to logos only when either side has no portrait', () => {
    const slots = posterSlots(match, { home: roster('h', 3), away: [{ id: 'a0', image: null }] });
    expect(slots.layout).toBe('logos');
    expect(pictured(slots)).toEqual({ home: null, away: null });
    expect(posterSlots(match, {}).layout).toBe('logos');
  });
  it('new players excludes the current pair', () => {
    const current = { ...match, poster_home_player: 'h0', poster_away_player: 'a0' };
    for (let i = 0; i < 20; i += 1) {
      const p = pictured(posterSlots(current, { home: roster('h', 2), away: roster('a', 3) }));
      expect(p.home).toBe('h1');
      expect(p.away).not.toBe('a0');
    }
    expect(pictured(posterSlots(current, { home: roster('h', 2), away: roster('a', 3) }, { mode: 'keep' }))).toEqual({ home: 'h0', away: 'a0' });
  });
  it('says the date is to come when there is no kick-off yet', () => {
    expect(istParts(null)).toEqual({ date: 'DATE TO COME', time: 'TBC', zone: '' });
    expect(istParts('2026-12-31T18:45:00Z')).toEqual({ date: 'FRI 1 JAN', time: '12:15 AM', zone: 'IST' });
  });
});

describe('template layout', () => {
  it('requests the template under the frontend build revision', async () => {
    const fetchTemplate = vi.fn(async () => ({ ok: true, json: async () => floodlight }));
    vi.stubGlobal('fetch', fetchTemplate);
    try {
      const pack = await loadPack('/share-templates/floodlight/', { plate: 'matchday' });
      expect(fetchTemplate).toHaveBeenCalledWith(expect.stringMatching(/template\.json\?v=[0-9a-f]{7,40}$/));
      expect(pack.plate).toBe('plate-matchday.webp');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  const template = { layouts: { players: [
    { name: 'when', kind: 'text', z: 1 },
    { name: 'beams', kind: 'light', z: 0 },
    { name: 'ghost', kind: 'backtext', z: 0 },
    { name: 'homePlayer', kind: 'player', z: 5 },
    { name: 'awayPlayer', kind: 'player', z: 4 },
    { name: 'overlay', kind: 'overlay', z: 0 },
    { name: 'homeLogo', kind: 'logo', z: 9 },
  ] } };
  it('draws logos, back type, players, light and overlay, then text, whatever the z says', () => {
    expect(layoutSlots(template, 'players').map((s) => s.name)).toEqual(['homeLogo', 'ghost', 'awayPlayer', 'homePlayer', 'beams', 'overlay', 'when']);
  });
  it('names a missing layout or an unknown kind', () => {
    expect(() => layoutSlots(template, 'logos')).toThrow(/no "logos" layout/);
    expect(() => layoutSlots({ layouts: { logos: [{ name: 'x', kind: 'sparkle' }] } }, 'logos')).toThrow(/Unknown slot kind/);
  });
  it('places boxes by their anchor and images inside them', () => {
    expect(boxOf({ x: 100, y: 1260, w: 600, h: 600, anchor: 'bottom-center' })).toEqual({ left: -200, top: 660, w: 600, h: 600 });
    expect(boxOf({ x: 2300, y: 100, w: 200, h: 100, anchor: 'top-right' })).toEqual({ left: 2100, top: 100, w: 200, h: 100 });
    // A 500 px portrait in a 900 px box is enlarged only to the cap, resting on the bottom.
    expect(placeImage({ left: 0, top: 0, w: 900, h: 900 }, 500, 500, { maxScale: 1.3 })).toEqual({ x: 125, y: 250, w: 650, h: 650 });
  });

  it('gives tall and wide matchday portraits headroom and an individual bottom fade', () => {
    for (const slot of floodlight.layouts.players.filter(({ kind }) => kind === 'player')) {
      const box = boxOf(slot);
      for (const [w, h] of [[400, 800], [800, 400]]) {
        const position = placeImage(box, w, h, { anchor: slot.align, fit: slot.fit });
        expect(position.y).toBe(slot.y);
        expect(position.h).toBeLessThanOrEqual(box.h);
        expect(position.w).toBeLessThanOrEqual(box.w);
      }
      expect(slot.effects.bottomFade.start).toBeGreaterThan(0.5);
      expect(slot.effects.bottomFade.start).toBeLessThan(1);
    }
  });
});

describe('fitText', () => {
  const measure = (text, size) => text.length * size * 0.6;
  it('keeps the full size when it fits', () => {
    expect(fitText('DOGS', { size: 100, minSize: 50 }, { w: 1000, h: 200 }, measure)).toEqual({ size: 100, lines: ['DOGS'] });
  });
  it('shrinks a long name before wrapping it', () => {
    const fit = fitText('Cartwright\'s Team', { size: 100, minSize: 60 }, { w: 800, h: 200 }, measure);
    expect(fit.lines).toHaveLength(1);
    expect(fit.size).toBeLessThan(100);
    expect(measure(fit.lines[0], fit.size)).toBeLessThanOrEqual(800);
  });
  it('wraps when shrinking to the floor is not enough, and never overflows', () => {
    const fit = fitText('The Extremely Long Club Name', { size: 100, minSize: 80, maxLines: 2, lineHeight: 1 }, { w: 1000, h: 200 }, measure);
    expect(fit.lines.length).toBe(2);
    for (const line of fit.lines) expect(measure(line, fit.size)).toBeLessThanOrEqual(1000);
  });
  it('cuts the last line at the floor', () => {
    const fit = fitText('Supercalifragilisticexpialidocious', { size: 100, minSize: 90 }, { w: 600, h: 100 }, measure);
    expect(fit.lines[0].endsWith('…')).toBe(true);
    expect(measure(fit.lines[0], fit.size)).toBeLessThanOrEqual(600);
    expect(fit.cut).toBe(true);
  });
  it('goes below the one-line floor to keep a wrapped name whole', () => {
    const rule = { size: 100, minSize: 58, wrapMinSize: 44, maxLines: 2 };
    const fit = fitText('Kottayam Metallurgical United Association', rule, { w: 600, h: 130 }, measure);
    expect(fit.lines.join(' ')).toBe('Kottayam Metallurgical United Association');
    expect(fit.size).toBeGreaterThanOrEqual(44);
    expect(fit.size).toBeLessThan(58);
    expect(fit.cut).toBeUndefined();
    expect(fitText('Cartwright and Sons', rule, { w: 600, h: 130 }, measure).size).toBeGreaterThanOrEqual(58);
  });
  it('cuts an overlong word on any line, not only the last', () => {
    const fit = fitText('Thiruvananthapuramwanderers Club', { size: 100, minSize: 60, maxLines: 2 }, { w: 500, h: 130 }, measure);
    expect(fit.lines).toHaveLength(2);
    expect(fit.lines[0].endsWith('…')).toBe(true);
    expect(fit.lines[1]).toBe('Club');
    for (const line of fit.lines) expect(measure(line, fit.size)).toBeLessThanOrEqual(500);
  });
});

describe('fitJpeg', () => {
  const blob = (size) => ({ size });
  it('steps the quality down until the JPEG is under 300 KB', async () => {
    const tried = [];
    const result = await fitJpeg(async (q) => { tried.push(q); return blob(q > 0.76 ? 400_000 : 250_000); });
    expect(tried).toEqual([0.9, 0.85, 0.8, 0.75]);
    expect(result.quality).toBe(0.75);
    expect(result.blob.size).toBeLessThanOrEqual(300 * 1024);
  });
  it('keeps the first quality that fits', async () => {
    expect((await fitJpeg(async () => blob(100_000))).quality).toBe(0.9);
  });
  it('fails at the floor rather than sending an oversized preview', async () => {
    await expect(fitJpeg(async () => blob(900_000))).rejects.toThrow(/over 300 KB/);
  });
});

describe('plateFile', () => {
  const template = { plate: 'fog', plates: [{ name: 'stadium', file: 'plate-stadium.jpg' }, { name: 'fog', file: 'plate-fog.jpg' }] };
  it('picks the named plate, else the default, else the first', () => {
    expect(plateFile(template, 'stadium')).toBe('plate-stadium.jpg');
    expect(plateFile(template, 'missing')).toBe('plate-fog.jpg');
    expect(plateFile(template)).toBe('plate-fog.jpg');
    expect(plateFile({ plates: [{ name: 'a', file: 'a.jpg' }] })).toBe('a.jpg');
    expect(plateFile({ plate: 'plate.png' })).toBe('plate.png');
  });
});
