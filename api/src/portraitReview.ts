import { handleError } from './lib/errorHandler';
import { isResponse, jsonError, requireUser, UUID } from './lib/roster/access';
import { canReadPortrait, ImageError, isPortraitCutout, portraitKey, readPortrait, readPortraitSource, uploadPortrait } from './lib/roster/playerImage';

type Card = { id: string; name: string; imageUrl: string; teamId: string | null; decision: string | null };

async function dictator(request: Request) {
  const caller = await requireUser(request);
  if (isResponse(caller)) return caller;
  const { data, error } = await caller.supabase.rpc('is_dictator');
  if (error) throw error;
  return data ? caller : jsonError('Only a dictator can review portraits.', 403);
}

async function currentPortrait(caller: Exclude<Awaited<ReturnType<typeof dictator>>, Response>, id: string, expected: string) {
  const { data, error } = await caller.supabase.from('players').select('image_url').eq('id', id).maybeSingle();
  if (error) throw error;
  return data?.image_url === expected && !isPortraitCutout(expected);
}

const changed = () => jsonError('This portrait changed or was already reviewed. Refresh the queue.', 409);
const unavailable = () => jsonError('This portrait could not be opened for review.', 404);

export const queue = { GET: async (request: Request) => {
  try {
    const caller = await dictator(request);
    if (isResponse(caller)) return caller;
    const season = new URL(request.url).searchParams.get('season');
    if (season !== null && !UUID.test(season)) return jsonError('Choose a season.', 400);
    const { data, error } = await caller.supabase.rpc('portrait_review_queue', { p_season: season });
    if (error) throw error;
    return Response.json({ data: {
      teams: data.teams,
      players: (data.players as Card[]).map((p) => ({
        ...p,
        decision: p.decision || sourceDecision(p.imageUrl),
      })),
    } }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return handleError(error, 'portrait_review_queue');
  }
} };

function sourceDecision(url: string) {
  // Seed portraits are vector illustrations with transparent backgrounds. They never need segmentation.
  if (/^data:image\/svg\+xml[;,]/i.test(url)) return 'illustration';
  return canReadPortrait(url) ? null : 'unavailable';
}

export const portrait = {
  GET: async (request: Request) => {
    try {
      const caller = await dictator(request);
      if (isResponse(caller)) return caller;
      const query = new URL(request.url).searchParams;
      const id = query.get('player');
      const expected = query.get('image');
      if (!id || !UUID.test(id) || !expected) return unavailable();
      if (query.get('wizard') === '1') {
        const { data: source, error } = await caller.supabase.rpc('portrait_review_source', { p_player: id, p_current: expected });
        if (error) throw error;
        if (!source) return changed();
        const preview = await readPortraitSource(query.get('currentOnly') === '1' ? expected : source, true);
        if (!preview) return unavailable();
        preview.headers.set('X-Portrait-Recoverable', source !== expected ? 'true' : 'false');
        preview.headers.set('X-Portrait-Protected', isPortraitCutout(source) ? 'true' : 'false');
        return preview;
      }
      if (!await currentPortrait(caller, id, expected)) return changed();
      return await readPortraitSource(expected, true) ?? unavailable();
    } catch (error) {
      return handleError(error, 'portrait_review_source');
    }
  },
  POST: async (request: Request) => {
    try {
      const caller = await dictator(request);
      if (isResponse(caller)) return caller;
      const form = await request.formData();
      const id = form.get('player');
      const image = form.get('source');
      const version = form.get('version');
      const action = form.get('action');
      if (typeof id !== 'string' || !UUID.test(id) || typeof image !== 'string'
        || typeof version !== 'string' || !version || version.length > 128) return jsonError('Choose a saved portrait.', 400);
      if (form.get('wizard') === '1') {
        const { data: source, error: findError } = await caller.supabase.rpc('portrait_review_source', { p_player: id, p_current: image });
        if (findError) throw findError;
        if (!source || !await sameSource(source, version)) return changed();
        if (action !== 'save' && action !== 'restore' && action !== 'edited' && action !== 'keep' && action !== 'reopen') {
          return jsonError('Choose a portrait review action.', 400);
        }
        let output = null;
        if (action === 'save') {
          if (isPortraitCutout(source)) return changed();
          const cutout = await readPortrait(form);
          if (!cutout) return jsonError('Choose a 500 × 500 PNG cutout.', 400);
          output = await uploadPortrait(portraitKey(id, true), cutout);
          if (!await sameSource(source, version)) return changed();
        }
        const { data, error } = await caller.supabase.rpc('commit_portrait_review', {
          p_player: id, p_current: image, p_source: source, p_version: version, p_action: action, p_output: output,
        });
        if (error) throw error;
        return data ? Response.json({ data: { imageUrl: output ?? (action === 'restore' ? source : image) } }) : changed();
      }
      if (!await currentPortrait(caller, id, image) || !await sameSource(image, version)) return changed();
      const args = { p_player: id, p_image: image, p_version: version };
      if (action === 'original' || action === 'edited' || action === 'keep') {
        const { data, error } = await caller.supabase.rpc('record_portrait_review', { ...args, p_decision: action });
        if (error) throw error;
        return data ? Response.json({ data: { decision: action } }) : changed();
      }
      if (action !== 'save') return jsonError('Choose a portrait review action.', 400);
      const { data: review, error: readError } = await caller.supabase.from('player_portrait_reviews')
        .select('decision').eq('player_id', id).eq('image_url', image).eq('source_version', version).maybeSingle();
      if (readError) throw readError;
      if (review?.decision !== 'original') return changed();
      const cutout = await readPortrait(form);
      if (!cutout) return jsonError('Choose a 500 × 500 PNG cutout.', 400);
      const imageUrl = await uploadPortrait(portraitKey(id, true), cutout);
      if (!await sameSource(image, version)) return changed();
      const { data, error } = await caller.supabase.rpc('save_reviewed_portrait', { ...args, p_cutout: imageUrl });
      if (error) throw error;
      return data ? Response.json({ data: { imageUrl } }) : changed();
    } catch (error) {
      if (error instanceof ImageError) return jsonError(error.message, error.status);
      return handleError(error, 'portrait_review_save');
    }
  },
};

async function sameSource(url: string, version: string) {
  const source = await readPortraitSource(url, true);
  await source?.body?.cancel();
  return source?.headers.get('X-Portrait-Version') === version;
}
