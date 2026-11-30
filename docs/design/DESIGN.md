# Super League design system

The foundations for the frontend redesign. Review them live at `/design` (public, unlinked, not indexed).
Product facts: [PRODUCT.md](PRODUCT.md). The values themselves are in `frontend/src/design/tokens.css`; this file
records the rules.

**Status (2026-11-30):** one look, awaiting the owner's review of the division page. The owner rejected generated
palette, font and shape variants ("the designs reek of AI") and asked for the mockup's restraint: black
and few colours. A volt green was rejected; the owner chose a warm gold. Existing pages are unchanged; each adopts the system in its own
item.

## Direction

The project's mockup is the reference for structure, composition and restraint. The colour values and sizes here are
Super League's own, not measurements of another organisation's site.

## Colour

| Colour | Use |
| --- | --- |
| Near-black `#0b0b0b`, black sheets, darker footer | grounds |
| Neutral greys with no tint | cards, rules, secondary text, the light header |
| White | text and table figures |
| Warm gold `#f0b94a` (hover `#f6cb75`) | selected tab and division, primary button, key numbers, qualifying line, focus |
| Faint grey `#222222` | hovered, selected and own rows, cards and controls. A hovered row also takes a 1px gold line below; its ground never takes a colour (mint was rejected) |
| Red `#ff4f45` | the selected division on the header (near-black text), live dot, errors, removing |
| Card yellow | the yellow card glyph only |

No other colour. **No design colour comes from a crest or a photo:** layout and hierarchy must read with plain
initials circles, and a leader card looks the same whatever the club. Crests only identify a club. A division's
`primary_color` still colours its own header tab, as stored. The header follows the mockup closely (owner,
2026-11-30): a full-width light grey bar, black rules and a solid red selected tab.
Colour never carries meaning alone: form shows W, D or L (a win is bold), goal difference is signed, live says
"Live".

## Rules

- Components use the token names only, never a hex value.
- Display type (`display`, `display-italic`) is Archivo, wide and heavy: italic for titles and numbers, upright for
  tabs and buttons. Text is Archivo at normal width. Numbers are tabular.
- One primary action per area.
- Clubs have a logo and a colour only, used to identify them. No invented artwork.
- Labels, sections and order come from the season's configuration.
- A new type size must be added to `utils/cn.js` as well, or merging classes drops it.
- No page gets its own visual language without a reason recorded here.

## Type, space and shape

Titles 28px (46px from laptop), statistics 48px, scores 24px, card titles 18px, body 16px, table cells 15px,
labels 13px, notes 12px. Page gutter 16px, 24px from tablet, 40px from laptop. Content is at most 1200px including the gutters.
Touch targets are at least 44px. Cards 6px, buttons 10px, pills round.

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

One authored moment: the home Showcase, shown on every division. It plays one stitched HLS video stored sideways,
muted and looping, opening at the next of its configured start times on each visit; it pauses out of view or in a
hidden tab, shows nothing on top during the opening, and offers pause once docked. With reduced motion or data saver
it shows the poster and a play button.
The opening fills the whole screen, including behind the browser's bars and a notch. When the browser refuses to
autoplay (an iPhone in Low Power Mode), the video itself stays paused on its first frame (never a separate still), and playback starts at the reader's first tap, click or
key (Safari accepts nothing else: scrolling and hovering cannot start it). Until the video has started, a large glass play button sits
in the middle (also for reduced motion and data saver), and Safari's own small button is hidden. Once started, the
control is a small corner button after docking. Glass is used for that large button only; no animated-image stand-in is used (owner, 2026-11-30). Until the home video item adds the dictator's settings, one existing clip and
fixed times stand in. At rest the footage fills the screen; scrolling brings the header down and,
on phones, turns the footage upright; once docked it stays docked, with the same elements, so nothing jumps.

The header gets out of the way: after the live bar has scrolled out of view it slides away while scrolling down and
returns on any upward scroll. It always shows at the top of the page and when it holds keyboard focus. The live bar
scrolls with the page and is never pinned.
 Elsewhere only hover: a 100ms row tint and a
600ms picture zoom. With reduced motion the showcase starts docked and transitions stop.

## Accessibility

- Contrast is tested in `design/__tests__/tokens.test.js`: text at 4.5:1, the live dot at 3:1. Colour-vision
  deficiencies have not been simulated yet.
- Focus is a 2px gold outline (dark on the light header).
- Tabs: arrows, Home and End. News: left and right arrows. Sheets: focus moves in and stays, Escape closes and
  returns focus. Focusing the hidden showcase header docks it.

## Sources

- Structure and interaction rules (two token tiers, loading delay, focusable disabled controls, one primary
  action): the SBB Lyne design system.
- Layout patterns: the project's mockup workshop. Its colour, type and shape values were copied from another
  organisation's site and are deliberately **not** used.
- `frontend/public/design-footage.avif` is a frame of the league's own footage, supplied by the owner: the video's
  poster.
