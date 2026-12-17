// @vitest-environment jsdom
// Group: frontend-components. An article is fetched by its id and shows only what it has: no made-up date, author or
// category, and no filler line when it has no body. Copy link writes the short article URL.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api', () => ({ API_BASE_URL: '/api' }));
vi.mock('../../hooks/useSectionPath', () => ({ useSectionPath: () => () => '/harbor-league/2026/news' }));
vi.mock('../../hooks/useApi', () => ({ fetchApi: vi.fn(), sendSigned: (...args) => fetch(...args) }));

import { ArticleView } from '../ArticleView';
import { fetchApi } from '../../hooks/useApi';

const ID = '11111111-2222-3333-4444-555555555555';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const open = (article) => {
  const fetch = vi.fn(async () => ({ json: async () => ({ success: true, data: [{ id: ID, ...article }] }) }));
  vi.stubGlobal('fetch', fetch);
  render(<MemoryRouter initialEntries={[`/article/${ID}`]}><Routes><Route path="/article/:id" element={<ArticleView />} /></Routes></MemoryRouter>);
  return fetch;
};

describe('an article', () => {
  it('asks for itself by id and invents nothing it lacks', async () => {
    const fetch = open({ title: 'Kites win again' });
    expect(await screen.findByRole('heading', { name: 'Kites win again' })).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(`/api/news?id=${ID}`);
    expect(screen.queryByText(/Super League Media|Official Editorial|No additional content/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/);
  });

  it('writes its byline and date in words, and its category over the title', async () => {
    open({ title: 'Derby day', author: 'Desk', date: '2026-12-08T10:00:00Z', category: 'Match report', content: 'First line.' });
    expect(await screen.findByText('Desk · 8 Dec 2026')).toBeTruthy();
    expect(screen.getByText('Match report')).toBeTruthy();
    expect(screen.getByText('First line.')).toBeTruthy();
  });

  it('copies the short article URL even if the phone has a system share sheet', async () => {
    const share = vi.fn(async () => {});
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { share, clipboard: { writeText } });
    vi.stubGlobal('ClipboardItem', undefined);
    fetchApi.mockResolvedValue({ data: { url: '/s/Ab3dE5f' } });
    open({ title: 'Derby day' });
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/s/Ab3dE5f`);
    expect(share).not.toHaveBeenCalled();
  });
});
