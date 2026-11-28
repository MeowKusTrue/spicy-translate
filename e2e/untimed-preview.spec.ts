import { expect, test, type Page } from '@playwright/test';

async function seek(page: Page, time: number) {
  await page.locator('#seek').evaluate((el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(value));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, time);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

test.beforeEach(async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: {
    v: 1, meta: { title: 'Draft animation', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] },
    lines: [
      { t: 0, end: 4, text: 'ма|ма', tr: '', bg: { text: 'да да', tr: '' }, sync: null },
      { t: 5, end: 9, text: 'раз два три', tr: '', sync: { orig: [{ a: 5, b: 5.5 }, { a: null, b: null }, { a: 8, b: 9, g: 1 }] } },
      { t: 10, end: 12, text: 'конец', tr: '', sync: null },
    ],
  } });
  await page.addInitScript(() => { localStorage.setItem('helpSeen', '1'); localStorage.setItem('fx', '1'); localStorage.setItem('sylMem', '0'); });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/'); await page.locator('#nav-sync').click();
});

test('unmarked lyrics animate in preview without creating or changing stored word timing', async ({ page, request }) => {
  const before = (await (await request.get('/api/project')).json()).project.lines;
  await seek(page, .6);
  const word = page.locator('#pl0 > .w').first();
  await expect(word).toHaveAttribute('data-estimated', 'true');
  const phase = () => word.evaluate(el => {
    const glyph = el.querySelector<HTMLElement>('.lt') || el as HTMLElement;
    return { fill: parseFloat(glyph.style.getPropertyValue('--gp')), scale: parseFloat((el as HTMLElement).style.scale), gradient: getComputedStyle(glyph).backgroundImage };
  });
  const first = await phase();
  expect(first.gradient).toContain('linear-gradient');
  await seek(page, 1.2);
  const later = await phase(); expect(later.fill).toBeGreaterThan(first.fill);
  expect(Number.isFinite(later.scale)).toBe(true);
  await seek(page, .6); expect((await phase()).fill).toBeCloseTo(first.fill, 1);
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(before);
  await page.reload(); await expect(page.locator('#pl0 > .w').first()).toHaveAttribute('data-estimated', 'true');
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(before);
});

test('missing words animate between supplied anchors and backing remains independently readable', async ({ page, request }) => {
  const before = (await (await request.get('/api/project')).json()).project.lines;
  await seek(page, 6);
  const missing = page.locator('#pl1 > .w').nth(1);
  await expect(missing).toHaveAttribute('data-estimated', 'true');
  const fill = () => missing.evaluate(el => parseFloat(((el.querySelector('.lt') || el) as HTMLElement).style.getPropertyValue('--gp')));
  const early = await fill(); await seek(page, 7); expect(await fill()).toBeGreaterThan(early);
  await seek(page, 1);
  await expect(page.locator('#pl0 > .bg')).toHaveAttribute('data-state', 'act');
  await expect(page.locator('#pl0 > .bg .w').first()).toHaveAttribute('data-estimated', 'true');
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(before);
});
