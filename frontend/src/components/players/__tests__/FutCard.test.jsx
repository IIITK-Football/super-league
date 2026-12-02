// @vitest-environment jsdom
// Group: frontend-components. The shared FUT card (Clubs player page and the dictator forms): portrait or a shield,
// rating and the six canonical stats (older flat values convert), the one play style's catalog icon, optional season
// position, optional details (foot and play style), an unsaved picture labelled as such, and dashes instead of
// invented numbers.
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FutCard from '../FutCard';
import { shortPosition } from '../../../lib/playerCard';

afterEach(() => { cleanup(); vi.unstubAllEnvs(); });
const card = (name) => screen.getByRole('figure', { name: `FUT card: ${name}` });

describe('FutCard', () => {
  it('shows the identity card with canonical stats, play style icon and season position', () => {
    vi.stubEnv('VITE_MEDIA_BASE_PLAYSTYLES', 'https://icons.example.test');
    render(<FutCard position="ST" player={{ first_name: 'Ada', last_name: 'Striker', overall_rating: 86, image_url: 'https://x/p.png',
      attributes: { stats: { Pace: { total: 81 } }, shooting: 64, playStyle: 'Power Shot' } }} />);
    const c = card('Ada Striker');
    expect(within(c).getByRole('img', { name: 'Ada Striker portrait' }).getAttribute('src')).toBe('https://x/p.png');
    expect(within(c).getByTestId('card-rating').textContent).toBe('86');
    expect(c.textContent).toMatch(/ST/);
    expect(c.textContent).toMatch(/PAC81/);
    expect(c.textContent).toMatch(/SHO64/); // an older flat value, converted
    expect(c.textContent).toMatch(/PAS—/);
    expect(within(c).getByRole('img', { name: 'Power Shot' }).getAttribute('src')).toMatch(/powershot\.png$/); // from the catalog
  });

  it('shows the card without an icon, not a broken image, when no icon base is configured', () => {
    vi.stubEnv('VITE_MEDIA_BASE_PLAYSTYLES', '');
    render(<FutCard details player={{ first_name: 'Ada', last_name: 'Striker', overall_rating: 86, attributes: { playStyle: 'Power Shot' } }} />);
    const c = card('Ada Striker');
    expect(within(c).queryByRole('img', { name: 'Power Shot' })).toBeNull();
    expect(c.textContent).toMatch(/Play style: Power Shot/);
  });

  it('shows dashes and no position for an empty draft, and the details caption on request', () => {
    render(<FutCard details player={{ first_name: '', last_name: '', overall_rating: '', attributes: {} }} />);
    const c = card('Unnamed player');
    expect(within(c).getByTestId('card-rating').textContent).toBe('—');
    expect(c.textContent).not.toMatch(/RES/);
    expect(c.textContent).toMatch(/Preferred foot: not set/);
    expect(c.textContent).toMatch(/Play style: not set/);
  });

  it('labels a picture that is not saved, and one that failed', () => {
    const player = { first_name: 'Ada', image_url: 'https://x/old.png', attributes: {} };
    const { rerender } = render(<FutCard player={player} portrait={{ url: 'blob:new', status: 'local' }} />);
    expect(within(card('Ada')).getByRole('img', { name: 'Ada portrait' }).getAttribute('src')).toBe('blob:new');
    expect(card('Ada').textContent).toMatch(/not saved yet/);
    rerender(<FutCard player={player} portrait={{ url: 'blob:new', status: 'failed' }} />);
    expect(card('Ada').textContent).toMatch(/did not save/);
  });

  it('scales the whole card to the asked width', () => {
    render(<FutCard size={130} player={{ first_name: 'Ada', attributes: {} }} />);
    const frame = card('Ada').querySelector('div[style*="width"]');
    expect(frame.style.width).toBe('130px');
    expect(frame.style.height).toBe('190px');
    expect(frame.firstElementChild.style.transform).toBe('scale(0.5)');
  });

  it('shows the short form of a written position and the club crest under the stats', () => {
    render(<FutCard position="Goalkeeper" club={{ name: 'Red Wolves', logoUrl: '/w.png' }} player={{ first_name: 'Ada', attributes: {} }} />);
    expect(card('Ada').textContent).toContain('GK');
    expect(card('Ada').textContent).not.toMatch(/Goalkeeper/i);
    expect(within(card('Ada')).getByTestId('card-club').getAttribute('title')).toBe('Red Wolves');
    expect(['Defender', 'midfielders', 'Forward', 'CB', 'Unassigned', ''].map(shortPosition)).toEqual(['DEF', 'MID', 'FWD', 'CB', '', '']);
  });
});
