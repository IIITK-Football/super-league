// Group: api-services. The Worker's build configuration: no path alias, no removed TypeScript options, a current
// compatibility date with the Node APIs, and no import that reaches the retired backend folder.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const api = resolve(__dirname, '../..');
const read = (file: string) => readFileSync(resolve(api, file), 'utf8').replace(/^\s*\/\/.*$/gm, '');

it('uses relative imports only, without the removed baseUrl option or an alias', () => {
  const { compilerOptions } = JSON.parse(read('tsconfig.json'));
  expect(compilerOptions).not.toHaveProperty('baseUrl');
  expect(compilerOptions).not.toHaveProperty('paths');
  const alias = (pattern: string) => {
    try {
      return execFileSync('git', ['grep', '-l', '-E', pattern, '--', 'api/src', 'api/test', 'frontend/src'], { encoding: 'utf8' }).trim();
    } catch {
      return '';
    }
  };
  expect(alias("from '@/|import\\('@/|mock\\('@/")).toBe('');
  expect(alias("(from|import\\(|mock\\()\\s*['\"][./]*/backend/")).toBe('');
});

it('runs every environment on a current compatibility date with the Node APIs', () => {
  const config = JSON.parse(read('wrangler.jsonc').replace(/,(\s*[}\]])/g, '$1'));
  expect(config.compatibility_date >= '2026-11-20').toBe(true);
  expect(config.compatibility_flags).toContain('nodejs_compat');
  for (const env of Object.values(config.env as Record<string, { compatibility_date?: string }>)) {
    expect(env.compatibility_date).toBeUndefined();
  }
});
