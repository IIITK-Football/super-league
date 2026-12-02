# Storage inventory

The R2 buckets the product uses today, who reads and writes them, and how each environment reaches them. Naming and
host decisions are in [D-06](decisions/D-06-domains-and-buckets.md); variables are in [environment.md](environment.md).
Existing objects and their URLs stay where they are and keep resolving.

## Rules

- **Writes only through the shared storage interface** (`api/src/lib/storage.ts`, `storageFor(purpose)`), bound to an
  R2 binding. The Worker holds no R2 credentials and Pages has no R2 binding.
- **Keys come from the server**, from the owning record: `players/<player-id>.png`, `teams/<team-id>/logo.png`,
  `news/<generated-id>.<ext>` (extension from a fixed list of image types). A client filename never becomes a key.
- **Environments are isolated**: local uses `sl-local-*` (emulated by `wrangler dev`), staging `sl-staging-*`, production
  the original names. Outside production a production media host is refused as a public base, and a missing binding or
  base is a clear error (503), never a fallback to a hard-coded host.
- **The home video is read through `R2_VIDEO` only**, by `/api/media`; there is no public host for it in the Worker.
- **Uploads go through the Worker** as authenticated multipart requests. No caller uses signed uploads.

## Staging and local contain no production content (owner, 2026-12-02)

`sl-local-*` and `sl-staging-*` hold only synthetic files made for those environments: never production videos, portraits,
logos, news images or screenshots of the production site. The play-style icons are the one shared asset (they are generic
catalog art). Fixtures arrive with the local media fixtures work.

## Buckets

| Bucket (production) | Access | Binding and counterparts | Written by | Read by |
|---|---|---|---|---|
| `news-images` | public (`r2.dev`) | `R2_NEWS`; `sl-staging-news-images`, `sl-local-news-images` | `POST /api/admin/newsletter/image` (editor and dictator) | Browsers, by the stored `image_url` |
| `player-images` | public (`r2.dev`) | `R2_PLAYERS`; `sl-staging-player-images`, `sl-local-player-images` | `api/src/lib/roster/playerImage.ts`, through the dictator portrait route (`/api/admin/player-image`) and the player's own portrait route (`/api/profile/player-portrait`) | Browsers, by `players.image_url` |
| `team-logos` | public (`r2.dev`) | `R2_LOGOS`; `sl-staging-team-logos`, `sl-local-team-logos` | `POST /api/captain/team-branding` (captain with a writable assignment, `teams/<id>/logo.png`) and `POST/DELETE /api/admin/divisions/:id/logo` (dictator, `divisions/<id>/<random>.png`) | Browsers, by `teams.logo_url` |
| `intro` | public (`r2.dev`), read through the binding by the Worker | `R2_VIDEO` (read only); `sl-staging-intro`, `sl-local-intro` | The owner, by hand: versioned `home-v<N>` folders and the older `superLeague*`, `wsl*`, `freshers*` streams | `GET/HEAD /api/media/<stream>/…`, `checkVideo` when a dictator saves the home video |
| `playstyles` | public (`r2.dev`); the app uses the binding | `R2_PLAYSTYLES` (read only); `sl-staging-playstyles`, `sl-local-playstyles` | The owner, by hand | `GET /api/media/playstyles/<file>` (`frontend/src/data/playStyles.js`) |
| `screenshot` | public (`r2.dev`); the app uses the binding | `R2_SCREENSHOT` (read only); `sl-staging-screenshot`, `sl-local-screenshot` | `og-screenshots.yml` on `main` (S3 API, its own key) | `GET /api/media/screenshot/<file>`, used by the share-preview function `frontend/functions/_middleware.js` |
| `fresher-images` | public (`r2.dev`); the app uses the binding | `R2_FRESHER` (read only); `sl-staging-fresher-images`, `sl-local-fresher-images` | Nothing; the earlier portrait bucket | `GET /api/media/fresher-images/<file>`; older `players.image_url` values still hold its public URL until the objects move to `player-images` (D-06) |
| `backup` | **private** | **Deliberately not bound** to the Worker; the backup workflow's own S3 key only | `db-backup.yml` (encrypted, S3 API) | `docs/backups.md` restore procedure. Never referenced from the app or `VITE_*` |

## Read-only assets

`/api/media/<bucket>/<file>` serves `playstyles`, `screenshot` and `fresher-images` from their bindings: a single file
name (no folders or dot segments), the stored content type, a day of caching, GET and HEAD; 404 for a missing file and 503
when a binding is missing. It never serves the buckets the app writes to or `backup`.

## Known remaining

- The `og:image` tags in `frontend/index.html` still name a production public host (`news-images`); static HTML cannot use
  a binding. Share media is handled with the media fixtures and sharing work, not here.
- Stored `players.image_url` and similar values keep their public URLs; they move only with the D-06 copy, verify,
  rewrite order.
- Local and staging media are synthetic and come from `scripts/media-fixtures.mjs` (home video, share images; locally also
  portraits, logos, news images and icons). Stored `players.image_url` and similar values in the seed are generated SVGs.
