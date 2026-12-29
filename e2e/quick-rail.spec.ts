import { expect, test } from '@playwright/test';

const project = {
  v: 1, meta: { title: 'Quick rail', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] },
  lines: [
    { t: 1, end: 4, text: 'пешеходом уже быть досталось', tr: '', sync: { orig: [{ a: 1, b: 1.4 }, { a: 1.5, b: 2 }, { a: 2.1, b: 2.6 }, { a: 2.7, b: 3.5 }] } },
    { t: 10, end: 14, text: 'три четыре', tr: '', bg: { text: 'свет у окна', tr: '' }, sync: { orig: [{ a: 10, b: 10.1 }, { a: 12, b: 12.1 }] } },
  ],
};
test.beforeEach(async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: project });
  await page.addInitScript(() => { localStorage.setItem('helpSeen', '1'); localStorage.setItem('workspaceLayout', 'studio'); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/'); await page.locator('#nav-sync').click();
});
const box = async (page: import('@playwright/test').Page, q: string) => (await page.locator(q).first().boundingBox())!;

test('the panel stands left or right without covering the panes, and the choice survives a reload', async ({ page }) => {
  const rail = await box(page, '#quickRail');
  for (const q of ['main > .col', '#dock']) expect((await box(page, q)).x).toBeGreaterThanOrEqual(rail.x + rail.width);
  await page.locator('#btnRailSettings').click();
  await page.locator('#railSide-right').click();
  await page.locator('#btnRailDone').click();
  await page.reload(); await page.locator('#nav-sync').click();
  const right = await box(page, '#quickRail');
  expect(right.x + right.width).toBeLessThanOrEqual(1440);
  for (const q of ['.stage', '#dock']) { const b = await box(page, q); expect(b.x + b.width).toBeLessThanOrEqual(right.x); }
  await page.locator('#btnRailSettings').click(); await page.locator('#railSide-off').click(); await page.locator('#btnRailDone').click();
  await expect(page.locator('#quickRail')).toHaveCount(0);
  expect((await box(page, '#dock')).x).toBeLessThan(20);
  await page.locator('#btnWorkspaceSettings').click(); await page.locator('#btnQuickRail').click();
  await page.locator('#railSide-left').click(); await expect(page.locator('#quickRail')).toBeVisible();
});

test('commands can be added, moved, removed and run', async ({ page }) => {
  await page.locator('#btnRailSettings').click();
  await page.locator('.rail-add[data-tool="reset"]').click();
  const ids = () => page.locator('#quickRail .quick-rail-items button').evaluateAll(all => all.map(b => b.id));
  expect((await ids()).at(-1)).toBe('rail-reset');
  await page.getByRole('button', { name: 'Выше: Сбросить разметку строки' }).click();
  expect((await ids()).at(-2)).toBe('rail-reset');
  await page.getByRole('button', { name: 'Убрать: Магнит: края прилипают' }).click();
  expect((await ids()).at(-1)).toBe('rail-reset');
  await page.keyboard.press('Escape'); await expect(page.locator('#railSettings')).toHaveCount(0);
  await page.locator('#rail-loop').click(); await expect(page.locator('#rail-loop')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#ln1 .t').click(); await page.locator('#rail-fitLine').click();
  await expect(page.locator('.studio-undo').first()).toBeEnabled();
});

test('a narrow line list keeps every control and row inside its card', async ({ page }) => {
  for (const width of [180, 215, 300, 460]) {
    await page.evaluate(w => localStorage.setItem('studioLinesWidth', String(w)), width);
    await page.reload(); await page.locator('#nav-sync').click(); await page.locator('#ln0 .t').click();
    const outside = await page.locator('main > .col').first().evaluate(col => {
      const edge = col.getBoundingClientRect();
      return [...col.querySelectorAll('.list-language, .list-language button, .line-search, .lines-menu > summary, .ln, .compact-text')]
        .filter(el => { const r = el.getBoundingClientRect(); return r.width < 1 || r.left < edge.left - .5 || r.right > edge.right + .5 || el.scrollWidth > el.clientWidth + 1; }).map(el => el.className);
    });
    expect(outside, `list width ${width}`).toEqual([]);
  }
  await page.evaluate(() => localStorage.setItem('studioLinesWidth', '215'));
  await page.reload(); await page.locator('#nav-sync').click();
  expect((await box(page, '#ln1 .compact-back')).height).toBeLessThan(50);
  const save = page.locator('#saveInd');
  expect(await save.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});
