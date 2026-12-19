/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// /design?view=share: the fixture share poster (Floodlight, picked by the owner), every variant drawn live by the same
// code the dashboards use (drawPoster), with fictional clubs and generated portrait examples.
import { useEffect, useRef, useState } from 'react';
import { SectionHead } from '../../components/ui';
import { loadPack, paintPoster } from '../../lib/poster/drawPoster';
import { posterSlots } from '../../lib/poster/posterSlots';

const DIRECTIONS = ['floodlight'];
const SAMPLE_ASSETS = '/share-templates/samples';
const SAMPLE = {
  id: 'sample', date: '2026-12-22T09:30:00Z', venue: 'Main turf',
  home: { name: 'Summit FC', logo_url: `${SAMPLE_ASSETS}/matchday-home-crest.webp` },
  away: { name: 'Harbor Athletic', logo_url: `${SAMPLE_ASSETS}/matchday-away-crest.webp` },
  division: { name: 'Inter Division' }, season: { name: '2026' },
};
const ROSTERS = {
  home: [{ id: 'h', image: `${SAMPLE_ASSETS}/matchday-home.webp` }],
  away: [{ id: 'a', image: `${SAMPLE_ASSETS}/matchday-away.webp` }],
};

const RESULT = { ...SAMPLE, status: 'completed', home_score: 3, away_score: 1 };
const PAGE = { layout: 'page', kicker: 'Ridge Cup', title: 'Fixtures and results', footer: '2026' };

function Poster({ pack, layout, label, match = SAMPLE, slots }) {
  const canvas = useRef(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    let live = true;
    paintPoster(pack, slots ?? posterSlots(match, layout === 'players' ? ROSTERS : {}), canvas.current)
      .catch((error) => { if (live) setFailed(error.message); });
    return () => { live = false; };
  }, [pack, layout, match, slots]);
  return (
    <figure className="m-0 grid gap-2">
      <canvas ref={canvas} width="2400" height="1260" role="img" aria-label={label}
        className="aspect-[1200/630] h-auto w-full rounded-card bg-surface-card" />
      <figcaption className="text-note text-fg-secondary">{failed ? `Not drawn: ${failed}` : label}</figcaption>
    </figure>
  );
}

// Floodlight's other variants: the result, a page cover, and the logos-only design.
function Variants({ pack }) {
  return (
    <div className="grid gap-4 laptop:grid-cols-2">
      <Poster pack={pack} layout="players" match={RESULT} label="Floodlight: the result at full time" />
      <Poster pack={pack} layout="page" slots={PAGE} label="Floodlight: a page cover" />
    </div>
  );
}

function Direction({ name }) {
  const [pack, setPack] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { loadPack(`/share-templates/${name}/`, { plate: 'matchday' }).then(setPack, (e) => setError(e.message)); }, [name]);
  if (error) return <p role="alert" className="m-0 text-danger">{error}</p>;
  if (!pack) return null;
  return (
    <section className="grid gap-4" aria-labelledby={`direction-${name}`}>
      <div className="grid gap-1">
        <h2 id={`direction-${name}`} className="display-italic m-0 text-card-title">{pack.template.label}</h2>
        <p className="m-0 max-w-[65ch] text-fg-secondary">{pack.template.notes}</p>
      </div>
      <div className="grid gap-4 laptop:grid-cols-2">
        <Poster pack={pack} layout="players" label={`${pack.template.label}: a player from each team`} />
        <Poster pack={pack} layout="logos" label={`${pack.template.label}: logos only, before the rosters have portraits`} />
      </div>
      {name === 'floodlight' && <Variants pack={pack} />}
    </section>
  );
}

export function ShareTemplates() {
  return (
    <div className="mx-auto grid w-full max-w-content gap-12 px-gutter py-8 sm:px-gutter-md laptop:px-gutter-lg">
      <div className="grid gap-3">
        <SectionHead title="Share template" />
        <p className="m-0 max-w-[65ch] text-fg-secondary">
          The poster a shared fixture link shows in WhatsApp, drawn once per fixture and again at full time, with oversized club crests behind player portraits. Sample clubs and players.
        </p>
      </div>
      {DIRECTIONS.map((name) => <Direction key={name} name={name} />)}
    </div>
  );
}
