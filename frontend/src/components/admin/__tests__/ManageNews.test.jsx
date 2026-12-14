// @vitest-environment jsdom
// Group: frontend-components. News images upload THROUGH the API (multipart to /admin/newsletter/image with the
// session token), never to a presigned storage URL; the article is published with the public URL the API returns;
// an upload refusal is shown and nothing is published.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } }));
vi.mock('../../../hooks/useApi', () => ({ useApi: () => ({ data: { data: [] }, refetch: vi.fn() }) }));
vi.mock('../../../lib/api', () => ({ API_BASE_URL: '/api' }));
let coverSize = { width: 1024, height: 512 };
vi.mock('../../../lib/imageSize', () => ({ readImageSize: async () => coverSize }));
const { default: ManageNews } = await import('../ManageNews.jsx');

let calls;
let uploadResponse;
beforeEach(() => {
  calls = [];
  coverSize = { width: 1024, height: 512 };
  uploadResponse = { status: 200, body: { success: true, publicUrl: 'https://pub-news.r2.dev/news/abc.png' } };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    calls.push({ url, init });
    if (url === '/api/admin/newsletter/image') return new Response(JSON.stringify(uploadResponse.body), { status: uploadResponse.status });
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fillAndSubmit() {
  render(<ManageNews />);
  fireEvent.change(screen.getByPlaceholderText('Headline / Title'), { target: { value: 'Final report' } });
  fireEvent.change(screen.getByPlaceholderText('Short Summary (Subtitle)'), { target: { value: 'A summary' } });
  fireEvent.change(screen.getByPlaceholderText('Write a paragraph...'), { target: { value: 'Body' } });
  const [hero] = document.querySelectorAll('input[type="file"]');
  fireEvent.change(hero, { target: { files: [new File(['x'], 'my photo.png', { type: 'image/png' })] } });
  return screen.getByText('Publish Article');
}
const publishNow = async () => { const button = fillAndSubmit(); await screen.findByText(/Chosen: my photo\.png/); fireEvent.click(button); };

describe('news image upload', () => {
  it('uploads the image through the API and publishes with the returned public URL', async () => {
    await publishNow();
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/newsletter')).toBe(true));
    const upload = calls.find((c) => c.url === '/api/admin/newsletter/image');
    expect(upload.init.method).toBe('POST');
    expect(upload.init.headers.Authorization).toBe('Bearer tok');
    expect(upload.init.body).toBeInstanceOf(FormData);
    expect(upload.init.body.get('image').name).toBe('my photo.png');
    expect(upload.init.body.get('purpose')).toBe('cover');
    expect(calls.some((c) => /upload-url|r2\.cloudflarestorage/.test(c.url))).toBe(false);
    const publish = calls.find((c) => c.url === '/api/admin/newsletter');
    expect(JSON.parse(publish.init.body).image_url).toBe('https://pub-news.r2.dev/news/abc.png');
  });

  it('shows the refusal and publishes nothing when the upload is refused', async () => {
    uploadResponse = { status: 403, body: { success: false, error: 'Only an editor or a dictator can upload news images.' } };
    await publishNow();
    expect((await screen.findByRole('alert')).textContent).toBe('The article was not published: Only an editor or a dictator can upload news images.');
    expect(calls.some((c) => c.url === '/api/admin/newsletter')).toBe(false);
  });

  it('marks the cover as required and publishes nothing without one', async () => {
    render(<ManageNews />);
    expect(screen.getByLabelText('Cover image').getAttribute('aria-required')).toBe('true');
    expect(screen.getByText(/Required\. Exactly 1024×512 pixels/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Headline / Title'), { target: { value: 'No cover' } });
    fireEvent.change(screen.getByPlaceholderText('Short Summary (Subtitle)'), { target: { value: 'A summary' } });
    fireEvent.change(screen.getByPlaceholderText('Write a paragraph...'), { target: { value: 'Body' } });
    fireEvent.click(screen.getByText('Publish Article'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/needs a cover image of exactly 1024×512/);
    expect(calls).toEqual([]);
  });

  it('rejects a cover of another size in the browser, naming the size needed and the size chosen', async () => {
    coverSize = { width: 1200, height: 630 };
    const button = fillAndSubmit();
    expect((await screen.findByRole('alert')).textContent).toBe('The cover must be exactly 1024×512 pixels. This one is 1200×630.');
    fireEvent.click(button);
    await screen.findByText(/needs a cover image/);
    expect(calls).toEqual([]);
  });

  it('shows the server size refusal when the upload says 422', async () => {
    uploadResponse = { status: 422, body: { success: false, error: 'The cover must be exactly 1024×512 pixels. This one is 800×400.' } };
    await publishNow();
    expect((await screen.findByRole('alert')).textContent).toMatch(/exactly 1024×512 pixels\. This one is 800×400/);
    expect(calls.some((c) => c.url === '/api/admin/newsletter')).toBe(false);
  });

  it('uploads an inline image of any size without the cover check', async () => {
    render(<ManageNews />);
    fireEvent.click(screen.getByText('Add Image'));
    const inputs = document.querySelectorAll('input[type="file"]');
    fireEvent.change(inputs[1], { target: { files: [new File(['x'], 'inline.png', { type: 'image/png' })] } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
