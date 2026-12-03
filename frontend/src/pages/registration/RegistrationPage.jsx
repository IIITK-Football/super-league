/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Check } from 'lucide-react';
import { scopeQuery, useLeague } from '../../context/LeagueContext';
import { useAuth } from '../../context/AuthContext';
import { fetchApi, useApi } from '../../hooks/useApi';
import { PageHead } from '../../components/site/PageHead';
import { Button, EmptyState, ErrorState, Field, Skeleton } from '../../components/ui';
import { cn } from '../../utils/cn';
import { CONTACT_KEYS, FIELD_KEYS, answerBody, POSITIONS, blankFill, fillProblems, missingCard, answersFromApplication, countdown, emptyAnswers, problems, visibility } from '../../lib/registrationAnswers';
import { DetailsForm } from './DetailsForm';
import { PlayerMatch } from './PlayerMatch';
import { MissingCard } from './MissingCard';
import { supabase } from '../../lib/supabase';
import { CARD_STATS, canonicalAttributes, shortPosition, statValue } from '../../lib/playerCard';
import { CardEditor } from '../../components/players/CardEditor';
import { SigningMoment } from './SigningCard';
import { CardStage } from './CardStage';
import { QuestionDeck } from './QuestionDeck';
import { flyTo } from './fly';
import { Odometer } from '../../components/ui/motion';

const ROLL = /^[a-z0-9]{3,30}$/i;
const capital = (text) => (text ? text[0].toUpperCase() + text.slice(1) : '');

// Re-renders every second while a deadline is ahead.
function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

// The window in one chip: open with the time left, opening soon, or closed.
function WindowChip({ window: w }) {
  const target = w.phase === 'open' ? w.closes_at : w.phase === 'upcoming' ? w.opens_at : null;
  const now = useNow(Boolean(target));
  const left = target ? countdown(target, now) : null;
  const word = { open: 'Closes in', upcoming: 'Opens in', closed: 'Closed' }[w.phase];
  return (
    <p role="status" aria-label={left ? `${word} ${left.days} days and ${left.clock}` : word}
      className="m-0 inline-flex min-h-target items-center gap-3 rounded-pill border border-rule bg-surface-card px-4 text-pill shadow-(--elevation-1)">
      <span aria-hidden="true" className={cn('size-2 rounded-full', w.phase === 'open' ? 'bg-accent motion-safe:animate-pulse' : 'bg-fg-muted')} />
      <span className="display text-fg-secondary">{word}</span>
      {left && (
        <span aria-hidden="true" className="display-italic flex items-baseline tabular-nums text-fg">
          {left.days > 0 && <><Odometer value={left.days} label="" /><span className="mr-1 text-fg-secondary">D</span></>}
          <Odometer value={left.clock} label="" />
        </span>
      )}
    </p>
  );
}

// A row of what the account already holds, as chips.
function Known({ items }) {
  return (
    <ul aria-label="On your account" className="m-0 flex list-none flex-wrap gap-2 p-0">
      {items.map(([key, text]) => (
        <li key={key} className="display flex min-h-target items-center rounded-pill border border-rule bg-surface-card px-4 text-pill text-fg shadow-(--elevation-1)">{text}</li>
      ))}
    </ul>
  );
}

// Everything the page holds belongs to one account, so switching account (test mode, signing out and in) starts it afresh.
export function RegistrationPage() {
  const { user } = useAuth();
  return <RegistrationFor key={user?.id ?? 'visitor'} />;
}

function RegistrationFor() {
  const { seasonScope } = useLeague();
  const { user, loading: authLoading } = useAuth();
  const location = useLocation();
  const publicData = useApi('/registration');
  const me = useApi(user ? '/registration/me' : null);
  const scope = scopeQuery(seasonScope);
  const q = (path) => `${path}?${scope}`;

  const info = publicData.data?.success ? publicData.data.data : null;
  const state = me.data?.success ? me.data.data : null;
  const application = state?.application;
  const saved = state?.identity;

  const [identity, setIdentity] = useState({ name: '', roll_number: '', played: '', claim: null, cannotFind: false, played_season: '', played_team: '' });
  const [answers, setAnswers] = useState(emptyAnswers);
  const [accepted, setAccepted] = useState(false);
  const [step, setStep] = useState('identity');
  const [fill, setFill] = useState(blankFill);
  const [fillErrors, setFillErrors] = useState({});
  const [again, setAgain] = useState(false); // registering again after a withdrawal or a refusal
  const [plan, setPlan] = useState(null); // which steps this person actually has to answer
  const [errors, setErrors] = useState({});
  const [identityErrors, setIdentityErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [editing, setEditing] = useState(false);
  const [draftSaved, setDraftSaved] = useState(null); // true saved, false failed, null nothing yet
  const [correction, setCorrection] = useState(null);
  const [signed, setSigned] = useState(false);
  const [sub, setSub] = useState(0); // the question within the step, one at a time
  const [direction, setDirection] = useState(1);
  const [moved, setMoved] = useState(false); // focus follows only after the person has moved through the questions
  const [panel, setPanel] = useState(null); // after registering: 'details' or 'card', opened on request
  const [landed, setLanded] = useState(0); // counts answers landing on the card
  const hydrated = useRef(false);
  const touched = useRef(false);
  const submitting = useRef(false); // a draft never races the submission it would overwrite

  // Restore a saved draft, or the details of the last season, once the account's state arrives.
  useEffect(() => {
    if (!state || !info?.form || hydrated.current) return;
    hydrated.current = true;
    const draft = application?.status === 'draft' ? application.draft : null;
    const last = state.last;
    // What the account already holds, and an earlier season's answers: nothing known is asked again.
    const held = {
      ...(saved ? { phone: saved.phone || '', hostel: saved.hostel_id || '' } : {}),
      ...(last ? { positions: (last.positions || []).filter((p) => POSITIONS.includes(p)).slice(0, 1), foot: last.foot || '', jersey: last.jersey == null ? '' : String(last.jersey) } : {}),
    };
    // The card is the source of the foot once the player has one.
    const cardFoot = state.player?.attributes?.bio?.preferredFoot;
    if (cardFoot) held.foot = String(cardFoot).toLowerCase();
    const start = draft
      ? { ...emptyAnswers(), ...held, ...(draft.answers || {}), custom: { ...(draft.answers?.custom || {}) } }
      : { ...emptyAnswers(), ...held };
    setAnswers(start);
    if (draft) setIdentity((i) => ({ ...i, ...(draft.identity || {}), roll_number: draft.identity?.roll_number || i.roll_number }));
    if (saved) setIdentity((i) => ({ ...i, roll_number: i.roll_number || saved.roll_number }));
    if (draft?.identity?.name) setIdentity((i) => ({ ...i, name: draft.identity.name }));
    // The steps this person has to answer: the roll number when it is not on record (and whether they played before), the
    // details when the form asks something the account does not hold.
    const eligible = !state.player && !state.legacyPlayerFound;
    const rollNow = saved?.roll_number || draft?.identity?.roll_number || '';
    const seen = visibility(info.form, start, rollNow);
    const blank = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
    const askable = FIELD_KEYS.filter((k) => seen[k] && !(k === 'foot' && state.player) && blank(start[k]));
    const askedQuestions = info.form.questions.filter((q) => seen[q.id] && blank(start.custom?.[q.id]));
    const issues = problems(info.form, start, rollNow, info.hostels ?? []);
    // Someone without a player record names the player they will be; the card takes that name. A record waiting for
    // this account (legacy) or a locked identity already has one.
    const askName = !state.player && !state.legacyPlayerFound && !saved?.locked_at;
    const needIdentity = askName || !saved?.roll_number || (eligible && !saved.locked_at);
    const needDetails = missingCard(state.player).any || askable.length > 0 || askedQuestions.length > 0 || Object.keys(issues).length > 0;
    // Fields the account already holds are not asked again; they are edited later under Your details.
    const hidden = FIELD_KEYS.filter((k) => !blank(start[k]) && !issues[k]);
    setPlan({ identity: needIdentity, details: needDetails, hidden, rollKnown: Boolean(saved?.roll_number), askName });
    setStep(needIdentity ? 'identity' : needDetails ? 'details' : 'review');
    setSub(0);
  }, [state, info, application, saved]);

  const fixed = Boolean(saved?.locked_at);
  const roll = fixed ? saved.roll_number : identity.roll_number || saved?.roll_number || '';
  const open = info?.window?.phase === 'open';
  const form = info?.form;
  const hostels = useMemo(() => info?.hostels ?? [], [info]);
  const registered = application && ['review', 'confirmed'].includes(application.status);
  const formMode = open && form && !registered && !editing ? 'new' : open && form && registered && editing ? 'edit' : null;

  // Drafts save to the server as the person answers, and do not count until submitted.
  useEffect(() => {
    if (formMode !== 'new' || !touched.current) return undefined;
    const timer = setTimeout(async () => {
      if (submitting.current) return;
      try {
        await fetchApi(q('/registration/draft'), { method: 'PUT', body: JSON.stringify({ identity, answers }) });
        setDraftSaved(true);
      } catch { setDraftSaved(false); }
    }, 1200);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity, answers, formMode]);

  const changeAnswers = (next) => { touched.current = true; setAnswers(next); setErrors({}); };
  // Moving to another step starts at its first question (or the one with a problem).
  const toStep = (name, at = 0, dir = 1) => { setDirection(dir); setMoved(true); setStep(name); setSub(at); setLanded((n) => n + 1); };
  const changeIdentity = (next) => { touched.current = true; setIdentity(next); setIdentityErrors({}); };

  const identityProblems = () => {
    if (fixed) return {};
    const found = ROLL.test(String(roll).trim()) ? {} : { roll_number: 'Letters and digits only.' };
    if (plan?.askName && identity.name.trim().length < 2) found.name = 'At least two letters.';
    return found;
  };

  const focusFirstError = () => setTimeout(() => document.querySelector('[aria-invalid="true"], fieldset [role="alert"]')?.closest('fieldset, div')?.querySelector('input, select, textarea, button')?.focus(), 0);

  const eligibleToClaim = Boolean(state && !state.player && !state.legacyPlayerFound);
  const saveDetails = (body) => fetchApi('/me/details', { method: 'PUT', body: JSON.stringify(body) });

  // The last question registers: there is no separate confirmation page; edits happen later under Edit.
  const go = (from) => { const to = after(from); if (to === 'review') submit({ identitySaved: true }); else toStep(to); };
  const next = async (from) => {
    if (from === 'identity') {
      const found = identityProblems();
      if (eligibleToClaim && !identity.played) found.played = 'Pick one.';
      if (identity.played === 'yes' && !identity.claim && !(identity.cannotFind && identity.played_season.trim() && identity.played_team.trim())) found.played = 'Pick your player, or say which season and team.';
      setIdentityErrors(found);
      if (Object.keys(found).length) { jumpTo('identity', Object.keys(found)); focusFirstError(); return; }
      setBusy(true); setFailure('');
      try {
        if (!fixed && (roll !== saved?.roll_number || plan?.askName)) await saveDetails({ identity: { roll_number: roll, ...(plan?.askName ? { legal_name: identity.name } : {}) } });
        await me.refetch();
        setBusy(false);
        go('identity');
      } catch (error) { setFailure(error.message); setBusy(false); }
    } else if (from === 'details') {
      const found = problems(form, answers, roll, hostels);
      setErrors(found);
      const fillFound = state?.player ? fillProblems(fill, missingCard(state.player)) : {};
      setFillErrors(fillFound);
      if (Object.keys(found).length || Object.keys(fillFound).length) {
        // An error on a field that is not on screen must never leave the button silent.
        const hiddenFound = Object.keys(found).filter((k) => (plan?.hidden ?? []).includes(k) || (k === 'foot' && state?.player));
        if (hiddenFound.length) setFailure(found[hiddenFound[0]]);
        jumpTo('details', [...Object.keys(fillFound), ...Object.keys(found)]);
        focusFirstError(); return;
      }
      const filled = fill.foot || fill.rating || fill.style || Object.values(fill.stats).some(Boolean);
      if (state?.player && filled) {
        setBusy(true); setFailure('');
        const player = state.player;
        const stats = Object.fromEntries(CARD_STATS.map(({ key }) => [key, fill.stats[key] ? Number(fill.stats[key]) : statValue(player.attributes, key)]));
        const { error } = await supabase.rpc('update_my_player', {
          p_image_url: player.image_url, p_display_name: player.display_name ?? null,
          p_overall_rating: fill.rating ? Number(fill.rating) : player.overall_rating ?? null, p_stats: stats,
          p_preferred_foot: fill.foot || player.attributes?.bio?.preferredFoot || null, p_play_style: fill.style || player.attributes?.playStyle || null,
        });
        setBusy(false);
        if (error) { setFailure(`Your card was not saved: ${error.message}`); return; }
        setFill(blankFill());
        await me.refetch();
      }
      const v = visibility(form, answers, roll);
      if (CONTACT_KEYS.some((k) => v[k])) {
        setBusy(true); setFailure('');
        try {
          await saveDetails({ contact: { phone: answers.phone || null, hostel_id: answers.hostel || null } });
          await me.refetch();
        } catch (error) { setFailure(error.message); setBusy(false); return; }
        setBusy(false);
      }
      go('details');
    }
  };

  const run = async (action) => {
    setBusy(true); setFailure(''); setNotice('');
    try { await action(); } catch (error) { setFailure(error.message); } finally { setBusy(false); }
  };

  const submitNow = async (opts) => {
    const foundIdentity = identityProblems();
    const found = problems(form, answers, roll, hostels);
    if ((!saved && !opts.identitySaved) || Object.keys(foundIdentity).length) { setIdentityErrors(foundIdentity); jumpTo('identity', Object.keys(foundIdentity), -1); focusFirstError(); return; }
    if (Object.keys(found).length) { setErrors(found); jumpTo('details', Object.keys(found), -1); setFailure(Object.values(found)[0]); focusFirstError(); return; }
    if (state?.rules && !accepted) { setFailure('Agree to the rules to register.'); return; }
    const body = {
      identity: identity.played === 'yes' && eligibleToClaim
        ? { played_before: identity.claim ? { player_id: identity.claim.id } : { season: identity.played_season.trim(), team: identity.played_team.trim() } }
        : {},
      answers: answerBody(form, answers, roll),
      rulesVersion: state?.rules?.id,
    };
    const result = await fetchApi(q('/registration/submit'), { method: 'POST', body: JSON.stringify(body) });
    await me.refetch();
    setAgain(false);
    setSigned(result.data.status === 'confirmed');
  };
  const submit = (opts = {}) => run(async () => {
    submitting.current = true;
    try { await submitNow(opts); } finally { submitting.current = false; }
  });

  const saveEdit = () => run(async () => {
    const found = problems(form, answers, roll, hostels);
    if (Object.keys(found).length) { setErrors(found); focusFirstError(); return; }
    await fetchApi(q('/registration/me'), { method: 'PUT', body: JSON.stringify({ answers: answerBody(form, answers, roll) }) });
    await me.refetch();
    setEditing(false);
    setPanel('details');
    setNotice('Saved.');
  });

  const withdraw = () => {
    if (!window.confirm('Withdraw your registration? You can register again while registration is open.')) return;
    run(async () => { await fetchApi(q('/registration/me'), { method: 'DELETE' }); hydrated.current = false; await me.refetch(); });
  };

  const requestCorrection = () => run(async () => {
    await fetchApi('/registration/identity-change', { method: 'POST', body: JSON.stringify({ rollNumber: correction }) });
    setCorrection(null);
    setNotice('Sent to the organisers.');
    await me.refetch();
  });

  const startEdit = () => { setAnswers(answersFromApplication(application)); setErrors({}); setEditing(true); };
  const onDone = useCallback(() => setSigned(false), []);

  // The card: the player's own, or a blank one that takes the account's name, filled in as the person answers.
  const accountName = String(identity.name || (plan?.askName ? '' : saved?.legal_name || state?.account?.name) || '').trim();
  const names = accountName.split(/\s+/).filter(Boolean);
  const footText = answers.foot ? capital(answers.foot) : '';
  const cardPlayer = state?.player
    ? { ...state.player, attributes: state.player.attributes || {} }
    : { display_name: accountName, first_name: names.slice(0, -1).join(' ') || names[0] || '', last_name: names.length > 1 ? names.at(-1) : '', attributes: footText ? { bio: { preferredFoot: footText } } : {}, overall_rating: null };
  if (state?.player) {
    // What the person is filling in shows on their card as they type it.
    const base = canonicalAttributes(state.player.attributes);
    const stats = { ...(base.stats || {}) };
    for (const [key, v] of Object.entries(fill.stats)) if (/^[0-9]{1,2}$/.test(v) && Number(v) > 0) stats[key] = { ...(stats[key] || {}), total: Number(v) };
    cardPlayer.attributes = { ...base, stats, ...(fill.style ? { playStyle: fill.style } : {}), bio: { ...(base.bio || {}), ...(fill.foot ? { preferredFoot: fill.foot } : {}) } };
    if (/^[0-9]{1,2}$/.test(fill.rating) && Number(fill.rating) > 0) cardPlayer.overall_rating = Number(fill.rating);
  }
  const position = (application?.positions || answers.positions)?.[0];
  const cardFoot = cardPlayer.attributes?.bio?.preferredFoot || footText;
  const jersey = application?.jersey != null && !formMode ? String(application.jersey) : answers.jersey;

  const hostelName = (id) => hostels.find((h) => h.id === id)?.name;

  // Every question this person is asked, one at a time, in the order of the steps.
  const questions = [];
  if (plan?.identity && form) {
    if (plan.askName) questions.push({ id: 'name', step: 'identity', keys: ['name'], prompt: 'Name on your card' });
    if (!fixed && !plan.rollKnown) questions.push({ id: 'roll_number', step: 'identity', keys: ['roll_number'], prompt: 'Roll number' });
    if (eligibleToClaim) questions.push({ id: 'played', step: 'identity', keys: ['played'], prompt: 'Played here before?' });
  }
  if (plan?.details && form) {
    if (state?.player) {
      const m = missingCard(state.player);
      if (m.foot) questions.push({ id: 'card-foot', step: 'details', card: 'foot', keys: ['foot'], prompt: 'Stronger foot' });
      if (m.style) questions.push({ id: 'card-style', step: 'details', card: 'style', keys: ['style'], prompt: 'Play style' });
      if (m.rating) questions.push({ id: 'card-rating', step: 'details', card: 'rating', keys: ['rating'], prompt: 'Overall rating' });
      if (m.stats.length) questions.push({ id: 'card-stats', step: 'details', card: 'stats', keys: m.stats.map(({ key }) => key), prompt: 'Rate your attributes' });
    }
    const v = visibility(form, answers, roll);
    const skip = ['residence', ...(plan?.hidden ?? []), ...(state?.player ? ['foot'] : [])];
    const PROMPTS = { phone: 'Mobile', residence: 'Where you stay', hostel: 'Hostel', positions: 'Position', foot: 'Stronger foot', jersey: 'Shirt number' };
    for (const key of FIELD_KEYS) if (v[key] && !skip.includes(key)) questions.push({ id: key, step: 'details', keys: [key], prompt: PROMPTS[key] });
    for (const q of form.questions) if (v[q.id]) questions.push({ id: q.id, step: 'details', keys: [q.id], prompt: q.label });
  }
  function jumpTo(name, keys, dir = -1) {
    const list = questions.filter((q) => q.step === name);
    const at = list.findIndex((q) => q.keys.some((k) => keys.includes(k)));
    setDirection(dir);
    setStep(name);
    setSub(Math.max(0, at));
  }

  if (publicData.loading || (user && me.loading && !state) || authLoading) {
    return <><PageHead title="Registration" season /><Skeleton shape="card" count={2} label="Loading registration" /></>;
  }
  if (!info) return <><PageHead title="Registration" season /><ErrorState problem={publicData.failure?.message || 'Registration could not be loaded.'} onRetry={publicData.refetch} /></>;
  const w = info.window;
  if (!w || w.phase === 'unset') return <><PageHead title="Registration" season /><EmptyState body="Registration has not been scheduled for this season yet." /></>;

  const status = application && application.status !== 'draft' && !again ? application.status : null;
  // A step with nothing left to ask is passed over.
  const order = [
    questions.some((x) => x.step === 'identity') && 'identity',
    questions.some((x) => x.step === 'details') && 'details',
    'review',
  ].filter(Boolean);
  const after = (name) => order[order.indexOf(name) + 1] || 'review';
  const rulesLine = state?.rules ? (
    <label className="flex min-h-target items-center gap-3 text-base text-fg">
      <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="size-5 accent-(--color-accent)" />
      <span>I agree to the <a href={location.pathname.replace(/\/registration\/?$/, '/rules')} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4 hover:text-accent-hover">rules</a></span>
    </label>
  ) : null;
  const blocked = Boolean(state?.rules && !accepted);

  let body;
  if (!user) {
    body = (
      <div className="grid justify-items-start gap-6">
        <h2 className="display-italic m-0 text-prompt leading-[0.95] text-fg">Your card is waiting.</h2>
        <Button variant="primary" href="/login" state={{ from: location }} arrow>Sign in to register</Button>
      </div>
    );
  } else if (formMode === 'edit') {
    body = (
      <section aria-label="Edit your details" className="grid gap-6">
        <h2 className="display-italic m-0 text-prompt leading-[0.95] text-fg">Edit</h2>
        <DetailsForm form={form} hostels={hostels} answers={answers} roll={roll} errors={errors} onChange={changeAnswers} />
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={saveEdit} loading={busy}>Save changes</Button>
          <Button onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      </section>
    );
  } else if (status) {
    const refused = status === 'refused';
    const heading = { confirmed: 'See you on the pitch.', review: 'See you on the pitch.', refused: 'Not accepted', withdrawn: 'Withdrawn' }[status];
    const line = { confirmed: null, review: 'An organiser is checking your roll number.', refused: application.refusal_reason, withdrawn: null }[status];
    const toggle = (name) => setPanel((p) => (p === name ? null : name));
    body = (
      <div className="grid justify-items-start gap-8">
        <div role="status" className="grid gap-3">
          <p className="display-italic m-0 text-prompt leading-[0.95] text-fg laptop:text-h1">{heading}</p>
          {line && <p className="m-0 max-w-[60ch] text-base text-fg-muted">{line}</p>}
        </div>
        {notice && <p role="status" className="m-0 flex items-center gap-2 text-cell text-fg"><Check aria-hidden="true" className="size-4 text-accent" />{notice}</p>}
        {failure && <p role="alert" className="m-0 text-cell text-fg">{failure}</p>}
        <div className="flex flex-wrap gap-3">
          {!registered && open && <Button variant="primary" onClick={() => { hydrated.current = false; setPlan(null); setPanel(null); setNotice(''); setAgain(true); me.refetch(); }}>{refused ? 'Correct and resubmit' : 'Register again'}</Button>}
          {registered && <Button onClick={() => toggle('details')} aria-expanded={panel === 'details'}>Your details</Button>}
          {registered && state?.player && <Button onClick={() => toggle('card')} aria-expanded={panel === 'card'}>Your card</Button>}
        </div>
        {registered && panel === 'details' && (
          <section aria-label="Your details" className="grid w-full gap-5 border-t border-rule pt-6 motion-safe:animate-fade-up">
            <Known items={[
              saved?.roll_number && ['roll', saved.roll_number.toUpperCase()],
              application.positions?.[0] && ['position', application.positions[0]],
              application.foot && ['foot', `${capital(application.foot)} foot`],
              application.jersey != null && ['jersey', `#${application.jersey}`],
              application.phone && ['phone', `•• ${String(application.phone).slice(-4)}`],
              hostelName(application.hostel_id) && ['hostel', hostelName(application.hostel_id)],
            ].filter(Boolean)} />
            <div className="flex flex-wrap gap-3">
              {open && <Button variant="primary" onClick={startEdit}>Edit</Button>}
              <Button variant="danger" onClick={withdraw} loading={busy}>Withdraw</Button>
            </div>
            {saved && (correction != null ? (
              <div className="grid w-full max-w-[420px] gap-4">
                <Field label="Correct roll number" value={correction} onChange={(e) => setCorrection(e.target.value)} />
                <div className="flex gap-3"><Button variant="primary" onClick={requestCorrection} loading={busy}>Send</Button><Button onClick={() => setCorrection(null)}>Cancel</Button></div>
              </div>
            ) : <div><button type="button" onClick={() => setCorrection(saved.roll_number)} className="display press min-h-target text-pill text-fg-secondary hover:text-fg">Wrong roll number?</button></div>)}
          </section>
        )}
        {registered && state?.player && panel === 'card' && (
          <section aria-label="Your card" className="grid w-full gap-6 border-t border-rule pt-6 motion-safe:animate-fade-up">
            <CardEditor player={state.player} position={application.positions?.[0]} onSaved={me.refetch} />
          </section>
        )}
      </div>
    );
  } else if (formMode === 'new' && !plan) {
    // The questions are worked out once the account's details arrive; until then nothing can be answered or registered.
    body = <Skeleton shape="card" count={1} label="Loading your questions" />;
  } else if (formMode === 'new') {
    const list = questions.filter((x) => x.step === step);
    const at = Math.min(sub, Math.max(0, list.length - 1));
    const question = list[at];
    const index = question ? questions.indexOf(question) : questions.length;
    const lastOfStep = !question || at === list.length - 1;
    const registers = !question || (lastOfStep && after(step) === 'review');
    // The picked pill is the one that flies.
    const pill = (label) => [...document.querySelectorAll('[data-question] button')].find((b) => b.textContent.trim() === label) ?? null;
    const land = (slot, label, text) => { flyTo(pill(label), slot, text); setLanded((n) => n + 1); };
    const fillChange = (nextFill) => { setFill(nextFill); setFillErrors({}); setLanded((n) => n + 1); if (nextFill.foot) setAnswers((a) => ({ ...a, foot: nextFill.foot.toLowerCase() })); };
    const choiceChange = (nextAnswers) => {
      const picked = nextAnswers.positions?.[0];
      if (picked && picked !== answers.positions[0]) land('position', picked, shortPosition(picked));
      else if (nextAnswers.foot && nextAnswers.foot !== answers.foot) land('foot', capital(nextAnswers.foot), capital(nextAnswers.foot));
      changeAnswers(nextAnswers);
    };
    // On Continue a typed answer leaves for its slot: the number for the card, the private ones for the stack under it.
    const sendTyped = () => {
      const box = document.querySelector('[data-question] input');
      if (question?.id === 'jersey' && answers.jersey) flyTo(box, 'jersey', `#${answers.jersey}`);
      if (question?.id === 'name' && identity.name.trim()) setLanded((n) => n + 1);
    };
    // Continue checks this question only; the last question of a step checks and saves the whole step, as before.
    const advance = () => {
      setFailure('');
      if (!question || step === 'review') { submit({ identitySaved: true }); return; }
      if (!lastOfStep) {
        const found = question.step === 'identity'
          ? { ...identityProblems(), ...(question.id === 'played' && !identity.played ? { played: 'Pick one.' } : {}) }
          : question.card ? fillProblems(fill, missingCard(state.player)) : problems(form, answers, roll, hostels);
        const mine = Object.fromEntries(Object.entries(found).filter(([k]) => question.keys.includes(k)));
        if (Object.keys(mine).length) {
          if (question.step === 'identity') setIdentityErrors(mine); else if (question.card) setFillErrors(mine); else setErrors(mine);
          focusFirstError();
          return;
        }
        sendTyped();
        setDirection(1); setMoved(true); setSub(at + 1); setLanded((n) => n + 1);
        return;
      }
      sendTyped();
      next(step);
    };
    const back = () => {
      setFailure('');
      if (at > 0) { setDirection(-1); setMoved(true); setSub(at - 1); return; }
      const before = order[order.indexOf(step) - 1];
      if (before) toStep(before, questions.filter((x) => x.step === before).length - 1, -1);
    };
    // Whether the question on screen has an answer yet: the way forward appears only then.
    const filled = (v) => v != null && v !== '' && !(Array.isArray(v) && v.length === 0);
    const answered = (x) => {
      if (!x) return true;
      if (x.id === 'name') return identity.name.trim().length > 0;
      if (x.id === 'roll_number') return identity.roll_number.trim().length > 0;
      if (x.id === 'played') return Boolean(identity.played);
      if (x.card === 'stats') return x.keys.every((k) => filled(fill.stats[k]));
      if (x.card) return filled(fill[x.card]);
      if (form.questions.some((q) => q.id === x.id)) return true; // the organisers' questions may be optional
      return filled(answers[x.id]) || form.fields[x.id]?.mode !== 'required';
    };
    let field = null;
    if (question?.id === 'name') {
      field = <Field big label="Player name" hideLabel autoComplete="nickname" maxLength={40} value={identity.name} onChange={(e) => changeIdentity({ ...identity, name: e.target.value })} error={identityErrors.name} />;
    } else if (question?.id === 'roll_number') {
      field = <Field big label="Roll number" hideLabel autoComplete="off" autoCapitalize="none" value={identity.roll_number} onChange={(e) => changeIdentity({ ...identity, roll_number: e.target.value })} error={identityErrors.roll_number} />;
    } else if (question?.id === 'played') {
      field = (
        <>
          <PlayerMatch identity={identity} onChange={(nextIdentity) => { changeIdentity(nextIdentity); setLanded((n) => n + 1); }} scope={scope} />
          {identityErrors.played && <p role="alert" className="m-0 text-cell text-fg">{identityErrors.played}</p>}
        </>
      );
    } else if (question?.card) {
      field = <MissingCard player={state.player} fill={fill} errors={fillErrors} only={[question.card]} onChange={fillChange} />;
    } else if (question) {
      field = <DetailsForm form={form} hostels={hostels} answers={answers} roll={roll} errors={errors} onChange={choiceChange} only={question.keys} />;
    }
    body = (
      <div className="grid gap-4">
        <QuestionDeck id={question?.id ?? 'ready'} ready={answered(question)}
          prompt={question ? question.prompt : 'Ready to register'} at={index} total={Math.max(1, questions.length)}
          direction={direction} moved={moved} onBack={back} onNext={advance} busy={busy}
          nextLabel={registers ? 'Register' : 'Continue'}
          disabled={registers && blocked} reason={registers && blocked ? 'Agree to the rules first' : undefined}
          footer={registers && rulesLine ? <div className="border-t border-rule pt-5">{rulesLine}</div> : null}>
          {field}
        </QuestionDeck>
        {failure && <p role="alert" className="m-0 text-cell text-fg">{failure}</p>}
        {draftSaved != null && (
          <p className="m-0 flex items-center gap-2 text-note text-fg-secondary" aria-live="polite">
            {draftSaved ? <><Check aria-hidden="true" className="size-3.5 text-accent" />Saved</> : 'Not saved'}
          </p>
        )}
      </div>
    );
  } else {
    body = <EmptyState body={w.phase === 'closed' ? 'Registration has closed.' : 'Registration opens soon.'} />;
  }

  // The editor carries its own live card, so the stage card steps aside while it is on screen.
  const editorShown = Boolean(state?.player && registered && formMode !== 'edit' && panel === 'card');
  return (
    <>
      <PageHead title="Registration" season />
      <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-10', !editorShown && 'laptop:grid-cols-[400px_minmax(0,1fr)] laptop:items-start laptop:gap-x-20')}>
        {!editorShown && (
          <aside aria-label="Your card">
            <CardStage chip={<WindowChip window={w} />} player={cardPlayer} position={position} jersey={jersey} foot={cardFoot} pulse={landed}
              openingKey={seasonScope.season?.id ? `registration-open:${seasonScope.season.id}:${user?.id ?? 'visitor'}` : null} />
          </aside>
        )}
        <div className={cn('min-w-0 laptop:pt-10', editorShown ? 'max-w-[1000px]' : 'max-w-[520px]')}>{body}</div>
      </div>
      {signed && state?.player && user && (
        <SigningMoment id={`signed:${seasonScope.season?.id}:${user.id}`} player={cardPlayer} position={position}
          line={`${seasonScope.divisionRecord?.name ?? ''} · ${seasonScope.season?.name ?? ''}`} onDone={onDone} />
      )}
    </>
  );
}
