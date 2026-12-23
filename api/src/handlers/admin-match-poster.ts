import { isResponse, jsonError, requireUser, UUID } from '../lib/roster/access';
import { handleError } from '../lib/errorHandler';
import { checkPoster, posterHash, PosterError } from '../lib/posterImage';
import { StorageError, storageFor } from '../lib/storage';

// POST /api/admin/matches/:id/poster: store a fixture's share poster, drawn in the browser of a dictator or the
// match's assigned scorer. Multipart { jpeg (1200×630, ≤ 300 KB), png (2400×1260, ≤ 10 MB), layout, home_player,
// away_player }.
// - Anyone else gets 403 before a byte is stored (can_score, the same rule the database applies again).
// - The Worker checks the type, the header dimensions and the size, never the pixels.
// - Both files go to the logos bucket under posters/<match>/<hash>, named by the preview's content hash, so a new
//   poster is a new address (WhatsApp caches previews per address).
// - record_match_poster runs as the caller, so the database checks the role again and the audit names the person; it
//   keeps the current and previous versions and releases older files, which are deleted here.

type RouteContext = { params: Promise<{ id: string }> };

const fileBytes = async (value: FormDataEntryValue | null): Promise<Uint8Array<ArrayBuffer> | null> => (value instanceof File && value.size ? new Uint8Array(await value.arrayBuffer()) : null);

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    if (!UUID.test(id)) return jsonError('Choose a fixture.', 400);
    const caller = await requireUser(request);
    if (isResponse(caller)) return caller;
    const { supabase } = caller;

    const { data: allowed, error: roleError } = await supabase.rpc('can_score', { p_match: id });
    if (roleError) throw roleError;
    if (allowed !== true) return jsonError('Only a dictator, or the scorer assigned to this match, can change its poster.', 403);

    const form = await request.formData().catch(() => null);
    if (!form) throw new PosterError('Send the poster as a form upload.');
    const layout = String(form.get('layout') ?? '');
    const player = (name: string) => {
      const value = String(form.get(name) ?? '');
      if (value && !UUID.test(value)) throw new PosterError('A poster player is not valid.');
      return value || null;
    };
    const homePlayer = player('home_player');
    const awayPlayer = player('away_player');
    if (layout !== 'players' && layout !== 'logos') throw new PosterError('The poster layout is players or logos.');
    const expected = form.get('expected_version');
    const preference = form.get('preference');
    if (expected !== null && (typeof expected !== 'string' || !/^\d+$/.test(expected) || Number(expected) > 2147483647)) {
      throw new PosterError('Choose a valid poster version.');
    }
    if (preference !== null && (expected === null || typeof preference !== 'string' || !['auto', 'manual', 'crests'].includes(preference))) {
      throw new PosterError('Choose a valid poster preference.');
    }
    const chosenHome = player('chosen_home_player');
    const chosenAway = player('chosen_away_player');
    const jpeg = await fileBytes(form.get('jpeg'));
    const png = await fileBytes(form.get('png'));
    checkPoster(jpeg, png);

    let storage;
    try {
      storage = storageFor('logos');
    } catch (error) {
      if (error instanceof StorageError) throw new PosterError('Poster storage is not configured on the server.', 503);
      throw error;
    }
    const hash = await posterHash(jpeg!);
    const base = `posters/${id}/${hash}`;
    await storage.put(`${base}.jpg`, jpeg!, 'image/jpeg');
    await storage.put(`${base}.png`, png!, 'image/png');

    const record = {
      p_match: id, p_url: storage.publicUrl(`${base}.jpg`), p_master_url: storage.publicUrl(`${base}.png`),
      p_layout: layout, p_home_player: homePlayer, p_away_player: awayPlayer,
    };
    const { data, error } = expected === null
      ? await supabase.rpc('record_match_poster', record)
      : await supabase.rpc('record_match_poster_with_preference', {
        ...record, p_expected_version: Number(expected), p_mode: preference,
        p_chosen_home: chosenHome, p_chosen_away: chosenAway,
      });
    if (error) {
      // Nothing points at the new files: remove them, unless they are an earlier recording of the same poster.
      const { data: match } = await supabase.from('matches').select('share_image_url, poster_previous_url').eq('id', id).maybeSingle();
      const kept = [match?.share_image_url, match?.poster_previous_url].includes(storage.publicUrl(`${base}.jpg`));
      if (!kept) await Promise.all([storage.delete(`${base}.jpg`), storage.delete(`${base}.png`)]).catch(() => undefined);
      if (error.code === 'PT409') return jsonError(error.message || 'The current poster changed.', 409);
      throw error;
    }

    // Only this match's own generated files are ever deleted.
    const released = ((data as { released?: string[] })?.released ?? [])
      .map((url) => storage.keyFromUrl(url))
      .filter((key): key is string => !!key && key.startsWith(`posters/${id}/`));
    await Promise.all(released.map((key) => storage.delete(key).catch((failure) => console.error('Poster cleanup failed:', key, failure))));

    return Response.json({ success: true, data: { ...(data as object), master_url: storage.publicUrl(`${base}.png`) } });
  } catch (error) {
    if (error instanceof PosterError) return jsonError(error.message, error.status);
    return handleError(error, 'Match poster');
  }
}
