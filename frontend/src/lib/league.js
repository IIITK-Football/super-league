// The division, its seasons and the section types from one API call, shared by everything that asks at the same time.
// Answers null when the API cannot give it, and the caller then reads the database directly.
import { API_BASE_URL } from './api';

const KEPT_MS = 5000;
const asked = new Map();

export function loadLeague(slug = '') {
  const now = Date.now();
  const kept = asked.get(slug);
  if (kept && now - kept.at < KEPT_MS) return kept.answer;
  const answer = Promise.resolve()
    .then(() => fetch(`${API_BASE_URL}/league?division=${encodeURIComponent(slug)}`))
    .then((response) => (response.ok ? response.json() : null))
    .then((body) => (body?.success && Array.isArray(body.data?.sectionTypes) && Array.isArray(body.data?.seasons) ? body.data : null))
    .catch(() => null)
    .then((data) => {
      if (!data) asked.delete(slug);
      // The first division's answer also serves the request that then names it.
      else if (!slug && data.record) asked.set(data.record.slug, { at: now, answer: Promise.resolve(data) });
      return data;
    });
  asked.set(slug, { at: now, answer });
  return answer;
}

export const forgetLeague = () => asked.clear();
