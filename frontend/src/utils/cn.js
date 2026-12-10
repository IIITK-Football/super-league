import { clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The design system's type sizes (design/tokens.css). Without them `text-score text-accent` reads as two colours and
// the size is dropped.
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ['h1', 'h1-lg', 'giant', 'livescore', 'stat', 'prompt', 'score', 'card-title', 'name', 'cell', 'pill', 'label', 'note'] } },
});

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
