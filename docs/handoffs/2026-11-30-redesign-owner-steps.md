# Handoff: the redesign is done; the owner's steps

2026-11-30. `develop` holds the finished redesign (SL-060, 091, 092, 095, 097 and 098 closed on the owner's
attestation). `main` was last at `af61b3f` and was not touched. Nothing was done in production. The steps below are
for the owner, to do when convenient. Steps 1 to 3 are independent; do them before step 5.

## 1. Look at staging signed in

Site: `https://develop.super-league.pages.dev` (behind Cloudflare Access). Passwords are on this machine in
`~/sl-test-accounts/staging.txt`; `node scripts/test-accounts.mjs staging` makes new ones.

| Sign in as | Check | Expected |
|---|---|---|
| `lamb@iiitkottayam.ac.in` (dictator) | Menu on any page | "Your workspaces": Dictator dashboard, Team builder, Newsroom |
| | Dashboard on a phone | A hamburger in the bar opens the grouped sections |
| | Home Page section | Names the bucket `sl-staging-intro`; nothing asks for a poster |
| `sydney@` (captain) | After sign-in | Team builder only |
| `fan45@` (scorer) | After sign-in | Scorer workspace, Live Matches only |
| `fan44@` (editor) | After sign-in | Newsroom only |
| `fan43@` (normal user) | Menu | No workspaces |

## 2. Try real devices

On an iPhone and a tablet:

| Check | Expected |
|---|---|
| Open the home page | The video plays by itself, silently (Low Power Mode shows Safari's own start button) |
| Reduced motion on, open the home page | Starts docked with a play button. Without a poster it may be black until played: say if that is unacceptable |
| Scroll the opening | The header comes down, the video turns upright and docks without a jump |
| Watch a live match while a scorer adds a goal | The goal moment shows once, within about 15 seconds; with reduced motion it does not move |
| A club's squad, a match's scorers | A player opens in place; nothing scrolls sideways |

## 3. Publish the real home video

1. Name the stitched video `showcase.mp4`, stored sideways, from the highest-quality export you have.
2. In the dashboard: **Home Page** → copy the command. It must make a folder called `home-v2`. Run it in the video's
   folder (needs `ffmpeg`). It encodes slowly on purpose and removes any sound.
3. In Cloudflare R2 upload the whole `home-v2` folder, keeping its name:
   - to `sl-staging-intro` to try it on staging;
   - to `intro` for production.
4. Dashboard → **Home Page** → "Video to show": `home-v2`; give the start times (for example `0:00, 0:20, 0:40`); save.
   Expected: "Saved. The home page shows these settings now." A video with sound or a missing file is refused with the
   reason.

Never overwrite a published folder: segments are cached for a year, so the next video is `home-v3`. `home-v1` (the
placeholder) is in both buckets; with no settings saved, the home page plays it.

## 4. Open pull request #197

A contributor's "site revamp integration" into `develop` (232 files, opened 2026-11-27, before the design was
finished). Not reviewed. Compare it with `docs/design/DESIGN.md` and expect conflicts; do not merge it as it stands.

## 5. Release to production (only when you decide)

Follow "Next release" in [`docs/release.md`](../release.md): it lists the migrations (through
`20261208000000_home_settings`), the order and the short window in which public season pages are unavailable. In short:
check `NODE_VERSION` is 24 in Cloudflare; open `develop` → `main`; merge with a merge commit; wait for the verified
backup and the green builds; approve `Database Production`; check the site; run the database backup once more. The
production Worker's new video binding (`R2_VIDEO` → `intro`) goes live with this release.

## For the next session

- Next work follows `backlog/phases.md`; `pnpm work status` shows 25 items not started.
- The phone scorer workspace is written up for a contributor in
  [#198](https://github.com/IIITK-Football/super-league/issues/198). Lineups need a new issue when that work starts.
- Not verified, and recorded in the walkthroughs: step 1, step 2, a linked player's own card (no test account is
  linked to a player), and the celebrations were walked at the commit that added them, not again at the last one.
- Local: run `node scripts/test-accounts.mjs local` after a database reset. A backup from before the 2026-11-30 reset
  is at `~/sl-local-backups/local-before-home-settings-20261130.dump`.
- The pre-existing git stash (a scorer rewrite) and the untracked folders in the checkout were left alone.
