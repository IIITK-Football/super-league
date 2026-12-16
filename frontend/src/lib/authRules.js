// Which domains and addresses may sign up is dictator configuration enforced by Auth (the database triggers), so the
// browser only checks that something looks like an email address and explains a refusal.
export const EMAIL_MESSAGE = 'Enter your email address.';
export const SIGNIN_REFUSED_MESSAGE = "This email can't be used here. Ask the organisers to add your college.";
export const SIGNIN_RESTRICTED_MESSAGE = 'Sign-in is restricted for this account. Contact the organisers if you need access.';
export const MIN_PASSWORD_LENGTH = 8;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function isEmailAddress(value) {
  return typeof value === 'string' && EMAIL.test(value.trim());
}

// Returns an error message, or null when the password is acceptable.
export function validateNewPassword(password, email = '') {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (email && password.toLowerCase() === String(email).trim().toLowerCase()) {
    return 'Your password cannot be the same as your email address.';
  }
  return null;
}
