import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AccountScreen } from '../components/site/AccountScreen';
import { errorClass, fieldClass, fieldLabelClass, primaryClass } from '../components/ui/controls';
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

  return (
    <AccountScreen title="Choose a new password" back={{ to: '/login', label: 'Back to sign in' }}>
        {loading ? (
          <div className="flex justify-center"><Loader /></div>
        ) : !user ? (
          <p role="alert" className="m-0 text-base text-fg-muted">This reset link is invalid or has expired. Request a new one from the sign-in page.</p>
        ) : (
          <form onSubmit={handleSubmit} className="grid grid-cols-[minmax(0,1fr)] gap-2" noValidate>
            <label className={fieldLabelClass} htmlFor="new-password">New password</label>
            <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={fieldClass} required />
            <label className={fieldLabelClass} htmlFor="confirm-password">Confirm password</label>
            <input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={fieldClass} required />
            {error && <p role="alert" className={errorClass}>{error}</p>}
            <button type="submit" disabled={busy} className={`${primaryClass} mt-2 w-full`}>
              <KeyRound size={16} /> {busy ? 'Saving...' : 'Save password'}
            </button>
          </form>
        )}
    </AccountScreen>
  );
}
