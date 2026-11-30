// The home page's showcase video: an HLS folder the owner uploads to the video bucket by hand. The app fixes every
// name, so nothing about the video is typed except which version is published and where its showcases start.
// A replacement takes the next version: video segments are cached for a year, so a folder is never overwritten.
import { videoBase } from './storage';

export const VIDEO_BUCKET = 'intro';
export const VIDEO_BUCKET_URL = `https://dash.cloudflare.com/?to=/:account/r2/default/buckets/${VIDEO_BUCKET}`;
export const VIDEO_FOLDER = /^home-v[1-9]\d{0,3}$/;
export const videoFolder = (version: number) => `home-v${version}`;
export const VIDEO_FILES = ['master.m3u8', 'poster.avif', 'v0/index.m3u8', 'v0/chunk_000.ts', 'v1/index.m3u8', 'v1/chunk_000.ts', 'v2/index.m3u8', 'v2/chunk_000.ts'];

const invalid = (message: string) => Object.assign(new Error(message), { code: '22023' });

async function read(url: string, method: 'GET' | 'HEAD' = 'GET') {
  return fetch(url, { method, cache: 'no-store' }).catch(() => null);
}

const entries = (playlist: string) => playlist.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));

// Checks that the uploaded folder can be played and that every start time falls inside the video.
export async function checkVideo(version: number, starts: number[]): Promise<{ duration: number }> {
  const folder = videoFolder(version);
  const root = `${videoBase()}/${folder}/`;
  const missing = (file: string) => invalid(`${folder}/${file} was not found in the "${VIDEO_BUCKET}" bucket. Upload the whole folder, then save again.`);

  const master = await read(`${root}master.m3u8`);
  if (!master?.ok) throw missing('master.m3u8');
  const text = await master.text();
  const [first] = entries(text);
  if (!text.startsWith('#EXTM3U') || !first) throw invalid(`${folder}/master.m3u8 is not an HLS playlist.`);

  const variantUrl = new URL(first, `${root}master.m3u8`).toString();
  if (!variantUrl.startsWith(root)) throw invalid(`${folder}/master.m3u8 points outside its folder.`);
  const variant = await read(variantUrl);
  if (!variant?.ok) throw missing(first);
  const playlist = await variant.text();
  const duration = [...playlist.matchAll(/^#EXTINF:([\d.]+)/gm)].reduce((sum, match) => sum + Number(match[1]), 0);
  const [segment] = entries(playlist);
  if (!duration || !segment) throw invalid(`${folder}/${first} lists no video segments.`);
  if (!(await read(new URL(segment, variantUrl).toString(), 'HEAD'))?.ok) throw missing(new URL(segment, variantUrl).pathname.split(`/${folder}/`)[1] ?? segment);
  if (!(await read(`${root}poster.avif`, 'HEAD'))?.ok) throw missing('poster.avif');

  const late = starts.find((start) => start >= duration);
  if (late !== undefined) throw invalid(`The start time ${late}s is past the end of the video (${Math.floor(duration)}s).`);
  return { duration };
}
