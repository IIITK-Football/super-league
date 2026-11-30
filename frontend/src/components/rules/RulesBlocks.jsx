import { AlertTriangle, Info, UserCheck } from 'lucide-react';

// The visitor presentation of rules blocks, shared by the public page, the dictator's preview and version history.
const card = 'sl-root rounded-card bg-surface-card p-5';
const heading = 'display mt-0 mb-4 border-b border-rule pb-3 text-card-title text-fg';
const prose = 'max-w-[70ch] text-base leading-relaxed text-fg-muted';
const TONES = {
  eligibility: { Icon: UserCheck, className: 'border-accent', icon: 'text-accent' },
  info: { Icon: Info, className: 'border-rule', icon: 'text-fg-muted' },
  warning: { Icon: AlertTriangle, className: 'border-danger', icon: 'text-danger' },
};

// "Label: text" items keep a bold label.
function Item({ text }) {
  const [label, ...rest] = String(text).split(':');
  return rest.length ? <><span className="font-bold text-fg">{label}:</span>{rest.join(':')}</> : text;
}

function Note({ tone, title, body }) {
  const { Icon, className, icon } = TONES[tone] || TONES.info;
  return <div role="note" className={`sl-root flex gap-4 rounded-card border bg-surface-card p-5 ${className}`}>
    <Icon size={22} aria-hidden="true" className={`mt-0.5 shrink-0 ${icon}`} />
    <div className={`space-y-1 ${prose}`}>
      {title && <h2 className="display m-0 text-card-title text-fg">{title}</h2>}
      <p className="m-0 whitespace-pre-line">{body}</p>
    </div>
  </div>;
}

function Block({ block }) {
  switch (block.type) {
    case 'section': return <section className={card}>
      <h2 className={heading}>{block.title}</h2>
      {block.body && <p className={`m-0 whitespace-pre-line ${prose}`}>{block.body}</p>}
      {block.items?.length > 0 && <ul className={`mt-3 mb-0 list-disc space-y-3 pl-5 ${prose}`}>
        {block.items.map((item, i) => <li key={i}><Item text={item} /></li>)}
      </ul>}
    </section>;
    case 'steps': return <section className={card}>
      {block.title && <h2 className={heading}>{block.title}</h2>}
      <ol className={`m-0 list-decimal space-y-3 pl-5 ${prose}`}>
        {(block.items || []).map((item, i) => <li key={i}><Item text={item} /></li>)}
      </ol>
    </section>;
    case 'table': return <section className={card}>
      {block.title && <h2 className={heading}>{block.title}</h2>}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-cell text-fg-muted">
          <thead><tr>{(block.columns || []).map((column, i) => <th key={i} scope="col" className="border-b border-rule px-3 py-2 text-label font-bold uppercase text-fg-secondary">{column}</th>)}</tr></thead>
          <tbody>{(block.rows || []).map((row, r) => <tr key={r} className="border-b border-row-line">{row.map((cell, c) => <td key={c} className="px-3 py-2">{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </section>;
    case 'callout':
    case 'notice': return <Note tone={block.tone} title={block.title} body={block.body} />;
    default: return null;
  }
}

export function RulesBlocks({ blocks }) {
  return <div className="grid gap-4">{blocks.filter((block) => !block.hidden).map((block) => <Block key={block.id} block={block} />)}</div>;
}
