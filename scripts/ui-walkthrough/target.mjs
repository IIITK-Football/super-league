// Where a walkthrough runs: the LOCAL stack (web :5173 → Worker :8787 → Supabase :54322, all from this checkout), or
// STAGING (the develop site behind Cloudflare Access and the staging Supabase project). Staging reads
// .env.staging.local (git-ignored) and refuses any project but staging (verifyTarget); the Access service token comes
// from the Keychain and is sent only to the staging site. Production is never a target.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { localProblems, localStackPorts, serverApi } from '../parity/lib.mjs';
import { STAGING_REF, loadEnvText, verifyTarget } from '../staging-checks.mjs';
import { accessHeaders, verifySite } from '../staging-media-check.mjs';

// Every account a walkthrough makes through target.db.account is remembered, and target.cleanup() deletes them, so
// staging never collects walkthrough accounts (its seed refuses to run past 20 non-fixture accounts).
function tracked(db) {
  const made = [];
  return {
    db: { ...db, account: async (email) => { const a = await db.account(email); made.push(a.id); return a; } },
    cleanup: async () => { for (const id of made.splice(0)) await db.deleteUser(id).catch(() => {}); },
  };
}

export async function walkTarget(root, name) {
  if (name === 'local') {
    // SL_STREAM=a|b|c points at that stream's stack and its Vite port; SL_WALKTHROUGH_PORT still overrides the port.
    const stack = localStackPorts();
    const port = Number(process.env.SL_WALKTHROUGH_PORT ?? stack.vite);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('Use a valid local Vite port.');
    const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: join(root, stack.dir), encoding: 'utf8' });
    if (status.status !== 0) throw new Error('Local Supabase must be running.');
    const keys = JSON.parse(status.stdout.slice(status.stdout.indexOf('{')));
    const problems = localProblems(keys, readFileSync(join(root, 'api/.dev.vars'), 'utf8'));
    if (problems.length) throw new Error(problems.join('; '));
    const { db, cleanup } = tracked(serverApi({ url: keys.API_URL, secretKey: keys.SECRET_KEY, publishableKey: keys.PUBLISHABLE_KEY }));
    return {
      name, local: true, site: `http://127.0.0.1:${port}`, headers: {}, db, cleanup,
      storageKey: 'sb-127-auth-token',
      servedCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
      prepare: async () => {},
    };
  }
  if (name !== 'staging') throw new Error('The target is local or staging.');
  const env = loadEnvText(readFileSync(join(root, '.env.staging.local'), 'utf8'));
  const site = (process.env.STAGING_SITE_URL || 'https://develop.super-league.pages.dev').replace(/\/+$/, '');
  const problems = [...verifyTarget(env), ...verifySite(site)];
  if (problems.length) throw new Error(`refusing to run: ${problems.join('; ')}`);
  const headers = accessHeaders();
  // The browser gets the site's own Access cookie, scoped to that host only.
  const response = await fetch(`${site}/`, { headers, redirect: 'manual' });
  const cookie = (response.headers.getSetCookie?.() ?? []).map((c) => /^CF_Authorization=([^;]+)/.exec(c)?.[1]).find(Boolean);
  if (!cookie) throw new Error(`Cloudflare Access gave no session cookie (status ${response.status}); check the service token`);
  const health = await (await fetch(`${site}/api/health`, { headers })).json().catch(() => ({}));
  if (health.environment !== 'staging') throw new Error(`the site's Worker is not the staging Worker (${health.environment})`);
  const { db, cleanup } = tracked(serverApi({ url: env.SUPABASE_URL, secretKey: env.SUPABASE_SECRET_KEY, publishableKey: env.SUPABASE_PUBLISHABLE_KEY }));
  return {
    name, local: false, site, headers, db, cleanup,
    storageKey: `sb-${STAGING_REF}-auth-token`,
    servedCommit: health.commit ?? null,
    prepare: (context) => context.addCookies([{ name: 'CF_Authorization', value: cookie, url: site, httpOnly: true, secure: true }]),
  };
}

// A synthetic size x size PNG (500 is the portrait rule), drawn in code: no real photo is used anywhere.
export async function syntheticPortrait(size = 500) {
  const { deflateSync, crc32 } = await import('node:zlib');
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = Buffer.alloc((size * 3 + 1) * size, 0x60);
  for (let y = 0; y < size; y += 1) rows[y * (size * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// The complete card an applicant sends with submit_registration (every FUT detail is required, owner 2026-12-13): the
// portrait is uploaded through the real Worker route for the applicant's own account.
export async function registrationCard(target, token, division, season = '2030') {
  const form = new FormData();
  form.append('image', new Blob([await syntheticPortrait()], { type: 'image/png' }), 'portrait.png');
  const response = await fetch(`${target.site}/api/registration/portrait?division=${encodeURIComponent(division)}&season=${encodeURIComponent(season)}`, {
    method: 'POST', headers: { ...(target.headers || {}), Authorization: `Bearer ${token}` }, body: form,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.data?.imageUrl) throw new Error(`the portrait upload was refused (${response.status}): ${result.message ?? ''}`);
  return { rating: 70, style: 'Power Shot', stats: { Pace: 70, Shooting: 70, Passing: 70, Dribbling: 70, Defending: 70, Physicality: 70 }, portrait: result.data.imageUrl };
}
