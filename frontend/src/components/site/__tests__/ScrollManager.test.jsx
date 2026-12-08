// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Group: frontend-components. Where a page opens: forward to another page starts at its top with focus on its title;
// Back returns to where the visitor was; a link to a part of a page, and the first page of a visit, are left alone.
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollManager } from '../ScrollManager';

let y = 0;
beforeEach(() => {
  y = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  vi.stubGlobal('scrollTo', vi.fn((_, top) => { y = top; }));
  vi.stubGlobal('requestAnimationFrame', (fn) => { fn(); return 1; });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

let go;
function Page({ title }) {
  go = useNavigate();
  return <main><h1>{title}</h1></main>;
}
const open = () => render(
  <MemoryRouter initialEntries={['/a']}>
    <ScrollManager />
    <Routes><Route path="/a" element={<Page title="Table" />} /><Route path="/b" element={<Page title="Fixtures" />} /></Routes>
  </MemoryRouter>,
);
const scrollTo = (top) => { y = top; window.dispatchEvent(new Event('scroll')); };

describe('where a page opens', () => {
  it('leaves the first page alone, opens the next at its top with focus on its title, and Back returns', () => {
    open();
    expect(window.scrollTo).not.toHaveBeenCalled();
    scrollTo(900);
    act(() => go('/b'));
    expect(y).toBe(0);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Fixtures' }));
    scrollTo(300);
    act(() => go(-1));
    expect(y).toBe(900);
    act(() => go(1));
    expect(y).toBe(300);
  });

  it('leaves a link to a part of a page to that part', () => {
    open();
    scrollTo(500);
    act(() => go('/b#results'));
    expect(y).toBe(500);
  });
});
