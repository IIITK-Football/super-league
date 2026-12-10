// The design system's control styles, for native elements in forms that keep their own behaviour. The button styles are
// Button's own (one source), so a form looks and presses the same whichever it uses. Prefer Button: it keeps focus when
// disabled and says why, and keeps its label while it works.
import { BUTTON_BASE, VARIANTS } from './Button';

export const fieldClass = 'min-h-[50px] w-full rounded-input border border-surface-input bg-surface-input px-4 text-base font-normal normal-case tracking-normal text-fg placeholder:text-fg-muted focus-visible:border-accent disabled:opacity-55';
export const fieldLabelClass = 'text-label font-bold uppercase text-fg-secondary';
const NATIVE_DISABLED = 'disabled:cursor-not-allowed disabled:opacity-55';
export const primaryClass = `${BUTTON_BASE} ${VARIANTS.primary} ${NATIVE_DISABLED}`;
export const secondaryClass = `${BUTTON_BASE} ${VARIANTS.secondary} ${NATIVE_DISABLED}`;
export const quietClass = 'inline-flex min-h-target items-center text-label font-bold uppercase text-fg-secondary hover:text-fg';
export const errorClass = 'm-0 rounded-input border border-danger p-3 text-cell text-fg';
export const noticeClass = 'm-0 rounded-input border border-accent p-3 text-cell text-fg';
