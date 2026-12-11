// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FantasyWorkspace, { draftProblem } from '../FantasyWorkspace';
import { ConfirmProvider } from '../kit';
import { ToastProvider } from '../../ui/Toast';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
vi.mock('../kit/scope', () => ({ useDashboardScope: () => ({ division: { name: 'Harbor League' } }) }));

const SETTINGS = { scoreline_enabled: true, outcome_enabled: true, exact_points: 300, outcome_points: 100, goal_penalty: 10, scorer_points: 100, assist_points: 50 };
const endpoint = '/admin/seasons/s1/fantasy';
const show = () => render(<ToastProvider><ConfirmProvider><FantasyWorkspace season={{ id: 's1' }} /></ConfirmProvider></ToastProvider>);

beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('fantasy settings', () => {
  it('reads the game as facts, and explains a failed read with a retry', async () => {
    fetchApi.mockRejectedValueOnce(new Error('Fantasy is unavailable.')).mockResolvedValueOnce({ data: { enabled: true, settings: SETTINGS, predictions: 12 } });
    show();
    expect((await screen.findByRole('alert')).textContent).toContain('Fantasy is unavailable.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('On')).toBeTruthy();
    expect(screen.getByText('Score and Win, draw or loss')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
  });

  it('saves the points and kinds of prediction, and keeps one kind on', async () => {
    fetchApi.mockResolvedValueOnce({ data: { enabled: true, settings: SETTINGS, predictions: 0 } });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const panel = within(await screen.findByRole('dialog'));
    fireEvent.change(panel.getByLabelText('Exact score'), { target: { value: '500' } });
    fetchApi.mockResolvedValueOnce({ data: {} }).mockResolvedValueOnce({ data: { enabled: true, settings: { ...SETTINGS, exact_points: 500 }, predictions: 0 } });
    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fetchApi).toHaveBeenCalledWith(endpoint, { method: 'PUT', body: JSON.stringify({ enabled: true, settings: { ...SETTINGS, exact_points: 500 } }) }));
    expect(await screen.findByText('500')).toBeTruthy();
  });

  it('turns the game off only after asking', async () => {
    fetchApi.mockResolvedValueOnce({ data: { enabled: true, settings: SETTINGS, predictions: 3 } });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const panel = within(await screen.findByRole('dialog'));
    fireEvent.click(panel.getByRole('switch', { name: 'Predictions are on' }));
    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(fetchApi).toHaveBeenCalledWith(endpoint, { method: 'PUT', body: JSON.stringify({ enabled: false, settings: SETTINGS }) }));
  });

  it('checks a draft before it is sent', () => {
    const draft = { enabled: true, ...Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, typeof v === 'boolean' ? v : String(v)])) };
    expect(draftProblem(draft)).toBe('');
    expect(draftProblem({ ...draft, scoreline_enabled: false, outcome_enabled: false })).toMatch(/at least one/);
    expect(draftProblem({ ...draft, exact_points: '' })).toMatch(/whole numbers/);
  });
});
