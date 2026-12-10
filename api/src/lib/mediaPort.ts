// Porting stored media into the organised buckets (D-06). Pure planning: which old object each stored address names,
// which key it gets in the new bucket, and which cell's address changes. Nothing here reads or writes a bucket.
//
// A key is made in one place (keys in storage.ts) for new uploads; ported files get the same shapes:
//   players/<player-id>.<ext>            teams/<team-id>/logo.<ext>          divisions/<division-id>/<id>.<ext>
//   news/<id>.<ext>                      share/<season-id>/<id>.<ext>        archive/<old-bucket>/<old key>
//   playstyles/<file>  video/<stream>/…  screenshots/<file>
// An id derived from an old key is stable, so planning twice gives the same keys.

export type Purpose = 'players' | 'logos' | 'news' | 'playstyles' | 'video' | 'screenshots';
export const PURPOSES: Purpose[] = ['players', 'logos', 'news', 'playstyles', 'video', 'screenshots'];

// The binding of the new bucket for each purpose, and of each old bucket (read only during the port).
export const NEW_BINDING: Record<Purpose, string> = {
  players: 'R2_PLAYERS', logos: 'R2_LOGOS', news: 'R2_NEWS', playstyles: 'R2_PLAYSTYLES', video: 'R2_VIDEO', screenshots: 'R2_SCREENSHOT',
};
export type OldBucket = { name: string; purpose: Purpose; binding: string; prefixes: string[] };

const r2 = (id: string) => `https://pub-${id}.r2.dev`;
const OLD: Record<string, OldBucket[]> = {
  production: [
    { name: 'player-images', purpose: 'players', binding: 'R2_OLD_PLAYERS', prefixes: [r2('2120148333e34c86923298628f99f20f'), 'https://players.superleague.dpdns.org'] },
    { name: 'fresher-images', purpose: 'players', binding: 'R2_OLD_FRESHER', prefixes: [r2('156b66d0ff7841bc9601620610a8ebd3'), 'https://freshers.superleague.dpdns.org'] },
    { name: 'team-logos', purpose: 'logos', binding: 'R2_OLD_LOGOS', prefixes: [r2('faaac762b0254fb88c3967f021ced499'), 'https://logos.superleague.dpdns.org'] },
    { name: 'news-images', purpose: 'news', binding: 'R2_OLD_NEWS', prefixes: [r2('07c808f42c4640ceb3db8a0ef856e898'), 'https://news.superleague.dpdns.org'] },
    { name: 'playstyles', purpose: 'playstyles', binding: 'R2_OLD_PLAYSTYLES', prefixes: [r2('44b1a3890e2b40c4836f3a3c8e18f090'), 'https://playstyles.superleague.dpdns.org'] },
    { name: 'intro', purpose: 'video', binding: 'R2_OLD_VIDEO', prefixes: [r2('b7d837d92cb644838cb24feef9b3329e'), 'https://intro.superleague.dpdns.org'] },
    { name: 'screenshot', purpose: 'screenshots', binding: 'R2_OLD_SCREENSHOT', prefixes: [r2('5fcbf3326b604a8284068a24252f1585'), 'https://screenshots.superleague.dpdns.org'] },
  ],
  staging: [
    { name: 'sl-staging-player-images', purpose: 'players', binding: 'R2_OLD_PLAYERS', prefixes: [r2('b62195e579bd4e96b5b0c15cb5e55bb7'), 'https://stg-players.superleague.dpdns.org'] },
    { name: 'sl-staging-fresher-images', purpose: 'players', binding: 'R2_OLD_FRESHER', prefixes: [] },
    { name: 'sl-staging-team-logos', purpose: 'logos', binding: 'R2_OLD_LOGOS', prefixes: [r2('489c77c12df044fc9c0f0ce27758deca'), 'https://stg-logos.superleague.dpdns.org'] },
    { name: 'sl-staging-news-images', purpose: 'news', binding: 'R2_OLD_NEWS', prefixes: [r2('c999a250934d4712a25333ceff10c73b'), 'https://stg-news.superleague.dpdns.org'] },
    { name: 'sl-staging-playstyles', purpose: 'playstyles', binding: 'R2_OLD_PLAYSTYLES', prefixes: [] },
    { name: 'sl-staging-intro', purpose: 'video', binding: 'R2_OLD_VIDEO', prefixes: [] },
    { name: 'sl-staging-screenshot', purpose: 'screenshots', binding: 'R2_OLD_SCREENSHOT', prefixes: [] },
  ],
};
const LOCAL = 'http://127.0.0.1:5173/api/local-media-old';
OLD.local = [
  { name: 'sl-local-player-images', purpose: 'players', binding: 'R2_OLD_PLAYERS', prefixes: [`${LOCAL}/players`] },
  { name: 'sl-local-fresher-images', purpose: 'players', binding: 'R2_OLD_FRESHER', prefixes: [`${LOCAL}/fresher`] },
  { name: 'sl-local-team-logos', purpose: 'logos', binding: 'R2_OLD_LOGOS', prefixes: [`${LOCAL}/logos`] },
  { name: 'sl-local-news-images', purpose: 'news', binding: 'R2_OLD_NEWS', prefixes: [`${LOCAL}/news`] },
  { name: 'sl-local-playstyles', purpose: 'playstyles', binding: 'R2_OLD_PLAYSTYLES', prefixes: [] },
  { name: 'sl-local-intro', purpose: 'video', binding: 'R2_OLD_VIDEO', prefixes: [] },
  { name: 'sl-local-screenshot', purpose: 'screenshots', binding: 'R2_OLD_SCREENSHOT', prefixes: [] },
];
export const oldBuckets = (environment: string): OldBucket[] => OLD[environment] ?? [];

// Buckets whose files are copied whole under a folder, with no stored address to change.
const COPIED_WHOLE: Partial<Record<Purpose, string>> = { playstyles: 'playstyles', video: 'video', screenshots: 'screenshots' };

export type Reference = { table: string; column: string; rowId: string; url: string };
export type ListedObject = { bucket: string; key: string; size: number; contentType?: string | null };
export type Move = {
  purpose: Purpose; old_bucket: string; old_key: string; old_url: string | null; new_key: string; new_url: string | null;
  rewrite_table: string | null; rewrite_column: string | null; rewrite_row_id: string | null; content_type: string | null; size: number | null;
};
export type Plan = { moves: Move[]; missing: { table: string; column: string; rowId: string; url: string }[]; unplaced: number };

// The old bucket and key an address names, or null for an address in none of them.
export function parseOldUrl(url: string, buckets: OldBucket[]): { bucket: OldBucket; key: string } | null {
  for (const bucket of buckets) {
    for (const prefix of bucket.prefixes) {
      if (!url.startsWith(`${prefix}/`)) continue;
      try {
        const key = url.slice(prefix.length + 1).split(/[?#]/)[0].split('/').map(decodeURIComponent).join('/');
        return key ? { bucket, key } : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

// A short stable id from text (FNV-1a twice over, 16 hex digits is plenty for the few thousand files here).
export function stableId(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ text.charCodeAt(text.length - 1 - i), 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

const ORGANISED = /^(players|teams|divisions|share|news|wc)\//;
const EXT_BY_TYPE: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };
function extensionOf(key: string, contentType?: string | null): string {
  const named = key.split('/').pop()?.match(/\.([A-Za-z0-9]{2,5})$/)?.[1]?.toLowerCase();
  if (named) return named === 'jpeg' ? 'jpg' : named;
  return (contentType && EXT_BY_TYPE[contentType]) || 'png';
}

// Where a referenced file goes, decided by the record that owns the address.
export function newKeyFor(ref: Reference, bucket: OldBucket, key: string, contentType?: string | null): { purpose: Purpose; key: string } {
  const ext = extensionOf(key, contentType);
  const id = stableId(`${bucket.name}/${key}`);
  if (ORGANISED.test(key)) {
    // Already named the organised way (an upload made since the key scheme began): the key stays.
    const purpose: Purpose = key.startsWith('players/') ? 'players' : key.startsWith('news/') ? 'news' : 'logos';
    return { purpose, key };
  }
  const owner = `${ref.table}.${ref.column}`;
  if (owner === 'players.image_url') return { purpose: 'players', key: `players/${ref.rowId}.${ext}` };
  if (owner === 'teams.logo_url') return { purpose: 'logos', key: `teams/${ref.rowId}/logo.${ext}` };
  if (owner === 'wc_teams.logo_url') return { purpose: 'logos', key: `wc/teams/${ref.rowId}.${ext}` };
  if (owner === 'divisions.logo_url') return { purpose: 'logos', key: `divisions/${ref.rowId}/${id}.${ext}` };
  if (owner === 'share_content.image_url') return { purpose: 'logos', key: `share/${id}.${ext}` };
  if (owner === 'newsletter.image_url' || owner === 'newsletter.content') return { purpose: 'news', key: `news/${id}.${ext}` };
  // A file of a folder-copied bucket keeps its place under the bucket's folder, where the whole-bucket copy puts it too.
  const folder = COPIED_WHOLE[bucket.purpose];
  if (folder) return { purpose: bucket.purpose, key: `${folder}/${key}` };
  return { purpose: bucket.purpose, key: archiveKey(bucket.name, key) };
}

export const archiveKey = (bucket: string, key: string) => `archive/${bucket}/${key}`;
const encodePath = (key: string) => key.split('/').map(encodeURIComponent).join('/');

// The plan: every referenced file with its cell, every other file in the database-backed buckets archived, and every
// file of the folder-copied buckets under its folder. `bases` are the public addresses of the new buckets.
export function planMoves(input: { buckets: OldBucket[]; objects: ListedObject[]; references: Reference[]; bases: Partial<Record<Purpose, string>> }): Plan {
  const { buckets, objects, references, bases } = input;
  const listed = new Map(objects.map((object) => [`${object.bucket}\n${object.key}`, object]));
  const moves: Move[] = [];
  const missing: Plan['missing'] = [];
  const seen = new Set<string>();
  const referenced = new Set<string>();
  let unplaced = 0;

  for (const ref of references) {
    const parsed = parseOldUrl(ref.url, buckets);
    if (!parsed) { unplaced += 1; continue; }
    const object = listed.get(`${parsed.bucket.name}\n${parsed.key}`);
    if (!object) { missing.push({ table: ref.table, column: ref.column, rowId: ref.rowId, url: ref.url }); continue; }
    referenced.add(`${parsed.bucket.name}\n${parsed.key}`);
    const target = newKeyFor(ref, parsed.bucket, parsed.key, object.contentType);
    const base = bases[target.purpose];
    const id = `${parsed.bucket.name}\n${parsed.key}\n${ref.table}.${ref.column}.${ref.rowId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    moves.push({
      purpose: target.purpose, old_bucket: parsed.bucket.name, old_key: parsed.key, old_url: ref.url, new_key: target.key,
      new_url: base ? `${base.replace(/\/+$/, '')}/${encodePath(target.key)}` : null,
      rewrite_table: ref.table, rewrite_column: ref.column, rewrite_row_id: ref.rowId, content_type: object.contentType ?? null, size: object.size,
    });
  }

  for (const object of objects) {
    const bucket = buckets.find((b) => b.name === object.bucket);
    if (!bucket) continue;
    const whole = COPIED_WHOLE[bucket.purpose];
    if (!whole && referenced.has(`${object.bucket}\n${object.key}`)) continue;
    moves.push({
      purpose: bucket.purpose, old_bucket: bucket.name, old_key: object.key, old_url: null,
      new_key: whole ? `${whole}/${object.key}` : archiveKey(bucket.name, object.key), new_url: null,
      rewrite_table: null, rewrite_column: null, rewrite_row_id: null, content_type: object.contentType ?? null, size: object.size,
    });
  }
  // A move to an address that has no public base cannot be rewritten: those references are reported, not planned.
  const unusable = moves.filter((move) => move.rewrite_table && !move.new_url);
  return { moves: moves.filter((move) => !unusable.includes(move)), missing: [...missing, ...unusable.map((m) => ({ table: m.rewrite_table!, column: m.rewrite_column!, rowId: m.rewrite_row_id!, url: m.old_url! }))], unplaced };
}
