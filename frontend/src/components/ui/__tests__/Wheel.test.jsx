// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Group: frontend-components. The picker wheel: at rest one value with its neighbours faded around it; a tap opens the
// drum in place (no dialog), a row or Enter chooses, Escape keeps the old value, the arrow keys on the closed control step
// to the neighbour, and a single choice is plain text. The stale loader keeps the last data while the next loads.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Wheel } from '../Wheel';
import { useStaleWhileLoading } from '../useStaleWhileLoading';

afterEach(cleanup);
const OPTIONS = [{ value: 'a', label: 'Harbor League' }, { value: 'b', label: 'Ridge Cup' }, { value: 'c', label: 'Freshers', note: 'Hidden' }];

describe('the wheel', () => {
  it('shows the value with its neighbours, and chooses in place', () => {
    const chose = vi.fn();
    render(<Wheel label="Division" options={OPTIONS} value="b" onChange={chose} />);
    const control = screen.getByRole('button', { name: 'Division: Ridge Cup' });
    expect(control.textContent).toBe('Harbor LeagueRidge CupFreshers'); // the faded neighbours say there are more
    fireEvent.click(control);
    expect(screen.queryByRole('dialog')).toBeNull();
    const drum = screen.getByRole('listbox', { name: 'Division' });
    expect(drum.getAttribute('aria-activedescendant')).toMatch(/-1$/);
    fireEvent.click(screen.getByRole('option', { name: /Freshers/ }));
    expect(chose).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('turns with the keys, chooses with Enter and keeps the old value on Escape', () => {
    const chose = vi.fn();
    render(<Wheel label="Season" options={OPTIONS} value="a" onChange={chose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Season: Harbor League' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(chose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Season: Harbor League' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'End' });
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Enter' });
    expect(chose).toHaveBeenLastCalledWith('c');
  });

  it('steps to a neighbour from the closed control, and a single choice is plain text', () => {
    const chose = vi.fn();
    const { rerender } = render(<Wheel label="Division" options={OPTIONS} value="b" onChange={chose} />);
    fireEvent.keyDown(screen.getByRole('button'), { key: 'ArrowUp' });
    expect(chose).toHaveBeenLastCalledWith('a');
    rerender(<Wheel label="Division" options={OPTIONS.slice(0, 1)} value="a" onChange={chose} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Division: Harbor League').textContent).toBe('Harbor League');
  });

  it('a tap outside the open drum keeps the row it was turned to', () => {
    const chose = vi.fn();
    render(<Wheel label="Division" options={OPTIONS} value="a" onChange={chose} />);
    fireEvent.click(screen.getByRole('button'));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    fireEvent.pointerDown(screen.getByRole('listbox').closest('.fixed'));
    expect(chose).toHaveBeenCalledWith('b');
  });
});

describe('stale while loading', () => {
  it('keeps the last data, marked as refreshing, until the next arrives', async () => {
    let release;
    const { result, rerender } = renderHook(({ id }) => useStaleWhileLoading(() => (id === 1 ? Promise.resolve('one') : new Promise((r) => { release = () => r('two'); })), [id]), { initialProps: { id: 1 } });
    await waitFor(() => expect(result.current.data).toBe('one'));
    expect(result.current.refreshing).toBe(false);
    rerender({ id: 2 });
    await waitFor(() => expect(result.current.refreshing).toBe(true));
    expect(result.current.data).toBe('one');
    await act(async () => release());
    expect(result.current.data).toBe('two');
    expect(result.current.refreshing).toBe(false);
  });
});
