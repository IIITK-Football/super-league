import { expect, it } from 'vitest';
import { routes } from '../../src/routes';
import { toCsv, EXPORT_KINDS, FINDINGS } from '../../src/seasonExports';

const id = '0b1d2c3e-0000-4000-8000-000000000001';

it('mounts the export routes and refuses a signed-out caller before reading anything', async () => {
  const summary = await routes.find(([path]) => path === '/admin/seasons/:id/exports')![1]();
  expect((await summary.GET!(new Request(`http://localhost/api/admin/seasons/${id}/exports`), { params: Promise.resolve({ id }) })).status).toBe(401);
  const download = await routes.find(([path]) => path === '/admin/seasons/:id/exports/:kind')![1]();
  expect((await download.GET!(new Request(`http://localhost/api/admin/seasons/${id}/exports/registrations`), { params: Promise.resolve({ id, kind: 'registrations' }) })).status).toBe(401);
});

it('writes CSV that quotes, joins lists and defuses spreadsheet formulas', () => {
  const csv = toCsv({ columns: ['Name', 'Position'], rows: [{ Name: '=SUM(A1)', Position: ['CB', 'CDM'] }, { Name: 'Bob, "B"', Position: null }] });
  expect(csv).toBe(`Name,Position\r\n'=SUM(A1),CB / CDM\r\n"Bob, ""B""",\r\n`);
});

it('explains every finding the database can report', () => {
  expect(EXPORT_KINDS).toEqual(['registrations', 'rosters', 'results', 'events', 'stats']);
  for (const code of ['incomplete_registration', 'duplicate_player', 'duplicate_roll_number', 'link_conflict', 'confirmed_not_placed', 'roster_not_registered',
    'match_team_missing', 'match_team_not_entered', 'event_wrong_team', 'event_player_not_rostered', 'score_below_events', 'score_above_events']) {
    expect(FINDINGS[code]?.title, code).toBeTruthy();
  }
});
