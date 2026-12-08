import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { scopeQuery, useLeague } from '../context/LeagueContext';
import { API_BASE_URL } from '../lib/api';
/**
 * A React Hook for standard GET requests to the backend API.
 * Automatically injects the Supabase JWT Authorization header.
 * 
 * @param {string} endpoint The API route (e.g., "/matches")
 * @returns {object} { data, failure, loading, refetch }
 */
// A loading shape is drawn after 300 ms (Skeleton); once drawn it stays at least 400 ms, so an answer that lands just
// after it appeared does not flash it for a frame. An answer inside 300 ms is never held.
const SHOWN_AFTER_MS = 300;
const SHOWN_FOR_MS = 400;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const holdFor = (elapsed) => (elapsed > SHOWN_AFTER_MS && elapsed < SHOWN_AFTER_MS + SHOWN_FOR_MS ? SHOWN_AFTER_MS + SHOWN_FOR_MS - elapsed : 0);
const wait = (ms) => (ms > 0 ? new Promise((done) => { setTimeout(done, ms); }) : null);

export function useApi(endpoint) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState(null);
  const { seasonScope } = useLeague();
  // An endpoint that names its own division (admin tools) is sent as written. Otherwise the request is scoped to
  // the selected division and season, once the division's seasons are known (so it is not sent twice).
  const explicit = Boolean(endpoint && /[?&]division=/.test(endpoint));
  const scope = explicit ? '' : (seasonScope.ready ? scopeQuery(seasonScope) : null);

  const fetchData = useCallback(async () => {
    if (!endpoint || scope === null) return;
    
    const started = now();
    let result = null;
    let problem = null;
    try {
      setLoading(true);
      setFailure(null);
      const { data: { session } } = await supabase.auth.getSession();
      
      const headers = session?.access_token ? { 'Authorization': `Bearer ${session.access_token}` } : {};
      
      const separator = endpoint.includes('?') ? '&' : '?';
      const url = scope ? `${API_BASE_URL}${endpoint}${separator}${scope}` : `${API_BASE_URL}${endpoint}`;
      
      const response = await fetch(url, { headers });
      result = await response.json();
      if (!response.ok || result?.success === false) problem = new Error(result?.message || `API Request Failed: ${response.status}`);
    } catch (err) {
      console.error("API Error:", err);
      problem = err;
    }
    await wait(holdFor(now() - started));
    if (result !== null) setData(result);
    if (problem) setFailure(problem);
    setLoading(false);
  }, [endpoint, scope]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Named `failure`, not `error`: pages that read an `error` field keep their behaviour until they adopt the
  // design system's error states.
  return { data, failure, loading, refetch: fetchData };
}
/**
 * A utility function for mutations (POST, PUT, DELETE) to the backend API.
 * Automatically injects the Supabase JWT Authorization header.
 * 
 * @param {string} endpoint The API route (e.g., "/polls/vote")
 * @param {object} options Fetch options object (method, body, etc.)
 */
export const fetchApi = async (endpoint, options = {}) => {
  const { data: { session } } = await supabase.auth.getSession();
  
  // A file upload (FormData) leaves the content type to the browser so the multipart boundary is kept.
  const isUpload = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    ...(isUpload ? {} : { 'Content-Type': 'application/json' }),
    ...options.headers,
  };
  
  if (session?.access_token) {
    headers['Authorization'] = `Bearer ${session.access_token}`;
  }
  
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });
  
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    const error = new Error(failure?.message || failure?.error || `API Request Failed: ${response.status}`);
    error.status = response.status;
    throw error;
  }
  
  return response.json();
};
