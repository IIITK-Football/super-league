# Super League design system

The foundations for the frontend redesign. Review them live at `/design` (public, unlinked, not indexed).
Product facts: [PRODUCT.md](PRODUCT.md). The values themselves are in `frontend/src/design/tokens.css`; this file
records the rules.

**Status (2026-11-30):** built and awaiting the owner's sign-off. The owner rejected generated palette, font and shape
variants ("the designs reek of AI") and a volt green, then settled the colour, header, hover and home opening below.
Every page except the World Cup archive now uses these tokens: the public pages are built from the parts here, while the
account and workspace screens take the colours, type and shapes. The home page (`/`) is the `/design` division page itself (`pages/home/DivisionHome.jsx`); other existing pages adopt the
system in their own items. On 2026-11-30 the owner said they are very pleased with this home page: keep its look,
make no major revisions, and only fit it to what comes next. A new home section is a file in `pages/home/sections/`.

## Direction

The project's mockup is the reference for structure, composition and restraint. The colour values and sizes here are
Super League's own, not measurements of another organisation's site.

## Colour

| Colour | Use |
| --- | --- |
| Near-black `#0b0b0b`, black sheets, darker footer | grounds |
| Neutral greys with no tint | cards, rules, secondary text |
| White | text and table figures |
| Ice blue `#99d9d9` (hover `#bdeaea`) | selected tab, primary button, key numbers, qualifying line, focus |
| Light grey `#ececec` (hover `#dbdbdb`) | the header and its menus, with near-black lettering and `#b9b9b9` hairlines (the Kraken blue header was dropped, owner 2026-12-10) |
| Faint grey `#222222` | hovered, selected and own rows, cards and controls. A hovered row also takes a 1px accent line below; its ground never takes a colour (mint was rejected) |
| Red `#ff4f45` | live dot, errors, removing |
| Card yellow | the yellow card glyph only |

No other colour. **No design colour comes from a crest or a photo:** layout and hierarchy must read with plain
initials circles, and a leader card looks the same whatever the club. Crests only identify a club. The header is one bar on every page, public and workspace (`SiteBar`): a division drop-down on the left (crest, name in the
display face, arrow beside it), then the account and menu cells, on the light grey bar with one hairline below and
between the cells (owner, 2026-12-10; the row of division cells and the violet tab are gone).
The accents were chosen after the Seattle Kraken's ice blue, on the same black ground (owner, 2026-12-01).
Colour never carries meaning alone: form shows W, D or L (a win is bold), goal difference is signed, live says
"Live".

## Rules

Owner, 2026-11-30:
- A heading never changes with the pills under or over it. The pills name the view.
- There is one home page (`/`); division addresses lead to it, and it is called "Home" everywhere. It opens on the
  full footage only for someone arriving there first; coming from another page it is already docked.
- A season picker sits only where the content changes by season, under that section's heading, and changes that
  section alone (owner, 2026-12-08): on the division home the Stats centre and Fantasy each have their own; there is no
  page-wide picker. In the dictator dashboard only Registration, Teams and Matches pick a season; the Overview and Rules
  are always the current season. With one season it is plain text.
- A picker (`ui/Menu`, and `SeasonSelect` built on it) is one surface (owner, 2026-12-08): the pill opens out into the
  list with the chosen item staying exactly where the control was, in ice blue with a tick; the others unfold around it
  and it folds back on close. Never a second box under the control repeating the choice. About 260ms open and 170ms
  close; no motion from the keyboard or with reduced motion.
- A squad card expands where it is into the player's details. Nothing opens as a second box underneath.
- Loading never shows words or a page spinner. It is drawn like the content arriving (`Skeleton` shapes: rows
  with crests and numbers, match sides, crest cards, leader boards, news, article, score stage), appears only after
  300 ms, then stays at least 400 ms so it never blinks for a frame, and breathes as one slow wave (opacity down to
  0.6 over 1.6 s, never to half; still with less motion). Add a shape rather than using a plain box. Selects stay empty while their
  choices load; titles, pills and season pickers show at once.
- Matches are listed one way everywhere: the match-day stepper over result cards (`MatchDays`).
- An open player is one surface (`PlayerStage`): the card beside the name and numbers. In a squad it is the player in full
  (owner, 2026-12-02), in one block no wider than 960px: a larger card (168px on phones, 280px on laptops) beside the
  name, goals and assists, position, number and preferred foot; then the six attributes as tiles, the play style on one
  line and every season with its career line, even after one season; under the card on phones, beside it on laptops.
  Compact, with no boxes inside boxes; what is not set says so. Leader
  boards and the timeline stay compact and lead there.
  Lists show a plain row (number, name, position, goals, assists) until it is opened; only the open one has a card.
- No second link beside a thing that can be the link: an open leader's card, name and figure lead to that player on
  their club's squad. The account cell goes straight to its page: sign-in when
  signed out, otherwise the player card editor (or the profile without a linked player). Everything else on the account
  page is a pill: Player card, Details, Password, Fantasy, the workspaces and Log out (owner, 2026-12-01).
- Pills wrap onto the next line; they never scroll sideways. A long set of sections is not pills at all.
- Nothing on a public page scrolls sideways: the header's divisions narrow and wrap, the live bar stacks two matches,
  and long names in tables and match rows are cut short (owner, 2026-12-01).
- A signed-in account finds the workspaces its roles open in the menu on every page, and as pills on its account page.
- Workspaces share `WorkspaceShell`: the light bar and one column. Several sections are grouped rows: a rail on
  laptops, a menu button in the bar (opening the same list) on phones. A menu is a hamburger, not a dropdown arrow.
- Every player shown in a list opens in place the same way: squad rows, the rows of every goals and assists
  board and named players in a match timeline. The leader starts open, one is open at a time, and nothing opens as a second box. Apply this to any new
  player list without being asked.
- A club page may carry its club's colour subtly (the light on its stages, a short rule under the name). Layout and
  reading never depend on it, and no other page takes club colour.
- A club page shows the name first, with its pills directly under it.
- A player card follows the artwork: the portrait rests on its divider; the name, then the numbers, then a small club
  mark (about a tenth of the card's width, whatever the logo's shape) sit under it.
- A player card shows the position's short form and the club's crest under the numbers; nothing around it repeats
  what the card already says.

- A table row draws its rules and its accent hover line as borders: Safari does not paint a shadow on a row.
- Check hover, rules and motion in Safari's engine as well as Chrome's.
- Phones first (2026-12-08). Hover exists only where a pointer can hover; a touched row shows its lift while pressed.
  A tap never flashes the browser's grey highlight: the control's press answers it (scale 0.97, at once, settling in
  170ms). Going forward opens a page at its top with focus on its title; Back returns to where the visitor was.
- The bar slides away while the reader scrolls down and returns as soon as they scroll up (8px dead zone; it always
  shows near the top, with focus in it, or with its menu open; a laptop workspace keeps it). Bands under it follow it
  through `--chrome-y`. On phones the menu opens under the bar, whose menu cell becomes its X; it fades in with a small
  drop (from tablet width it slides in from the right). No bottom tab bar: sections are data and often more than five.
- A workspace with sections keeps Sign out at the foot of their list on phones; the bar holds Home and the menu.
- On phones the footer's links stand in two left-aligned columns, Home first.
- The World Cup archive is reached only by its address, /wc: no menu, bar or footer links to it (owner, 2026-12-08).
- Every page is drawn edge to edge (`viewport-fit=cover` in index.html). Each fixed or sticky edge pads itself with
  the safe-area insets: header, sheet, footer. Page heights use `svh`; only the home opening's stage uses `lvh`.
- Every home tab and section ends in a link to its page. Pictures zoom on hover: news slide and thumbnail, the
  spotlight player card and footer crests.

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

## Header and links

The division picker shows the current division's crest and full name with the arrow beside it, and opens in place into the
list of divisions, each by its crest. A link that leads on to a fuller page carries an arrow. A section head's action drops
under its title when the screen is too narrow for both.

## Components

`frontend/src/components/ui/` (import from its `index.js`): SiteBar (with DivisionPicker, AccountCell, SheetCell), Sheet, NowBar, SectionHead, Footer,
LeagueTable, ResultCard, Leaderboard, LeaderRow, Spotlight, NewsSlider, Showcase, PillTabs, DayStepper, Button,
Field, SeasonSelect, Crest, LiveDot, Skeleton, EmptyState, ErrorState, StaleNote. The player card is the existing
`FutCard`, with a `size`.

**CardChip** (`ui/CardChip.jsx`) is a player wherever they appear in a match: the tier art at its own 516:716
proportions, the rating and position inside the card's top-left corner, the portrait (or initials) in its middle, the
number and surname under it. What the player did is pinned on the card's edges: the ball (with a count), the card
glyph, a missed penalty, and off or on with the minute. `compact` is the face alone for rows that already name the
player (the timeline). An unrated player is a plain dark card of the same size.

**The match page** (`/matches/:id`) is pitch first: the black score stage (period and seconds clock, crests, the score,
scorers under each side), then tabs Pitch, Timeline, Table and H2H kept in `?tab=`. Pitch draws both XIs on grey
hairline markings, away at the top, each side's XI rating in its corner; a chip opens PlayerStage under the pitch.
Without a published line-up the page opens on Timeline. On phones the score stage, the live bar and result cards name
a club by its short name, with the crest above the name, so no name is cut at 320px.

## States

- Loading, empty, error and stale appear inside the frame of what they stand for; one failed request never blanks a
  page. Skeletons have the final boxes and are drawn after 300ms. A button's spinner also waits 300ms.
- An error says what could not load and offers "Try again" (`useApi`'s `failure` and `refetch`). A denial explains
  itself and offers no retry.
- Live data older than 15 seconds shows a StaleNote and disables recording, with the reason.
- A disabled control stays focusable and gives its reason.

## Motion

Motion is a site-wide standard (owner, 2026-12-03), used where it informs: a change, an arrival or a confirmation,
never as decoration. It comes from one set of primitives in `components/ui/motion`, so every page moves the same way:

- `Odometer`: a figure whose digits roll in their own clipped slots when it changes (live scores, countdowns).
- `Reveal` / `RevealItem`: a fade and a 16px rise the first time content scrolls into view, once; one per section.
- `PageFade`: a page fades in (opacity only, 200ms) when the visitor moves forward to it; never on the first page of
  a visit, and never on Back, which the browser (or the phone's swipe) already showed.
- `Tilt`: a card held in the hand, leaning toward the pointer and lifting briefly when an answer lands on it.
- `TypeOn`: letters arriving one after another, for a prompt being asked.

Timing (2026-12-08): one curve, `--ease-out` (0.22, 1, 0.36, 1), for everything that enters or leaves; `--ease-in-out`
only for something on screen that moves or resizes. Something seen many times a visit opens in 260ms and leaves in
170ms; a press goes down in 100ms; reveals and rolling figures take 480ms; only authored moments run longer. Springs
only follow a finger. Moves started from the keyboard do not animate. Only transform, opacity and filter animate.

Hover stays quiet: a 100ms row tint and a 600ms picture zoom. The glass look (blur, frosted surfaces, a floating dock)
was tried and rejected (2026-12-03).

**Registration.** One question at a time: the prompt assembles word by word, the answer is typed large on an underline,
Continue appears once there is an answer, and each answer lands on the living card. Registering plays the signing
moment once per registration: the card turns in and settles under "See you on the pitch." for about three seconds, and
a tap ends it. No exposition, greeting, signature or stamp.

The home Showcase is the one long authored moment, shown on every division:

**The video.** One stitched HLS video stored sideways, muted and looping, opening at the next of its configured start
times on each visit. It plays through hls.js wherever the browser supports it (current Safari included); only an older
iPhone plays the HLS itself. It pauses out of view or in a hidden tab. Dictators publish the video and its start times under Home Page;
until then one existing clip stands in.

**The loading screen.** Until the footage's first frame, the opening holds a game's loading screen on black: the
division's logo breathing on the skeleton wave over one 2px line that fills in ice blue with the real progress (the
app's code, the video's playlists, then the bytes of the first chunk), never back, and completes as the frame lands;
then it fades with the black cover. No words, no percentage, no spinner. On a phone it is turned a quarter with the
video it cuts to; on a laptop it stands upright. `index.html` draws the same picture before the app's code has run,
using the logo that address opened with last time (none yet: the line alone); every other page lets it go after its
first render. It follows the loading timing: nothing before 300 ms, at least 400 ms once shown.

**The scroll cue.** After about eight seconds on the opening without a scroll, a small "Scroll" sign appears while the
top of the page below creeps up 96px and sinks back; it returns every so often until the first scroll, which ends it.
Never sooner: the footage is watched first (owner, 2026-11-30).

**The opening.** The footage fills the whole screen, including behind the browser's bars and a notch, with nothing on
it. Scrolling brings the header down and, on phones, turns the footage upright. Once the scroll rests there it docks,
one way, using the same elements, so nothing jumps. A corner pause button appears once docked.

**When it cannot autoplay.** Safari in Low Power Mode shows its own small start button, which is enough (owner): no
custom button and no animated-image stand-in. A tap, click or key press also starts it; scrolling and hovering cannot.
With reduced motion or data saver the showcase starts docked and waits for the corner play button. There is never a
poster image (owner, 2026-11-30). Picture quality comes before size: the upload command encodes near-transparent
qualities up to 1440 wide without upscaling, and the player opens on the sharpest one (campus Wi-Fi is fast). The
video has no audio track: the command removes it and saving a version with sound is refused.

**The header** slides away while scrolling down once the live bar has left the screen, and returns on any upward scroll.
It always shows at the top of the page and while it holds keyboard focus. The live bar scrolls with the page.

**Celebrations.** A goal arriving on a live match takes the screen for about three seconds (a tap ends it), once per
goal: never for goals already there, never again for a correction. A decided season or final shows its champions on
the standings page; the trophy and sparks move only the first time. A finished match names its winner. All of it stays
still with reduced motion. A live match view rereads every 15 seconds.

**Broadcast scale** (owner, 2026-12-01). Section headings, the live score and the leader's figure are set big. The
leader's figure counts up the first time it is scrolled into view; an effect never moves text over other text. Shapes stay plain:
slanted slabs and wiping transitions were tried and rejected, as were lines drawn by the scroll.

With reduced motion, transitions stop.

## Accessibility

- Contrast is tested in `design/__tests__/tokens.test.js`: text at 4.5:1, the live dot at 3:1.
- Focus is a 2px accent outline (dark on the light header).
- Tabs: arrows, Home and End. News: left and right arrows. Sheets: focus moves in and stays, Escape closes and
  returns focus. Focusing the hidden showcase header docks it.
- Colour-vision simulations (deuteranopia, protanopia, tritanopia, achromatopsia) were checked on 2026-11-30: form
  letters, signed goal difference and the qualifying line keep their meaning.

## Sources

- Structure and interaction rules (purpose-named tokens, loading delay, focusable disabled controls, one primary
  action): the SBB Lyne design system; see [sbb-research.md](sbb-research.md).
- Design process and checks: the Impeccable skill (colour strategy, craft floor, detector).
- Layout patterns: the project's mockup workshop. Its colour, type and shape values were copied from another
  organisation's site and are deliberately **not** used.
