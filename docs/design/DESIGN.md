# Super League design system

The foundations for the frontend redesign. Review them live at `/design` (public, unlinked, not indexed).
Product facts: [PRODUCT.md](PRODUCT.md). The values themselves are in `frontend/src/design/tokens.css`; this file
records the rules.

**Status (2026-11-30):** built; **nothing is chosen yet**. The owner rejected three two-tone looks (and blue and
orange) and asked for more options with full palettes. Existing pages are unchanged; each adopts the system in its
own item. Dark grounds only.

## Options on `/design`

Colour, font and shape are chosen separately and held in the address (`?palette=&font=&shape=`). The defaults
(Emerald, Extra wide, Soft) are only defaults. After the choice, the other blocks are removed and the chosen font
moves into `frontend/index.html` (today only `/design` loads the fonts).

| Palette | Main | Greys | Success | Warning | Highlight |
| --- | --- | --- | --- | --- | --- |
| Emerald | emerald | green | emerald | lemon | plum |
| Pitch | pitch green | neutral | pitch | gold | lemon |
| Lime | lime | olive | lime | gold | magenta |
| Plum | plum | purple | emerald | lemon | lime |
| Magenta | magenta | neutral | emerald | lemon | lime |
| Crimson | crimson | warm | emerald | lemon | plum (live uses lemon) |
| Lemon | lemon | neutral | emerald | plum | magenta |
| Trophy | gold | warm | pitch green | plum | pitch green |

Danger and live are red unless noted.

- **Fonts:** Extra wide (Anek Latin), Wide italic (Anybody, Hanken Grotesk), Heavy italic (Mona Sans), Condensed
  (Big Shoulders, Archivo).
- **Shapes:** Soft (10px cards), Sharp (2px), Round (18px cards, round pills).

## Colour system

Method: [Building your color palette](https://refactoringui.com/previews/building-your-color-palette/) (Refactoring
UI). `design/palettes.css` holds every ramp as fixed OKLCH values, shades 100 to 900: five greys and nine colours.
Each was set base first (500), then the edges, then the gaps, with chroma falling towards both ends. No colour is
generated at runtime; add no shade without a reason recorded here. No blue and no orange.

| Job | Alias | Where |
| --- | --- | --- |
| Primary | `accent`, `accent-text` | primary action, selection, division tab, scores, cut line, focus |
| Success | `success` | wins, positive goal difference, saved |
| Danger | `danger` | losses, errors, removing |
| Warning | `warning` | draws, stale data |
| Highlight | `highlight` | rank 1, fantasy, news categories |
| Live | `live` | the dot and its badge |

Club colours and logos, and `divisions.primary_color`, are league data and are shown as stored.

## Rules

- **Aliases only.** Components never use a ramp or a hex value.
- **Colour never carries meaning alone:** form shows W, D or L; goal difference is signed; live says "Live".
- Tinted notices use their own `-bg` and `-fg` pair.
- The live dot never pulses, and turns grey when data is stale.
- **Display type** (`display`, `display-italic`) is for titles, numbers, tabs and buttons. Text is set in the body
  face. Numbers are tabular.
- **One primary action per area.**
- **Clubs** have a logo and a colour only: `club-backdrop` with a contrast gradient over text. No invented patterns.
- **Labels, sections and order** come from the season's configuration. Nothing the backend owns is hardcoded.
- No page gets its own visual language without a reason recorded here.

## Type, space and shape

Titles 28px (44px from laptop), statistics 48px, scores 24px, card titles 18px, body 16px, table cells 15px,
labels 13px, notes 12px. Page gutter 16px, 24px from tablet, 40px from laptop. Content is at most 1440px.
Touch targets are at least 44px. Radii come from the shape.

## Breakpoints

| Tier | From | Layout |
| --- | --- | --- |
| Phone | 0 | One column; tabs wrap; Now bar on two lines; sheets full screen; short club names |
| Tablet (`sm`) | 640px | Now bar on one line; story list under the slider; two columns of team boards; sheets anchored right (480px) |
| Laptop (`laptop`) | 960px | Story list beside the slider; two spotlights, three team boards; full result cards |

New components use `sm:` and `laptop:`, never `md:` or `lg:` (the older pages' tiers). The scorer is a 480px column
at every width.

## Components

`frontend/src/components/ui/` (import from its `index.js`): RegionBar, Sheet, NowBar, SectionHead, Footer,
LeagueTable, ResultCard, Leaderboard, LeaderRow, Spotlight, NewsSlider, Showcase, PillTabs, DayStepper, Button,
Field, SeasonSelect, Crest, LiveDot, Skeleton, EmptyState, ErrorState, StaleNote. The player card is the existing
`FutCard`, with a `size`.

## States

- Loading, empty, error and stale appear inside the frame of what they stand for; one failed request never blanks a
  page. Skeletons have the final boxes and are drawn after 300ms. A button's spinner also waits 300ms.
- An error says what could not load and offers "Try again" (`useApi`'s `failure` and `refetch`). A denial explains
  itself and offers no retry.
- Live data older than 15 seconds shows a StaleNote and disables recording, with the reason.
- A disabled control stays focusable and gives its reason.

## Motion

One authored moment: the home Showcase. At rest the footage fills the screen; scrolling brings the header down and,
on phones, turns the footage upright; once docked it stays docked. Elsewhere only hover: a 100ms row tint and a
600ms picture zoom. With reduced motion the showcase starts docked and transitions stop.

## Accessibility

- Contrast is tested for every palette in `design/__tests__/tokens.test.js`: text at 4.5:1, the live dot and focus
  at 3:1. Colour-vision deficiencies have not been simulated yet.
- Focus is a 2px accent outline (dark on the light header).
- Tabs: arrows, Home and End. News: left and right arrows. Sheets: focus moves in and stays, Escape closes and
  returns focus. Focusing the hidden showcase header docks it.

## Sources

- Structure and interaction rules (two token tiers, loading delay, focusable disabled controls, one primary
  action): the SBB Lyne design system.
- Layout patterns: the project's mockup workshop. Its colour, type and shape values were copied from another
  organisation's site and are deliberately **not** used.
- `frontend/public/design-footage.avif` is a frame of the league's own footage, supplied by the owner; stored on its
  side, and shown upright by the Showcase.
