// @vitest-environment jsdom
// Goal and champion moments: once for their event, never for what was already there, and corrections do not replay.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Champion } from '../Champion';
import { BURST_MS, GoalBurst } from '../GoalBurst';

const home = { id: 'h', name: 'Reds' };
const away = { id: 'a', name: 'Blues' };
const goal = (id, extra) => ({ id, kind: 'goal', team_id: 'h', playerName: 'Ada Lane', runningHome: 1, runningAway: 0, ...extra });
const show = (events, live = true) => <GoalBurst events={events} home={home} away={away} live={live} />;

beforeEach(() => { vi.useFakeTimers(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('celebrates a new goal once, shows its correction, and stays quiet for old goals', () => {
  const view = render(show([goal('old')]));
  expect(screen.queryByRole('status')).toBeNull();
  view.rerender(show([goal('old'), goal('new', { playerName: 'Unknown scorer', runningHome: 2 })]));
  expect(screen.getByRole('status').textContent).toContain('Reds · 2 - 0');
  view.rerender(show([goal('old'), goal('new', { runningHome: 2 })]));
  expect(screen.getByRole('status').textContent).toContain('Ada Lane');
  act(() => vi.advanceTimersByTime(BURST_MS));
  view.rerender(show([goal('old'), goal('new', { playerName: 'Bo', runningHome: 2 })]));
  expect(screen.queryByRole('status')).toBeNull();
});

it('credits an own goal to the other side, ends if the goal is removed, and never plays for a finished match', () => {
  const view = render(show([]));
  view.rerender(show([goal('og', { kind: 'own_goal', runningHome: 0, runningAway: 1 })]));
  expect(screen.getByRole('status').textContent).toContain('Blues · 0 - 1');
  view.rerender(show([]));
  expect(screen.queryByRole('status')).toBeNull();
  view.rerender(show([goal('late')], false));
  expect(screen.queryByRole('status')).toBeNull();
});

it('names the champion every time and scatters the sparks only the first', () => {
  render(<Champion id="s1" name="Reds" />);
  expect(screen.getByRole('region', { name: 'Champions: Reds' })).toBeTruthy();
  expect(screen.getAllByTestId('spark').length).toBeGreaterThan(0);
  cleanup();
  render(<Champion id="s1" name="Reds" />);
  expect(screen.getByRole('region', { name: 'Champions: Reds' })).toBeTruthy();
  expect(screen.queryByTestId('spark')).toBeNull();
});
