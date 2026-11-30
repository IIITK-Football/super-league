import { publicClient } from '@/lib/supabase/clients';
import { handleError } from '@/lib/errorHandler';
import { videoFolder } from '@/lib/homeVideo';

const ARTICLE = 'id, title, category, image_url, date';

// What the home page is configured to show: the division it opens on, the showcase video (null until one is
// published) and the carousel's articles in order (the latest five when none are chosen).
export async function GET() {
  const supabase = publicClient();
  try {
    const [settingsRes, chosenRes] = await Promise.all([
      supabase.from('home_settings').select('video_version, video_starts, division:divisions(slug)').single(),
      supabase.from('home_carousel_items').select(`position, article:newsletter(${ARTICLE})`).order('position'),
    ]);
    if (settingsRes.error) throw settingsRes.error;
    if (chosenRes.error) throw chosenRes.error;
    let news: unknown[] = (chosenRes.data ?? []).map((row: any) => row.article).filter(Boolean);
    if (!news.length) {
      const latest = await supabase.from('newsletter').select(ARTICLE).order('date', { ascending: false }).limit(5);
      if (latest.error) throw latest.error;
      news = latest.data ?? [];
    }
    const settings = settingsRes.data as any;
    const folder = settings.video_version ? videoFolder(settings.video_version) : null;
    return Response.json({
      success: true,
      data: {
        currentDivision: settings.division?.slug ?? null,
        video: folder ? {
          src: `/api/media/${folder}/master.m3u8`,
          poster: `/api/media/${folder}/poster.avif`,
          timestamps: (settings.video_starts ?? []).map(Number),
        } : null,
        news,
      },
    });
  } catch (error) {
    return handleError(error, 'Home settings');
  }
}
