/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { scopeQuery, useLeague } from '../../context/LeagueContext';
import { useAuth } from '../../context/AuthContext';
import { fetchApi, useApi } from '../../hooks/useApi';
import { PageHead } from '../../components/site/PageHead';
import { RulesBlocks } from '../../components/rules/RulesBlocks';
import { Button, EmptyState, ErrorState, Field, Skeleton } from '../../components/ui';
import { cn } from '../../utils/cn';
import { CONTACT_KEYS, FIELD_KEYS, answerBody, answersFromApplication, countdown, emptyAnswers, problems, visibility } from '../../lib/registrationAnswers';
import { DetailsForm, KnownDetails } from './DetailsForm';
import { PlayerMatch } from './PlayerMatch';
import { CardEditor } from '../../components/players/CardEditor';
import { SigningCard, SigningMoment } from './SigningCard';

const caption = 'text-label font-bold uppercase text-fg-secondary';
const when = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ROLL = /^[a-z0-9]{3,30}$/i;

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

// The state of the season's registration at broadcast scale: what it is, and how long is left.
function StatusBand({ window: w, compact = false, headcount = 0 }) {
  const target = w.phase === 'open' ? w.closes_at : w.phase === 'upcoming' ? w.opens_at : null;
  const now = useNow(Boolean(target));
  const left = target ? countdown(target, now) : null;
  const heading = { open: 'Registration is open', upcoming: 'Registration opens soon', closed: 'Registration has closed', unset: 'Registration is not scheduled' }[w.phase];
  return (
    <section aria-label="Registration status" className="mb-8 grid gap-2 border-b border-outline pb-6">
      <p className={cn(caption, 'm-0')}>{heading}</p>
      {left ? (
        <p className={cn('display-italic m-0 leading-none tabular-nums text-accent', compact ? 'text-card-title' : 'text-h1 laptop:text-stat')} aria-label={`${left.days} days and ${left.clock}`}>
          {left.days > 0 && <>{left.days}<span className="text-card-title text-fg-secondary">d </span></>}{left.clock}
        </p>
      ) : <p className={cn('display-italic m-0 leading-none text-fg', compact ? 'text-card-title' : 'text-h1 laptop:text-stat')}>{w.phase === 'closed' ? 'Closed' : '—'}</p>}
      <p className="m-0 text-cell text-fg-secondary">
        {w.phase === 'open' && `Closes ${when(w.closes_at)}. Nothing is accepted after that.`}
        {w.phase === 'upcoming' && `Opens ${when(w.opens_at)} and closes ${when(w.closes_at)}.`}
        {w.phase === 'closed' && `It closed ${when(w.closes_at)}. Players who did not register are out of this season.`}
        {headcount > 0 && w.phase !== 'unset' && <span className="text-fg"> {headcount} {headcount === 1 ? 'player has' : 'players have'} signed.</span>}
      </p>
    </section>
  );
}

// One step: a summary with Edit when finished, the whole step when open.
function Step({ number, title, summary, open, done, onEdit, children }) {
  return (
    <section aria-label={title} className="border-b border-rule py-5">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="display m-0 flex items-baseline gap-3 text-card-title text-fg">
          <span className="tabular-nums text-fg-secondary">{number}</span>{title}
        </h2>
        {!open && done && <button type="button" onClick={onEdit} className="display min-h-target text-pill text-accent hover:text-accent-hover">Edit</button>}
      </div>
      {!open && done && summary && <p className="mt-1 mb-0 text-cell text-fg-secondary">{summary}</p>}
      {open && <div className="mt-5 grid gap-6">{children}</div>}
    </section>
  );
}

// The rules text is read only when the person asks for it.
function RulesReader() {
  const { data, loading, refetch } = useApi('/rules');
  if (loading) return <Skeleton shape="article" label="Loading the rules" />;
  if (!data?.success) return <ErrorState problem="The rules could not be loaded." onRetry={refetch} />;
  return <div className="max-h-[60vh] overflow-y-auto"><RulesBlocks blocks={data.data.rules?.blocks ?? []} /></div>;
}

// The page opens on the person: their name and card, and what the account already knows about them.
function Welcome({ state, saved, season, phase, signed = false }) {
  const player = state?.player;
  const first = (text) => String(text || '').trim().split(/\s+/)[0] || '';
  const name = player ? `${player.first_name} ${player.last_name}`.trim()
    : first(state?.account?.nickname) || first(saved?.legal_name) || first(state?.account?.real_name);
  const last = player?.seasons?.[0];
  const career = state?.career;
  const line = [last && `${last.team} · ${last.season}`, career?.goals > 0 && `${career.goals} ${career.goals === 1 ? 'goal' : 'goals'}`, career?.assists > 0 && `${career.assists} ${career.assists === 1 ? 'assist' : 'assists'}`].filter(Boolean).join(' · ');
  const lead = player
    ? signed ? `You are signed for ${season}. Make the card yours below.` : `Your card is ready for ${season}.${phase === 'open' ? ' Check your details and sign.' : ''}`
    : state?.legacyPlayerFound ? 'We found your earlier player record. It is linked to your account when you sign.'
      : 'Your card fills in as you answer. We remember what you tell us, so next season is one tap.';
  return (
    <section aria-label="Welcome" className="mb-8 grid min-w-0 gap-2">
      <h2 className={cn(name ? 'display m-0 text-card-title text-fg-secondary' : 'display-italic m-0 text-h1 leading-none text-fg')}>{player ? 'Welcome back,' : name ? 'Welcome,' : 'Let\u2019s get you signed.'}</h2>
      {name && <p className="display-italic m-0 min-w-0 text-h1 leading-none text-accent [overflow-wrap:anywhere]">{name}.</p>}
      {line && <p className={cn(caption, 'm-0')}>{line}</p>}
      <p className="m-0 max-w-[60ch] text-base text-fg-muted">{lead}</p>
    </section>
  );
}

const REFUSALS = {
  review: ['In review', 'An organiser is confirming your identity. You are registered on time, and nothing more is needed from you.'],
  confirmed: ['Confirmed', 'You are registered. Teams are formed after registration closes.'],
  refused: ['Not accepted', null],
  withdrawn: ['Withdrawn', 'You have withdrawn from this season.'],
};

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

  const [identity, setIdentity] = useState({ legal_name: '', roll_number: '', played: '', claim: null, cannotFind: false, played_season: '', played_team: '' });
  const [changingContact, setChangingContact] = useState(false);
  const [answers, setAnswers] = useState(emptyAnswers);
  const [accepted, setAccepted] = useState(false);
  const [step, setStep] = useState('identity');
  const [plan, setPlan] = useState(null); // which steps this person actually has to answer
  const [editCard, setEditCard] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [errors, setErrors] = useState({});
  const [identityErrors, setIdentityErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [editing, setEditing] = useState(false);
  const [draftNote, setDraftNote] = useState('');
  const [correction, setCorrection] = useState(null);
  const [signed, setSigned] = useState(false);
  const hydrated = useRef(false);
  const touched = useRef(false);

  // Restore a saved draft, or the details of the last season, once the account's state arrives.
  useEffect(() => {
    if (!state || !info?.form || hydrated.current) return;
    hydrated.current = true;
    const draft = application?.status === 'draft' ? application.draft : null;
    const last = state.last;
    // What the account already holds, and an earlier season's answers: nothing known is asked again.
    const held = {
      ...(saved ? { phone: saved.phone || '', residence: saved.residence || '', hostel: saved.hostel_id || '' } : {}),
      ...(last ? { positions: last.positions || [], foot: last.foot || '', jersey: last.jersey == null ? '' : String(last.jersey) } : {}),
    };
    const start = draft
      ? { ...emptyAnswers(), ...held, ...(draft.answers || {}), custom: { ...(draft.answers?.custom || {}) } }
      : { ...emptyAnswers(), ...held };
    setAnswers(start);
    if (draft) setIdentity((i) => ({ ...i, ...(draft.identity || {}) }));
    if (saved) setIdentity((i) => ({ ...i, legal_name: i.legal_name || saved.legal_name, roll_number: i.roll_number || saved.roll_number }));
    // The steps this person has to answer: identity when it is not on record (or they may have played before), the
    // details when the form asks something the account does not hold.
    const eligible = !state.player && !state.legacyPlayerFound;
    const needIdentity = !saved || (eligible && !saved.locked_at);
    const rollNow = saved?.roll_number || draft?.identity?.roll_number || '';
    const seen = visibility(info.form, start, rollNow);
    const blank = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
    const askable = FIELD_KEYS.filter((k) => seen[k] && !(k === 'foot' && state.player) && blank(start[k]));
    const askedQuestions = info.form.questions.filter((q) => seen[q.id] && blank(start.custom?.[q.id]));
    const needDetails = askable.length > 0 || askedQuestions.length > 0 || Object.keys(problems(info.form, start, rollNow, info.hostels ?? [])).length > 0;
    setPlan({ identity: needIdentity, details: needDetails });
    setStep(needIdentity ? 'identity' : needDetails ? 'details' : state.rules ? 'rules' : 'review');
  }, [state, info, application, saved]);

  const fixed = Boolean(saved?.locked_at);
  const roll = fixed ? saved.roll_number : identity.roll_number || saved?.roll_number || '';
  const open = info?.window?.phase === 'open';
  const form = info?.form;
  const hostels = useMemo(() => info?.hostels ?? [], [info]);
  const registered = application && ['review', 'confirmed'].includes(application.status);
  const formMode = open && form && !registered && !editing ? 'new' : open && form && registered && editing ? 'edit' : null;

  // Drafts save to the server as the person types, and do not count until submitted.
  useEffect(() => {
    if (formMode !== 'new' || !touched.current) return undefined;
    const timer = setTimeout(async () => {
      try {
        await fetchApi(q('/registration/draft'), { method: 'PUT', body: JSON.stringify({ identity, answers }) });
        setDraftNote('Draft saved. It does not count until you submit.');
      } catch { setDraftNote('Your draft could not be saved.'); }
    }, 1200);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity, answers, formMode]);

  const changeAnswers = (next) => { touched.current = true; setAnswers(next); setErrors({}); };
  const changeIdentity = (next) => { touched.current = true; setIdentity(next); setIdentityErrors({}); };

  const identityProblems = () => {
    if (fixed) return {};
    const found = {};
    if (identity.legal_name.trim().length < 2) found.legal_name = 'Enter your full legal name.';
    if (!ROLL.test(identity.roll_number.trim())) found.roll_number = 'Enter your roll number, letters and digits only.';
    return found;
  };

  const focusFirstError = () => setTimeout(() => document.querySelector('[aria-invalid="true"], fieldset [role="alert"]')?.closest('fieldset, div')?.querySelector('input, select, textarea, button')?.focus(), 0);

  const eligibleToClaim = Boolean(state && !state.player && !state.legacyPlayerFound);
  const saveDetails = (body) => fetchApi('/me/details', { method: 'PUT', body: JSON.stringify(body) });

  const next = async (from) => {
    if (from === 'rules') { setStep('review'); return; }
    if (from === 'identity') {
      const found = identityProblems();
      if (eligibleToClaim && !identity.played) found.played = 'Tell us if you have played before.';
      if (identity.played === 'yes' && !identity.claim && !(identity.cannotFind && identity.played_season.trim() && identity.played_team.trim())) found.played = 'Pick your player, or say which season and team.';
      setIdentityErrors(found);
      if (Object.keys(found).length) { focusFirstError(); return; }
      setBusy(true); setFailure('');
      try {
        if (!fixed) await saveDetails({ identity: { legal_name: identity.legal_name, roll_number: identity.roll_number } });
        await me.refetch();
        setStep(after('identity'));
      } catch (error) { setFailure(error.message); } finally { setBusy(false); }
    } else if (from === 'details') {
      const found = problems(form, answers, roll, hostels);
      setErrors(found);
      if (Object.keys(found).length) { focusFirstError(); return; }
      const v = visibility(form, answers, roll);
      if (CONTACT_KEYS.some((k) => v[k])) {
        setBusy(true); setFailure('');
        try {
          await saveDetails({ contact: { phone: answers.phone || null, hostel_id: answers.hostel || null } });
          await me.refetch();
        } catch (error) { setFailure(error.message); setBusy(false); return; }
        setBusy(false);
      }
      setStep(after('details'));
    } else {
      setStep('review');
    }
  };

  const run = async (action) => {
    setBusy(true); setFailure(''); setNotice('');
    try { await action(); } catch (error) { setFailure(error.message); } finally { setBusy(false); }
  };

  const submit = () => run(async () => {
    const foundIdentity = identityProblems();
    const found = problems(form, answers, roll, hostels);
    if (!saved || Object.keys(foundIdentity).length) { setIdentityErrors(foundIdentity); setStep('identity'); focusFirstError(); return; }
    if (Object.keys(found).length) { setErrors(found); setStep('details'); focusFirstError(); return; }
    if (state?.rules && !accepted) { setStep('rules'); setFailure('Accept the rules to continue.'); return; }
    const body = {
      identity: identity.played === 'yes' && eligibleToClaim
        ? { played_before: identity.claim ? { player_id: identity.claim.id } : { season: identity.played_season.trim(), team: identity.played_team.trim() } }
        : {},
      answers: answerBody(form, answers, roll),
      rulesVersion: state?.rules?.id,
    };
    const result = await fetchApi(q('/registration/submit'), { method: 'POST', body: JSON.stringify(body) });
    await me.refetch();
    setSigned(result.data.status === 'confirmed');
  });

  const saveEdit = () => run(async () => {
    const found = problems(form, answers, roll, hostels);
    if (Object.keys(found).length) { setErrors(found); focusFirstError(); return; }
    await fetchApi(q('/registration/me'), { method: 'PUT', body: JSON.stringify({ answers: answerBody(form, answers, roll) }) });
    await me.refetch();
    setEditing(false);
    setNotice('Your changes are saved.');
  });

  const withdraw = () => {
    if (!window.confirm('Withdraw your registration? You can register again while registration is open.')) return;
    run(async () => { await fetchApi(q('/registration/me'), { method: 'DELETE' }); hydrated.current = false; await me.refetch(); });
  };

  const requestCorrection = () => run(async () => {
    await fetchApi('/registration/identity-change', { method: 'POST', body: JSON.stringify({ legalName: correction.legal_name, rollNumber: correction.roll_number }) });
    setCorrection(null);
    setNotice('Your correction was sent to the organisers. Your registration keeps the details on record until they approve it.');
    await me.refetch();
  });

  const startEdit = () => { setAnswers(answersFromApplication(application)); setErrors({}); setEditing(true); };
  const onDone = useCallback(() => setSigned(false), []);

  // The card: filled in as the person answers.
  const names = (identity.legal_name || saved?.legal_name || '').trim().split(/\s+/).filter(Boolean);
  const cardPlayer = state?.player
    ? { ...state.player, attributes: state.player.attributes || {} }
    : { first_name: names.slice(0, -1).join(' ') || names[0] || '', last_name: names.length > 1 ? names.at(-1) : '', attributes: answers.foot ? { bio: { preferredFoot: answers.foot[0].toUpperCase() + answers.foot.slice(1) } } : {}, overall_rating: null };
  const position = (application?.positions || answers.positions)?.[0];

  if (publicData.loading || (user && me.loading && !state) || authLoading) {
    return <><PageHead title="Registration" season /><Skeleton shape="card" count={2} label="Loading registration" /></>;
  }
  if (!info) return <><PageHead title="Registration" season /><ErrorState problem={publicData.failure?.message || 'Registration could not be loaded.'} onRetry={publicData.refetch} /></>;
  const w = info.window;
  if (!w || w.phase === 'unset') return <><PageHead title="Registration" season /><EmptyState body="Registration has not been scheduled for this season yet." /></>;

  const status = application && application.status !== 'draft' ? REFUSALS[application.status] : null;
  const identityDone = Boolean(saved) || step !== 'identity';
  const stepIs = (name) => step === name;
  const order = [plan?.identity && 'identity', plan?.details && 'details', state?.rules && 'rules', 'review'].filter(Boolean);
  const after = (name) => order[order.indexOf(name) + 1] || 'review';
  const numberOf = (name) => String(order.indexOf(name) + 1);
  // Contact on the account is shown as saved rows when it still satisfies this season's form.
  const contactKnown = Boolean(saved && (saved.phone || saved.hostel_id) && form
    && !Object.keys(problems(form, answers, roll, hostels)).some((k) => CONTACT_KEYS.includes(k)));
  // Answers the database already holds from an earlier registration are shown as known, never typed into a field.
  const earlier = state?.last;
  const seasonKnown = Boolean(earlier && form && !application && Object.keys(problems(form, answers, roll, hostels)).every((k) => CONTACT_KEYS.includes(k)));
  const footLabel = answers.foot ? answers.foot[0].toUpperCase() + answers.foot.slice(1) : '';
  const knownRows = [
    ...(contactKnown ? [['Mobile', answers.phone], ['Hostel', hostels.find((h) => h.id === answers.hostel)?.name]] : []),
    ...(seasonKnown ? [['Positions', answers.positions.join(' / ')], ['Foot', footLabel], ['Shirt', answers.jersey]] : []),
  ].filter(([, v]) => v);
  const hiddenKeys = changingContact ? [] : [...(contactKnown ? CONTACT_KEYS : []), ...(seasonKnown ? ['positions', 'foot', 'jersey'] : [])];

  const goChange = (identityToo = false) => {
    setChangingContact(true);
    setPlan((p) => ({ ...p, details: true, identity: p.identity || identityToo }));
    setStep(identityToo ? 'identity' : 'details');
  };
  const hostelName = hostels.find((h) => h.id === answers.hostel)?.name;
  const seenNow = form ? visibility(form, answers, roll) : {};
  const reviewRows = [
    ['Name', identity.legal_name || saved?.legal_name, fixed ? null : () => goChange(true)],
    ['Roll number', roll, fixed ? null : () => goChange(true)],
    ...(seenNow.phone ? [['Mobile', answers.phone, () => goChange()]] : []),
    ...(seenNow.hostel ? [['Hostel', hostelName, () => goChange()]] : []),
    ...(seenNow.positions ? [['Positions', answers.positions.join(' / ') || 'Not set', () => goChange()]] : []),
    ...(seenNow.foot && !state?.player ? [['Foot', footLabel || 'Not set', () => goChange()]] : []),
    ...(seenNow.jersey ? [['Shirt', answers.jersey || 'Not set', () => goChange()]] : []),
    ...(form?.questions ?? []).filter((q) => seenNow[q.id]).map((q) => [q.label, [].concat(answers.custom?.[q.id] ?? 'Not answered').join(', '), () => goChange()]),
    ...(state?.player ? [['Card', [state.player.display_name || `${state.player.first_name} ${state.player.last_name}`.trim(), state.player.overall_rating ? `OVR ${state.player.overall_rating}` : null, state.player.attributes?.bio?.preferredFoot].filter(Boolean).join(' · '), () => setEditCard(true)]] : []),
  ].filter(([, v]) => v !== undefined && v !== '');

  let body;
  if (!user) {
    body = (
      <div className="grid gap-4">
        <p className="m-0 max-w-[60ch] text-base text-fg-muted">Sign in with your institute email to register. Your answers are private to you and the organisers.</p>
        <div><Button variant="primary" href="/login" state={{ from: location }} arrow>Sign in to register</Button></div>
      </div>
    );
  } else if (formMode === 'edit') {
    body = (
      <Step number="" title="Edit your details" open>
        <DetailsForm form={form} hostels={hostels} answers={answers} roll={roll} errors={errors} onChange={changeAnswers} />
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={saveEdit} loading={busy}>Save changes</Button>
          <Button onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      </Step>
    );
  } else if (status) {
    const [label, text] = status;
    body = (
      <div className="grid gap-6">
        <div className="grid gap-2" role="status">
          <p className={cn(caption, 'm-0')}>Your registration</p>
          <p className="display-italic m-0 text-h1 leading-none text-fg laptop:text-stat">{label}</p>
          <p className="m-0 max-w-[60ch] text-base text-fg-muted">{application.status === 'refused' ? application.refusal_reason : text}</p>
          <p className="m-0 text-note text-fg-secondary">Submitted {when(application.submitted_at)}</p>
        </div>
        {registered && (
          <dl className="m-0 grid gap-3 text-cell">
            {[['Name on record', saved?.legal_name], ['Roll number', saved?.roll_number], ['Mobile', application.phone], ['Hostel', hostels.find((h) => h.id === application.hostel_id)?.name]]
              .filter(([, v]) => v).map(([k, v]) => <div key={k} className="grid grid-cols-[9rem_1fr] gap-3"><dt className={caption}>{k}</dt><dd className="m-0 text-fg">{v}</dd></div>)}
          </dl>
        )}
        {notice && <p role="status" className="m-0 text-cell text-fg">{notice}</p>}
        {failure && <p role="alert" className="m-0 text-cell text-fg">{failure}</p>}
        <div className="flex flex-wrap gap-3">
          {registered && open && <Button variant="primary" onClick={startEdit}>Edit my details</Button>}
          {registered && <Button variant="danger" onClick={withdraw} loading={busy}>Withdraw</Button>}
          {!registered && open && <Button variant="primary" onClick={() => { hydrated.current = false; setPlan(null); setNotice(''); me.refetch(); }}>{application.status === 'refused' ? 'Correct and resubmit' : 'Register again'}</Button>}
        </div>
        {registered && state?.player && (
          <section aria-label="Your card" className="grid gap-6 border-t border-rule pt-6">
            <h2 className="display m-0 text-card-title text-fg">Make your card yours</h2>
            <CardEditor player={state.player} position={application.positions?.[0]} onSaved={me.refetch} />
          </section>
        )}
        {registered && saved && (
          correction ? (
            <div className="grid max-w-[480px] gap-4 border-t border-rule pt-5">
              <p className="m-0 text-cell text-fg-secondary">Corrections go to the organisers. Your registration keeps the details on record until they approve it.</p>
              <Field label="Legal name" value={correction.legal_name} onChange={(e) => setCorrection({ ...correction, legal_name: e.target.value })} />
              <Field label="Roll number" value={correction.roll_number} onChange={(e) => setCorrection({ ...correction, roll_number: e.target.value })} />
              <div className="flex gap-3"><Button variant="primary" onClick={requestCorrection} loading={busy}>Send correction</Button><Button onClick={() => setCorrection(null)}>Cancel</Button></div>
            </div>
          ) : <div><button type="button" onClick={() => setCorrection({ legal_name: saved.legal_name, roll_number: saved.roll_number })} className="display min-h-target text-pill text-accent hover:text-accent-hover">Request a correction to my name or roll number</button></div>
        )}
      </div>
    );
  } else if (formMode === 'new') {
    body = (
      <div>
        {plan?.identity && <Step number={numberOf('identity')} title={state?.player ? 'Confirm your name and roll number' : 'What should we call you on the card?'} open={stepIs('identity')} done={identityDone} onEdit={() => setStep('identity')}
          summary={`${saved?.legal_name || identity.legal_name} · ${saved?.roll_number || identity.roll_number}`}>
          {fixed ? (
            <div className="grid gap-1 border border-rule p-4">
              <p className="m-0 text-base text-fg">{saved.legal_name}</p>
              <p className="m-0 text-cell text-fg-secondary">{saved.roll_number}</p>
              <p className="m-0 text-note text-fg-secondary">On record with the organisers.</p>
            </div>
          ) : (
            <>
              <Field label="Full legal name" autoComplete="name" value={identity.legal_name} onChange={(e) => changeIdentity({ ...identity, legal_name: e.target.value })} error={identityErrors.legal_name} />
              <Field label="Roll number" autoComplete="off" autoCapitalize="none" value={identity.roll_number} onChange={(e) => changeIdentity({ ...identity, roll_number: e.target.value })} error={identityErrors.roll_number} />
              <p className="-mt-3 m-0 text-note text-fg-secondary">We remember this, so you are only asked once.</p>
            </>
          )}
          {eligibleToClaim && <PlayerMatch identity={identity} onChange={changeIdentity} scope={scope} />}
          {identityErrors.played && <p role="alert" className="m-0 text-cell text-fg">{identityErrors.played}</p>}
          <div><Button variant="primary" onClick={() => next('identity')} loading={busy}>Continue</Button></div>
        </Step>}
        {plan?.details && <Step number={numberOf('details')} title="Your details" open={stepIs('details')} done={order.indexOf(step) > order.indexOf('details')} onEdit={() => setStep('details')}
          summary={[answers.phone, hostels.find((h) => h.id === answers.hostel)?.name, answers.positions.join(' / ')].filter(Boolean).join(' · ')}>
          {knownRows.length > 0 && !changingContact && <KnownDetails rows={knownRows} onChange={() => setChangingContact(true)} />}
          <DetailsForm form={form} hostels={hostels} answers={answers} roll={roll} errors={errors} onChange={changeAnswers} hide={[...hiddenKeys, ...(state?.player ? ['foot'] : [])]} />
          {failure && stepIs('details') && <p role="alert" className="m-0 text-cell text-fg">{failure}</p>}
          <div><Button variant="primary" onClick={() => next('details')} loading={busy}>Continue</Button></div>
        </Step>}
        {state?.rules && (
          <Step number={numberOf('rules')} title="The rules" open={stepIs('rules')} done={order.indexOf(step) > order.indexOf('rules')} onEdit={() => setStep('rules')} summary={accepted ? `Accepted version ${state.rules.version}` : 'Not accepted yet'}>
            <button type="button" onClick={() => setShowRules(!showRules)} aria-expanded={showRules} className="display min-h-target w-fit text-pill text-accent hover:text-accent-hover">{showRules ? 'Hide the rules' : `Read the rules (version ${state.rules.version})`}</button>
            {showRules && <RulesReader />}
            <label className="flex min-h-target items-center gap-3 text-base text-fg"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="size-5" /> I have read and accept the rules</label>
            <div><Button variant="primary" onClick={() => next('rules')} disabled={!accepted} reason={accepted ? undefined : 'Accept the rules to continue'}>Continue</Button></div>
          </Step>
        )}
        <Step number={numberOf('review')} title="Check and sign" open={stepIs('review')} done={false}>
          <p className="m-0 max-w-[60ch] text-base text-fg-muted">This is your card and what we will register. Change anything that is not right, then sign.</p>
          {editCard && state?.player ? (
            <div className="grid gap-4">
              <CardEditor player={state.player} position={answers.positions[0]} onSaved={me.refetch} saveLabel="Save my card" />
              <div><Button onClick={() => setEditCard(false)}>Done with my card</Button></div>
            </div>
          ) : (
            <dl className="m-0 grid gap-3 text-cell">
              {reviewRows.map(([label, value, change]) => (
                <div key={label} className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-baseline gap-3 border-b border-rule pb-3">
                  <dt className={caption}>{label}</dt>
                  <dd className="m-0 min-w-0 break-words text-fg">{value}</dd>
                  {change ? <button type="button" onClick={change} className="display min-h-target text-pill text-accent hover:text-accent-hover">Change</button> : <span />}
                </div>
              ))}
            </dl>
          )}
          {failure && <p role="alert" className="m-0 text-cell text-fg">{failure}</p>}
          <div className="grid gap-2">
            <div><Button variant="primary" onClick={submit} loading={busy}>Sign for {info.season}</Button></div>
            <p className="m-0 text-note text-fg-secondary">You can edit your details until registration closes.</p>
            {draftNote && <p className="m-0 text-note text-fg-secondary">{draftNote}</p>}
          </div>
        </Step>
        {failure && !stepIs('review') && <p role="alert" className="mt-4 mb-0 text-cell text-fg">{failure}</p>}
      </div>
    );
  } else {
    body = <EmptyState body={w.phase === 'closed' ? 'Registration has closed. Players who did not register are out of this season.' : `Registration opens ${when(w.opens_at)}.`} />;
  }

  return (
    <>
      <PageHead title="Registration" season />
      <Welcome state={state} saved={saved} season={info.season} phase={w.phase} signed={Boolean(registered)} />
      <StatusBand window={w} compact={Boolean(status)} headcount={info.headcount} />
      {(() => {
        // The editor carries its own live card, so the side card steps aside while it is on screen.
        const editorShown = Boolean(state?.player && ((registered && formMode !== 'edit') || (stepIs('review') && editCard)));
        return (
          <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-8', !editorShown && 'laptop:grid-cols-[260px_minmax(0,1fr)] laptop:gap-12')}>
            {!editorShown && <aside aria-label="Your card" className="grid justify-items-start laptop:justify-items-center"><SigningCard player={cardPlayer} position={position} /></aside>}
            <div className={cn('min-w-0', editorShown ? 'max-w-[1000px]' : 'max-w-[720px]')}>{body}</div>
          </div>
        );
      })()}
      {signed && state?.player && user && (
        <SigningMoment id={`signed:${seasonScope.season?.id}:${user.id}`} player={cardPlayer} position={position}
          line={`${seasonScope.divisionRecord?.name ?? ''} · ${seasonScope.season?.name ?? ''}`} onDone={onDone} />
      )}
    </>
  );
}
