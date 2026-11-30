import { API_BASE_URL } from '../../lib/api';

// The home video: one stitched HLS file, stored sideways, played on every division, opened at the next of its start
// times. One of today's clips stands in until the owner supplies the stitched file; the file and its times then become
// dictator settings.
export const FOOTAGE = {
  src: `${API_BASE_URL}/media/wsl1/master.m3u8`, poster: '/design-footage.avif', alt: 'League match footage',
  sideways: true, timestamps: [0, 2, 4],
};
