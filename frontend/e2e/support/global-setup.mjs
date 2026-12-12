// Makes the throwaway accounts and the second season the specs need, in the LOCAL stack only (walkTarget refuses
// anything else), and removes them afterwards. The sessions travel to the specs in one environment variable.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from '../../../scripts/ui-walkthrough/target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

export default async function globalSetup(config) {
  const base = config.projects[0].use.baseURL;
  const alive = await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false);
  if (!alive) throw new Error(`The app is not answering at ${base}. Start the Worker and Vite first (docs/local-development.md).`);

  const target = await walkTarget(root, 'local');
  const { db } = target;
  const run = Date.now().toString(36);
  const [division] = await db.select('divisions', 'visibility=eq.public&select=id,slug,name,seasons(id,slug,is_current)&order=sort_order&limit=2');
  const [, other] = await db.select('divisions', 'visibility=eq.public&select=slug,name&order=sort_order&limit=2');
  const current = division.seasons.find((s) => s.is_current) ?? division.seasons[0];

  // A second, earlier season so the season picker has something to switch to.
  const earlier = (await db.insert('seasons', [{ visibility: 'public', division_id: division.id, slug: `e2e-${run}`, name: `E2E ${run}`, is_current: false }]))[0];

  const [entry] = await db.select('team_entries', `season_id=eq.${current.id}&select=id,team_id&limit=1`);
  const [match] = await db.select('matches', `season_id=eq.${current.id}&select=id&limit=1`);
  const who = {};
  for (const [label, roles] of [['normal', []], ['captain', ['captain']], ['scorer', ['scorer']], ['editor', ['editor']], ['dictator', ['dictator']]]) {
    who[label] = await db.account(`sl-e2e-${run}-${label}@iiitkottayam.ac.in`);
    for (const role of roles) await db.insert('user_roles', [{ user_id: who[label].id, role }]);
  }
  await db.insert('captain_assignments', [{ team_entry_id: entry.id, user_id: who.captain.id }]);
  await db.insert('scorer_assignments', [{ user_id: who.scorer.id, season_id: current.id }]);

  process.env.SL_E2E_WORLD = JSON.stringify({
    storageKey: target.storageKey,
    division: division.slug, divisionName: division.name, season: current.slug,
    otherDivision: other.slug, otherDivisionName: other.name,
    earlierSeason: earlier.slug, earlierSeasonName: earlier.name, matchId: match?.id ?? null,
    sessions: Object.fromEntries(Object.entries(who).map(([label, account]) => [label, account.session])),
  });

  return async () => {
    await target.cleanup();
    await db.remove('seasons', `id=eq.${earlier.id}`);
  };
}
