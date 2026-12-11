// Group: frontend-components. The roles the app acts on: independent grants, so a person can hold several; only the
// agreed roles count, and anything else (the retired admin value, a misspelling, a missing list) grants nothing.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/supabase', () => ({ supabase: {} }));
const { appRoles, rolesFromAnswer } = await import('../AuthContext');

describe('appRoles', () => {
  it('ignores any unknown role, such as the retired admin value, and reads a missing list as a normal user', () => {
    expect(appRoles(['admin', 'Dictator', ''])).toEqual([]);
    expect(appRoles(null)).toEqual([]);
    expect(appRoles(undefined)).toEqual([]);
    expect(appRoles('dictator')).toEqual([]);
  });
  it('keeps the agreed roles, several at once, in a stable order, and drops duplicates', () => {
    expect(appRoles(['editor', 'captain', 'editor'])).toEqual(['captain', 'editor']);
    expect(appRoles(['dictator', 'scorer', 'captain', 'editor'])).toEqual(['captain', 'scorer', 'editor', 'dictator']);
  });
  it('a normal user holds none: there is no default role', () => {
    expect(appRoles([])).toEqual([]);
  });
});

describe('rolesFromAnswer', () => {
  const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  it('keeps the roles read, and uses them only when the network failed', () => {
    const s = memory();
    expect(rolesFromAnswer('u1', { data: ['scorer'], error: null }, s)).toEqual(['scorer']);
    expect(rolesFromAnswer('u1', { data: null, error: { message: 'TypeError: Failed to fetch' } }, s)).toEqual(['scorer']);
    expect(rolesFromAnswer('u2', { data: null, error: { message: 'TypeError: Failed to fetch' } }, s)).toEqual([]);
  });
  it('a refusal from the server grants nothing, whatever was kept', () => {
    const s = memory();
    rolesFromAnswer('u1', { data: ['dictator'], error: null }, s);
    expect(rolesFromAnswer('u1', { data: null, error: { message: 'JWT expired', code: 'PGRST301' } }, s)).toEqual([]);
  });
});
