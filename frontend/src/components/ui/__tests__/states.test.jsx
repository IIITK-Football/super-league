// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '../states';

afterEach(() => { cleanup(); vi.useRealTimers(); });

it('reserves the skeleton boxes at once and draws them only after 300 ms', () => {
  vi.useFakeTimers();
  render(<Skeleton shape="table" />);
  const boxes = screen.getAllByTestId('skeleton-box');
  expect(boxes).toHaveLength(9);
  expect(boxes[0].className).toContain('invisible');
  act(() => vi.advanceTimersByTime(300));
  expect(screen.getAllByTestId('skeleton-box')[0].className).not.toContain('invisible');
});

it('says what is empty, and offers a retry only when there is one', () => {
  const retry = vi.fn();
  render(<><EmptyState body="No news yet." /><ErrorState thing="the table" onRetry={retry} /><ErrorState problem="You don't have scorer access to this match." /></>);
  expect(screen.getByText('No news yet.')).toBeTruthy();
  expect(screen.getByText("Couldn't load the table.")).toBeTruthy();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('says how old stale data is', () => {
  render(<StaleNote since="12s ago" />);
  expect(screen.getByRole('status').textContent).toContain('last updated 12s ago');
});
