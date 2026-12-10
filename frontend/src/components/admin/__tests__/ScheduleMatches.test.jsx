// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScheduleMatches from '../ScheduleMatches';

const state = vi.hoisted(() => ({ stages: [] }));
vi.mock('../../../hooks/useApi', () => ({
  useLiveApi: vi.fn(),
  useApi: (endpoint) => ({
    data: endpoint?.startsWith('/standings?') ? { data: { competition: { stages: state.stages, teams: [] } } } : { data: [] },
  }),
}));
vi.mock('../../../lib/supabase', () => ({ supabase: {} }));
vi.mock('../DivisionSwitch', async () => {
  const { useEffect } = await import('react');
  return { DivisionSwitch: ({ onChange }) => { useEffect(() => { onChange('new-division'); }, [onChange]); return null; } };
});
const show = () => render(<MemoryRouter><ScheduleMatches /></MemoryRouter>);
afterEach(cleanup);

describe('the fixture generator bracket preview', () => {
  it('uses stages for a newly named division and draws fixtures from their slots', () => {
    state.stages = [{ id: 'new-cup', kind: 'knockout', name: 'New cup', slots: [{
      id: 'qf', code: 'QF1', roundOrder: 1, roundLabel: 'Quarter-finals', position: 1,
      home: { label: 'Seed 1' }, away: { label: 'Seed 8' },
    }] }];
    show();
    expect(screen.getByRole('heading', { name: 'Bracket preview' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'QF1' })).toBeTruthy();
    expect(screen.getByText('Seed 8')).toBeTruthy();
  });

  it('omits the preview for a league-only season', () => {
    state.stages = [{ id: 'league', kind: 'league', name: 'League' }];
    show();
    expect(screen.queryByRole('heading', { name: 'Bracket preview' })).toBeNull();
  });
});
