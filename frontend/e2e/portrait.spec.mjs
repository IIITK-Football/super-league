import { fileURLToPath } from 'node:url';
import { expect, test, world } from './support/world.mjs';
import { walkTarget } from '../../scripts/ui-walkthrough/target.mjs';

test('a small JPEG keeps its framing through rotation, preview and upload', async ({ as }) => {
  test.setTimeout(90000);
  const target = await walkTarget(fileURLToPath(new URL('../..', import.meta.url)), 'local');
  const { sessions, division, season } = world();
  const [entry] = await target.db.select('team_entries', `select=id,seasons!inner(slug,divisions!inner(slug))&seasons.slug=eq.${season}&seasons.divisions.slug=eq.${division}&limit=1`);
  // Each browser gets its own refresh token and player. Reusing the global session
  // can revoke the second browser's token when the first browser refreshes it.
  const account = await target.db.account(`portrait-${crypto.randomUUID()}@iiitkottayam.ac.in`);
  let playerId;
  try {
    await target.db.must('/rest/v1/user_profiles', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id: account.id, email: account.email, nickname: 'Portrait fixture' }),
    });
    const created = await target.db.as(sessions.dictator.access_token)('/rest/v1/rpc/create_player_for_account', {
      method: 'POST',
      body: JSON.stringify({
        p_user: account.id, p_team_entry_id: entry.id, p_first_name: 'Portrait', p_last_name: 'Fixture',
        p_overall_rating: 70,
        p_attributes: {
          stats: Object.fromEntries(['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality'].map((key) => [key, { total: 70 }])),
          playStyle: 'Rapid', bio: { preferredFoot: 'Right' },
        },
      }),
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    playerId = created.data;
    const page = await as(null, { width: 390, height: 800 });
    await page.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
    await page.goto('/profile#player-card');
    const input = page.getByLabel('Portrait file');
    await expect(input).toBeAttached();
    const jpeg = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 211;
      canvas.height = 137;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, 0, 70, 137);
      ctx.fillStyle = '#00ff00';
      ctx.fillRect(70, 0, 71, 137);
      ctx.fillStyle = '#0000ff';
      ctx.fillRect(141, 0, 70, 137);
      return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    const modelRequests = [];
    page.on('request', (request) => {
      if (/portraitSegmenter|\.tflite|vision_wasm/.test(request.url())) modelRequests.push(request.url());
    });
    await input.setInputFiles({ name: 'phone.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
    const editor = page.getByRole('region', { name: 'Portrait editor' });
    await expect(editor.getByRole('heading', { name: 'Crop portrait' })).toBeFocused();
    await expect(editor.getByRole('checkbox', { name: 'Remove background' })).toHaveCount(0);
    expect(modelRequests).toEqual([]);
    await editor.getByRole('button', { name: 'Rotate 90°' }).click();
    await editor.getByRole('button', { name: 'Preview photo' }).click();
    await expect(editor.getByRole('heading', { name: 'Preview portrait' })).toBeFocused();
    const removal = editor.getByRole('checkbox', { name: 'Remove background' });
    await expect(removal).toBeChecked();
    await expect(editor.getByRole('button', { name: 'Use photo' })).toBeEnabled({ timeout: 30000 });
    expect(modelRequests.some((url) => url.includes('.tflite'))).toBe(true);
    await removal.uncheck();
    const colours = await editor.getByRole('img', { name: 'Portrait Fixture portrait' }).evaluate(async (image) => {
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 500;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [25, 250, 475].map((y) => {
        const [r, g, b, alpha] = ctx.getImageData(250, y, 1, 1).data;
        return [r > 200, g > 200, b > 200, alpha];
      });
    });
    expect(colours).toEqual([[true, false, false, 255], [false, true, false, 255], [false, false, true, 255]]);
    await editor.getByRole('button', { name: 'Use photo' }).click();
    const uploaded = page.waitForResponse((response) => response.url().endsWith('/api/profile/player-portrait'));
    await page.getByRole('button', { name: 'Save my card' }).click();
    const response = await uploaded;
    expect(response.ok(), `HTTP ${response.status()}: ${(await response.json()).message ?? 'portrait upload'}`).toBe(true);
    await expect(page.getByText('Your card is saved.')).toBeVisible();
    const [player] = await target.db.select('players', `id=eq.${playerId}&select=image_url`);
    const stored = await page.request.get(player.image_url);
    expect(stored.ok()).toBe(true);
    const bytes = await stored.body();
    expect(bytes.readUInt32BE(16)).toBe(500);
    expect(bytes.readUInt32BE(20)).toBe(500);
    await page.reload();
    await expect(page.getByRole('img', { name: 'Portrait Fixture portrait' })).toBeVisible();
    const loaded = page.waitForResponse((response) => response.url().includes('/profile/player-portrait?player='));
    await page.getByRole('button', { name: 'Edit current photo' }).click();
    expect((await loaded).ok()).toBe(true);
    await expect(page.getByRole('heading', { name: 'Crop portrait' })).toBeVisible();
    await page.getByRole('button', { name: 'Preview photo' }).click();
    await expect(page.getByRole('checkbox', { name: 'Remove background' })).toBeChecked();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('tab', { name: 'Registrations' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Registrations' }).getByRole('heading', { name: 'Your registrations' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Open registrations' })).toBeVisible();
    await page.getByRole('tab', { name: 'Player card' }).click();
    await expect(page.getByRole('img', { name: 'Portrait Fixture portrait' })).toBeVisible();
  } finally {
    if (playerId) {
      await target.db.remove('roster_memberships', `player_id=eq.${playerId}`);
      await target.db.remove('players', `id=eq.${playerId}`);
    }
    await target.cleanup();
  }
});
