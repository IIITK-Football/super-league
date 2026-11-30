import { useState } from 'react';
import { Key } from 'lucide-react';
import { AccountScreen } from '../components/site/AccountScreen';
import { errorClass, fieldClass, fieldLabelClass, primaryClass } from '../components/ui/controls';
import { supabase } from '../lib/supabase'; // Or use your API route!
import { COLLEGE_EMAIL_MESSAGE, isCollegeEmail } from '../lib/authRules';
import { TurnstileWidget, turnstileSiteKey } from '../components/TurnstileWidget';

export function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [captchaToken, setCaptchaToken] = useState(null);
  const [captchaReset, setCaptchaReset] = useState(0);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (!isCollegeEmail(email)) {
      setError(COLLEGE_EMAIL_MESSAGE);
      setLoading(false);
      return;
    }

    // Turnstile is verified by Supabase Auth; here we only make sure it was completed.
    if (turnstileSiteKey() && !captchaToken) {
      setError('Please complete the verification first.');
      setLoading(false);
      return;
    }

    // Using Supabase client directly to instantly update your AuthContext session
    const credentials = { email: email.trim(), password };
    if (captchaToken) credentials.options = { captchaToken };
    const { error } = await supabase.auth.signInWithPassword(credentials);

    // Tokens are single-use: ask for a fresh one after every attempt.
    setCaptchaToken(null);
    setCaptchaReset((n) => n + 1);

    if (error) {
      setError(/captcha/i.test(error.message || '') ? 'The verification did not complete. Please try the verification again.' : "Invalid admin credentials.");
      setLoading(false);
    } else {
      // Success! Redirect to the dashboard
      window.location.href = '/dictator';
    }
  };

  return (
    <AccountScreen back={null} title="Command Access" intro="For dictators and scorers.">
        {error && (
          <div role="alert" className={errorClass}>
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <div className="grid gap-2">
            <label htmlFor="hq-email" className={fieldLabelClass}>Admin Email</label>
            <input
              id="hq-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={fieldClass}
              required
            />
          </div>
          <div className="grid gap-2">
            <label htmlFor="hq-passcode" className={fieldLabelClass}>Passcode</label>
            <input
              id="hq-passcode"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={fieldClass}
              required
            />
          </div>
          <TurnstileWidget onToken={setCaptchaToken} resetKey={captchaReset} />
          <button
            type="submit"
            disabled={loading}
            className={`${primaryClass} w-full`}
          >
            {loading ? "Authenticating..." : <><Key size={18} /> Authorize</>}
          </button>
        </form>
    </AccountScreen>
  );
}
