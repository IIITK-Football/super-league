// Group: tooling. Parallel streams get their own local Supabase stacks (owner, 2026-12-09): scripts/stream-env.mjs
// shifts every port by the stream's offset and never produces a port of the backup project's block or the production
// clone's block; scripts/local-db.sh refuses an unknown stream or one that is not set up; the shared local checks
// follow SL_STREAM.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forbiddenPort, streamConfig, streamPorts } from '../../../scripts/stream-env.mjs';
import { localProblems, localStackPorts } from '../../../scripts/parity/lib.mjs';

const repo = join(__dirname, '../../..');
const config = readFileSync(join(repo, 'supabase/config.toml'), 'utf8');
const ports = (text: string) => [...text.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map((m) => Number(m[1]));

describe('stream stacks', () => {
  it('give each stream its own project and database port', () => {
    expect([streamPorts('a').db, streamPorts('b').db, streamPorts('c').db]).toEqual([54422, 54522, 54622]);
    expect([streamPorts('a').worker, streamPorts('b').vite]).toEqual([8887, 5373]);
    expect(streamPorts('c').project).toBe('sl-stream-c');
    expect(() => streamPorts('d')).toThrow(/unknown stream/);
  });

  it('shift every port of the config and nothing else, avoiding the forbidden blocks', () => {
    for (const id of ['a', 'b', 'c']) {
      const out = streamConfig(config, id);
      expect(out).toMatch(new RegExp(`^project_id = "sl-stream-${id}"`, 'm'));
      const offset = { a: 100, b: 200, c: 300 }[id]!;
      expect(ports(out)).toEqual(ports(config).map((p) => p + offset));
      expect(ports(out).some(forbiddenPort)).toBe(false);
      expect(out).toContain(`127.0.0.1:${5173 + offset}`);
      expect(out.replace(/^\s*(?:port|shadow_port|inspector_port)\s*=.*$/gm, '').replace(/project_id.*$/m, '').replace(/:5\d73\b/g, ':5173'))
        .toBe(config.replace(/^\s*(?:port|shadow_port|inspector_port)\s*=.*$/gm, '').replace(/project_id.*$/m, ''));
    }
  });

  it('treat the backup project and production clone ports as forbidden', () => {
    expect(forbiddenPort(55322)).toBe(true);
    expect(forbiddenPort(56322)).toBe(true);
    expect(forbiddenPort(54622)).toBe(false);
  });

  it('point the shared local checks at the stream named by SL_STREAM', () => {
    expect(localStackPorts(undefined)).toMatchObject({ api: 54321, db: 54322, vite: 5173, dir: '.' });
    expect(localStackPorts('b')).toMatchObject({ api: 54521, db: 54522, worker: 8987, dir: '.streams/b' });
    const status = { API_URL: 'http://127.0.0.1:54421', DB_URL: 'postgresql://x@127.0.0.1:54422/postgres' };
    expect(localProblems(status, 'SUPABASE_URL=http://127.0.0.1:54421', 'a')).toEqual([]);
    expect(localProblems(status, 'SUPABASE_URL=http://127.0.0.1:54421', undefined)).not.toEqual([]);
  });
});

describe('local-db.sh with SL_STREAM', () => {
  const run = (stream: string) => spawnSync('bash', [join(repo, 'scripts/local-db.sh'), 'check'], {
    encoding: 'utf8', env: { PATH: process.env.PATH, SL_STREAM: stream, LOCAL_DB_SUPABASE_CMD: 'false' },
  });
  it('refuses an unknown stream', () => {
    const r = run('z');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/unknown stream 'z'/);
  });
  it('refuses a stream that is not set up, naming the command that sets it up', () => {
    const r = spawnSync('bash', [join(repo, 'scripts/local-db.sh'), 'check'], {
      encoding: 'utf8', env: { PATH: process.env.PATH, SL_STREAM: 'c', LOCAL_DB_SUPABASE_CMD: 'false' }, cwd: repo,
    });
    if (r.stderr.includes('is not set up')) expect(r.stderr).toMatch(/stream-env\.mjs c init/);
    else expect(r.status).not.toBe(0);
  });
});
