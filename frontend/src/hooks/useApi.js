import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { scopeQuery, useLeague } from '../context/LeagueContext';
import { API_BASE_URL } from '../lib/api';
import { useLiveRead } from './useLiveRead';
import { holdInitial } from './requestTiming';
/**
 * A React Hook for standard GET requests to the backend API.
 * Automatically injects the Supabase JWT Authorization header.
 * 
 * @param {string} endpoint The API route (e.g., "/matches")
 * @returns {object} { data, failure, loading, refetch }
 */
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
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState(null);
  const scoped = useScopedEndpoint(endpoint);

  const fetchData = useCallback(async () => {
    if (!scoped) return;
    
    const started = performance.now();
    let result = null;
    let problem = null;
    try {
      setLoading(true);
      setFailure(null);
      const { data: { session } } = await supabase.auth.getSession();
      
      const headers = session?.access_token ? { 'Authorization': `Bearer ${session.access_token}` } : {};
      
      const response = await fetch(`${API_BASE_URL}${scoped}`, { headers });
      result = await response.json();
      if (!response.ok || result?.success === false) problem = new Error(result?.message || `API Request Failed: ${response.status}`);
    } catch (err) {
      console.error("API Error:", err);
      problem = err;
    }
    await holdInitial(started);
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
