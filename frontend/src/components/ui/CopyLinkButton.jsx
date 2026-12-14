/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import { copyLink, shortLinkFor } from '../../lib/share';
import { Button } from './Button';

export function CopyLinkButton({ path }) {
  const [status, setStatus] = useState('idle');
  useEffect(() => {
    if (status !== 'copied') return undefined;
    const timeout = setTimeout(() => setStatus('idle'), 2000);
    return () => clearTimeout(timeout);
  }, [status]);

  const copy = async () => {
    setStatus('copying');
    try {
      await copyLink(shortLinkFor(path));
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <>
      <Button onClick={copy} loading={status === 'copying'}>
        {status === 'copied' ? <Check aria-hidden="true" className="size-4" /> : <Link2 aria-hidden="true" className="size-4" />}
        {status === 'copied' ? 'Link copied' : 'Copy link'}
      </Button>
      {status === 'failed' && <span role="alert" className="text-cell text-danger">The link could not be copied.</span>}
    </>
  );
}
