import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';

const TestModeContext = createContext(false);
export const useTestMode = () => useContext(TestModeContext);

export function TestMode({ children }) {
  const { user, loading } = useAuth();
  const [personas, setPersonas] = useState(undefined);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const switching = useRef(false);

  useEffect(() => {
    // Test personas exist only on local and staging; production does not ask.
    if (window.location.hostname === 'super-league.pages.dev') { setPersonas(null); return undefined; }
    const controller = new AbortController();
    fetch('/api/dev/personas', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((body) => {
        if (!controller.signal.aborted) setPersonas(Array.isArray(body?.personas) ? body.personas : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPersonas(null);
      });
    return () => controller.abort();
  }, []);

  const current = user ? personas?.find(({ accountId }) => accountId === user.id) : personas?.[0];

  async function choose(key) {
    if (switching.current || loading) return;
    switching.current = true;
    setPending(true);
    setError(null);
    try {
      if (key === 'visitor') {
        const result = await supabase.auth.signOut({ scope: 'local' });
        if (result.error) throw new Error('Sign-out failed');
      } else {
        const response = await fetch('/api/dev/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ persona: key }),
        });
        if (!response.ok) throw new Error('Session request failed');
        const { access_token, refresh_token } = await response.json();
        const result = await supabase.auth.setSession({ access_token, refresh_token });
        if (result.error) throw new Error('Session setup failed');
      }
      setOpen(false);
    } catch {
      setError('Could not switch accounts. Try again.');
    } finally {
      switching.current = false;
      setPending(false);
    }
  }

  const enabled = personas === undefined ? undefined : Boolean(personas);
  const close = () => { if (!switching.current) setOpen(false); };
  return (
    <TestModeContext.Provider value={enabled}>
      {children}
      {/* A developer tool (the Worker answers it only locally and on staging): one small button at the very bottom of the page, under the footer: it never sits over the header or any control. */}
      {personas && (
        <aside aria-label="Test mode controls" className="sl-root flex justify-center bg-surface-footer px-gutter pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
          <Button className="min-h-0 bg-surface-card px-3 py-1.5 text-note shadow-(--elevation-3)" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setError(null); setOpen(true); }}>
            Test mode{current ? ` · ${current.label}` : ''}
          </Button>
          <Sheet id="test-personas" label="Test mode" open={open} onClose={close}>
            {error && <p role="alert" className="text-danger">{error}</p>}
            <div className="grid gap-2" aria-busy={pending}>
              {personas.map(({ key, label, roles, description }) => (
                <Button key={key} className="w-full flex-wrap justify-start text-left" disabled={pending || loading}
                  aria-pressed={current?.key === key} onClick={() => void choose(key)}>
                  <span className="min-w-0 flex-1">
                    <span className="block">{label}</span>
                    <span className="block text-note text-fg-secondary">{description}</span>
                  </span>
                  {roles.map((role) => <span key={role} className="rounded-pill border border-rule px-2 text-note capitalize">{role}</span>)}
                </Button>
              ))}
            </div>
          </Sheet>
        </aside>
      )}
    </TestModeContext.Provider>
  );
}
