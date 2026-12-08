// Group: auth-identity. Email and password rules shown to users. Which domains may sign up is dictator configuration
// enforced by Auth, so the browser only checks the shape of the address and explains a refusal.
import { describe, expect, it } from 'vitest';
import { EMAIL_MESSAGE, SIGNIN_REFUSED_MESSAGE, isEmailAddress, validateNewPassword } from '../authRules';

describe('isEmailAddress', () => {
  it('accepts any domain, regardless of case and padding', () => {
    expect(isEmailAddress('a@iiitkottayam.ac.in')).toBe(true);
    expect(isEmailAddress(' First.Last@Other.EDU ')).toBe(true);
  });

  it('rejects text that is not an address', () => {
    for (const e of ['plain', 'a@b', '', null, undefined, 'a b@x.edu', 'a@@x.edu']) expect(isEmailAddress(e)).toBe(false);
  });

  it('has plain messages', () => {
    expect(EMAIL_MESSAGE).toMatch(/email address/i);
    expect(SIGNIN_REFUSED_MESSAGE).toMatch(/organisers/);
  });
});

describe('validateNewPassword', () => {
  it('requires a reasonable minimum length', () => {
    expect(validateNewPassword('short')).toMatch(/at least 8/);
    expect(validateNewPassword('')).toMatch(/at least 8/);
    expect(validateNewPassword('long-enough-1')).toBeNull();
  });

  it('rejects a password equal to the email', () => {
    expect(validateNewPassword('a@iiitkottayam.ac.in', 'a@iiitkottayam.ac.in')).toMatch(/email/i);
  });
});
