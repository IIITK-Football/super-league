/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Sign-in access: which email domains and single addresses may create an account or move one to a new address. The
// rules are enforced by Auth itself; this page only manages them. Taking one away never touches an existing account.
import { useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, Choices, Field } from '../ui';
import { EmptyState, ErrorState, Skeleton } from '../ui/states';
import AuditHistory from './AuditHistory';
import { EditPanel, Facts, Notice, PageHeader, Row, RowList, Section, useConfirm } from './kit';

const ENDPOINT = '/admin/signin-access';
const KINDS = [{ value: 'domain', label: 'Domain' }, { value: 'email', label: 'One address' }];
const kindName = { domain: 'Domain', email: 'Address' };
const added = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });

function AddPanel({ restricted, onClose, onSaved }) {
  const confirm = useConfirm();
  const [kind, setKind] = useState('domain');
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    if (saving) return;
    if (!value.trim()) { setError(kind === 'domain' ? 'Enter a domain such as college.edu, or a pattern such as *.ac.in.' : 'Enter a full email address.'); return; }
    setSaving(true);
    setError('');
    try {
      const rule = { kind, value: value.trim(), ...(restricted ? { restricted: true } : {}) };
      if (restricted) {
        const { data: count } = await fetchApi(ENDPOINT, { method: 'POST', body: JSON.stringify({ ...rule, preview: true }) });
        if (!(await confirm({
          title: 'Restrict ' + rule.value + '?',
          body: `${count} existing ${count === 1 ? 'account will' : 'accounts will'} lose sign-in access. New sign-ups will also be blocked.`,
          confirmLabel: 'Restrict sign-in', danger: true,
        }))) return;
      }
      await fetchApi(ENDPOINT, { method: 'POST', body: JSON.stringify(rule) });
      if (restricted) { onSaved('Sign-in restricted for ' + rule.value + '.'); return; }
      onSaved(kind === 'domain' ? 'Accounts on ' + value.trim().replace(/^@/, '') + ' can now sign up.' : value.trim() + ' can now sign up.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <EditPanel open title={restricted ? 'Restrict sign-in' : 'Allow sign-ups'} onClose={() => { if (!saving) onClose(); }} dirty={value !== ''} error={error}
      footer={<Button variant="primary" loading={saving} onClick={save}>{restricted ? 'Review restriction' : 'Allow'}</Button>}>
      <Choices label={restricted ? 'Restrict' : 'Allow'} choices={KINDS} value={kind} onChange={(next) => { setKind(next); setError(''); }} />
      <Field label={kind === 'domain' ? 'Domain' : 'Email address'} type={kind === 'domain' ? 'text' : 'email'} autoCapitalize="none" autoComplete="off" spellCheck={false}
        value={value} onChange={(event) => setValue(event.target.value)} placeholder={kind === 'domain' ? 'college.edu or *.ac.in' : 'name@example.com'} />
      <p className="m-0 text-cell text-fg-secondary">
        {restricted ? 'This rule applies to existing accounts and new sign-ups. A domain can include a wildcard such as *.ac.in.' : kind === 'domain' ? 'Everyone with an address on this domain can sign up, with a password or with Google. A * matches any part of a name: *.ac.in lets in every .ac.in address.' : 'Only this address can sign up. Use it for a guest.'}
      </p>
    </EditPanel>
  );
}

function RulePanel({ rule, onClose, onRemoved }) {
  const confirm = useConfirm();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const remove = async () => {
    const what = rule.value;
    const action = rule.restricted ? 'Remove restriction' : 'Stop allowing';
    if (!(await confirm({
      title: action + ' for ' + what + '?',
      body: rule.restricted ? 'Matching accounts can sign in again unless another restriction applies.' : 'People who already have an account keep it and can still sign in. New sign-ups and email changes to ' + what + ' are refused.',
      confirmLabel: action, danger: true,
    }))) return;
    setSaving(true);
    setError('');
    try {
      await fetchApi(ENDPOINT + '/' + rule.id, { method: 'DELETE' });
      onRemoved(rule.restricted ? 'Restriction removed for ' + what + '.' : what + ' is no longer allowed. Existing accounts are unchanged.');
    } catch (failure) {
      setError(failure.message);
      setSaving(false);
    }
  };
  return (
    <EditPanel open title={rule.value} onClose={() => { if (!saving) onClose(); }} error={error}
      footer={<Button variant="danger" loading={saving} onClick={remove}>{rule.restricted ? 'Remove restriction' : 'Stop allowing'}</Button>}>
      <Facts items={[['Type', kindName[rule.kind]], ['Added', added.format(new Date(rule.created_at))]]} />
    </EditPanel>
  );
}

export default function SigninAccess() {
  const [rules, setRules] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [panel, setPanel] = useState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchApi(ENDPOINT + '?includeRestricted', { signal: controller.signal }).then((answer) => {
      if (!controller.signal.aborted) setRules(answer.data);
    }).catch((failure) => {
      if (!controller.signal.aborted) setLoadError(failure.message);
    });
    return () => controller.abort();
  }, [reload]);

  const done = (message) => { setPanel(null); setNotice(message); setReload((count) => count + 1); };
  const header = <PageHeader title="Sign-in access" meta="Manage who can sign up and which accounts are blocked from signing in."
    action={rules && <Button variant="primary" onClick={() => { setNotice(''); setPanel({ add: true }); }}>Allow sign-ups</Button>} />;

  if (!rules) {
    return <div className="grid min-w-0 gap-6">{header}{
      loadError ? <ErrorState thing="the sign-in rules" problem={loadError} onRetry={() => { setLoadError(''); setReload((count) => count + 1); }} />
        : <Skeleton shape="table" label="Loading the sign-in rules" />
    }</div>;
  }

  const allowed = rules.filter((rule) => !rule.restricted);
  const restricted = rules.filter((rule) => rule.restricted);

  return (
    <div className="grid min-w-0 gap-6">
      {header}
      <Notice>{notice}</Notice>
      <Section title="Allowed">
        {allowed.length === 0
          ? <EmptyState body="Nobody can sign up right now. Allow a domain or an address to let people in." />
          : <RowList label="Allowed domains and addresses">
            {allowed.map((rule) => <Row key={rule.id} title={rule.value} aside={kindName[rule.kind]} label={rule.value}
              onOpen={() => { setNotice(''); setPanel({ rule }); }} />)}
          </RowList>}
      </Section>
      <Section title="Restricted" action={<Button variant="secondary" onClick={() => { setNotice(''); setPanel({ add: true, restricted: true }); }}>Restrict sign-in</Button>}>
        {restricted.length === 0
          ? <EmptyState body="No sign-in restrictions." />
          : <RowList label="Restricted domains and addresses">
            {restricted.map((rule) => <Row key={rule.id} title={rule.value} aside={kindName[rule.kind]}
              label={rule.value} onOpen={() => { setNotice(''); setPanel({ rule }); }} />)}
          </RowList>}
      </Section>
      <Section title="History"><AuditHistory only="signin_access_rules" key={reload} /></Section>
      {panel?.add && <AddPanel restricted={panel.restricted} onClose={() => setPanel(null)} onSaved={done} />}
      {panel?.rule && <RulePanel rule={panel.rule} onClose={() => setPanel(null)} onRemoved={done} />}
    </div>
  );
}
