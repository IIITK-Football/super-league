// A home section's own season. The page opens every section on its season (the address's, else the current one); a
// section's picker changes that section only, and nothing else on the page or in the address moves. `query` is the
// scope to send with the section's requests when it shows another season, else null (the page's own requests serve it).
import { useEffect, useState } from 'react';

export function useSectionSeason(division, season, seasons) {
  const [own, setOwn] = useState(null);
  useEffect(() => { setOwn(null); }, [division, season?.slug]);
  const other = own && own !== season?.slug ? own : null;
  return {
    slug: other ?? season?.slug,
    shown: other ? (seasons ?? []).find((s) => s.slug === other) ?? season : season,
    choose: setOwn,
    query: other ? `division=${encodeURIComponent(division)}&season=${encodeURIComponent(other)}` : null,
  };
}
