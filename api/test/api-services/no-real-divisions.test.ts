// Group: api-services. Local and staging hold no production names: the seed's divisions are fictional, and no application
// code, script or Worker setting names a real division by its slug. Divisions are data, so behavior comes from the
// division's own settings. The two bracket presentation files below are the only exception until the editable bracket
// mapping replaces them (a division's bracket view is still chosen by slug there).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');

// A real division slug as a value, a path segment or a query parameter. The project host (super-league.pages.dev) and the
// service name (super-league-api) are not divisions.
const REAL = /(['"`/=.])(super-league(?![.-]pages|-api)|wsl|freshers)(?=['"`/&?\s)]|$)/;
const BRACKET_PRESENTATION = [
  'frontend/src/components/admin/ScheduleMatches.jsx',
  'frontend/src/data/standingsConfig.js',
];

describe('no real division names in the synthetic data or the code', () => {
  it('the seed names fictional divisions only', () => {
    const seed = read('supabase/seed.sql');
    expect(seed).not.toMatch(/super-league|\bwsl\b|\bWSL\b|Super League|\bFreshers\b/);
    expect(seed).toMatch(/'harbor-league'.*'ridge-cup'|'ridge-cup'/s);
  });

  it('no application code or script outside the bracket presentation names one', () => {
    const files = tracked.filter((f) =>
      (f.startsWith('api/src/') || f.startsWith('frontend/src/') || f.startsWith('frontend/functions/') || f.startsWith('scripts/'))
      && /\.(ts|tsx|js|jsx|mjs|sh)$/.test(f)
      && !/(^|\/)(__tests__|test)\/|\.(test|spec)\.[jt]sx?$/.test(f)
      && !BRACKET_PRESENTATION.includes(f));
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter((f) => read(f).split('\n').some((line) => REAL.test(line)));
    expect(offenders).toEqual([]);
  });

  it('keeps the bracket exception small and real', () => {
    for (const file of BRACKET_PRESENTATION) expect(read(file)).toMatch(REAL);
  });
});
