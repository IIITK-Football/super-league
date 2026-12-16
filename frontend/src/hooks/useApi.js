import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { scopeQuery, useLeague } from '../context/LeagueContext';
import { API_BASE_URL } from '../lib/api';
import { useLiveRead } from './useLiveRead';
import { holdInitial } from './requestTiming';
import { forgetPages, keep, recall } from './pageCache';
/**
 * A React Hook for standard GET requests to the backend API.
 * Automatically injects the Supabase JWT Authorization header.
 * 
 * @param {string} endpoint The API route (e.g., "/matches")
 * @returns {object} { data, failure, loading, refetch }
 */
// A request carrying the session's token. A 401 means the API no longer accepts the session: its token expired, or the
// session was ended (by a sign-out on another device before sign-out became per-device, or by Auth). Refresh once and
// retry; if the session is gone, sign this browser out, so the page asks to sign in instead of failing quietly.
export async function sendSigned(url, init = {}) {
  const send = (token) => fetch(url, { ...init, headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const { data: { session } } = await supabase.auth.getSession();
  const response = await send(session?.access_token);
  if (response.status === 403 && session?.access_token) {
    const problem = await response.clone().json().catch(() => null);
    if (problem?.code === 'signin_restricted') {
      forgetPages();
      await supabase.auth.signOut({ scope: 'local' });
    }
  }
  if (response.status !== 401 || !session?.access_token) return response;
  const { data, error } = await supabase.auth.refreshSession();
  if (error || !data?.session?.access_token) {
    await supabase.auth.signOut({ scope: 'local' });
    return response;
  }
  return send(data.session.access_token);
}

function useScopedEndpoint(endpoint) {
  const { seasonScope } = useLeague();
  // An endpoint that names its own division (admin tools) is sent as written. Otherwise the request is scoped to
  // the selected division and season, once the division's seasons are known (so it is not sent twice).
  const explicit = Boolean(endpoint && /[?&]division=/.test(endpoint));
  const scope = explicit ? '' : (seasonScope.ready ? scopeQuery(seasonScope) : null);
  if (!endpoint || scope === null) return null;
  return scope ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}${scope}` : endpoint;
}

export function useApi(endpoint) {
  const scoped = useScopedEndpoint(endpoint);
  const [data, setData] = useState(() => recall(scoped));
  const [loading, setLoading] = useState(() => !recall(scoped));
  const [failure, setFailure] = useState(null);

  const fetchData = useCallback(async () => {
    if (!scoped) return;
    
    const started = performance.now();
    const kept = recall(scoped);
    if (kept) setData(kept);
    let result = null;
    let problem = null;
    try {
      setLoading(!kept);
      setFailure(null);
      const response = await sendSigned(`${API_BASE_URL}${scoped}`);
      result = await response.json();
      if (!response.ok || result?.success === false) problem = new Error(result?.message || `API Request Failed: ${response.status}`);
    } catch (err) {
      console.error("API Error:", err);
      problem = err;
    }
    if (!kept) await holdInitial(started);
    if (!problem) keep(scoped, result);
    if (result !== null) setData(result);
    if (problem) setFailure(problem);
    setLoading(false);
  }, [scoped]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Named `failure`, not `error`: pages that read an `error` field keep their behaviour until they adopt the
  // design system's error states.
  return { data, failure, loading, refetch: fetchData };
}

export function useLiveApi(endpoint, shouldPoll) {
  const scoped = useScopedEndpoint(endpoint);
  const read = useCallback(async (signal) => {
    const result = await fetchApi(scoped, { signal });
    if (result?.success === false) throw new Error(result.message || 'The data could not be loaded.');
    return result;
  }, [scoped]);
  const state = useLiveRead(scoped, read, shouldPoll);
  return { ...state, loading: state.loading || Boolean(endpoint && !scoped) };
}
/**
 * A utility function for mutations (POST, PUT, DELETE) to the backend API.
 * Automatically injects the Supabase JWT Authorization header.
 * 
 * @param {string} endpoint The API route (e.g., "/polls/vote")
 * @param {object} options Fetch options object (method, body, etc.)
 */
export const fetchApi = async (endpoint, options = {}) => {
  // A file upload (FormData) leaves the content type to the browser so the multipart boundary is kept.
  const isUpload = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    ...(isUpload ? {} : { 'Content-Type': 'application/json' }),
    ...options.headers,
  };
  
  const writes = !['GET', 'HEAD'].includes((options.method || 'GET').toUpperCase());
  if (writes) forgetPages();
  const response = await sendSigned(`${API_BASE_URL}${endpoint}`, { ...options, headers });
  // Again after the write: a read that was on its way may have kept the old answer.
  if (writes) forgetPages();
  
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    const error = new Error(failure?.message || failure?.error || `API Request Failed: ${response.status}`);
    error.status = response.status;
    throw error;
  }
  
  return response.json();
};
