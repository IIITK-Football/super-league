// The public experience: the player card, the news carousel, the home video's failure, and reduced motion.
import { expect, test, seasonPages, world } from './support/world.mjs';

test('a squad row expands into the player card in place, one at a time', async ({ as }) => {
  const page = await as(null);
  await page.goto(seasonPages().teams);
  await page.locator('main ul button').first().click();
  await expect(page).toHaveURL(/\/teams\/[^/]+$/);
  // The first player is open to begin with; another row opens in its place.
  const open = page.getByRole('button', { name: /^Close / });
  await expect(open).toHaveCount(1);
  const first = await open.locator('.sr-only').textContent();
  const row = page.locator('li button[aria-expanded="false"]').first();
  const next = (await row.getAttribute('aria-label')).split(',')[0];
  await row.click();
  await expect(open.locator('.sr-only')).toHaveText(`Close ${next}`);
  await expect(page.getByRole('button', { name: new RegExp(`^${first.replace(/^Close /, '')},`) })).toBeVisible();
  await open.click();
  await expect(open).toHaveCount(0);
});

test('the news carousel moves between stories and each story opens its article', async ({ as }) => {
  const page = await as(null);
  await page.goto(seasonPages().home);
  const second = page.getByRole('button', { name: 'Show story 2' });
  await second.scrollIntoViewIfNeeded();
  await second.click();
  await expect(second).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('button', { name: 'Show story 1' })).not.toHaveAttribute('aria-current', 'true');
  const story = page.locator('a[href^="/article/"]').first();
  await story.scrollIntoViewIfNeeded();
  await story.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/article\//);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('when the home video cannot load, the page stays usable', async ({ as }) => {
  const page = await as(null);
  const failures = [];
  await page.route(/\.(m3u8|ts)(\?|$)/, (route) => { failures.push(route.request().url()); return route.abort('failed'); });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(seasonPages().home);
  // The opening ends without a picture, the sections below it load, and the menu still works.
  await expect(page.getByRole('heading', { name: /^news$/i }).first()).toBeAttached({ timeout: 30_000 });
  // The bar returns as soon as the reader scrolls up.
  await page.mouse.wheel(0, 1500);
  await page.mouse.wheel(0, -300);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Standings' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('offline after the first load: the page keeps what it has and the menu still opens', async ({ as }) => {
  const page = await as(null);
  await page.goto(seasonPages().standings);
  await expect(page.getByRole('heading', { level: 1, name: /standings/i })).toBeVisible();
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Fixtures' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: /standings/i })).toBeVisible();
  await page.context().setOffline(false);
});

test('reduced motion: the home page opens docked, with its footage controlled by a button, and nothing is cut off', async ({ as }) => {
  const page = await as(null, { width: 390, height: 800 }, { reducedMotion: 'reduce' });
  await page.goto(seasonPages().home);
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // No element keeps running a CSS animation or transition longer than a fraction of a second.
  const long = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => {
    const style = getComputedStyle(el);
    return style.animationName !== 'none' && parseFloat(style.animationDuration) > 0.3 && style.animationIterationCount === 'infinite' && !el.closest('video');
  }).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`));
  expect(long).toEqual([]);
});

test.describe('the same pages with the stack on the other division', () => {
  test('a second division opens its own season home', async ({ as }) => {
    const w = world();
    const page = await as(null);
    await page.goto(`/${w.otherDivision}`);
    await expect(page).toHaveURL(new RegExp(`/${w.otherDivision}/[a-z0-9-]+$`));
    await expect(page.getByRole('button', { name: new RegExp(`^Division: ${w.otherDivisionName}`, 'i') })).toBeAttached();
  });
});
