import { Loader2 } from 'lucide-react';

export function Loader({ text = 'Loading...', fullScreen = false, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center ${fullScreen ? 'min-h-[60vh]' : 'p-8 w-full h-full'} ${className}`}>
      <Loader2 className="w-8 h-8 md:w-12 md:h-12 mb-4 animate-spin text-fg-secondary" />
      {text && (
        <span className="display tracking-normal motion-safe:animate-pulse text-xs sm:text-sm text-fg-secondary">
          {text}
        </span>
      )}
    </div>
  );
}
