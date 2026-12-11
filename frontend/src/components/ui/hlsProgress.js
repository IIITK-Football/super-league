// The loading line's share of the video: stages the player reaches, then the bytes of the first chunk as they arrive.
// The app's code having run is the first share; the opening's playlists the second; the first chunk the rest.
export const STAGE = { code: 0.15, playlists: 0.4 };

// A fragment loader for hls.js that reports how much of the first main fragment has arrived, from `Base` (hls.js's
// own loader). `onShare` receives 0 to 1 for that fragment only; later fragments load without reporting.
export function firstChunkLoader(Base, onShare) {
  let first = null;
  let landed = false;
  return class FirstChunkLoader extends Base {
    loadprogress(event) {
      super.loadprogress(event);
      const frag = this.context?.frag;
      if (landed || !frag || frag.type !== 'main') return;
      first ??= frag.sn;
      if (frag.sn !== first) return;
      const total = event.lengthComputable ? event.total : this.stats?.total;
      if (total > 0) onShare(Math.min(1, event.loaded / total));
      if (event.loaded >= total && total > 0) landed = true;
    }
  };
}

// The line's position for a share of the first chunk.
export const chunkProgress = (share) => STAGE.playlists + (1 - STAGE.playlists) * Math.min(1, Math.max(0, share));
