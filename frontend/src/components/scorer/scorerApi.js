import { supabase } from '../../lib/supabase';
import { API_BASE_URL } from '../../lib/api';

const OFFLINE = 'The change was not saved. Check your connection and try again.';

async function authHeaders() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
}

// A read for the workspace: { ok, status, data, message }. A network failure is status 0.
export async function readScorer(path) {
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, { headers: await authHeaders() });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok && body.success !== false, status: res.status, data: body.data, message: body.message };
  } catch {
    return { ok: false, status: 0, data: null, message: 'Check your connection and try again.' };
  }
}

// One request to the live route. The answer keeps the route's own fields (message, match, event, candidates), so a
// 409 can show the current event or the goals to choose from.
export async function postLive(matchId, body) {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/matches/live`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({ match_id: matchId, ...body }),
    });
    const answer = await res.json().catch(() => ({ success: false, message: 'Unexpected response from the server.' }));
    return { ...answer, ok: res.ok && answer.success !== false, status: res.status };
  } catch {
    return { ok: false, status: 0, success: false, message: OFFLINE };
  }
}

/** What to say for a refused or failed write. */
export function failureText(answer) {
  if (answer.status === 0) return OFFLINE;
  if (answer.status === 401) return 'Your session has ended. Sign in again to keep scoring.';
  if (answer.status === 403) return 'You are not assigned to score this match any more. Nothing was saved.';
  return answer.message || 'The change was not saved.';
}
