// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ManageHome from '../ManageHome';
import { encodeCommand, formatStart, parseStarts } from '../homeSettings';

const api = vi.hoisted(() => ({ calls: [], fail: null, saveFail: null, saved: null, hold: [] }));
vi.mock('../../../hooks/useDivisions', () => ({ useDivisions: () => ({ divisions: [{ id: 'd1', slug: 'one', name: 'Division one' }] }) }));
vi.mock('../../../hooks/useApi', () => ({
  fetchApi: async (path, options) => {
    api.calls.push([path, options?.method ?? 'GET']);
    // The first settings read can be held back to arrive after a later one.
    if (path === '/admin/home' && !options && api.hold.length) await api.hold.shift();
    if (api.fail) throw api.fail;
    if (options?.method === 'PUT') {
      if (api.saveFail) throw api.saveFail;
      api.saved = JSON.parse(options.body);
      return { success: true };
    }
    if (path.startsWith('/news')) return { data: [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }] };
    return { data: {
      current_division_id: null, video_version: null, video_starts: [], news_ids: [],
      upload: { bucket: 'intro', bucketUrl: 'https://dash.cloudflare.com/x', nextVersion: 1, nextFolder: 'home-v1', files: ['master.m3u8'] },
    } };
  },
}));
beforeEach(() => Object.assign(api, { calls: [], fail: null, saveFail: null, saved: null, hold: [] }));
afterEach(cleanup);
const open = () => render(<MemoryRouter><ManageHome /></MemoryRouter>);

describe('start times', () => {
  it('reads minutes and seconds or seconds, and names a bad one', () => {
    expect(parseStarts('0:00, 1:05, 90, 0:02.5')).toEqual({ values: [0, 65, 90, 2.5] });
    expect(parseStarts('')).toEqual({ values: [] });
    expect(parseStarts('0:00, 1:75').error).toContain('"1:75"');
    expect([0, 65, 2.5].map(formatStart)).toEqual(['0:00', '1:05', '0:02.5']);
    expect(encodeCommand('home-v2')).toContain('"home-v2/v%v/index.m3u8"');
    expect(encodeCommand('home-v2')).toContain(' -an ');
  });
});

describe('home settings screen', () => {
  it('guides the upload with fixed names and saves division, video, times and news order', async () => {
    open();
    const steps = await screen.findByRole('list', { name: 'Upload a new video' });
    expect(within(steps).getByRole('link', { name: /Open the bucket/ }).getAttribute('href')).toBe('https://dash.cloudflare.com/x');
    expect(steps.textContent).toContain('home-v1/master.m3u8');
    expect(screen.getByText(/shows the latest five/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('The home page opens on'), { target: { value: 'd1' } });
    fireEvent.change(screen.getByLabelText('Video to show'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Start times/), { target: { value: '0:00, 0:20' } });
    fireEvent.change(screen.getByLabelText('Add an article'), { target: { value: 'a' } });
    fireEvent.change(screen.getByLabelText('Add an article'), { target: { value: 'b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move Beta up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save home page' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Saved'));
    expect(api.saved).toEqual({ current_division_id: 'd1', video_version: 1, video_starts: [0, 20], news_ids: ['b', 'a'] });
  });

  it('blocks a bad time and shows why a save was refused', async () => {
    api.saveFail = new Error('home-v1/master.m3u8 was not found in the "intro" bucket.');
    open();
    fireEvent.change(await screen.findByLabelText('Video to show'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Start times/), { target: { value: 'soon' } });
    expect(screen.getByRole('button', { name: 'Save home page' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(screen.getByLabelText(/Start times/), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save home page' }));
    expect((await screen.findByRole('alert')).textContent).toContain('was not found');
  });

  it('keeps what is being edited when an earlier read answers late', async () => {
    let release;
    api.hold = [new Promise((resolve) => { release = resolve; })];
    render(<StrictMode><MemoryRouter><ManageHome /></MemoryRouter></StrictMode>);
    const video = await screen.findByLabelText('Video to show');
    fireEvent.change(video, { target: { value: '1' } });
    release();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(screen.getByLabelText('Video to show').value).toBe('1');
  });

  it('saves no start times with the placeholder clip', async () => {
    open();
    fireEvent.change(await screen.findByLabelText('Video to show'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Start times/), { target: { value: '0:10' } });
    fireEvent.change(screen.getByLabelText('Video to show'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save home page' }));
    await waitFor(() => expect(api.saved).toMatchObject({ video_version: null, video_starts: [] }));
  });

  it('explains a refusal and offers a retry after a failed load', async () => {
    api.fail = Object.assign(new Error('no'), { status: 403 });
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('Only a dictator');
    cleanup();
    api.fail = new Error('offline');
    open();
    const retry = await screen.findByRole('button', { name: /Try again/ });
    api.fail = null;
    fireEvent.click(retry);
    expect(await screen.findByLabelText('Video to show')).toBeTruthy();
  });
});
