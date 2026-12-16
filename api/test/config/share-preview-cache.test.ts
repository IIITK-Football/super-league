// Group: config. Share previews must use the current season policy even if an old edge entry still exists.
import { afterEach, expect, it, vi } from 'vitest';
import { onRequest } from '../../../frontend/functions/_middleware.js';

afterEach(() => vi.unstubAllGlobals());

it('discards an old public short-link preview when the section becomes private', async () => {
  const cache = {
    match: vi.fn(async () => Response.json({ title: 'Old team roster', path: '/harbor/2026/teams' })),
    put: vi.fn(),
  };
  vi.stubGlobal('caches', { default: cache });
  const path = '/harbor/2026/teams';
  const lookup = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: { title: 'Team roster', path } }))
    .mockResolvedValueOnce(Response.json({ data: { title: 'Sign in', description: 'Sign in to view this page.', path } }));
  const request = () => onRequest({
    request: new Request('https://develop.super-league.pages.dev/s/a123456'),
    env: { API: { fetch: lookup } },
    next: async () => new Response(null, { status: 500 }),
  });

  expect(await (await request()).text()).toContain('Team roster');
  const gated = await request();
  expect(gated.headers.get('Cache-Control')).toBe('private, no-store');
  const html = await gated.text();
  expect(html).toContain('Sign in to view this page.');
  expect(html).not.toContain('Team roster');
  expect(cache.match).not.toHaveBeenCalled();
  expect(cache.put).not.toHaveBeenCalled();
});
