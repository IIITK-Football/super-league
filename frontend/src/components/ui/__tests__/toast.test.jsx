// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from '../Toast';

function Actions() {
  const toast = useToast();
  return <>
    <button onClick={() => toast('Saved.')}>Save</button>
    <button onClick={() => toast('Archived.')}>Archive</button>
  </>;
}

function setup() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  render(<ToastProvider><Actions /></ToastProvider>);
  return {
    status: screen.getByRole('status'),
    click: (name) => fireEvent.click(screen.getByRole('button', { name })),
    tick: (ms) => act(() => vi.advanceTimersByTime(ms)),
    hide: (value) => {
      hidden.mockReturnValue(value);
      fireEvent(document, new Event('visibilitychange'));
    },
  };
}

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it('replaces the visible toast and gives the new message four seconds', () => {
  const { status, click, tick } = setup();
  expect(status.textContent).toBe('');
  click('Save');
  tick(3000);
  click('Archive');
  tick(3999);
  expect(status.textContent).toBe('Archived.');
  tick(1);
  expect(status.textContent).toBe('');
});

it('resumes the remaining time when the tab becomes visible again', () => {
  const { status, click, tick, hide } = setup();
  click('Save');
  tick(1500);
  hide(true);
  tick(6000);
  expect(status.textContent).toBe('Saved.');
  hide(false);
  tick(2499);
  expect(status.textContent).toBe('Saved.');
  tick(1);
  expect(status.textContent).toBe('');
});
