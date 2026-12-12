// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../Button';
import { Choices } from '../Choices';
import { StatField } from '../StatField';
import { DayStepper } from '../DayStepper';
import { Field } from '../Field';
import { PillTabs } from '../PillTabs';
import { SeasonSelect } from '../SeasonSelect';
import { matchDays, openingDay } from '../matchDays';

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Button', () => {
  it('keeps a disabled button focusable, explains it and ignores the click', () => {
    const onClick = vi.fn();
    render(<Button disabled reason="Sign in to predict this match" onClick={onClick}>Predict</Button>);
    const button = screen.getByRole('button', { name: 'Predict' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false);
    expect(document.getElementById(button.getAttribute('aria-describedby')).textContent).toBe('Sign in to predict this match');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('shows a spinner only after 300 ms of loading, and is a link when it has an address', () => {
    vi.useFakeTimers();
    render(<MemoryRouter><Button loading>Save</Button><Button href="/login" variant="primary">Sign in</Button></MemoryRouter>);
    expect(screen.queryByLabelText('Working')).toBeNull();
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByLabelText('Working')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
  });
});

describe('PillTabs', () => {
  const tabs = [{ key: 'table', label: 'Table' }, { key: 'fixtures', label: 'Fixtures', hidden: true }, { key: 'players', label: 'Players' }];
  function Harness() {
    const [value, setValue] = useState();
    return <PillTabs tabs={tabs} value={value} onChange={setValue} label="Stats" />;
  }

  it('opens the first enabled tab, leaves out disabled sections and moves with the keyboard', () => {
    render(<Harness />);
    expect(screen.queryByRole('tab', { name: 'Fixtures' })).toBeNull();
    const table = screen.getByRole('tab', { name: 'Table' });
    expect(table.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(table, { key: 'ArrowRight' });
    const players = screen.getByRole('tab', { name: 'Players' });
    expect(players.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(players);
    fireEvent.keyDown(players, { key: 'ArrowRight' });
    expect(table.getAttribute('aria-selected')).toBe('true');
  });

  it('keeps a fitted set on one row that the tabs share, and lets other sets wrap', () => {
    const { rerender } = render(<PillTabs fit tabs={tabs} value="table" onChange={() => {}} label="Stats" />);
    expect(screen.getByRole('tablist').className).toContain('flex-nowrap');
    expect(screen.getByRole('tab', { name: 'Table' }).className).toContain('flex-auto');
    rerender(<PillTabs tabs={tabs} value="table" onChange={() => {}} label="Stats" />);
    expect(screen.getByRole('tablist').className).toContain('flex-wrap');
    expect(screen.getByRole('tab', { name: 'Table' }).className).not.toContain('flex-auto');
  });
});

describe('DayStepper', () => {
  const days = matchDays([
    { date: '2026-11-03T12:00:00Z', status: 'scheduled' },
    { date: '2026-11-01T12:00:00Z', status: 'completed' },
  ]);

  it('orders the days and opens on the live, then next, then last day', () => {
    expect(days.map((d) => d.note)).toEqual(['Results', 'Fixtures']);
    expect(openingDay(days)).toBe(1);
    expect(openingDay([{ upcoming: true }, { live: true }])).toBe(1);
    expect(openingDay([{}, {}])).toBe(1);
  });

  it('stops at both ends', () => {
    const onChange = vi.fn();
    render(<DayStepper days={days} value={0} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Previous match day' }).getAttribute('aria-disabled')).toBe('true'); // still focusable
    fireEvent.click(screen.getByRole('button', { name: 'Next match day' }));
    expect(onChange).toHaveBeenCalledWith(1);
  });
});

describe('Field and SeasonSelect', () => {
  it('labels its control and links the error to it', () => {
    render(<Field label="Minute" error="Enter a minute from 1 to 120." />);
    const input = screen.getByLabelText('Minute');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby')).textContent).toBe('Enter a minute from 1 to 120.');
  });

  it('draws its options as the drop-down, keeps the change event, and shows a disabled control as a control', () => {
    const onChange = vi.fn();
    const options = [{ value: '1', label: 'One' }, { value: '2', label: 'Two' }];
    const view = render(<Field label="Pick" value="1" onChange={onChange} options={options} error="Choose again." />);
    expect(screen.queryByRole('combobox')).toBeNull(); // never a native select
    expect(screen.getByText('Choose again.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pick: One' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Two/ }));
    expect(onChange).toHaveBeenCalledWith({ target: { value: '2', name: undefined } });
    view.rerender(<Field label="Pick" value="" disabled options={[{ value: '', label: 'Nothing yet' }]} />);
    expect(screen.getByRole('button', { name: 'Pick: Nothing yet' }).disabled).toBe(true);
  });

  it('stops a form while a required menu has no answer, and calls onBlur when the list closes', () => {
    const onBlur = vi.fn();
    const options = [{ value: '', label: 'Choose' }, { value: '1', label: 'One' }];
    const { container } = render(<form><Field label="Pick" required value="" onChange={() => {}} onBlur={onBlur} options={options} /></form>);
    expect(container.querySelector('form').checkValidity()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Pick/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^One/ }));
    expect(onBlur).toHaveBeenCalled();
  });

  it('is hidden with one season and reports the chosen slug', () => {
    const seasons = [{ id: '1', slug: '2025', name: '2025' }, { id: '2', slug: '2026', name: '2026', is_current: true }];
    const onChange = vi.fn();
    const view = render(<SeasonSelect seasons={[]} onChange={onChange} />);
    expect(view.container.innerHTML).toBe('');
    view.rerender(<SeasonSelect seasons={seasons.slice(0, 1)} value="2025" onChange={onChange} />);
    expect(screen.getByLabelText('Season: 2025').tagName).toBe('SPAN'); // one season: plain text, nothing to open
    view.rerender(<SeasonSelect seasons={seasons} value="" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Season' }).textContent).toBe('Choose a season');
    view.rerender(<SeasonSelect seasons={seasons} value="2026" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Season: 2026' }));
    expect(screen.getByRole('menuitemradio', { name: /^2026/ }).textContent).toMatch(/Current/);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^2025/ }));
    expect(onChange).toHaveBeenCalledWith('2025');
  });
});

describe('Button while it works', () => {
  it('keeps its label, adds a spinner after 300 ms, and keeps it at least 400 ms', () => {
    vi.useFakeTimers();
    const view = render(<Button loading>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByLabelText('Working')).toBeNull();
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.getByLabelText('Working')).toBeTruthy();
    expect(button.textContent).toContain('Save');
    act(() => { vi.advanceTimersByTime(100); });
    view.rerender(<Button>Save</Button>);
    act(() => { vi.advanceTimersByTime(250); });
    expect(screen.getByLabelText('Working')).toBeTruthy(); // shown 350 ms so far
    act(() => { vi.advanceTimersByTime(60); });
    expect(screen.queryByLabelText('Working')).toBeNull();
    vi.useRealTimers();
  });

  it('never shows a spinner for work done inside 300 ms', () => {
    vi.useFakeTimers();
    const view = render(<Button loading>Save</Button>);
    act(() => { vi.advanceTimersByTime(200); });
    view.rerender(<Button>Save</Button>);
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.queryByLabelText('Working')).toBeNull();
    vi.useRealTimers();
  });
});

describe('Choices with one answer', () => {
  function One({ required = true }) {
    const [v, setV] = useState('');
    return <Choices label="Foot" required={required} value={v} onChange={setV} choices={['Left', 'Right', 'Both'].map((x) => ({ value: x, label: x }))} />;
  }
  it('is a radio group: arrows move the choice, and tapping the chosen one keeps it', () => {
    render(<One />);
    const left = screen.getByRole('radio', { name: 'Left' });
    expect(screen.getByRole('radiogroup', { name: 'Foot' })).toBeTruthy();
    fireEvent.click(left);
    expect(left.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(left);
    expect(left.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(left, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Right' }).getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Right' }));
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });
  it('offers Clear on an optional question once answered', () => {
    render(<One required={false} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Both' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('radio', { name: 'Both' }).getAttribute('aria-checked')).toBe('false');
  });
  it('lets the player actively select the only available hostel', () => {
    const onChange = vi.fn();
    render(<Choices label="Hostel" required value="" onChange={onChange} choices={[{ value: 'kaveri', label: 'Kaveri Block' }]} />);

    const hostel = screen.getByRole('radio', { name: 'Kaveri Block' });
    expect(hostel.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(hostel);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('kaveri');
  });
  it('uses the in-place menu when the hostel options include a long label', () => {
    const onChange = vi.fn();
    const choices = [{ value: 'kaveri', label: 'Kaveri Block' }, { value: 'ganga', label: 'Ganga Residential Hostel' }];
    render(<Choices label="Hostel" required value="" onChange={onChange} choices={choices} />);

    fireEvent.click(screen.getByRole('button', { name: /^Hostel/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Kaveri Block' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('kaveri');
  });
});

describe('StatField', () => {
  function Stat({ min }) {
    const [v, setV] = useState('');
    return <StatField label="Pace" min={min} value={v} onChange={setV} />;
  }
  it('takes digits only, two at most, on the number pad, and clamps into range when left', () => {
    render(<Stat />);
    const box = screen.getByLabelText('Pace');
    expect(box.getAttribute('type')).toBe('text');
    expect(box.getAttribute('inputmode')).toBe('numeric');
    fireEvent.change(box, { target: { value: '9e-7' } });
    expect(box.value).toBe('97');
    fireEvent.change(box, { target: { value: '0' } });
    fireEvent.blur(box);
    expect(box.value).toBe('1');
  });
});

describe('Field width', () => {
  it('a field fits its column: its one track may shrink, so a long choice truncates instead of widening the page', () => {
    render(<Field label="One match" value="m1" onChange={() => {}} options={[{ value: 'm1', label: 'A very long home team name vs a very long away team name · 1 Jan' }]} />);
    const root = screen.getByText('One match').parentElement;
    expect(root.className).toContain('grid-cols-[minmax(0,1fr)]');
  });
});
