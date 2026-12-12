#!/usr/bin/env node
// Runs the browser flows (the e2e test group). When the app already answers (a developer's own Worker and Vite) it is
// used as it is. Otherwise, as on CI, this starts it against the LOCAL Supabase stack only: it installs the browsers
// on CI, writes api/.dev.vars from `supabase status` when that file is missing (refusing anything but 127.0.0.1),
// starts the Worker and Vite, runs Playwright, and stops what it started and removes what it wrote.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localStackPorts, start, stop, waitFor } from '../../../scripts/parity/lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const ports = localStackPorts();
const site = process.env.SL_E2E_BASE_URL || `http://127.0.0.1:${ports.vite}`;
const alive = async (url) => fetch(url, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false);

const started = [];
let wroteDevVars = null;
const finish = async (code) => {
  for (const proc of started.reverse()) await stop(proc);
  if (wroteDevVars) rmSync(wroteDevVars, { force: true });
  process.exit(code);
};

try {
  if (!(await alive(`${site}/api/health`))) {
    if (process.env.SL_E2E_BASE_URL) throw new Error(`${site} is not answering; it is not started from here.`);
    const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: join(root, ports.dir), encoding: 'utf8' });
    if (status.status !== 0) throw new Error('Local Supabase must be running (pnpm db:start).');
    const keys = JSON.parse(status.stdout.slice(status.stdout.indexOf('{')));
    const local = `http://127.0.0.1:${ports.api}`;
    if (keys.API_URL !== local) throw new Error(`Supabase answers at ${keys.API_URL}, not the local stack ${local}; nothing is started.`);

    const devVars = join(root, 'api/.dev.vars');
    if (!existsSync(devVars)) {
      writeFileSync(devVars, `SUPABASE_URL=${local}\nSUPABASE_PUBLISHABLE_KEY=${keys.PUBLISHABLE_KEY}\nSUPABASE_SECRET_KEY=${keys.SECRET_KEY}\nSL_ENVIRONMENT=local\n`);
      wroteDevVars = devVars;
    }
    if (process.env.CI) {
      const install = spawnSync('pnpm', ['exec', 'playwright', 'install', '--with-deps', 'chromium', 'webkit'], { cwd: join(root, 'frontend'), stdio: 'inherit' });
      if (install.status !== 0) throw new Error('Installing the browsers failed.');
    }

    const worker = start('the API Worker', 'pnpm', ['exec', 'wrangler', 'dev', '--port', String(ports.worker), '--ip', '127.0.0.1', '--show-interactive-dev-session=false'], join(root, 'api'));
    started.push(worker);
    await waitFor(`http://127.0.0.1:${ports.worker}/api/health`, worker);
    // Vite reads the public keys from the environment; the secret key never goes to it.
    process.env.VITE_SUPABASE_URL = local;
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = keys.PUBLISHABLE_KEY;
    const vite = start('Vite', 'pnpm', ['exec', 'vite', '--host', '127.0.0.1', '--port', String(ports.vite), '--strictPort'], join(root, 'frontend'));
    started.push(vite);
    await waitFor(`${site}/api/health`, vite);
  }
  const tests = spawnSync('pnpm', ['exec', 'playwright', 'test', ...process.argv.slice(2)], { cwd: join(root, 'frontend'), stdio: 'inherit' });
  await finish(tests.status ?? 1);
} catch (error) {
  console.error(error.message);
  await finish(1);
}
