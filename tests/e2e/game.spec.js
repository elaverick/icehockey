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

test('face-off composes separate players, sticks and four sleeve-aligned gloves', async ({ page }, testInfo) => {
  await startGame(page, false);
  await expect(page.locator('#faceoff-overlay')).toBeVisible();
  const lens = page.locator('.faceoff-lens');
  await page.waitForFunction(() => {
    const status = document.querySelector('.faceoff-lens')?.dataset.artReady;
    return status === 'true' || status === 'error';
  }, undefined, { timeout: 10000 });
  expect(await lens.getAttribute('data-art-ready')).toBe('true');

  const parts = {
    homePlayer: page.locator('.faceoff-player-home'),
    awayPlayer: page.locator('.faceoff-player-away'),
    homeStick: page.locator('.faceoff-stick-home'),
    awayStick: page.locator('.faceoff-stick-away'),
    homeUpperGlove: page.locator('.faceoff-wrist-home-upper'),
    homeLowerGlove: page.locator('.faceoff-wrist-home-lower'),
    awayUpperGlove: page.locator('.faceoff-wrist-away-upper'),
    awayLowerGlove: page.locator('.faceoff-wrist-away-lower')
  };
  expect(await lens.locator('.faceoff-art-piece').count()).toBe(8);
  for (const part of Object.values(parts)) await expect(part).toBeVisible();
  await expect.poll(() => lens.locator('.faceoff-art-piece').evaluateAll((images) =>
    images.every((image) => image instanceof HTMLImageElement &&
      image.complete && image.naturalWidth > 0 && image.naturalHeight > 0)
  )).toBe(true);
  expect(await parts.homePlayer.getAttribute('src')).toContain('faceoff-player-red-body.png');
  expect(await parts.awayPlayer.getAttribute('src')).toContain('faceoff-player-blue-body.png');
  expect(await parts.homeStick.getAttribute('src')).toContain('faceoff-stick-red.png');
  expect(await parts.awayStick.getAttribute('src')).toContain('faceoff-stick-blue.png');
  for (const glove of [
    parts.homeUpperGlove, parts.homeLowerGlove,
    parts.awayUpperGlove, parts.awayLowerGlove
  ]) {
    expect(await glove.getAttribute('src')).toContain('faceoff-glove-');
  }
  expect(await parts.homeStick.evaluate((image) => [image.naturalWidth, image.naturalHeight])).toEqual([118, 102]);
  expect(await parts.awayStick.evaluate((image) => [image.naturalWidth, image.naturalHeight])).toEqual([114, 101]);

  const geometry = await lens.evaluate((element) => {
    const layout = element.querySelector('.faceoff-art-layout');
    const layoutBox = layout.getBoundingClientRect();
    const relative = (selector) => {
      const node = element.querySelector(selector);
      const rect = node.getBoundingClientRect();
      return {
        // CSS coordinates report each image anchor before its visual rotation.
        x: parseFloat(getComputedStyle(node).left) / layoutBox.width,
        y: parseFloat(getComputedStyle(node).top) / layoutBox.height,
        z: Number(getComputedStyle(node).zIndex),
        visual: {
          left: (rect.left - layoutBox.left) / layoutBox.width,
          top: (rect.top - layoutBox.top) / layoutBox.height,
          right: (rect.right - layoutBox.left) / layoutBox.width,
          bottom: (rect.bottom - layoutBox.top) / layoutBox.height
        }
      };
    };
    return {
      homePlayer: relative('.faceoff-player-home'),
      awayPlayer: relative('.faceoff-player-away'),
      homeStick: relative('.faceoff-stick-home'),
      awayStick: relative('.faceoff-stick-away'),
      homeUpperGlove: relative('.faceoff-wrist-home-upper'),
      homeLowerGlove: relative('.faceoff-wrist-home-lower'),
      awayUpperGlove: relative('.faceoff-wrist-away-upper'),
      awayLowerGlove: relative('.faceoff-wrist-away-lower'),
      puckY: parseFloat(getComputedStyle(element.querySelector('.faceoff-puck')).top) /
        element.clientHeight,
      puckZ: Number(getComputedStyle(element.querySelector('.faceoff-puck')).zIndex),
      puckGlintZ: Number(getComputedStyle(element.querySelector('.faceoff-puck-glint')).zIndex)
    };
  });
  expect(geometry.puckY).toBeCloseTo(0.75, 2);
  expect(geometry.homePlayer.x).toBeCloseTo(0.0584, 2);
  expect(geometry.awayPlayer.x).toBeCloseTo(0.5202, 2);
  expect(geometry.homeStick.x).toBeCloseTo(0.19, 2);
  expect(geometry.awayStick.x).toBeCloseTo(0.45, 2);
  expect(geometry.homeUpperGlove.x).toBeCloseTo(0.17, 2);
  expect(geometry.homeLowerGlove.x).toBeCloseTo(0.28, 2);
  expect(geometry.awayUpperGlove.x).toBeCloseTo(0.72, 2);
  expect(geometry.awayLowerGlove.x).toBeCloseTo(0.5671, 2);
  expect(geometry.homeUpperGlove.y).toBeCloseTo(0.41, 2);
  expect(geometry.homeLowerGlove.y).toBeCloseTo(0.53, 2);
  expect(geometry.awayUpperGlove.y).toBeCloseTo(0.3955, 2);
  expect(geometry.awayLowerGlove.y).toBeCloseTo(0.5216, 2);
  expect([geometry.homePlayer.z, geometry.awayPlayer.z]).toEqual([1,1]);
  expect([geometry.homeStick.z, geometry.awayStick.z]).toEqual([2,2]);
  expect([
    geometry.homeUpperGlove.z,geometry.homeLowerGlove.z,
    geometry.awayUpperGlove.z,geometry.awayLowerGlove.z
  ]).toEqual([3,3,3,3]);
  expect([geometry.puckZ, geometry.puckGlintZ]).toEqual([1,1]);
  expect(geometry.puckZ).toBeLessThan(geometry.homeStick.z);
  expect(geometry.puckZ).toBeLessThan(geometry.awayStick.z);

  // Rotated glove artwork must remain anchored over its own player's sleeve area.
  const gloveCentresInsidePlayers = [
    [geometry.homeUpperGlove, geometry.homePlayer],
    [geometry.homeLowerGlove, geometry.homePlayer],
    [geometry.awayUpperGlove, geometry.awayPlayer],
    [geometry.awayLowerGlove, geometry.awayPlayer]
  ].every(([glove, player]) => {
    const centreX = (glove.visual.left + glove.visual.right) / 2;
    const centreY = (glove.visual.top + glove.visual.bottom) / 2;
    return centreX > player.visual.left && centreX < player.visual.right &&
      centreY > player.visual.top && centreY < player.visual.bottom;
  });
  expect(gloveCentresInsidePlayers).toBe(true);

  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'active');
  await page.screenshot({ path: testInfo.outputPath('faceoff-layered-baseline.png'), fullPage: true });

  // Check the lens and meter while the face-off overlay is still visible.
  const [fieldBox, lensBox, meterBox] = await Promise.all([
    page.locator('#playfield').boundingBox(),
    lens.boundingBox(),
    page.locator('#faceoff-meter').boundingBox()
  ]);
  expect(lensBox.y).toBeGreaterThanOrEqual(fieldBox.y);
  expect(lensBox.y + lensBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height);
  expect(meterBox.y + meterBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height);


  // Space is Portland's input: the red stick alone drives into the puck.
  // Return the sampled transform from the same browser frame as the CSS checks.
  await page.keyboard.press(' ');
  const redOnlyHandle = await page.waitForFunction(() => {
    const overlay = document.querySelector('#faceoff-overlay');
    const homeStick = document.querySelector('.faceoff-stick-home');
    const awayStick = document.querySelector('.faceoff-stick-away');
    const homePlayer = document.querySelector('.faceoff-player-home');
    const awayPlayer = document.querySelector('.faceoff-player-away');
    const homeStyle = getComputedStyle(homeStick);
    const angle = new DOMMatrixReadOnly(homeStyle.transform).b;
    if (!overlay.classList.contains('faceoff-stick-jab-home') ||
        homeStyle.animationName !== 'faceoff-stick-jab-home' || angle >= -0.12 ||
        getComputedStyle(awayStick).animationName !== 'none' ||
        getComputedStyle(homePlayer).animationName !== 'none' ||
        getComputedStyle(awayPlayer).animationName !== 'none') return false;
    return { homeAngle: angle };
  });
  const redOnlyFrame = await redOnlyHandle.jsonValue();
  expect(redOnlyFrame.homeAngle).toBeLessThan(-0.12);

  // Enter arrives while the red jab is still held at contact. The two sticks
  // now strike together, rotating in opposite directions; player bodies stay still.
  await page.keyboard.press('Enter');
  const clashHandle = await page.waitForFunction(() => {
    const overlay = document.querySelector('#faceoff-overlay');
    const homeStick = document.querySelector('.faceoff-stick-home');
    const awayStick = document.querySelector('.faceoff-stick-away');
    const homePlayer = document.querySelector('.faceoff-player-home');
    const awayPlayer = document.querySelector('.faceoff-player-away');
    const homeStyle = getComputedStyle(homeStick);
    const awayStyle = getComputedStyle(awayStick);
    const homeAngle = new DOMMatrixReadOnly(homeStyle.transform).b;
    const awayAngle = new DOMMatrixReadOnly(awayStyle.transform).b;
    if (!overlay.classList.contains('faceoff-stick-jab-home') ||
        !overlay.classList.contains('faceoff-stick-jab-away') ||
        homeStyle.animationName !== 'faceoff-stick-jab-home' ||
        awayStyle.animationName !== 'faceoff-stick-jab-away' ||
        homeAngle >= -0.12 || awayAngle <= 0.12 ||
        getComputedStyle(homePlayer).animationName !== 'none' ||
        getComputedStyle(awayPlayer).animationName !== 'none') return false;
    return { homeAngle, awayAngle };
  });
  const clashFrame = await clashHandle.jsonValue();
  expect(clashFrame.homeAngle).toBeLessThan(-0.12);
  expect(clashFrame.awayAngle).toBeGreaterThan(0.12);
  // Freeze the actual sampled angles for the visual artifact only.
  await page.evaluate(({ homeAngle, awayAngle }) => {
    const home = document.querySelector('.faceoff-stick-home');
    const away = document.querySelector('.faceoff-stick-away');
    home.style.animation = 'none';
    away.style.animation = 'none';
    home.style.transform = `rotate(${Math.asin(homeAngle)}rad)`;
    away.style.transform = `rotate(${Math.asin(awayAngle)}rad)`;
  }, clashFrame);
  await page.screenshot({ path: testInfo.outputPath('faceoff-stick-clash.png'), fullPage: true });
  await page.evaluate(() => {
    for (const stick of document.querySelectorAll('.faceoff-stick')) {
      stick.style.removeProperty('animation');
      stick.style.removeProperty('transform');
    }
  });

  // Wait for both independent jab timers to return to neutral, then press
  // Enter again to prove the blue stick can animate on its own.
  await page.waitForFunction(() => {
    const overlay = document.querySelector('#faceoff-overlay');
    return !overlay.classList.contains('faceoff-stick-jab-home') &&
      !overlay.classList.contains('faceoff-stick-jab-away');
  });
  await page.keyboard.press('Enter');
  const blueOnlyHandle = await page.waitForFunction(() => {
    const overlay = document.querySelector('#faceoff-overlay');
    const homeStick = document.querySelector('.faceoff-stick-home');
    const awayStick = document.querySelector('.faceoff-stick-away');
    const homePlayer = document.querySelector('.faceoff-player-home');
    const awayPlayer = document.querySelector('.faceoff-player-away');
    const awayStyle = getComputedStyle(awayStick);
    const awayAngle = new DOMMatrixReadOnly(awayStyle.transform).b;
    if (!overlay.classList.contains('faceoff-stick-jab-away') ||
        overlay.classList.contains('faceoff-stick-jab-home') ||
        awayStyle.animationName !== 'faceoff-stick-jab-away' || awayAngle <= 0.12 ||
        getComputedStyle(homeStick).animationName !== 'none' ||
        getComputedStyle(homePlayer).animationName !== 'none' ||
        getComputedStyle(awayPlayer).animationName !== 'none') return false;
    return { awayAngle };
  });
  const blueOnlyFrame = await blueOnlyHandle.jsonValue();
  expect(blueOnlyFrame.awayAngle).toBeGreaterThan(0.12);
  await page.evaluate(({ awayAngle }) => {
    const away = document.querySelector('.faceoff-stick-away');
    away.style.animation = 'none';
    away.style.transform = `rotate(${Math.asin(awayAngle)}rad)`;
  }, blueOnlyFrame);
  await page.screenshot({ path: testInfo.outputPath('faceoff-away-stick-jab.png'), fullPage: true });
  await page.waitForFunction(() =>
    !document.querySelector('#faceoff-overlay').classList.contains('faceoff-stick-jab-away')
  );

  const pushed = await snapshot(page);
  expect(pushed.faceoff.taps).toBeGreaterThanOrEqual(3);
  expect(pushed.clock).toBe(300);

  // Capture the red-only response on a second page. This keeps the main-page
  // red jab alive long enough for Enter to meet it in the clash screenshot.
  const redOnlyPage = await page.context().newPage();
  await startGame(redOnlyPage, false);
  await redOnlyPage.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().faceoff.phase === 'active');
  await redOnlyPage.keyboard.press(' ');
  const isolatedRedHandle = await redOnlyPage.waitForFunction(() => {
    const overlay = document.querySelector('#faceoff-overlay');
    const homeStick = document.querySelector('.faceoff-stick-home');
    const awayStick = document.querySelector('.faceoff-stick-away');
    const homePlayer = document.querySelector('.faceoff-player-home');
    const awayPlayer = document.querySelector('.faceoff-player-away');
    const homeStyle = getComputedStyle(homeStick);
    const homeAngle = new DOMMatrixReadOnly(homeStyle.transform).b;
    if (!overlay.classList.contains('faceoff-stick-jab-home') ||
        homeStyle.animationName !== 'faceoff-stick-jab-home' || homeAngle >= -0.12 ||
        getComputedStyle(awayStick).animationName !== 'none' ||
        getComputedStyle(homePlayer).animationName !== 'none' ||
        getComputedStyle(awayPlayer).animationName !== 'none') return false;
    return { homeAngle };
  });
  const isolatedRedFrame = await isolatedRedHandle.jsonValue();
  expect(isolatedRedFrame.homeAngle).toBeLessThan(-0.12);
  await redOnlyPage.evaluate(({ homeAngle }) => {
    const home = document.querySelector('.faceoff-stick-home');
    home.style.animation = 'none';
    home.style.transform = `rotate(${Math.asin(homeAngle)}rad)`;
  }, isolatedRedFrame);
  await redOnlyPage.screenshot({ path: testInfo.outputPath('faceoff-home-stick-jab.png'), fullPage: true });
  await redOnlyPage.close();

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
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().selectedPlayer === '0-2');
  expect((await snapshot(page)).selectedPlayer).toBe('0-2');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().selectedPlayer === '0-3');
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
    // Keep the CPU teammates from checking first; this test is verifying the
    // user's Space-key release path specifically.
    game.getSnapshot().playerStats
      .filter((p) => p.team === 0 && p.id !== '0-2')
      .forEach((p) => game.setPlayerAICheckCooldown(p.id, 120));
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
  expect(afterAttempt.playerStats.find((p) => p.id === '1-2').health).toBe(82);
  expect(afterAttempt.puck.owner).toBe('1-2');
  await page.waitForTimeout(280);
  expect((await snapshot(page)).playerSprites.find((p) => p.id === '1-2').state).toBe('skate');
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


test('players have tracked attributes and aggression values against every opponent', async ({ page }) => {
  await startGame(page);
  const roster = (await snapshot(page)).playerStats;
  const starter = roster.find((p) => p.id === '0-2');
  expect(starter).toMatchObject({ health: 100, speed: 100, feistiness: 50, line: 1, active: true });
  expect(starter.aggression).toHaveLength(16);
  expect(starter.aggression.every((entry) => entry.value === 0 && entry.playerId.startsWith('1-'))).toBe(true);
  expect(roster.filter((p) => p.team === 0 && !p.goalie && p.line === 2)).toHaveLength(5);
  expect(roster.filter((p) => p.team === 0 && !p.goalie && p.line === 3)).toHaveLength(5);
});

test('Shift sprinting with the puck drains health and off-puck recovery restores it', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerId('0-2');
    game.setControlledPlayerPosition(1000, 840);
    game.setPuckOwner('0-2');
    game.setPlayerStats('0-2', { health: 100, speed: 80 });
  });

  await page.keyboard.down('Shift');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1100);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('Shift');

  const afterSprint = (await snapshot(page)).playerStats.find((p) => p.id === '0-2');
  expect(afterSprint.sprinting).toBe(false);
  expect(afterSprint.health).toBeLessThan(100);
  expect(afterSprint.speed).toBe(80);

  await page.evaluate(() => window.__ICE_HOCKEY__.pass());
  await page.waitForTimeout(1100);
  const afterRecovery = (await snapshot(page)).playerStats.find((p) => p.id === '0-2');
  expect(afterRecovery.health).toBeGreaterThan(afterSprint.health);
});

test('checks damage health, resistance thresholds, knockdown duration and feisty aggression', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerId('0-2');
    game.setPlayerPosition('0-2', 1000, 840);
    game.setPlayerPosition('1-2', 1050, 840, true);
    game.setPlayerStats('1-2', { health: 100, feistiness: 100 });
    game.setPuckOwner('1-2');
    game.check();
  });

  let state = await snapshot(page);
  let victim = state.playerStats.find((p) => p.id === '1-2');
  expect(victim.health).toBe(82);
  expect(state.puck.owner).toBe('1-2');
  expect(victim.aggression.find((entry) => entry.playerId === '0-2').value).toBe(12);
  expect(victim.animationState).toBe('hitStanding');
  expect(state.lastCheckAttempt.impact).toBe('resisted');

  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setPlayerPosition('1-2', 1050, 840, true);
    game.setPuckOwner('1-2');
    game.check();
  });
  state = await snapshot(page);
  victim = state.playerStats.find((p) => p.id === '1-2');
  expect(victim.health).toBeLessThan(65);
  expect(victim.health).toBeGreaterThan(63);
  expect(state.puck.owner).toBe(null);
  expect(victim.animationState).toBe('hitStanding');
  expect(victim.aggression.find((entry) => entry.playerId === '0-2').value).toBe(24);
  expect(state.lastCheckAttempt.impact).toBe('puckLost');

  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setPlayerPosition('1-2', 1050, 840, true);
    game.setPuckOwner('1-2');
    game.check();
  });
  await page.waitForTimeout(250);
  state = await snapshot(page);
  victim = state.playerStats.find((p) => p.id === '1-2');
  expect(victim.health).toBeGreaterThan(46);
  expect(victim.health).toBeLessThan(47);
  expect(victim.animationState).toBe('knockedDown');
  const firstRecovery = victim.knockdownRecovery;
  expect(firstRecovery).toBeGreaterThan(0.9);
  expect(state.lastCheckAttempt.impact).toBe('knockedDown');

  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setPlayerPosition('1-2', 1050, 840, true);
    game.setPuckOwner('1-2');
    game.check();
  });
  victim = (await snapshot(page)).playerStats.find((p) => p.id === '1-2');
  expect(victim.health).toBeLessThan(29);
  expect(victim.health).toBeGreaterThan(27);
  expect(victim.knockdownRecovery).toBeGreaterThan(firstRecovery);
});

test('a player reaching zero health is injured and replaced by a same-position reserve', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerId('0-2');
    game.setPlayerPosition('0-2', 1000, 840);
    game.setPlayerPosition('1-2', 1050, 840, true);
    game.setPlayerStats('1-2', { health: 18 });
    game.setPuckOwner('1-2');
    game.check();
  });

  const state = await snapshot(page);
  const injured = state.playerStats.find((p) => p.id === '1-2');
  const replacement = state.playerStats.find((p) => p.id === '1-7');
  expect(injured).toMatchObject({ health: 0, active: false, injured: true, line: 1 });
  expect(replacement).toMatchObject({ active: true, injured: false, role: 'C', line: 2, health: 100 });
  expect(state.players[1]).toBe(6);
  expect(state.puck.owner).toBe(null);
  expect(state.lastCheckAttempt.impact).toBe('injured');
});

test('player health and aggression persist through a goal restart and reset for a new match', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setPlayerStats('0-2', { health: 73 });
    game.setPlayerAggression('0-2', '1-2', 35);
    game.simulateGoal(0);
  });
  await page.waitForTimeout(2400);
  let state = await snapshot(page);
  expect(state.playerStats.find((p) => p.id === '0-2').health).toBe(73);
  expect(state.playerStats.find((p) => p.id === '0-2').aggression.find((entry) => entry.playerId === '1-2').value).toBe(35);
  await page.evaluate(() => window.__ICE_HOCKEY__.restartMatch());
  state = await snapshot(page);
  expect(state.playerStats.find((p) => p.id === '0-2').health).toBe(100);
  expect(state.playerStats.find((p) => p.id === '0-2').aggression.find((entry) => entry.playerId === '1-2').value).toBe(0);
  expect(state.players).toEqual([6, 6]);
});


test('CPU skaters check an opposing puck carrier and apply player condition rules', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerId('0-2');
    game.setPlayerPosition('0-2', 1000, 840, true);
    game.setPlayerPosition('1-2', 1050, 840, true);
    game.setPuckOwner('0-2');
    game.setPlayerAICheckCooldown('1-2', 0);
  });

  await page.waitForFunction(() => {
    const state = window.__ICE_HOCKEY__.getSnapshot();
    return state.lastCheckAttempt?.actorId === '1-2' &&
      state.lastCheckAttempt?.targetId === '0-2' &&
      state.lastCheckAttempt?.successful;
  });

  const state = await snapshot(page);
  const carrier = state.playerStats.find((p) => p.id === '0-2');
  expect(carrier.health).toBeLessThan(100);
  expect(carrier.health).toBeGreaterThan(80);
  expect(state.puck.owner).toBe('0-2');
  expect(carrier.aggression.find((entry) => entry.playerId === '1-2').value).toBeGreaterThan(0);
  expect(state.lastCheckAttempt.impact).toBe('resisted');
});


test('sprinting to zero health also triggers injury replacement and drops the puck', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerId('0-2');
    game.setControlledPlayerPosition(1000, 840);
    game.setPuckOwner('0-2');
    game.setPlayerStats('0-2', { health: 0.02 });
  });

  await page.keyboard.down('Shift');
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => {
    const state = window.__ICE_HOCKEY__.getSnapshot();
    return state.playerStats.find((p) => p.id === '0-2')?.injured === true;
  });
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('Shift');

  const state = await snapshot(page);
  expect(state.playerStats.find((p) => p.id === '0-2')).toMatchObject({
    health: 0, active: false, injured: true
  });
  expect(state.playerStats.find((p) => p.id === '0-7')).toMatchObject({
    active: true, role: 'C', line: 2
  });
  expect(state.puck.owner).toBe(null);
});


test('home player panel shows only the currently selected player and their health', async ({ page }, testInfo) => {
  await startGame(page);
  await expect(page.locator('#home-roster-list')).toHaveCount(0);

  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerId('0-2');
    game.setPlayerStats('0-2', { health: 73 });
  });
  await page.waitForFunction(() =>
    document.querySelector('#selected-player-name')?.textContent === 'Caleb Mercer' &&
    document.querySelector('#selected-player-health-value')?.textContent === '73%'
  );
  await expect(page.locator('#selected-player-detail')).toHaveText('#2 · C · LINE 1');
  await expect(page.locator('#selected-player-health-track')).toHaveAttribute('data-health', 'strained');
  await expect(page.locator('#selected-player-health-track')).toHaveAttribute('aria-valuenow', '73');

  await page.evaluate(() => {
    const game = window.__ICE_HOCKEY__;
    game.setControlledPlayerId('0-4');
    game.setPlayerStats('0-4', { health: 42 });
  });
  await page.waitForFunction(() =>
    document.querySelector('#selected-player-name')?.textContent === 'Luca Hayes' &&
    document.querySelector('#selected-player-health-value')?.textContent === '42%'
  );
  await expect(page.locator('#selected-player-detail')).toHaveText('#4 · RW · LINE 1');
  await expect(page.locator('#selected-player-health-track')).toHaveAttribute('data-health', 'critical');
  await expect(page.locator('#selected-player-health-track')).toHaveAttribute('aria-valuenow', '42');
  await page.screenshot({ path: testInfo.outputPath('selected-player-health-hud.png'), fullPage: true });
});


test('crowd and side-board strips tile at their native pixel dimensions', async ({ page }, testInfo) => {
  await startGame(page);
  await page.waitForFunction(() => {
    const art = window.__ICE_HOCKEY__.getSnapshot().arenaArt;
    return art.crowdReady && art.boardsReady;
  });
  const art = (await snapshot(page)).arenaArt;
  expect(art.crowdTexture).toEqual({
    width: 384, height: 16, tileX: true, tileY: true
  });
  expect(art.boardsTexture).toEqual({
    width: 512, height: 18, tileX: true, tileY: false
  });
  // Move the camera to each end so the crowd and board bands are in frame.
  await page.evaluate(() => window.__ICE_HOCKEY__.setPuck(1300, 260));
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().camera.y <= 362);
  await page.screenshot({ path: testInfo.outputPath('arena-top-crowd-and-boards.png'), fullPage: true });

  await page.evaluate(() => window.__ICE_HOCKEY__.setPuck(1300, 1420));
  await page.waitForFunction(() => window.__ICE_HOCKEY__.getSnapshot().camera.y >= 1318);
  await page.screenshot({ path: testInfo.outputPath('arena-bottom-crowd-and-boards.png'), fullPage: true });
});
