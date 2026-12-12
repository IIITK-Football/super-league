import { expect, it } from 'vitest';
import { routes } from '../../src/routes';

const params = (value: Record<string, string>) => ({ params: Promise.resolve(value) });
const load = (path: string) => routes.find(([p]) => p === path)![1]();

it('serves the scorer invitation routes, with a neutral preview for a malformed link', async () => {
  const invite = await load('/scorer-invitations/:token');
  const preview = await invite.GET!(new Request('http://localhost/api/scorer-invitations/nope'), params({ token: 'nope' }));
  expect(await preview.json()).toEqual({ success: true, data: { state: 'unavailable' } });
});

it('needs a session to accept, and a dictator to make, list or revoke', async () => {
  const accept = await load('/scorer-invitations/:token/accept');
  const refused = await accept.POST!(new Request('http://localhost/api/scorer-invitations/x/accept', { method: 'POST' }), params({ token: 'a'.repeat(64) }));
  expect(refused.status).toBe(401);
  const many = await load('/admin/scorer-invitations');
  expect((await many.POST!(new Request('http://localhost/api/admin/scorer-invitations', { method: 'POST', body: '{}' }), params({}))).status).toBe(401);
  expect((await many.GET!(new Request('http://localhost/api/admin/scorer-invitations'), params({}))).status).toBe(401);
  const one = await load('/admin/scorer-invitations/:id');
  expect((await one.DELETE!(new Request('http://localhost/api/admin/scorer-invitations/x', { method: 'DELETE' }), params({ id: 'x' }))).status).toBe(401);
});
