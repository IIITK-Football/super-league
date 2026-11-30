/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// /design: the public, unlinked review page for the design system. Pick colour, type, shape and a width.
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PillTabs } from '../../components/ui';
import { FONTS, FONT_HREF, PALETTES, SHAPES } from '../../design/options';
import { DivisionExample } from './DivisionExample';
import { Gallery } from './Gallery';
import { ScorerExample } from './ScorerExample';

const VIEWS = [{ key: 'parts', label: 'Parts' }, { key: 'division', label: 'Division page' }, { key: 'scorer', label: 'Scorer' }];
const WIDTHS = [{ key: 'full', label: 'This screen' }, { key: '390', label: 'Phone 390' }, { key: '768', label: 'Tablet 768' }, { key: '1024', label: 'Laptop 1024' }, { key: '1440', label: 'Desktop 1440' }];
const PAGES = { parts: Gallery, division: DivisionExample, scorer: ScorerExample };

function useDocumentSetup(palette, font, shape) {
  useEffect(() => {
    const added = [['link', { rel: 'stylesheet', href: FONT_HREF }], ['meta', { name: 'robots', content: 'noindex' }]]
      .map(([tag, attributes]) => document.head.appendChild(Object.assign(document.createElement(tag), attributes)));
    return () => added.forEach((el) => el.remove());
  }, []);
  useEffect(() => {
    Object.assign(document.documentElement.dataset, { palette, font, shape });
    return () => { for (const key of ['palette', 'font', 'shape']) delete document.documentElement.dataset[key]; };
  }, [palette, font, shape]);
}

const choice = 'relative flex min-h-target shrink-0 cursor-pointer items-center gap-2 rounded-pill border border-rule px-3 text-cell has-checked:border-accent-text has-checked:bg-surface-row-hover has-focus-visible:outline-2 has-focus-visible:outline-accent-text';

// One switch: radios drawn as chips, in a row that scrolls sideways on a phone.
function Choices({ legend, name, options, value, onChange, swatches }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-0 p-0">
      <legend className="sr-only">{legend}</legend>
      <span aria-hidden="true" className="w-14 shrink-0 text-label font-bold uppercase text-fg-secondary">{legend}</span>
      {options.map((option) => (
        <label key={option.key} className={choice}>
          <input type="radio" name={name} checked={value === option.key} onChange={() => onChange(option.key)} className="sr-only" />
          {swatches && (
            // Each swatch reads the ramps of its own palette, so it shows that palette whatever is selected.
            <span aria-hidden="true" className="flex overflow-hidden rounded-full">
              {['grey-800', 'primary-500', 'highlight-500', 'warning-300'].map((tone) => <span key={tone} className="h-4 w-2.5" style={{ background: `var(--swatch-${option.key}-${tone})` }} />)}
            </span>
          )}
          {option.name}
        </label>
      ))}
    </fieldset>
  );
}

export function DesignFoundations() {
  const [params, setParams] = useSearchParams();
  const pick = (name, list) => (list.some((item) => item.key === params.get(name)) ? params.get(name) : list[0].key);
  const palette = pick('palette', PALETTES);
  const font = pick('font', FONTS);
  const shape = pick('shape', SHAPES);
  const view = pick('view', VIEWS);
  const width = pick('width', WIDTHS);
  const embed = params.get('embed') === '1';
  const set = (name, value) => setParams((p) => { const next = new URLSearchParams(p); next.set(name, value); return next; }, { replace: true });
  useDocumentSetup(palette, font, shape);

  const Page = PAGES[view];
  const framed = new URLSearchParams({ ...Object.fromEntries(params), view, palette, font, shape, embed: '1' });
  framed.delete('width');

  return (
    <div className="sl-root min-h-screen bg-surface-page">
      {!embed && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 border-b border-rule bg-surface-section px-gutter py-4">
          <h1 className="display m-0 text-base">Design review</h1>
          <Choices legend="Colour" name="palette" options={PALETTES} value={palette} onChange={(v) => set('palette', v)} swatches />
          <Choices legend="Font" name="font" options={FONTS} value={font} onChange={(v) => set('font', v)} />
          <Choices legend="Shape" name="shape" options={SHAPES} value={shape} onChange={(v) => set('shape', v)} />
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
