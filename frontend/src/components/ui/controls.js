// The design system's control styles, for native elements in forms that keep their own behaviour. They match Field and
// Button, so a form looks the same whichever it uses.
export const fieldClass = 'min-h-[50px] w-full rounded-input border border-surface-input bg-surface-input px-4 text-base font-normal normal-case tracking-normal text-fg placeholder:text-fg-muted focus-visible:border-accent disabled:opacity-55';
export const fieldLabelClass = 'text-label font-bold uppercase text-fg-secondary';
export const primaryClass = 'display inline-flex min-h-target items-center justify-center gap-2 rounded-tray border border-accent bg-accent px-6 py-2 text-base text-fg-on-accent transition-colors hover:border-accent-hover hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-55';
export const secondaryClass = 'display inline-flex min-h-target items-center justify-center gap-2 rounded-pill border border-rule bg-transparent px-5 py-2 text-base text-fg hover:bg-surface-row-hover disabled:cursor-not-allowed disabled:opacity-55';
export const quietClass = 'inline-flex min-h-target items-center text-label font-bold uppercase text-fg-secondary hover:text-fg';
export const errorClass = 'm-0 rounded-input border border-danger p-3 text-cell text-fg';
export const noticeClass = 'm-0 rounded-input border border-accent p-3 text-cell text-fg';
