import { publicClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';
import { videoFolder } from '../lib/homeVideo';

const ARTICLE = 'id, title, category, image_url, date';

// What the home page is configured to show: the division it opens on, the showcase video (null until one is
// published) and the carousel's articles in order (the latest five when none are chosen).
export async function GET() {
  const supabase = publicClient();
  try {
    const [settingsRes, chosenRes] = await Promise.all([
      supabase.from('home_settings').select('video_version, video_starts, division:divisions(slug, visibility)').single(),
      supabase.from('home_carousel_items').select(`position, article:newsletter(${ARTICLE}, season_id)`).order('position'),
    ]);
    if (settingsRes.error) throw settingsRes.error;
    if (chosenRes.error) throw chosenRes.error;
    let news: unknown[] = (chosenRes.data ?? []).map((row: any) => row.article).filter((article: { season_id?: string } | null) => article && !article.season_id);
    if (!news.length) {
      const latest = await supabase.from('newsletter').select(ARTICLE).is('season_id', null).order('date', { ascending: false }).limit(5);
      if (latest.error) throw latest.error;
      news = latest.data ?? [];
    }
    const settings = settingsRes.data as any;
    const folder = settings.video_version ? videoFolder(settings.video_version) : null;
    return Response.json({
      success: true,
      data: {
        // A division reachable only by its registration link never opens the home page; the first public one does.
        currentDivision: settings.division?.visibility === 'public' ? settings.division.slug : null,
        video: folder ? {
          // From the video bucket's own domain when one is configured (Cloudflare's cache, no Worker request),
          // otherwise through this Worker (kept at the edge, lib/edgeCache.ts).
          src: process.env.MEDIA_BASE_VIDEO
            ? `${process.env.MEDIA_BASE_VIDEO}/video/${folder}/master.m3u8`
            : `/api/media/${folder}/master.m3u8`,
          timestamps: (settings.video_starts ?? []).map(Number),
        } : null,
        news,
      },
    });
  } catch (error) {
    return handleError(error, 'Home settings');
  }
}
