import { API_BASE_URL } from '../../lib/api';

// The home video: one stitched HLS file, stored sideways, played on every division, opened at the next of its start
// times. The first folder, home-v1, holds one of the older clips until the owner supplies the stitched file; the file and its times then become
// dictator settings.
export const FOOTAGE = {
  src: `${API_BASE_URL}/media/home-v1/master.m3u8`, alt: 'League match footage',
  sideways: true, timestamps: [0, 2, 4],
};
