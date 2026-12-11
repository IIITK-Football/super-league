// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { PoolStage } from '../Standings';

afterEach(cleanup);
const row = (teamId, rank, points) => ({
  rank, teamId, teamName: `Team ${teamId}`, logoUrl: null, shortName: null, form: [],
  stats: { matchesPlayed: 2, won: 1, drawn: 0, lost: 1, goalsFor: 2, goalsAgainst: 1, goalDifference: 1, points },
});
const stage = {
  kind: 'groups', rules: { advance_per_group: 1 },
  groups: [
    { id: 'a', code: 'A', name: 'Pool A', table: [row('A1', 1, 6), row('A2', 2, 3)] },
    { id: 'b', code: 'B', name: 'Pool B', table: [row('B1', 1, 6), row('B2', 2, 3)] },
  ],
  best: { rank: 2, count: 1, rows: [row('B2', 1, 3), row('A2', 2, 3)] },
};

describe('a pools stage on the standings page', () => {
  it('shows every pool and the best teams placed across them', () => {
    render(<MemoryRouter><PoolStage stage={stage} division="cup" season="2027" /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Pool A' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pool B' })).toBeTruthy();
    const best = screen.getByRole('region', { name: 'Best 2nd-placed teams' });
    expect(within(best).getByText('Team B2')).toBeTruthy();
  });

  it('says when the pools are not drawn', () => {
    render(<MemoryRouter><PoolStage stage={{ kind: 'groups', groups: [] }} division="cup" season="2027" /></MemoryRouter>);
    expect(screen.getByText('The pools have not been drawn yet.')).toBeTruthy();
  });
});
