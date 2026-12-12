// Browser end-to-end flows against the REAL local app: Vite -> Worker -> a local Supabase stack. Nothing is mocked.
// Start the stack first (docs/local-development.md); SL_STREAM=a|b|c picks a stream's ports, otherwise the integration
// stack is used. SL_E2E_BASE_URL overrides the site address. Accounts are throwaway and removed afterwards.
//
//   node e2e/support/run.mjs   starts the Worker and Vite first when the app is not answering (as on CI)
//   SL_STREAM=a pnpm --dir frontend e2e                 both engines
//   SL_STREAM=a pnpm --dir frontend e2e --project=webkit
import { defineConfig, devices } from '@playwright/test';
import { localStackPorts } from '../scripts/parity/lib.mjs';

const baseURL = process.env.SL_E2E_BASE_URL || `http://127.0.0.1:${localStackPorts().vite}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.mjs',
  globalSetup: './e2e/support/global-setup.mjs',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL, trace: 'off', screenshot: 'off', actionTimeout: 15_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 900 } } },
  ],
});
