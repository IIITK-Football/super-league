/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One match on the referee's phone (SL-125): the clock and the bookings, nothing else. Top to bottom, with no tabs and
// no scrolling for the controls on a 320px phone:
//   the score (read only) with crests; the period and its big ticking clock with the one next-whistle button and its
//   corrections (the scorer's clock, without a way to end the match: at full time the scorer confirms the result);
//   Yellow and Red for each team, a tap opening that team's players, one more tap booking at the clock's minute;
//   Undo for the booking just made; and the bookings, each opening to correct the card or the player, or to remove it.
// The read, the phone's queue and the requests are the scorer's (useScorerMatch) over the referee's own read, so a
// booking made with no signal is kept on the phone and sent when the connection returns. The screen asks the phone to
// stay awake while it is open. The server lets a referee do only this (the live route and row level security).
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button, Crest, ErrorState, LiveDot, Sheet, Skeleton, StaleNote } from '../ui';
import { MatchScore } from '../ui/MatchScore';
import { ScorerClock } from '../scorer/ScorerClock';
import { ScorerEventSheet } from '../scorer/ScorerEventSheet';
import { Notice, SyncPanel } from '../scorer/ScorerMatch';
import { PARKED, useScorerMatch } from '../scorer/useScorerMatch';
import { failureText } from '../scorer/scorerApi';
import { discardAction, resubmitAction } from '../scorer/offlineQueue';
import { eventFields, formOf, isCard, minuteText, newestFirst } from '../scorer/scorerModel';
import { PERIOD_LABELS, clockAt, clockRequest } from '../../lib/matchClock';

const CARD_KINDS = { yellow: 'Yellow card', red: 'Red card' };
const CLOCK_LABELS = { start: 'Kick-off', pause: 'Clock stopped', resume: 'Clock restarted', set_clock: 'Clock corrected', end: 'Whistle', choose: 'Extra time or penalties', added: 'Added time', half_minutes: 'Half length' };
const REFUSED = 'You are not assigned to referee this match any more. Nothing was saved.';

export const CardGlyph = ({ kind, size = 'sm' }) => (
  <span aria-hidden="true" className={`inline-block shrink-0 rounded-[3px] ${size === 'lg' ? 'h-7 w-5' : 'h-4 w-3'} ${kind === 'red' ? 'bg-danger' : 'bg-card-yellow'}`} />
);

// What a queued change says in the list of changes on this phone.
function labelOf(body, teamName) {
  if (body.action === 'add_event') return `${CARD_KINDS[body.event.kind] ?? 'Booking'} for ${teamName(body.event.team_id)}${body.event.minute != null ? `, ${body.event.minute}′` : ''}`;
  if (body.action === 'edit_event') return 'Booking corrected';
  if (body.action === 'void_event') return 'Booking removed';
  if (body.action === 'clock') return CLOCK_LABELS[body.step] ?? 'Clock';
  return 'Change';
}

// Keep the screen on while the referee's page is open, where the browser allows it; asked again when the page returns.
function useWakeLock() {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.wakeLock?.request) return undefined;
    let lock = null;
    let gone = false;
    const take = async () => {
      if (document.visibilityState !== 'visible') return;
      try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; }
      if (gone) lock?.release?.();
    };
    const again = () => { if (document.visibilityState === 'visible') take(); };
    take();
    document.addEventListener('visibilitychange', again);
    return () => { gone = true; document.removeEventListener('visibilitychange', again); lock?.release?.(); };
  }, []);
}

export function RefereeMatch({ matchId }) {
  const [booking, setBooking] = useState(null); // { kind, team }: the player sheet is open
  const [form, setForm] = useState(null); // a booking being corrected
  const [formError, setFormError] = useState('');
  const [last, setLast] = useState(null); // the booking just made on this phone: { event, text }
  const teamNameRef = useRef(() => '');
  const m = useScorerMatch(matchId, {
    readPath: `/referee/matches/${matchId}`, paused: Boolean(booking || form),
    describe: (body) => labelOf(body, teamNameRef.current),
  });
  const { state, setState, store, storeRef, setStore, view, load, sync, syncing, busy, setBusy, notice, setNotice, readOnly, stale, staleFor, blocked, enqueue, mustQueue, send, run, waiting, clashes, refused } = m;
  useWakeLock();

  if (state.status === 'loading') return <Skeleton shape="scoreline" label="Loading the match" />;
  if (state.status === 'denied') {
    return (
      <div className="grid gap-3">
        <BackLink />
        <ErrorState problem="You are not assigned to referee this match. A dictator can assign you to it or to its season." />
        {store.readOnly && <SyncPanel store={store} waiting={0} syncing={false} clashes={[]} refused={[]} readOnly={store.readOnly} match={store.snapshot?.match}
          describe={() => ''} onSend={() => {}} onDiscard={() => {}} onResubmit={() => {}} onClear={() => setStore({ ...storeRef.current, readOnly: null })} />}
      </div>
    );
  }
  if (state.status === 'missing') return <><BackLink /><ErrorState problem="This match does not exist any more." /></>;
  if (state.status === 'signed-out') return <ErrorState problem="Your session has ended. Sign in again to keep refereeing." />;
  if (state.status === 'error') return <><BackLink /><ErrorState thing="the match" onRetry={() => { setState((s) => ({ ...s, status: 'loading' })); load(); }} /></>;

  const { match, events, players } = view;
  const teams = [
    { id: match.home_team_id, side: 'home', name: match.home?.name ?? 'Home', short: match.home?.short_name || match.home?.name || 'Home', logoUrl: match.home?.logo_url, color: match.home?.team_color },
    { id: match.away_team_id, side: 'away', name: match.away?.name ?? 'Away', short: match.away?.short_name || match.away?.name || 'Away', logoUrl: match.away?.logo_url, color: match.away?.team_color },
  ];
  const teamName = (id) => teams.find((t) => t.id === id)?.name ?? '';
  teamNameRef.current = teamName;
  const name = (id) => players.find((p) => p.id === id)?.name ?? 'Unknown player';
  const squad = (teamId) => players.filter((p) => p.team_id === teamId);
  const done = match.status === 'completed';
  const awarded = match.result_kind && match.result_kind !== 'played';
  const level = (match.home_score ?? 0) === (match.away_score ?? 0);
  const bookings = newestFirst(events.filter((e) => isCard(e.kind)));
  const say = (text) => (answer) => (answer.status === 403 ? REFUSED : text);

  // One tap on a player books the card at the clock's minute.
  const book = async (player) => {
    const { kind, team } = booking;
    setBooking(null);
    setLast(null);
    const now = clockAt(match);
    const event = { id: crypto.randomUUID(), kind, team_id: team.id, player_id: player.id, minute: now.minute ?? 0, added_minute: now.added ?? null };
    const text = `${CARD_KINDS[kind]} for ${player.name}`;
    const answer = await run('book', { action: 'add_event', event }, { okText: () => `${text}, ${minuteText(event)}.` });
    if (answer.ok) setLast({ event: answer.event ?? { ...event, version: 1 }, text });
    else if (answer.status === 403) setNotice({ area: 'book', ok: false, text: REFUSED });
  };
  const undo = async () => {
    const { event, text } = last;
    setLast(null);
    await run('book', { action: 'void_event', event_id: event.id, version: event.version ?? 1, reason: 'Undone straight after it was recorded' }, { okText: say(`${text}: undone.`) });
  };

  // Correcting a booking: the card, the team, the player or the minute; or removing it with a reason.
  const openBooking = (event) => { setFormError(''); setLast(null); setForm(formOf(event, match)); };
  const saveForm = async (body) => {
    if (mustQueue()) { enqueue(body); setForm(null); setNotice({ area: 'bookings', ok: true, text: PARKED }); return; }
    setBusy('sheet');
    setFormError('');
    const answer = await send(body);
    if (answer.status === 0) { setForm(null); setNotice({ area: 'bookings', ok: true, text: PARKED }); }
    else if (answer.ok) { setForm(null); setNotice({ area: 'bookings', ok: true, text: answer.message }); }
    else if (answer.status === 409 && answer.event) {
      setForm(answer.event.voided_at ? null : formOf(answer.event, match));
      if (answer.event.voided_at) setNotice({ area: 'bookings', ok: false, text: 'That booking was already removed.' });
      else setFormError('This booking changed since you opened it. It now shows what is saved; make your change again.');
    } else setFormError(answer.status === 403 ? REFUSED : failureText(answer));
    await load(true);
    setBusy(null);
  };

  const where = [match.division?.name, match.season?.name].filter(Boolean).join(' · ');
  const periodText = done ? 'Full time' : awarded ? 'Awarded' : PERIOD_LABELS[match.period] ?? 'Not started';

  return (
    <div className="grid gap-3">
      <BackLink />
      <header className="grid gap-1">
        <h1 className="display m-0 break-words text-card-title laptop:text-h2">{teams[0].name} v {teams[1].name}</h1>
        {where && <p className="m-0 text-label text-fg-secondary">{where}</p>}
        {stale && !readOnly && <><StaleNote since={staleFor} /><p className="m-0 text-cell text-fg">Offline. Keep going: bookings and whistles stay on this phone and are sent when the connection returns.</p></>}
      </header>

      <SyncPanel store={store} waiting={waiting} syncing={syncing} clashes={clashes} refused={refused} readOnly={readOnly} match={match}
        describe={(e) => `${minuteText(e)} ${e.player_id ? name(e.player_id) : ''} · ${CARD_KINDS[e.kind] ?? ''}`}
        onSend={sync} onDiscard={(id) => setStore(discardAction(storeRef.current, id))}
        onResubmit={(id) => { setStore(resubmitAction(storeRef.current, id)); sync(); }}
        onClear={() => setStore({ ...storeRef.current, readOnly: null, actions: storeRef.current.actions.filter((a) => a.state !== 'rejected') })} />

      {/* The score is the scorer's to record; the referee only sees it. */}
      <section aria-label="Score" className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-card border border-rule bg-surface-sheet px-3 py-2">
        {[teams[0], null, teams[1]].map((team) => (team === null ? (
          <div key="score" className="grid justify-items-center">
            <p aria-label={`Score ${match.home_score ?? 0} to ${match.away_score ?? 0}`} className="display-italic m-0 whitespace-nowrap text-score leading-none tabular-nums">
              <MatchScore home={match.home_score ?? 0} away={match.away_score ?? 0} />
            </p>
            <p className="m-0 flex items-center gap-1 whitespace-nowrap text-note font-bold uppercase text-fg-secondary">{match.status === 'live' && !done && <LiveDot />}{periodText}</p>
          </div>
        ) : (
          <div key={team.id} className={`flex min-w-0 items-center gap-2 ${team.side === 'away' ? 'flex-row-reverse text-right' : ''}`}>
            <span className="shrink-0 max-[359px]:hidden"><Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={24} /></span>
            <p title={team.name} className="display m-0 min-w-0 truncate text-cell">{team.short}</p>
          </div>
        )))}
      </section>

      {awarded ? <p className="m-0 text-cell text-fg">{match.result_kind === 'walkover' ? 'Walkover' : 'Forfeit'} awarded: {match.result_reason}</p> : (
        <>
          {!done && (
            <ScorerClock match={match} level={level} suggestedHalf={state.data.suggested_half_minutes} blocked={blocked} canFinish={false}
              canUndoKickoff={events.length === 0 && (match.events_version ?? 0) === 0 && !mustQueue() && !syncing && !busy && !readOnly}
              onStep={(step, args, okText) => run('clock', clockRequest(step, args), { okText: say(okText), onlineOnly: step === 'undo_kickoff' })} onFinish={() => {}}>
              {/* At full time the clock already says so, and that the scorer confirms the result. */}
              {match.period !== 'full_time_pending' && <Notice notice={notice} area="clock" />}
            </ScorerClock>
          )}

          <section aria-label="Book a player" className="grid gap-3 rounded-card bg-surface-card p-3">
            <div className="grid grid-cols-2 gap-3">
              {teams.map((team) => (
                <div key={team.id} className="grid content-start gap-2">
                  <p className="display m-0 truncate text-center text-label text-fg-secondary">{team.short}</p>
                  {['yellow', 'red'].map((kind) => (
                    <Button key={kind} className="h-14 w-full justify-start gap-3 px-3" aria-label={`${CARD_KINDS[kind]} for ${team.name}`} {...blocked('book')}
                      onClick={() => { setNotice(null); setBooking({ kind, team }); }}>
                      <CardGlyph kind={kind} size="lg" />{kind === 'yellow' ? 'Yellow' : 'Red'}
                    </Button>
                  ))}
                </div>
              ))}
            </div>
            <Notice notice={notice} area="book">
              {last && <Button className="min-h-target px-3 text-cell" {...blocked('book')} onClick={undo}>Undo</Button>}
            </Notice>
          </section>
        </>
      )}

      <section aria-label="Bookings" className="grid gap-1 rounded-card bg-surface-card p-2">
        <h2 className="display m-0 px-2 pt-1 text-card-title">Bookings</h2>
        <div className="px-2"><Notice notice={notice} area="bookings" /></div>
        {bookings.length === 0 ? <p className="m-0 p-2 text-cell text-fg-muted">No bookings yet.</p> : (
          <ul className="m-0 list-none p-0">
            {bookings.map((e) => (
              <li key={e.id}>
                <button type="button" disabled={Boolean(readOnly) || Boolean(busy)} onClick={() => openBooking(e)}
                  aria-label={`${minuteText(e)} ${name(e.player_id)}, ${CARD_KINDS[e.kind]}, ${teamName(e.team_id)}. Correct`}
                  className="row-hover grid min-h-[56px] w-full grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2 border-b border-row-line px-2 py-2 text-left text-fg disabled:opacity-55">
                  <span className="display-italic text-lg tabular-nums">{minuteText(e)}</span>
                  <span className="min-w-0">
                    <b className="flex items-start gap-2 text-name"><span className="mt-1"><CardGlyph kind={e.kind} /></span><span className="min-w-0 break-words">{name(e.player_id)}</span></b>
                    <span className="block text-label text-fg-secondary">{teamName(e.team_id)}</span>
                  </span>
                  <span className="text-label font-bold uppercase text-fg-secondary">Edit</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet label={booking ? `${CARD_KINDS[booking.kind]}: ${booking.team.name}` : 'Book a player'} open={Boolean(booking)} onClose={() => setBooking(null)} rise>
        {booking && (
          <>
            <h2 data-sheet-grab className="display-italic m-0 flex items-center gap-3 text-h1"><CardGlyph kind={booking.kind} size="lg" />{booking.team.name}</h2>
            {squad(booking.team.id).length === 0 ? <p className="m-0 text-fg-muted">This team has no players on its roster.</p> : (
              <ul aria-label="Players" className="m-0 grid list-none gap-2 p-0">
                {squad(booking.team.id).map((p) => (
                  <li key={p.id}>
                    <Button className="min-h-[52px] w-full justify-start gap-3 px-3" onClick={() => book(p)} aria-label={`Book ${p.name}`}>
                      <span className="display-italic w-8 shrink-0 text-right tabular-nums">{p.jersey_number ?? '–'}</span>
                      <span className="min-w-0 flex-1 truncate text-left">{p.name}</span>
                      {p.position && <span className="shrink-0 text-label text-fg-secondary">{p.position}</span>}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Sheet>

      <ScorerEventSheet key={form?.event_id ?? 'none'} form={form} match={match} teams={teams} squad={squad} busy={busy === 'sheet'} error={formError} kinds={CARD_KINDS}
        onChange={(next) => setForm(next)} onClose={() => setForm(null)}
        onSave={() => saveForm({ action: 'edit_event', event_id: form.event_id, version: form.version, changes: eventFields(form, match) })}
        onRemove={(reason) => saveForm({ action: 'void_event', event_id: form.event_id, version: form.version, reason })} />
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/workspaces/referee" className="inline-flex min-h-target items-center gap-2 justify-self-start text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg">
      <ArrowLeft aria-hidden="true" className="size-4" />All matches
    </Link>
  );
}
