# Mobile-first research: making every component slick (2026-12-08)

Five researchers each covered one family of components, reading our code, DESIGN.md and the owner's rejected directions:

- navigation and chrome;
- controls and forms;
- match and live data;
- media and players;
- states, motion and feel.

Each compared how leading products do the same thing **on phones**: FotMob, OneFootball, Apple Sports, the Premier League app, The Athletic, Sofascore, GameChanger, EA FC and FUTBIN, and design references such as Emil Kowalski (Vaul, Sonner, animations.dev), Rauno Freiberg, Vercel's interface guidelines, Radix, Apple HIG, Material 3, NN/g and web.dev.

Each item below gives one recommendation, the weak point it fixes on a 390 px phone, the spec, its impact and effort, and its sources. Where researchers disagreed, the choice follows DESIGN.md and the owner's decisions (no glass, wheels, slants or wipes, tints, bubbling pills, variant rounds, sideways scroll, or change to the home opening's scroll mechanics; pickers are one surface).

## Ranked

| # | Item | Impact | Effort | Batch |
|---|---|---|---|---|
| 1 | Scroll and focus reset on navigation, with Back restoring position | high | M | A |
| 2 | Touch feel: tap highlight, `touch-action`, press 0.97, hover only on pointer devices | high | S | A |
| 3 | One motion vocabulary (tokens) | medium | S | A |
| 4 | Safe areas and viewport units | medium | S | A |
| 5 | Skeleton minimum time and a calmer pulse | high | S | A |
| 6 | Phone performance: self-hosted Archivo, lazy routes, image attributes | high | M | A |
| 7 | Bugs found by the research (table line, tied ranks, bracket placeholders, invented article fields, share-card routes, bubbling multi-choice) | high | S | B |
| 8 | Header hides going down and returns going up, with one `--chrome-y` | high | M | C |
| 9 | Phone menu opens under the bar, with motion | high | M | C |
| 10 | Workspace bar: Sign out moves into the menu; safe area | medium | S | C |
| 11 | JumpRail follows the header; IntersectionObserver | medium | S | C |
| 12 | Footer in two columns on phones | low | S | C |
| 13 | One Button (press, loading keeps its label) | high | S | D |
| 14 | One Field; errors on leaving a field; submit focuses the first error | high | M | D |
| 15 | EditPanel as a sheet from the bottom on phones; result beside Save | high | M | D |
| 16 | Confirm as a bottom card on phones | medium | S | D |
| 17 | PillTabs and Choices: no overshoot, radiogroup keys | medium | S | D |
| 18 | StatField for 1–99 numbers | medium | S | D |
| 19 | DayStepper: Today/Tomorrow, crossfade, focusable ends | medium | S | D |
| 20 | Rows press on touch; Switch; Collapsible animation; no row actions | medium | S–M | D |
| 21 | Menu against the visual viewport; chosen row scrolled into view; 2 px blur | medium | S | D |
| 22 | Toast only when the trigger is gone | medium | S | D |
| 23 | Live scores roll (Odometer), "Goal" for 60 s, one dash, winner named | high | S | E |
| 24 | Live refresh: on return to the tab, StaleNote, back-off, no skeleton on refetch | high | S–M | E |
| 25 | League table: phone columns by container width | medium | S | E |
| 26 | Knockout bracket: one round at a time on phones | high | M | E |
| 27 | Leaderboard figures: fixed width, no 0→1 count | medium | S | E |
| 28 | News carousel follows the finger | high | M | F |
| 29 | Article reading: image first, real fields only, system share | high | S–M | F |
| 30 | Player card unfold timings; small cards drop unreadable text | high | S–M | F |
| 31 | Card editor: preview stays beside the stats on phones | medium | S | F |
| 32 | Crests unclipped; initials by contrast | medium | S | F |
| 33 | Fantasy: your own row under the top 20 | medium | S | F |
| 34 | Share images per club, player, match and article | high | M | F |
| 35 | Home opening polish (cover lifts on `playing`, cue nudges twice) | low–medium | S | F |
| 36 | Scorer's one-handed live entry | high | L | G |
| — | Bottom tab bar on public pages: **not recommended** (sections are data and often more than five; it fights Safari's toolbar) | — | — | — |

## Batch A: foundations, felt on every page

**1. Navigation resets scroll and focus.**
- **Problem:** `App.jsx` uses `BrowserRouter` with no scroll handling. A footer link opens the next page still scrolled near the bottom, and nothing moves focus.
- **Spec:**
  - Forward navigation (PUSH) scrolls to the top, fades in over 200 ms (opacity only), and focuses the page's `h1` (`tabIndex=-1`, `preventScroll`, no outline).
  - Back/Forward (POP) restores the saved position and does not fade. This also avoids a second animation on top of iOS's swipe back (`hasUAVisualTransition`).
  - Add `html { scroll-padding-top: calc(56px + env(safe-area-inset-top) + 8px) }` (WCAG 2.4.11) and a hidden "Skip to content" link.
- **Do not use** the View Transitions API.
- Sources: Vercel guidelines; MDN `hasUAVisualTransition`; NN/g sticky headers.

**2. Touch feel.**
- **Problem:**
  - There is no global `-webkit-tap-highlight-color`, so a grey rectangle flashes over rounded pills.
  - There is no `touch-action`.
  - `row-hover` and Button hover use bare `:hover`, so a tapped row keeps its grey ground on phones.
  - `controls.js` button classes have no press.
- **Spec:**
  - `.sl-root { -webkit-tap-highlight-color: transparent }`.
  - `touch-action: manipulation` on `a, button, label, select, input, [role=button]`.
  - Press scales to 0.97: 100 ms down and 170 ms back on `--ease-out`.
  - Every hover style sits inside `@media (hover:hover) and (pointer:fine)`; a touched row shows its ground only while `:active`.
  - Reduced motion: no scale.
- Sources: Vercel; Emil Kowalski; Rauno.

**3. One motion vocabulary.**
- **Problem:** there are two "out" curves (`--ease-out-expo`, and the picker's own), the picker's timings are not tokens, `PageFade` is hard-coded at 320 ms, and legacy keyframes run 0.5–3.2 s.
- **Spec:**
  - Curves:
    - `--ease-out: cubic-bezier(0.22,1,0.36,1)` for every enter and exit;
    - `--ease-in-out: cubic-bezier(0.65,0,0.35,1)` only for things on screen that move or resize.
  - Durations:
    - 100 ms: press and hover;
    - 260 ms: enter (`--duration-open`);
    - 170 ms: exit (`--duration-close`);
    - 480 ms: reveal and odometer;
    - 900 ms: the authored stage.
  - Usage:
    - An exit is about two thirds of its entry.
    - Anything seen many times a visit gets at most 260 ms.
    - Keyboard-started actions do not move.
    - Springs only follow a finger.
    - Only `transform`, `opacity` and `filter` animate; never `transition: all`.
  - Legacy keyframes go as their pages adopt the system.
- Sources: Emil Kowalski; animations.dev easing blueprint; Material 3 motion tokens.

**4. Safe areas and viewport units.**
- **Problem:** `viewport-fit=cover` is added only at runtime, the full-screen Sheet ignores the insets, and shells use `100vh`.
- **Spec:**
  - `viewport-fit=cover` goes in `index.html`.
  - Every fixed or sticky edge pads `max(<own>, env(safe-area-inset-*))`.
  - Page minimum heights use `100svh`; fixed layers that must fit use `100dvh`; only the showcase uses `lvh`.
- Sources: Vercel; WebKit.

**5. Skeletons.**
- **Problem:** with no minimum time, an answer at 320 ms flashes the shapes for one frame. `animate-pulse` halves the card's opacity, so it reads as blinking.
- **Spec:**
  - A skeleton appears after 300 ms and, once shown, stays at least 400 ms.
  - Its shapes pulse together: opacity 1 → 0.6 → 1 over 1.6 s ease-in-out, each box 110 ms after the one before, at most 6 steps.
  - Reduced motion holds them still at 0.8.
- Sources: Vercel; Apple HIG Loading.

**6. Phone performance.**
- **Problem:**
  - Render-blocking Google CSS loads Inter (unused), Montserrat (needed only at /wc) and Archivo's full axis range.
  - Every page is imported eagerly.
  - Images have no `loading` or `decoding` attributes or sizes.
- **Spec:**
  - Self-host Archivo woff2 (Latin subset, wdth 100–112, wght 400–900, upright and italic). Preload the upright file and use `font-display: swap` with a metric-matched fallback.
  - Drop Inter; load Montserrat only in /wc.
  - Lazy-load the routes for /wc, the dashboard, registration, fantasy and /design.
  - Images below the first screen use `loading="lazy" decoding="async"` with width and height; the first news slide gets `fetchpriority="high"`.
  - Long lists and below-the-fold sections use `content-visibility:auto; contain-intrinsic-size:auto 600px`.
  - Budget: INP ≤ 200 ms and LCP ≤ 2.5 s at the 75th percentile on a mid-range Android.
- Sources: web.dev INP; web.dev content-visibility; Vercel.

## Batch B: bugs the research found

- **League table line.**
  - `LeagueTable` defaults `cut` to 4, and Standings does not pass it, while its copy says "Top 2 qualify". The line is drawn under the wrong row.
  - The sentence is also hard-coded.
  - Fix: pass `cut` from the season's configuration; the legend reads "Line: top {cut} qualify".
- **Tied ranks.**
  - The rank is `i + 1` (`Leaderboard.jsx:51`, `Spotlight.jsx:56`), so two players on 7 goals show 1 and 2.
  - Use standard competition ranking (1, 2, 2, 4), shown as "=2", with `rankLabel` "joint 2nd".
- **Bracket placeholders** (`Standings.jsx`):
  - Real club names are hard-coded as placeholders.
  - "Champ" and "Runner Up" are injected into the score slot.
  - `final` and `losers` are swapped, so the Final shows "Loser of Semi 1" before data loads.
  - Ties without a match are dead buttons.
  - Fix: slots read "Winner of SF1" from the round mapping, and a tie without a match is a plain `div`.
- **Article view.**
  - It invents a date (today), an author and a category, prints "No additional content available.", and fetches the whole news list for one article.
  - Fix: fetch `/news/:id`, omit missing fields, and remove the exposition text.
- **Share-card middleware** (`functions/_middleware.js`).
  - It maps old addresses (`/clubs`, `/statistics`, …), so almost every page shares `home.png`.
  - It puts the article id into a PostgREST filter without encoding it.
  - Fix: map the current `/<division>/<season>/<section>` routes and `encodeURIComponent` the id.
- **Multi-choice pills.** `Choices multiple` grows its fill from `scale: 0.6`, which is the rejected "bubble out". Fix: opacity only.
- **The scorer's clock** pulses red (`animate-pulse`), which breaks "nothing pulses". Fix: static, with a state word.

## Batch C: navigation and chrome

**8. Header on scroll.**
- **Problem:** about 115 px of the screen is chrome on a 390 px phone, and the JumpRail band leaves a 56 px hole.
- **Spec:**
  - Lift the Showcase's rule into SiteShell and WorkspaceShell (8 px dead zone).
  - The header hides going down: translate only, 200 ms `cubic-bezier(0.3,0,0.8,0.15)`.
  - It returns going up: 240 ms `--ease-out`.
  - It always shows within its own height of the top, while it holds focus, and while a sheet or menu is open.
  - Publish `--chrome-y` (56 px plus the safe area when shown, 0 when hidden); sticky bands use it.
  - Reduced motion: it snaps.
  - The bar's look is unchanged.
- Sources: NN/g sticky headers; Apple HIG tab bars.

**9. Phone menu.**
- **Problem:** the Sheet mounts and unmounts instantly and covers the bar, so the menu icon turning into an X is never seen. Its close button ignores the safe area.
- **Spec:**
  - On phones the panel opens **under the bar** (`top: calc(56px + env(safe-area-inset-top))`, at the `--z-sheet` layer), and the bar's menu cell is the close control.
  - Open: opacity with an 8 px rise over 260 ms `--ease-out`. Close: 170 ms opacity, staying mounted until it ends.
  - The menu icon crossfades to the X over 120 ms.
  - On tablets it keeps the 480 px right panel, sliding in over 260 ms and out over 170 ms.
  - `inert` on the page behind.
  - No motion from the keyboard or with reduced motion.
- Sources: Emil Kowalski; Rauno; Vaul.

**10. Workspace bar.**
- **Spec:**
  - Sign out moves to the foot of the sections list, so the phone cells are Home and Sections, each 44 px wide.
  - Safe-area padding as in RegionBar.
  - The same hide/return rule (8) and menu under the bar (9).
- Source: Apple HIG ("a tab bar is for navigation, not actions").

**11. JumpRail.**
- **Spec:**
  - The band sits at `top: var(--chrome-y)` and moves with the header.
  - One `IntersectionObserver` (`rootMargin: -33% 0px -66% 0px`) replaces the scroll loop.
  - `scroll-mt` is `calc(var(--chrome-y) + 72px)`.

**12. Footer.**
- **Spec:**
  - Two left-aligned columns of 44 px links on phones, centred from `sm`.
  - Add Home. (No World Cup link: the owner keeps the archive reachable only at /wc, 2026-12-08.)
  - Bottom padding includes the safe area.

## Batch D: controls and forms

**13. One Button.**
- **Spec:**
  - `controls.js` button classes become aliases of `Button`.
  - Press as in item 2.
  - Loading keeps the label: the spinner arrives after 300 ms and stays at least 400 ms.
  - Disabled stays focusable and gives its reason.
- Sources: Vercel Geist; Emil Kowalski.

**14. One Field and validation timing.**
- **Problem:** CardEditor shows every error at the first keystroke, and Login and PlayerFields draw their own inputs.
- **Spec:**
  - An error first shows on blur or submit, then updates on each keystroke and clears the moment the value is valid.
  - Submit focuses and centres the first invalid field.
  - Errors sit under their field, with no summary box.
  - Fields set `enterKeyHint`, `autoComplete`, and `autoCapitalize="none"` with `spellCheck={false}` for roll numbers and emails.
  - Long fixed lists keep the native select.
- Sources: NN/g form errors; Vercel; Rauno.

**15. EditPanel on phones.**
- **Problem:** it appears with no motion; its result notice is at the top while Save is at the bottom; and `overflow:hidden` does not stop iOS from scrolling the page behind.
- **Spec:**
  - Phones: a full-height sheet rising from the bottom, 320 ms in and 200 ms out, `cubic-bezier(0.32,0.72,0,1)`; the backdrop fades to 60 % black.
  - Drag down on its 56 px header to dismiss (25 % of the height, or a flick faster than 0.4 px/ms). A panel with unsaved changes springs back and asks first.
  - From `sm`: slides in from the right over 260 ms.
  - The footer sits above the keyboard (`visualViewport`) and the safe area.
  - The result shows as a `role="status"` line beside Save.
  - `inert` on the page behind.
  - Reduced motion: 150 ms opacity only.
- Sources: Vaul; Apple HIG sheets.

**16. Confirm.**
- **Spec:**
  - Phones: a bottom card 8 px from the edges and the safe area.
  - Full-width 50 px buttons, the red verb first, then Cancel; focus starts on Cancel.
  - 200 ms rise in, 150 ms out.
  - From `sm`: centred, as now.
- Sources: Apple HIG action sheets; Rauno.

**17. PillTabs and Choices.**
- **Spec:**
  - The sliding fill is critically damped (stiffness 500, damping 42, mass 0.9; no overshoot).
  - Between wrapped rows it fades in 120 ms instead of sliding diagonally.
  - Single choice becomes a `radiogroup` with arrow keys, and tapping the chosen pill does not un-select it.
  - Gap 8 px.
- Source: Radix Toggle Group; Apple HIG segmented controls.

**18. StatField.**
- **Spec:**
  - `type="text" inputMode="numeric" pattern="[0-9]*" maxLength=2`, clamped to 1–99 on blur.
  - A 24 px tabular value in a 56 px box.
  - Three columns from 360 px.
  - No `type=number` (wheel scrolls change it; it accepts "e"), and no steppers.
- Sources: Vercel / GOV.UK; Apple HIG steppers.

**19. DayStepper.**
- **Spec:**
  - The label reads "Today", "Tomorrow" or "Yesterday" when true, otherwise "Sat 13 Dec", with a note such as "3 matches · Live".
  - Ends use `aria-disabled` and stay focusable.
  - The label moves 12 px toward the tapped side with a crossfade over 180 ms, clipped inside the pill.
  - The cards crossfade in 160 ms, opacity only.
  - Only the label is in `aria-live`.
  - No swipe.
- Sources: Apple Sports; Emil Kowalski.

**20. Rows, switches, collapsibles.**
- **Spec:**
  - `Row` loses its `actions` slot; a row only opens its panel.
  - On touch, a row's ground shows on `:active`.
  - One `Switch` (a 44 px row, the whole label tappable, a 40×24 track, ice blue when on, thumb 160 ms) replaces the 12 px checkboxes.
  - Collapsible animates `grid-template-rows` over 200 ms.
- Source: Apple HIG toggles; Vercel.

**21. Menu (the reference itself).**
- **Spec:**
  - Place it against `visualViewport` (Safari's bars and the keyboard).
  - On a long list, scroll so the chosen row sits on the control.
  - Blur at most 2 px.
  - Fix the stale "tray on phones" comment in SeasonSelect.

**22. Toast.**
- **Spec:**
  - Used only when the trigger has gone (an action that closed its panel).
  - Bottom, 16 px plus the safe area, one at a time, 4 s, paused while the tab is hidden, swipe down 45 px to dismiss.
  - `role="status"`.
- Sources: Sonner; Material snackbar; WCAG 4.1.3.

## Batch E: match and live data

**23. Live scores.**
- **Spec:**
  - The scores in NowBar and ResultCard roll with `Odometer`, using one en dash and fixed tabular slots.
  - On a real increase, the scoring side's line reads **Goal** in ice blue for 60 s instead of the minute. There is no flash or tint.
  - A correction rolls down with no label.
  - One polite announcement: "Goal, Home 2–1 Away, 63′".
  - A finished card names its winner by weight (the loser in `fg-secondary`).
- Sources: NumberFlow; Apple HIG Live Activities; Apple Sports.

**24. Live refresh.**
- **Spec:**
  - A live view rereads every 15 s while visible, and at once on `visibilitychange`, `focus` and `online`.
  - A failed reread keeps the screen; past 15 s the StaleNote shows, and retries back off 15 → 30 → 60 s.
  - A refetch with data on screen dims it (`staleClass`) and never shows a skeleton.
  - No custom pull-to-refresh.
- Sources: Vercel; web.dev INP.

**25. League table.**
- **Spec:**
  - Phones: `# | Club | P | GD | PTS`. `W D L` are added through `@container (min-width: 380px)`; GF/GA and Form from `sm`.
  - The whole row is the link.
  - The header is sticky on the standings page.
- Sources: FotMob "Short" table; BBC News responsive tables.

**26. Knockout bracket.**
- **Spec:**
  - Below `laptop`, show one round at a time under the same stepper as match days, opening on the live or next round.
  - Each tie is a two-row card: the winner bold with an ice-blue score, and a "Winner → Final" footer.
  - Laptop keeps the columns.
- Sources: Infinum's NHL bracket case study; Common Ninja.

**27. Leaderboard figures.**
- **Spec:**
  - `CountUp` takes `tabular-nums` and a fixed `ch` width.
  - 600 ms for values up to 10, 900 ms above.
  - It counts only from 3 up.

## Batch F: media and players

**28. News carousel.**
- **Problem:** a swipe counts only after release and past 40 px, so the slide never follows the thumb.
- **Spec:**
  - The strip follows the finger with pointer capture, and the axis locks after 8 px.
  - Resistance past the ends (×0.3).
  - On release it advances above 0.11 px/ms, or past 25 % of the width, and settles in 320 ms `--ease-out`.
  - It can be interrupted mid-settle.
  - The active bar fills with the drag.
  - At most 5 stories.
  - Reduced motion: the drag still tracks, and the settle is instant.
- Sources: NN/g mobile carousels; Apple HIG page controls; Emil Kowalski; Rauno.

**29. Article reading.**
- **Spec:**
  - Phones: the hero is full-bleed and first, then the category in ice blue, the 28 px title, and the author with a formatted date.
  - Body text 17 px/1.55 in `text-fg`.
  - Share uses `navigator.share`, falling back to copy with "Link copied".
  - The slide image may carry over to the article's hero as an image morph (one `view-transition-name`, 300 ms), only where supported and not with reduced motion.
- Sources: Baymard line length; Apple News and The Athletic practice.

**30. Player card.**
- **Problem:** the unfold starts at scale 0.7, which reads as a pop. Compact cards draw 4–6 px stat text. The card uses raw colours and a costly `drop-shadow` filter.
- **Spec:**
  - The card enters at scale 0.95 → 1 with opacity over 260 ms `--ease-out`, 40 ms after the height animation (320 ms) starts.
  - The text under it fades in, staggered 40 ms.
  - Closing is height only.
  - Below 120 px wide, the card drops its stat strip and name; the row beside it already shows them.
  - Static `box-shadow` instead of the filter; colours from tokens.
- Sources: Emil Kowalski; EA FC and FUTBIN practice.

**31. Card editor.**
- **Spec:**
  - On phones the card (112 px wide, sticky) sits beside the overall rating and a 3×2 stat grid in card order, so the preview stays in view while typing.
  - `live` rolls changed numbers.
  - Remove the exposition text and use the fut skeleton.

**32. Crests.**
- **Spec:**
  - Logos are unclipped (`object-contain` in a square), lazy-loaded and sized.
  - Initials pick near-black or white text by contrast against the club colour.
  - Club cards press at 0.98.

**33. Fantasy.**
- **Spec:**
  - A viewer outside the top 20 sees a gap row, then their own row with its real rank.
  - Changed points and rank roll with `Odometer`.

**34. Share images.**
- **Spec:**
  - A Worker route `/api/og/{article|club|player|match}/:id.png` at 1200×630: near-black, one ice-blue rule, Archivo subset TTF, no invented art.
  - The URL carries a version from `updated_at`, with immutable caching.
  - Meta tags include width, height, alt and `summary_large_image`.
- Sources: Facebook sharing documentation; Cloudflare dynamic OG on Workers.

**35. Home opening polish** (scroll mechanics untouched).
- **Spec:**
  - The cover lifts on the first `playing` event, over 500 ms.
  - The pause button gets press feedback and the icon crossfades.
  - The scroll cue's chevron nudges twice, not forever.

## Batch G: scorer's one-handed live entry (L)

- **Problem:** the live controls stack desktop forms. `+1` and `−1` sit side by side, Full time is next to Add goal, `prompt()` and `confirm()` collect reasons and penalties, a goal takes three selects, there is no undo, the clock pulses, and there is no stale handling.
- **Spec (480 px column):**
  1. **Header:** sticky, with the Odometer score at 48 px and a state word ("Running", "Paused", "Half time"). A StaleNote disables recording, with the reason.
  2. **Timeline:** newest first, in 56 px rows. An unattributed goal shows an **Attribute** button.
  3. **Bottom bar** in the thumb zone:
     - two 64 px buttons, **Goal {Home}** and **Goal {Away}**: the only accent fill;
     - under them, Card, Clock and More;
     - no −1 anywhere.
  4. **Goal flow:**
     - The tap records the goal at once.
     - A sheet then lists the roster in 56 px rows, with "Own goal" and "Not known yet" first, then the assists with "No assist" first.
     - The sheet opens in 280 ms and closes in 200 ms.
  5. **Undo:** every event raises "Goal · Home 2–1 · Undo" for 8 s. Undo voids the event and asks nothing. Later removals go through the edit sheet with a reason.
  6. **Full time:** press and hold for 800 ms. A level score opens a penalties sheet with steppers.
  7. **Set minute:** a −/+ stepper.
  8. **Haptics:** `navigator.vibrate(10)` on Android when an event is recorded.
- Sources: GameChanger; Simple Soccer Scorer; TeamStats; Apple HIG; Emil Kowalski.

## Proposed DESIGN.md rules (once the owner agrees)

Items 2, 3, 4, 5, 8 (the hide/return header and `--chrome-y`), 14 (validation timing), 24 (live refresh), and the "no bottom tab bar on public pages" decision, each phrased as a rule in the Rules, States or Motion section.

## Sources

NN/g: [sticky headers](https://www.nngroup.com/articles/sticky-headers/), [mobile navigation](https://www.nngroup.com/articles/mobile-navigation-patterns/), [mobile carousels](https://www.nngroup.com/articles/mobile-carousels/), [form errors](https://www.nngroup.com/articles/errors-forms-design-guidelines/).

Apple HIG: [tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [sheets](https://developer.apple.com/design/human-interface-guidelines/sheets), [action sheets](https://developer.apple.com/design/human-interface-guidelines/action-sheets), [steppers](https://developer.apple.com/design/human-interface-guidelines/steppers), [segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls), [toggles](https://developer.apple.com/design/human-interface-guidelines/toggles), [page controls](https://developer.apple.com/design/human-interface-guidelines/page-controls), [loading](https://developer.apple.com/design/human-interface-guidelines/loading), [Live Activities](https://developer.apple.com/design/human-interface-guidelines/live-activities).

Design-engineering guidelines: [Rauno's interface guidelines](https://interfaces.rauno.me/), [Rauno: interaction design](https://rauno.me/craft/interaction-design), [Vercel design guidelines](https://vercel.com/design/guidelines).

Emil Kowalski: [Great animations](https://emilkowal.ski/ui/great-animations), [You don't need animations](https://emilkowal.ski/ui/you-dont-need-animations), [Building a drawer](https://emilkowal.ski/ui/building-a-drawer-component), [Building a toast](https://emilkowal.ski/ui/building-a-toast-component), [Vaul constants](https://github.com/emilkowalski/vaul/blob/main/src/constants.ts), [Sonner source](https://raw.githubusercontent.com/emilkowalski/sonner/main/src/index.tsx), [animation standards](https://raw.githubusercontent.com/emilkowalski/skills/main/skills/review-animations/STANDARDS.md), [easing blueprint](https://animations.dev/learn/animation-theory/the-easing-blueprint).

Components and motion: [Radix Toggle Group](https://www.radix-ui.com/primitives/docs/components/toggle-group), [Material 3 motion tokens](https://m3.material.io/styles/motion/easing-and-duration/tokens-specs), [Material snackbar](https://github.com/material-components/material-components-android/blob/master/docs/components/Snackbar.md), [NumberFlow](https://number-flow.barvian.me/), [Josh Comeau on reduced motion](https://www.joshwcomeau.com/react/prefers-reduced-motion/).

Web platform: [web.dev INP](https://web.dev/articles/inp), [web.dev content-visibility](https://web.dev/articles/content-visibility), [cross-document view transitions](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document), [MDN hasUAVisualTransition](https://developer.mozilla.org/docs/Web/API/PopStateEvent/hasUAVisualTransition), [overscroll-behavior](https://developer.chrome.com/blog/overscroll-behavior), [WCAG 4.1.3 status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html), [WebKit bug 232237](https://bugs.webkit.org/show_bug.cgi?id=232237), [Apple forum thread on Safari's bottom bar](https://developer.apple.com/forums/thread/800798).

Sports products: [Apple Sports (Daring Fireball)](https://daringfireball.net/2024/02/apple_sports), [Apple Sports (Lickability)](https://lickability.com/blog/apple-sports/), [FotMob short table](https://x.com/FotMob/status/2016606238604149188), [Sofascore home](https://www.sofascore.com/news/sofascores-new-home-screen-a-smarter-faster-way-to-follow-sports), [Infinum NHL bracket](https://infinum.com/work/nhl-fan-engagement-platform), [GameChanger scorekeeping](https://gc.com/app-features/scorekeeping), [Simple Soccer Scorer](https://apps.apple.com/gb/app/id6779770288), [BBC News responsive tables](https://bbcbreakingnews.pages.dev/blogs/internet/entries/01dc3025-2129-4a07-8435-44aaf3a5443a).

Reading and sharing: [Baymard line length](https://baymard.com/blog/line-length-readability), [Facebook sharing images](https://developers.facebook.com/docs/sharing/webmasters/images), [Cloudflare dynamic OG images](https://developers.cloudflare.com/workers/tutorials/generate-dynamic-og-images-using-workers).

Some product behaviours (EA FC/FUTBIN cards, Apple News and The Athletic layouts, the FPL pinned row) are described from common practice rather than a fetched primary page; the researchers said so.
