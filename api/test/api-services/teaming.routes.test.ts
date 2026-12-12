import { expect, it } from 'vitest';
import { routes } from '../../src/routes';

const params = (value: Record<string, string>) => ({ params: Promise.resolve(value) });

it('loads the captain application route and rejects a request before resolving its season when signed out', async () => {
  const handler = await routes.find(([path]) => path === '/registration/captain')![1]();
  const request = new Request('http://localhost/api/registration/captain?division=unknown&season=2030');
  const response = await handler.GET!(request, params({}));
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ success: false, message: 'Unauthorized.' });
});

it('returns a neutral preview for a malformed invite and requires a session to use it', async () => {
  const handler = await routes.find(([path]) => path === '/join/:token')![1]();
  const response = await handler.GET!(new Request('http://localhost/api/join/malformed'), params({ token: 'malformed' }));
  expect(await response.json()).toEqual({ success: true, data: { state: 'unavailable' } });
  const refused = await handler.POST!(new Request('http://localhost/api/join/malformed', { method: 'POST' }), params({ token: 'malformed' }));
  expect(refused.status).toBe(401);
});

it('requires authentication to schedule teaming during registration', async () => {
  const path = '/admin/seasons/:id/registration/settings';
  const handler = await routes.find(([route]) => route === path)![1]();
  const id = 'c9900000-0000-4000-8000-000000000002';
  const response = await handler.PUT!(new Request(`http://localhost/api/admin/seasons/${id}/registration/settings`, {
    method: 'PUT',
    body: JSON.stringify({ teaming_opens_at: '2030-01-10T00:00:00Z' }),
  }), params({ id }));
  expect(response.status).toBe(401);
});
