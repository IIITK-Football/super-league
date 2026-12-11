// Group: api-services. Planning the media port: which old object each address names, the key it gets, and the cell it changes.
import { describe, expect, it } from 'vitest';
import { archiveKey, newKeyFor, oldBuckets, parseOldUrl, planMoves, stableId, type ListedObject, type Reference } from '../../src/lib/mediaPort';

const buckets = oldBuckets('production');
const bases = { players: 'https://media-players.example', logos: 'https://media-logos.example', news: 'https://media-news.example' };
const players = buckets.find((b) => b.name === 'player-images')!;
const fresher = buckets.find((b) => b.name === 'fresher-images')!;
const ref = (table: string, column: string, rowId: string, url: string): Reference => ({ table, column, rowId, url });
const obj = (bucket: string, key: string, size = 10, contentType: string | null = 'image/png'): ListedObject => ({ bucket, key, size, contentType });

describe('reading a stored address', () => {
  it('names the bucket and the decoded key for the r2.dev and the custom domain of a bucket', () => {
    expect(parseOldUrl('https://pub-2120148333e34c86923298628f99f20f.r2.dev/a%20b/c.jpg?x=1', buckets)).toMatchObject({ bucket: { name: 'player-images' }, key: 'a b/c.jpg' });
    expect(parseOldUrl('https://freshers.superleague.dpdns.org/z.png', buckets)).toMatchObject({ bucket: { name: 'fresher-images' }, key: 'z.png' });
  });
  it('ignores addresses elsewhere and bare hosts', () => {
    expect(parseOldUrl('https://example.com/a.png', buckets)).toBeNull();
    expect(parseOldUrl('https://players.superleague.dpdns.org/', buckets)).toBeNull();
    expect(parseOldUrl('https://players.superleague.dpdns.org/%E0%A4%A', buckets)).toBeNull();
  });
  it('makes the same id from the same text and a different one otherwise', () => {
    expect(stableId('news-images/a.png')).toBe(stableId('news-images/a.png'));
    expect(stableId('news-images/a.png')).not.toBe(stableId('news-images/b.png'));
    expect(stableId('x')).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('the key a file gets', () => {
  it('follows the record that owns the address', () => {
    expect(newKeyFor(ref('players', 'image_url', 'p1', ''), players, 'Old Name.JPG')).toEqual({ purpose: 'players', key: 'players/p1.jpg' });
    expect(newKeyFor(ref('teams', 'logo_url', 't1', ''), buckets[2], 'crest.png')).toEqual({ purpose: 'logos', key: 'teams/t1/logo.png' });
    expect(newKeyFor(ref('newsletter', 'content', 'n1', ''), buckets[3], 'photo.webp').key).toMatch(/^news\/[0-9a-f]{16}\.webp$/);
    expect(newKeyFor(ref('divisions', 'logo_url', 'd1', ''), buckets[2], 'x.png').key).toMatch(/^divisions\/d1\/[0-9a-f]{16}\.png$/);
  });
  it('keeps a key that is already organised', () => {
    expect(newKeyFor(ref('players', 'image_url', 'p1', ''), players, 'players/p1.png')).toEqual({ purpose: 'players', key: 'players/p1.png' });
    expect(newKeyFor(ref('share_content', 'image_url', 's', ''), buckets[2], 'share/season/abc.png')).toEqual({ purpose: 'logos', key: 'share/season/abc.png' });
  });
  it('archives a reference from a column it does not know', () => {
    expect(newKeyFor(ref('other', 'blob', 'x', ''), players, 'q.png')).toEqual({ purpose: 'players', key: archiveKey('player-images', 'q.png') });
  });
  it('takes the extension from the content type when the name has none', () => {
    expect(newKeyFor(ref('players', 'image_url', 'p1', ''), players, 'noext', 'image/webp').key).toBe('players/p1.webp');
  });
});

describe('the plan', () => {
  const objects = [obj('player-images', 'a.png'), obj('fresher-images', 'f.jpg', 5, 'image/jpeg'), obj('player-images', 'unused.png'), obj('playstyles', 'Finesse.png'), obj('intro', 'home-v1/index.m3u8', 3, null)];
  const references = [
    ref('players', 'image_url', 'p1', 'https://pub-2120148333e34c86923298628f99f20f.r2.dev/a.png'),
    ref('players', 'image_url', 'p2', 'https://freshers.superleague.dpdns.org/f.jpg'),
    ref('players', 'image_url', 'p3', 'https://players.superleague.dpdns.org/gone.png'),
    ref('players', 'image_url', 'p4', 'https://elsewhere.example/x.png'),
  ];
  const plan = planMoves({ buckets, objects, references, bases });

  it('copies each referenced file to its owner key with the cell to change', () => {
    expect(plan.moves.find((m) => m.rewrite_row_id === 'p1')).toMatchObject({ new_key: 'players/p1.png', new_url: 'https://media-players.example/players/p1.png', rewrite_table: 'players' });
    expect(plan.moves.find((m) => m.rewrite_row_id === 'p2')).toMatchObject({ old_bucket: 'fresher-images', new_key: 'players/p2.jpg' });
  });
  it('moves a stored playstyle address onto the playstyles domain when it has one, and reports it when it has none', () => {
    const references = [ref('play_styles', 'icon_url', 's1', 'https://playstyles.superleague.dpdns.org/Finesse.png')];
    const withBase = planMoves({ buckets, objects, references, bases: { ...bases, playstyles: 'https://media-playstyles.example' } });
    expect(withBase.moves.find((m) => m.rewrite_row_id === 's1')).toMatchObject({ new_key: 'playstyles/Finesse.png', new_url: 'https://media-playstyles.example/playstyles/Finesse.png' });
    const without = planMoves({ buckets, objects, references, bases });
    expect(without.moves.find((m) => m.rewrite_row_id === 's1')).toBeUndefined();
    expect(without.missing.some((m) => m.rowId === 's1')).toBe(true);
  });
  it('archives a file nothing refers to, with no cell', () => {
    expect(plan.moves.find((m) => m.old_key === 'unused.png')).toMatchObject({ new_key: 'archive/player-images/unused.png', rewrite_table: null, new_url: null });
  });
  it('copies the folder-copied buckets whole under their folders', () => {
    expect(plan.moves.find((m) => m.old_key === 'Finesse.png')?.new_key).toBe('playstyles/Finesse.png');
    expect(plan.moves.find((m) => m.old_key === 'home-v1/index.m3u8')?.new_key).toBe('video/home-v1/index.m3u8');
  });
  it('reports a reference whose file is missing and counts an address in no bucket, and invents nothing', () => {
    expect(plan.missing).toEqual([{ table: 'players', column: 'image_url', rowId: 'p3', url: 'https://players.superleague.dpdns.org/gone.png' }]);
    expect(plan.unplaced).toBe(1);
    expect(plan.moves.some((m) => m.rewrite_row_id === 'p3' || m.rewrite_row_id === 'p4')).toBe(false);
  });
  it('is the same plan when planned again', () => {
    expect(planMoves({ buckets, objects, references, bases })).toEqual(plan);
  });
  it('gives two players that share a file one copy each', () => {
    const shared = planMoves({ buckets, objects, bases, references: [
      ref('players', 'image_url', 'a', 'https://players.superleague.dpdns.org/a.png'), ref('players', 'image_url', 'b', 'https://players.superleague.dpdns.org/a.png')] });
    expect(shared.moves.filter((m) => m.rewrite_table).map((m) => m.new_key).sort()).toEqual(['players/a.png', 'players/b.png']);
  });
});
