import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { errorClass, fieldClass, noticeClass, quietClass, secondaryClass } from './ui/controls';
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


  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-[minmax(0,1fr)] gap-3" noValidate>
      <h2 className="display m-0 text-card-title">Website password</h2>
      <p className="m-0 text-cell text-fg-muted">Add a password to sign in with your college email as well as Google. It stays on this same account.</p>
      <input type="password" aria-label="New password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" className={fieldClass} required />
      <input type="password" aria-label="Confirm new password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Confirm new password" className={fieldClass} required />
      {needsCode && (
        <div className="grid justify-items-start gap-2">
          <input type="text" inputMode="numeric" aria-label="Email code" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code from your email" className={fieldClass} required />
          <button type="button" onClick={handleSendNewCode} disabled={busy} className={quietClass}>
            Send a new code
          </button>
        </div>
      )}
      {error && <p role="alert" className={errorClass}>{error}</p>}
      {notice && <p role="status" className={noticeClass}>{notice}</p>}
      <button type="submit" disabled={busy || !password} className={`${secondaryClass} justify-self-start`}>
        <KeyRound size={14} /> {busy ? 'Saving...' : 'Save password'}
      </button>
    </form>
  );
}
