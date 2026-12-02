# Storage inventory

The R2 buckets the product uses today, who reads and writes them, and how each environment reaches them. Naming and
host decisions are in [D-06](decisions/D-06-domains-and-buckets.md); variables are in [environment.md](environment.md).
Existing objects and their URLs stay where they are and keep resolving.

## Rules

- **Writes only through the shared storage interface** (`backend/lib/storage.ts`, `storageFor(purpose)`), bound to an
  R2 binding. The Worker holds no R2 credentials and Pages has no R2 binding.
- **Keys come from the server**, from the owning record: `players/<player-id>.png`, `teams/<team-id>/logo.png`,
  `news/<generated-id>.<ext>` (extension from a fixed list of image types). A client filename never becomes a key.
- **Environments are isolated**: local uses `sl-local-*` (emulated by `wrangler dev`), staging `sl-staging-*`, production
  the original names. Outside production a production media host is refused as a public base, and a missing binding or
  base is a clear error (503), never a fallback to a hard-coded host.
- **The home video is read through `R2_VIDEO` only**, by `/api/media`; there is no public host for it in the Worker.
- **Uploads go through the Worker** as authenticated multipart requests. No caller uses signed uploads.

## Buckets

| Bucket (production) | Access | Binding and counterparts | Written by | Read by |
|---|---|---|---|---|
| `news-images` | public (`r2.dev`) | `R2_NEWS`; `sl-staging-news-images`, `sl-local-news-images` | `POST /api/admin/newsletter/image` (editor and dictator) | Browsers, by the stored `image_url` |
| `player-images` | public (`r2.dev`) | `R2_PLAYERS`; `sl-staging-player-images`, `sl-local-player-images` | `backend/lib/roster/playerImage.ts`, through the dictator portrait route (`/api/admin/freshers/player-image`) and the player's own portrait route (`/api/profile/player-portrait`) | Browsers, by `players.image_url` |
| `team-logos` | public (`r2.dev`) | `R2_LOGOS`; `sl-staging-team-logos`, `sl-local-team-logos` | `POST /api/captain/team-branding` (captain with a writable assignment) | Browsers, by `teams.logo_url` |
| `intro` | public (`r2.dev`), read through the binding by the Worker | `R2_VIDEO` (read only); `sl-staging-intro`, `sl-local-intro` | The owner, by hand: versioned `home-v<N>` folders and the older `superLeague*`, `wsl*`, `freshers*` streams | `GET/HEAD /api/media/<stream>/…`, `checkVideo` when a dictator saves the home video |
| `playstyles` | public (`r2.dev`) | None. Staging and production Pages read the production host through `VITE_MEDIA_BASE_PLAYSTYLES` | The owner, by hand | Browsers, by the configured base (`frontend/src/data/playStyles.js`) |
| `screenshot` | public (`r2.dev`) | None | `og-screenshots.yml` on `main` (S3 API, its own key) | Share previews: `frontend/functions/_middleware.js` (production host, listed under *Known remaining*) |
| `fresher-images` | public (`r2.dev`) | None | Nothing; the earlier portrait bucket | Browsers, by older `players.image_url` values that still point at it. Deprecated only after its objects move to `player-images` (D-06) |
| `backup` | **private** | None; used by the backup workflow only | `db-backup.yml` (encrypted, S3 API) | `docs/backups.md` restore procedure. Never referenced from the app or `VITE_*` |

## Known remaining

- The share-preview image host in `frontend/functions/_middleware.js` and the `og:image` tags in `frontend/index.html`
  still name production public hosts (`screenshot`, `news-images`). Share media is handled with the media fixtures and
  sharing work, not here.
- `playstyles` has no environment counterpart: staging reads the production icons (read only).
- Local and staging `intro` buckets are empty until the local media fixtures and the authorized staging population, so
  the home video shows its poster there until then.
