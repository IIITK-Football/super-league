/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { fetchApi } from '../../hooks/useApi';
import { shortLinkFor } from '../../lib/share';
import { Button } from '../ui';

// Shares the short link of this match (or, without one, of the division's share link, which opens the live or upcoming
// match) with the message the dictator wrote. The preview of the link comes from the same resolver as its page. On a phone it opens the system share
// sheet; elsewhere it copies the message and link and says so for two seconds.
export default function ShareMatch({ division, season, match }) {
  const [state, setState] = useState({ copied: false, failed: false });
  const share = async () => {
    const url = await shortLinkFor(match ? `/matches/${match}` : `/go/${division}/${season}`);
    let message = '';
    try {
      message = (await fetchApi(`/share/target?${new URLSearchParams({ division, season })}`)).data?.message ?? '';
    } catch { /* the link alone is still worth sharing */ }
    if (navigator.share) {
      try { await navigator.share({ ...(message ? { text: message } : {}), url }); } catch { /* the visitor closed the sheet */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(message ? `${message} ${url}` : url);
      setState({ copied: true, failed: false });
      setTimeout(() => setState((s) => ({ ...s, copied: false })), 2000);
    } catch { setState({ copied: false, failed: true }); }
  };
  return (
    <>
      <Button onClick={share}>
        {state.copied ? <Check aria-hidden="true" className="size-4" /> : <Share2 aria-hidden="true" className="size-4" />}
        {state.copied ? 'Link copied' : 'Share'}
      </Button>
      {state.failed && <span role="alert" className="text-cell text-danger">The link could not be copied.</span>}
    </>
  );
}
