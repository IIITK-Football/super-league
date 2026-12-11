// Route selection and the pickers: the address chooses the division and season, and the pickers change the address
// and the content.
import { expect, test, world, seasonPages } from './support/world.mjs';

test('/<division> leads to the division\'s current season', async ({ as }) => {
  const w = world();
  const page = await as(null);
  await page.goto(`/${w.division}`);
  await expect(page).toHaveURL(new RegExp(`/${w.division}/${w.season}$`));
});

test('/<division>/<season> shows that division and season', async ({ as }) => {
  const w = world();
  const page = await as(null);
  await page.goto(seasonPages().home);
  await expect(page.getByRole('button', { name: new RegExp(`^Division: ${w.divisionName}`, 'i') })).toBeVisible();
});

test('/<division>/<season>/<section> shows the section named in the address', async ({ as }) => {
  const pages = seasonPages();
  const page = await as(null);
  await page.goto(pages.standings);
  await expect(page.getByRole('heading', { level: 1, name: /standings/i })).toBeVisible();
  await page.goto(pages.fixtures);
  await expect(page.getByRole('heading', { level: 1, name: /fixtures|matches/i })).toBeVisible();
  await page.goto(pages.teams);
  await expect(page.getByRole('heading', { level: 1, name: /teams|clubs/i })).toBeVisible();
});

test('an unknown season says so and leads back to a real one', async ({ as }) => {
  const w = world();
  const page = await as(null);
  await page.goto(`/${w.division}/no-such-season/standings`);
  await expect(page.getByText(/has no season/i)).toBeVisible();
  await page.getByRole('link', { name: /^Go to/ }).click();
  await expect(page).toHaveURL(new RegExp(`/${w.division}/[a-z0-9-]+$`));
});

test('the division picker moves to another division with its own content', async ({ as }) => {
  const w = world();
  const page = await as(null);
  await page.goto(seasonPages().standings);
  await page.getByRole('button', { name: /^Division:/ }).click();
  await page.getByRole('menuitemradio', { name: new RegExp(w.otherDivisionName, 'i') }).click();
  await expect(page).toHaveURL(new RegExp(`/${w.otherDivision}/[a-z0-9-]+/standings$`));
  await expect(page.getByRole('button', { name: new RegExp(`^Division: ${w.otherDivisionName}`, 'i') })).toBeVisible();
});

test('the season picker changes the season in the address and the page', async ({ as }) => {
  const w = world();
  const page = await as(null);
  await page.goto(seasonPages().standings);
  await page.getByRole('button', { name: /^Season:/ }).click();
  await page.getByRole('menuitemradio', { name: new RegExp(w.earlierSeasonName, 'i') }).click();
  await expect(page).toHaveURL(new RegExp(`/${w.division}/${w.earlierSeason}/standings$`));
  await expect(page.getByRole('button', { name: new RegExp(`^Season: .*${w.earlierSeasonName}`, 'i') })).toBeVisible();
});
