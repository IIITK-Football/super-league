// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Group: frontend-components. A knockout bracket names no club before it is drawn: an unscheduled tie says where its
// sides come from and is not a control; the seventh match is the final, and no word stands in a score's place.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../hooks/useApi', () => ({ useApi: () => ({ data: { data: [] }, loading: false, failure: null }) }));
vi.mock('../../components/site/PageHead', () => ({ PageHead: ({ title }) => <h1>{title}</h1> }));
vi.mock('../../components/celebrate/Champion', () => ({ Champion: ({ name }) => <p>Champions {name}</p> }));

import { FreshersBracket, WomensBracket } from '../Standings';

afterEach(cleanup);
const tie = (name) => screen.getByRole('heading', { name }).parentElement;

describe('a knockout bracket', () => {
  it('names no club before the draw and opens nothing that is not scheduled', () => {
    render(<MemoryRouter><WomensBracket title="Knockouts" /></MemoryRouter>);
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Previous round', 'Next round']);
    expect(within(tie('Final')).getByText('Winner of Semifinal 1')).toBeTruthy();
    expect(within(tie("Losers' final")).getByText('Loser of Semifinal 2')).toBeTruthy();
    expect(screen.getAllByText('To be decided').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Champ|Runner Up|3rd/)).toBeNull();
  });

  it('shows a scheduled tie as a control with its clubs, and crowns the final\'s winner', () => {
    const match = (id, home, away, status = 'scheduled', score = [null, null]) => ({ id, status, home: { name: home }, away: { name: away }, home_score: score[0], away_score: score[1] });
    const matches = [match('a', 'Kites', 'Owls'), null, null, null, null, null, match('f', 'Kites', 'Rams', 'completed', [2, 1])];
    render(<MemoryRouter><FreshersBracket title="Knockouts" matches={matches} /></MemoryRouter>);
    expect(within(tie('QF 1')).getByText('Owls')).toBeTruthy();
    expect(tie('QF 1').tagName).toBe('BUTTON');
    expect(tie('QF 2').tagName).toBe('DIV');
    expect(screen.getByText('Champions Kites')).toBeTruthy();
  });

  it('opens on a live round, and keeps the chosen round when results refresh', () => {
    const live = { id: 'semi', status: 'live', home: { name: 'Kites' }, away: { name: 'Owls' }, home_score: 2, away_score: 1 };
    const matches = [null, null, null, live];
    const view = render(<MemoryRouter><FreshersBracket matches={matches} title="Knockouts" /></MemoryRouter>);
    const shown = () => view.container.querySelector('[data-current-round]');
    expect(within(shown()).getByRole('heading', { name: 'Semifinals' })).toBeTruthy();
    expect(within(shown()).getAllByText('Winner → Final')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Previous round' }));
    expect(within(shown()).getByRole('heading', { name: 'Quarter Finals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous round' }).getAttribute('aria-disabled')).toBe('true');
    matches[3] = { ...live, status: 'completed' };
    view.rerender(<MemoryRouter><FreshersBracket matches={matches} title="Knockouts" /></MemoryRouter>);
    expect(within(shown()).getByRole('heading', { name: 'Quarter Finals' })).toBeTruthy();
  });
});
