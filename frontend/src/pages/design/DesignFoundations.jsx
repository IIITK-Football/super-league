// /design: the public, unlinked review page for the design system.
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PillTabs } from '../../components/ui';
import { DivisionExample } from './DivisionExample';
import { Gallery } from './Gallery';
import { ScorerExample } from './ScorerExample';

const VIEWS = [{ key: 'division', label: 'Division page' }, { key: 'parts', label: 'Parts' }, { key: 'scorer', label: 'Scorer' }];
const WIDTHS = [{ key: 'full', label: 'This screen' }, { key: '390', label: 'Phone 390' }, { key: '768', label: 'Tablet 768' }, { key: '1024', label: 'Laptop 1024' }, { key: '1440', label: 'Desktop 1440' }];
const PAGES = { parts: Gallery, division: DivisionExample, scorer: ScorerExample };

// While this page is open: kept out of search results, drawn edge to edge on phones (under a notch and behind the
// browser's bars), with black browser chrome.
function usePageMeta() {
  useEffect(() => {
    const add = (name, content) => document.head.appendChild(Object.assign(document.createElement('meta'), { name, content }));
    const added = [add('robots', 'noindex'), add('theme-color', '#000000')];
    const viewport = document.querySelector('meta[name="viewport"]');
    const before = viewport?.content;
    if (viewport) viewport.content = `${before}, viewport-fit=cover`;
    return () => {
      added.forEach((meta) => meta.remove());
      if (viewport) viewport.content = before;
    };
  }, []);
}

export function DesignFoundations() {
  const [params, setParams] = useSearchParams();
  const pick = (name, list) => (list.some((item) => item.key === params.get(name)) ? params.get(name) : list[0].key);
  const view = pick('view', VIEWS);
  const width = pick('width', WIDTHS);
  const embed = params.get('embed') === '1';
  const set = (name, value) => setParams((p) => { const next = new URLSearchParams(p); next.set(name, value); return next; }, { replace: true });
  usePageMeta();

  const Page = PAGES[view];
  const framed = new URLSearchParams({ ...Object.fromEntries(params), view, embed: '1' });
  framed.delete('width');

  const controls = !embed && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 border-b border-rule bg-surface-card px-gutter py-4">
          <h1 className="display m-0 text-base">Design review</h1>
          <PillTabs tabs={VIEWS} value={view} onChange={(v) => set('view', v)} label="What to review" idPrefix="view" />
          <label className="flex items-center gap-3 text-label font-bold uppercase text-fg-secondary">Width
            <select value={width} onChange={(e) => set('width', e.target.value)} className="min-h-target rounded-input bg-surface-input px-3 text-cell normal-case text-fg">
              {WIDTHS.map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}
            </select>
          </label>
        </div>
  );

  return (
    <div className="sl-root min-h-screen bg-surface-page">
      {/* The division page opens on its full-screen video, so there the review controls follow it. */}
      {view !== 'division' && controls}
      <main id={embed ? undefined : `view-panel-${view}`} role={embed ? undefined : 'tabpanel'} aria-labelledby={embed ? undefined : `view-tab-${view}`}>
        {!embed && width !== 'full'
          ? <div className="overflow-x-auto p-4"><iframe title={`Preview at ${width} pixels wide`} src={`/design?${framed}`} style={{ width: Number(width), height: '85vh' }} className="mx-auto block border border-rule" /></div>
          : <Page />}
      </main>
      {view === 'division' && controls}
    </div>
  );
}
