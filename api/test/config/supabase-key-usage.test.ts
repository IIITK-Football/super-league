// Group: config. Where each Supabase key may be used. The secret key bypasses RLS, so every file
// that uses it is listed here on purpose: adding one means adding it to this list (and to
// docs/supabase-key-usage.md) in the same change, with a reason.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const api = join(__dirname, '../..');
const repo = join(api, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', '.git'].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

const serverSources = [join(api, 'src/index.ts'), ...walk(join(api, 'src/handlers')), ...walk(join(api, 'src/lib'))].filter(
  (p) => !/lib\/(supabase\/keys|supabase\/clients|env)\.ts$/.test(p),
);
const rel = (p: string) => relative(api, p).split('\\').join('/');
const read = (p: string) => readFileSync(p, 'utf8');
// A file is elevated when it builds the secret-key client (jobClient) or reads the secret key itself.
const ELEVATED_USE = /jobClient\b|secretKey\(\)|SUPABASE_SECRET_KEY/;

// Files that genuinely use the secret key, with why. Reasons are summarised in docs/supabase-key-usage.md.
const ELEVATED: Record<string, string> = {
  'src/index.ts': 'scheduled deadline sweep with no HTTP entry point',
  'src/handlers/standings.ts': 'compute a public season table from gated fixtures without returning any fixture details',
  'src/handlers/dev-session.ts': 'verify and sign in fixed synthetic accounts on local and staging only',
  // World Cup archive reads (frozen, D-02) of tables with no public read policy: owner-approved exceptions to the D-04
  // allowlist (2026-11-26). Read-only; their submissions are closed and no longer write.
  'src/handlers/wc-leaderboard.ts': 'archive read, no public policy on wc_leaderboard',
  'src/handlers/wc-players.ts': 'archive read, no public policy on wc_players',
  'src/handlers/wc-predictions-awards.ts': 'archive read, no public policy on wc_award_predictions',
  'src/handlers/wc-predictions-groups.ts': 'archive read, no public policy on wc_group_predictions',
};

describe('Supabase key usage (backend)', () => {
  it('no source still reads the legacy key variable names', () => {
    const offenders = serverSources.filter((p) => /SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY/.test(read(p))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('only the listed files use the secret key', () => {
    const users = serverSources.filter((p) => ELEVATED_USE.test(read(p))).map(rel).sort();
    const listed = Object.keys(ELEVATED).sort();
    const unlisted = users.filter((f) => !listed.includes(f));
    const stale = listed.filter((f) => !users.includes(f));
    expect(unlisted, `New elevated-key usage: add it to ELEVATED with a reason and to docs/supabase-key-usage.md`).toEqual([]);
    expect(stale, 'Listed but no longer using the secret key: remove it from ELEVATED').toEqual([]);
  });

  it('shared lib code never uses the secret key', () => {
    const offenders = serverSources.filter((p) => /^src\/lib\//.test(rel(p)))
      .filter((p) => ELEVATED_USE.test(read(p))).map(rel);
    expect(offenders).toEqual([]);
  });

  // D-04: the factories in lib/supabase/clients.ts are the only place a client is built and the only reader of the
  // secret key, so every Data API call has the transport timeouts and Server-Timing accounting.
  it('only the client factories read the secret key', () => {
    const offenders = serverSources.filter((p) => /secretKey\(\)/.test(read(p))).map(rel);
    expect(offenders).toEqual([]);
    expect(read(join(api, 'src/lib/supabase/clients.ts'))).toMatch(/secretKey\(\)/);
  });

  it('handlers served by the Worker build every client through the factories', () => {
    const routeTable = read(join(repo, 'api/src/routes.ts'));
    const served = [...routeTable.matchAll(/'\.\/(handlers\/[^']+)'/g)].map((m) => `src/${m[1]}.ts`);
    expect(served.length).toBeGreaterThan(20);
    const direct = [...served, 'src/lib/roster/access.ts', 'src/lib/scope.ts']
      .filter((f) => /\bcreate(Server)?Client\(/.test(read(join(api, f))));
    expect(direct).toEqual([]);
    expect(read(join(repo, 'api/src/app.ts'))).not.toMatch(/\bcreateClient\(/);
  });

  it('nothing exposes a Supabase key through a NEXT_PUBLIC_ name', () => {
    const offenders = serverSources.filter((p) => /NEXT_PUBLIC_SUPABASE_(SECRET|SERVICE)/.test(read(p))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('elevated code runs only in server handlers or the Worker scheduler', () => {
    for (const file of Object.keys(ELEVATED)) {
      if (file === 'src/index.ts') {
        expect(read(join(api, file))).toMatch(/async scheduled\(\) \{[\s\S]*?jobClient\(\)\.rpc\('expire_match_clocks'\)/);
        expect(read(join(api, file)).split('fetch:')[1]).not.toContain('jobClient');
      } else {
        expect(file).toMatch(/^src\/handlers\/[a-z-]+\.ts$/);
      }
      expect(read(join(api, file))).not.toMatch(/^['"]use client['"]/m);
    }
  });
});

describe('Supabase key usage (frontend bundle and Pages Functions)', () => {
  const frontendSources = [...walk(join(repo, 'frontend/src')), ...walk(join(repo, 'frontend/functions'))];

  it('contains no elevated key name or value format', () => {
    const offenders = frontendSources
      .filter((p) => !/__tests__/.test(p))
      .filter((p) => !/frontend\/src\/lib\/env\.js$/.test(p)) // the guard that rejects these names
      .filter((p) => /SUPABASE_SECRET_KEY|SERVICE_ROLE|sb_secret_|secretKey/.test(read(p)))
      .map((p) => relative(repo, p));
    expect(offenders).toEqual([]);
  });
});

describe('Supabase keys in the Worker configuration (D-04)', () => {
  // wrangler.jsonc is committed and deployed as plain vars; the URL and keys are Worker secrets (or .dev.vars locally).
  const config = read(join(repo, 'api/wrangler.jsonc')).replace(/^\s*\/\/.*$/gm, '');
  it('declares no Supabase key or URL as a committed variable, in any environment', () => {
    expect(config).not.toMatch(/"SUPABASE_(SECRET_KEY|PUBLISHABLE_KEY|URL)"\s*:/);
    expect(config).not.toMatch(/sb_secret_|sb_publishable_/);
  });

  it('keeps the local Worker secrets file out of git', () => {
    expect(read(join(repo, 'api/.gitignore'))).toMatch(/^\.dev\.vars$/m);
  });
});

