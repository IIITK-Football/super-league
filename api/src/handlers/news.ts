import { handleError } from '../lib/errorHandler';
import { scopeFromUrl } from '../lib/scope';
import { requestClient } from '../lib/supabase/clients';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');
    const category = searchParams.get('category'); // <--- 1. Get Category from URL
    // One article by its id (the article page), whatever page of the list it would fall on.
    const id = searchParams.get('id');
    if (id !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return Response.json({ success: true, data: [], meta: { total_items: 0, total_pages: 0, current_page: 1, items_per_page: 1 } });
    }

    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const supabase = requestClient(request);

    // 2. Build the query dynamically
    let query = supabase.from('newsletter').select('*', { count: 'exact' });

    // 3. Filter by category ONLY if it's provided and not "Latest News" (assuming Latest News = All)
    if (id) query = query.eq('id', id);
    else {
      const scope = await scopeFromUrl(supabase, request, { section: 'news' });
      query = query.or(`season_id.is.null,season_id.eq.${scope.season.id}`);
      if (category && category !== 'Latest News' && category !== 'All') query = query.eq('category', category);
    }

    // 4. Execute the query
    const { data, count, error } = await query
      .order('date', { ascending: false }) 
      .range(from, to);

    if (error) throw error;

    const totalPages = count ? Math.ceil(count / limit) : 0;

    return Response.json({
      success: true,
      data: data,
      meta: {
        total_items: count,
        total_pages: totalPages,
        current_page: page,
        items_per_page: limit
      }
    });

  } catch (error) {
    return handleError(error, 'News fetch');
  }
}
