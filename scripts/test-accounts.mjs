#!/usr/bin/env node
// Sign-in passwords for the synthetic seed's accounts, one per role, so every screen can be checked by hand.
// The seed creates these accounts without a password and this repository is public, so no password is ever committed:
// each run makes new random ones and writes them to a file only you can read, outside the repository.
//
// Usage: node scripts/test-accounts.mjs local      (this project's local stack, port 54321)
//        node scripts/test-accounts.mjs staging    (the staging project; reads .env.staging.local)
// Production and any other project are refused. Run it again after a local reset, or to change the passwords.
// Besides the passwords it makes sure three accounts hold exactly one role each (a scorer and a referee for the current
// Harbor League season, and an editor), since the seed's scorer and editor accounts also hold other roles.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvText, verifyTarget } from './staging-checks.mjs';
import { localStackPorts } from './parity/lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// The integration stack, or the stream stack named by SL_STREAM (a, b or c).
const STACK = localStackPorts();
const LOCAL_API = `http://127.0.0.1:${STACK.api}`;

export const ACCOUNTS = [
  { email: 'lamb@iiitkottayam.ac.in', label: 'Dictator', roles: ['dictator'] },
  { email: 'sydney@iiitkottayam.ac.in', label: 'Captain', roles: ['captain'] },
  { email: 'fan45@iiitkottayam.ac.in', label: 'Scorer', roles: ['scorer'], grant: 'scorer' },
  { email: 'fan44@iiitkottayam.ac.in', label: 'Editor', roles: ['editor'], grant: 'editor' },
  { email: 'diana@iiitkottayam.ac.in', label: 'Editor and scorer', roles: ['editor', 'scorer'] },
  { email: 'fan41@iiitkottayam.ac.in', label: 'Referee', roles: ['referee'], grant: 'referee' },
  { email: 'fan43@iiitkottayam.ac.in', label: 'Normal user', roles: [] },
];

export const newPassword = () => `Sl-${randomBytes(9).toString('base64url')}-7a`;

// The project to write to. Only the local stack and the verified staging project are ever returned.
export function target(name, { status, stagingEnv } = {}) {
  if (name === 'local') {
    if (status?.API_URL !== LOCAL_API) throw new Error(`the local stack is not at ${LOCAL_API}; refusing to continue`);
    return { url: status.API_URL, key: status.SECRET_KEY };
  }
  if (name === 'staging') {
    const problems = verifyTarget(stagingEnv ?? {});
    if (problems.length) throw new Error(`refusing to run: ${problems.join('; ')}`);
    return { url: stagingEnv.SUPABASE_URL.replace(/\/+$/, ''), key: stagingEnv.SUPABASE_SECRET_KEY };
  }
  throw new Error('usage: node scripts/test-accounts.mjs local|staging');
}

async function main() {
  const name = process.argv[2];
  let options = {};
  if (name === 'local') {
    const out = execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: join(root, STACK.dir), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    options = { status: JSON.parse(out.slice(out.indexOf('{'))) };
  } else if (name === 'staging') {
    const file = join(root, '.env.staging.local');
    if (!existsSync(file)) throw new Error('.env.staging.local is missing');
    options = { stagingEnv: loadEnvText(readFileSync(file, 'utf8')) };
  }
  const { url, key } = target(name, options);
  const call = async (path, init = {}) => {
    const r = await fetch(url + path, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...init.headers } });
    const text = await r.text();
    if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${path.split('?')[0]} answered ${r.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  const upsert = (table, row, on) => call(`/rest/v1/${table}?on_conflict=${on}`, { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify(row) });

  const users = new Map();
  for (let page = 1; ; page += 1) {
    const { users: batch } = await call(`/auth/v1/admin/users?page=${page}&per_page=200`);
    for (const u of batch) users.set(u.email, u.id);
    if (batch.length < 200) break;
  }
  const missing = ACCOUNTS.filter((a) => !users.has(a.email));
  if (missing.length) throw new Error(`the seed accounts are missing (${missing.map((a) => a.email).join(', ')}); seed the database first`);
  const [season] = await call('/rest/v1/seasons?select=id,divisions!inner(slug)&is_current=is.true&divisions.slug=eq.harbor-league');

  const lines = [`Super League test accounts (${name}). Made ${new Date().toISOString()}; running the script again replaces the passwords.`, ''];
  for (const account of ACCOUNTS) {
    const id = users.get(account.email);
    const password = newPassword();
    await call(`/auth/v1/admin/users/${id}`, { method: 'PUT', body: JSON.stringify({ password, email_confirm: true }) });
    if (account.grant) await upsert('user_roles', { user_id: id, role: account.grant }, 'user_id,role');
    if ((account.grant === 'scorer' || account.grant === 'referee') && season) {
      const table = `${account.grant}_assignments`;
      const held = await call(`/rest/v1/${table}?user_id=eq.${id}&season_id=eq.${season.id}&select=id`);
      if (!held.length) await call(`/rest/v1/${table}`, { method: 'POST', body: JSON.stringify({ user_id: id, season_id: season.id }) });
    }
    lines.push(`${account.label.padEnd(18)} ${account.email.padEnd(30)} ${password}`);
  }
  const folder = join(homedir(), 'sl-test-accounts');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, `${name === 'local' && process.env.SL_STREAM ? `local-${process.env.SL_STREAM}` : name}.txt`);
  writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  process.stdout.write(`${ACCOUNTS.length} accounts have new passwords. They are in ${file}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    process.stderr.write(`test-accounts: ${error.message}\n`);
    process.exit(1);
  });
}
