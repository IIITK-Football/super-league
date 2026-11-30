// /design: the public, unlinked review page for the design system. Pick an identity option and a width.
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PillTabs } from '../../components/ui';
import { FONT_HREF, IDENTITIES } from '../../design/identities';
import { DivisionExample } from './DivisionExample';
import { Gallery } from './Gallery';
import { ScorerExample } from './ScorerExample';

const VIEWS = [{ key: 'parts', label: 'Parts' }, { key: 'division', label: 'Division page' }, { key: 'scorer', label: 'Scorer' }];
const WIDTHS = [{ key: 'full', label: 'This screen' }, { key: '390', label: 'Phone 390' }, { key: '768', label: 'Tablet 768' }, { key: '1024', label: 'Laptop 1024' }, { key: '1440', label: 'Desktop 1440' }];
const PAGES = { parts: Gallery, division: DivisionExample, scorer: ScorerExample };

function useDocumentSetup(identity) {
  useEffect(() => {
    const added = [['link', { rel: 'stylesheet', href: FONT_HREF }], ['meta', { name: 'robots', content: 'noindex' }]]
      .map(([tag, attributes]) => document.head.appendChild(Object.assign(document.createElement(tag), attributes)));
    return () => added.forEach((el) => el.remove());
  }, []);
  useEffect(() => {
    document.documentElement.dataset.identity = identity;
    return () => { delete document.documentElement.dataset.identity; };
  }, [identity]);
}

export function DesignFoundations() {
  const [params, setParams] = useSearchParams();
  const pick = (name, list, fallback) => (list.some((item) => item.key === params.get(name)) ? params.get(name) : fallback);
  const identity = pick('identity', IDENTITIES, 'a');
  const view = pick('view', VIEWS, 'parts');
  const width = pick('width', WIDTHS, 'full');
  const embed = params.get('embed') === '1';
  const set = (name, value) => setParams((p) => { const next = new URLSearchParams(p); next.set(name, value); return next; }, { replace: true });
  useDocumentSetup(identity);

  const Page = PAGES[view];
  const framed = new URLSearchParams({ ...Object.fromEntries(params), view, identity, embed: '1' });
  framed.delete('width');

  return (
    <div className="sl-root min-h-screen bg-surface-page">
      {!embed && (
        <div className="grid gap-3 border-b border-rule bg-surface-section px-gutter py-4">
          <h1 className="display m-0 text-base">Design review</h1>
          <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0">
            <legend className="sr-only">Identity option</legend>
            {IDENTITIES.map((option) => (
              <label key={option.key} className="flex min-h-target cursor-pointer items-center gap-2 rounded-pill border border-rule px-3 text-cell has-checked:border-accent has-checked:bg-surface-row-hover">
                <input type="radio" name="identity" checked={identity === option.key} onChange={() => set('identity', option.key)} className="accent-(--color-accent)" />
                <span><b>{option.name}</b> <span className="text-fg-secondary">{option.note}</span></span>
              </label>
            ))}
          </fieldset>
          <PillTabs tabs={VIEWS} value={view} onChange={(v) => set('view', v)} label="What to review" idPrefix="view" />
          <label className="flex items-center gap-3 text-label font-bold uppercase text-fg-secondary">Width
            <select value={width} onChange={(e) => set('width', e.target.value)} className="min-h-target rounded-input bg-surface-input px-3 text-cell normal-case text-fg">
              {WIDTHS.map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}
            </select>
          </label>
        </div>
      )}
      <main id={embed ? undefined : `view-panel-${view}`} role={embed ? undefined : 'tabpanel'} aria-labelledby={embed ? undefined : `view-tab-${view}`}>
        {!embed && width !== 'full'
          ? <div className="overflow-x-auto p-4"><iframe title={`Preview at ${width} pixels wide`} src={`/design?${framed}`} style={{ width: Number(width), height: '85vh' }} className="mx-auto block border border-rule" /></div>
          : <Page />}
      </main>
    </div>
  );
}
