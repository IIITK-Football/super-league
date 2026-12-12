// Registers the scorer workspace's offline shell (public/scorer-sw.js) for scorer pages only, then hands it the files
// this page already loaded, so a reload with no connection still opens the workspace. Does nothing where service
// workers are unavailable (an insecure origin, an old browser); the queue on the phone still works there, only a reload
// offline does not.
export const SHELL_SCOPE = '/workspaces/scorer/';
// The referee's screen (SL-125) uses the same worker with its own scope.
export const REFEREE_SCOPE = '/workspaces/referee/';

export async function keepScorerOffline({ nav = globalThis.navigator, win = globalThis.window, scope = SHELL_SCOPE } = {}) {
  if (!nav?.serviceWorker || !win?.isSecureContext) return false;
  try {
    const registration = await nav.serviceWorker.register('/scorer-sw.js', { scope });
    const urls = [win.location.href, ...(win.performance?.getEntriesByType?.('resource') ?? []).map((entry) => entry.name)];
    const warm = (worker) => worker.postMessage({ type: 'warm', urls });
    if (registration.active) warm(registration.active);
    else {
      const worker = registration.installing ?? registration.waiting;
      worker?.addEventListener('statechange', () => { if (worker.state === 'activated') warm(worker); });
    }
    return true;
  } catch {
    return false;
  }
}
