/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { Crest } from '../ui';
import { hasCelebrated, markCelebrated } from './once';

const SPARKS = Array.from({ length: 18 }, (_, i) => i);

// The season's winner. The banner is always there once the season is decided; the trophy rises and the sparks scatter
// only the first time this viewer sees it, and not at all with reduced motion.
export function Champion({ id, name, logoUrl, title = 'Champions' }) {
  const key = `champion:${id}`;
  const [first] = useState(() => !hasCelebrated(key));
  useEffect(() => { markCelebrated(key); }, [key]);
  return (
    <section aria-label={`${title}: ${name}`} className="stage relative mb-5 grid justify-items-center gap-3 overflow-hidden rounded-card px-4 py-8 text-center">
      {first && SPARKS.map((i) => (
        <i key={i} data-testid="spark" aria-hidden="true" className="absolute top-0 h-3 w-1.5 rounded-full bg-accent opacity-0 motion-safe:animate-spark"
          style={{ left: `${(i * 37 + 4) % 96}%`, animationDelay: `${(i % 6) * 140}ms` }} />
      ))}
      <Trophy aria-hidden="true" className={`size-14 text-accent ${first ? 'motion-safe:animate-trophy' : ''}`} />
      <p className="m-0 text-label font-bold uppercase text-accent">{title}</p>
      <Crest name={name} logoUrl={logoUrl} size={72} />
      <p className="display-italic m-0 text-h1">{name}</p>
    </section>
  );
}
