// @vitest-environment jsdom
// Group: frontend-components. /dictator is the dashboard's address; the legacy /admin address only redirects there (it
// renders no dashboard of its own, and admin is not a role).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);
import { LEGACY_REDIRECTS, LegacyRedirect } from '../legacyRedirects';

function Where() { return <output data-testid="at">{useLocation().pathname}</output>; }

describe('the retired Team builder addresses', () => {
  it.each([
    ['/team-builder', '/captain'],
    ['/team-builder/squad/e1', '/captain/e1/signings'],
    ['/team-builder/lineup/m1/e1', '/captain/e1/lineups/m1'],
  ])('sends %s to %s', (from, to) => {
    render(<MemoryRouter initialEntries={[from]}>
      <Routes>
        {LEGACY_REDIRECTS.map((r) => <Route key={r.from} path={r.from} element={<LegacyRedirect to={r.to} />} />)}
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>);
    expect(screen.getByTestId('at').textContent).toBe(to);
  });
});

describe('legacy dashboard address', () => {
  it('sends /admin to /dictator', () => {
    render(<MemoryRouter initialEntries={['/admin']}>
      <Routes>
        {LEGACY_REDIRECTS.map(({ from, to }) => <Route key={from} path={from} element={<LegacyRedirect to={to} />} />)}
        <Route path="/dictator" element={<p>dictator workspace</p>} />
      </Routes>
    </MemoryRouter>);
    expect(screen.getByText('dictator workspace')).toBeTruthy();
  });

  it('the app wires the redirects and no route renders the dashboard at /admin', () => {
    const app = readFileSync(join(__dirname, '../../App.jsx'), 'utf8');
    expect(app).toMatch(/LEGACY_REDIRECTS\.map/);
    expect(app).not.toMatch(/path="\/admin"/);
    expect(app).toMatch(/path="\/dictator\/\*" element={<RoleWorkspace requiredRole="dictator" \/>}/);
    const login = readFileSync(join(__dirname, '../../pages/AdminLogin.jsx'), 'utf8');
    expect(login).not.toMatch(/['"]\/admin['"]/);
  });
});
