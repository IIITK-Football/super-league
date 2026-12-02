import { useEffect } from 'react';
import { useDivisions } from '../../hooks/useDivisions';
import { Skeleton } from '../ui/states';

// Pill switch between divisions for admin tools, built from the divisions table.
export function DivisionSwitch({ value, onChange }) {
  const { divisions, loading, error } = useDivisions();
  // With nothing selected yet, the first division is selected.
  useEffect(() => {
    if (!value && divisions.length) onChange(divisions[0].slug);
  }, [value, divisions, onChange]);
  if (error) return <p role="alert" className="text-center text-sm text-danger">Could not load divisions: {error}</p>;
  if (loading) return <Skeleton shape="field" count={1} label="Loading divisions" />;
  if (!divisions.length) return <p className="text-center text-sm text-fg-secondary">No divisions yet.</p>;
  return (
    <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Division">
      {divisions.map((d) => (
        <button key={d.id} type="button" onClick={() => onChange(d.slug)} aria-pressed={value === d.slug}
          className={`display min-h-target rounded-pill border px-4 text-pill ${value === d.slug ? 'border-accent bg-accent text-fg-on-accent' : 'border-rule text-fg-secondary hover:text-fg'}`}>
          {d.name}
        </button>
      ))}
    </div>
  );
}
