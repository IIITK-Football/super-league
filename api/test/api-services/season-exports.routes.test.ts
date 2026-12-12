import { describe, expect, it } from 'vitest';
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

describe('the events export row', () => {
  it('keeps a goal\u2019s assist, a substitution\u2019s player coming on and how a goal was scored in their own columns', async () => {
    const { eventRow, EVENT_COLUMNS } = await import('../../src/seasonExports');
    const team = (id: string) => ({ h: 'Reds', a: 'Blues' } as Record<string, string>)[id];
    const player = (id: string) => ({ p1: 'Ada', p2: 'Bo' } as Record<string, string>)[id];
    const m = { date: '2026-12-01', home_team_id: 'h', away_team_id: 'a' };
    expect(EVENT_COLUMNS).toEqual(['Date', 'Match', 'Minute', 'Event', 'Team', 'Player', 'Assist', 'Came on', 'How']);
    expect(eventRow({ kind: 'goal', team_id: 'h', player_id: 'p1', assist_player_id: 'p2', detail: 'penalty', minute: 45, added_minute: 2 }, m, team, player))
      .toMatchObject({ Match: 'Reds v Blues', Minute: '45+2', Event: 'goal', Player: 'Ada', Assist: 'Bo', 'Came on': '', How: 'penalty' });
    expect(eventRow({ kind: 'sub', team_id: 'h', player_id: 'p1', assist_player_id: 'p2', detail: null, minute: 60 }, m, team, player))
      .toMatchObject({ Event: 'sub', Player: 'Ada', Assist: '', 'Came on': 'Bo', How: '' });
    expect(eventRow({ kind: 'half_time', team_id: null, player_id: null, assist_player_id: null, minute: 45 }, m, team, player))
      .toMatchObject({ Event: 'half_time', Team: '', Player: '' });
    expect(eventRow({ kind: 'shootout_kick', team_id: 'a', player_id: 'p2', assist_player_id: null, kick_order: 2, kick_scored: false, minute: null }, m, team, player))
      .toMatchObject({ Minute: null, Event: 'shootout_kick', Team: 'Blues', Player: 'Bo', How: 'kick 2, missed' });
  });
});
