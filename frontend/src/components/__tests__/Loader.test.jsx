// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Loader } from '../Loader';

afterEach(cleanup);

it('draws empty boxes with a spoken name and no visible words or spinner', () => {
  const view = render(<Loader text="Loading rules" />);
  expect(screen.getByRole('status', { name: 'Loading rules' })).toBeTruthy();
  expect(view.container.textContent).toBe('');
  expect(view.container.querySelector('svg')).toBeNull();
  view.rerender(<Loader text="" fullScreen />);
  expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  expect(view.container.textContent).toBe('');
});
