import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const [name, flag, shots] = process.argv.slice(2);
if (!['local', 'staging'].includes(name) || (flag && (flag !== '--shots' || !shots))) {
  throw new Error('usage: node scripts/ui-walkthrough/partner-feed.mjs local|staging [--shots <folder>]');
}
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, name);
const { db, site } = target;
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const tag = `partner-check-${Date.now().toString(36)}`;
const steps = [];
const cleanup = [];
const issued = [];
const request = (path, token, init = {}) => fetch(`${site}/api${path}`, {
  ...init, headers: { ...target.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
});
const checkFit = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
const make = async (table, fields) => {
  const [row] = await db.insert(table, fields);
  cleanup.unshift([table, row.id]);
  return row;
};

let dictator;
try {
  dictator = await db.account(`${tag}@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const fan = await db.account(`${tag}-fan@iiitkottayam.ac.in`);
  assert.equal((await request('/admin/partner-keys', fan.token)).status, 403);
  const division = await make('divisions', { slug: tag, name: 'Partner walkthrough', visibility: 'public' });
  const season = await make('seasons', { division_id: division.id, slug: 'archive', name: 'Archive', status: 'completed', visibility: 'public' });
  const hidden = await make('seasons', { division_id: division.id, slug: 'closed', name: 'Closed', visibility: 'hidden' });
  const home = await make('teams', { name: `Home ${tag}` });
  const away = await make('teams', { name: `Away ${tag}` });
  await make('team_entries', { season_id: season.id, team_id: home.id });
  await make('team_entries', { season_id: season.id, team_id: away.id });
  const fixture = await make('matches', { season_id: season.id, date: '2026-12-09T09:00:00Z',
    home_team_id: home.id, away_team_id: away.id, status: 'scheduled' });
  const award = async score => {
    const result = await db.as(dictator.token)('/rest/v1/rpc/award_match_result', {
      method: 'POST', body: JSON.stringify({ p_match: fixture.id, p_kind: 'walkover', p_home: score, p_away: 0, p_reason: 'Synthetic walkthrough' }),
    });
    assert.equal(result.status, 204);
  };
  await award(1);
  let corrected = false;
  for (const engine of ['chromium', 'webkit']) {
    const browser = await playwright[engine].launch();
    try {
      for (const width of [320, 390]) {
        const label = `${tag}-${engine}-${width}`;
        const context = await browser.newContext({ viewport: { width, height: 844 },
          userAgent: `SuperLeagueWalkthrough/${label}`, reducedMotion: 'reduce' });
        try {
          await target.prepare(context);
          await context.addInitScript(([storage, session]) => localStorage.setItem(storage, JSON.stringify(session)),
            [target.storageKey, dictator.session]);
          const page = await context.newPage();
          await page.goto(`${site}/dictator/club/partner-feed`);
          await page.getByRole('button', { name: 'Issue key' }).click();
          const form = page.getByRole('dialog', { name: 'Issue partner key' });
          await form.getByLabel('Partner name').fill(label);
          const created = page.waitForResponse(r => r.url().endsWith('/api/admin/partner-keys') && r.request().method() === 'POST');
          await form.getByRole('button', { name: 'Issue key' }).click();
          const result = await created;
          assert.equal(result.status(), 201);
          const { data: { id } } = await result.json();
          issued.push(id);
          const shown = page.getByRole('dialog', { name: 'Partner key issued' });
          const key = await shown.getByLabel('Partner key').inputValue();
          assert.ok(/^slp_[0-9a-f]{64}$/.test(key), 'a key was shown');
          await checkFit(page);
          await shown.getByRole('button', { name: /close/i }).click();
          await shown.waitFor({ state: 'hidden' });
          const read = headers => request('/partner/v1/feed', key, { headers });
          const first = await read();
          assert.equal(first.status, 200);
          const payload = await first.json();
          assert.ok(payload.seasons.some(row => row.id === season.id));
          assert.ok(!payload.seasons.some(row => row.id === hidden.id));
          assert.equal(payload.matches.find(row => row.id === fixture.id).home_score, corrected ? 2 : 1);
          const condition = { 'If-None-Match': first.headers.get('etag') };
          const same = await read(condition);
          assert.equal(same.status, 304);
          assert.equal(await same.text(), '');
          if (!corrected) {
            await award(2);
            const deadline = Date.now() + 36_000;
            let correction;
            while (Date.now() < deadline) {
              const response = await read(condition);
              if (response.status === 200) {
                correction = (await response.json()).matches.find(row => row.id === fixture.id);
                if (correction?.home_score === 2) break;
              }
              await sleep(1500);
            }
            assert.equal(correction?.home_score, 2);
            const [stored] = await db.select('matches', `id=eq.${fixture.id}&select=home_score`);
            assert.equal(stored.home_score, 2);
            corrected = true;
          }
          await page.getByRole('button', { name: label, exact: true }).click();
          await page.getByRole('dialog', { name: label }).getByRole('button', { name: 'Revoke key' }).click();
          const confirmation = page.getByRole('alertdialog');
          await confirmation.getByRole('button', { name: 'Revoke key' }).click();
          await page.getByText('Key revoked.', { exact: true }).waitFor();
          assert.equal((await read(condition)).status, 401);
          assert.equal((await request('/partner/v1/feed', null, { headers: condition })).status, 401);
          const history = await db.select('audit_log', `table_name=eq.partner_feed_keys&record_id=eq.${id}&select=action,changes`);
          assert.deepEqual(history.map(row => row.action).sort(), ['insert', 'update']);
          assert.ok(history.every(row => !('key_hash' in row.changes) && !('key' in row.changes)));
          await checkFit(page);
          if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-revoked.png`) });
          steps.push({ engine, width, result: 'Issue, authorized read, 304, hidden scope, revoke, audit and horizontal fit passed' });
        } finally {
          await context.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  if (dictator) for (const id of issued) await request(`/admin/partner-keys/${id}`, dictator.token, { method: 'DELETE' }).catch(() => {});
  for (const [table, id] of cleanup) await db.remove(table, `id=eq.${id}`);
  await target.cleanup();
}
console.log(JSON.stringify({ servedCommit: target.servedCommit, steps, correctedResult: true, shots }, null, 2));
