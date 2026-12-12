// What the specs share: the throwaway world made by global-setup, a way to sign a context in, and the pages the
// accessibility and layout specs visit.
import { test as base, expect } from '@playwright/test';

export const world = () => JSON.parse(process.env.SL_E2E_WORLD);

// The signed-in context: the session is in the browser's storage before the app starts, as after a real sign-in.
// The Worker limits reads per address and user agent, so every context carries its own agent string (the browser's own,
// with a counter) and a long run does not trip the limit.
let agent = null;
let count = 0;
async function open(browser, label, viewport, options = {}) {
  const w = world();
  if (!agent) {
    const probe = await browser.newContext();
    agent = await (await probe.newPage()).evaluate(() => navigator.userAgent);
    await probe.close();
  }
  const context = await browser.newContext({ viewport, userAgent: `${agent} e2e/${process.pid}-${count++}`, ...options });
  if (label) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [w.storageKey, w.sessions[label]]);
  const page = await context.newPage();
  return { context, page };
}

export const test = base.extend({
  // `as(label, viewport)` returns a page signed in as that account (or a visitor with label null); closed after the test.
  as: async ({ browser }, use) => {
    const opened = [];
    await use(async (label, viewport = { width: 1280, height: 900 }, options) => {
      const o = await open(browser, label, viewport, options);
      opened.push(o.context);
      return o.page;
    });
    for (const context of opened) await context.close();
  },
});
export { expect };

// Public season pages, by name.
export const seasonPages = () => {
  const { division, season } = world();
  return {
    home: `/${division}/${season}`,
    fixtures: `/${division}/${season}/fixtures`,
    standings: `/${division}/${season}/standings`,
    teams: `/${division}/${season}/teams`,
    news: `/${division}/${season}/news`,
    rules: `/${division}/${season}/rules`,
  };
};
