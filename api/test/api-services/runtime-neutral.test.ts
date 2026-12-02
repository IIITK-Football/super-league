// Group: api-services. The handlers the Worker serves are plain Web handlers: nothing in them, or in the shared code,
// depends on the retired Next.js runtime (its packages, route settings or app files).
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { routes } from '../../src/routes';

const api = resolve(__dirname, '../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|js)$/.test(name) ? [path] : [];
});

it('no handler or shared module uses Next.js', () => {
  const offenders = [...files(join(api, 'src/handlers')), ...files(join(api, 'src/lib'))]
    .filter((file) => /from ['"]next(\/|['"])|export const (dynamic|revalidate)\b|^['"]use client['"]/m.test(readFileSync(file, 'utf8')))
    .map((file) => relative(api, file));
  expect(offenders).toEqual([]);
  for (const gone of ['middleware.ts', 'next.config.ts', 'next-env.d.ts', 'src/app/layout.tsx']) expect(existsSync(join(api, gone)), gone).toBe(false);
});

it('has no tracked file left in the retired backend folder', () => {
  expect(execFileSync('git', ['ls-files', 'backend'], { cwd: resolve(api, '..'), encoding: 'utf8' }).trim()).toBe('');
});

it('every handler file is mounted', async () => {
  const table = readFileSync(resolve(__dirname, '../../src/routes.ts'), 'utf8');
  const unmounted = files(join(api, 'src/handlers'))
    .map((file) => relative(join(api, 'src'), file).replace(/\.ts$/, ''))
    .filter((file) => !table.includes(`'./${file}'`));
  expect(unmounted).toEqual([]);
  await Promise.all(routes.map(([, load]) => load()));
});
