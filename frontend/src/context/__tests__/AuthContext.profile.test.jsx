// @vitest-environment jsdom
// Group: frontend-components. The profile is read with explicit public columns (SL-025): the email column is not
// readable through the Data API, so selecting * would fail; the user's email comes from the session instead.
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const selects = [];
const signOuts = [];
vi.mock('../../lib/supabase', () => {
  const user = { id: 'u1', email: 'me@iiitkottayam.ac.in' };
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: { user } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
        signOut: async (...args) => { signOuts.push(args); return {}; },
      },
      from: () => {
        const b = {
          select: (cols) => { selects.push(cols); return b; },
          eq: () => b,
          maybeSingle: async () => ({ data: { id: 'u1', nickname: 'Ace' }, error: null }),
        };
        return b;
      },
      rpc: async () => ({ data: [], error: null }),
    },
  };
});
const { AuthProvider, useAuth } = await import('../AuthContext.jsx');

afterEach(cleanup);

describe('profile read', () => {
  it('selects only public profile columns, never email or *', async () => {
    render(<AuthProvider><div /></AuthProvider>);
    await waitFor(() => expect(selects.length).toBeGreaterThan(0));
    for (const cols of selects) {
      expect(cols).not.toBe('*');
      expect(cols).not.toMatch(/email/);
    }
    expect(selects).toContain('id, real_name, nickname, team_flair_id, wc_team_flair, created_at');
  });
});

describe('sign-out', () => {
  it('ends this device\'s session only, never every browser\'s', async () => {
    let auth;
    const Probe = () => { auth = useAuth(); return null; };
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(auth.loading).toBe(false));
    await auth.signOut();
    expect(signOuts.at(-1)).toEqual([{ scope: 'local' }]);
  });
});
