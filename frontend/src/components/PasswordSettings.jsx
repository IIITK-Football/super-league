import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

// Lets a signed-in user (including one who signed in with Google) add or change a website
// password on the same account. The Supabase user ID does not change. When Supabase asks for
// reauthentication (older session), a one-time code is emailed and must be entered first.
export function PasswordSettings() {
  const { setPassword: savePassword, requestPasswordChangeCode } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const sendCode = async () => {
    const { error: err, message } = await requestPasswordChangeCode();
    if (err) setError(err);
    else setNotice(message);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    const { error: err, needsReauth } = needsCode ? await savePassword(password, code) : await savePassword(password);
    if (!err) {
      setNotice('Password saved. You can now sign in with your college email and this password.');
      setPassword('');
      setConfirm('');
      setCode('');
      setNeedsCode(false);
    } else if (needsReauth && !needsCode) {
      setNeedsCode(true); // first time: email the code and ask for it
      await sendCode();
    } else {
      setError(err);
    }
    setBusy(false);
  };

  const handleSendNewCode = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    await sendCode();
    setBusy(false);
  };

  const inputClass = 'w-full rounded-card border border-rule bg-surface-input px-4 py-3 text-sm text-fg focus:border-rule focus:outline-none';

  return (
    <form onSubmit={handleSubmit} className="space-y-3 text-left" noValidate>
      <h2 className="text-sm display tracking-normal text-fg">Website password</h2>
      <p className="text-xs text-fg-secondary">Add a password to sign in with your college email as well as Google. It stays on this same account.</p>
      <input type="password" aria-label="New password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" className={inputClass} required />
      <input type="password" aria-label="Confirm new password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Confirm new password" className={inputClass} required />
      {needsCode && (
        <div className="space-y-2">
          <input type="text" inputMode="numeric" aria-label="Email code" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code from your email" className={inputClass} required />
          <button type="button" onClick={handleSendNewCode} disabled={busy} className="text-note font-bold uppercase tracking-normal text-fg-secondary hover:text-fg disabled:opacity-50">
            Send a new code
          </button>
        </div>
      )}
      {error && <p role="alert" className="rounded-input border border-danger bg-surface-card p-3 text-xs font-bold text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-input border border-accent bg-surface-card p-3 text-xs font-bold text-fg">{notice}</p>}
      <button type="submit" disabled={busy || !password} className="flex items-center gap-2 rounded-card border border-rule bg-surface-card px-5 py-3 text-xs display tracking-normal text-fg hover:bg-surface-row-hover disabled:opacity-50">
        <KeyRound size={14} /> {busy ? 'Saving...' : 'Save password'}
      </button>
    </form>
  );
}
