// Who may sign up: the allowed email domains and single addresses, for the dictator. Every route checks the caller is a
// dictator and works with the caller's own client, so the database functions check again and the audit records the
// person. The Auth triggers read the same rules, so this is the only place they are managed.
import { handleError } from './lib/errorHandler';
import { publicClient, requestClient } from './lib/supabase/clients';

type Client = ReturnType<typeof requestClient>;
type Run = (ctx: { supabase: Client; request: Request; id?: string }) => Promise<{ data: unknown; status?: number }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dictatorRoute(name: string, run: Run) {
  return async (request: Request, context?: { params: Promise<{ id?: string }> }) => {
    try {
      if (!request.headers.get('authorization')) throw { status: 401 };
      const supabase = requestClient(request);
      const id = context ? (await context.params).id : undefined;
      if (id !== undefined && !UUID.test(id)) throw { status: 400 };
      const [{ data: { user } }, { data: allowed, error: roleError }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.rpc('is_dictator'),
      ]);
      if (!user) throw { status: 401 };
      if (roleError) throw roleError;
      if (!allowed) throw { status: 403, message: 'Only a dictator can manage who may sign in.' };
      const { data, status } = await run({ supabase, request, id });
      return Response.json({ success: true, data }, { status: status ?? 200, headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      return handleError(error, name);
    }
  };
}

const list = dictatorRoute('signin_access_list', async ({ supabase, request }) => {
  const { data, error } = await supabase.rpc('signin_access_list');
  if (error) throw error;
  if (!new URL(request.url).searchParams.has('includeRestricted')) return { data };
  const restrictions = await supabase.rpc('signin_access_list', { p_restricted: true });
  if (restrictions.error) throw restrictions.error;
  return { data: [...(data ?? []), ...(restrictions.data ?? []).map((rule: object) => ({ ...rule, restricted: true }))] };
});

const add = dictatorRoute('signin_access_add', async ({ supabase, request }) => {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw { status: 400 };
  const { kind, value, restricted, preview } = body as Record<string, unknown>;
  if (typeof kind !== 'string' || typeof value !== 'string' || value.length > 254) throw { status: 400 };
  const args = { p_kind: kind, p_value: value };
  if (restricted === true && preview === true) {
    const { data, error } = await supabase.rpc('signin_restriction_impact', args);
    if (error) throw error;
    return { data };
  }
  const { data, error } = await supabase.rpc(restricted === true ? 'signin_restriction_add' : 'signin_access_add', args);
  if (error) throw error;
  return { data, status: 201 };
});

const remove = dictatorRoute('signin_access_remove', async ({ supabase, id }) => {
  const { error } = await supabase.rpc('signin_access_remove', { p_id: id });
  if (error) throw error;
  return { data: null };
});

export const signinAccess = { GET: list, POST: add };
export const signinAccessRule = { DELETE: remove };

// Google's account hint for the sign-in page, for anyone: the one allowed domain when Sign-in access is exactly one plain
// domain, otherwise null (Google then offers every account and the Auth trigger decides). The list stays dictator-only.
async function hint() {
  try {
    const { data, error } = await publicClient().rpc('signin_access_hint');
    if (error) throw error;
    return Response.json({ success: true, data: { domain: data ?? null } }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch (error) {
    return handleError(error, 'signin_access_hint');
  }
}
export const signinHint = { GET: hint };
