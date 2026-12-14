// Group: tooling. The final legacy sweep: no runtime code depends on a surface a slice retired. Run-once production
// scripts (scripts/sql, the roster rehearsal) and the preserved history tables are history, not runtime, and are exempt.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../..');
const RUNTIME = ['api/src', 'frontend/src', 'frontend/functions', 'frontend/index.html', '.github/workflows', 'supabase/seed.sql'];
const SKIP_DIR = new Set(['node_modules', '__tests__', 'dist', '.wrangler']);
const TEXT = /\.(ts|tsx|js|jsx|mjs|html|yml|yaml|sql|json)$/;

function files(path: string): string[] {
  const full = join(root, path);
  const s = statSync(full, { throwIfNoEntry: false });
  if (!s) return [];
  if (s.isFile()) return [path];
  return readdirSync(full).flatMap((name) => (SKIP_DIR.has(name) ? [] : files(join(path, name))));
}

const sources = RUNTIME.flatMap(files)
  .filter((f) => TEXT.test(f) && !/\.test\.[jt]sx?$/.test(f))
  .map((f) => ({ file: relative(root, join(root, f)), text: readFileSync(join(root, f), 'utf8') }));

// name -> files allowed to mention it, with the reason
const RETIRED: Record<string, { pattern: RegExp; allowed?: Record<string, string> }> = {
  team_members: { pattern: /\bteam_members\b/ },
  'players.team_id': { pattern: /\bplayers\.team_id\b/ },
  legacy_player_assist_counts: { pattern: /\blegacy_player_assist_counts\b/ },
  rules_md: { pattern: /\brules_md\b/ },
  freshers_fixtures: { pattern: /\bfreshers_fixtures\b/ },
  team_registrations: {
    pattern: /(?<!legacy_)\bteam_registrations\b/,
    allowed: { 'frontend/src/components/admin/AuditHistory.jsx': 'labels audit rows written before the table was retired' },
  },
  'the Next.js API': { pattern: /NEXT_PUBLIC_|next\/server|from 'next'/ },
  'the screenshot job and its repository secrets': { pattern: /og-screenshots\.yml|secrets\.(?:R2_BUCKET_NAME\b|SCREENSHOT_R2_)/ },
  'screenshot-based share previews': { pattern: /\/api\/media\/screenshot\/home\.png/ },
};

describe('retired surfaces', () => {
  it('scans a real set of runtime files', () => {
    expect(sources.length).toBeGreaterThan(200);
  });

  for (const [name, { pattern, allowed = {} }] of Object.entries(RETIRED)) {
    it(`no runtime code uses ${name}`, () => {
      const hits = sources.filter((s) => pattern.test(s.text) && !(s.file in allowed)).map((s) => s.file);
      expect(hits).toEqual([]);
    });
  }
});
