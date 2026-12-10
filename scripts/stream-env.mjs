#!/usr/bin/env node
// One local Supabase stack per parallel work stream (owner, 2026-12-09). Each stream has its own project id, its own
// ports, and its own Docker containers and volumes, so streams never share a database with each other or with the
// integration stack (project "backend", database 54322).
//
//   node scripts/stream-env.mjs <a|b|c> init    write .streams/<id>/supabase (config with shifted ports, links to the
//                                               repository's migrations, seed and tests)
//   node scripts/stream-env.mjs <a|b|c> env     after `SL_STREAM=<id> pnpm db:start`: write this checkout's
//                                               api/.dev.vars and frontend/.env.local for the stream (local keys only)
//   node scripts/stream-env.mjs <a|b|c> ports   print the stream's ports as JSON
//
// Offsets: a +100, b +200, c +300. Database 54422 / 54522 / 54622, Worker 8887 / 8987 / 9087, Vite 5273 / 5373 / 5473.
// The ports of the superLeagueBackup project and of the production clone are never produced (checked below).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OFFSETS = { a: 100, b: 200, c: 300 };

export function streamPorts(id) {
  const offset = OFFSETS[id];
  if (offset === undefined) throw new Error(`unknown stream '${id}' (use a, b or c)`);
  return { id, project: `sl-stream-${id}`, api: 54321 + offset, db: 54322 + offset, shadow: 54320 + offset, studio: 54323 + offset,
    mail: 54324 + offset, analytics: 54327 + offset, pooler: 54329 + offset, inspector: 8083 + offset, worker: 8787 + offset, vite: 5173 + offset };
}

// Ports no stream may use: the separate backup project's block and the production clone's block.
export const forbiddenPort = (port) => (port >= 55300 && port < 55400) || (port >= 56300 && port < 56400);

// The repository's config with the stream's project id and ports. Every port line is shifted; nothing else changes.
export function streamConfig(text, id) {
  const p = streamPorts(id);
  const shift = { 54321: p.api, 54322: p.db, 54320: p.shadow, 54323: p.studio, 54324: p.mail, 54327: p.analytics, 54329: p.pooler, 8083: p.inspector };
  let out = text.replace(/^project_id\s*=\s*"[^"]*"/m, `project_id = "${p.project}"`);
  out = out.replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)/gm, (_m, lead, port) => `${lead}${shift[port] ?? port}`);
  out = out.replace(/(127\.0\.0\.1|localhost):5173\b/g, `$1:${p.vite}`);
  for (const [, port] of out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)) {
    if (forbiddenPort(Number(port))) throw new Error(`stream ${id} would use the forbidden port ${port}`);
  }
  return out;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const [id, cmd] = process.argv.slice(2);
  const p = streamPorts(id);
  const dir = join(root, '.streams', id, 'supabase');
  if (cmd === 'ports') { process.stdout.write(`${JSON.stringify(p)}\n`); return; }
  if (cmd === 'init') {
    rmSync(join(root, '.streams', id), { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.toml'), streamConfig(readFileSync(join(root, 'supabase/config.toml'), 'utf8'), id));
    for (const name of ['migrations', 'seed.sql', 'tests']) {
      const target = join(root, 'supabase', name);
      if (existsSync(target)) symlinkSync(relative(dir, target), join(dir, name));
    }
    process.stdout.write(`stream ${id}: ${dir} (project ${p.project}, database ${p.db}); next: SL_STREAM=${id} pnpm db:start\n`);
    return;
  }
  if (cmd === 'env') {
    // Only a stream's own worktree gets generated env files; the main checkout keeps the owner's.
    const gitDir = execFileSync('git', ['rev-parse', '--git-dir'], { cwd: root, encoding: 'utf8' }).trim();
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim();
    if (gitDir === commonDir) throw new Error('refusing to write env files in the main checkout; run this in the stream\'s worktree');
    const status = JSON.parse(execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: join(root, '.streams', id), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    if (status.API_URL !== `http://127.0.0.1:${p.api}`) throw new Error(`stream ${id} is not running on ${p.api}; start it with SL_STREAM=${id} pnpm db:start`);
    // Local stack keys only (they are generated per stack and never valid anywhere else).
    writeFileSync(join(root, 'api/.dev.vars'), [
      `SUPABASE_URL=${status.API_URL}`, `SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}`, `SUPABASE_SECRET_KEY=${status.SECRET_KEY}`, 'SL_ENVIRONMENT=local', '',
    ].join('\n'));
    writeFileSync(join(root, 'frontend/.env.local'), [
      `VITE_SUPABASE_URL=${status.API_URL}`, `VITE_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}`,
      'VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA', 'VITE_API_URL=', '',
    ].join('\n'));
    process.stdout.write(`stream ${id}: wrote api/.dev.vars and frontend/.env.local; serve with: (cd api && pnpm exec wrangler dev --port ${p.worker}) and (cd frontend && API_PROXY_TARGET=http://127.0.0.1:${p.worker} pnpm exec vite --port ${p.vite} --strictPort)\n`);
    return;
  }
  throw new Error('usage: node scripts/stream-env.mjs <a|b|c> init|env|ports');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
