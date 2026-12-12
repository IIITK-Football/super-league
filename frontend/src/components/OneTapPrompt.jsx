/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { googleClientId, googleHintDomain, hintOption, loadGoogleScript, makeNonce, rememberedDomain } from '../lib/googleSignIn';
import { SIGNIN_REFUSED_MESSAGE } from '../lib/authRules';

// Google One Tap alone, with no button, for a signed-out visitor on a page that is not the sign-in page. The same
// account and the same allowlist as the sign-in page (the database decides). A refused or failed sign-in sends the
// visitor to /login, which says why in plain words. Nothing is shown when no client id is configured, when Google cannot
// start here, or when Google suppresses the prompt (it does after a dismissal, for a growing cooldown).
// `afterScrollEnd`: wait until the visitor has scrolled to the bottom of the page (the home page's video and sections come
// first); once reached it stays reached.
function useReachedBottom(enabled) {
  const [reached, setReached] = useState(!enabled);
  useEffect(() => {
    if (!enabled || reached) return undefined;
    const check = () => {
      const root = document.documentElement;
      if (window.scrollY + window.innerHeight >= root.scrollHeight - 80) setReached(true);
    };
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => { window.removeEventListener('scroll', check); window.removeEventListener('resize', check); };
  }, [enabled, reached]);
  return reached;
}

export function OneTapPrompt({ afterScrollEnd = false }) {
  const { user, loading, signInWithGoogleToken } = useAuth();
  const navigate = useNavigate();
  const clientId = googleClientId();
  const latest = useRef({ signInWithGoogleToken, navigate });
  latest.current = { signInWithGoogleToken, navigate };
  const bottom = useReachedBottom(afterScrollEnd);
  const active = Boolean(clientId) && !loading && !user && bottom;

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [google, nonce, hint] = await Promise.all([loadGoogleScript(), makeNonce(), googleHintDomain()]);
        if (cancelled) return;
        google.initialize({
          client_id: clientId, nonce: nonce.hashed, ...hintOption(hint || rememberedDomain()), auto_select: false, use_fed_cm_for_prompt: true,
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
