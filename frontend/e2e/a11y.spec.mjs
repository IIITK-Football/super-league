// Accessibility scan (axe) of the main pages at a phone and a laptop width. Serious and critical findings fail.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, seasonPages, world } from './support/world.mjs';

const pages = () => {
  const p = seasonPages();
  const { matchId } = world();
  return [
    ['home', p.home, null, 'main, header'],
    ['season standings', p.standings, null, 'main'],
    ['matches', p.fixtures, null, 'main'],
    ['teams', p.teams, null, 'main'],
    ...(matchId ? [['match view', `/matches/${matchId}`, null, 'main']] : []),
    ['login', '/login', null, 'main'],
    ['profile', '/profile', 'normal', 'main'],
    ['dictator overview', '/dictator', 'dictator', 'main'],
  ];
};

const summary = (violations) => violations.map((v) => `${v.impact} ${v.id}: ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`).join('\n');

for (const width of [390, 1280]) {
  for (const [name, path, who, ready] of pages()) {
    test(`axe: ${name} at ${width}px has no serious or critical violations`, async ({ as }) => {
      const page = await as(who, { width, height: 900 });
      await page.goto(path);
      await expect(page.locator(ready).first()).toBeAttached();
      await page.waitForTimeout(3500); // data, images and the opening settle
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad, summary(bad)).toEqual([]);
    });
  }
}
