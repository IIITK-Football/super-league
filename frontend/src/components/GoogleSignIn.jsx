/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef } from 'react';
import { googleClientId, googleHintDomain, hintOption, loadGoogleScript, makeNonce } from '../lib/googleSignIn';

// Google's official Sign in button, with One Tap above the page when the browser allows it. Renders nothing when no
// client id is configured. `onToken(idToken, nonce)` signs in; `onUnavailable()` fires when Google cannot start here
// (blocked script, unauthorised origin), so the page can show its own Google button instead. Dismissing One Tap leaves
// the button, which is always there.
export function GoogleSignIn({ onToken, onUnavailable, clientId = googleClientId() }) {
  const slot = useRef(null);
  const handlers = useRef({ onToken, onUnavailable });
  handlers.current = { onToken, onUnavailable };

  useEffect(() => {
    if (!clientId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [google, nonce, hint] = await Promise.all([loadGoogleScript(), makeNonce(), googleHintDomain()]);
        if (cancelled || !slot.current) return;
        google.initialize({
          client_id: clientId, nonce: nonce.hashed, ...hintOption(hint), auto_select: false, use_fed_cm_for_prompt: true,
          callback: (response) => handlers.current.onToken(response.credential, nonce.raw),
        });
        google.renderButton(slot.current, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', width: Math.min(360, Math.max(200, slot.current.clientWidth || 280)) });
        google.prompt();
      } catch {
        if (!cancelled) handlers.current.onUnavailable?.();
      }
    })();
    return () => { cancelled = true; window.google?.accounts?.id?.cancel?.(); };
  }, [clientId]);

  if (!clientId) return null;
  return <div ref={slot} className="flex min-h-10 w-full justify-center" aria-label="Sign in with Google" />;
}
