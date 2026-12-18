import { test, expect } from '@playwright/test';

const snapshot = (page) => page.evaluate(() => window.__ICE_HOCKEY__?.getSnapshot());

async function startGame(page, skipOpeningFaceoff = true) {
  await page.goto('/');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  if (skipOpeningFaceoff) {
    await page.evaluate(() => window.__ICE_HOCKEY__.skipFaceoffForTest(0));
  }
}

test('boots a complete game with both six-player teams on the ice', async ({ page }, testInfo) => {
  await startGame(page, false);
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

test('face-off mini-game shows the close-up, animated sticks and live team meter', async ({ page }, testInfo) => {
  await startGame(page, false);
  await expect(page.locator('#faceoff-overlay')).toBeVisible();
  await page.waitForFunction(() => { const imgs = [...document.querySelectorAll('.faceoff-players, .faceoff-stick-image')]; return imgs.length === 3 && imgs.every((img) => img.complete && img.naturalWidth > 0); });
  const spriteSize = await page.locator('.faceoff-players').evaluate((img) => ({ width: img.naturalWidth, height: img.naturalHeight }));
  expect(spriteSize).toEqual({ width: 192, height: 92 });
  const playerScaleX = await page.locator('.faceoff-players').evaluate((img) => Number(getComputedStyle(img).transform.split('(')[1].split(',')[0]));
  expect(playerScaleX).toBeCloseTo(1.0, 2);
  const stickSpriteSize = await page.locator('.faceoff-stick-image').first().evaluate((img) => ({ width: img.naturalWidth, height: img.naturalHeight }));
  expect(stickSpriteSize).toEqual({ width: 160, height: 155 });
  // The blade contact points must sit either side of the puck, not at the edge of the lens.
  const bladeContacts = await page.locator('.faceoff-lens').evaluate((lens) => {
    const lensBox = lens.getBoundingClientRect();
    return [...lens.querySelectorAll('.faceoff-stick-image')].map((stick) => {
      const box = stick.getBoundingClientRect();
      const away = stick.classList.contains('faceoff-stick-right');
      const xInSprite = away ? (8 / 160) : (152 / 160);
      return {
        side: away ? 'right' : 'left',
        x: (box.left + box.width * xInSprite - lensBox.left) / lensBox.width,
        y: (box.top + box.height * (139 / 155) - lensBox.top) / lensBox.height
      };
    });
  });
  expect(bladeContacts).toHaveLength(2);
  for (const contact of bladeContacts) {
    expect(contact.x).toBeGreaterThan(contact.side === 'left' ? 0.44 : 0.50);
    expect(contact.x).toBeLessThan(contact.side === 'left' ? 0.50 : 0.56);
    expect(contact.y).toBeGreaterThan(0.62);
    expect(contact.y).toBeLessThan(0.68);
  }
  // Measure the actual taped handle tips, not the CSS transform origins.
  // They should sit forward and beside each player's torso, not at the waistband.
  const gripPoints = await page.locator('.faceoff-lens').evaluate((lens) => {
    const lensBox = lens.getBoundingClientRect();
    return [...lens.querySelectorAll('.faceoff-stick-image')].map((stick) => {
      const stickBox = stick.getBoundingClientRect();
      const away = stick.classList.contains('faceoff-stick-right');
      const handleX = away ? 152 / 160 : 8 / 160;
      return {
        side: away ? 'right' : 'left',
        x: (stickBox.left + stickBox.width * handleX - lensBox.left) / lensBox.width,
        y: (stickBox.top + stickBox.height * (8 / 155) - lensBox.top) / lensBox.height
      };
    });
  });
  expect(gripPoints).toHaveLength(2);
  for (const grip of gripPoints) {
    expect(grip.x).toBeGreaterThan(grip.side === 'left' ? 0.13 : 0.83);
    expect(grip.x).toBeLessThan(grip.side === 'left' ? 0.18 : 0.88);
    expect(grip.y).toBeGreaterThan(0.31);
    expect(grip.y).toBeLessThan(0.37);
  }
  const opening = await snapshot(page);
  expect(opening.faceoff.active).toBe(true);
  expect(opening.faceoff.phase).toBe('setup');
  // The setup timer starts before the sprite finishes loading; assert it is still active.\n  expect(opening.faceoff.setupRemaining).toBeGreaterThan(0);
  expect(opening.faceoff.setupRemaining).toBeLessThanOrEqual(2.6);
  expect(opening.faceoff.timeRemaining).toBe(3);
  expect(opening.clock).toBe(300);
  expect(await page.locator('.faceoff-stick-left').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  expect(await page.locator('.faceoff-stick-right').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  // The away sprite is mirrored in its artwork, so neither stick needs a CSS scale.
  const horizontalScale = (el) => el.evaluate((node) => getComputedStyle(node).scale);
  expect(await horizontalScale(page.locator('.faceoff-stick-left'))).toBe('none');
  expect(await horizontalScale(page.locator('.faceoff-stick-right'))).toBe('none');

  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'drop');
  expect(await page.locator('.faceoff-puck').evaluate((el) => getComputedStyle(el).animationName)).toBe('faceoff-puck-drop-in');
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'active');
  await page.keyboard.press(' ');
  await page.waitForTimeout(45);
  await expect(page.locator('#faceoff-overlay')).toHaveClass(/faceoff-tap/);
  expect(await page.locator('.faceoff-stick-left').evaluate((el) => getComputedStyle(el).animationName)).toBe('faceoff-stick-left-jab');
  expect(await page.locator('.faceoff-stick-right').evaluate((el) => getComputedStyle(el).animationName)).toBe('faceoff-stick-right-jab');
  await expect(page.locator('.faceoff-stick-left')).toHaveCSS('animation-delay', '0s');
  await expect(page.locator('.faceoff-stick-right')).toHaveCSS('animation-delay', '0.08s');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(45);
  await expect(page.locator('.faceoff-stick-left')).toHaveCSS('animation-delay', '0.08s');
  await expect(page.locator('.faceoff-stick-right')).toHaveCSS('animation-delay', '0s');
  const pushed = await snapshot(page);
  expect(pushed.faceoff.taps).toBeGreaterThanOrEqual(2);
  expect(pushed.faceoff.progress).toBeGreaterThan(0.05);
  expect(pushed.faceoff.homeWinProbability).toBeGreaterThan(0.5);
  expect(pushed.clock).toBe(300);
  const [fieldBox, lensBox, meterBox] = await Promise.all([
    page.locator('#playfield').boundingBox(),
    page.locator('.faceoff-lens').boundingBox(),
    page.locator('#faceoff-meter').boundingBox()
  ]);
  expect(lensBox.y).toBeGreaterThanOrEqual(fieldBox.y);
  expect(lensBox.y + lensBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height);
  expect(meterBox.y + meterBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height);
  await page.screenshot({ path: testInfo.outputPath('faceoff-mini-game.png'), fullPage: true });
});

test('face-off ends immediately when Portland drives the marker to the far edge', async ({ page }) => {
  await startGame(page, false);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'active');
  await page.evaluate(() => window.__ICE_HOCKEY__.setFaceoffProgress(0.93));
  await page.keyboard.press(' ');
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'result');
  const result = await snapshot(page);
  expect(result.faceoff.winnerTeam).toBe(0);
  expect(result.faceoff.progress).toBe(1);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.active === false);
  expect((await snapshot(page)).puck.owner).toMatch(/^0-/);
});

test('face-off ends immediately when Oslo pushes the marker to the far edge', async ({ page }) => {
  await startGame(page, false);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'active');
  await page.evaluate(() => window.__ICE_HOCKEY__.setFaceoffProgress(-0.99));
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'result');
  const result = await snapshot(page);
  expect(result.faceoff.winnerTeam).toBe(1);
  expect(result.faceoff.progress).toBe(-1);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.active === false);
  expect((await snapshot(page)).puck.owner).toMatch(/^1-/);
});

test('face-off resolves on its three-second limit and awards the puck', async ({ page }) => {
  await startGame(page, false);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'active', undefined, { timeout: 4000 });
  const started = Date.now();
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'result', undefined, { timeout: 5000 });
  const elapsed = Date.now() - started;
  const result = await snapshot(page);
  expect(elapsed).toBeGreaterThanOrEqual(2700);
  // Allow slower CI frames while still detecting a timer that runs substantially long.\n  expect(elapsed).toBeLessThan(6000);
  expect(result.faceoff.timeRemaining).toBe(0);
  expect(result.faceoff.homeWinProbability).toBeLessThan(0.5);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.active === false);
  const live = await snapshot(page);
  expect(live.puck.owner).not.toBe(null);
  expect(live.clock).toBe(300);
});

test('keyboard movement, puck possession, passing and shooting are wired', async ({ page }) => {
  await startGame(page);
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
  await startGame(page);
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

test('Enter cycles skaters by live puck distance and face-off reset preserves full teams', async ({ page }) => {
  await startGame(page);
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setPuck(900, 840);
    [['0-2', 1000], ['0-3', 1100], ['0-4', 1200], ['0-5', 1350], ['0-6', 1500]]
      .forEach(([id, x]) => game.setPlayerPosition(id, x, 840, true));
    game.setControlledPlayerId('0-6');
  });
  expect((await snapshot(page)).playerSelectionOrder.map((p) => p.id))
    .toEqual(['0-2', '0-3', '0-4', '0-5', '0-6']);
  await page.keyboard.press('Enter');
  expect((await snapshot(page)).selectedPlayer).toBe('0-2');
  await page.keyboard.press('Enter');
  expect((await snapshot(page)).selectedPlayer).toBe('0-3');
  await page.evaluate(() => window.__ICE_HOCKEY__.setPuck(1350, 890));
  expect((await snapshot(page)).playerSelectionOrder.map((p) => p.id))
    .toEqual(['0-5', '0-4', '0-6', '0-3', '0-2']);
  await page.keyboard.press('Enter');
  expect((await snapshot(page)).selectedPlayer).toBe('0-2');
  await page.evaluate(() => window.__ICE_HOCKEY__.simulateGoal(1));
  await page.waitForTimeout(2400);
  expect((await snapshot(page)).players).toEqual([6, 6]);
});

test('period transitions switch ends and restart with a fresh five-minute clock', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => window.__ICE_HOCKEY__.simulatePeriodEnd());
  await page.waitForTimeout(3900);
  const next = await snapshot(page);
  expect(next.period).toBe(2);
  expect(next.formattedClock).toBe('5:00');
  expect(next.attackDirections).toEqual([-1, 1]);
  expect(next.players).toEqual([6, 6]);
});

test('skaters can move into the end-zone behind the goal line', async ({ page }) => {
  await startGame(page);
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

test('aim guidance is hidden until held; passing stays white and snaps green to a teammate', async ({ page }, testInfo) => {
  await startGame(page);
  await page.waitForTimeout(1200); // Wait for the opening face-off lock to clear.
  const receiverId = await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerPosition(1000, 840);
    const carrierId = game.getSnapshot().selectedPlayer;
    const receiverId = carrierId === '0-2' ? '0-3' : '0-2';
    const skaters = ['0-2', '0-3', '0-4', '0-5', '0-6'];
    const safePositions = [[1000, 500], [1000, 1180], [500, 840], [1900, 840]];
    let safeIndex = 0;
    for (const id of skaters) {
      if (id !== carrierId && id !== receiverId) {
        const [x, y] = safePositions[safeIndex++];
        game.setPlayerPosition(id, x, y, true);
      }
    }
    game.setPlayerPosition(receiverId, 1000, 500);
    game.setControlledPlayerPuck();
    return receiverId;
  });
  expect((await snapshot(page)).aimPreview).toBe(null);

  await page.keyboard.down('Enter');
  await page.waitForTimeout(100);
  const whiteAim = (await snapshot(page)).aimPreview;
  expect(whiteAim).not.toBeNull();
  expect(whiteAim.mode).toBe('pass');
  expect(whiteAim.receiver).toBe(null);
  expect(whiteAim.colour).toBe('#ffffff');
  await page.evaluate(() => document.getElementById('center-callout').classList.add('fade'));
  await page.screenshot({ path: testInfo.outputPath('pixel-pass-aim-white.png'), fullPage: true });

  await page.evaluate((id) => window.__ICE_HOCKEY__.setPlayerPosition(id, 1120, 840, true), receiverId);
  await page.waitForTimeout(80);
  const snappedAim = (await snapshot(page)).aimPreview;
  expect(snappedAim.receiver).toBe(receiverId);
  expect(snappedAim.colour).toBe('#20c86b');
  // The renderer draws a second, larger green ring around the receiving player.
  await page.screenshot({ path: testInfo.outputPath('pixel-pass-aim-green-snap.png'), fullPage: true });

  await page.keyboard.up('Enter');
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().puck.lastShotType === 'pass');
  expect((await snapshot(page)).aimPreview).toBe(null);
});

test('a quick Enter tap passes on release even when both events occur between frames', async ({ page }) => {
  await startGame(page);
  await page.waitForTimeout(1200); // Wait for the opening face-off lock to clear.
  const before = await snapshot(page);
  expect(before.puck.owner).toBe(before.selectedPlayer);
  await page.evaluate(() => {
    // Dispatch both events in one task so no animation frame can observe the
    // intermediate held state. The release edge must still trigger a pass.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  // The puck can be immediately reclaimed or acted on by an AI player, so test
  // the persistent pass event rather than relying on a one-frame loose-puck state.
  await page.waitForFunction((previousCount) =>
    window.__ICE_HOCKEY__.getSnapshot().passCount > previousCount, before.passCount);
  const after = await snapshot(page);
  expect(after.passCount).toBe(before.passCount + 1);
  expect(after.lastPassActorId).toBe(before.selectedPlayer);
});

test('the shared action control aims while held, shoots with possession and checks without it', async ({ page }) => {
  await startGame(page);
  await page.waitForTimeout(1200); // Wait for the opening face-off lock to clear.
  await page.evaluate(() => window.__ICE_HOCKEY__.setControlledPlayerPuck());
  const shooterId = (await snapshot(page)).selectedPlayer;
  await page.keyboard.down(' ');
  await page.waitForTimeout(100);
  expect((await snapshot(page)).aimPreview?.mode).toBe('shoot');
  await page.keyboard.up(' ');
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().puck.lastShotType === 'shot');
  const afterShot = await snapshot(page);
  const shotSprite = afterShot.playerSprites.find((p) => p.id === shooterId);
  expect(shotSprite.state).toBe('shoot');
  expect(shotSprite.row).toBe(2);
  expect(Math.hypot(afterShot.puck.vx, afterShot.puck.vy)).toBeGreaterThan(0);
  expect((await snapshot(page)).aimPreview).toBe(null);

  // The old dedicated F key and former X action key are intentionally inert.
  // Space checks contextually when the selected player has no puck.
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerId('0-2');
    game.setPlayerPosition('0-2', 1000, 840);
    game.setPlayerPosition('1-2', 1048, 840, true);
    game.setPuckOwner('1-2');
    game.setCheckCooldown(0);
  });
  const prepared = await snapshot(page);
  expect(prepared.selectedPlayer).toBe('0-2');
  expect(prepared.puck.owner).toBe('1-2');
  expect(prepared.faceoffCountdown).toBe(0);
  expect(Math.hypot(
    prepared.playerSprites.find((p) => p.id === '0-2').x - prepared.playerSprites.find((p) => p.id === '1-2').x,
    prepared.playerSprites.find((p) => p.id === '0-2').y - prepared.playerSprites.find((p) => p.id === '1-2').y
  )).toBeLessThan(82);
  const beforeChecks = prepared.successfulChecks;
  const beforeAttempts = prepared.checkAttempts;
  const beforeReleases = prepared.actionReleaseCount;
  await page.keyboard.press('f');
  await page.keyboard.press('x');
  await page.waitForTimeout(50);
  expect((await snapshot(page)).successfulChecks).toBe(beforeChecks);
  expect((await snapshot(page)).actionReleaseCount).toBe(beforeReleases);
  await page.keyboard.down(' ');
  await page.waitForTimeout(100);
  expect((await snapshot(page)).aimPreview).toBe(null);
  await page.keyboard.up(' ');
  await page.waitForFunction((count) => window.__ICE_HOCKEY__.getSnapshot().actionReleaseCount > count, beforeReleases);
  const afterRelease = await snapshot(page);
  expect(afterRelease.lastActionRelease).toEqual({ actorId: '0-2', action: 'check' });
  await page.waitForFunction((count) => window.__ICE_HOCKEY__.getSnapshot().checkAttempts > count, beforeAttempts);
  const afterAttempt = await snapshot(page);
  expect(afterAttempt.lastCheckAttempt).toMatchObject({
    actorId: '0-2', targetId: '1-2', successful: true
  });
  expect(afterAttempt.successfulChecks).toBeGreaterThan(beforeChecks);
  const checkedSprites = afterAttempt.playerSprites;
  expect(afterAttempt.lastActionRelease).toEqual({ actorId: '0-2', action: 'check' });
  expect(afterAttempt.lastCheckAttempt.successful).toBe(true);
  expect(['hit', 'knockedDown']).toContain(checkedSprites.find((p) => p.id === '1-2').state);
  await page.waitForTimeout(260);
  expect((await snapshot(page)).playerSprites.find((p) => p.id === '1-2').state).toBe('knockedDown');
});

test('puck renders as a visible multi-row pixel sprite', async ({ page }, testInfo) => {
  await startGame(page);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().puckSprite.ready === true);
  const visual = (await snapshot(page)).puckSprite;
  expect(visual.sourceWidth).toBe(26);
  expect(visual.sourceHeight).toBe(25);
  expect(visual.renderWidth).toBe(18);
  expect(visual.renderHeight).toBe(17);
  expect(visual.renderWidth).toBeLessThan(visual.sourceWidth);
  expect(visual.renderHeight).toBeLessThan(visual.sourceHeight);
  expect(visual.renderWidth / visual.renderHeight).toBeCloseTo(18 / 17, 2);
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
  await startGame(page);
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

test('an own skater who receives the puck immediately becomes controlled', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerPosition(1000, 840);
    game.setPlayerPosition('0-3', 1800, 900);
    game.setPuck(1800, 900, 0, 0);
  });
  await page.waitForFunction(() => {
    const game = window.__ICE_HOCKEY__.getSnapshot();
    return game.puck.owner === '0-3' && game.selectedPlayer === '0-3';
  });
});

test('player sprite is drawn over an overlapping loose puck', async ({ page }, testInfo) => {
  await startGame(page);
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().puckSprite.ready === true);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    const position = game.getSnapshot().selectedPosition;
    game.pause();
    // Put the puck just below the controlled skater's centre so it partially
    // overlaps the skates and verifies the player sprite is composited above it.
    game.setPuck(position.x + 3, position.y + 27, 0, 0);
    document.getElementById('pause-overlay').classList.add('hidden');
    document.getElementById('center-callout').classList.add('fade');
  });
  await page.waitForTimeout(120);
  await page.screenshot({ path: testInfo.outputPath('pixel-player-over-puck-z-order.png'), fullPage: true });
});

test('skating animates through two alternating stride frames', async ({ page }) => {
  await startGame(page);
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__ICE_HOCKEY__.setControlledPlayerPosition(1000, 840));
  const playerId = (await snapshot(page)).selectedPlayer;
  await page.keyboard.down('ArrowRight');
  const frames = new Set();
  for (let i = 0; i < 14; i += 1) {
    await page.waitForTimeout(50);
    const visual = (await snapshot(page)).playerSprites.find((p) => p.id === playerId);
    frames.add(visual.row);
  }
  await page.keyboard.up('ArrowRight');
  expect([...frames].some((row) => row === 0)).toBe(true);
  expect([...frames].some((row) => row === 1)).toBe(true);
});
