/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The profile's registrations: each season the account registered for, with its status and the rules version it
// accepted, and the saved identity and contact. The roll number is corrected only through a request the organisers
// approve; the rest of the details are edited on the season's registration page.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi, useApi } from '../../hooks/useApi';
import { ErrorState, Skeleton } from '../../components/ui';
import { errorClass, fieldClass, fieldLabelClass, noticeClass, primaryClass, quietClass, secondaryClass } from '../../components/ui/controls';
import { sectionPath } from '../../lib/routes';

const STATUS = { draft: 'Not sent', review: 'In review', confirmed: 'Confirmed', refused: 'Refused', withdrawn: 'Withdrawn' };
const day = (value) => (value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null);

function Correction({ identity, open, onSent }) {
  const [editing, setEditing] = useState(false);
  const [roll, setRoll] = useState('');
  const [state, setState] = useState({ busy: false, error: '' });
  if (open) return <p className={noticeClass}>Your roll number correction to <b>{open.details?.roll_number}</b> is waiting for the organisers.</p>;
  if (!editing) return <button type="button" className={`${quietClass} justify-self-start`} onClick={() => setEditing(true)}>Correct my roll number</button>;
  const send = async (event) => {
    event.preventDefault();
    setState({ busy: true, error: '' });
    try {
      await fetchApi('/registration/identity-change', { method: 'POST', body: JSON.stringify({ rollNumber: roll.trim().toLowerCase() }) });
      setEditing(false);
      onSent();
    } catch (failure) { setState({ busy: false, error: failure.message }); }
  };
  return (
    <form onSubmit={send} className="grid grid-cols-1 gap-3">
      <label className={`grid gap-2 ${fieldLabelClass}`}>Correct roll number
        <input value={roll} onChange={(e) => setRoll(e.target.value)} placeholder={identity.roll_number} autoComplete="off" maxLength={30} className={`${fieldClass} normal-case`} />
      </label>
      {state.error && <p role="alert" className={errorClass}>{state.error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={state.busy || roll.trim().length < 3} className={primaryClass}>{state.busy ? 'Sending...' : 'Send to the organisers'}</button>
        <button type="button" className={secondaryClass} onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </form>
  );
}

export function MyRegistrations({ className }) {
  const request = useApi('/me/registrations');
  const [sent, setSent] = useState(false);
  const data = request.data?.data;
  let body;
  if (request.loading && !data) body = <Skeleton shape="row" count={2} label="Loading your registrations" />;
  else if (request.failure) body = <ErrorState thing="your registrations" onRetry={request.refetch} className="p-0" />;
  else if (!data?.applications.length && !data?.identity) body = <p className="m-0 text-base text-fg-muted">You have not registered for a season yet.</p>;
  else {
    const { applications, identity, correction } = data;
    body = <>
      {applications.length > 0 && <ul aria-label="Your seasons" className="m-0 grid list-none grid-cols-1 gap-2 p-0">{applications.map((a) => (
        <li key={a.id}>
          <Link to={sectionPath(a.season.division.slug, a.season.slug, 'registration')}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-input border border-rule px-4 py-3 text-fg no-underline hover:bg-surface-row-hover">
            <span className="min-w-0 break-words text-cell text-fg-secondary">{a.season.division.name} · {a.season.name}</span>
            <span className="row-span-2 text-label font-bold uppercase text-fg-secondary" aria-hidden="true">Open</span>
            <span className="display-italic text-card-title leading-none">{STATUS[a.status]}</span>
            <span className="col-span-2 text-note text-fg-muted">
              {[a.submitted_at && `Registered ${day(a.submitted_at)}`, a.rules?.version && `Rules version ${a.rules.version} accepted`].filter(Boolean).join(' · ')}
            </span>
          </Link>
        </li>
      ))}</ul>}
      {identity && <div className="grid grid-cols-1 gap-3">
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-cell">
          <dt className="text-fg-secondary">Name</dt><dd className="m-0 break-words">{identity.legal_name}</dd>
          <dt className="text-fg-secondary">Roll number</dt><dd className="m-0 break-words">{identity.roll_number}</dd>
          {identity.phone && <><dt className="text-fg-secondary">Mobile</dt><dd className="m-0">{identity.phone}</dd></>}
          {identity.hostel?.name && <><dt className="text-fg-secondary">Hostel</dt><dd className="m-0">{identity.hostel.name}</dd></>}
        </dl>
        {sent && !correction && <p role="status" className={noticeClass}>Sent. The organisers will check it.</p>}
        <Correction identity={identity} open={correction} onSent={() => { setSent(true); request.refetch(); }} />
      </div>}
    </>;
  }
  return (
    <section aria-label="Your registrations" className={`grid grid-cols-1 gap-4 ${className ?? ''}`}>
      <h2 className="display m-0 text-card-title">Your registrations</h2>
      {body}
    </section>
  );
}
