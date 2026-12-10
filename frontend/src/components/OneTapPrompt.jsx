import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { GOOGLE_HINT_DOMAIN, googleClientId, loadGoogleScript, makeNonce } from '../lib/googleSignIn';
import { SIGNIN_REFUSED_MESSAGE } from '../lib/authRules';

// Google One Tap alone, with no button, for a signed-out visitor on a page that is not the sign-in page. The same
// account and the same allowlist as the sign-in page (the database decides). A refused or failed sign-in sends the
// visitor to /login, which says why in plain words. Nothing is shown when no client id is configured, when Google cannot
// start here, or when Google suppresses the prompt (it does after a dismissal, for a growing cooldown).
export function OneTapPrompt() {
  const { user, loading, signInWithGoogleToken } = useAuth();
  const navigate = useNavigate();
  const clientId = googleClientId();
  const latest = useRef({ signInWithGoogleToken, navigate });
  latest.current = { signInWithGoogleToken, navigate };
  const active = Boolean(clientId) && !loading && !user;

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [google, nonce] = await Promise.all([loadGoogleScript(), makeNonce()]);
        if (cancelled) return;
        google.initialize({
          client_id: clientId, nonce: nonce.hashed, hd: GOOGLE_HINT_DOMAIN, auto_select: false, use_fed_cm_for_prompt: true,
          callback: async (response) => {
            const { error } = await latest.current.signInWithGoogleToken(response.credential, nonce.raw);
            if (error) latest.current.navigate(error === SIGNIN_REFUSED_MESSAGE ? '/login?error_description=access+denied' : '/login');
          },
        });
        google.prompt();
      } catch {
        // Google cannot start here: the sign-in page still has its own button.
      }
    })();
    return () => { cancelled = true; window.google?.accounts?.id?.cancel?.(); };
  }, [active, clientId]);

  return null;
}
