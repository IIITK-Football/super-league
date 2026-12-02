# SBB design system research

The design foundations item asks for research of the SBB design-system guide. Read on 2026-11-29: "Lyne", the Swiss
Federal Railways digital design system (digital.sbb.ch).

**Pages read:** under `/en/design-system/`: `getting-started/designing/`, `lyne/overview/`, `mobile/overview/`,
`lyne/design-tokens/color/`, `lyne/design-tokens/spacing/`, `lyne/design-tokens/grid/`, `lyne/components/button/`.

**Not reachable:** the site's English root answered HTTP 418, and there are no dedicated accessibility, typography or
motion pages. Those parts follow the project's own requirements and WCAG AA.

## What we take

| SBB | In this system |
|---|---|
| Components use purpose-named colour tokens, so a theme changes the token and not the component | `--color-surface-*`, `--color-fg-*`, `--color-accent`; a division's `primary_color` replaces `--color-division` |
| A fixed spacing scale, with a responsive part that grows by breakpoint | Tailwind's 4px scale; gutters of 16, 24 and 40px |
| Named breakpoints chosen from the content | phone, tablet from 640px, laptop from 960px, content at most 1200px |
| One primary button per area | The same rule for the gold button |
| A disabled control stays focusable (`aria-disabled`) and says why | `Button` with `disabled` and `reason` |
| Loading appears after 300ms, and further actions are blocked | `Skeleton` and the button spinner |
| Icon-only buttons carry a label | Header cells, steppers and slider arrows |
| The focus outline is redefined for the other ground | Gold on dark surfaces, near-black on the light header |

## Where we differ

SBB is a calm, light, wayfinding system. We borrow its structure and rules, never its look. Its four breakpoint tiers
are three here.
