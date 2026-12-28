import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: { v: 1, meta: { title: 'Volume and follow', artist: 'Test', mode: 'original', lang: 'ru', md: [] }, lines: [{ t: 0, end: 60, text: 'test', tr: '' }] } });
  await page.addInitScript(() => {
    localStorage.setItem('helpSeen', '1'); localStorage.setItem('dockH', '340');
    const create = document.createElement.bind(document);
    document.createElement = ((tag: string, options?: ElementCreationOptions) => {
      const el = create(tag, options); if (tag === 'audio') (window as any).testAudio = el; return el;
    }) as typeof document.createElement;
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/'); await page.locator('#nav-sync').click();
});

test('volume percent survives reload and loading real audio without changing the audio bytes', async ({ page }) => {
  await page.locator('#vol').fill('0.05');
  await expect(page.locator('.player-volume .val')).toHaveText('5%');
  const gain = () => page.evaluate(() => (window as any).testAudio.volume as number);
  expect(await gain()).toBeCloseTo(.0025, 8);
  await page.reload();
  await expect(page.locator('#vol')).toHaveValue('0.05');
  expect(await gain()).toBeCloseTo(.0025, 8);
  const bytes = Buffer.alloc(44 + 16000 * 2);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(bytes.length - 44, 40);
  await page.locator('#fileAudio').setInputFiles({ name: 'test.wav', mimeType: 'audio/wav', buffer: bytes });
  expect(await gain()).toBeCloseTo(.0025, 8);
  const loaded = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch((window as any).testAudio.src)).arrayBuffer())));
  expect(Buffer.from(loaded)).toEqual(bytes);
  await page.locator('#btnMute').click(); expect(await gain()).toBe(0);
  await page.locator('#btnMute').click(); expect(await gain()).toBeCloseTo(.0025, 8);
});

test('paused seeks follow, manual scrolling stays free, and the final view is bounded', async ({ page }) => {
  const pan = page.locator('#timelinePan'), follow = page.locator('#timelineFollow');
  await page.locator('#seek').fill('30');
  await expect.poll(() => pan.inputValue().then(Number)).toBeGreaterThan(20);
  await pan.fill('5'); await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#seek').fill('50'); await expect(pan).toHaveValue('5');
  await follow.click(); await expect.poll(() => pan.inputValue().then(Number)).toBeGreaterThan(40);
  await page.locator('#seek').fill('60');
  await expect.poll(() => pan.evaluate(el => Number((el as HTMLInputElement).value) - Number((el as HTMLInputElement).max))).toBeCloseTo(0, 1);
  await page.locator('#seek').fill('0'); await expect(pan).toHaveValue('0');
});

test('holding a pending waveform gesture freezes follow until release', async ({ page }) => {
  const cv = (await page.locator('#wave').boundingBox())!;
  await page.locator('#seek').fill((Math.floor((cv.width / 140 * .8 - 1) * 20) / 20).toFixed(2));
  await expect.poll(() => page.locator('#timelinePan').inputValue().then(Number)).toBeGreaterThan(0);
  await page.locator('#btnPlay').click();
  await page.mouse.move(cv.x + cv.width * .5, cv.y + cv.height * .85); await page.mouse.down(); // the audio, below the word lanes
  const heldStart=await page.locator('#timelinePan').inputValue();
  await page.waitForTimeout(1400);
  await expect(page.locator('#timelinePan')).toHaveValue(heldStart);
  await page.mouse.move(cv.x + cv.width * .5 + 30, cv.y + cv.height * .85); await page.mouse.up();
  await expect(page.locator('#timelineFollow')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#btnPlay').click();
});
