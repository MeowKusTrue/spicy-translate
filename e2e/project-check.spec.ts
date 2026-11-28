import { expect, test } from '@playwright/test';

test('import is reachable in an empty project and project check offers fixes without export', async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: { v: 1, meta: { title: '', artist: '', lang: 'ru', mode: 'original', md: [] }, lines: [] } });
  await page.addInitScript(() => localStorage.setItem('helpSeen', '1'));
  await page.goto('/');
  await expect(page.locator('#nav-export')).toBeEnabled();
  await page.locator('#nav-export').click();
  await expect(page.locator('label').filter({ has: page.locator('#fileProj') })).toBeVisible();
  const sync = [{ a: 1, b: 2 }];
  await page.locator('#fileProj').setInputFiles({ name: 'project.spicy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ v: 1, meta: { title: 'Check', artist: 'Test', lang: 'ru', mode: 'original', md: [{ key: 'songwriter', value: ['Writer'] }] }, lines: [{ t: 1, end: 2, text: 'cа', tr: '', sync: { orig: sync } }] })) });
  await expect(page.locator('#btnProjectCheck')).toBeEnabled();
  await page.locator('#btnProjectCheck').click();
  const dialog = page.locator('#exportPreflight');
  await expect(dialog).toContainText('Проверка проекта');
  await expect(dialog.getByRole('button', { name: /Экспортировать/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Записать «са» кириллицей без сдвига времени', exact: true }).click();
  await expect(dialog).not.toContainText('русские и английские буквы');
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect.poll(async () => (await (await request.get('/api/project')).json()).project.lines[0]?.text).toBe('са');
  expect((await (await request.get('/api/project')).json()).project.lines[0].sync.orig).toEqual(sync);
  await expect(page.locator('#out')).toBeHidden();
});
