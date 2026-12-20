// Group: tooling. The R10 UI walkthrough script refuses anything but this repository's local stack, never prints or
// writes a key, and removes what it creates, so it can be rerun safely. (The walkthrough itself needs a browser and the
// running app; it is run by hand or by the agent and recorded in the item's walkthrough.)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const script = readFileSync(join(__dirname, '../../../scripts/ui-walkthrough/roles.mjs'), 'utf8');

describe('ui walkthrough script', () => {
  it('refuses any target but the local stack on 127.0.0.1:54321', () => {
    expect(script).toMatch(/API_URL !== 'http:\/\/127\.0\.0\.1:54321'/);
    expect(script).not.toMatch(/supabase\.co/);
  });
  it('never prints keys', () => {
    expect(script).not.toMatch(/console\.log\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
  });
  it('cleans up the accounts and rows it creates, even after a failure', () => {
    expect(script).toMatch(/finally \{[\s\S]*deleteUser[\s\S]*\.delete\(\)/);
  });
  it('covers the dictator, scorer, captain and normal-user flows', () => {
    for (const step of ['Captains', 'Scorers', 'Access control', 'just the assigned match', 'Captain edits team name', 'normal user']) expect(script).toContain(step);
  });
});

describe('scorer phone walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/scorer.mjs');

  it.each([
    [['production'], {}, 'local|staging'],
    [['local'], { SL_WALKTHROUGH_PORT: '65536' }, 'valid local Vite port'],
  ])('rejects a bad invocation before connecting to any service', (args, env, message) => {
    const result = spawnSync(process.execPath, [runner, ...args], {
      env: { ...process.env, ...env },
      encoding: 'utf8',
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(message);
  });

  it('checks the stack and Worker before writing temporary fixtures', () => {
    const scorer = readFileSync(runner, 'utf8');
    // walkTarget checks the stack (local: localProblems; staging: verifyTarget and the staging Worker) before anything is written.
    expect(scorer).toMatch(/await walkTarget\(root, targetName\)[\s\S]*environment, 'local'[\s\S]*await createFixtures/);
    expect(scorer).toMatch(/finally \{[\s\S]*cleanupFixtures\(db, made\)/);
    expect(scorer).not.toMatch(/console\.log\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
  });
});

describe('offline scoring walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/scorer-offline.mjs');

  it('rejects a bad invocation before connecting to any service', () => {
    const result = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('local|staging');
  });

  it('checks the stack and Worker before making fixtures, removes them after, and prints no key', () => {
    const offline = readFileSync(runner, 'utf8');
    expect(offline).toMatch(/await walkTarget\(root, targetName\)[\s\S]*environment, 'local'[\s\S]*await createFixtures/);
    expect(offline).toMatch(/finally \{[\s\S]*cleanupFixtures\(db, made\)/);
    expect(offline).not.toMatch(/console\.(log|error)\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
  });

  it('covers the offline reload, single application, conflict, revocation and invitation steps', () => {
    const offline = readFileSync(runner, 'utf8');
    for (const step of ['setOffline(true)', 'page.reload()', 'one receipt per queued action', 'Send mine', 'a revoked scorer writes nothing', 'for a different account', 'Accept and score']) expect(offline).toContain(step);
  });
});

it('refuses a production target for the pool ordering walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/pools.mjs');
  const result = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('local|staging');
});

describe('match details walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/match-details.mjs');

  it('rejects a bad invocation before connecting to any service', () => {
    const result = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('local|staging');
  });

  it('checks the stack first, removes its fixtures, prints no key, and covers each new event and the public page', () => {
    const details = readFileSync(runner, 'utf8');
    expect(details).toMatch(/await walkTarget\(root, targetName\)[\s\S]*environment, 'local'[\s\S]*await createFixtures/);
    expect(details).toMatch(/finally \{[\s\S]*cleanupFixtures\(db, made\)/);
    expect(details).not.toMatch(/console\.(log|error)\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
    for (const step of ["'Penalty'", "'Missed penalty'", "'Coming on'", "'Half time'", 'only the goal counts', '/matches/']) expect(details).toContain(step);
  });
});

describe('division lifecycle walkthrough', () => {
  const lifecycle = readFileSync(join(__dirname, '../../../scripts/ui-walkthrough/divisions.mjs'), 'utf8');

  it('guards both targets before starting the site or making fixtures', () => {
    expect(lifecycle).toMatch(/verifyTarget\(env\), \.\.\.verifySite\(site\)/);
    expect(lifecycle).toMatch(/localProblems\(keys,/);
    expect(lifecycle).toMatch(/const \{ db, site, access, storageKey, keys \} = supabase\(\)/);
    expect(lifecycle).toMatch(/finally \{[\s\S]*db.remove\('seasons'[\s\S]*db.deleteUser/);
  });

  it('reports the served commit and uses named scenario evidence', () => {
    expect(lifecycle).toMatch(/servedCommit: version.commit, steps/);
    for (const scenario of ['create, publish, reorder', 'hide, archive and restore', 'configure sections', 'validate and audit']) {
      expect(lifecycle).toContain(scenario);
    }
  });
});

describe('teaming walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/teaming.mjs');

  it('refuses a production target and cleans up staged accounts when a browser step fails', () => {
    const result = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('local|staging');
    expect(readFileSync(runner, 'utf8')).toMatch(/finally \{[\s\S]*await target\.cleanup\(\)/);
  });
});

describe('versioned rules walkthrough', () => {
  const rules = readFileSync(join(__dirname, '../../../scripts/ui-walkthrough/rules.mjs'), 'utf8');

  it('guards both targets and removes history only on the local database', () => {
    expect(rules).toMatch(/verifyTarget\(env\), \.\.\.verifySite\(site\)/);
    expect(rules).toMatch(/localProblems\(keys,/);
    expect(rules).toMatch(/if \(divisionId && local\) \{[\s\S]*127\.0\.0\.1:54322[\s\S]*session_replication_role/);
    expect(rules).toMatch(/finally \{[\s\S]*archived: true[\s\S]*db\.deleteUser/);
    expect(rules).not.toMatch(/console\.log\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
  });

  it('reports the served commit and covers the item scenarios', () => {
    expect(rules).toMatch(/servedCommit: version.commit, steps/);
    for (const scenario of ['migrated rules', 'build and preview', 'publish and history', 'refusals']) expect(rules).toContain(scenario);
  });
});

describe('sign-in access walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/allowlist.mjs');

  it('refuses an unknown target before connecting to any service', () => {
    const result = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('local|staging');
  });

  it('uses the shared target, both engines and the narrow widths, and removes the accounts it made', () => {
    const script = readFileSync(runner, 'utf8');
    expect(script).toContain("from './target.mjs'");
    expect(script).toMatch(/\['chromium', 390\], \['webkit', 320\]/);
    expect(script).toMatch(/finally \{[\s\S]*deleteUser/);
    expect(script).not.toMatch(/console\.log\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
  });
});

describe('season exports walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/exports.mjs');
  const text = readFileSync(runner, 'utf8');

  it('rejects an unknown target before connecting to any service', () => {
    const result = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('usage: node scripts/ui-walkthrough/exports.mjs local|staging');
  });

  it('runs both engines, checks the file against the database, the refusal and the history, and removes its accounts', () => {
    expect(text).toMatch(/\[\['chromium', 390\], \['webkit', 320\]\]/);
    for (const check of ['the file has one row per confirmed registration', 'is refused to a normal account', "table_name=eq.season_exports"]) expect(text).toContain(check);
    expect(text).toMatch(/finally \{[\s\S]*archived: true/);
    expect(text).toMatch(/await target\.cleanup\(\)/);
    expect(text).not.toMatch(/console\.log\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
  });
});

describe('lineups walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/lineups.mjs');

  it('refuses an unknown target before connecting to any service', () => {
    const result = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('local|staging');
  });

  it('uses the shared target, both engines and the narrow widths, and removes the accounts it made', () => {
    const script = readFileSync(runner, 'utf8');
    expect(script).toContain("from './target.mjs'");
    expect(script).toMatch(/\['chromium', 390\], \['webkit', 320\]/);
    expect(script).toMatch(/finally \{[\s\S]*deleteUser/);
    expect(script).not.toMatch(/console\.log\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
  });
});

describe('squad rules walkthrough', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/squadrules.mjs');

  it('refuses an unknown target before connecting to any service', () => {
    const result = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('local|staging');
  });

  it('uses the shared target, both engines and the narrow widths, and removes the accounts it made', () => {
    const script = readFileSync(runner, 'utf8');
    expect(script).toContain("from './target.mjs'");
    expect(script).toMatch(/\['chromium', 390\], \['webkit', 320\]/);
    expect(script).toMatch(/finally \{[\s\S]*deleteUser/);
    expect(script).not.toMatch(/console\.log\([^)]*(SECRET_KEY|PUBLISHABLE_KEY|access_token)/);
  });
});

it('keeps the public legal walkthrough on guarded targets and tests both engines at both widths', () => {
  const source = readFileSync(join(__dirname, '../../../scripts/ui-walkthrough/legal.mjs'), 'utf8');
  for (const required of ['walkTarget(root, name)', "['chromium', 'webkit']", '[320, 390]',
    'document.documentElement.scrollWidth <= innerWidth', 'await target.cleanup()']) {
    expect(source).toContain(required);
  }
});

it('runs the partner walkthrough through the guarded target and never captures an issued key', () => {
  const source = readFileSync(join(__dirname, '../../../scripts/ui-walkthrough/partner-feed.mjs'), 'utf8');
  const refused = spawnSync(process.execPath, [join(__dirname, '../../../scripts/ui-walkthrough/partner-feed.mjs'), 'production'], { encoding: 'utf8' });
  expect(refused.status).not.toBe(0);
  expect(refused.stderr).toContain('local|staging');
  expect(source).toMatch(/walkTarget\(root, name\)[\s\S]*await shown.waitFor[\s\S]*page.screenshot[\s\S]*await target.cleanup\(\)/);
});

it('guards the poster redraw walkthrough and cleans up its synthetic fixtures', () => {
  const runner = join(__dirname, '../../../scripts/ui-walkthrough/posters.mjs');
  const refused = spawnSync(process.execPath, [runner, 'production'], { encoding: 'utf8' });
  expect(refused.status).not.toBe(0);
  expect(refused.stderr).toContain('posters.mjs local|staging');
  const source = readFileSync(runner, 'utf8');
  expect(source).toMatch(/walkTarget\(root, targetName\)[\s\S]*Auto-pick players[\s\S]*finally \{[\s\S]*target\.cleanup\(\)/);
});
