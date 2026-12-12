// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { TopNavbar } from '../../components/TopNavbar';
import { SectionGate } from '../SectionGate';

const context = vi.hoisted(() => ({ league: null }));
vi.mock('../../context/LeagueContext', () => ({ useLeague: () => context.league }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

function league(scope = {}) {
  context.league = {
    division: 'inter',
    setDivision: vi.fn(), setSeasonSlug: vi.fn(),
    seasonScope: {
      ready: true, division: 'inter', divisionRecord: { name: 'Inter' }, requestedSeasonSlug: null,
      season: { slug: '2026' }, seasons: [],
      sections: [
        { key: 'rules', label: 'Competition rules', enabled: true, navVisible: true },
        { key: 'fixtures', label: 'Calendar', enabled: true, navVisible: false },
        { key: 'teams', label: 'Teams', enabled: false, navVisible: true },
        { key: 'registration', label: 'Apply', enabled: true, navVisible: true },
        { key: 'overview', label: 'Overview', enabled: true, navVisible: true },
      ],
      ...scope,
    },
  };
}

afterEach(cleanup);

it('lists enabled, nav-visible implemented sections in configured order', () => {
  league();
  render(<MemoryRouter><TopNavbar /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
  const labels = screen.getAllByRole('button').map((button) => button.textContent);
  expect(labels).toContain('COMPETITION RULES');
  expect(labels.indexOf('COMPETITION RULES')).toBeLessThan(labels.indexOf('OVERVIEW'));
  expect(screen.queryByRole('button', { name: 'CALENDAR' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'TEAMS' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'APPLY' })).toBeNull();
});

it('blocks a disabled section and allows an enabled nav-hidden section by direct URL', () => {
  league();
  render(<MemoryRouter>
    <SectionGate section="teams"><p>Team content</p></SectionGate>
    <SectionGate section="fixtures"><p>Fixture content</p></SectionGate>
  </MemoryRouter>);
  expect(screen.queryByText('Team content')).toBeNull();
  expect(screen.getByText('This section is not available for this season.')).toBeTruthy();
  expect(screen.getByText('Fixture content')).toBeTruthy();
});

it('shows a season reachable only by its registration link on its registration page and sends every other page home', async () => {
  const { Routes, Route } = await import('react-router-dom');
  league({ registrationOnly: true, requestedSeasonSlug: '2026' });
  const at = (section) => render(<MemoryRouter initialEntries={[`/inter/2026/${section}`]}><Routes>
    <Route path="/" element={<p>Site home</p>} />
    <Route path="/:division/:season/:page" element={<SectionGate section={section}><p>{section} content</p></SectionGate>} />
  </Routes></MemoryRouter>);
  at('registration');
  expect(screen.getByText('registration content')).toBeTruthy();
  cleanup();
  at('rules');
  expect(screen.queryByText('rules content')).toBeNull();
  expect(screen.getByText('Site home')).toBeTruthy();
});
