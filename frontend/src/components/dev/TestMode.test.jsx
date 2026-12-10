// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TestMode } from './TestMode';

const { auth } = vi.hoisted(() => ({ auth: { setSession: vi.fn(), signOut: vi.fn() } }));
vi.mock('../../lib/supabase', () => ({ supabase: { auth } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));
const personas = [{ key: 'visitor', label: 'Visitor', roles: [] }, { key: 'scorer', label: 'Scorer', roles: ['scorer'] }];
const available = () => Response.json({ personas });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

it('renders nothing for the production-shaped response', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  render(<TestMode><p>Page</p></TestMode>);
  await fetch.mock.results[0].value;
  expect(screen.getByText('Page')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it('opens the panel and sets the returned session', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(available()).mockResolvedValueOnce(Response.json({ access_token: 'access', refresh_token: 'refresh' }));
  vi.stubGlobal('fetch', fetch);
  auth.setSession.mockResolvedValue({ error: null });
  render(<TestMode />);
  fireEvent.click(await screen.findByRole('button', { name: /Test mode/ }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /scorer/i }));
  await vi.waitFor(() => expect(auth.setSession).toHaveBeenCalledWith({ access_token: 'access', refresh_token: 'refresh' }));
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ persona: 'scorer' });
});

it('shows a retry message and can switch back to Visitor', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(available()).mockResolvedValueOnce(new Response(null, { status: 503 })));
  auth.signOut.mockResolvedValue({ error: null });
  render(<TestMode />);
  fireEvent.click(await screen.findByRole('button', { name: /Test mode/ }));
  const panel = within(screen.getByRole('dialog'));
  fireEvent.click(panel.getByRole('button', { name: /scorer/i }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Could not switch accounts. Try again.');
  fireEvent.click(panel.getByRole('button', { name: 'Visitor' }));
  expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
});
