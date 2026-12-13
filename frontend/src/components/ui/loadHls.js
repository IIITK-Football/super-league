// hls.js is large and only the showcase video needs it, so it is its own download. A page that knows it will play the
// video calls this early, alongside its data, so the player is there by the time the footage's address is.
let pending = null;
export const loadHls = () => {
  pending ??= import('hls.js').then((module) => module.default).catch((error) => { pending = null; throw error; });
  return pending;
};
