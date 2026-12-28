import { expect, test, type Page } from '@playwright/test';

async function seek(page: Page, time: number) {
  await page.locator('#seek').evaluate((el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(value));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, time);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}
const lines = [{ t: 0, end: 4, text: 'раз два долго', tr: '', sync: { orig: [{ a: 0, b: .5 }, { a: 1, b: 1.5 }, { a: 2, b: 4 }] } }];

test.beforeEach(async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: { v: 1, meta: { title: 'Moves', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] }, lines } });
  await page.addInitScript(() => { localStorage.setItem('helpSeen', '1'); localStorage.setItem('fx', '1'); });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/'); await page.locator('#nav-sync').click();
});

test('caption styles follow media time, are remembered and leave the project alone', async ({ page, request }) => {
  const words = page.locator('#pl0 > .w'), plaque = page.locator('#pl0 > .plaque');
  await page.locator('#previewSettings > summary').click();
  await page.locator('#wordMove').selectOption('box');
  await page.locator('#previewSettings > summary').click();
  await seek(page, 1.3);
  await expect(words.nth(1)).toHaveClass(/onbox/); await expect(plaque).toBeVisible();
  const [p, w] = [await plaque.boundingBox(), await words.nth(1).boundingBox()];
  expect(p!.x).toBeLessThanOrEqual(w!.x + 1); expect(p!.x + p!.width).toBeGreaterThanOrEqual(w!.x + w!.width - 1);
  await page.reload(); await page.locator('#nav-sync').click(); await seek(page, 2.5);
  await expect(words.nth(2)).toHaveClass(/onbox/); // a long word is drawn letter by letter and still sits on the plaque
  await page.locator('#previewSettings > summary').click();
  for (const move of ['pop', 'rise', 'type']) {
    await page.locator('#wordMove').selectOption(move); await seek(page, 1.6);
    await expect(plaque).toHaveCount(0);
    const fill = (i: number) => words.nth(i).evaluate(e => parseFloat((e.querySelector('.lt') as HTMLElement || e as HTMLElement).style.getPropertyValue('--gp')));
    expect(await fill(1), move).toBeCloseTo(100); expect(await fill(2), move).toBeLessThanOrEqual(0);
  }
  await page.locator('#wordMove').selectOption('spicy'); await seek(page, 1.6);
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(lines);
});

test('video frame draws the chosen caption style', async ({ page }) => {
  const samples = 8000 * 4, wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  await page.locator('#fileAudio').setInputFiles({ name: 'record.wav', mimeType: 'audio/wav', buffer: wav });
  await page.locator('#nav-export').click();
  const btn = page.locator('#btnRecordVideo'); await expect(btn).toBeEnabled();
  await btn.click(); const dialog = page.locator('.recording-modal'); await expect(dialog).toBeVisible();
  await dialog.getByLabel('Начало, сек').fill('1.05');
  const shots = new Set<string>();
  for (const move of ['', 'spicy', 'pop', 'box', 'type', 'rise']) {
    await dialog.locator('#recordingMove').selectOption(move);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(r)));
    shots.add(await dialog.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL()));
  }
  expect(shots.size).toBe(6);
});
