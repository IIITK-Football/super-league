import { EMAIL_MESSAGE, SIGNIN_REFUSED_MESSAGE, SIGNIN_RESTRICTED_MESSAGE, isEmailAddress, validateNewPassword } from './authRules';

const fail = (error) => ({ error });

function friendly(error) {
  const msg = error?.message || '';
  if (/invalid login credentials/i.test(msg)) return 'Incorrect email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the confirmation link.';
  if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/sign-in restricted/i.test(msg)) return SIGNIN_RESTRICTED_MESSAGE;
  if (/database error (saving new user|updating user)|not allowed to sign up|access denied/i.test(msg)) return SIGNIN_REFUSED_MESSAGE;
  if (/captcha/i.test(msg)) return 'The verification did not complete. Please try the verification again.';
  if (/provider is not enabled|unsupported provider/i.test(msg)) {
    return 'Google sign-in is not set up in this environment. Use your college email and password instead.';
  }
  return msg || 'Something went wrong. Please try again.';
}

/**
 * Auth actions for the website. `supabase` is injected so the rules can be tested.
 * Every email action checks the address looks valid before contacting Supabase (the allowed domains are enforced by Auth), and password
 * changes always go through the signed-in account (updateUser) so the user ID never changes.
 */
export function createAuthApi(supabase, { origin }) {
  const auth = supabase.auth;

  // Turnstile tokens are verified by Supabase Auth (the secret lives in Auth settings, never here).
  // When verification is not enabled there is no token and nothing extra is sent.
  const withCaptcha = (options, captchaToken) => (captchaToken ? { ...options, captchaToken } : options);

  async function signInWithPassword(email, password, captchaToken) {
    if (!isEmailAddress(email)) return fail(EMAIL_MESSAGE);
    const credentials = { email: email.trim(), password };
    if (captchaToken) credentials.options = { captchaToken };
    const { error } = await auth.signInWithPassword(credentials);
    return error ? fail(friendly(error)) : { error: null };
  }

  async function signUpWithPassword(email, password, captchaToken) {
    if (!isEmailAddress(email)) return fail(EMAIL_MESSAGE);
    const bad = validateNewPassword(password, email);
    if (bad) return fail(bad);
    const { data, error } = await auth.signUp({
      email: email.trim(),
      password,
      options: withCaptcha({ emailRedirectTo: `${origin}/login` }, captchaToken),
    });
    if (error) return fail(friendly(error));
    return { error: null, needsConfirmation: !data?.session };
  }

  async function signInWithGoogle() {
    const { error } = await auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${origin}/login`,
                queryParams: { prompt: 'select_account' },
      },
    });
    return error ? fail(friendly(error)) : { error: null };
  }

  // Google's own button and One Tap hand back an ID token. Supabase checks it (and the nonce it was made with) and
  // signs the same account in, so the user id is the one the redirect flow gives. A refused account fails in the Auth
  // trigger (the sign-in allowlist), and the person sees the same message as the redirect flow.
  async function signInWithGoogleToken(token, nonce) {
    if (!token) return fail('Google did not send a sign-in. Try again, or use your college email and password.');
    const { error } = await auth.signInWithIdToken({ provider: 'google', token, ...(nonce ? { nonce } : {}) });
    return error ? fail(friendly(error)) : { error: null };
  }

  // Changing a password on an older session needs an emailed one-time code (Supabase "Secure
  // password change"). `needsReauth` tells the caller to ask for the code and retry with it.
  async function setPassword(password, code) {
    const { data } = await auth.getSession();
    if (!data?.session) return fail('Please sign in first.');
    const bad = validateNewPassword(password, data.session.user?.email);
    if (bad) return fail(bad);
    const payload = { password };
    if (code && String(code).trim()) payload.nonce = String(code).trim();
    const { error } = await auth.updateUser(payload);
    if (!error) return { error: null };
    const msg = error.message || '';
    if (/nonce/i.test(msg)) {
      return { error: 'That code is incorrect or has expired. Send a new code and try again.', needsReauth: true };
    }
    if (/reauthentication/i.test(msg)) {
      return { error: 'For your security, enter the code we email you to change your password.', needsReauth: true };
    }
    return fail(friendly(error));
  }

  async function requestPasswordChangeCode() {
    const { data } = await auth.getSession();
    if (!data?.session) return fail('Please sign in first.');
    const { error } = await auth.reauthenticate();
    if (error) return fail(friendly(error));
    return { error: null, message: 'We emailed a code to your college address. Enter it below to finish.' };
  }

  async function linkGoogle() {
    const { error } = await auth.linkIdentity({ provider: 'google', options: { redirectTo: `${origin}/profile` } });
    return error ? fail(friendly(error)) : { error: null };
  }

  async function requestPasswordReset(email, captchaToken) {
    if (!isEmailAddress(email)) return fail(EMAIL_MESSAGE);
    const { error } = await auth.resetPasswordForEmail(
      email.trim(),
      withCaptcha({ redirectTo: `${origin}/reset-password` }, captchaToken),
    );
    if (error && /rate limit|too many|captcha/i.test(error.message || '')) return fail(friendly(error));
    // Same answer whether or not an account exists (no account enumeration).
    return { error: null, message: 'If an account exists for that email, a reset link is on its way.' };
  }

  async function completePasswordReset(password) {
    return setPasswordForRecovery(password);
  }

  async function setPasswordForRecovery(password) {
    const bad = validateNewPassword(password);
    if (bad) return fail(bad);
    const { error } = await auth.updateUser({ password });
    return error ? fail(friendly(error)) : { error: null };
  }

  return {
    signInWithPassword,
    signUpWithPassword,
    signInWithGoogle,
    signInWithGoogleToken,
    setPassword,
    requestPasswordChangeCode,
    linkGoogle,
    requestPasswordReset,
    completePasswordReset,
  };
}
