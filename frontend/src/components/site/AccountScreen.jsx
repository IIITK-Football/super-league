/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useImmersiveMeta } from '../../hooks/useImmersiveMeta';

// Sign-in, password and first-visit screens: the league on its stage, the task beside it (under it on phones).
export function AccountScreen({ title, intro, back = { to: '/', label: 'Back' }, children }) {
  useImmersiveMeta();
  return (
    <div className="sl-root grid min-h-screen bg-surface-page laptop:grid-cols-[1fr_1fr]">
      <header className="stage flex flex-col justify-between gap-6 px-gutter py-6 sm:px-gutter-md laptop:px-gutter-lg laptop:py-12">
        {back ? <Link to={back.to} className="inline-flex min-h-target w-fit items-center gap-2 text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg"><ArrowLeft aria-hidden="true" className="size-4" />{back.label}</Link> : <span />}
        <p aria-hidden="true" className="display-italic m-0 text-h1-lg leading-[0.95] laptop:text-[96px]">Super<br />League</p>
        <span aria-hidden="true" className="hidden h-[3px] w-24 bg-accent laptop:block" />
      </header>
      <main className="flex items-start justify-center px-gutter py-8 sm:px-gutter-md laptop:items-center laptop:px-gutter-lg">
        <div className="grid w-full max-w-[420px] grid-cols-[minmax(0,1fr)] gap-4">
          <div>
            <h1 className="display-italic m-0 text-balance text-h1 leading-tight">{title}</h1>
            {intro && <p className="m-0 mt-2 text-base text-fg-muted">{intro}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
