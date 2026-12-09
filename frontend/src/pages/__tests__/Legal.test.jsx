// @vitest-environment jsdom
// Group: frontend-components. The privacy policy and terms pages: they say what the site keeps, who sees it and how to
// have it removed (the reviewer of Google sign-in reads these), the Google logo asset is the size Google asks for, and
// the footer and sign-in page link to both at stable addresses.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { Privacy, Terms } from '../Legal';

afterEach(cleanup);
const show = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

it('the privacy policy names what is kept, who sees it and how to ask for deletion', () => {
  show(<Privacy />);
  expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeTruthy();
  const text = document.body.textContent;
  for (const kept of ['email address', 'roll number', 'mobile number', 'hostel', 'player card', 'matches']) expect(text).toContain(kept);
  expect(text).toMatch(/Only you and the league.s dictators/);
  expect(text).toMatch(/sign you in and identify your league account/);
  expect(text).toMatch(/deleted, (ask the Super League organisers|write to)/);
  for (const heading of ['What we keep', 'Who can see it', 'Where it is kept', 'Your choices']) expect(screen.getByRole('heading', { name: heading })).toBeTruthy();
});

it('the terms say who may use the site and link to the privacy policy', () => {
  show(<Terms />);
  expect(screen.getByRole('heading', { level: 1, name: 'Terms of use' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'privacy policy' }).getAttribute('href')).toBe('/privacy');
});

it('the app logo for Google is a 120 by 120 PNG', () => {
  const png = readFileSync(join(__dirname, '../../../public/google-logo-120.png'));
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBe(120);
  expect(png.readUInt32BE(20)).toBe(120);
});
