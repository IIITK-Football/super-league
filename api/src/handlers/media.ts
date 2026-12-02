
import { VIDEO_FOLDER } from '../lib/homeVideo';
import { isAssetBucket, readAsset, readVideo, StorageError } from '../lib/storage';

const allowedStreams = new Set([
  'superLeague1', 'superLeague2', 'superLeague3',
  'wsl1', 'wsl2', 'wsl3',
  'freshers1', 'freshers2', 'freshers3',
]);

type RouteContext = { params: Promise<{ path: string[] }> };

// Playlists name their files relative to themselves. They are resolved against a fixed internal origin, never a real
// host, so only a path inside the same stream folder can survive.
const ORIGIN = 'https://video.internal';

function getAllowedPath(path: string[]) {
  if (!path.length || path.some((part) => !/^[a-zA-Z0-9._-]+$/.test(part) || part === '.' || part === '..')) return null;
  if (!allowedStreams.has(path[0]) && !VIDEO_FOLDER.test(path[0])) return null;
  return path.join('/');
}

// The same-origin URL of a playlist entry, or null when it points outside the stream (another host, another folder).
function localMediaUrl(reference: string, from: string, stream: string) {
  let resolved: URL;
  try {
    resolved = new URL(reference, `${ORIGIN}/${from}`);
  } catch {
    return null;
  }
  if (resolved.origin !== ORIGIN || !resolved.pathname.startsWith(`/${stream}/`)) return null;
  return `/api/media${resolved.pathname}`;
}

function rewritePlaylist(playlist: string, from: string, stream: string) {
  const lines: string[] = [];
  for (const line of playlist.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      lines.push(line);
    } else if (trimmed.startsWith('#')) {
      // A tag whose file leaves the stream is dropped whole, so a player never sees an outside reference.
      let outside = false;
      const tag = line.replace(/URI="([^"]*)"/g, (_match, uri: string) => {
        const local = localMediaUrl(uri, from, stream);
        if (!local) outside = true;
        return `URI="${local ?? ''}"`;
      });
      if (!outside) lines.push(tag);
    } else {
      const local = localMediaUrl(trimmed, from, stream);
      if (local) lines.push(local);
    }
  }
  return lines.join('\n');
}

// /api/media/<bucket>/<file>: a read-only public asset bucket (play-style icons, share images, older portraits).
async function serveAsset(request: Request, path: string[]) {
  if (path.length !== 2) return Response.json({ error: 'Media path not found' }, { status: 404 });
  try {
    return await readAsset(path[0] as 'playstyles', path[1], request.method === 'HEAD' ? 'HEAD' : 'GET');
  } catch (error) {
    if (error instanceof StorageError) return Response.json({ error: 'Media storage is not configured' }, { status: 503 });
    console.error('Asset read failed:', error);
    return Response.json({ error: 'Could not load this file' }, { status: 502 });
  }
}

async function serveMedia(request: Request, context: RouteContext) {
  const { path } = await context.params;
  if (isAssetBucket(path[0] ?? '')) return serveAsset(request, path);
  const relativePath = getAllowedPath(path);
  if (!relativePath) return Response.json({ error: 'Media path not found' }, { status: 404 });

  try {
    const response = await readVideo(relativePath, { method: request.method === 'HEAD' ? 'HEAD' : 'GET', range: request.headers.get('range') });
    if (!response.ok) {
      const headers = new Headers();
      const range = response.headers.get('content-range');
      if (range) headers.set('content-range', range);
      return new Response(null, { status: response.status, headers });
    }

    if (relativePath.endsWith('.m3u8')) {
      return new Response(rewritePlaylist(await response.text(), relativePath, path[0]), {
        headers: {
          'Content-Type': 'application/vnd.apple.mpegurl',
          'Cache-Control': 'public, max-age=30',
        },
      });
    }

    const responseHeaders = new Headers({
      'Content-Type': response.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Accept-Ranges': 'bytes',
    });
    for (const header of ['content-length', 'content-range']) {
      const value = response.headers.get(header);
      if (value) responseHeaders.set(header, value);
    }
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch (error) {
    if (error instanceof StorageError) return Response.json({ error: 'Video storage is not configured' }, { status: 503 });
    console.error('Video read failed:', error);
    return Response.json({ error: 'Could not load this video' }, { status: 502 });
  }
}

export async function GET(request: Request, context: RouteContext) {
  return serveMedia(request, context);
}

export async function HEAD(request: Request, context: RouteContext) {
  return serveMedia(request, context);
}
