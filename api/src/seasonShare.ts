// Match sharing. The public read says where a division's share link goes and what its preview shows (the database's
// share_target decides, so the preview and the destination always agree); the dictator reads and edits the content, and
// uploads a picture. Writes run as the caller, so the database checks the role and the audit names the person.
import { handleError } from './lib/errorHandler';
import { imageSize } from './lib/posterImage';
import { keys, StorageError, storageFor } from './lib/storage';
import { publicClient, requestClient } from './lib/supabase/clients';

type RouteContext = { params: Promise<{ id: string }> };
type Client = ReturnType<typeof requestClient>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_IMAGE = 2 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const COVER = { width: 1200, height: 630 };
const PAGE_SECTIONS = ['fixtures', 'standings', 'teams', 'stats', 'news', 'rules', 'fantasy', 'registration'];

async function target(request: Request) {
  try {
    const url = new URL(request.url);
    const division = url.searchParams.get('division') ?? '';
    const season = url.searchParams.get('season');
    if (!SLUG.test(division) || (season && !SLUG.test(season))) throw { status: 400 };
    const { data, error } = await publicClient().rpc('share_target', { p_division: division, p_season: season });
    if (error) throw error;
    if (!data) throw { status: 404, message: 'There is nothing to share here.' };
    return Response.json({ success: true, data }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30' } });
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
  const season_ = await supabase.from('seasons').select('slug, division_id, poster_plate, division:divisions!inner(slug)').eq('id', season).maybeSingle();
  if (season_.error) throw season_.error;
  if (!season_.data) throw { status: 404, message: 'Season not found.' };
  const row = season_.data as unknown as { slug: string; division_id: string; poster_plate: string; division: { slug: string } | { slug: string }[] };
  const division = Array.isArray(row.division) ? row.division[0] : row.division;
  // The season's own rows, the division-wide page row, and the site-wide page rows (home, news default).
  const [content, stages, matches, sections] = await Promise.all([
    supabase.from('share_content').select('id, kind, scope, custom, stage_id, match_id, pinned_match_id, destination, title, description, message, image_url')
      .or(`season_id.eq.${season},division_id.eq.${row.division_id},and(kind.eq.page,season_id.is.null,division_id.is.null)`),
    supabase.from('competition_stages').select('id, name, sort_order').eq('season_id', season).order('sort_order'),
    supabase.from('matches').select('id, date, status, home:teams!matches_home_team_id_fkey(name), away:teams!matches_away_team_id_fkey(name)')
      .eq('season_id', season).in('status', ['scheduled', 'live']).order('date').limit(60),
    // The sections a preview can be set for, with the labels the site uses.
    supabase.from('section_types').select('key, label, default_sort_order').in('key', PAGE_SECTIONS).order('default_sort_order'),
  ]);
  for (const result of [content, stages, matches, sections]) if (result.error) throw result.error;
  const { data: preview, error } = await supabase.rpc('share_target', { p_division: division.slug, p_season: row.slug });
  if (error) throw error;
  return {
    link: `/go/${division.slug}/${row.slug}`, division: division.slug, division_id: row.division_id, season: row.slug, poster_plate: row.poster_plate,
    content: content.data ?? [], stages: stages.data ?? [], matches: matches.data ?? [], preview,
    sections: (sections.data ?? []).map(({ key, label }) => ({ key, label })),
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
    const body = (await request.json().catch(() => null)) as { kind?: string; ref?: string | null; scope?: string; fields?: unknown } | null;
    if (!body || typeof body.kind !== 'string' || !body.fields || typeof body.fields !== 'object') throw { status: 400 };
    if (body.kind === 'plate') {
      const { error } = await supabase.rpc('set_season_poster_plate', { p_season: id, p_plate: (body.fields as { plate?: unknown }).plate });
      if (error) throw error;
      return Response.json({ success: true, data: await read(supabase, id) });
    }
    // A page scope's preview (home, the division, the season, a section, registration, the news default).
    if (body.kind === 'page') {
      if (typeof body.scope !== 'string') throw { status: 400 };
      const { data: season } = await supabase.from('seasons').select('division_id').eq('id', id).maybeSingle();
      if (!season) throw { status: 404, message: 'Season not found.' };
      const { error } = await supabase.rpc('save_share_page', { p_scope: body.scope, p_season: id, p_division: season.division_id, p_fields: body.fields });
      if (error) throw error;
      return Response.json({ success: true, data: await read(supabase, id) });
    }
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
    // These refusals name the problem, so the dictator knows what to fix (the shared handler hides 400 messages).
    const refuse = (message: string) => Response.json({ success: false, message }, { status: 400 });
    if (!(file instanceof File)) return refuse('Choose a picture.');
    if (!IMAGE_TYPES.includes(file.type)) return refuse('A cover must be PNG, JPEG or WebP.');
    if (!file.size || file.size > MAX_IMAGE) return refuse('A cover must be no larger than 2 MB.');
    // A cover is exactly 1200x630, read from the file's header (nothing is decoded on the server).
    const bytes = new Uint8Array(await file.arrayBuffer());
    const size = imageSize(bytes);
    if (!size || size.width !== COVER.width || size.height !== COVER.height) {
      return refuse(`A cover must be exactly ${COVER.width}×${COVER.height} pixels${size ? `; this one is ${size.width}×${size.height}` : ''}.`);
    }
    let storage;
    try { storage = storageFor('logos'); } catch (error) {
      if (error instanceof StorageError) throw { status: 503, message: 'Picture storage is not configured on the server.' };
      throw error;
    }
    // The size is part of the name, so the preview can declare it.
    const key = keys.shareImage(id, `${crypto.randomUUID()}-${COVER.width}x${COVER.height}`, file.type);
    await storage.put(key, bytes, file.type);
    return Response.json({ success: true, data: { image_url: storage.publicUrl(key) } });
  } catch (error) {
    return handleError(error, 'share_image');
  }
}

export const shareTarget = { GET: target };
export const shareAdmin = { GET: get, PUT: put, DELETE: remove };
export const shareImage = { POST: upload };
