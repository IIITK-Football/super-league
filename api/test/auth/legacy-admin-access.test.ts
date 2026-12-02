// Group: auth-identity. The legacy stored role 'admin' grants nothing (SL-003): no backend route or helper may list it
// as an accepted role. Account rows still holding it are mapped by a reviewed per-person step, not by code. The World
// Cup routes are a separate workstream and are checked there. The database side is pinned by
// supabase/tests/database/011_legacy_admin.test.sql.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const api = join(__dirname, '../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return name === 'wc' || name === 'node_modules' ? [] : files(path);
  if (name.startsWith('wc-')) return [];
  return /\.(ts|tsx|js)$/.test(name) ? [path] : [];
});

describe('the legacy admin role grants nothing in the backend', () => {
  it('no route or helper accepts the stored role admin', () => {
    const offenders = [...files(join(api, 'src/handlers')), ...files(join(api, 'src/lib'))]
      .filter((f) => /(["'`])admin\1/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(api, f));
    expect(offenders).toEqual([]);
  });

  it('the scan covers the routes that used to accept it', () => {
    const scanned = files(join(api, 'src/handlers')).map((f) => relative(api, f));
    for (const route of ['src/handlers/admin-matches-live.ts', 'src/handlers/captain-team-branding.ts',
      'src/handlers/admin-newsletter.ts', 'src/handlers/admin-newsletter-image.ts']) {
      expect(scanned).toContain(route);
    }
  });
});
