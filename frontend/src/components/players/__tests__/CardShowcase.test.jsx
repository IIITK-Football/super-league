// @vitest-environment jsdom
// Group: frontend-components. The shared showcase for one large FUT card: foil on the card, the light behind it,
// the card leaning toward the hand, and no lean (only the card) when less motion is asked for.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CardShowcase from '../CardShowcase';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const player = { first_name: 'Ada', last_name: 'Striker', overall_rating: 86, attributes: {} };

function lessMotion(on) {
  vi.stubGlobal('matchMedia', (query) => ({ matches: on && query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }));
}

describe('CardShowcase', () => {
  it('draws the card with foil and the light behind it', () => {
    lessMotion(false);
    const { container } = render(<CardShowcase player={player} size={240} />);
    expect(screen.getByRole('figure', { name: 'FUT card: Ada Striker' })).toBeTruthy();
    expect(container.querySelector('[data-card-light]')).toBeTruthy();
    expect(container.querySelector('.mix-blend-color-dodge')).toBeTruthy();
  });

  it('can leave out the light where the surroundings already have one', () => {
    lessMotion(false);
    const { container } = render(<CardShowcase light={false} player={player} />);
    expect(container.querySelector('[data-card-light]')).toBeNull();
  });

  it('holds the card still when less motion is asked for', () => {
    lessMotion(true);
    const { container } = render(<CardShowcase player={player} />);
    expect(screen.getByRole('figure', { name: 'FUT card: Ada Striker' })).toBeTruthy();
    expect(container.querySelector('[style*="perspective"]')).toBeNull();
  });
});
