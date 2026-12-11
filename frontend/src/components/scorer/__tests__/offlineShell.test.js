// Group: match-operations. The scorer's offline shell is registered for scorer pages only and handed the files the
// page already loaded; nothing happens without service workers or on an insecure origin.
import { describe, expect, it, vi } from 'vitest';
import { keepScorerOffline, SHELL_SCOPE } from '../offlineShell';

const win = (secure = true) => ({
  isSecureContext: secure,
  location: { href: 'https://site.test/workspaces/scorer/m1' },
  performance: { getEntriesByType: () => [{ name: 'https://site.test/assets/index.js' }] },
});

describe('keepScorerOffline', () => {
  it('registers the shell for scorer pages only and warms it with what the page loaded', async () => {
    const active = { postMessage: vi.fn() };
    const register = vi.fn(async () => ({ active }));
    expect(await keepScorerOffline({ nav: { serviceWorker: { register } }, win: win() })).toBe(true);
    expect(register).toHaveBeenCalledWith('/scorer-sw.js', { scope: SHELL_SCOPE });
    expect(SHELL_SCOPE).toBe('/workspaces/scorer/');
    expect(active.postMessage).toHaveBeenCalledWith({ type: 'warm', urls: ['https://site.test/workspaces/scorer/m1', 'https://site.test/assets/index.js'] });
  });

  it('warms a new worker once it is active', async () => {
    const listeners = [];
    const installing = { state: 'installing', postMessage: vi.fn(), addEventListener: (_, fn) => listeners.push(fn) };
    await keepScorerOffline({ nav: { serviceWorker: { register: async () => ({ installing }) } }, win: win() });
    expect(installing.postMessage).not.toHaveBeenCalled();
    installing.state = 'activated';
    listeners.forEach((fn) => fn());
    expect(installing.postMessage).toHaveBeenCalledTimes(1);
  });

  it('does nothing without service workers, on an insecure origin, or when registration fails', async () => {
    expect(await keepScorerOffline({ nav: {}, win: win() })).toBe(false);
    expect(await keepScorerOffline({ nav: { serviceWorker: { register: vi.fn() } }, win: win(false) })).toBe(false);
    expect(await keepScorerOffline({ nav: { serviceWorker: { register: async () => { throw new Error('no'); } } }, win: win() })).toBe(false);
  });
});
