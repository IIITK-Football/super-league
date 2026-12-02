// @vitest-environment jsdom
// Group: frontend-components. A dictator's Logo section for a division: the current logo or a clear "no logo" state, a
// PNG chosen and previewed before saving, saved or removed through the Worker, with the server's refusal shown inline.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchApi = vi.fn();
vi.mock('../../../hooks/useApi', () => ({ fetchApi: (...args) => fetchApi(...args) }));

import DivisionLogo from '../DivisionLogo';

const division = (logo_url = null) => ({ id: 'd1', name: 'Harbor League', short_name: 'HL', logo_url });
const png = (name = 'logo.png', size = 1000, type = 'image/png') => new File([new Uint8Array(size)], name, { type });
const choose = (file) => fireEvent.change(screen.getByLabelText(/choose a png/i), { target: { files: [file] } });

beforeEach(() => {
  fetchApi.mockReset();
  fetchApi.mockResolvedValue({ success: true, data: { logo_url: 'https://logos.example.test/new.png' } });
  URL.createObjectURL = vi.fn(() => 'blob:preview-1');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('Logo section', () => {
  it('says there is no logo and that the name shows instead', () => {
    render(<DivisionLogo division={division()} onChanged={() => {}} />);
    expect(screen.getByText(/no logo/i)).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button', { name: /remove logo/i })).toBeNull();
  });

  it('shows the current logo and offers to remove it', () => {
    render(<DivisionLogo division={division('https://logos.example.test/a.png')} onChanged={() => {}} />);
    expect(screen.getByRole('img', { name: 'Harbor League logo' }).getAttribute('src')).toBe('https://logos.example.test/a.png');
    expect(screen.getByRole('button', { name: /remove logo/i })).toBeTruthy();
  });

  it('previews a chosen PNG, and sends nothing until it is saved', () => {
    render(<DivisionLogo division={division()} onChanged={() => {}} />);
    choose(png());
    expect(screen.getByRole('img', { name: /preview/i }).getAttribute('src')).toBe('blob:preview-1');
    expect(fetchApi).not.toHaveBeenCalled();
  });

  it('saves the chosen PNG as one multipart upload, then reloads and clears the preview', async () => {
    const onChanged = vi.fn();
    render(<DivisionLogo division={division()} onChanged={onChanged} />);
    choose(png('my-logo.png'));
    fireEvent.click(screen.getByRole('button', { name: /save logo/i }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [path, options] = fetchApi.mock.calls[0];
    expect([path, options.method]).toEqual(['/admin/divisions/d1/logo', 'POST']);
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.get('logo').name).toBe('my-logo.png');
    expect(screen.getByRole('status').textContent).toMatch(/saved/i);
    expect(screen.queryByRole('img', { name: /preview/i })).toBeNull();
  });

  it('cancels a chosen file without sending anything', () => {
    render(<DivisionLogo division={division()} onChanged={() => {}} />);
    choose(png());
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(screen.queryByRole('img', { name: /preview/i })).toBeNull();
    expect(fetchApi).not.toHaveBeenCalled();
  });

  it('refuses a file that is not a PNG, or is over 2 MB, before sending it', () => {
    render(<DivisionLogo division={division()} onChanged={() => {}} />);
    choose(png('logo.jpg', 1000, 'image/jpeg'));
    expect(screen.getByRole('alert').textContent).toMatch(/png/i);
    choose(png('big.png', 3 * 1024 * 1024));
    expect(screen.getByRole('alert').textContent).toMatch(/2 MB/);
    expect(screen.queryByRole('img', { name: /preview/i })).toBeNull();
    expect(fetchApi).not.toHaveBeenCalled();
  });

  it('shows the server\'s refusal inline and keeps the chosen file so it can be retried', async () => {
    fetchApi.mockRejectedValue(new Error('A division logo must be between 64 and 2048 pixels on each side (received 32x32).'));
    render(<DivisionLogo division={division()} onChanged={() => {}} />);
    choose(png());
    fireEvent.click(screen.getByRole('button', { name: /save logo/i }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/64 and 2048/);
    expect(screen.getByRole('button', { name: /save logo/i }).disabled).toBe(false);
    expect(screen.getByRole('img', { name: /preview/i })).toBeTruthy();
  });

  it('removes the logo with one DELETE and reloads', async () => {
    const onChanged = vi.fn();
    render(<DivisionLogo division={division('https://logos.example.test/a.png')} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: /remove logo/i }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect([fetchApi.mock.calls[0][0], fetchApi.mock.calls[0][1].method]).toEqual(['/admin/divisions/d1/logo', 'DELETE']);
  });

  it('disables its buttons while a request is running', async () => {
    let finish;
    fetchApi.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<DivisionLogo division={division()} onChanged={() => {}} />);
    choose(png());
    fireEvent.click(screen.getByRole('button', { name: /save logo/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /saving/i }).disabled).toBe(true));
    finish({ success: true });
  });
});
