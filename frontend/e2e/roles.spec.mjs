// What each account sees: the menu lists only the workspaces its grants open, and a workspace address refuses an
// account without the grant. The server and the database check the same grants; this is the screen that shows them.
import { expect, test, seasonPages } from './support/world.mjs';

const WORKSPACES = {
  visitor: [],
  normal: [],
  captain: ['Your team'],
  scorer: ['Scorer workspace'],
  editor: ['Newsroom'],
  dictator: ['Dictator dashboard', 'Your team', 'Newsroom'],
};
const ALL = ['Dictator dashboard', 'Scorer workspace', 'Your team', 'Newsroom'];

for (const [who, links] of Object.entries(WORKSPACES)) {
  test(`${who}: the menu offers ${links.length ? links.join(', ') : 'no workspaces'}`, async ({ as }) => {
    const page = await as(who === 'visitor' ? null : who);
    await page.goto(seasonPages().standings);
    await expect(page.getByRole('heading', { level: 1, name: /standings/i })).toBeVisible();
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const menu = page.getByRole('dialog').or(page.locator('#sl-sheet-menu'));
    await expect(menu.getByRole('link', { name: 'Standings' })).toBeVisible();
    for (const name of ALL) {
      const link = menu.getByRole('link', { name, exact: true });
      if (links.includes(name)) await expect(link).toBeVisible();
      else await expect(link).toHaveCount(0);
    }
  });
}

const OPENS = [
  ['/dictator', ['dictator']],
  ['/workspaces/scorer/live', ['scorer']],
  ['/captain', ['captain', 'dictator']],
  ['/editor', ['editor', 'dictator']],
];
for (const [path, allowed] of OPENS) {
  test(`${path} is closed to a normal user and open to ${allowed.join(' and ')}`, async ({ as }) => {
    const normal = await as('normal');
    await normal.goto(path);
    // Refused either way: sent home, or (with test mode on) told so at the address, with nothing of the workspace shown.
    const refused = normal.getByText('This account does not have access to this workspace.');
    await expect.poll(async () => !new RegExp(`${path}$`).test(normal.url()) || (await refused.count()) > 0, { timeout: 15000 }).toBe(true);
    for (const who of allowed) {
      const page = await as(who);
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path}`));
      await expect(page.getByText(/does not have access|sign in to open/i)).toHaveCount(0);
    }
  });
}

test('a normal user opens their profile and sees no dictator or scorer controls there', async ({ as }) => {
  const page = await as('normal');
  await page.goto('/profile');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (const name of [/dictator/i, /scorer/i, /access control/i]) await expect(page.getByRole('link', { name })).toHaveCount(0);
});
