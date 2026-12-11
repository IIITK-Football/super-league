// The dictator's media port (D-06): copy every stored file into the organised buckets, verify each copy byte for byte,
// then (and only then) point the stored addresses at the new copies. The old buckets are only ever read, so the port is
// reversible at any point: undo puts every address back exactly. Every route checks the caller is a dictator, works with
// the caller's own client, and the database functions check again.
import { handleError } from './lib/errorHandler';
import { requestClient } from './lib/supabase/clients';
import { portBucket } from './lib/storage';
import { NEW_BINDING, PURPOSES, oldBuckets, planMoves, type ListedObject, type Purpose, type Reference } from './lib/mediaPort';

type Client = ReturnType<typeof requestClient>;
type Run = (ctx: { supabase: Client; body: Record<string, unknown> }) => Promise<unknown>;

const MAX_OBJECT_BYTES = 40 * 1024 * 1024;
const PLAN_CHUNK = 400;

function dictatorRoute(name: string, run: Run) {
  return async (request: Request) => {
    try {
      if (!request.headers.get('authorization')) throw { status: 401 };
      const supabase = requestClient(request);
      const [{ data: { user } }, { data: allowed, error: roleError }] = await Promise.all([supabase.auth.getUser(), supabase.rpc('is_dictator')]);
      if (!user) throw { status: 401 };
      if (roleError) throw roleError;
      if (!allowed) throw { status: 403, message: 'Only a dictator can port media.' };
      const body = request.method === 'GET' ? {} : ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      if (typeof body !== 'object' || Array.isArray(body)) throw { status: 400 };
      return Response.json({ success: true, data: await run({ supabase, body }) });
    } catch (error) {
      return handleError(error, name);
    }
  };
}

const environment = () => process.env.SL_ENVIRONMENT ?? 'local';
const basesFromEnvironment = (): Partial<Record<Purpose, string>> => ({
  players: process.env.MEDIA_BASE_PLAYERS, logos: process.env.MEDIA_BASE_LOGOS, news: process.env.MEDIA_BASE_NEWS,
  playstyles: process.env.MEDIA_BASE_PLAYSTYLES, screenshots: process.env.MEDIA_BASE_SCREENSHOTS,
});
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (data: ArrayBuffer) => hex(await crypto.subtle.digest('SHA-256', data));
const must = <T>(result: { data: T; error: unknown }): T => {
  if (result.error) throw result.error;
  return result.data;
};

async function listBucket(binding: string, name: string): Promise<ListedObject[]> {
  const bucket = portBucket(binding);
  if (!bucket) return [];
  const found: ListedObject[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ cursor, limit: 1000, include: ['httpMetadata'] });
    for (const object of page.objects) found.push({ bucket: name, key: object.key, size: object.size, contentType: object.httpMetadata?.contentType ?? null });
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return found;
}

// What the screen shows: which buckets this environment can read and write, and the counts so far.
export const mediaPortStatus = { GET: dictatorRoute('media port status', async ({ supabase }) => {
  const counts = must(await supabase.rpc('media_port_status')) ?? [];
  return {
    environment: environment(),
    sources: oldBuckets(environment()).map((bucket) => ({ name: bucket.name, purpose: bucket.purpose, bound: !!portBucket(bucket.binding) })),
    targets: PURPOSES.map((purpose) => ({ purpose, bound: !!portBucket(NEW_BINDING[purpose]), base: basesFromEnvironment()[purpose] ?? null })),
    counts,
  };
}) };

// Reads every old bucket and the database, and records what would be copied and which addresses would change.
export const mediaPortPlan = { POST: dictatorRoute('media port plan', async ({ supabase }) => {
  const buckets = oldBuckets(environment()).filter((bucket) => portBucket(bucket.binding));
  if (!buckets.length) throw { status: 400, message: 'No old bucket is bound in this environment.' };
  const objects = (await Promise.all(buckets.map((bucket) => listBucket(bucket.binding, bucket.name)))).flat();
  const prefixes = buckets.flatMap((bucket) => bucket.prefixes);
  const rows = prefixes.length ? must(await supabase.rpc('media_references', { p_prefixes: prefixes })) as { table_name: string; column_name: string; row_id: string; url: string }[] : [];
  const references: Reference[] = (rows ?? []).map((row) => ({ table: row.table_name, column: row.column_name, rowId: row.row_id, url: row.url }));
  const plan = planMoves({ buckets, objects, references, bases: basesFromEnvironment() });
  const notBound = [...new Set(plan.moves.map((move) => move.purpose))].filter((purpose) => !portBucket(NEW_BINDING[purpose]));
  if (notBound.length) throw { status: 400, message: `The new bucket for ${notBound.join(', ')} is not bound in this environment.` };
  let at = 0;
  do {
    must(await supabase.rpc('media_save_plan_chunk', { p_moves: plan.moves.slice(at, at + PLAN_CHUNK), p_first: at === 0 }));
    at += PLAN_CHUNK;
  } while (at < plan.moves.length);
  return {
    objects: objects.length, moves: plan.moves.length, rewrites: plan.moves.filter((move) => move.rewrite_table).length,
    missing: plan.missing.slice(0, 50), missingCount: plan.missing.length, unplaced: plan.unplaced,
  };
}) };

// Copies the next batch, reading each copy back and comparing its checksum before it counts as verified.
export const mediaPortCopy = { POST: dictatorRoute('media port copy', async ({ supabase, body }) => {
  const limit = Math.min(Math.max(Number(body.limit) || 8, 1), 20);
  const moves = (must(await supabase.rpc('media_next_moves', { p_limit: limit })) ?? []) as {
    id: number; purpose: Purpose; old_bucket: string; old_key: string; new_key: string;
  }[];
  const sources = new Map(oldBuckets(environment()).map((bucket) => [bucket.name, bucket]));
  let verified = 0;
  let failed = 0;
  for (const move of moves) {
    const finish = async (status: 'verified' | 'failed', sha: string | null, size: number | null, type: string | null, error: string | null) => {
      must(await supabase.rpc('media_finish_move', { p_id: move.id, p_status: status, p_sha256: sha, p_size: size, p_type: type, p_error: error }));
      if (status === 'verified') verified += 1; else failed += 1;
    };
    try {
      const from = sources.get(move.old_bucket);
      const source = from && portBucket(from.binding);
      const target = portBucket(NEW_BINDING[move.purpose]);
      if (!source || !target) { await finish('failed', null, null, null, 'A bucket is not bound in this environment.'); continue; }
      const original = await source.get(move.old_key);
      if (!original) { await finish('failed', null, null, null, 'The file is not in the old bucket.'); continue; }
      if (original.size > MAX_OBJECT_BYTES) { await finish('failed', null, original.size, null, 'The file is too large to copy here; copy it with Wrangler.'); continue; }
      const bytes = await original.arrayBuffer();
      const sum = await sha256(bytes);
      const type = original.httpMetadata?.contentType ?? null;
      await target.put(move.new_key, bytes, { httpMetadata: { ...(type ? { contentType: type } : {}), cacheControl: original.httpMetadata?.cacheControl ?? 'public, max-age=3600' } });
      const copy = await target.get(move.new_key);
      if (!copy) { await finish('failed', null, null, null, 'The copy could not be read back.'); continue; }
      const back = await copy.arrayBuffer();
      if (back.byteLength !== bytes.byteLength || (await sha256(back)) !== sum) { await finish('failed', null, null, null, 'The copy does not match the original.'); continue; }
      await finish('verified', sum, bytes.byteLength, type, null);
    } catch (error) {
      console.error('media port copy failed:', move.old_bucket, move.old_key, error);
      await finish('failed', null, null, null, 'The copy failed.').catch(() => undefined);
    }
  }
  const counts = (must(await supabase.rpc('media_port_status')) ?? []) as { planned: number; failed: number }[];
  return { processed: moves.length, verified, failed, remaining: counts.reduce((sum, row) => sum + Number(row.planned), 0), failedTotal: counts.reduce((sum, row) => sum + Number(row.failed), 0) };
}) };

export const mediaPortApply = { POST: dictatorRoute('media port apply', async ({ supabase }) => ({ rewritten: must(await supabase.rpc('apply_media_moves')) })) };
export const mediaPortUndo = { POST: dictatorRoute('media port undo', async ({ supabase }) => ({ restored: must(await supabase.rpc('undo_media_moves')) })) };
