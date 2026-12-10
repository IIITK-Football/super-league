import { useEffect } from 'react';

// While a full-screen page is open: black browser chrome, and optionally kept out of search results. Every page is
// drawn edge to edge (viewport-fit=cover sits in index.html, so the first paint already has it); each fixed or sticky
// edge pads itself with the safe-area insets.
export function useImmersiveMeta({ noindex = false } = {}) {
  useEffect(() => {
    const add = (name, content) => document.head.appendChild(Object.assign(document.createElement('meta'), { name, content }));
    const added = [add('theme-color', '#000000'), ...(noindex ? [add('robots', 'noindex')] : [])];
    return () => added.forEach((meta) => meta.remove());
  }, [noindex]);
}
