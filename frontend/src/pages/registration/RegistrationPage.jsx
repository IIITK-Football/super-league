/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Check } from 'lucide-react';
import { scopeQuery, useLeague } from '../../context/LeagueContext';
import { useAuth } from '../../context/AuthContext';
import { fetchApi, useApi } from '../../hooks/useApi';
import { PageHead } from '../../components/site/PageHead';
import { Button, EmptyState, ErrorState, Field, Skeleton } from '../../components/ui';
import { CONTACT_KEYS, FIELD_KEYS, answerBody, POSITIONS, blankFill, cardBody, fillProblems, missingCard, answersFromApplication, emptyAnswers, problems, visibility } from '../../lib/registrationAnswers';
import { DetailsForm } from './DetailsForm';
import { PlayerMatch } from './PlayerMatch';
import { MissingCard } from './MissingCard';
import { canonicalAttributes } from '../../lib/playerCard';
import { CardEditor } from '../../components/players/CardEditor';
import { SigningMoment } from './SigningCard';
import { CardStage } from './CardStage';
import { QuestionDeck } from './QuestionDeck';
import { WindowChip } from './WindowChip';
import { ConfirmProvider, EditPanel, Facts, Row, RowList, useConfirm } from '../../components/admin/kit';
import { CaptainApplication } from './CaptainApplication';
import { TeamOffers } from './TeamOffers';

const ROLL = /^[a-z0-9]{3,30}$/i;
const capital = (text) => (text ? text[0].toUpperCase() + text.slice(1) : '');

function playedProblem(identity) {
  if (identity?.played === 'no') return '';
  if (identity?.played !== 'yes') return 'Pick one.';
  if (identity.claim?.id || (identity.cannotFind && identity.played_season?.trim() && identity.played_team?.trim())) return '';
  return 'Pick your player, or say which season and team.';
}

// Everything the page holds belongs to one account, so switching account (test mode, signing out and in) starts it afresh.
export function RegistrationPage() {
  const { user } = useAuth();
  const { seasonScope } = useLeague();
  return <ConfirmProvider><RegistrationFor key={`${user?.id ?? 'visitor'}:${scopeQuery(seasonScope)}`} /></ConfirmProvider>;
}

function RegistrationFor() {
  const { seasonScope } = useLeague();
  const { user, loading: authLoading } = useAuth();
  const location = useLocation();
  const confirm = useConfirm();
  const publicData = useApi('/registration');
  const me = useApi(user ? '/registration/me' : null);
  const scope = scopeQuery(seasonScope);
  const q = (path) => `${path}?${scope}`;

  const info = publicData.data?.success ? publicData.data.data : null;
  const state = me.data?.success ? me.data.data : null;
  const application = state?.application;
  const saved = state?.identity;
  const matchRequest = state?.requests?.find((request) => request.kind === 'played_before' && request.details?.pre_registration);
  const waitingForMatch = !state?.player && !state?.legacyPlayerFound && state?.requests?.some((request) => request.kind === 'played_before' && request.status === 'open');
  const matchRefused = matchRequest?.decision === 'refuse' && !state?.player;

  const [identity, setIdentity] = useState({ name: '', roll_number: '', played: '', claim: null, cannotFind: false, played_season: '', played_team: '' });
  const [answers, setAnswers] = useState(emptyAnswers);
  const [accepted, setAccepted] = useState(false);
  const [step, setStep] = useState('identity');
  const [historyDone, setHistoryDone] = useState(false);
  const [fill, setFill] = useState(blankFill);
  const [editingPortrait, setEditingPortrait] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fillErrors, setFillErrors] = useState({});
  const again = application?.draft?.resumed === true;
  const [plan, setPlan] = useState(null); // which steps this person actually has to answer
  const [errors, setErrors] = useState({});
  const [identityErrors, setIdentityErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [conflict, setConflict] = useState(false);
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
  const revision = useRef(null);
  const writes = useRef(Promise.resolve());
  const submitting = useRef(false); // a draft never races the submission it would overwrite

  // Restore a saved draft, or the details of the last season, once the account's state arrives.
  useEffect(() => {
    if (!state || !info?.form || hydrated.current) return;
    hydrated.current = true;
    revision.current = application?.revision ?? null;
    const draft = application?.draft;
    const last = state.last;
    // What the account already holds, and an earlier season's answers: nothing known is asked again.
    const held = {
      ...(saved ? { phone: saved.phone || '', hostel: saved.hostel_id || '' } : {}),
      ...(last ? { positions: (last.positions || []).filter((p) => POSITIONS.includes(p)).slice(0, 1), foot: last.foot || '', jersey: last.jersey == null ? '' : String(last.jersey) } : {}),
    };
    // The card is the source of the foot once the player has one.
    const cardFoot = state.player?.attributes?.bio?.preferredFoot;
    if (cardFoot) held.foot = String(cardFoot).toLowerCase();
    const previous = application?.submitted_at ? answersFromApplication(application) : {};
    const savedCustom = {};
    for (const question of info.form.questions) {
      const stored = state.savedQuestions?.find((old) => old.id === question.id);
      if (application?.form_version_id === info.form.id || (stored && JSON.stringify(stored) === JSON.stringify(question))) {
        savedCustom[question.id] = previous.custom?.[question.id];
      }
    }
    const draftAnswers = draft?.answers ?? {};
    const start = {
      ...emptyAnswers(), ...held, ...previous, ...draftAnswers,
      custom: { ...savedCustom, ...(draft?.formVersion === info.form.id ? draftAnswers.custom : {}) },
    };
    if (saved?.phone) start.phone = saved.phone;
    if (saved?.hostel_id) start.hostel = saved.hostel_id;
    if (held.foot && cardFoot) start.foot = held.foot;
    setAnswers(start);
    if (draft) setIdentity((i) => ({ ...i, ...(draft.identity || {}), roll_number: draft.identity?.roll_number || i.roll_number }));
    if (saved) setIdentity((i) => ({ ...i, roll_number: i.roll_number || saved.roll_number }));
    if (draft?.identity?.name) setIdentity((i) => ({ ...i, name: draft.identity.name }));
    // Only applicants who still need a player record answer the history question.
    const eligible = !state.player && !state.legacyPlayerFound;
    const rememberedHistory = draft?.identity?.played === 'no' && !matchRequest;
    if (matchRequest && !state.player) {
      setIdentity((i) => ({ ...i, played: 'yes', claim: null, cannotFind: false, played_season: '', played_team: '' }));
    }
    setHistoryDone(rememberedHistory);
    const rollNow = saved?.roll_number || draft?.identity?.roll_number || '';
    const seen = visibility(info.form, start, rollNow);
    const blank = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
    const askable = FIELD_KEYS.filter((k) => seen[k] && !(k === 'foot' && state.player) && blank(start[k]));
    const askedQuestions = info.form.questions.filter((q) => seen[q.id] && blank(start.custom?.[q.id]));
    const issues = problems(info.form, start, rollNow, info.hostels ?? []);
    // Someone without a player record names the player they will be; the card takes that name. A record waiting for
    // this account (legacy) or a locked identity already has one.
    const askName = !state.player && !state.legacyPlayerFound && !saved?.legal_name;
    const needIdentity = askName || !saved?.roll_number;
    const needDetails = missingCard(state.player, answers.positions?.[0]).any || askable.length > 0 || askedQuestions.length > 0 || Object.keys(issues).length > 0;
    // Fields the account already holds are not asked again; they are edited later under Your details.
    const hidden = FIELD_KEYS.filter((k) => !blank(start[k]) && !issues[k]);
    const answered = info.form.questions.filter((question) => !blank(start.custom[question.id]) && !issues[question.id]).map((question) => question.id);
    setPlan({ identity: needIdentity, details: needDetails, hidden, answered, rollKnown: Boolean(saved?.roll_number), askName });
    setStep(eligible && !rememberedHistory ? 'history' : needIdentity ? 'identity' : needDetails ? 'details' : 'review');
    setSub(0);
  }, [state, info, application, saved, matchRequest]);

  const fixed = Boolean(saved?.locked_at);
  const roll = fixed ? saved.roll_number : identity.roll_number || saved?.roll_number || '';
  const open = info?.window?.phase === 'open';
  const form = info?.form;
  const hostels = useMemo(() => info?.hostels ?? [], [info]);
  const registered = application && ['review', 'confirmed'].includes(application.status);
  const formMode = open && form && !registered && !editing ? 'new' : open && form && registered && editing ? 'edit' : null;
  const write = (action, data = {}) => {
    const pending = writes.current.then(async () => {
      const result = await fetchApi(q('/registration/write'), {
        method: 'POST', body: JSON.stringify({ action, data, revision: revision.current }),
      });
      revision.current = result.data?.revision ?? null;
      return result;
    });
    writes.current = pending.catch(() => {});
    return pending;
  };
  const saveDraft = () => write('draft', { identity, answers, formVersion: form?.id });

  // Drafts save to the server as the person answers, and do not count until submitted.
  useEffect(() => {
    if (formMode !== 'new' || step === 'history' || !touched.current) return undefined;
    const timer = setTimeout(async () => {
      if (submitting.current) return;
      try {
        await saveDraft();
        setDraftSaved(true);
      } catch (error) {
        setDraftSaved(false);
        if (error.status === 409) { setConflict(true); setFailure(error.message); }
      }
    }, 1200);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity, answers, formMode, step]);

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
    if (from === 'history') {
      const problem = playedProblem(identity);
      if (problem) { setIdentityErrors({ played: problem }); focusFirstError(); return; }
      await run(async () => {
        if (identity.played === 'yes') {
          await fetchApi(q('/registration/player-match'), {
            method: 'POST',
            body: JSON.stringify(identity.claim ? { player: identity.claim.id } : {
              season: identity.played_season.trim(), team: identity.played_team.trim(),
            }),
          });
          hydrated.current = false;
          await me.refetch();
          return;
        }
        await saveDraft();
        setDraftSaved(true);
        setHistoryDone(true);
        toStep(after('history'));
      });
    } else if (from === 'identity') {
      const found = identityProblems();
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
      const fillFound = fillProblems(fill, missingCard(state?.player, answers.positions?.[0]));
      setFillErrors(fillFound);
      if (Object.keys(found).length || Object.keys(fillFound).length) {
        // An error on a field that is not on screen must never leave the button silent.
        const hiddenFound = Object.keys(found).filter((k) => (plan?.hidden ?? []).includes(k) || (k === 'foot' && state?.player));
        if (hiddenFound.length) setFailure(found[hiddenFound[0]]);
        jumpTo('details', [...Object.keys(fillFound), ...Object.keys(found)]);
        focusFirstError(); return;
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
    try { await action(); } catch (error) {
      if (error.status === 409) setConflict(true);
      setFailure(error.message);
    } finally { setBusy(false); }
  };

  const submitNow = async (opts) => {
    if (eligibleToClaim && !historyDone) { toStep('history', 0, -1); return; }
    const foundIdentity = identityProblems();
    const found = problems(form, answers, roll, hostels);
    if ((!saved && !opts.identitySaved) || Object.keys(foundIdentity).length) { setIdentityErrors(foundIdentity); jumpTo('identity', Object.keys(foundIdentity), -1); focusFirstError(); return; }
    if (Object.keys(found).length) { setErrors(found); jumpTo('details', Object.keys(found), -1); setFailure(Object.values(found)[0]); focusFirstError(); return; }
    // Every part of the card is required (owner, 2026-12-13); it goes with the submission.
    const missing = missingCard(state?.player, answers.positions?.[0]);
    const foundCard = fillProblems(fill, missing);
    if (Object.keys(foundCard).length) { setFillErrors(foundCard); jumpTo('details', Object.keys(foundCard), -1); setFailure(Object.values(foundCard)[0]); return; }
    if (state?.rules && !accepted) { setFailure('Agree to the rules to register.'); return; }
    const body = {
      card: cardBody(fill, missing),
      identity: identity.played === 'yes' && eligibleToClaim
        ? { played_before: identity.claim ? { player_id: identity.claim.id } : { season: identity.played_season.trim(), team: identity.played_team.trim() } }
        : {},
      answers: answerBody(form, answers, roll),
      rulesVersion: state?.rules?.id,
    };
    const result = await write('submit', body);
    setFill(blankFill());
    await me.refetch();
    setSigned(result.data.status === 'confirmed');
  };
  const submit = (opts = {}) => run(async () => {
    submitting.current = true;
    try { await submitNow(opts); } finally { submitting.current = false; }
  });

  const saveEdit = () => run(async () => {
    const found = problems(form, answers, roll, hostels);
    if (Object.keys(found).length) { setErrors(found); focusFirstError(); return; }
    await write('edit', { answers: answerBody(form, answers, roll) });
    await me.refetch();
    setEditing(false);
    setPanel('details');
    setNotice('Your details are saved.');
  });

  const withdraw = async () => {
    if (!(await confirm({ title: 'Withdraw your registration?', body: 'You can register again while registration is open.', confirmLabel: 'Withdraw', danger: true }))) return;
    run(async () => { await write('withdraw'); hydrated.current = false; setPanel(null); await me.refetch(); });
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
  {
    // What the person is filling in shows on their card as they type it.
    const base = canonicalAttributes(cardPlayer.attributes);
    const stats = { ...(base.stats || {}) };
    for (const [key, v] of Object.entries(fill.stats)) if (/^[0-9]{1,2}$/.test(v) && Number(v) > 0) stats[key] = { ...(stats[key] || {}), total: Number(v) };
    cardPlayer.attributes = { ...base, stats, ...(fill.style ? { playStyle: fill.style } : {}), bio: { ...(base.bio || {}), ...(fill.foot ? { preferredFoot: fill.foot } : {}) } };
    if (/^[0-9]{1,2}$/.test(fill.rating) && Number(fill.rating) > 0) cardPlayer.overall_rating = Number(fill.rating);
    if (fill.portraitPreview) cardPlayer.image_url = fill.portraitPreview;
  }
  const position = (application?.positions || answers.positions)?.[0];
  const cardFoot = cardPlayer.attributes?.bio?.preferredFoot || footText;
  const jersey = application?.jersey != null && !formMode ? String(application.jersey) : answers.jersey;

  const hostelName = (id) => hostels.find((h) => h.id === id)?.name;

  // Every question this person is asked, one at a time, in the order of the steps.
  const questions = [];
  if (plan && form && eligibleToClaim && !historyDone) {
    questions.push({ id: 'played', step: 'history', keys: ['played'], prompt: 'Played here before?' });
  }
  if (plan?.identity && form) {
    if (plan.askName) questions.push({ id: 'name', step: 'identity', keys: ['name'], prompt: 'Name on your card' });
    if (!fixed && !plan.rollKnown) questions.push({ id: 'roll_number', step: 'identity', keys: ['roll_number'], prompt: 'Roll number' });
  }
  if (plan?.details && form) {
    // The card, for everyone: only what it lacks (a first-time applicant's foot is asked by the form below).
    const m = missingCard(state?.player, answers.positions?.[0]);
    if (m.foot) questions.push({ id: 'card-foot', step: 'details', card: 'foot', keys: ['foot'], prompt: 'Stronger foot' });
    if (m.style) questions.push({ id: 'card-style', step: 'details', card: 'style', keys: ['style'], prompt: 'Play style' });
    if (m.rating) questions.push({ id: 'card-rating', step: 'details', card: 'rating', keys: ['rating'], prompt: 'Overall rating' });
    if (m.stats.length) questions.push({ id: 'card-stats', step: 'details', card: 'stats', keys: m.stats.map(({ key }) => key), prompt: 'Rate your attributes' });
    if (m.portrait) questions.push({ id: 'card-portrait', step: 'details', card: 'portrait', keys: ['portrait'], prompt: 'Your portrait' });
    const v = visibility(form, answers, roll);
    const skip = ['residence', ...(plan?.hidden ?? []), ...(state?.player ? ['foot'] : [])];
    const PROMPTS = { phone: 'Mobile', residence: 'Where you stay', hostel: 'Hostel', positions: 'Position', foot: 'Stronger foot', jersey: 'Shirt number' };
    for (const key of FIELD_KEYS) if (v[key] && !skip.includes(key)) questions.push({ id: key, step: 'details', keys: [key], prompt: PROMPTS[key] });
    for (const q of form.questions) if (v[q.id] && !plan.answered?.includes(q.id)) questions.push({ id: q.id, step: 'details', keys: [q.id], prompt: q.label });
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
  if (conflict) return (
    <><PageHead title="Registration" season />
      <ErrorState problem={failure} onRetry={async () => {
        hydrated.current = false;
        touched.current = false;
        await me.refetch();
        setConflict(false);
        setFailure('');
      }} />
    </>
  );
  if (!info) return <><PageHead title="Registration" season /><ErrorState problem={publicData.failure?.message || 'Registration could not be loaded.'} onRetry={publicData.refetch} /></>;
  const w = info.window;
  if (!w || w.phase === 'unset') return <><PageHead title="Registration" season /><EmptyState body="Registration has not been scheduled for this season yet." /></>;

  const status = application && application.status !== 'draft' && !again ? application.status : null;
  // A step with nothing left to ask is passed over.
  const order = [
    questions.some((x) => x.step === 'history') && 'history',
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
  } else if (waitingForMatch && !registered) {
    body = (
      <div className="grid justify-items-start gap-4">
        <h2 className="display-italic m-0 text-prompt leading-[0.95] text-fg">Waiting for a player match</h2>
        <p className="m-0 max-w-[60ch] text-base text-fg-muted">An organiser will check your earlier player record. You can continue registration once they link it to your account.</p>
        <Button onClick={() => run(async () => { hydrated.current = false; await me.refetch(); })} loading={busy}>Check status</Button>
        {failure && <p role="alert" className="m-0 text-cell text-fg">{failure}</p>}
      </div>
    );
  } else if (status && !(matchRefused && open)) {
    // One layout for every outcome: where the registration stands, what happens next, and the person's details and card
    // as rows that open a sheet. Nothing on the page moves when one opens.
    const refused = status === 'refused';
    // What the organisers have to settle: a roll number another account holds, or which earlier player this person is.
    const checking = state?.requests?.find((r) => r.status === 'open' && r.kind !== 'correction')?.kind;
    const closes = w.closes_at ? new Date(w.closes_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : null;
    const heading = { confirmed: 'You\'re registered.', review: 'Almost there.', refused: 'Not accepted.', withdrawn: 'Withdrawn.' }[status];
    const lines = {
      confirmed: [open && closes ? `You can change your details until registration closes on ${closes}.` : 'Registration has closed.'],
      review: [
        checking === 'roll_conflict' ? 'Another account already uses your roll number.' : 'We could not match you to your earlier player on our own.',
        'Please contact the organisers to finish your registration. You registered on time, so your registration stands while they sort it out.',
      ],
      refused: [application.refusal_reason || 'Your registration was not accepted.', 'If this is a mistake, contact the organisers.'],
      withdrawn: [open ? 'You can register again while registration is open.' : 'Registration has closed.'],
    }[status];
    const summary = [
      saved?.roll_number?.toUpperCase(),
      application.positions?.[0],
      application.foot && `${capital(application.foot)} foot`,
      application.jersey != null && `#${application.jersey}`,
      hostelName(application.hostel_id),
    ].filter(Boolean).join(' · ');
    const close = () => { setPanel(null); setNotice(''); setCorrection(null); };
    body = (
      <div className="grid gap-8">
        <div role="status" className="grid gap-3">
          <p className="m-0 text-label font-bold uppercase text-fg-secondary">{[seasonScope.divisionRecord?.name, seasonScope.season?.name].filter(Boolean).join(' · ')}</p>
          <h2 className="display-italic m-0 text-prompt leading-[0.95] text-fg laptop:text-h1">{heading}</h2>
          {lines.map((text) => <p key={text} className="m-0 max-w-[60ch] text-base text-fg-muted">{text}</p>)}
        </div>
        {failure && !panel && <p role="alert" className="m-0 text-cell text-fg">{failure}</p>}
        {!registered && open && (
          <div><Button variant="primary" loading={busy} onClick={() => run(async () => { await write('resume'); hydrated.current = false; setPlan(null); setPanel(null); await me.refetch(); })}>{refused ? 'Correct and register again' : 'Register again'}</Button></div>
        )}
        {registered && (
          // One list: details, card, rules, then captaincy and the team once they apply.
          <div className="grid">
            <RowList label="Your details and card">
              <Row title="Your details" meta={summary || null} onOpen={() => { setNotice(''); setPanel('details'); }} />
              {state?.player && <Row title="Your card" meta="Name, portrait, ratings and play style" onOpen={() => { setNotice(''); setPanel('card'); }} />}
              {state?.rules && !seasonScope.registrationOnly && <Row title="Rules" meta="Read the season's rules" to={location.pathname.replace(/\/registration\/?$/, '/rules')} />}
            </RowList>
            {status === 'confirmed' && (
              <CaptainApplication key={scope} endpoint={q('/registration/captain')} open={open} enabled={w.captain_applications} />
            )}
            {status === 'confirmed' && (w.teaming_open || w.phase === 'closed' ||
              (w.teaming_closes_at && new Date(w.teaming_closes_at).getTime() <= Date.now())) && (
              <TeamOffers key={scope} endpoint={q('/registration/offers')} placeEndpoint={q('/registration/place')} player={cardPlayer} position={position} />
            )}
          </div>
        )}
        <EditPanel id="registration-details" title="Your details" open={registered && panel === 'details' && formMode !== 'edit'} onClose={close}
          notice={notice} error={panel === 'details' ? failure : ''}
          footer={correction == null ? <>
            {open && <Button variant="primary" onClick={() => { setNotice(''); startEdit(); }}>Edit</Button>}
            <Button variant="danger" onClick={withdraw} loading={busy}>Withdraw</Button>
          </> : null}>
          <Facts items={[
            saved?.roll_number && ['Roll number', saved.roll_number.toUpperCase()],
            application.positions?.[0] && ['Position', application.positions[0]],
            application.foot && ['Foot', capital(application.foot)],
            application.jersey != null && ['Shirt number', `#${application.jersey}`],
            application.phone && ['Mobile', `•• ${String(application.phone).slice(-4)}`],
            hostelName(application.hostel_id) && ['Hostel', hostelName(application.hostel_id)],
          ]} />
          {saved && (correction != null ? (
            <div className="grid gap-4">
              <Field label="Correct roll number" value={correction} onChange={(e) => setCorrection(e.target.value)} />
              <p className="-mt-2 m-0 text-note text-fg-secondary">An organiser checks the change before it is used.</p>
              <div className="flex flex-wrap gap-3"><Button variant="primary" onClick={requestCorrection} loading={busy}>Send to the organisers</Button><Button onClick={() => setCorrection(null)}>Cancel</Button></div>
            </div>
          ) : <div><button type="button" onClick={() => setCorrection(saved.roll_number)} className="press min-h-target text-cell text-fg-secondary underline underline-offset-4 hover:text-fg">Wrong roll number?</button></div>)}
        </EditPanel>
        <EditPanel id="registration-edit" title="Edit your details" open={formMode === 'edit'} onClose={() => setEditing(false)} dirty
          error={formMode === 'edit' ? failure : ''}
          footer={<><Button variant="primary" onClick={saveEdit} loading={busy}>Save changes</Button><Button onClick={() => setEditing(false)}>Cancel</Button></>}>
          {formMode === 'edit' && <DetailsForm form={form} hostels={hostels} answers={answers} roll={roll} errors={errors} onChange={changeAnswers} />}
        </EditPanel>
        {state?.player && (
          <EditPanel id="registration-card" title="Your card" open={registered && panel === 'card'} onClose={close}>
            <CardEditor player={state.player} position={application.positions?.[0]} onSaved={me.refetch} />
          </EditPanel>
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
    const registers = step !== 'history' && (!question || (lastOfStep && after(step) === 'review'));
    const sendsMatch = question?.id === 'played' && identity.played === 'yes';
    // An answer that belongs on the card shows there at once; the card pulses where it stands.
    const land = () => setLanded((n) => n + 1);
    // Store the confirmed portrait under the account before advancing registration.
    const choosePortrait = async (file) => {
      setUploading(true); setFillErrors({}); setFailure('');
      try {
        const png = file;
        const form = new FormData();
        form.append('image', png);
        const result = await fetchApi(q('/registration/portrait'), { method: 'POST', body: form });
        if (fill.portraitPreview) URL.revokeObjectURL(fill.portraitPreview);
        setFill((f) => ({ ...f, portrait: result.data.imageUrl, portraitPreview: URL.createObjectURL(png) }));
        setLanded((n) => n + 1);
        return true;
      } catch (error) {
        setFillErrors({ portrait: `Your portrait did not upload: ${String(error.message).replace(/\.$/, '')}. Try again.` });
        return false;
      } finally { setUploading(false); }
    };
    const fillChange = (nextFill) => { setFill(nextFill); setFillErrors({}); setLanded((n) => n + 1); if (nextFill.foot) setAnswers((a) => ({ ...a, foot: nextFill.foot.toLowerCase() })); };
    const choiceChange = (nextAnswers) => {
      const picked = nextAnswers.positions?.[0];
      if ((picked && picked !== answers.positions[0]) || (nextAnswers.foot && nextAnswers.foot !== answers.foot)) land();
      changeAnswers(nextAnswers);
    };
    // On Continue a typed answer that shows on the card (the number, the name) lands there.
    const sendTyped = () => {
      if ((question?.id === 'jersey' && answers.jersey) || (question?.id === 'name' && identity.name.trim())) land();
    };
    // Continue checks this question only; the last question of a step checks and saves the whole step, as before.
    const advance = () => {
      if (busy || uploading || editingPortrait) return;
      setFailure('');
      if (!question || step === 'review') { submit({ identitySaved: true }); return; }
      if (!lastOfStep) {
        const found = question.step === 'identity'
          ? identityProblems()
          : question.card ? fillProblems(fill, missingCard(state.player, answers.positions?.[0])) : problems(form, answers, roll, hostels);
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
      if (x.id === 'played') return !playedProblem(identity);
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
          {matchRefused && <p className="m-0 text-cell text-fg-secondary">The organiser could not confirm your match. Check your player or enter your earlier team and season.</p>}
          <PlayerMatch identity={identity} onChange={(nextIdentity) => { changeIdentity(nextIdentity); setLanded((n) => n + 1); }} scope={scope} lockedYes={matchRefused} />
          {identityErrors.played && <p role="alert" className="m-0 text-cell text-fg">{identityErrors.played}</p>}
        </>
      );
    } else if (question?.card) {
      field = <MissingCard player={state.player} fill={fill} errors={fillErrors} only={[question.card]} onChange={fillChange} uploading={uploading} onPortrait={choosePortrait} onEditingChange={setEditingPortrait} portraitCard={{ player: cardPlayer, position, jersey, foot: cardFoot }} />;
    } else if (question) {
      field = <DetailsForm form={form} hostels={hostels} answers={answers} roll={roll} errors={errors} onChange={choiceChange} only={question.keys} />;
    }
    body = (
      <div className="grid gap-4">
        <QuestionDeck id={question?.id ?? 'ready'} ready={answered(question)} editingPortrait={editingPortrait}
          prompt={question ? question.prompt : 'Ready to register'} at={index} total={Math.max(1, questions.length)}
          direction={direction} moved={moved} onBack={back} onNext={advance} busy={busy}
          nextLabel={registers ? 'Register' : sendsMatch ? 'Send for review' : 'Continue'}
          disabled={editingPortrait || uploading || (registers && blocked) || (sendsMatch && !answered(question))}
          reason={editingPortrait ? 'Finish editing your portrait first' : uploading ? 'Your portrait is uploading' : registers && blocked ? 'Agree to the rules first' : undefined}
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

  const showCard = !editingPortrait && (!user || (!waitingForMatch && step !== 'history'));
  return (
    <>
      <PageHead title="Registration" season />
      <div className={`grid grid-cols-[minmax(0,1fr)] gap-10 ${showCard ? 'laptop:grid-cols-[400px_minmax(0,1fr)] laptop:items-start laptop:gap-x-20' : ''}`}>
        {showCard && <aside aria-label="Your card">
          <CardStage large={!user || Boolean(status)} chip={<WindowChip window={w} />} player={cardPlayer} position={position} jersey={jersey} foot={cardFoot} pulse={landed}
            openingKey={seasonScope.season?.id ? `registration-open:${seasonScope.season.id}:${user?.id ?? 'visitor'}` : null} />
        </aside>}
        <div className="min-w-0 max-w-[520px] laptop:pt-10">{body}</div>
      </div>
      {signed && state?.player && user && (
        <SigningMoment id={`signed:${seasonScope.season?.id}:${user.id}`} player={cardPlayer} position={position}
          line={`${seasonScope.divisionRecord?.name ?? ''} · ${seasonScope.season?.name ?? ''}`} onDone={onDone} />
      )}
    </>
  );
}
