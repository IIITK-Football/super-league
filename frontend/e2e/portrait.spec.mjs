import { fileURLToPath } from 'node:url';
import { expect, test, world } from './support/world.mjs';
import { walkTarget } from '../../scripts/ui-walkthrough/target.mjs';

// The seeded portraits are viewBox-only SVGs with no intrinsic size.
const SEEDED_ART = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M12 100c2-24 18-36 38-36s36 12 38 36z" fill="#2563eb"/><ellipse cx="50" cy="38" rx="15" ry="17" fill="#c68642"/></svg>').toString('base64')}`;

// A linked player on a fresh account. Each browser gets its own refresh token and player: reusing the global
// session can revoke the second browser's token when the first browser refreshes it.
async function linkedPlayer(target, { imageUrl, teamEntryId, name = 'Fixture' } = {}) {
  const { sessions, division, season } = world();
  const [entry] = teamEntryId ? [{ id: teamEntryId }] : await target.db.select('team_entries', `select=id,seasons!inner(slug,divisions!inner(slug))&seasons.slug=eq.${season}&seasons.divisions.slug=eq.${division}&limit=1`);
  const account = await target.db.account(`portrait-${crypto.randomUUID()}@iiitkottayam.ac.in`);
  await target.db.must('/rest/v1/user_profiles', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ id: account.id, email: account.email, nickname: 'Portrait fixture' }),
  });
  const created = await target.db.as(sessions.dictator.access_token)('/rest/v1/rpc/create_player_for_account', {
    method: 'POST',
    body: JSON.stringify({
      p_user: account.id, p_team_entry_id: entry.id, p_first_name: 'Portrait', p_last_name: name,
      p_overall_rating: 70,
      p_attributes: {
        stats: Object.fromEntries(['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality'].map((key) => [key, { total: 70 }])),
        playStyle: 'Rapid', bio: { preferredFoot: 'Right' },
      },
    }),
  });
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  if (imageUrl) await target.db.must(`/rest/v1/players?id=eq.${created.data}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ image_url: imageUrl }) });
  return { account, playerId: created.data };
}

async function removePlayer(target, playerId) {
  if (playerId) {
    await target.db.remove('roster_memberships', `player_id=eq.${playerId}`);
    await target.db.remove('players', `id=eq.${playerId}`);
  }
}

async function dropPlayer(target, playerId) {
  await removePlayer(target, playerId);
  await target.cleanup();
}

test('a small JPEG keeps its framing through rotation, preview and upload', async ({ as }) => {
  test.setTimeout(90000);
  const target = await walkTarget(fileURLToPath(new URL('../..', import.meta.url)), 'local');
  let playerId;
  try {
    const fixture = await linkedPlayer(target);
    const { account } = fixture;
    playerId = fixture.playerId;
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
    await expect(editor.getByRole('switch', { name: 'Remove background' })).toHaveCount(0);
    expect(modelRequests).toEqual([]);
    await editor.getByRole('button', { name: 'Rotate 90°' }).click();
    await editor.getByRole('button', { name: 'Preview photo' }).click();
    await expect(editor.getByRole('heading', { name: 'Preview portrait' })).toBeFocused();
    const removal = editor.getByRole('switch', { name: 'Remove background' });
    await expect(removal).toBeChecked();
    await expect(editor.getByRole('button', { name: 'Use photo' })).toBeEnabled({ timeout: 30000 });
    expect(modelRequests.some((url) => url.includes('.tflite'))).toBe(true);
    await editor.getByText('Remove background', { exact: true }).click();
    await expect(removal).not.toBeChecked();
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
    await page.getByRole('button', { name: 'Edit photo' }).click();
    expect((await loaded).ok()).toBe(true);
    await expect(page.getByRole('heading', { name: 'Crop portrait' })).toBeVisible();
    await page.getByRole('button', { name: 'Preview photo' }).click();
    await expect(page.getByRole('switch', { name: 'Remove background' })).toBeChecked();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('tab', { name: 'Registrations' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Registrations' }).getByRole('heading', { name: 'Your registrations' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Open registrations' })).toBeVisible();
    await page.getByRole('tab', { name: 'Player card' }).click();
    await expect(page.getByRole('img', { name: 'Portrait Fixture portrait' })).toBeVisible();
  } finally {
    await dropPlayer(target, playerId);
  }
});

test('reopening a vector portrait keeps its figure at full size and rests it on the card divider', async ({ as }) => {
  test.setTimeout(90000);
  const target = await walkTarget(fileURLToPath(new URL('../..', import.meta.url)), 'local');
  let playerId;
  try {
    const fixture = await linkedPlayer(target, { imageUrl: SEEDED_ART });
    const { account } = fixture;
    playerId = fixture.playerId;
    const page = await as(null, { width: 1280, height: 900 });
    await page.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
    await page.goto('/profile#player-card');
    await page.getByRole('button', { name: 'Edit photo' }).click();
    const editor = page.getByRole('region', { name: 'Portrait editor' });
    await expect(editor.getByRole('heading', { name: 'Crop portrait' })).toBeVisible();
    await editor.getByRole('button', { name: 'Preview photo' }).click();
    await editor.getByText('Remove background', { exact: true }).click();
    await expect(editor.getByRole('switch', { name: 'Remove background' })).not.toBeChecked();
    // Unframed, the 100 x 100 art fills the 500 x 500 frame: the shoulders reach both sides of the bottom row and
    // the bottom edge, and the corner above the figure stays clear.
    const alpha = await editor.getByRole('img', { name: 'Portrait Fixture portrait' }).evaluate(async (image) => {
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 500;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return Object.fromEntries([['bottomCentre', 250, 497], ['bottomLeft', 75, 497], ['bottomRight', 425, 497], ['outsideLeft', 20, 497], ['topCentre', 250, 5]]
        .map(([name, x, y]) => [name, ctx.getImageData(x, y, 1, 1).data[3]]));
    });
    expect(alpha).toEqual({ bottomCentre: 255, bottomLeft: 255, bottomRight: 255, outsideLeft: 0, topCentre: 0 });
  } finally {
    await dropPlayer(target, playerId);
  }
});

test('reviews two teams and updates only approved player portraits', async ({ as }) => {
  test.setTimeout(90000);
  const target = await walkTarget(fileURLToPath(new URL('../..', import.meta.url)), 'local');
  const { division, season } = world();
  const players = [];
  try {
    const [first, second] = await target.db.select('team_entries',
      `select=id,teams(name),seasons!inner(slug,divisions!inner(slug))&seasons.slug=eq.${season}&seasons.divisions.slug=eq.${division}&order=id&limit=2`);
    const page = await as('dictator', { width: 390, height: 800 });
    const png = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 500;
      const context = canvas.getContext('2d');
      context.fillStyle = '#314259';
      context.fillRect(0, 0, 500, 500);
      return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    const tag = crypto.randomUUID().slice(0, 6);
    for (const [entry, label] of [[first, 'One'], [second, 'Two'], [second, 'Exclude']]) {
      const name = `${label} ${tag}`;
      const { account, playerId } = await linkedPlayer(target, { teamEntryId: entry.id, name });
      const player = { id: playerId, name: `Portrait ${name}`, team: entry.teams.name };
      players.push(player);
      const response = await page.request.post('/api/profile/player-portrait', {
        headers: { Authorization: `Bearer ${account.session.access_token}` },
        multipart: { image: { name: 'original.png', mimeType: 'image/png', buffer: png } },
      });
      expect(response.ok()).toBe(true);
      player.original = (await response.json()).imageUrl;
      await target.db.must(`/rest/v1/players?id=eq.${playerId}`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ image_url: player.original }),
      });
    }

    // Use a deterministic matte to verify persistence independently of model quality on a solid-colour fixture.
    // The editor walkthrough above separately loads and runs the real MediaPipe model.
    await page.route((url) => url.pathname.includes('/portraitSegmenter.worker'), (route) => route.fulfill({
      contentType: 'application/javascript',
      body: `self.onmessage = async () => {
        const canvas = new OffscreenCanvas(500, 500);
        const context = canvas.getContext('2d');
        context.fillRect(100, 100, 300, 400);
        self.postMessage(await canvas.convertToBlob({ type: 'image/png' }));
      };`,
    }));

    await page.goto(`/dictator/${division}/${season}/teams`);
    await page.getByRole('link', { name: 'Review portraits' }).click();
    await page.getByRole('checkbox', { name: first.teams.name, exact: true }).check();
    await page.getByRole('checkbox', { name: second.teams.name, exact: true }).check();
    await page.getByRole('button', { name: 'Start review' }).click();
    const ordered = [...players].sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name));
    for (const player of ordered) {
      await expect(page.getByRole('heading', { name: player.name })).toBeVisible();
      if (player === players[2]) {
        await page.getByRole('button', { name: 'Skip for now' }).click();
      } else {
        await page.getByRole('button', { name: 'Remove background' }).click();
        await page.getByRole('button', { name: 'Save & next' }).click();
      }
    }
    await expect(page.getByText('You’ve reached the end of this review.')).toBeVisible();

    for (const player of players.slice(0, 2)) {
      const [stored] = await target.db.select('players', `id=eq.${player.id}&select=image_url`);
      expect(stored.image_url).toMatch(/-cutout\.png$/);
      expect((await page.request.get(stored.image_url)).ok()).toBe(true);
      expect((await page.request.get(player.original)).ok()).toBe(true);
    }
    const [untouched] = await target.db.select('players', `id=eq.${players[2].id}&select=image_url`);
    expect(untouched.image_url).toBe(players[2].original);

    await page.reload();
    await page.getByRole('checkbox', { name: first.teams.name, exact: true }).check();
    await page.getByRole('checkbox', { name: second.teams.name, exact: true }).check();
    await page.getByRole('button', { name: 'Reviewed (2)' }).click();
    await page.getByRole('button', { name: 'Review again · ' + players[0].name }).click();
    await expect(page.getByRole('button', { name: 'Restore original & next' })).toBeVisible();
    await page.getByRole('button', { name: 'Restore original & next' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Portrait returned to review.' })).toBeVisible();
    const [restored] = await target.db.select('players', `id=eq.${players[0].id}&select=image_url`);
    expect(restored.image_url).toBe(players[0].original);
  } finally {
    for (const player of players) await removePlayer(target, player.id);
    await target.cleanup();
  }
});
