import { beforeEach, describe, expect, it, vi } from 'vitest';
import { portrait, queue } from '../../src/portraitReview';

const stubs = vi.hoisted(() => ({
  requireUser: vi.fn(), rpc: vi.fn(), row: vi.fn(), source: vi.fn(), upload: vi.fn(), readImage: vi.fn(),
}));
vi.mock('../../src/lib/roster/access', async (importOriginal) => ({
  ...await importOriginal<object>(), requireUser: stubs.requireUser,
}));
vi.mock('../../src/lib/roster/playerImage', async (importOriginal) => ({
  ...await importOriginal<object>(), readPortraitSource: stubs.source, uploadPortrait: stubs.upload, readPortrait: stubs.readImage,
}));

const id = 'a0000000-0000-4000-8000-000000000001';
const url = `https://media.example/players/${id}.png`;
const output = `https://media.example/players/${id}/00000000-0000-4000-8000-000000000002-cutout.png`;
const record = (data: unknown) => ({ data, error: null });
const origin = 'http://localhost/api/admin/portrait-review';
const invoke = (action: string, image = url, version = 'v1') => {
  const body = new FormData();
  Object.entries({ action, player: id, source: image, version }).forEach(([name, value]) => body.set(name, value));
  return portrait.POST(new Request(origin + '/photo', { method: 'POST', body }));
};

beforeEach(() => {
  vi.resetAllMocks();
  const chain = { select: () => chain, eq: () => chain, maybeSingle: stubs.row };
  stubs.requireUser.mockResolvedValue({ supabase: { rpc: stubs.rpc, from: () => chain } });
  stubs.rpc.mockResolvedValue(record(true));
  stubs.row.mockResolvedValue(record({ image_url: url, decision: 'original' }));
  stubs.source.mockImplementation(async () => new Response('source', { headers: { 'X-Portrait-Version': 'v1' } }));
  stubs.upload.mockResolvedValue(output);
  stubs.readImage.mockResolvedValue(Buffer.from('cutout'));
});

describe('dictator portrait review routes', () => {
  it('opens an original for a published cutout with only read operations', async () => {
    stubs.rpc.mockResolvedValueOnce(record(true)).mockResolvedValueOnce(record(url));
    const query = new URLSearchParams({ player: id, image: output, wizard: '1' });
    const response = await portrait.GET(new Request(origin + '/photo?' + query));
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Portrait-Recoverable')).toBe('true');
    expect(stubs.rpc.mock.calls.map(([name]) => name)).toEqual(['is_dictator', 'portrait_review_source']);
    expect(stubs.upload).not.toHaveBeenCalled();
  });

  it('protects a player cutout when no reviewed original can be recovered', async () => {
    stubs.rpc.mockResolvedValueOnce(record(true)).mockResolvedValueOnce(record(output));
    const body = new FormData();
    for (const [key, value] of Object.entries({ player: id, source: output, version: 'v1', wizard: '1', action: 'save' })) body.set(key, value);
    expect((await portrait.POST(new Request(origin + '/photo', { method: 'POST', body }))).status).toBe(409);
    expect(stubs.upload).not.toHaveBeenCalled();
  });

  it('identifies embedded illustrations without consulting portrait storage', async () => {
    stubs.rpc.mockResolvedValueOnce(record(true)).mockResolvedValueOnce(record({
      teams: [], players: [{ id, imageUrl: 'data:image/svg+xml;base64,PHN2Zy8+' }],
    }));
    const response = await queue.GET(new Request(origin));
    expect(response.status).toBe(200);
    expect((await response.json()).data.players[0].decision).toBe('illustration');
    expect(stubs.source).not.toHaveBeenCalled();
  });

  it('refuses other roles before opening or updating a photo', async () => {
    stubs.rpc.mockResolvedValue(record(false));
    expect((await queue.GET(new Request(origin))).status).toBe(403);
    expect((await portrait.GET(new Request(origin + '/photo'))).status).toBe(403);
    expect((await invoke('save')).status).toBe(403);
    expect(stubs.source).not.toHaveBeenCalled();
    expect(stubs.upload).not.toHaveBeenCalled();
  });

  it('skips a recorded cutout and a replaced source before opening storage', async () => {
    stubs.row.mockResolvedValue(record({ image_url: output }));
    expect((await invoke('save', output)).status).toBe(409);
    expect((await invoke('save')).status).toBe(409);
    expect(stubs.source).not.toHaveBeenCalled();
    expect(stubs.upload).not.toHaveBeenCalled();
  });

  it('requires review of the exact version before storing a result', async () => {
    expect((await invoke('save', url, 'v0')).status).toBe(409);
    stubs.row.mockResolvedValue(record({ image_url: url, decision: 'keep' }));
    expect((await invoke('save')).status).toBe(409);
    expect(stubs.upload).not.toHaveBeenCalled();
  });

  it('attaches a fresh immutable cutout through the database compare-and-update', async () => {
    expect((await invoke('save')).status).toBe(200);
    expect(stubs.upload).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^players/${id}/[0-9a-f-]{36}-cutout[.]png$`)), Buffer.from('cutout'));
    expect(stubs.rpc).toHaveBeenLastCalledWith('save_reviewed_portrait', {
      p_player: id, p_image: url, p_version: 'v1', p_cutout: output,
    });
  });

  it('never attaches a result if source bytes changed while the output was uploading', async () => {
    stubs.source.mockResolvedValueOnce(new Response('before', { headers: { 'X-Portrait-Version': 'v1' } }))
      .mockResolvedValueOnce(new Response('after', { headers: { 'X-Portrait-Version': 'v2' } }));
    expect((await invoke('save')).status).toBe(409);
    expect(stubs.rpc).toHaveBeenCalledExactlyOnceWith('is_dictator');
  });

  it('reports a lost database race without retrying the portrait write', async () => {
    stubs.rpc.mockResolvedValueOnce(record(true)).mockResolvedValueOnce(record(false));
    expect((await invoke('save')).status).toBe(409);
    expect(stubs.upload).toHaveBeenCalledTimes(1);
  });
});
