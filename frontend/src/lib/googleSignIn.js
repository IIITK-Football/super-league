// Google's own sign-in button and One Tap, used only when a Google client id is configured (VITE_GOOGLE_CLIENT_ID, a
// public value like the Turnstile site key, set in the host's environment settings, never a secret). Without one the
// sign-in page is exactly as before.
const SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
// Google offers this college's accounts first; Supabase's allowlist still decides who may sign in.
export const GOOGLE_HINT_DOMAIN = 'iiitkottayam.ac.in';
let scriptPromise = null;

export function googleClientId() {
  return String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
}

export function loadGoogleScript() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT_SRC; // Google requires its own origin
      script.async = true;
      script.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('Google sign-in did not start')));
      script.onerror = () => { scriptPromise = null; reject(new Error('Google sign-in script failed to load')); };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

// Supabase wants the plain nonce; Google is given its SHA-256 hex, so the token proves it was made for this attempt.
export async function makeNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const raw = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}
