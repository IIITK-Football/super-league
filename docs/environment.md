# Environment variables

Supabase replaced the legacy `anon` and `service_role` API keys with **publishable** and **secret** keys. This page lists every variable, where it belongs, and what it does. Examples contain placeholders only: **never commit a real key**.

## Which key goes where

| Key | Format | Privilege | May be used in |
|---|---|---|---|
| Publishable | `sb_publishable_...` | Low: Row Level Security applies | Browser code, the Pages Function, and backend code that acts as a user |
| Secret | `sb_secret_...` | **High: bypasses RLS** | **Only** backend server code that genuinely needs elevated access (the files listed in [`supabase-key-usage.md`](supabase-key-usage.md)). Never in the frontend, a `VITE_` or `NEXT_PUBLIC_` variable, Git, logs or chat |

New keys are **not JWTs**: never send one as `Authorization: Bearer`. supabase-js and `@supabase/ssr` handle this; hand-written requests send the publishable key as the `apikey` header only. The old names (`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_ANON_KEY`) are no longer read: startup reports them as renamed (by name only).

## Runtime application variables

| Variable | Where it is set | What it does |
|---|---|---|
| `VITE_SUPABASE_URL` | `frontend/.env.local` (local), Pages **build** variables (hosted) | Project URL for the browser client |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | same | Browser client key |
| `VITE_TURNSTILE_SITE_KEY` | same | Public Cloudflare Turnstile site key (the example holds Cloudflare's always-pass test key) |
| `VITE_MEDIA_BASE_PLAYSTYLES` | same | Public base URL of the play-style icon bucket. Blank shows style names without icons; staging and production Pages both use the production host (read-only) |
| `VITE_API_URL` | same | Leave **blank**: the app calls `/api` on its own origin (Vite proxies it locally; the Pages `API` service binding when hosted) |
| `VITE_ALLOW_REMOTE_SUPABASE` | ignored local files only | Dev opt-in to use a non-local Supabase project |
| `API_PROXY_TARGET` | your shell, optional | Where Vite forwards `/api` locally (default `http://127.0.0.1:8787`, the Worker) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | `api/.dev.vars` (local), API Worker **Secrets** (hosted) | The API Worker: publishable for user-level clients, secret only for the routes in `supabase-key-usage.md` |
| `SL_ENVIRONMENT` | `api/wrangler.jsonc` vars (`local` at top level, `staging`, `production`); `api/.dev.vars` | Which environment the Worker is; outside `production` it refuses production media hosts |
| `SL_PRODUCTION_SUPABASE_REF` | `api/wrangler.jsonc` (staging) | The production project reference: the staging Worker refuses every request if its `SUPABASE_URL` points there |
| `R2_NEWS`, `R2_PLAYERS`, `R2_LOGOS` | `api/wrangler.jsonc` `r2_buckets` per environment | R2 **bindings** (not credentials): `sl-local-*` emulated by `wrangler dev`, `sl-staging-*` on staging, the production buckets in production. The Worker holds no R2 keys; Pages has no R2 binding |
| `R2_VIDEO` | `api/wrangler.jsonc` `r2_buckets` per environment | Home video bucket, only read: `intro` in production, `sl-staging-intro` in staging. `/api/media` reads it through the binding alone (no public host, 503 when the binding is missing). The owner uploads versioned `home-v<N>` folders; there is no poster image. |
| `MEDIA_BASE_NEWS`, `MEDIA_BASE_PLAYERS`, `MEDIA_BASE_LOGOS` | `api/wrangler.jsonc` vars per environment | Public base URL of each bucket, used to build the stored image URLs (locally `/api/local-media/<purpose>`) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | `frontend/.dev.vars` (only for `wrangler pages dev`), Pages **Functions** variables (hosted) | Share-preview lookup in `frontend/functions/_middleware.js` |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `ALLOW_REMOTE_SUPABASE` | `backend/.env.staging.local` (maintainers) | Scripted staging checks (`scripts/staging-checks.mjs`, `scripts/staging-media-check.mjs`); they refuse any project but staging |
| `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID/_SECRET`, `SUPABASE_AUTH_CAPTCHA_SECRET` | `backend/supabase/.env` (local Auth config) | Local Google sign-in and Turnstile secret. Without **both** Google values, `pnpm db:start` switches local Google sign-in off (the button says it is not set up) rather than sending users to a Google `invalid_client` error |

Bucket inventory, access policy and callers: [`storage.md`](storage.md).

Examples: [`frontend/.env.example`](../frontend/.env.example) (browser), [`api/.dev.vars.example`](../api/.dev.vars.example) (API Worker), [`frontend/.dev.vars.example`](../frontend/.dev.vars.example) (Pages Functions, optional), [`backend/.env.example`](../backend/.env.example) (staging-check template), [`backend/supabase/.env.example`](../backend/supabase/.env.example) (local Auth).

## Not API keys: migration credentials (GitHub Actions only)

`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` (secrets) and `SUPABASE_PROJECT_REF` (variable) are **Supabase CLI** credentials used only by `.github/workflows/db-deploy.yml`, scoped to the `Database Preview` (staging project) and `Database Production` (production project) GitHub Environments (see [`release.md`](release.md)); the leftover `Preview` and `Production` environments of the retired Vercel project are not used. They are unrelated to the publishable and secret keys. Application code never reads them, and the deploy workflow never uses an API key. Whether a Supabase access token can be limited to one project is **unverified**: check it in Supabase and treat the token as able to reach every project until you have.

## Per environment

| | Local | Staging | Production |
|---|---|---|---|
| Source of keys | `pnpm exec supabase status -o env` (backend/) prints the local publishable and secret keys | Dashboard of the staging project: Project Settings -> API Keys | Dashboard of the production project: Project Settings -> API Keys |
| Frontend | `frontend/.env.local` | Pages Preview build variables (`VITE_API_URL` unset) | Pages Production build variables (`VITE_API_URL` unset) |
| API Worker | `api/.dev.vars` + top-level `api/wrangler.jsonc` | Worker `super-league-api-staging`: Secrets + `env.staging` in `wrangler.jsonc`, deployed by Workers Builds from `develop` | Worker `super-league-api`: Secrets + `env.production`, deployed by Workers Builds from `main` |
| Pages Function | `frontend/.dev.vars` (optional) | Pages Functions variables | Pages Functions variables |

Put values only in git-ignored files or host settings. Use a **separate named secret key per environment** so one can be revoked without touching the others.

## Safeguards
- The frontend Vite config fails the build if any `VITE_` name looks private, and `node frontend/scripts/check-bundle.mjs` scans the built files for secret-key formats.
- Backend startup validation (`backend/lib/env.ts`) names missing or renamed variables and rejects secrets under public prefixes.
- A test lists every backend file allowed to use the secret key, so new elevated usage needs a deliberate, reviewed change.
- The pre-commit hook blocks secret-looking additions.
