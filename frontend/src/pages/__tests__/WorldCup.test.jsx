// @vitest-environment jsdom
// The World Cup is its own archive page; division fantasy has no switcher to it.
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { WorldCup } from '../WorldCup';

const auth = vi.hoisted(() => ({ value: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth.value }));
vi.mock('../FifaPrediction', () => ({ FifaPrediction: () => <p>archive</p> }));
vi.mock('../Onboarding', () => ({ Onboarding: ({ worldCup }) => <p>pick {String(worldCup)}</p> }));
afterEach(cleanup);

it('shows the archive to visitors and to accounts with a pick, and asks others for one', () => {
  for (const [value, text] of [[{}, 'archive'], [{ user: {}, profile: { wc_team_flair: 'Brazil' } }, 'archive'], [{ user: {}, profile: {} }, 'pick true']]) {
    auth.value = value;
    render(<WorldCup />);
    expect(screen.getByText(text)).toBeTruthy();
    cleanup();
  }
});

it('keeps the division fantasy page free of the World Cup and its switch', () => {
  const source = readFileSync(join(import.meta.dirname, '../fantasy/Fantasy.jsx'), 'utf8');
  expect(source).not.toMatch(/fifa|fantasySection|Season 1/i);
});
