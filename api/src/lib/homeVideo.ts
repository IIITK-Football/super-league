// The home page's showcase video: an HLS folder the owner uploads to the video bucket by hand. The app fixes every
// name, so nothing about the video is typed except which version is published and where its showcases start.
// A replacement takes the next version: video segments are cached for a year, so a folder is never overwritten.
import { readVideo } from './storage';

// Staging has its own copy of the bucket, so a staging upload never touches production's.
// The new video bucket; a stream is a folder under video/ in it.
export const videoBucket = () => `sl-${({ production: 'prod', staging: 'staging' } as Record<string, string>)[process.env.SL_ENVIRONMENT ?? ''] ?? 'local'}-media-video`;
export const videoBucketUrl = () => `https://dash.cloudflare.com/?to=/:account/r2/default/buckets/${videoBucket()}`;
export const VIDEO_FOLDER = /^home-v[1-9]\d{0,3}$/;
export const videoFolder = (version: number) => `home-v${version}`;
export const VIDEO_FILES = ['master.m3u8', 'v0/index.m3u8', 'v0/chunk_000.ts', 'v1/index.m3u8', 'v1/chunk_000.ts', 'v2/index.m3u8', 'v2/chunk_000.ts'];

const invalid = (message: string) => Object.assign(new Error(message), { code: '22023' });

const read = (key: string, method: 'GET' | 'HEAD' = 'GET') => readVideo(key, { method }).catch(() => null);

const entries = (playlist: string) => playlist.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));

// Checks that the uploaded folder can be played and that every start time falls inside the video.
export async function checkVideo(version: number, starts: number[]): Promise<{ duration: number }> {
  const folder = videoFolder(version);
  // Playlists are resolved against a fixed internal origin, so only a path inside the folder passes.
  const root = `https://video.internal/${folder}/`;
  const missing = (file: string) => invalid(`${folder}/${file} was not found in the "${videoBucket()}" bucket (inside its video folder). Upload the whole folder, then save again.`);
  // Playlists name their files relative to themselves; every name must stay inside the folder.
  const inside = (name: string, from: string) => {
    const url = new URL(name, from).toString();
    if (!url.startsWith(root)) throw invalid(`${folder}/master.m3u8 points outside its folder.`);
    return url;
  };
  const key = (url: string) => `${folder}/${url.slice(root.length)}`;

  const master = await read(`${folder}/master.m3u8`);
  if (!master?.ok) throw missing('master.m3u8');
  const text = await master.text();
  const [first] = entries(text);
  if (!text.startsWith('#EXTM3U') || !first) throw invalid(`${folder}/master.m3u8 is not an HLS playlist.`);

  // The home video is silent: an audio track costs data and makes browsers (Safari most) refuse to start it by itself.
  if (/CODECS="[^"]*(mp4a|ac-3|ec-3|opus)|#EXT-X-MEDIA:[^\n]*TYPE=AUDIO/i.test(text)) {
    throw invalid(`${folder} has sound. The home video must be silent: encode it with the command shown here, which removes the audio.`);
  }

  const variantUrl = inside(first, `${root}master.m3u8`);
  const variant = await read(key(variantUrl));
  if (!variant?.ok) throw missing(first);
  const playlist = await variant.text();
  const duration = [...playlist.matchAll(/^#EXTINF:([\d.]+)/gm)].reduce((sum, match) => sum + Number(match[1]), 0);
  const [segment] = entries(playlist);
  if (!duration || !segment) throw invalid(`${folder}/${first} lists no video segments.`);
  const segmentUrl = inside(segment, variantUrl);
  if (!(await read(key(segmentUrl), 'HEAD'))?.ok) throw missing(segmentUrl.slice(root.length));

  const late = starts.find((start) => start >= duration);
  if (late !== undefined) throw invalid(`The start time ${late}s is past the end of the video (${Math.floor(duration)}s).`);
  return { duration };
}
