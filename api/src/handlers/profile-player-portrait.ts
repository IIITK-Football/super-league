import { handleError } from '../lib/errorHandler';
import { isResponse, jsonError, requireUser, UUID } from '../lib/roster/access';
import { ImageError, portraitKey, preparedCutout, readPortrait, readPortraitSource, uploadPortrait } from '../lib/roster/playerImage';

export const runtime = 'nodejs';

// A signed-in user uploads the portrait for the player linked to their own account: multipart { image }. The player is
// found by the database (my_player(), the caller's own link only), so nobody can upload for someone else's player. The
// upload returns the URL; the profile page then saves it through update_my_player, which accepts only this player's
// own picture. A new portrait goes live once saved and is recorded in the audit history.
export async function POST(request: Request) {
  try {
    const caller = await requireUser(request);
    if (isResponse(caller)) return caller;
    const { supabase } = caller;

    const { data: player, error } = await supabase.rpc('my_player');
    if (error) throw error;
    if (!player?.id) return jsonError('No player is linked to your account.', 403);

    const form = await request.formData();
    const image = await readPortrait(form);
    if (!image) return jsonError('Choose a 500 x 500 PNG image.', 400);
    const imageUrl = await uploadPortrait(portraitKey(player.id, preparedCutout(form)), image);
    return Response.json({ success: true, imageUrl });
  } catch (error) {
    if (error instanceof ImageError) return jsonError(error.message, error.status);
    console.error('Own portrait upload failed:', error);
    return Response.json({ success: false, message: 'Your portrait could not be uploaded.' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const caller = await requireUser(request);
    if (isResponse(caller)) return caller;
    const playerId = new URL(request.url).searchParams.get('player');
    const missing = () => jsonError('The saved portrait could not be opened.', 404);
    if (!playerId || !UUID.test(playerId)) return missing();
    // Read only the image currently attached to a card the caller can see through RLS.
    const { data, error } = await caller.supabase.from('players').select('image_url').eq('id', playerId).maybeSingle();
    if (error) throw error;
    if (!data?.image_url) return missing();
    return await readPortraitSource(data.image_url) ?? missing();
  } catch (error) {
    if (error instanceof ImageError) return jsonError(error.message, error.status);
    return handleError(error, 'player_portrait_source');
  }
}
