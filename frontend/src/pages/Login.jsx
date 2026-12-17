import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { AccountScreen } from '../components/site/AccountScreen';
import { errorClass, noticeClass, primaryClass, quietClass, secondaryClass } from '../components/ui/controls';
import { Field } from '../components/ui/Field';
import { LogIn, Mail } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { GoogleSignIn } from '../components/GoogleSignIn';
import { googleClientId } from '../lib/googleSignIn';
import { TurnstileWidget, turnstileSiteKey } from '../components/TurnstileWidget';
import { SIGNIN_REFUSED_MESSAGE, SIGNIN_RESTRICTED_MESSAGE } from '../lib/authRules';

export function Login() {
  const { signInWithGoogle, signInWithGoogleToken, signInWithPassword, signUpWithPassword, requestPasswordReset, roles, loading, user, restriction } = useAuth();
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup' | 'reset'
  const [step, setStep] = useState('email'); // 'email' first, then the one thing that mode still needs
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [captchaToken, setCaptchaToken] = useState(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [googleDown, setGoogleDown] = useState(false);
  const officialGoogle = Boolean(googleClientId()) && !googleDown;
  const location = useLocation();
  const navigate = useNavigate();

  // Google sends a refused account back here with the reason in the address; say it in plain words.
  useEffect(() => {
    const returned = new URLSearchParams(`${location.search}&${location.hash.replace(/^#/, '')}`);
    const reason = returned.get('error_description') || '';
    if (/sign-in restricted/i.test(reason)) setError(SIGNIN_RESTRICTED_MESSAGE);
    else if (/database error saving new user|access denied/i.test(reason)) setError(SIGNIN_REFUSED_MESSAGE);
  }, [location.search, location.hash]);

  useEffect(() => {
    if (restriction) setError(restriction);
  }, [restriction]);

  // The page the user was sent from, if any. Without one we keep the role-based default below.
  const origin = location.state?.from;
  const from = origin?.pathname ? origin.pathname + (origin.search ?? '') + (origin.hash ?? '') : null;

  // Save the destination before authentication.
  useEffect(() => {
    if (from && from !== "/") {
      sessionStorage.setItem('authRedirect', from);
    }
  }, [from]);

  // 3. When the user comes back and is authenticated, send them to the saved route
  useEffect(() => {
    if (user && roles) {
      // The first workspace the person's grants open: dictator, then captain, editor, scorer and referee. A normal user goes home.
      const destination = roles.includes('dictator') ? '/dictator'
        : roles.includes('captain') ? '/captain'
        : roles.includes('editor') ? '/editor'
        : roles.includes('scorer') ? '/workspaces/scorer/live'
        : roles.includes('referee') ? '/workspaces/referee'
        : '/';
      const target = sessionStorage.getItem('authRedirect');
      sessionStorage.removeItem('authRedirect');
      navigate(target && /^\/(?![/\\])/.test(target) ? target : destination, { replace: true });
    }
  }, [user, roles, navigate]);

  const switchMode = (next) => {
    setMode(next);
    if (step === 'email') setStep('email');
    setError(null);
    setNotice(null);
  };

  const handleGoogle = async () => {
    setError(null);
    const { error: err } = await signInWithGoogle();
    if (err) setError(err);
  };

  // Google's button and One Tap: the same account as the redirect flow; a refused account says why, right here.
  const handleGoogleToken = async (token, nonce) => {
    setError(null);
    setBusy(true);
    const { error: err } = await signInWithGoogleToken(token, nonce);
    if (err) setError(err);
    setBusy(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (step === 'email') {
      if (!email.trim()) { setError('Enter your college email to continue.'); return; }
      setStep('secret');
      return;
    }
    // Turnstile is checked by Supabase Auth; here we only make sure the user completed it.
    if (turnstileSiteKey() && !captchaToken) {
      setError('Please complete the verification first.');
      return;
    }
    setBusy(true);
    if (mode === 'signin') {
      const { error: err } = await signInWithPassword(email, password, captchaToken);
      if (err) setError(err);
    } else if (mode === 'signup') {
      const { error: err, needsConfirmation } = await signUpWithPassword(email, password, captchaToken);
      if (err) setError(err);
      else if (needsConfirmation) setNotice('Check your college inbox for a confirmation link, then sign in. Already use Google with this email? No email will arrive: sign in with Google and add a password from your profile, or use Forgot password.');
    } else {
      const { error: err, message } = await requestPasswordReset(email, captchaToken);
      if (err) setError(err);
      else setNotice(message);
    }
    // Tokens are single-use: ask for a fresh one after every attempt.
    setCaptchaToken(null);
    setCaptchaReset((n) => n + 1);
    setBusy(false);
  };

  return (
    <AccountScreen title="Sign in" intro="Use your college account.">
        {step === 'email' ? (
          <>
            {officialGoogle ? <GoogleSignIn onToken={handleGoogleToken} onUnavailable={() => setGoogleDown(true)} />
              : (
                <button type="button" onClick={handleGoogle} disabled={loading || busy} className={`${secondaryClass} w-full`}>
                  <LogIn size={17} /> Continue with Google
                </button>
              )}
            <div className="flex items-center gap-3 text-note uppercase text-fg-secondary">
              <span className="h-px flex-1 bg-rule" /> or <span className="h-px flex-1 bg-rule" />
            </div>
          </>
        ) : (
          <p className="m-0 flex flex-wrap items-center gap-x-3 text-cell text-fg-secondary">
            <span className="min-w-0 break-all text-fg">{email}</span>
            <button type="button" onClick={() => { setStep('email'); setError(null); setNotice(null); }} className={quietClass}>Change</button>
          </p>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-[minmax(0,1fr)] gap-2" noValidate>
          {step === 'email' ? (
            <Field label="College email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} inputMode="email"
              enterKeyHint="go" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@college.ac.in" required />
          ) : (
            <>
              <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
              {mode !== 'reset' && (
                <Field label="Password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} enterKeyHint="go" autoFocus
                  value={password} onChange={(e) => setPassword(e.target.value)} required />
              )}
              <TurnstileWidget onToken={setCaptchaToken} resetKey={captchaReset} />
            </>
          )}
          {error && <p role="alert" className={errorClass}>{error}</p>}
          {notice && <p role="status" className={noticeClass}>{notice}</p>}
          <button type="submit" disabled={busy || loading} className={`${primaryClass} mt-2 w-full`}>
            {step === 'email' ? 'Continue' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          </button>
        </form>

        <div className="flex flex-wrap gap-x-5">
          {mode !== 'signin' && <button type="button" onClick={() => switchMode('signin')} className={quietClass}>Sign in</button>}
          {mode !== 'signup' && <button type="button" onClick={() => switchMode('signup')} className={quietClass}>Create account</button>}
          {mode !== 'reset' && <button type="button" onClick={() => switchMode('reset')} className={quietClass}>Forgot password</button>}
        </div>

        <p className="m-0 border-t border-rule pt-4 text-note text-fg-secondary">
          Use your college email address.
        </p>
        <p className="m-0 flex flex-wrap gap-x-4 text-note text-fg-secondary">
          <span>Read the</span>
          <span><Link to="/terms" className="text-fg underline">Terms</Link> and <Link to="/privacy" className="text-fg underline">Privacy policy</Link>.</span>
        </p>
    </AccountScreen>
  );
}
