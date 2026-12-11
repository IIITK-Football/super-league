import { handleError } from './lib/errorHandler';
import { registrationScopeFromUrl } from './lib/scope';
import { publicClient, requestClient } from './lib/supabase/clients';

export type Client = ReturnType<typeof requestClient>;
export type Context = { params: Promise<Record<string, string>> };

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export async function jsonBody(request: Request) {
  const parsed = await request.json().catch(() => null);
  if (!isObject(parsed)) throw { status: 400 };
  return parsed;
}

// A conflict raised by our own functions ("already has a place", "already a pending offer") keeps its message and status
// 409; everything else goes through the shared handler.
export function teamingError(error: any, name: string) {
  if (error?.code === '23505' && typeof error.message === 'string' && !error.message.startsWith('duplicate key')) {
    console.error(`[SERVER ERROR] - ${name}:`, error);
    return Response.json({ success: false, message: error.message }, { status: 409 });
  }
  return handleError(error, name);
}

export async function signedIn(request: Request) {
  if (!request.headers.get('authorization')) throw { status: 401 };
  const supabase = requestClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw { status: 401 };
  return { supabase, user };
}

// A signed-in caller and a path id (a team entry, an offer, a link or a roster place).
export function idRoute(name: string, run: (supabase: Client, id: string, request: Request) => Promise<unknown>) {
  return async (request: Request, context: Context) => {
    try {
      const { supabase } = await signedIn(request);
      const { id } = await context.params;
      if (!UUID.test(id ?? '')) throw { status: 400 };
      return Response.json({ success: true, data: await run(supabase, id, request) });
    } catch (error) {
      return teamingError(error, name);
    }
  };
}

// A signed-in caller and the season the address names (?division=&season=), with the registration section on.
export function seasonRoute(name: string, run: (ctx: { supabase: Client; season: string }, request: Request, context: Context) => Promise<unknown>) {
  return async (request: Request, context: Context) => {
    try {
      const { supabase } = await signedIn(request);
      const scope = await registrationScopeFromUrl(publicClient(), request, 'registration');
      return Response.json({ success: true, data: await run({ supabase, season: scope.season.id }, request, context) });
    } catch (error) {
      return teamingError(error, name);
    }
  };
}

export async function rpc(supabase: Client, fn: string, args: Record<string, unknown> = {}) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data;
}

export async function dictator(request: Request): Promise<Client> {
  const { supabase } = await signedIn(request);
  const { data: allowed, error } = await supabase.rpc('is_dictator');
  if (error) throw error;
  if (!allowed) throw { status: 403, message: 'Only a dictator can do that.' };
  return supabase;
}

export function dictatorRoute(name: string, run: (supabase: Client, id: string, request: Request) => Promise<unknown>) {
  return async (request: Request, context: Context) => {
    try {
      const supabase = await dictator(request);
      const { id } = await context.params;
      if (!UUID.test(id ?? '')) throw { status: 400 };
      return Response.json({ success: true, data: await run(supabase, id, request) });
    } catch (error) {
      return teamingError(error, name);
    }
  };
}
