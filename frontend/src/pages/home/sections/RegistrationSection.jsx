/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// While the season's registration is open: the time left and the way in. Nothing at all before it opens, after it
// closes or while the request is out, so the home page never shows a stale invitation.
import { useAuth } from '../../../context/AuthContext';
import { useApi } from '../../../hooks/useApi';
import { Button } from '../../../components/ui';
import { WindowChip } from '../../registration/WindowChip';
import { Block } from './Frame';

const SIGNED = ['confirmed', 'review'];

export function RegistrationSection({ href }) {
  const { user } = useAuth();
  const registration = useApi('/registration');
  const w = registration.data?.data?.window;
  const open = w?.phase === 'open';
  const mine = useApi(open && user ? '/registration/me' : null);
  if (!open) return null;
  const signed = SIGNED.includes(mine.data?.data?.application?.status);
  return (
    <Block>
      <div aria-label="Registration" role="region"
        className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-card border border-rule bg-surface-card p-5 shadow-(--elevation-1) sm:p-6">
        <div className="grid min-w-0 gap-3">
          <h2 className="display-italic m-0 text-prompt leading-[0.95] text-fg">{signed ? 'You’re registered' : 'Registration is open'}</h2>
          <div><WindowChip window={w} /></div>
        </div>
        <Button variant="primary" href={href} arrow>{signed ? 'Your registration' : 'Register'}</Button>
      </div>
    </Block>
  );
}
