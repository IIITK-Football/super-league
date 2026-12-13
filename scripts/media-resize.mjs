#!/usr/bin/env node
// Makes smaller copies of the large pictures the site already shows: team and division logos (PNG, at most 256 px) and
// news covers (JPEG, at most 1200 px wide). Player portraits are never touched. Uses macOS `sips`.
//
//   SUPABASE_URL=… SUPABASE_PUBLISHABLE_KEY=… node scripts/media-resize.mjs <folder> [--upload staging|production]
//
// Without --upload it only reads public data, writes the smaller files into <folder> and reports the saving: nothing is
// changed anywhere. With --upload it puts each copy under a NEW key (nothing is overwritten or deleted) and writes
// <folder>/update.sql, which points the rows at the copies when the owner runs it; <folder>/undo.sql points them back.
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, flag, environment] = process.argv.slice(2);
const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = process.env;
if (!folder || !url || !key || (flag && (flag !== '--upload' || !['staging', 'production'].includes(environment)))) {
  process.stderr.write('usage: SUPABASE_URL=… SUPABASE_PUBLISHABLE_KEY=… node scripts/media-resize.mjs <folder> [--upload staging|production]\n');
  process.exit(2);
}
const prefix = environment === 'production' ? 'sl-prod' : 'sl-staging';
const KINDS = [
  { table: 'teams', column: 'logo_url', bucket: 'logos', side: 256, format: 'png', min: 60_000 },
  { table: 'divisions', column: 'logo_url', bucket: 'logos', side: 256, format: 'png', min: 60_000 },
  { table: 'newsletter', column: 'image_url', bucket: 'news', side: 1200, format: 'jpeg', min: 300_000 },
];
const quote = (text) => `'${String(text).replaceAll("'", "''")}'`;
mkdirSync(folder, { recursive: true });
const update = ['BEGIN;'];
const undo = ['BEGIN;'];
let before = 0;
let after = 0;
for (const kind of KINDS) {
  const response = await fetch(`${url}/rest/v1/${kind.table}?select=id,${kind.column}&${kind.column}=not.is.null`, { headers: { apikey: key } });
  if (!response.ok) throw new Error(`${kind.table}: ${response.status}`);
  for (const row of await response.json()) {
    const source = row[kind.column];
    if (!/^https:\/\//.test(source)) continue;
    const picture = await fetch(source);
    if (!picture.ok) { process.stdout.write(`skipped (${picture.status}) ${source}\n`); continue; }
    const bytes = Buffer.from(await picture.arrayBuffer());
    if (bytes.length < kind.min) continue;
    const name = `${kind.table}-${row.id}`;
    const original = join(folder, `${name}.original`);
    const small = join(folder, `${name}.${kind.format === 'png' ? 'png' : 'jpg'}`);
    writeFileSync(original, bytes);
    execFileSync('sips', ['-Z', String(kind.side), '-s', 'format', kind.format, original, '--out', small], { stdio: 'ignore' });
    const size = statSync(small).size;
    if (size >= bytes.length * 0.8) continue;
    before += bytes.length;
    after += size;
    const address = new URL(source);
    const target = `${address.pathname.slice(1).replace(/\.\w+$/, '')}-small.${kind.format === 'png' ? 'png' : 'jpg'}`;
    const next = `${address.origin}/${target}`;
    process.stdout.write(`${kind.table} ${row.id}: ${Math.round(bytes.length / 1024)} KB -> ${Math.round(size / 1024)} KB (${target})\n`);
    if (flag) {
      execFileSync('pnpm', ['--dir', 'api', 'exec', 'wrangler', 'r2', 'object', 'put', `${prefix}-media-${kind.bucket}/${target}`,
        '--file', join(process.cwd(), small), '--content-type', `image/${kind.format}`, '--remote'], { stdio: 'inherit' });
      const check = await fetch(next, { method: 'HEAD' });
      if (!check.ok) throw new Error(`the copy is not served at ${next}; is this row's address in ${prefix}-media-${kind.bucket}?`);
    }
    update.push(`UPDATE public.${kind.table} SET ${kind.column} = ${quote(next)} WHERE id = ${quote(row.id)} AND ${kind.column} = ${quote(source)};`);
    undo.push(`UPDATE public.${kind.table} SET ${kind.column} = ${quote(source)} WHERE id = ${quote(row.id)} AND ${kind.column} = ${quote(next)};`);
  }
}
writeFileSync(join(folder, 'update.sql'), `${[...update, 'COMMIT;'].join('\n')}\n`);
writeFileSync(join(folder, 'undo.sql'), `${[...undo, 'COMMIT;'].join('\n')}\n`);
process.stdout.write(`${update.length - 1} pictures, ${Math.round(before / 1024)} KB -> ${Math.round(after / 1024)} KB${flag ? '' : ' (dry run: nothing changed)'}\n`);
