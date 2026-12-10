// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Group: frontend-components. The drop-down menu: the control opens out into the list in place (no dialog), a choice calls
// onChange, Escape and a tap outside choose nothing, the keys move and type-ahead jumps, and a single choice is plain
// text. The stale loader keeps the last data while the next loads.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Menu } from '../Menu';
import { useStaleWhileLoading } from '../useStaleWhileLoading';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const OPTIONS = [
  { value: 'a', label: 'Harbor League' },
  { value: 'b', label: 'Ridge Cup' },
  { value: 'c', label: 'Summit Trophy', note: 'Hidden' },
  { value: 'd', label: 'Riverside' },
];

describe('the menu', () => {
  it('opens in place with a tick on the chosen item, and a choice calls onChange', () => {
    const chose = vi.fn();
    render(<Menu label="Division" options={OPTIONS} value="b" onChange={chose} />);
    const control = screen.getByRole('button', { name: 'Division: Ridge Cup' });
    expect(control.getAttribute('aria-haspopup')).toBe('menu');
    expect(control.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(control);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(control.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu', { name: 'Division' })).toBeTruthy();
    // One surface: while open the list is the control, so the control itself steps aside.
    expect(control.className).toMatch(/\binvisible\b/);
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false']);
    expect(document.activeElement).toBe(items[1]);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Summit Trophy/ }));
    expect(chose).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(control);
    expect(control.className).not.toMatch(/\binvisible\b/);
  });

  it('chooses nothing on Escape, Tab or a tap outside', () => {
    const chose = vi.fn();
    render(<Menu label="Season" options={OPTIONS} value="a" onChange={chose} />);
    const control = screen.getByRole('button');
    for (const close of [
      () => fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }),
      () => fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' }),
      () => fireEvent.pointerDown(screen.getByTestId('menu-backdrop')),
    ]) {
      fireEvent.click(control);
      close();
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(control);
    }
    expect(chose).not.toHaveBeenCalled();
  });

  it('moves with the arrow keys, Home and End, and chooses with Enter and Space', () => {
    const chose = vi.fn();
    render(<Menu label="Season" options={OPTIONS} value="a" onChange={chose} />);
    fireEvent.keyDown(screen.getByRole('button'), { key: 'ArrowDown' });
    const menu = screen.getByRole('menu');
    const items = screen.getAllByRole('menuitemradio');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[3]);
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: 'End' });
    fireEvent.keyDown(menu, { key: 'Enter' });
    expect(chose).toHaveBeenLastCalledWith('d');
    fireEvent.click(screen.getByRole('button'));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: ' ' });
    expect(chose).toHaveBeenLastCalledWith('b');
  });

  it('jumps to the item typed, and the same letter again moves to the next match', () => {
    render(<Menu label="Division" options={OPTIONS} value="a" onChange={() => {}} />);
    fireEvent.click(screen.getByRole('button'));
    const menu = screen.getByRole('menu');
    const items = screen.getAllByRole('menuitemradio');
    fireEvent.keyDown(menu, { key: 'r' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: 'r' });
    expect(document.activeElement).toBe(items[3]);
    fireEvent.keyDown(menu, { key: 'u' }); // "rru" spells nothing: focus stays
    expect(document.activeElement).toBe(items[3]);
  });

  it('fits the visual viewport and scrolls a long list to align the choice', () => {
    const viewport = Object.assign(new EventTarget(), { width: 240, height: 300, offsetLeft: 15, offsetTop: 30 });
    vi.stubGlobal('visualViewport', viewport);
    const options = Array.from({ length: 20 }, (_, i) => ({ label: `Season ${i}`, value: i }));
    render(<Menu label="Season" options={options} value={12} onChange={() => {}} />);
    const control = screen.getByRole('button');
    control.getBoundingClientRect = () => ({ left: 232, top: 110, width: 130, height: 44 });
    fireEvent.keyDown(control, { key: 'ArrowDown' });
    const list = screen.getByRole('menu').parentElement;
    expect(list.style.left).toBe('73px');
    expect(list.style.top).toBe('38px');
    expect(list.style.maxWidth).toBe('224px');
    expect(list.style.maxHeight).toBe('284px');
    expect(list.scrollTop).toBe(487);
    expect(document.activeElement.textContent).toBe('Season 12');

    act(() => {
      viewport.height = 200;
      viewport.offsetTop = 125;
      viewport.dispatchEvent(new Event('resize'));
    });
    expect(list.style.top).toBe('133px');
    expect(list.style.maxHeight).toBe('184px');
    expect(list.scrollTop).toBe(582);
  });

  it('is plain text with a single choice', () => {
    render(<Menu label="Division" options={OPTIONS.slice(0, 1)} value="a" onChange={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Division: Harbor League').textContent).toBe('Harbor League');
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
