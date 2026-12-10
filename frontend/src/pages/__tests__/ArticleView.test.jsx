// @vitest-environment jsdom
// Group: frontend-components. An article is fetched by its id and shows only what it has: no made-up date, author or
// category, and no filler line when it has no body. Share opens the phone's share sheet, or copies the link.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api', () => ({ API_BASE_URL: '/api' }));
vi.mock('../../hooks/useSectionPath', () => ({ useSectionPath: () => () => '/harbor-league/2026/news' }));

import { ArticleView } from '../ArticleView';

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

  it('shares through the share sheet when there is one, else copies the link', async () => {
    const share = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...globalThis.navigator, share });
    open({ title: 'Derby day' });
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));
    await waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Derby day', url: `${window.location.origin}/article/${ID}` }));
    cleanup();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...globalThis.navigator, share: undefined, clipboard: { writeText } });
    open({ title: 'Derby day' });
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy();
    expect(writeText).toHaveBeenCalled();
  });
});
