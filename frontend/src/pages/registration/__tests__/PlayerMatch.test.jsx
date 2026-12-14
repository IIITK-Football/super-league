// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Group: frontend. "Played before" picks a real player record, and the account's saved details are shown, not asked again.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

vi.mock('../../../hooks/useApi', () => ({
  fetchApi: vi.fn(async (url) => ({ data: url.includes('q=sun') ? [{ id: 'p1', name: 'Sunil Chhetri', place: 'Reds · 2025 (Main)' }] : [] })),
}));
import { PlayerMatch } from '../PlayerMatch';
import { MissingCard } from '../MissingCard';
import { blankFill, cardBody, fillProblems, missingCard } from '../../../lib/registrationAnswers';

afterEach(cleanup);
const empty = { played: '', claim: null, cannotFind: false, played_season: '', played_team: '' };
function Harness({ start = empty }) {
  const [identity, setIdentity] = useState(start);
  return <PlayerMatch identity={identity} onChange={setIdentity} scope="division=d&season=s" />;
}

describe('PlayerMatch', () => {
  it('searches unclaimed players, claims one and lets the person undo it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByLabelText('Search for your name')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Yes' }));
    await user.type(screen.getByLabelText('Search for your name'), 'sun');
    await user.click(await screen.findByRole('button', { name: /Sunil Chhetri/ }));
    expect(screen.getByText('An organiser checks this match before you continue registration.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Not me' }));
    await waitFor(() => expect(screen.getByLabelText('Search for your name')).toBeTruthy());
  });

  it('falls back to season and team, and asks nothing when it is a first time', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('radio', { name: 'Yes' }));
    await user.click(screen.getByRole('button', { name: 'I cannot find myself' }));
    expect(screen.getByLabelText(/Season/)).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'No, first time' }));
    expect(screen.queryByLabelText(/Season/)).toBeNull();
  });
});

describe('MissingCard', () => {
  const full = { overall_rating: 70, image_url: 'https://media.example/players/p.png', attributes: { playStyle: 'Power Shot', bio: { preferredFoot: 'Left' }, stats: Object.fromEntries(['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality'].map((k) => [k, { total: 60 }])) } };

  it('asks nothing for a complete card, and only the missing fields otherwise', () => {
    expect(missingCard(full).any).toBe(false);
    const part = missingCard({ overall_rating: null, attributes: { stats: { Pace: { total: 60 } } } });
    expect(part).toMatchObject({ foot: true, rating: true, portrait: true });
    expect(part.stats.map((s) => s.key)).toEqual(['Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality']);
    const { container } = render(<MissingCard player={full} fill={blankFill()} onChange={() => {}} errors={{}} />);
    expect(container.textContent).toBe('');
  });

  it('asks someone without a player for the whole card, the portrait included', () => {
    const all = missingCard(null);
    expect(all).toMatchObject({ any: true, rating: true, style: true, portrait: true, foot: false });
    expect(all.stats.map((s) => s.key)).toEqual(['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality']);
    expect(fillProblems(blankFill(), all)).toMatchObject({ portrait: 'Add your portrait.', style: 'Choose your play style.', Pace: 'Enter 1 to 99.' });
    const fill = { ...blankFill(), rating: '74', style: 'Power Shot', portrait: 'https://media.example/players/pending/u.png', stats: { Pace: '71', Shooting: '72', Passing: '73', Dribbling: '74', Defending: '75', Physicality: '76' } };
    expect(fillProblems(fill, all)).toEqual({});
    expect(cardBody(fill, all)).toEqual({ rating: 74, style: 'Power Shot', portrait: 'https://media.example/players/pending/u.png',
      stats: { Pace: 71, Shooting: 72, Passing: 73, Dribbling: 74, Defending: 75, Physicality: 76 } });
    render(<MissingCard player={null} fill={blankFill()} onChange={() => {}} errors={{}} only={['portrait']} onPortrait={() => {}} />);
    expect(screen.getByLabelText('Portrait photo')).toBeTruthy();
  });

  it('shows just the missing foot and stats, and refuses values out of range', () => {
    render(<MissingCard player={{ overall_rating: 70, attributes: { stats: { Pace: { total: 60 } } } }} fill={blankFill()} onChange={() => {}} errors={{}} />);
    expect(screen.getByRole('radio', { name: 'Left' })).toBeTruthy();
    expect(screen.queryByLabelText('Pace')).toBeNull();
    expect(screen.getByLabelText('Shooting')).toBeTruthy();
    expect(fillProblems({ foot: '', rating: '150', stats: { Pace: '0' } }, { foot: true, rating: true, style: true, stats: [{ key: 'Pace' }] })).toEqual({ style: 'Choose your play style.', foot: 'Choose your preferred foot.', rating: 'Enter your overall rating, 1 to 99.', Pace: 'Enter 1 to 99.' });
  });
});
