/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { pitchRows, slotName } from './formation';
import { cn } from '../../utils/cn';

const surname = (name) => {
  const parts = String(name || '').trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(' ') : parts[0] || '';
};

// The pitch: one row per line, attack at the top, every position a fixed-size cell so nothing shifts as names fill in.
// With `onPick` a position is a button (the captain's editor); without it a filled position can open its card.
export default function Pitch({ formation, slots, onPick, onOpen, color }) {
  const bySlot = new Map((slots ?? []).map((s) => [s.slot, s]));
  return (
    <div role="group" aria-label="Starting positions" style={color ? { '--team': color } : undefined}
      className="grid min-w-0 gap-3 rounded-card border border-rule bg-surface-card p-3 sm:p-5">
      {pitchRows(formation).map((row) => (
        <div key={row.name + row.slots[0]} role="group" aria-label={row.name}
          className="grid min-w-0 gap-2" style={{ gridTemplateColumns: `repeat(${row.slots.length}, minmax(0, 1fr))` }}>
          {row.slots.map((slot) => {
            const player = bySlot.get(slot);
            const label = `${slotName(formation, slot)}${player ? `: ${player.name}` : ': empty'}`;
            const inner = (
              <>
                <span className={cn('grid size-10 place-items-center rounded-full border text-name font-bold tabular-nums',
                  player ? 'border-accent bg-accent text-fg-on-accent' : 'border-dashed border-rule text-fg-secondary')}>
                  {player ? (player.jersey_number ?? '·') : '+'}
                </span>
                <span className="min-w-0 max-w-full break-words text-center text-note font-semibold leading-tight text-fg [overflow-wrap:anywhere]">
                  {player ? surname(player.name) : slot === 1 ? 'Goalkeeper' : 'Empty'}
                </span>
              </>
            );
            const cell = 'grid min-h-[76px] min-w-0 content-start justify-items-center gap-1 rounded-input px-1 py-2';
            return onPick || (onOpen && player)
              ? <button key={slot} type="button" aria-label={label} onClick={() => (onPick ? onPick(slot) : onOpen(player))}
                className={cn(cell, 'row-hover text-fg')}>{inner}</button>
              : <div key={slot} role="img" aria-label={label} className={cell}>{inner}</div>;
          })}
        </div>
      ))}
    </div>
  );
}
