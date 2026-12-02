# api/

The Super League backend: a Hono Worker on Cloudflare Workers, served behind the Pages `API` service binding and, locally,
through the Vite proxy. It is the only backend (the former `backend/` folder is gone).

| Path | What it is |
|---|---|
| `src/app.ts`, `src/index.ts`, `src/routes.ts` | The Worker: request rules (session check, rate limits, cache headers), the route table (lazy imports, static paths before parameterised ones) and the entry point |
| `src/handlers/` | One module per route group. They use only the Web `Request`/`Response` types; `src/routes.ts` lists exactly which are served |
| `src/lib/` | Shared server logic: auth and roles, division and season scope, match events, grading, media storage through R2 bindings (`lib/storage.ts`) |
| `test/` | Vitest tests, one folder per test group (`tests/groups.json` at the repository root maps them); integration tests run against the local Supabase stack |
| `scripts/` | Deploy checks for the staging and production Workers and the local Worker verification |
| `wrangler.jsonc` | Bindings and non-secret settings per environment (local, staging, production) |

The Supabase CLI project (migrations, seed, pgTAP tests, local config) lives in [`../supabase`](../supabase).

## Local setup and tests

Follow [`CONTRIBUTING.md`](../CONTRIBUTING.md) for the full setup. From the repository root:

```bash
pnpm db:start                              # local Supabase (127.0.0.1:54322)
pnpm --dir api dev                         # the Worker on :8787 (Vite proxies /api to it)
pnpm --dir api exec vitest run test        # all API tests (local stack); files run one at a time
pnpm --dir api exec vitest run test/auth   # one test group's folder
pnpm --dir api exec tsc --noEmit           # type check
pnpm db:test                               # pgTAP database tests
```

Database changes are new migration files only; never edit one that exists. Apply them locally with `pnpm db:reset`
(local only). Hosted databases change only through the reviewed GitHub workflow (`docs/release.md`), never from a laptop.

`../.env.example` is not part of local setup: it is the maintainers' template for `.env.staging.local`, used only by the
scripted staging checks. See [`docs/environment.md`](../docs/environment.md).
