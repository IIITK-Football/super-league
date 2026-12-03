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
import { KnownDetails } from '../DetailsForm';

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
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await user.type(screen.getByLabelText('Search for your name'), 'sun');
    await user.click(await screen.findByRole('button', { name: /Sunil Chhetri/ }));
    expect(screen.getByText('An organiser confirms this match. You are registered on time.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Not me' }));
    await waitFor(() => expect(screen.getByLabelText('Search for your name')).toBeTruthy());
  });

  it('falls back to season and team, and asks nothing when it is a first time', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await user.click(screen.getByRole('button', { name: 'I cannot find myself' }));
    expect(screen.getByLabelText(/Season/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'No, first time' }));
    expect(screen.queryByLabelText(/Season/)).toBeNull();
  });
});

describe('KnownDetails', () => {
  it('shows what the account holds and offers a change', async () => {
    const onChange = vi.fn();
    render(<KnownDetails rows={[['Mobile', '+919876543210'], ['Residence', 'Day scholar']]} onChange={onChange} />);
    expect(screen.getByText('+919876543210')).toBeTruthy();
    expect(screen.getByText('Saved to your account. You will not be asked again.')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Change' }));
    expect(onChange).toHaveBeenCalled();
  });
});
