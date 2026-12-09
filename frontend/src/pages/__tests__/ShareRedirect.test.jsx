// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ShareRedirect } from '../ShareRedirect';
import { fetchApi } from '../../hooks/useApi';

vi.mock('../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
const Where = () => <p>at {useLocation().pathname}</p>;
const open = (path) => render(<MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/go/:division" element={<ShareRedirect />} /><Route path="/go/:division/:season" element={<ShareRedirect />} /><Route path="*" element={<Where />} />
</Routes></MemoryRouter>);
afterEach(() => { cleanup(); fetchApi.mockReset(); });

it('follows the destination the share target names', async () => {
  fetchApi.mockResolvedValueOnce({ data: { destination: '/matches/m1' } });
  open('/go/harbor/2026');
  expect(await screen.findByText('at /matches/m1')).toBeTruthy();
  expect(fetchApi).toHaveBeenCalledWith('/share/target?division=harbor&season=2026');
});

it('says so when the link is not available', async () => {
  fetchApi.mockRejectedValueOnce(new Error('missing'));
  open('/go/nowhere');
  expect(await screen.findByText('That link is not available.')).toBeTruthy();
  expect(fetchApi).toHaveBeenCalledWith('/share/target?division=nowhere');
});
