// @vitest-environment jsdom
// Group: frontend-components. "Your player card" on /profile against a fake Data API: loading, unlinked, error with
// retry; a linked player edits their display name, rating, stats, foot, play style and portrait beside a live card, sees their
// seasons, and saves them through update_my_player after uploading to the own-portrait route. A failed upload changes nothing and offers a retry; Save is off until something changed.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MyPlayerCard from '../../components/players/MyPlayerCard';

vi.mock('../../components/players/PortraitEditor', () => ({
  default: ({ label = 'Portrait file', onUse }) => (
    <input type="file" aria-label={label} onChange={(event) => onUse(event.target.files[0])} />
  ),
}));

const rpc = vi.fn();
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: (...a) => rpc(...a), auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } }));
vi.mock('../../lib/api', () => ({ API_BASE_URL: 'http://api.test/api' }));

const me = {
  id: 'p1', first_name: 'Ada', last_name: 'Striker', image_url: 'https://media.example/players/p1.png', overall_rating: 70,
  attributes: { stats: Object.fromEntries(['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality'].map((k) => [k, { total: 80 }])), playStyle: 'Power Shot', bio: { preferredFoot: 'Right', height: 170 } },
  email: 'ada@iiitkottayam.ac.in',
  seasons: [{ season: '2026', division: 'WSL', team: 'Alpha', jersey_number: 9, position: 'ST', is_current: true }],
};
const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'me.png', { type: 'image/png' });
const card = () => screen.getByRole('region', { name: 'Your player card' });

beforeEach(() => {
  rpc.mockReset();
  globalThis.fetch = vi.fn();
  URL.createObjectURL = vi.fn(() => 'blob:local');
});
afterEach(() => cleanup());

describe('your player card', () => {
  it('shows loading, then explains how to get linked when no player is linked', async () => {
    let resolve;
    rpc.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    render(<MyPlayerCard />);
    expect(card().getAttribute('aria-busy')).toBe('true');
    await act(async () => resolve({ data: null, error: null }));
    expect(screen.getByText(/No player is linked to your account/)).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Left' })).toBeNull();
  });

  it('reports a load failure and retries', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } }).mockResolvedValueOnce({ data: me, error: null });
    render(<MyPlayerCard />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/offline/));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Right' })).toBeTruthy());
  });

  it('shows the editable card fields filled from the player, and the seasons', async () => {
    rpc.mockResolvedValueOnce({ data: me, error: null });
    render(<MyPlayerCard />);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Right' }).getAttribute('aria-checked')).toBe('true'));
    expect(screen.getByLabelText('Overall').value).toBe('70');
    expect(screen.getByLabelText('Pace').value).toBe('80');
    expect(screen.getByRole('button', { name: 'Play style: Power Shot' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Your seasons' })).getByText(/WSL · 2026 \(current\): Alpha · #9 · ST/)).toBeTruthy();
    expect(card().textContent).toMatch(/Email: ada@iiitkottayam.ac.in/);
    expect(screen.getByRole('button', { name: /save my card/i }).getAttribute('aria-disabled') === 'true' || screen.getByRole('button', { name: /save my card/i }).disabled).toBe(true);
  });

  it('previews the changes on the card, refuses bad values, and saves exactly the card fields', async () => {
    rpc.mockImplementation(async (name) => (name === 'my_player' ? { data: me, error: null } : { data: null, error: null }));
    fetch.mockResolvedValue({ ok: true, json: async () => ({ success: true, imageUrl: 'https://media.example/players/p1.png?v2' }) });
    render(<MyPlayerCard />);
    await waitFor(() => expect(screen.getByLabelText('Overall')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Name on your card'), { target: { value: 'The Striker' } });
    expect(within(card()).getAllByText('The Striker').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Name on your card'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: /save my card/i }));
    expect(await screen.findByText(/2 to 40 characters/)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalledWith('update_my_player', expect.anything());
    fireEvent.change(screen.getByLabelText('Name on your card'), { target: { value: 'The Striker' } });
    fireEvent.change(screen.getByLabelText('Overall'), { target: { value: '75' } });
    fireEvent.change(screen.getByLabelText('Shooting'), { target: { value: '66' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
    fireEvent.change(screen.getByLabelText('Portrait file'), { target: { files: [png()] } });
    expect(within(card()).getByAltText('The Striker portrait').getAttribute('src')).toBe('blob:local');
    fireEvent.click(screen.getByRole('button', { name: /save my card/i }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/saved/));
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://api.test/api/profile/player-portrait');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(rpc).toHaveBeenCalledWith('update_my_player', {
      p_image_url: 'https://media.example/players/p1.png?v2', p_display_name: 'The Striker', p_overall_rating: 75,
      p_stats: { Pace: 80, Shooting: 66, Passing: 80, Dribbling: 80, Defending: 80, Physicality: 80 }, p_preferred_foot: 'Left', p_play_style: 'Power Shot',
    });
  });

  it('raises no error while typing in a field not yet left; once left, the error follows each keystroke', async () => {
    rpc.mockImplementation(async (name) => (name === 'my_player' ? { data: me, error: null } : { data: null, error: null }));
    render(<MyPlayerCard />);
    await waitFor(() => expect(screen.getByLabelText('Overall')).toBeTruthy());
    const name = screen.getByLabelText('Name on your card');
    fireEvent.change(name, { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('Shooting'), { target: { value: '' } });
    expect(screen.queryByText(/2 to 40 characters/)).toBeNull();
    expect(screen.queryByText('Enter 1 to 99.')).toBeNull();
    fireEvent.blur(name);
    expect(screen.getByText(/2 to 40 characters/)).toBeTruthy();
    expect(screen.queryByText('Enter 1 to 99.')).toBeNull(); // Shooting not yet left
    fireEvent.change(name, { target: { value: 'Ada S' } });
    expect(screen.queryByText(/2 to 40 characters/)).toBeNull();
    // Saving shows every remaining problem and takes the visitor to the first, with no summary box.
    fireEvent.click(screen.getByRole('button', { name: /save my card/i }));
    expect(screen.getByText('Enter 1 to 99.')).toBeTruthy();
    expect(screen.queryByText(/highlighted/)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Shooting')));
  });

  it('a failed upload saves nothing and offers a retry', async () => {
    rpc.mockResolvedValue({ data: me, error: null });
    fetch.mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ message: 'Choose a 500 x 500 PNG image.' }) });
    render(<MyPlayerCard />);
    await waitFor(() => expect(screen.getByLabelText('Portrait file')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Portrait file'), { target: { files: [png()] } });
    fireEvent.click(screen.getByRole('button', { name: /save my card/i }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/did not upload: Choose a 500 x 500 PNG image\. Nothing was changed/));
    expect(rpc).not.toHaveBeenCalledWith('update_my_player', expect.anything());
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });

  it('offers no way to remove the portrait (only to replace it), keeps it on save, and reports a refused save', async () => {
    rpc.mockImplementation(async (name) => (name === 'my_player' ? { data: me, error: null } : { data: null, error: { message: 'No player is linked to your account' } }));
    render(<MyPlayerCard />);
    await waitFor(() => expect(screen.getByLabelText('Portrait file')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(within(card()).getByAltText('Ada Striker portrait')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
    fireEvent.click(screen.getByRole('button', { name: /save my card/i }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/not saved: No player is linked/));
    expect(rpc).toHaveBeenCalledWith('update_my_player', expect.objectContaining({ p_image_url: me.image_url, p_preferred_foot: 'Left' }));
    expect(fetch).not.toHaveBeenCalled();
  });
});
