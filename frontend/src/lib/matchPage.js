// The match page's database reads from one API call (the match, its events, their players and the earlier meetings).
// Answers null when the API cannot give it, and the caller then reads the database directly.
import { API_BASE_URL } from './api';

export function loadMatchPage(id, signal) {
  return Promise.resolve()
    .then(() => fetch(`${API_BASE_URL}/matches/${encodeURIComponent(id)}/page`, { signal }))
    .then((response) => (response.ok ? response.json() : null))
    .then((body) => {
      const data = body?.success ? body.data : null;
      const complete = data?.match && [data.events, data.players, data.places].every(Array.isArray);
      return data?.unavailable === true || complete ? data : null;
    })
    .catch(() => null);
}
