// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';

const { db } = vi.hoisted(() => ({ db: { reads: 0, answers: [] } }));

vi.mock('../../lib/supabase', () => {
  const builder = () => {
    const query = {
      select: () => query,
      eq: () => query,
      is: () => query,
      order: () => query,
      then: (resolve, reject) => {
        db.reads += 1;
        return Promise.resolve(db.answers.shift() ?? { data: [{ id: `d${db.reads}`, slug: 'one', seasons: [] }], error: null }).then(resolve, reject);
      },
    };
    return query;
  };
  return { supabase: { from: builder } };
});

import { clearDivisionsCache, useDivisions } from '../useDivisions';

const NAV = { publicOnly: true, withSeasons: true };

const read = async (options) => {
  const view = renderHook(() => useDivisions(options));
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  return view;
};

beforeEach(() => { db.reads = 0; db.answers = []; clearDivisionsCache(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

test('public navigation callers mounted together share one read', async () => {
  const [a, b] = await Promise.all([read(NAV), read(NAV)]);
  expect(db.reads).toBe(1);
  expect(b.result.current.divisions).toEqual(a.result.current.divisions);
});

test('the next page within a minute has the answer at once, and reads again after it', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  (await read(NAV)).unmount();
  vi.advanceTimersByTime(59_000);
  const next = renderHook(() => useDivisions(NAV));
  expect(next.result.current.loading).toBe(false);
  expect(next.result.current.divisions[0].id).toBe('d1');
  expect(db.reads).toBe(1);
  next.unmount();
  vi.advanceTimersByTime(2_000);
  const later = await read(NAV);
  expect(db.reads).toBe(2);
  expect(later.result.current.divisions[0].id).toBe('d2');
});

test('a failed read is not kept', async () => {
  db.answers = [{ data: null, error: { message: 'offline' } }];
  expect((await read(NAV)).result.current.error).toBe('offline');
  expect((await read(NAV)).result.current.error).toBe('');
  expect(db.reads).toBe(2);
});

test('dashboard callers read every time, even after a public read', async () => {
  await read(NAV);
  await read();
  await read();
  await read({ publicOnly: true });
  await read({ publicOnly: true });
  await read({ withSeasons: true });
  expect(db.reads).toBe(6);
});
