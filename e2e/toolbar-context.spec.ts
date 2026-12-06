import { expect, test } from '@playwright/test';

const project = {
  v: 1, meta: { title: 'Context toolbar', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] },
  lines: [
    { t: 1, end: 4, text: 'раз два', tr: 'one two', sync: { orig: [{ a: 1, b: 1.4 }, { a: 2, b: 3 }] } },
    { t: 10, end: 14, text: 'три четыре', tr: 'three four', sync: { orig: [{ a: 10, b: 10.1 }, { a: 12, b: 12.1 }] } },
  ],
};

test.beforeEach(async ({ page, request, baseURL }) => {
  expect(new URL(baseURL!).port).not.toBe('8787');
  await request.put('/api/project?by=page', { data: project });
  await page.addInitScript(() => {
    localStorage.setItem('helpSeen', '1'); localStorage.setItem('workspaceLayout', 'studio');
    localStorage.setItem('dockH', '440'); localStorage.setItem('studioCommands', '0');
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/'); await page.locator('#nav-sync').click();
});

test('persistent actions fit one row at 1280 and 1440 while paste settings stay adjacent', async ({ page }) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const buttons = ['#btnFitEveryLine', '#btnQuickCopyTiming', '#btnQuickPasteTiming', '#btnTimingPasteOptions', '#btnToggleLines', '#btnToggleTimeline', '#btnEditorCommands'];
    const boxes = [];
    for (const id of buttons) {
      await expect(page.locator(id)).toBeVisible();
      boxes.push((await page.locator(id).boundingBox())!);
    }
    expect(Math.max(...boxes.map(b => b.y)) - Math.min(...boxes.map(b => b.y))).toBeLessThan(4);
    expect(boxes.every(b => b.x >= 0 && b.x + b.width <= width)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('#editorCommands')).toBeHidden();
    await expect(page.getByLabel('Режим вставки таймингов')).toBeHidden();
  }
  await page.locator('#btnTimingPasteOptions').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Режим вставки таймингов')).toBeVisible();
  await page.getByLabel('Режим вставки таймингов').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#timingPasteOptions')).not.toHaveAttribute('open', '');
  await expect(page.locator('#btnTimingPasteOptions')).toBeFocused();
});

test('keyboard clipboard updates source and destination and respects the selected paste mode', async ({ page, request }) => {
  const lines = async () => (await (await request.get('/api/project')).json()).project.lines;
  await page.locator('#ln0 .t').click();
  await page.keyboard.press('Control+Shift+c');
  await page.locator('#ln1 .t').click();
  await page.locator('#btnTimingPasteOptions').click();
  await expect(page.locator('#timingPasteSource')).toContainText('Строка 1');
  await expect(page.locator('#timingPasteDestination')).toContainText('строка 2');
  await expect(page.locator('#timingPasteDestination')).toContainText('Оригинал');
  await page.getByLabel('Режим вставки таймингов').selectOption('duration');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+v');
  await expect.poll(async () => (await lines())[1].sync.orig.map((w: { a: number; b: number }) => [w.a, w.b])).toEqual([[10, 10.4], [12, 13]]);
  expect((await lines())[0]).toEqual(project.lines[0]);
  await page.keyboard.press('Control+z'); await expect.poll(lines).toEqual(project.lines);
  await page.locator('#btnQuickPasteTiming').click();
  await expect.poll(async () => (await lines())[1].sync.orig[1].b).toBe(13);
  await page.keyboard.press('Control+z'); await expect.poll(lines).toEqual(project.lines);
  // A copied source checkbox must not make the destination label misleading.
  await page.getByRole('checkbox', { name: 'Выбрать строку 1', exact: true }).check();
  await page.locator('#ln1 .t').click();
  await page.locator('#btnTimingPasteOptions').click();
  await expect(page.locator('#timingPasteDestination')).toContainText('строка 2');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox', { name: 'Выбрать строку 1', exact: true })).toBeChecked();
  await page.locator('#segTr').click();
  await page.locator('#btnTimingPasteOptions').click();
  await expect(page.locator('#timingPasteDestination')).toContainText('Перевод');
  await expect(page.locator('#timingPasteSource')).toContainText('Строка 1');
});

test('selected word actions work beside the timeline with tools closed and old line commands remain available', async ({ page, request }) => {
  await page.locator('#ln0 .t').click();
  await expect(page.locator('#timelineSelection #wordBar')).toBeVisible();
  await expect(page.locator('#wbF')).toBeVisible();
  await expect(page.locator('#btnJoin')).toBeVisible();
  await expect(page.locator('#editorCommands')).toBeHidden();
  await expect(page.locator('#btnTrackTransfer')).toHaveCount(1);
  await expect(page.locator('#timelineSelection #btnTrackTransfer')).toBeVisible();
  await page.locator('#btnTrackTransfer').click();
  await expect(page.locator('#trackTransfer')).toBeVisible();
  await page.locator('#trackTransfer').getByRole('button', { name: 'Закрыть', exact: true }).click();
  await page.locator('#wbFwd').click();
  const lines = async () => (await (await request.get('/api/project')).json()).project.lines;
  await expect.poll(async () => (await lines())[0].sync.orig[0].a).toBe(1.01);
  await page.keyboard.press('Control+z'); await expect.poll(lines).toEqual(project.lines);
  await page.locator('#timelineLineActions > summary').click();
  await expect(page.locator('#btnFitLine')).toBeVisible();
  await expect(page.locator('#btnFitAll')).toBeVisible();
  await expect(page.locator('#btnCopyTiming')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#timelineLineActions')).not.toHaveAttribute('open', '');
  await page.locator('#btnEditorCommands').click();
  await expect(page.locator('#btnQuickSyllables')).toBeVisible();
});
