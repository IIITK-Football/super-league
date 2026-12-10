import { expect, it } from 'vitest';
import { walkthroughSite } from '../../../scripts/ui-walkthrough/test-mode.mjs';

it('runs only against the local app or a staging Pages origin', () => {
  expect(walkthroughSite('local')).toBe('http://127.0.0.1:5173');
  expect(walkthroughSite('staging')).toBe('https://develop.super-league.pages.dev');
  expect(() => walkthroughSite('production')).toThrow();
  expect(() => walkthroughSite('staging', 'https://super-league.pages.dev')).toThrow();
  expect(() => walkthroughSite('staging', 'https://develop.super-league.pages.dev/example')).toThrow();
});
