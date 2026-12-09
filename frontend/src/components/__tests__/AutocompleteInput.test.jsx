// @vitest-environment jsdom
// Group: frontend-components. The World Cup archive's player search is drawn with the design system's utilities (no
// stylesheet of its own): it waits for two letters, lists matches under the field, and chooses one.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AutocompleteInput } from '../AutocompleteInput';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('AutocompleteInput', () => {
  it('lists the players found and reports the chosen one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ success: true, data: [{ id: 'p1', name: 'Ada Striker', position: 'ST', country: 'Brazil' }] }) })));
    const onSelect = vi.fn();
    render(<AutocompleteInput placeholder="Player" onSelect={onSelect} />);
    fireEvent.change(screen.getByPlaceholderText('Player'), { target: { value: 'ad' } });
    fireEvent.click(await screen.findByText('Ada Striker', {}, { timeout: 3000 }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }));
    await waitFor(() => expect(screen.queryByText('Brazil')).toBeNull());
  });

  it('says when nobody matches', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ success: true, data: [] }) })));
    render(<AutocompleteInput placeholder="Player" />);
    fireEvent.change(screen.getByPlaceholderText('Player'), { target: { value: 'zz' } });
    expect(await screen.findByText('No players found', {}, { timeout: 3000 })).toBeTruthy();
  });
});
