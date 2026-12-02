// Group: tooling. scripts/local-db.sh must target only this repo's local DB on 54322,
// fail fast, and gate destructive operations. Uses a fake Supabase CLI (no real DB touched).
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

const script = join(__dirname, '../../../scripts/local-db.sh');
let dir: string;
let log: string;

function fakeCli(statusUrl: string | null) {
  const cli = join(dir, 'fake-supabase');
  writeFileSync(
    cli,
    `#!/usr/bin/env bash
echo "$@" >> "${log}"
if [ "$1" = "start" ]; then
  echo "google-client-id=$SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID google-secret=$SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET" >> "${log}"
  echo "google-enabled=$SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED" >> "${log}"
  echo "captcha-secret=$SUPABASE_AUTH_CAPTCHA_SECRET" >> "${log}"
  touch "${dir}/started"
fi
if [ "$1" = "status" ] && [ -n "$STATUS_AFTER_START" ] && [ ! -f "${dir}/started" ]; then
  echo "not running" >&2; exit 1
fi
if [ "$1" = "status" ]; then
  echo "WARN: INBUCKET_URL is deprecated and will be removed in v3, use MAILPIT_URL instead." >&2
  echo "another warning" >&2
  ${statusUrl ? `printf '{\\n  "API_URL": "http://127.0.0.1:54321",\\n  "DB_URL": "${statusUrl}"\\n}\\n'` : 'echo "docker not running" >&2; exit 1'}
fi
exit 0
`,
  );
  chmodSync(cli, 0o755);
  return cli;
}

function backendDir(port = '54322', project = 'backend') {
  const b = join(dir, 'backend');
  mkdirSync(join(b, 'supabase'), { recursive: true });
  writeFileSync(join(b, 'supabase/config.toml'), `project_id = "${project}"\n[api]\nport = 54321\n[db]\nport = ${port}\nshadow_port = 54320\n`);
  mkdirSync(join(b, 'supabase/migrations'), { recursive: true });
  writeFileSync(join(b, 'supabase/migrations/20261123000000_example.sql'), '-- example\n');
  return b;
}

function run(args: string[], opts: { url?: string | null; port?: string; project?: string; env?: Record<string, string>; supabaseEnvFile?: string } = {}) {
  const url = opts.url === undefined ? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' : opts.url;
  const backend = backendDir(opts.port, opts.project);
  if (opts.supabaseEnvFile !== undefined) writeFileSync(join(backend, 'supabase/.env'), opts.supabaseEnvFile);
  return spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    input: '',
    env: {
      PATH: process.env.PATH,
      LOCAL_DB_SUPABASE_CMD: fakeCli(url),
      LOCAL_DB_PROJECT_DIR: backend,
      LOCAL_DB_SKIP_PORT_CHECK: '1',
      ...opts.env,
    } as unknown as NodeJS.ProcessEnv,
  });
}

const calls = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'localdb-'));
  log = join(dir, 'calls.log');
});

describe('local-db.sh', () => {
  it('status passes for the local project on 54322', () => {
    const r = run(['status']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('54322');
  });

  it("drops the CLI's INBUCKET_URL warning and keeps the rest of its messages", () => {
    const r = run(['status']);
    expect(r.stderr).not.toContain('INBUCKET_URL');
    expect(r.stderr).toContain('another warning');
  });

  it('fails when the stack is unreachable and does not report success', () => {
    const r = run(['status'], { url: null });
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/ok|success/i);
  });

  it('refuses a different database port (e.g. the backup project on 55322)', () => {
    const r = run(['reset', '--yes'], { url: 'postgresql://postgres:postgres@127.0.0.1:55322/postgres' });
    expect(r.status).not.toBe(0);
    expect(calls()).not.toContain('db reset');
  });

  it('refuses a non-local host', () => {
    const r = run(['reset', '--yes'], { url: 'postgresql://postgres:pw@db.example.supabase.co:5432/postgres' });
    expect(r.status).not.toBe(0);
    expect(calls()).not.toContain('db reset');
  });

  it('refuses when config.toml does not use port 54322 or project_id backend', () => {
    expect(run(['status'], { port: '55322' }).status).not.toBe(0);
    expect(run(['status'], { project: 'superLeagueBackup' }).status).not.toBe(0);
  });

  it('reset prints the target and requires confirmation', () => {
    const r = run(['reset']);
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toContain('127.0.0.1:54322');
    expect(calls()).not.toContain('db reset');
  });

  it('reset --yes runs a local-only reset', () => {
    const r = run(['reset', '--yes']);
    expect(r.status).toBe(0);
    expect(calls()).toContain('db reset --local');
    expect(calls()).not.toContain('--linked');
  });

  it('reset can stop at a migration without the seed, for migration rehearsals', () => {
    const r = run(['reset', '--yes', '--version', '20261123000000', '--no-seed']);
    expect(r.status).toBe(0);
    expect(calls()).toContain('db reset --local --version 20261123000000 --no-seed');
  });

  it('reset refuses a malformed or unknown version, and still needs confirmation', () => {
    expect(run(['reset', '--yes', '--version', 'latest']).status).not.toBe(0);
    expect(run(['reset', '--yes', '--version', '20991231000000']).status).not.toBe(0);
    expect(run(['reset', '--yes', '--version']).status).not.toBe(0);
    const unconfirmed = run(['reset', '--version', '20261123000000', '--no-seed']);
    expect(unconfirmed.status).not.toBe(0);
    expect(calls()).not.toContain('db reset');
  });

  it('start works without Google credentials by passing placeholders to the CLI', () => {
    const r = run(['start'], { env: { STATUS_AFTER_START: '1' } });
    expect(r.status).toBe(0);
    expect(calls()).toMatch(/google-client-id=\S+ google-secret=\S+/);
    expect(calls()).toContain('start');
  });

  it('start turns Google sign-in off when there are no credentials, so users never reach a Google error page', () => {
    const r = run(['start'], { env: { STATUS_AFTER_START: '1' } });
    expect(r.status).toBe(0);
    expect(calls()).toContain('google-enabled=false');
  });

  it('start leaves Google sign-in on when real credentials are in the environment', () => {
    const r = run(['start'], {
      env: { STATUS_AFTER_START: '1', SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID: 'real-id', SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET: 'real-secret' },
    });
    expect(r.status).toBe(0);
    expect(calls()).toContain('google-enabled=\n');
  });

  it('start leaves Google sign-in on when both credentials are in supabase/.env', () => {
    const r = run(['start'], {
      env: { STATUS_AFTER_START: '1' },
      supabaseEnvFile: 'SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=from-file\nSUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=from-file-secret\n',
    });
    expect(r.status).toBe(0);
    expect(calls()).toContain('google-enabled=\n');
  });

  it('start turns Google off when only one of the two credentials exists', () => {
    const r = run(['start'], { env: { STATUS_AFTER_START: '1', SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID: 'real-id' } });
    expect(r.status).toBe(0);
    expect(calls()).toContain('google-enabled=false');
  });

  it('start keeps real Google credentials from the environment', () => {
    const r = run(['start'], {
      env: { STATUS_AFTER_START: '1', SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID: 'real-id', SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET: 'real-secret' },
    });
    expect(r.status).toBe(0);
    expect(calls()).toContain('google-client-id=real-id google-secret=real-secret');
  });

  it('start does not override credentials defined in supabase/.env', () => {
    const r = run(['start'], {
      env: { STATUS_AFTER_START: '1' },
      supabaseEnvFile: 'SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=from-file\nSUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=from-file-secret\n',
    });
    expect(r.status).toBe(0);
    expect(calls()).toContain('google-client-id= google-secret=');
  });

  it('start uses Cloudflare\'s published always-pass test secret for Turnstile when none is set', () => {
    const r = run(['start'], { env: { STATUS_AFTER_START: '1' } });
    expect(r.status).toBe(0);
    expect(calls()).toContain('captcha-secret=1x0000000000000000000000000000000AA');
  });

  it('start keeps a real Turnstile secret from the environment', () => {
    const r = run(['start'], { env: { STATUS_AFTER_START: '1', SUPABASE_AUTH_CAPTCHA_SECRET: 'real-turnstile-secret' } });
    expect(r.status).toBe(0);
    expect(calls()).toContain('captcha-secret=real-turnstile-secret');
    expect(calls()).not.toContain('1x0000000000000000000000000000000AA');
  });

  it('start does not override a Turnstile secret defined in supabase/.env', () => {
    const r = run(['start'], { env: { STATUS_AFTER_START: '1' }, supabaseEnvFile: 'SUPABASE_AUTH_CAPTCHA_SECRET=from-file\n' });
    expect(r.status).toBe(0);
    expect(calls()).toContain('captcha-secret=\n');
  });

  it('rejects unknown commands and forwarded flags', () => {
    expect(run(['reset', '--yes', '--linked']).status).not.toBe(0);
    expect(run(['push']).status).not.toBe(0);
    expect(calls()).not.toMatch(/push|--linked/);
  });

  it('never suppresses errors or targets hosted projects', () => {
    const src = readFileSync(script, 'utf8');
    expect(src).toMatch(/set -euo pipefail/);
    expect(src).not.toMatch(/\|\|\s*true/);
    expect(src).not.toMatch(/2>\s*\/dev\/null/);
    expect(src).not.toMatch(/db push|db pull|link\b/);
    expect(src).not.toMatch(/docker (rm|stop|kill|volume|system|network)/);
  });
});

describe('local-db.sh inventory', () => {
  // A fake psql records how it was called; no database is contacted.
  const withFakePsql = (extra: Record<string, string> = {}) => {
    const psql = join(dir, 'fake-psql');
    writeFileSync(psql, `#!/usr/bin/env bash\necho "psql $@" >> "${log}"\necho "category,object,detail,definition,md5"\n`);
    chmodSync(psql, 0o755);
    return { LOCAL_DB_PSQL: psql, ...extra };
  };

  it('runs the read-only inventory file against the verified local database and writes the CSV to the given file', () => {
    const out = join(dir, 'inventory.csv');
    const r = run(['inventory', out], { env: withFakePsql() });
    expect(r.status).toBe(0);
    const c = calls();
    expect(c).toContain('postgresql://postgres:postgres@127.0.0.1:54322/postgres');
    expect(c).toMatch(/--csv/);
    expect(c).toMatch(/-f \S*scripts\/sql\/schema-inventory\.sql/);
    expect(readFileSync(out, 'utf8')).toContain('category,object,detail,definition,md5');
    expect(r.stdout).not.toContain('category,object'); // the CSV went to the file, not the terminal
  });

  it('prints the CSV to stdout when no file is given, keeping status messages on stderr', () => {
    const r = run(['inventory'], { env: withFakePsql() });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe('category,object,detail,definition,md5');
    expect(r.stderr).toContain('54322');
  });

  it('refuses a database that is not the local project on 54322 and never starts psql', () => {
    const r = run(['inventory'], { url: 'postgresql://postgres:postgres@127.0.0.1:55322/postgres', env: withFakePsql() });
    expect(r.status).not.toBe(0);
    expect(calls()).not.toContain('psql');
  });

  it('refuses extra arguments and an unreachable stack', () => {
    expect(run(['inventory', 'a.csv', 'b.csv'], { env: withFakePsql() }).status).not.toBe(0);
    expect(run(['inventory'], { url: null, env: withFakePsql() }).status).not.toBe(0);
    expect(calls()).not.toContain('psql');
  });
});
