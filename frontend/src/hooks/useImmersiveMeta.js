import { useEffect } from 'react';

// While a full-screen page is open: drawn edge to edge on phones (under a notch and behind the browser's bars) with
// black browser chrome, and optionally kept out of search results.
export function useImmersiveMeta({ noindex = false } = {}) {
  useEffect(() => {
    const add = (name, content) => document.head.appendChild(Object.assign(document.createElement('meta'), { name, content }));
    const added = [add('theme-color', '#000000'), ...(noindex ? [add('robots', 'noindex')] : [])];
    const viewport = document.querySelector('meta[name="viewport"]');
    const before = viewport?.content;
    if (viewport) viewport.content = `${before}, viewport-fit=cover`;
    return () => {
      added.forEach((meta) => meta.remove());
      if (viewport) viewport.content = before;
    };
  }, [noindex]);
}
