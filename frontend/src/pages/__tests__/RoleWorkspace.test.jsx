// @vitest-environment jsdom
// Group: frontend-components. Verify independent grants and access feedback across the five workspaces.
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

let testMode = false;
// The workspaces load data through the Supabase client; this test checks routing only, so it needs no client (CI has no
// Supabase environment values).
vi.mock('../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock('../../components/dev/TestMode', () => ({ useTestMode: () => testMode }));
const auth = { user: { id: 'u1' }, roles: [], loading: false };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../AdminDashboard', () => ({ AdminDashboard: () => <p>dashboard</p> }));
vi.mock('../ScorerWorkspace', () => ({ ScorerWorkspace: () => <p>scorer workspace</p> }));
vi.mock('../RefereeWorkspace', () => ({ RefereeWorkspace: () => <p>referee workspace</p> }));
vi.mock('../CaptainWorkspace', () => ({ CaptainWorkspace: () => <p>captain workspace</p> }));
vi.mock('../../components/admin/ManageNews', () => ({ default: () => <p>newsletter</p> }));

import { RoleWorkspace } from '../RoleWorkspace';

afterEach(cleanup);

function open(requiredRole, roles, over = {}) {
  Object.assign(auth, { user: { id: 'u1' }, roles, loading: false }, over);
  return render(<MemoryRouter initialEntries={['/x']}><Routes>
    <Route path="/x" element={<RoleWorkspace requiredRole={requiredRole} />} />
    <Route path="/" element={<p>home</p>} />
    <Route path="/login" element={<p>login</p>} />
  </Routes></MemoryRouter>);
}

describe('RoleWorkspace', () => {
  it('opens the three management workspaces for a dictator', () => {
    for (const [role, text] of [['dictator', 'dashboard'], ['captain', 'captain workspace'], ['editor', 'newsletter']]) {
      open(role, ['dictator']);
      expect(screen.getByText(text)).toBeTruthy();
      cleanup();
    }
  });

  it('opens the scorer workspace for a scorer, the captain workspace for a captain and the newsletter for an editor', () => {
    open('scorer', ['scorer']); expect(screen.getByText('scorer workspace')).toBeTruthy(); cleanup();
    open('captain', ['captain']); expect(screen.getByText('captain workspace')).toBeTruthy(); cleanup();
    open('editor', ['editor']); expect(screen.getByText('newsletter')).toBeTruthy(); cleanup();
    open('referee', ['referee']); expect(screen.getByText('referee workspace')).toBeTruthy();
  });

  it('sends everyone else home: no role implies another', () => {
    for (const [workspace, roles] of [['dictator', ['scorer']], ['scorer', ['dictator']], ['dictator', ['captain', 'editor']], ['captain', ['scorer', 'editor']], ['editor', ['captain', 'scorer']], ['dictator', []], ['captain', []], ['referee', ['scorer']], ['referee', ['dictator']], ['scorer', ['referee']], ['dictator', ['referee']]]) {
      open(workspace, roles);
      expect(screen.getByText('home'), `${workspace} with ${roles.join() || 'no grants'}`).toBeTruthy();
      cleanup();
    }
  });

  it('keeps the workspace open with an access message in Test mode', () => {
    testMode = true;
    open('dictator', ['scorer']);
    expect(screen.getByText('This account does not have access to this workspace.')).toBeTruthy();
    testMode = false;
  });

  it('waits while grants load and sends a signed-out visitor to the login page', () => {
    open('dictator', null);
    expect(screen.queryByText('home')).toBeNull();
    expect(screen.queryByText('dashboard')).toBeNull();
    cleanup();
    open('dictator', [], { user: null });
    expect(screen.getByText('login')).toBeTruthy();
  });
});
