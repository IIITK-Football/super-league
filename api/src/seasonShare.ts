// Match sharing. The public read says where a division's share link goes and what its preview shows (the database's
// share_target decides, so the preview and the destination always agree); the dictator reads and edits the content, and
// uploads a picture. Writes run as the caller, so the database checks the role and the audit names the person.
import { handleError } from './lib/errorHandler';
import { keys, StorageError, storageFor } from './lib/storage';
import { publicClient, requestClient } from './lib/supabase/clients';

type RouteContext = { params: Promise<{ id: string }> };
type Client = ReturnType<typeof requestClient>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_IMAGE = 2 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

async function target(request: Request) {
  try {
    const url = new URL(request.url);
    const division = url.searchParams.get('division') ?? '';
    const season = url.searchParams.get('season');
    if (!SLUG.test(division) || (season && !SLUG.test(season))) throw { status: 400 };
    const { data, error } = await publicClient().rpc('share_target', { p_division: division, p_season: season });
    if (error) throw error;
    if (!data) throw { status: 404, message: 'There is nothing to share here.' };
    return Response.json({ success: true, data }, { headers: { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=60' } });
  } catch (error) {
    return handleError(error, 'share_target');
  }
}

async function dictator(request: Request, context: RouteContext) {
  if (!request.headers.get('authorization')) throw { status: 401 };
  const supabase = requestClient(request);
  const [{ data: { user } }, { data: allowed, error }] = await Promise.all([supabase.auth.getUser(), supabase.rpc('is_dictator')]);
  if (!user) throw { status: 401 };
  if (error) throw error;
  if (!allowed) throw { status: 403, message: 'Only a dictator can change share settings.' };
  const { id } = await context.params;
  if (!UUID.test(id)) throw { status: 400 };
  return { supabase, id };
}

async function read(supabase: Client, season: string) {
  const [season_, content, stages, matches] = await Promise.all([
    supabase.from('seasons').select('slug, division:divisions!inner(slug)').eq('id', season).maybeSingle(),
    supabase.from('share_content').select('id, kind, stage_id, match_id, pinned_match_id, destination, title, description, message, image_url').eq('season_id', season),
    supabase.from('competition_stages').select('id, name, sort_order').eq('season_id', season).order('sort_order'),
    supabase.from('matches').select('id, date, status, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name)')
      .eq('season_id', season).in('status', ['scheduled', 'live']).order('date').limit(60),
  ]);
  for (const result of [season_, content, stages, matches]) if (result.error) throw result.error;
  if (!season_.data) throw { status: 404, message: 'Season not found.' };
  const row = season_.data as unknown as { slug: string; division: { slug: string } | { slug: string }[] };
  const division = Array.isArray(row.division) ? row.division[0] : row.division;
  const { data: preview, error } = await supabase.rpc('share_target', { p_division: division.slug, p_season: row.slug });
  if (error) throw error;
  return {
    link: `/go/${division.slug}/${row.slug}`, division: division.slug, season: row.slug,
    content: content.data ?? [], stages: stages.data ?? [], matches: matches.data ?? [], preview,
  };
}

async function get(request: Request, context: RouteContext) {
  try {
    const { supabase, id } = await dictator(request, context);
    return Response.json({ success: true, data: await read(supabase, id) });
  } catch (error) {
    return handleError(error, 'share_settings');
  }
}

// PUT { kind, ref, fields } saves; DELETE { kind, ref } removes a stage variant or a match's own text.
async function put(request: Request, context: RouteContext) {
  try {
    const { supabase, id } = await dictator(request, context);
    const body = (await request.json().catch(() => null)) as { kind?: string; ref?: string | null; fields?: unknown } | null;
    if (!body || typeof body.kind !== 'string' || !body.fields || typeof body.fields !== 'object') throw { status: 400 };
    if (body.kind !== 'division' && !UUID.test(body.ref ?? '')) throw { status: 400 };
    const { error } = await supabase.rpc('save_share_content', { p_season: id, p_kind: body.kind, p_ref: body.kind === 'division' ? null : body.ref, p_fields: body.fields });
    if (error) throw error;
    return Response.json({ success: true, data: await read(supabase, id) });
  } catch (error) {
    return handleError(error, 'save_share_content');
  }
}

async function remove(request: Request, context: RouteContext) {
  try {
    const { supabase, id } = await dictator(request, context);
    const body = (await request.json().catch(() => null)) as { kind?: string; ref?: string } | null;
    if (!body || !UUID.test(body.ref ?? '') || typeof body.kind !== 'string') throw { status: 400 };
    const { error } = await supabase.rpc('delete_share_content', { p_season: id, p_kind: body.kind, p_ref: body.ref });
    if (error) throw error;
    return Response.json({ success: true, data: await read(supabase, id) });
  } catch (error) {
    return handleError(error, 'delete_share_content');
  }
}

// POST multipart `image`: stored under a server-made key; the returned address is what a save then puts in `image_url`.
async function upload(request: Request, context: RouteContext) {
  try {
    const { id } = await dictator(request, context);
    const file = (await request.formData()).get('image');
    if (!(file instanceof File)) throw { status: 400, message: 'Choose a picture.' };
    if (!IMAGE_TYPES.includes(file.type)) throw { status: 400, message: 'A share picture must be PNG, JPEG or WebP.' };
    if (!file.size || file.size > MAX_IMAGE) throw { status: 400, message: 'A share picture must be no larger than 2 MB.' };
    let storage;
    try { storage = storageFor('logos'); } catch (error) {
      if (error instanceof StorageError) throw { status: 503, message: 'Picture storage is not configured on the server.' };
      throw error;
    }
    const key = keys.shareImage(id, crypto.randomUUID(), file.type);
    await storage.put(key, new Uint8Array(await file.arrayBuffer()), file.type);
    return Response.json({ success: true, data: { image_url: storage.publicUrl(key) } });
  } catch (error) {
    return handleError(error, 'share_image');
  }
}

export const shareTarget = { GET: target };
export const shareAdmin = { GET: get, PUT: put, DELETE: remove };
export const shareImage = { POST: upload };
