# Super League design system

The foundations for the frontend redesign. Review them live at `/design` (public, unlinked, not indexed).
Product facts: [PRODUCT.md](PRODUCT.md). The values themselves are in `frontend/src/design/tokens.css`; this file
records the rules.

**Status (2026-11-30):** built and awaiting the owner's choice of identity option and review. Existing pages are
unchanged; each adopts the system in its own item.

## Identity options

Layout and behaviour are shared. Each option is a complete set of colour, display type and shape. A is the default
until the owner chooses; the other two blocks are then removed, and the chosen fonts move into `frontend/index.html`
(today only `/design` loads them).

| Option | Ground and accent | Display and body type | Shape |
| --- | --- | --- | --- |
| A | Navy, cyan | Anybody italic, Hanken Grotesk | 10px cards, 8px pills |
| B | Graphite, green | Anek Latin extra-wide upright, Anek Latin | 18px cards, round pills |
| C | Charcoal, orange | Mona Sans heavy italic, Mona Sans | 2px everywhere |

## Rules

- **Dark ground.** Readers are on phones, often at night matches. One accent per option, for the selected state,
  the primary action, scores, ranks' numbers and the qualifying line.
- **Aliases only.** Components use `surface-*`, `fg-*`, `accent`, `rule`, `division` and `live`, never a palette
  value or a hex colour. The one exception is the yellow card glyph in the scorer.
- **Red means live** (the dot and live time) or a destructive outline. The live dot never pulses, and turns grey
  when data is stale.
- **Display type** (`display`, `display-italic`) is for titles, numbers, tabs and buttons. Text is set in the body
  face. Numbers are tabular.
- **One primary action per area.**
- **Clubs** have a logo and a colour only: `club-backdrop` with a contrast gradient over text. No invented patterns.
- **Divisions** colour their own header tab (`divisions.primary_color`). Check it carries white text at 4.5:1.
- **Labels, sections and order** come from the season's configuration. Nothing the backend owns is hardcoded.
- No page gets its own visual language without a reason recorded here.

## Type, space and shape

Titles 28px (44px from laptop), statistics 48px, scores 24px, card titles 18px, body 16px, table cells 15px,
labels 13px, notes 12px. Page gutter 16px, 24px from tablet, 40px from laptop. Content is at most 1440px.
Touch targets are at least 44px. Radii come from the option.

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

- Contrast is tested for every option in `design/__tests__/tokens.test.js`: text at 4.5:1, the live dot at 3:1.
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
