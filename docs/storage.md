# Storage inventory

The R2 buckets the product uses today, who reads and writes them, and how each environment reaches them. Naming and
host decisions are in [D-06](decisions/D-06-domains-and-buckets.md); variables are in [environment.md](environment.md).
Existing objects and their URLs stay where they are (in the older buckets) and keep resolving until those are retired.

## Rules

- **Writes only through the shared storage interface** (`api/src/lib/storage.ts`, `storageFor(purpose)`), bound to an
  R2 binding. The Worker holds no R2 credentials and Pages has no R2 binding.
- **Keys come from the server**, from the owning record: `players/<player-id>.png`, `teams/<team-id>/logo.png`,
  `news/<generated-id>.<ext>` (extension from a fixed list of image types). A client filename never becomes a key.
- **Environments are isolated**: local uses `sl-local-*` (emulated by `wrangler dev`), staging `sl-staging-*`, production
  `sl-prod-*`. Outside production a production media host is refused as a public base, and a missing binding or
  base is a clear error (503), never a fallback to a hard-coded host.
- **The home video is read through `R2_VIDEO` only** (then `R2_OLD_VIDEO` for a stream not copied yet), by `/api/media`; there is no public host for it in the Worker.
- **Uploads go through the Worker** as authenticated multipart requests. No caller uses signed uploads.

## Staging and local contain no production content (owner, 2026-12-02)

`sl-local-*` and `sl-staging-*` hold only synthetic files made for those environments: never production videos, portraits,
logos, news images or screenshots of the production site. The play-style icons are the one shared asset (they are generic
catalog art). Fixtures arrive with the local media fixtures work.

## Buckets

One organised bucket per purpose in each environment, named `sl-<env>-media-<purpose>` (`sl-local-media-*` emulated by
`wrangler dev`, `sl-staging-media-*`, `sl-prod-media-*`). Every one has a custom domain (`media-<purpose>.superleague.dpdns.org`, `stg-media-<purpose>…` on staging), including video, playstyles
and screenshots (connected 2026-12-10). Stored addresses use the news, players and logos domains and the playstyles and screenshots
ones; the home video is still served by the Worker, which reads its bucket directly.

| Bucket | Binding | Keys | Written by | Read by |
|---|---|---|---|---|
| `…-media-players` (public) | `R2_PLAYERS` | `players/<player-id>.<ext>` | `api/src/lib/roster/playerImage.ts` (dictator and the player's own portrait route) | Browsers, by `players.image_url` |
| `…-media-logos` (public) | `R2_LOGOS` | `teams/<id>/logo.<ext>`, `divisions/<id>/<random>.png`, `share/<season>/<id>.<ext>` | Captain team branding, dictator division logo, season share images | Browsers, by `teams.logo_url` and similar |
| `…-media-news` (public) | `R2_NEWS` | `news/<id>.<ext>` | `POST /api/admin/newsletter/image` (editor and dictator) | Browsers, by the stored address |
| `…-media-playstyles` | `R2_PLAYSTYLES` | `playstyles/<file>` | The owner, by hand | `GET /api/media/playstyles/<file>` |
| `…-media-video` | `R2_VIDEO` | `video/<stream>/…` (`video/home-v<N>/` for the home video) | The owner, by hand | `GET/HEAD /api/media/<stream>/…`, `checkVideo` |
| `…-media-screenshots` | `R2_SCREENSHOT` | `screenshots/<page>.png` | `og-screenshots.yml` on `main` | `GET /api/media/screenshot/<file>`, the share-preview function |
| `backup` (**private**) | **Deliberately not bound** | n/a | `db-backup.yml` (own S3 key) | `docs/backups.md`. Never referenced from the app |

Anything the port could not place by its owner is kept under `archive/<old-bucket>/<old key>` in the matching bucket.

### The older buckets (read only, until retired)

`player-images`, `fresher-images`, `team-logos`, `news-images`, `playstyles`, `intro` and `screenshot` (staging and local have `sl-staging-*` /
`sl-local-*` counterparts) are bound as `R2_OLD_<PURPOSE>` (`R2_OLD_FRESHER` for `fresher-images`). Nothing writes to them. Their public
addresses keep working, and the Worker reads a file from its old bucket when the new bucket does not hold it yet
(play-style icons, screenshots, video). Retiring a bucket means turning its public access off and removing its binding.

## The media port (dictator, Media page)

`/dictator/club/media` copies every stored file into the organised buckets and then points the stored addresses at the copies:

1. **Plan** reads every old bucket and every stored address (`media_references`), and records one row per file and reference in
   `media_moves`. A reference to a file that does not exist is reported and left alone. An address in none of these buckets is left alone.
2. **Copy and verify** copies in batches and reads each copy back, comparing size and SHA-256. A mismatch marks the move failed.
3. **Change addresses** is refused until every move is verified, then replaces each address in its one cell and logs the exact old and new
   text (`media_rewrite_log`). **Undo** puts every cell back exactly.

The old buckets are never written, so the port can be undone at any point, and a copy that fails changes nothing. Keys come from the
record that owns the address (`newKeyFor` in `api/src/lib/mediaPort.ts`); news images are keyed by a stable id from the old key.
Production order: create the six `sl-prod-media-*` buckets and connect their `media-<purpose>` domains (owner), deploy, then run
Plan, Copy and verify, Change addresses. Retire the old buckets later, after a rollback window and the owner's go-ahead.

## Read-only assets

`/api/media/<bucket>/<file>` serves `playstyles`, `screenshot` and `fresher-images` from their bindings: a single file
name (no folders or dot segments), the stored content type, a day of caching, GET and HEAD; 404 for a missing file and 503
when a binding is missing. It never serves the buckets the app writes to or `backup`.

## Credentials

The Worker and Pages hold no R2 key: every bucket is a binding. Only two GitHub jobs use S3 keys, each with its own token:

| Job | Secrets | Token scope |
|---|---|---|
| `og-screenshots.yml` (on `main`) | repository secrets `SCREENSHOT_R2_ACCESS_KEY_ID`, `SCREENSHOT_R2_SECRET_ACCESS_KEY`, `SCREENSHOT_R2_BUCKET`, plus `CLOUDFLARE_ACCOUNT_ID` | object read and write on `sl-prod-media-screenshots` only; syncs under `screenshots/` |
| `db-backup.yml`, `db-deploy.yml` | environment secrets `R2_*` (see `docs/backups.md`) | object read and write on `backup` only |

The job stops at its first step when its secrets are missing. The shared key used before the cutover (repository secrets
`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`) is no longer referenced, and is revoked once the screenshot
job has run on the new token.

## Known remaining

- The `og:image` and `twitter:image` tags in `frontend/index.html` read `/api/media/screenshot/home.png` through the Worker.
- Production's stored addresses were moved to the `media-*` domains by the media port on 2026-12-11; the old buckets stay
  bound read only (`R2_OLD_*`) for the rollback window, and retiring them is the owner's decision.
- Local and staging media are synthetic and come from `scripts/media-fixtures.mjs` (home video, share images; locally also
  portraits, logos, news images and icons). Stored `players.image_url` and similar values in the seed are generated SVGs.
