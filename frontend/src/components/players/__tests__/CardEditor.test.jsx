// @vitest-environment jsdom
// Group: frontend-components. The card editor keeps what the person chose: a choice made the moment the form appears
// (before React has run the form's first effects, as on a slow device) is not undone, and only a different player
// (a saved change coming back) resets the form.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CardEditor } from '../CardEditor';

vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock('../../../lib/api', () => ({ API_BASE_URL: 'http://api.test/api' }));

const player = (overrides = {}) => ({
  id: 'p1', first_name: 'Ada', last_name: 'Striker', image_url: null, overall_rating: 70,
  attributes: { stats: Object.fromEntries(['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality'].map((k) => [k, { total: 80 }])), playStyle: 'Power Shot', bio: { preferredFoot: 'Right' } },
  ...overrides,
});
const left = () => screen.getByRole('radio', { name: 'Left' });

afterEach(cleanup);

describe('CardEditor', () => {
  it('keeps a choice made before the form has run its first effects', async () => {
    const was = globalThis.IS_REACT_ACT_ENVIRONMENT;
    globalThis.IS_REACT_ACT_ENVIRONMENT = false; // render the way a browser does, not inside act()
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      // Choose the moment the form is in the page: a mutation observer runs right after React's commit, before the
      // effects React schedules for later.
      const chosen = new Promise((resolve) => {
        const watch = new MutationObserver(() => {
          if (!host.querySelector('[role="radio"]')) return;
          watch.disconnect();
          fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
          resolve();
        });
        watch.observe(host, { childList: true, subtree: true });
      });
      root.render(<CardEditor player={player()} />);
      await chosen;
      await new Promise((r) => setTimeout(r, 50));
      expect(left().getAttribute('aria-checked')).toBe('true');
    } finally {
      root.unmount();
      host.remove();
      globalThis.IS_REACT_ACT_ENVIRONMENT = was;
    }
  });

  it('resets the form only when a different player comes back', async () => {
    const first = player();
    const { rerender } = render(<CardEditor player={first} />);
    fireEvent.click(left());
    expect(left().getAttribute('aria-checked')).toBe('true');
    rerender(<CardEditor player={first} />);
    expect(left().getAttribute('aria-checked')).toBe('true');
    await act(async () => rerender(<CardEditor player={player({ overall_rating: 71 })} />));
    expect(left().getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('radio', { name: 'Right' }).getAttribute('aria-checked')).toBe('true');
  });
});
