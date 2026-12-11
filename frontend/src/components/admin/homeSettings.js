// Start times are typed as minutes and seconds ("1:05") or seconds ("65"), separated by commas.
export function parseStarts(text) {
  const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
  const values = parts.map((part) => {
    const match = part.match(/^(?:(\d{1,3}):([0-5]\d(?:\.\d+)?)|(\d{1,5}(?:\.\d+)?))$/);
    if (!match) return null;
    return match[3] !== undefined ? Number(match[3]) : Number(match[1]) * 60 + Number(match[2]);
  });
  if (values.includes(null)) return { error: `"${parts[values.indexOf(null)]}" is not a time. Write 0:00, 0:20 or 65.` };
  if (values.length > 20) return { error: 'Use at most twenty start times.' };
  return { values };
}

export const formatStart = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}${seconds % 1 ? String(seconds % 1).slice(1, 4) : ''}`;

// Three qualities from one horizontal source file, laid out as the app expects. Picture comes first (owner, 2026-11-30:
// the college Wi-Fi is fast): each quality is encoded to a visual target (CRF) with a generous ceiling, scaled sharply
// and never above the source's own size. There is no sound: `-an` drops the audio, and the upload check refuses it.
const LADDER = [
  { width: 1440, crf: 16, max: 30 },
  { width: 1080, crf: 18, max: 16 },
  { width: 720, crf: 20, max: 8 },
];

export const encodeCommand = (folder) => [
  'mkdir -p ' + folder + ' && ffmpeg -i showcase.mp4 \\',
  `  -filter_complex "[0:v]split=3[a][b][c];${LADDER.map(({ width }, i) => `[${'abc'[i]}]scale=w='min(${width},iw)':h=-2:flags=lanczos[q${i}]`).join(';')}" \\`,
  '  -map "[q0]" -map "[q1]" -map "[q2]" -an -c:v libx264 -preset slower -profile:v high -pix_fmt yuv420p \\',
  `  ${LADDER.map(({ crf, max }, i) => `-crf:v:${i} ${crf} -maxrate:v:${i} ${max}M -bufsize:v:${i} ${max * 2}M`).join(' ')} \\`,
  '  -force_key_frames "expr:gte(t,n_forced*2)" -sc_threshold 0 \\',
  '  -f hls -hls_time 4 -hls_playlist_type vod -hls_flags independent_segments \\',
  `  -hls_segment_filename "${folder}/v%v/chunk_%03d.ts" -master_pl_name master.m3u8 \\`,
  `  -var_stream_map "v:0 v:1 v:2" "${folder}/v%v/index.m3u8"`,
].join('\n');
