import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const outputDir = 'artifacts/faceoff-video';
await mkdir(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  recordVideo: { dir: outputDir, size: { width: 1600, height: 900 } }
});
const page = await context.newPage();

try {
  await page.goto(process.env.GAME_URL ?? 'http://127.0.0.1:4173');
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.ready === true);
  await page.waitForFunction(() => {
    const status = document.querySelector('.faceoff-lens')?.dataset.artReady;
    return status === 'true' || status === 'error';
  }, undefined, { timeout: 10000 });
  const artworkStatus = await page.locator('.faceoff-lens').getAttribute('data-art-ready');
  if (artworkStatus !== 'true') {
    throw new Error(`Face-off art failed to load: ${artworkStatus}`);
  }
  await page.waitForFunction(() => window.__ICE_HOCKEY__?.getSnapshot().faceoff.phase === 'setup');

  // A few early taps show the stick animation without moving the advantage meter.
  await page.keyboard.press(' ');
  await page.waitForTimeout(180);
  await page.keyboard.press('Enter');

  await page.waitForFunction(
    () => window.__ICE_HOCKEY__?.getSnapshot().faceoff.phase === 'drop',
    undefined,
    { timeout: 4000 }
  );
  await page.waitForFunction(
    () => window.__ICE_HOCKEY__?.getSnapshot().faceoff.phase === 'active',
    undefined,
    { timeout: 1500 }
  );

  // Drive a short, readable contest so the meter visibly responds.
  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press(i % 2 === 0 ? ' ' : 'Enter');
    await page.waitForTimeout(120);
  }

  await page.waitForFunction(
    () => window.__ICE_HOCKEY__?.getSnapshot().faceoff.phase === 'result',
    undefined,
    { timeout: 4000 }
  );
  await page.waitForTimeout(900);
} finally {
  await context.close();
  await browser.close();
}

console.log('Face-off video recorded.');
