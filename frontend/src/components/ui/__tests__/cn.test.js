import { expect, it } from 'vitest';
import { cn } from '../../../utils/cn';

it('keeps a design size beside a colour, and still lets a later size or colour win', () => {
  expect(cn('text-score text-accent')).toBe('text-score text-accent');
  expect(cn('text-pill laptop:text-base', 'text-fg-secondary')).toBe('text-pill laptop:text-base text-fg-secondary');
  expect(cn('text-score', 'text-pill')).toBe('text-pill');
  expect(cn('text-fg', 'text-accent')).toBe('text-accent');
});
