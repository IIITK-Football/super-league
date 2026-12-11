// Test helper: choose an item from a drop-down Menu by the name of its button, the way a person does.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';

// A string matches from the start of the name; a RegExp is used as given.
const exact = (text) => (text instanceof RegExp ? text : new RegExp(`^${String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

export function pick(label, option) {
  fireEvent.click(screen.getByRole('button', { name: exact(label) }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: exact(option) }));
}

export const menuButton = (label) => screen.getByRole('button', { name: exact(label) });

// The same for a drop-down whose list is still loading: waits until the control is enabled and the item is there.
export async function pickLater(label, option) {
  await waitFor(() => expect(menuButton(label).disabled).toBe(false));
  fireEvent.click(menuButton(label));
  fireEvent.click(await screen.findByRole('menuitemradio', { name: exact(option) }));
}

// Answer the confirm card (the site's own, not the browser's) by the name of its button.
export async function answerConfirm(name) {
  const card = await screen.findByRole('alertdialog');
  fireEvent.click(within(card).getByRole('button', { name }));
}
