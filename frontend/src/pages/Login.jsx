import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { GlassPanel } from '../components/GlassPanel';
import { ArrowLeft, LogIn, Mail } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { TurnstileWidget, turnstileSiteKey } from '../components/TurnstileWidget';

export function Login() {
  const { signInWithGoogle, signInWithPassword, signUpWithPassword, requestPasswordReset, roles, loading, user } = useAuth();
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup' | 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [captchaToken, setCaptchaToken] = useState(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  // The page the user was sent from, if any. Without one we keep the role-based default below.
  const from = location.state?.from?.pathname;

  // Save the destination before authentication.
  useEffect(() => {
    if (from && from !== "/") {
      sessionStorage.setItem('authRedirect', from);
    }
  }, [from]);

  // 3. When the user comes back and is authenticated, send them to the saved route
  useEffect(() => {
    if (user && roles) {
      // The first workspace the person's grants open: dictator, then captain, editor and scorer. A normal user goes home.
      const destination = roles.includes('dictator') ? '/dictator'
        : roles.includes('captain') ? '/team-builder'
        : roles.includes('editor') ? '/editor'
        : roles.includes('scorer') ? '/dictator'
        : '/';
      sessionStorage.removeItem('authRedirect'); 
      navigate(destination, { replace: true });
    }
  }, [user, roles, navigate]);

  const switchMode = (next) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleGoogle = async () => {
    setError(null);
    const { error: err } = await signInWithGoogle();
    if (err) setError(err);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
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

  const inputClass = 'w-full rounded-card border border-rule bg-surface-input px-4 py-3 text-sm text-fg placeholder:text-fg-muted focus:border-rule focus:outline-none';

  return (
    <div className="min-h-screen bg-surface-page text-fg flex items-center justify-center p-4 relative overflow-hidden">
      {/* Background aesthetics */}
            
      <GlassPanel className="max-w-md w-full p-8 sm:p-12 text-center relative z-10 border border-rule bg-surface-card ">
        <Link to="/" className="inline-flex items-center gap-2 text-xs text-fg-secondary hover:text-fg uppercase tracking-normal mb-8"><ArrowLeft size={14} /> Back</Link>
        <h1 className="text-4xl sm:text-5xl display tracking-normal mb-4 text-fg">
          Super League
        </h1>
        <p className="text-fg-secondary font-medium mb-8 tracking-wide uppercase text-sm">
          Sign in with your college account
        </p>
        <button type="button" onClick={handleGoogle} disabled={loading || busy} className="flex w-full items-center justify-center gap-3 rounded-card border border-rule bg-surface-card py-4 text-sm display tracking-normal text-fg transition-colors hover:bg-surface-row-hover disabled:opacity-50">
          <LogIn size={17} /> Continue with Google
        </button>

        <div className="my-6 flex items-center gap-3 text-note uppercase tracking-normal text-fg-secondary">
          <span className="h-px flex-1 bg-rule" /> or use email and password <span className="h-px flex-1 bg-rule" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-left" noValidate>
          <label className="block text-note font-bold uppercase tracking-normal text-fg-secondary" htmlFor="login-email">College email</label>
          <input id="login-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@iiitkottayam.ac.in" className={inputClass} required />
          {mode !== 'reset' && (
            <>
              <label className="block text-note font-bold uppercase tracking-normal text-fg-secondary" htmlFor="login-password">Password</label>
              <input id="login-password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} required />
            </>
          )}
          <TurnstileWidget onToken={setCaptchaToken} resetKey={captchaReset} />
          {error && <p role="alert" className="rounded-input border border-danger bg-surface-card p-3 text-xs font-bold text-danger">{error}</p>}
          {notice && <p role="status" className="rounded-input border border-accent bg-surface-card p-3 text-xs font-bold text-fg">{notice}</p>}
          <button type="submit" disabled={busy || loading} className="flex w-full items-center justify-center gap-2 rounded-card bg-accent py-3 text-sm display tracking-normal text-fg-on-accent transition-colors hover:bg-accent-hover disabled:opacity-50">
            <Mail size={16} /> {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2 text-note uppercase tracking-normal text-fg-secondary">
          {mode !== 'signin' && <button type="button" onClick={() => switchMode('signin')} className="hover:text-fg">Sign in</button>}
          {mode !== 'signup' && <button type="button" onClick={() => switchMode('signup')} className="hover:text-fg">Create account</button>}
          {mode !== 'reset' && <button type="button" onClick={() => switchMode('reset')} className="hover:text-fg">Forgot password</button>}
        </div>

        <p className="mt-8 text-xs text-fg-secondary tracking-normal display">
          Only @iiitkottayam.ac.in accounts can sign in
        </p>
      </GlassPanel>
    </div>
  );
}
