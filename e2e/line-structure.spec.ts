import { expect, test } from '@playwright/test';

const lines = [
  { t: 1, end: 5, text: 'ти|хо свет', tr: 'quiet light', bg: { text: 'эй', tr: 'hey' },
    sync: { orig: [{ a: 1, b: 1.4 }, { a: 1.7, b: 2, c: .9 }, { a: 3, b: 5 }],
      tr: [{ a: 1, b: 2 }, { a: 3, b: 5 }], bgo: [{ a: 2.2, b: 2.4 }], bg: [{ a: 2.2, b: 2.4 }] } },
  { t: 8, end: 9, text: 'дальше', tr: '', sync: { orig: [{ a: 8, b: 9 }] } },
];
const project = { v: 1, meta: { title: 'Structure', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] }, lines };

test.beforeEach(async ({ page, request, baseURL }) => {
  expect(new URL(baseURL!).port).not.toBe('8787');
  await request.put('/api/project?by=page', { data: project });
  await page.addInitScript(() => {
    localStorage.setItem('helpSeen', '1'); localStorage.setItem('workspaceLayout', 'studio');
    localStorage.setItem('dockH', '440'); localStorage.setItem('sylMem', '0');
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/'); await page.locator('#nav-sync').click();
  await page.locator('#ln0 .t').click();
});

test('split previews every track, cancel preserves data, apply keeps exact word spans and undo restores', async ({ page, request }) => {
  const current = async () => (await (await request.get('/api/project')).json()).project.lines;
  await page.locator('#wbNext').click(); await page.locator('#wbNext').click();
  const open = async () => {
    await page.locator('#timelineLineActions > summary').click();
    await page.locator('#btnLineStructure').click();
    await expect(page.locator('#lineStructure')).toBeVisible();
  };
  await open();
  await expect(page.locator('#btnApplyLineStructure')).toBeDisabled();
  const cuts = async () => {
    await page.getByLabel('Граница: Перевод', { exact: true }).selectOption('1');
    await page.getByLabel('Граница: Бэк · оригинал', { exact: true }).selectOption('1');
    await page.getByLabel('Граница: Бэк · перевод', { exact: true }).selectOption('1');
  };
  await cuts();
  await expect(page.getByLabel('Результат изменения')).toContainText('ти|хо');
  // App shortcuts must not edit timings or undo behind a preview dialog.
  for (const key of ['f', 'g', 'h', 'Control+z', 'Alt+1', 'Control+f']) await page.keyboard.press(key);
  await expect(page.locator('#lineStructure')).toBeVisible();
  await expect(page.locator('#nav-sync')).toHaveAttribute('aria-selected','true');
  expect(await current()).toEqual(lines);
  await page.keyboard.press('Escape');
  await expect(page.locator('#lineStructure')).toHaveCount(0);
  expect(await current()).toEqual(lines);
  // The line dropdown remains open after launching its dialog.
  if (await page.locator('#timelineLineActions').getAttribute('open') !== null)
    await page.locator('#timelineLineActions > summary').click();
  await open(); await cuts(); await page.locator('#btnApplyLineStructure').click();
  await expect.poll(async () => (await current()).length).toBe(3);
  const result = await current();
  expect(result[0].sync.orig).toEqual(lines[0].sync.orig.slice(0, 2));
  expect(result[1].sync.orig).toEqual(lines[0].sync.orig.slice(2));
  expect(result[0].sync.bgo).toEqual(lines[0].sync.bgo);
  expect(result[1].bg).toBeUndefined();
  expect(result[2]).toEqual(lines[1]);
  await page.keyboard.press('Control+z'); await expect.poll(current).toEqual(lines);
});

test('whole-row context merge preserves all tracks and the silent gap, one undo restores both rows', async ({ page, request }) => {
  const current = async () => (await (await request.get('/api/project')).json()).project.lines;
  await page.locator('#ln0 .t').click({ button: 'right' });
  await page.getByText('Разделить / объединить строки…', { exact: true }).click();
  const modal = page.locator('#lineStructure');
  await modal.getByRole('button', { name: 'Объединить со следующей', exact: true }).click();
  await expect(modal.getByLabel('Результат изменения')).toContainText('ти|хо свет дальше');
  expect(await current()).toEqual(lines);
  await page.locator('#btnApplyLineStructure').click();
  await expect.poll(async () => (await current()).length).toBe(1);
  const result = (await current())[0];
  expect(result.sync.orig).toEqual([...lines[0].sync.orig, ...lines[1].sync.orig]);
  expect(result.sync.tr).toEqual(lines[0].sync.tr);
  expect(result.sync.bgo).toEqual(lines[0].sync.bgo);
  expect(result.end).toBe(9);
  await page.keyboard.press('Control+z'); await expect.poll(current).toEqual(lines);
});
