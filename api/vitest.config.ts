import { defineConfig } from 'vitest/config';

// The Worker app runs in Node for tests: Hono and the handlers use only Web APIs. Test files share the local Supabase
// database, so they run one at a time.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], fileParallelism: false },
});
