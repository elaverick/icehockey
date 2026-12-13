import { test, expect } from '@playwright/test';

const snapshot = (page) => page.evaluate(() => window.__ICE_HOCKEY__?.getSnapshot());

test('boots a complete game with both six-player teams on the ice', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  await expect(page.locator('#home-score')).toHaveText('0');
  await expect(page.locator('#away-score')).toHaveText('0');
  const game = await snapshot(page);
  expect(game.players).toEqual([6, 6]);
  expect(game.period).toBe(1);
  expect(game.formattedClock).toBe('5:00');
  expect(game.state).toBe('live');
  await page.waitForTimeout(900);
  await page.screenshot({ path: testInfo.outputPath('ice-hockey-opening.png'), fullPage: true });
});

test('keyboard movement, puck possession, passing and shooting are wired', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  await page.waitForTimeout(1200);
  const before = await snapshot(page);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowRight');
  const afterMove = await snapshot(page);
  expect(afterMove.selectedPosition.x).toBeGreaterThan(before.selectedPosition.x);
  const afterPass = await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerPuck();
    game.pass();
    return game.getSnapshot();
  });
  expect(afterPass.puck.owner).toBe(null);
  expect(Math.hypot(afterPass.puck.vx, afterPass.puck.vy)).toBeGreaterThan(200);
  const afterShot = await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerPuck();
    game.shoot();
    return game.getSnapshot();
  });
  expect(afterShot.puck.owner).toBe(null);
  expect(Math.hypot(afterShot.puck.vx, afterShot.puck.vy)).toBeGreaterThan(300);
});

test('scoreboard, compressed match clock and pause/resume work', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  await page.waitForTimeout(1800);
  const before = await snapshot(page);
  expect(before.clock).toBeLessThan(300);
  await page.locator('#pause-button').click();
  expect((await snapshot(page)).state).toBe('paused');
  await page.locator('#resume-button').click();
  expect((await snapshot(page)).state).toBe('live');
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    const snapshot = game.getSnapshot();
    const line = snapshot.goalLines.right;
    const centreY = (snapshot.arenaArt.rinkTop + snapshot.arenaArt.rinkBottom) / 2;
    game.setControlledPlayerPosition(line - 20, centreY);
    game.setControlledPlayerPuck();
  });
  await expect(page.locator('#home-score')).toHaveText('1');
  await page.waitForTimeout(2300);
});

test('player cycling and face-off reset preserve full teams', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  const first = await snapshot(page);
  await page.keyboard.press('c');
  const second = await snapshot(page);
  expect(second.selectedPlayer).not.toBe(first.selectedPlayer);
  await page.evaluate(() => window.__ICE_HOCKEY__.simulateGoal(1));
  await page.waitForTimeout(2400);
  expect((await snapshot(page)).players).toEqual([6, 6]);
});

test('period transitions switch ends and restart with a fresh five-minute clock', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  await page.evaluate(() => window.__ICE_HOCKEY__.simulatePeriodEnd());
  await page.waitForTimeout(3900);
  const next = await snapshot(page);
  expect(next.period).toBe(2);
  expect(next.formattedClock).toBe('5:00');
  expect(next.attackDirections).toEqual([-1, 1]);
  expect(next.players).toEqual([6, 6]);
});

test('skaters can move into the end-zone behind the goal line', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    const line = game.getSnapshot().goalLines.left;
    game.setControlledPlayerPosition(line - 40, 650 + 170);
  });
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(260);
  await page.keyboard.up('ArrowLeft');
  const game = await snapshot(page);
  expect(game.selectedPosition.x).toBeLessThan(game.goalLines.left);
  expect(game.selectedPosition.y).toBeGreaterThan(650);
});

test('directional pass preview appears while carrying the puck and clears on release', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  const preview = await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerPuck();
    return game.getSnapshot();
  });
  expect(preview.passPreview).not.toBeNull();
  expect(preview.passPreview.x).toBeGreaterThan(preview.selectedPosition.x);
  await page.evaluate(() => window.__ICE_HOCKEY__.pass());
  expect((await snapshot(page)).passPreview).toBe(null);
});

test('puck renders as a visible multi-row pixel sprite', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().puckSprite.ready === true);
  const visual = (await snapshot(page)).puckSprite;
  expect(visual.sourceWidth).toBe(26);
  expect(visual.sourceHeight).toBe(25);
  expect(visual.renderWidth).toBe(26);
  expect(visual.renderHeight).toBe(25);
  expect(visual.renderWidth).toBe(visual.sourceWidth);
  expect(visual.renderHeight).toBe(visual.sourceHeight);
  expect(visual.renderWidth / visual.renderHeight).toBeCloseTo(26 / 25, 2);
  // Freeze the game, put the puck in unobstructed ice, and capture it after
  // the opening callout has faded so the screenshot is useful for visual QA.
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.pause();
    game.setPuck(1600, 650, 0, 0);
    // Keep simulation frozen but remove only the HTML pause veil for the QA image.
    document.getElementById('pause-overlay').classList.add('hidden');
  });
  await page.waitForTimeout(3800);
  await page.screenshot({ path: testInfo.outputPath('puck-pixel-visual-check.png'), fullPage: true });
});

test('generated ice, crowd and sideboard layers load and render at the rink edge', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  await page.waitForFunction(() => {
    const art = window.__ICE_HOCKEY__?.getSnapshot().arenaArt;
    return art?.iceReady && art?.crowdReady && art?.boardsReady;
  });
  const art = (await snapshot(page)).arenaArt;
  expect(art.worldHeight).toBe(1680);
  expect(art.rinkTop).toBe(260);
  expect(art.rinkBottom).toBe(1420);

  // Move the puck to the upper dasher so the scrolling camera brings the
  // generated crowd, plexiglass and advertising fascia into the viewport.
  await page.evaluate(() => window.__ICE_HOCKEY__.setPuck(1300, 340, 0, 0));
  await page.waitForTimeout(1300);
  const camera = (await snapshot(page)).camera;
  expect(camera.y).toBeLessThan(500);

  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.pause();
    document.getElementById('pause-overlay').classList.add('hidden');
  });
  await page.waitForTimeout(3800);
  await page.screenshot({ path: testInfo.outputPath('pixel-arena-crowd-sideboards.png'), fullPage: true });
});
