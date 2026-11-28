import { expect, test } from '@playwright/test';

test('repeated saves show one project, preserve old versions and restore an older version', async ({ page, request }) => {
  const project = { v: 1, meta: { title: 'History song', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] }, lines: [{ t: 1, end: 4, text: 'first version', tr: '' }] };
  await request.put('/api/project?by=page', { data: project });
  await page.addInitScript(() => { localStorage.setItem('helpSeen', '1'); localStorage.setItem('workspaceLayout', 'classic'); });
  await page.goto('/');
  await page.locator('#nav-track').click();
  await page.locator('#btnSnapNow').click();
  await expect(page.locator('#snaps > [data-project-key]')).toHaveCount(1);
  await page.locator('#btnSnapNow').click();
  await expect(page.locator('#snaps > [data-project-key]')).toHaveCount(1);

  await page.locator('#nav-export').click();
  await page.locator('#fileProj').setInputFiles({ name: 'history.spicy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...project, lines: [{ ...project.lines[0], text: 'second version' }] })) });
  await page.locator('#nav-track').click();
  await page.locator('#btnSnapNow').click();
  await expect(page.locator('#snaps > [data-project-key]')).toHaveCount(1);
  const history = page.locator('#snaps details');
  await expect(history).toHaveCount(1);
  await expect(history).not.toHaveAttribute('open');
  await history.locator('summary').click();
  await history.getByRole('button', { name: 'Вернуть', exact: true }).first().click();
  await expect.poll(async () => (await (await request.get('/api/project')).json()).project.lines[0].text).toBe('first version');
  await expect(page.locator('#snaps > [data-project-key]')).toHaveCount(1);
  await page.reload();
  await page.locator('#nav-track').click();
  await expect(page.locator('#snaps > [data-project-key]')).toHaveCount(1);
  await expect(page.locator('#snaps details')).toHaveCount(1);
});
