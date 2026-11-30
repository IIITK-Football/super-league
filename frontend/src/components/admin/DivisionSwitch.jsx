import { useDivisions } from '../../hooks/useDivisions';
import { Skeleton } from '../ui/states';

// Pill switch between divisions for admin tools, built from the divisions table.
export function DivisionSwitch({ value, onChange }) {
  const { divisions, loading, error } = useDivisions();
  if (error) return <p role="alert" className="text-center text-sm text-danger">Could not load divisions: {error}</p>;
  if (loading) return <Skeleton shape="field" count={1} label="Loading divisions" />;
  if (!divisions.length) return <p className="text-center text-sm text-fg-secondary">No divisions yet.</p>;
  return (
    <div className="bg-surface-card p-1 rounded-full border border-rule flex flex-wrap justify-center" role="group" aria-label="Division">
      {divisions.map((d) => (
        <button key={d.id} type="button" onClick={() => onChange(d.slug)} aria-pressed={value === d.slug}
          className={`px-6 py-2 rounded-full text-xs display tracking-normal transition-all ${value === d.slug ? 'bg-accent text-fg-on-accent' : 'text-fg-secondary hover:text-fg'}`}>
          {d.name}
        </button>
      ))}
    </div>
  );
}
