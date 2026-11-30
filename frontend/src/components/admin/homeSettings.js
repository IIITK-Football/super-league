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

// Three qualities from one sideways source file, laid out as the app expects.
export const encodeCommand = (folder) => [
  'mkdir -p ' + folder + ' && ffmpeg -i showcase.mp4 \\',
  '  -filter_complex "[0:v]split=3[a][b][c];[a]scale=1080:-2[hi];[b]scale=720:-2[mid];[c]scale=480:-2[low]" \\',
  '  -map "[hi]" -map "[mid]" -map "[low]" -an -c:v libx264 -preset slow -pix_fmt yuv420p \\',
  '  -b:v:0 5M -b:v:1 2.8M -b:v:2 1.4M -force_key_frames "expr:gte(t,n_forced*2)" -sc_threshold 0 \\',
  '  -f hls -hls_time 4 -hls_playlist_type vod -hls_flags independent_segments \\',
  `  -hls_segment_filename "${folder}/v%v/chunk_%03d.ts" -master_pl_name master.m3u8 \\`,
  `  -var_stream_map "v:0 v:1 v:2" "${folder}/v%v/index.m3u8" \\`,
  `  && ffmpeg -i showcase.mp4 -frames:v 1 -vf scale=720:-2 -c:v libsvtav1 ${folder}/poster.avif`,
].join('\n');
