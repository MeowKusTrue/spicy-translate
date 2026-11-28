import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const fixture = {
  v: 1, meta: { title: 'Seek regression', artist: 'Test', lang: 'en', mode: 'original', md: [] },
  lines: Array.from({ length: 36 }, (_, i) => ({
    t: i * 6, end: i * 6 + 5.5, text: 'quiet melody returns', tr: '',
    sync: { orig: [{ a: i * 6 + .2, b: i * 6 + .7 }, { a: i * 6 + 1, b: i * 6 + 3 }, { a: i * 6 + 3.5, b: i * 6 + 4 }] },
  })),
};
function wav(sample = 0) {
  const b = Buffer.alloc(44 + 8000 * 20 * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  b.writeInt16LE(sample, 44); return b;
}
async function frames(page: Page, count = 2) {
  await page.evaluate(n => new Promise<void>(resolve => {
    const next = () => { if (--n <= 0) resolve(); else requestAnimationFrame(next); };
    requestAnimationFrame(next);
  }), count);
}
async function seek(page: Page, t: number) {
  await page.locator('#seek').evaluate((el, t) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(t));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, t);
  await frames(page);
}
const scrollTarget = (page: Page) => page.locator('#lyrIn').evaluate(el => (el as HTMLElement).style.transform);

async function expectUsablePose(page: Page, row: number) {
  const values = await page.locator(`#pl${row} .w, #pl${row} .lt`).evaluateAll(nodes => nodes.map(el => {
    const style = (el as HTMLElement).style;
    return { scale: Number(style.getPropertyValue('scale') || 1), transform: style.getPropertyValue('transform'), fill: style.getPropertyValue('--gp') };
  }));
  expect(values.length).toBeGreaterThan(3);
  for (const value of values) {
    expect(Number.isFinite(value.scale)).toBe(true); expect(value.scale).toBeGreaterThan(.5); expect(value.scale).toBeLessThan(1.6);
    expect(value.transform).not.toMatch(/NaN|Infinity/);
    if (value.fill) { expect(parseFloat(value.fill)).toBeGreaterThanOrEqual(-50); expect(parseFloat(value.fill)).toBeLessThanOrEqual(100); }
  }
}

test.beforeEach(async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: fixture });
  await page.addInitScript(() => {
    localStorage.setItem('helpSeen', '1'); localStorage.setItem('sylMem', '0'); localStorage.setItem('dockH', '340');
    localStorage.setItem('voff', '0'); localStorage.setItem('fx', '1');
    const create = document.createElement.bind(document);
    document.createElement = ((tag: string, options?: ElementCreationOptions) => {
      const el = create(tag, options); if (tag === 'audio') (window as any).__seekAudio = el; return el;
    }) as typeof document.createElement;
  });
  await page.setViewportSize({ width: 1600, height: 1000 }); await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/'); await page.locator('#nav-sync').click();
  await expect(page.locator('#pl35')).toHaveCount(1);
});

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  await page.screenshot({ path: info.outputPath('seek-failure.png') });
  const state = await page.evaluate(() => ({
    seek: (document.getElementById('seek') as HTMLInputElement | null)?.value,
    scroll: document.getElementById('lyrIn')?.getAttribute('style'),
    active: [...document.querySelectorAll<HTMLElement>('#lyrIn .pl.act')].map(el => ({ id: el.id, rect: el.getBoundingClientRect().toJSON(), style: el.getAttribute('style') })),
    media: (window as any).__seekAudio ? { time: (window as any).__seekAudio.currentTime, paused: (window as any).__seekAudio.paused, rate: (window as any).__seekAudio.playbackRate } : null,
  }));
  await info.attach('seek-state.json', { body: JSON.stringify(state, null, 2), contentType: 'application/json' });
});

for (const playing of [false, true]) {
  test(`repeated forward/backward seeks ${playing ? 'while playing' : 'while paused'} immediately repaint the same row and its different words`, async ({ page }) => {
    if (playing) await page.locator('#btnPlay').click();
    for (const row of [0, 14, 2, 24, 5, 1, 30, 0]) {
      await seek(page, row * 6 + 1.75);
      await expect(page.locator('#pl' + row)).toHaveClass(/\bact\b/);
      await expect.poll(() => page.locator(`#pl${row}>.w`).first().evaluate(el => parseFloat((el as HTMLElement).style.getPropertyValue('--gp')))).toBe(100);
      await expectUsablePose(page, row);
      await seek(page, row * 6 + .3);
      // The active row did not change, but a previously sung word and all long-word letters must reset.
      await expect.poll(() => page.locator(`#pl${row}>.w`).nth(1).locator('.lt').evaluateAll(letters => letters.every(el => parseFloat((el as HTMLElement).style.getPropertyValue('--gp')) <= -20))).toBe(true);
      await expectUsablePose(page, row);
    }
    if (playing) await page.locator('#btnPlay').click();
  });
}

test('seeking within the same active row immediately cancels manual preview scroll', async ({ page }) => {
  await seek(page, 7.75); await frames(page, 4);
  const centered = await scrollTarget(page);
  await page.locator('.lyrics').hover(); await page.mouse.wheel(0, 420);
  await expect.poll(() => scrollTarget(page)).not.toBe(centered);
  await seek(page, 6.3);
  // Check the target within frames, not after the old three-second wheel timeout expires.
  expect(await scrollTarget(page)).toBe(centered);
});

test('native short seeks reset manual scroll even when active row and clock-jump heuristic do not change', async ({ page }) => {
  await page.locator('#fileAudio').setInputFiles({ name: 'clock.wav', mimeType: 'audio/wav', buffer: wav() });
  await seek(page, 7.75); await frames(page, 4);
  const centered = await scrollTarget(page);
  await page.locator('.lyrics').hover(); await page.mouse.wheel(0, 360);
  await expect.poll(() => scrollTarget(page)).not.toBe(centered);
  await page.evaluate(() => { (window as any).__seekAudio.currentTime = 7.8; });
  await frames(page, 4);
  expect(await scrollTarget(page)).toBe(centered);
});

test('editing then seeking commits once and repaints the current long-word and line states', async ({ page, request }) => {
  await seek(page, .3);
  await page.locator('#pl0').focus(); await page.locator('#pl0').press('Enter');
  const edit = page.locator('#previewEditText'); await expect(edit).toBeVisible();
  await edit.fill('quiet melody arrives');
  const slider = (await page.locator('#seek').boundingBox())!;
  // A real pointerdown must commit the editor before the seek changes preview focus.
  await page.mouse.click(slider.x + slider.width * .09, slider.y + slider.height / 2);
  await expect(edit).toBeHidden();
  await expect.poll(async () => (await (await request.get('/api/project')).json()).project.lines[0].text).toBe('quiet melody arrives');
  await seek(page, 1.75); await expect(page.locator('#pl0')).toHaveClass(/\bact\b/); await expectUsablePose(page, 0);
  await seek(page, 7.75); await expect(page.locator('#pl1')).toHaveClass(/\bact\b/); await expectUsablePose(page, 1);
  await seek(page, .3); await expect(page.locator('#pl0')).toHaveClass(/\bact\b/); await expectUsablePose(page, 0);
});

test('source and rate changes retain media position and never revive already-sung word emphasis', async ({ page }) => {
  const original = wav(), key = createHash('sha256').update(original).digest('hex'); let separated = false;
  await page.route(/\/api\/align(?:\?.*)?$/, route => {
    if (route.request().method() === 'POST') { expect(new URL(route.request().url()).searchParams.get('operation')).toBe('separate'); separated = true; return route.fulfill({ json: { ok: true, runId: 'seek-source' } }); }
    return route.fulfill({ json: { available: true, running: false, audioKey: key, vocals: separated, runId: separated ? 'seek-source' : '', result: separated ? fixture : null } });
  });
  await page.route('**/api/align/audio?*', route => route.fulfill({ json: { ok: true, audioKey: key, vocals: false } }));
  await page.route('**/api/align/vocals*', route => separated ? route.fulfill({ contentType: 'audio/wav', body: wav(123) }) : route.fulfill({ status: 404 }));
  await page.locator('#fileAudio').setInputFiles({ name: 'source.wav', mimeType: 'audio/wav', buffer: original });
  await page.locator('#btnEditorCommands').click(); await page.locator('#btnSeparateVoice').click();
  await expect(page.locator('#playbackSource option[value=voice]')).toHaveJSProperty('disabled', false);
  await seek(page, 7.75);
  for (const source of ['voice', 'mix', 'voice']) {
    await page.locator('#playbackSource').selectOption(source);
    await expect.poll(() => page.evaluate(() => (window as any).__seekAudio.readyState)).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate(() => (window as any).__seekAudio.currentTime)).toBeCloseTo(7.75, 1);
    await frames(page); await expectUsablePose(page, 1);
  }
  await page.locator('.stset summary').click(); await page.locator('.stset').getByRole('button', { name: '1.5×', exact: true }).click(); await page.locator('.stset summary').click();
  await page.locator('#btnPlay').click(); await seek(page, 1.75); await expectUsablePose(page, 0);
  await seek(page, 7.75); await expectUsablePose(page, 1);
  await page.locator('#btnPlay').click();
  const frozen = await page.locator('#pl1>.w').nth(1).getAttribute('style');
  await frames(page, 5);
  expect(await page.locator('#pl1>.w').nth(1).getAttribute('style')).toBe(frozen);
});
