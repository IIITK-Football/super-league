import { keys, StorageError, storageFor } from '../lib/storage';
import { requestClient } from '../lib/supabase/clients';
import { myRoles } from '../lib/auth/roles';
import { UUID } from '../lib/roster/access';

// A division's optional logo (dictator only). A PNG is stored under a server-generated key in the logos bucket and its
// address saved with update_division, as the caller. A replaced or removed logo's file is deleted only after the new
// value is saved, so a failed save never leaves a division without its image.

const MAX_SIZE = 2 * 1024 * 1024;
const MIN_SIDE = 64;
const MAX_SIDE = 2048;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

type RouteContext = { params: Promise<{ id: string }> };
const json = (body: unknown, status: number) => Response.json(body, { status });

async function authorize(request: Request, id: string) {
  const client = requestClient(request);
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return { response: json({ error: 'Please sign in again.' }, 401) };
  if (!(await myRoles(client)).includes('dictator')) return { response: json({ error: 'Only a dictator can change a division logo.' }, 403) };
  if (!UUID.test(id)) return { response: json({ error: 'Choose a division.' }, 400) };
  const { data: division, error: readError } = await client.from('divisions').select('id, logo_url').eq('id', id).maybeSingle();
  if (readError) throw readError;
  if (!division) return { response: json({ error: 'Division not found.' }, 404) };
  return { client, division: division as { id: string; logo_url: string | null } };
}

async function removeFile(storage: ReturnType<typeof storageFor>, id: string, previous: string | null, keep?: string) {
  const key = previous ? storage.keyFromUrl(previous) : null;
  if (!key || key === keep || !key.startsWith(`divisions/${id}/`)) return;
  try {
    await storage.delete(key);
  } catch (error) {
    console.error('Could not remove an old division logo:', error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  let uploadedKey: string | null = null;
  let storage: ReturnType<typeof storageFor> | null = null;
  try {
    const { id } = await context.params;
    const auth = await authorize(request, id);
    if (auth.response) return auth.response;
    const { client, division } = auth;

    const file = (await request.formData()).get('logo');
    if (!(file instanceof File)) return json({ error: 'Choose a PNG image.' }, 400);
    if (!file.size || file.size > MAX_SIZE) return json({ error: 'A division logo must be no larger than 2 MB.' }, file.size ? 413 : 400);
    if (file.type !== 'image/png') return json({ error: 'A division logo must be a PNG image.' }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 24 || PNG_SIGNATURE.some((value, i) => bytes[i] !== value)) return json({ error: 'The selected file is not a valid PNG image.' }, 400);
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    if (width < MIN_SIDE || height < MIN_SIDE || width > MAX_SIDE || height > MAX_SIDE) {
      return json({ error: `A division logo must be between ${MIN_SIDE} and ${MAX_SIDE} pixels on each side (received ${width}x${height}).` }, 400);
    }

    try {
      storage = storageFor('logos');
    } catch (error) {
      if (error instanceof StorageError) return json({ error: 'Logo storage is not configured on the server.' }, 503);
      throw error;
    }
    uploadedKey = keys.divisionLogo(id, crypto.randomUUID());
    await storage.put(uploadedKey, bytes, 'image/png');
    const logoUrl = storage.publicUrl(uploadedKey);

    const { error: saveError } = await client.rpc('update_division', { p_division: id, p_fields: { logo_url: logoUrl } });
    if (saveError) {
      await storage.delete(uploadedKey).catch((cleanup) => console.error('Could not clean up an unsaved division logo:', cleanup));
      return json({ error: 'Could not save the logo.' }, (saveError as { code?: string }).code === '42501' ? 403 : 500);
    }
    await removeFile(storage, id, division.logo_url, uploadedKey);
    return json({ success: true, data: { logo_url: logoUrl } }, 200);
  } catch (error) {
    console.error('Division logo upload failed:', error);
    if (uploadedKey && storage) await storage.delete(uploadedKey).catch(() => undefined);
    return json({ error: 'Could not save the logo.' }, 500);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const auth = await authorize(request, id);
    if (auth.response) return auth.response;
    const { client, division } = auth;
    const { error: saveError } = await client.rpc('update_division', { p_division: id, p_fields: { logo_url: null } });
    if (saveError) return json({ error: 'Could not remove the logo.' }, (saveError as { code?: string }).code === '42501' ? 403 : 500);
    try {
      await removeFile(storageFor('logos'), id, division.logo_url);
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
    }
    return json({ success: true, data: { logo_url: null } }, 200);
  } catch (error) {
    console.error('Division logo removal failed:', error);
    return json({ error: 'Could not remove the logo.' }, 500);
  }
}
