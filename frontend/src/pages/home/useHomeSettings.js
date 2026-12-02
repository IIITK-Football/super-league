import { useEffect, useState } from 'react';
import { API_BASE_URL } from '../../lib/api';

// The dictator's home settings. `settings` is undefined while loading and null if they could not be read, in which
// case the page shows its built-in video, the latest news and the visitor's own division.
export function useHomeSettings() {
  const [settings, setSettings] = useState(undefined);
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE_URL}/home/settings`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => body?.data ?? null)
      .catch(() => null)
      .then((data) => { if (!cancelled) setSettings(data); });
    return () => { cancelled = true; };
  }, []);
  return settings;
}
