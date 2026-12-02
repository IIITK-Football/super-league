# Super League frontend

The React and Vite app runs on Cloudflare Pages. Pages Functions forward same-origin `/api` requests to the Hono Worker in `api/` through the `API` binding. Vite proxies those requests to the local Worker during development.

Follow the [Contributing Guide](../CONTRIBUTING.md) to set up local Supabase, the environment files, and the Worker. From the repository root, `pnpm dev:frontend` serves the site at `http://127.0.0.1:5173`, `pnpm build:frontend` builds it, and `pnpm --dir frontend lint` runs ESLint. Run `pnpm test` for affected test groups or see [Testing](../docs/testing.md) for individual groups.
