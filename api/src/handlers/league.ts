import { publicClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SEASONS = 'seasons(id, slug, name, is_current, status, starts_on, ends_on, format, sort_order, season_sections(section_key, label, enabled, nav_visible, sort_order, requires_login))';

// What every page needs before its own data, in one answer: the division (?division=<slug>; without one the first
// public division), its public seasons with their sections, and the section types. Public data only, the same for
// everyone; a hidden or archived division answers as none.
export async function GET(request: Request) {
  const supabase = publicClient();
  try {
    const slug = new URL(request.url).searchParams.get('division') ?? '';
    if (slug && !SLUG.test(slug)) return Response.json({ success: false, message: 'That is not a division.' }, { status: 400 });
    let query = supabase.from('divisions').select(`id, slug, name, short_name, logo_url, primary_color, ${SEASONS}`)
      .eq('visibility', 'public').is('archived_at', null)
      .eq('seasons.visibility', 'public').is('seasons.archived_at', null);
    query = slug ? query.eq('slug', slug) : query.order('sort_order', { ascending: true }).limit(1);
    const [division, types] = await Promise.all([
      query.maybeSingle(),
      supabase.from('section_types').select('key, label, default_enabled, default_sort_order'),
    ]);
    if (division.error) throw division.error;
    if (types.error) throw types.error;
    const { seasons = [], ...record } = (division.data ?? {}) as Record<string, unknown> & { seasons?: unknown[] };
    return Response.json({
      success: true,
      data: { record: division.data ? record : null, seasons, sectionTypes: types.data ?? [] },
    });
  } catch (error) {
    return handleError(error, 'League');
  }
}
