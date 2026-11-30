import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { GlassPanel } from '../components/GlassPanel';
import { Loader } from '../components/Loader';

// Reached from the password-reset email. Supabase signs the user in with a recovery session;
// the new password is then set on that same account.
export function ResetPassword() {
  const { user, loading, completePasswordReset } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    const { error: err } = await completePasswordReset(password);
    setBusy(false);
    if (err) setError(err);
    else navigate('/', { replace: true });
  };

  const inputClass = 'w-full rounded-card border border-rule bg-surface-input px-4 py-3 text-sm text-fg focus:border-rule focus:outline-none';

  return (
    <div className="min-h-screen bg-surface-page text-fg flex items-center justify-center p-4">
      <GlassPanel className="max-w-md w-full p-8 sm:p-12 border border-rule bg-surface-card ">
        <Link to="/login" className="inline-flex items-center gap-2 text-xs text-fg-secondary hover:text-fg uppercase tracking-normal mb-8"><ArrowLeft size={14} /> Back to sign in</Link>
        <h1 className="text-3xl display tracking-normal mb-6">Choose a new password</h1>
        {loading ? (
          <div className="flex justify-center"><Loader /></div>
        ) : !user ? (
          <p role="alert" className="text-sm text-fg-secondary">This reset link is invalid or has expired. Request a new one from the sign-in page.</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            <label className="block text-note font-bold uppercase tracking-normal text-fg-secondary" htmlFor="new-password">New password</label>
            <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} required />
            <label className="block text-note font-bold uppercase tracking-normal text-fg-secondary" htmlFor="confirm-password">Confirm password</label>
            <input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} required />
            {error && <p role="alert" className="rounded-input border border-danger bg-surface-card p-3 text-xs font-bold text-danger">{error}</p>}
            <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-card bg-accent py-3 text-sm display tracking-normal text-fg-on-accent hover:bg-accent-hover disabled:opacity-50">
              <KeyRound size={16} /> {busy ? 'Saving...' : 'Save password'}
            </button>
          </form>
        )}
      </GlassPanel>
    </div>
  );
}
