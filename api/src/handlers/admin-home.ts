import { requestClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';
import { VIDEO_FILES, checkVideo, videoBucket, videoBucketUrl, videoFolder } from '../lib/homeVideo';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = (message: string) => Object.assign(new Error(message), { code: '22023' });

async function dictator(request: Request) {
  if (!request.headers.get('authorization')) throw { status: 401 };
  const supabase = requestClient(request);
  const [{ data: { user } }, { data: allowed, error }] = await Promise.all([supabase.auth.getUser(), supabase.rpc('is_dictator')]);
  if (!user) throw { status: 401 };
  if (error) throw error;
  if (!allowed) throw { status: 403, message: 'Only a dictator can change the home page.' };
  return supabase;
}

// The saved settings as stored, with the fixed names the next video upload must use.
export async function GET(request: Request) {
  try {
    const supabase = await dictator(request);
    const [settings, chosen] = await Promise.all([
      supabase.from('home_settings').select('current_division_id, video_version, video_starts').single(),
      supabase.from('home_carousel_items').select('newsletter_id').order('position'),
    ]);
    if (settings.error) throw settings.error;
    if (chosen.error) throw chosen.error;
    const version = settings.data.video_version as number | null;
    const next = (version ?? 0) + 1;
    return Response.json({
      success: true,
      data: {
        current_division_id: settings.data.current_division_id,
        video_version: version,
        video_starts: (settings.data.video_starts ?? []).map(Number),
        news_ids: (chosen.data ?? []).map((row) => row.newsletter_id),
        upload: { bucket: videoBucket(), bucketUrl: videoBucketUrl(), nextVersion: next, nextFolder: videoFolder(next), folderIn: 'video', files: VIDEO_FILES },
      },
    });
  } catch (error) {
    return handleError(error, 'Home administration');
  }
}

// Replaces the settings. A video is published only once its uploaded folder can be played.
export async function PUT(request: Request) {
  try {
    const supabase = await dictator(request);
    const body: any = await request.json().catch(() => null);
    const { current_division_id: division = null, video_version: version = null, video_starts: starts = [], news_ids: news = [] } = body ?? {};
    if (!body || (division !== null && !UUID.test(String(division)))) throw invalid('Choose a division from the list.');
    if (version !== null && (!Number.isInteger(version) || version < 1 || version > 9999)) throw invalid('The video version is a whole number from 1.');
    if (!Array.isArray(starts) || starts.length > 20 || starts.some((s) => typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s >= 86400)) {
      throw invalid('Give at most twenty start times, each zero or later.');
    }
    if (!Array.isArray(news) || news.some((id) => typeof id !== 'string' || !UUID.test(id))) throw invalid('Choose the news from the list.');
    if (version !== null) await checkVideo(version, starts);
    const { error } = await supabase.rpc('save_home_settings', { p_current_division: division, p_video_version: version, p_video_starts: starts, p_news: news });
    if (error) throw error;
    return Response.json({ success: true });
  } catch (error) {
    return handleError(error, 'Home administration');
  }
}
