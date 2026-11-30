import { cn } from '../utils/cn';

export function FormGuide({ form = [] }) {
  return (
    <div className="flex items-center gap-1.5">
      {form.map((result, i) => {
        let baseClass = "w-6 h-6 flex items-center justify-center rounded-full text-xs font-bold font-mono transition-transform hover:scale-110";
        if (result === 'W') baseClass = cn(baseClass, "bg-accent text-fg-on-accent");
        else if (result === 'D') baseClass = cn(baseClass, "bg-transparent border border-white text-fg");
        else if (result === 'L') baseClass = cn(baseClass, "bg-surface-card text-fg-secondary");
        return (
          <div key={`${result}-${i}`} className={baseClass}>
            {result}
          </div>
        );
      })}
    </div>
  );
}
