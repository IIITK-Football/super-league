// Layout: navigation at tablet widths, and no sideways scroll on the main public pages at phone widths.
import { expect, test, seasonPages, world } from './support/world.mjs';

const TABLETS = [768, 1024];

for (const width of TABLETS) {
  test.describe(`tablet ${width}px`, () => {
    test('the public menu opens, lists every section inside the screen, closes with Escape and returns focus', async ({ as }) => {
      const page = await as(null, { width, height: 900 });
      await page.goto(seasonPages().standings);
      const opener = page.getByRole('button', { name: 'Menu', exact: true });
      await opener.click();
      const menu = page.getByRole('navigation', { name: 'Menu' });
      const links = menu.getByRole('link');
      expect(await links.count()).toBeGreaterThanOrEqual(4);
      // The panel slides in from the right; measure once it has come to rest.
      const boxes = () => links.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
      await expect.poll(async () => Math.max(...(await boxes()).map((b) => b.right))).toBeLessThanOrEqual(width);
      for (const box of await boxes()) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.height).toBeGreaterThanOrEqual(36);
      }
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();
    });

    test('choosing a section from the menu goes there and closes the menu', async ({ as }) => {
      const page = await as(null, { width, height: 900 });
      await page.goto(seasonPages().standings);
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Fixtures' }).click();
      await expect(page).toHaveURL(/\/fixtures$/);
      await expect(page.getByRole('navigation', { name: 'Menu' })).toBeHidden();
    });

    test('the bar is back after scrolling down and up, and the menu opens from there', async ({ as }) => {
      const page = await as(null, { width, height: 700 });
      await page.goto(seasonPages().teams);
      await expect(page.locator('main ul button').first()).toBeVisible();
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(500);
      await page.mouse.wheel(0, -200);
      const opener = page.getByRole('button', { name: 'Menu', exact: true });
      await expect(opener).toBeInViewport();
      await opener.click();
      await expect(page.getByRole('navigation', { name: 'Menu' })).toBeVisible();
    });

    test('the home page reaches the menu even when the video never loads', async ({ as }) => {
      const page = await as(null, { width, height: 900 });
      await page.route(/\.(m3u8|ts)(\?|$)/, (route) => route.abort('failed'));
      await page.goto(seasonPages().home);
      await expect(page.getByRole('heading', { name: /^news$/i }).first()).toBeAttached({ timeout: 30_000 });
      await page.mouse.wheel(0, 1200);
      await page.mouse.wheel(0, -300);
      const opener = page.getByRole('button', { name: 'Menu', exact: true });
      await expect(opener).toBeInViewport();
      await opener.click();
      await expect(page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Standings' })).toBeVisible();
    });

    test('the dictator workspace keeps its sections one tap away', async ({ as }) => {
      const page = await as('dictator', { width, height: 800 });
      await page.goto('/dictator');
      const rail = page.getByRole('navigation', { name: 'Sections' });
      if (width >= 960) {
        await expect(rail.getByRole('link', { name: 'Teams' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
        return;
      }
      await expect(rail).toBeHidden();
      await page.getByRole('button', { name: 'Sections menu', exact: true }).click();
      const sheet = page.locator('#workspace-sections');
      await sheet.getByRole('link', { name: 'Teams', exact: true }).click();
      await expect(page).toHaveURL(/\/teams$/);
      // Sign out sits at the foot of the list and is reachable by scrolling it.
      await page.getByRole('button', { name: 'Sections menu', exact: true }).click();
      const out = sheet.getByRole('button', { name: 'Sign out' });
      await out.scrollIntoViewIfNeeded();
      await expect(out).toBeInViewport();
    });
  });
}

const PHONES = [320, 390];
const PAGES = ['home', 'fixtures', 'standings', 'teams', 'news', 'rules'];
for (const width of PHONES) {
  for (const name of PAGES) {
    test(`no sideways scroll at ${width}px on ${name}`, async ({ as }) => {
      const page = await as(null, { width, height: 800 });
      await page.goto(seasonPages()[name]);
      await expect(page.locator('main, header').first()).toBeAttached();
      await page.waitForTimeout(2500);
      const wide = await page.evaluate(() => {
        const limit = window.innerWidth;
        const over = [...document.querySelectorAll('body *')].filter((el) => {
          const r = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return r.width > 0 && r.right > limit + 1 && style.visibility !== 'hidden' && !el.closest('[aria-hidden="true"], video, [data-chrome-bar]');
        }).slice(0, 4).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)}`);
        return { scroll: document.documentElement.scrollWidth - limit, over };
      });
      expect(wide.scroll, `scrollWidth over by ${wide.scroll}; wide: ${wide.over.join(' | ')}`).toBeLessThanOrEqual(0);
    });
  }
}

test('a match view has no sideways scroll at 320px', async ({ as }) => {
  const { matchId } = world();
  test.skip(!matchId, 'no match in the local data');
  const page = await as(null, { width: 320, height: 800 });
  await page.goto(`/matches/${matchId}`);
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
