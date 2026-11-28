import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });
const lines = [
  { t: 1, end: 5, sec: 'Куплет', text: 'Город складывает крылья', tr: 'The city folds its wings', sync: { orig: [{ a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 5 }] } },
  { t: 6, end: 10, text: 'Тихий трамвай уходит', tr: 'A quiet tram departs', sync: { orig: [{ a: 6, b: 7 }, { a: 7, b: 8 }, { a: 8, b: 10 }] } },
  { t: 12, end: 16, sec: 'Припев', text: 'Мы оставим свет', tr: 'We will leave a light', sync: { orig: [{ a: 12, b: 13 }, { a: 13, b: 14 }, { a: 14, b: 16 }] } },
];
test.beforeEach(async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: { v: 1, meta: { title: 'После дождя', artist: 'Демо-проект', lang: 'ru', mode: 'bilingual', md: [] }, lines } });
  await page.addInitScript(() => { localStorage.setItem('helpSeen', '1'); localStorage.setItem('workspaceLayout', 'studio'); localStorage.setItem('theme', 'dark'); });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await page.locator('#nav-sync').click();
});

test('Graphite uses real sections and changes proportions without remounting preview or losing drafts', async ({ page, request }) => {
  await expect(page.locator('.graphite-structure')).toBeVisible();
  await expect(page.locator('#btnStudioModels')).toBeVisible();
  await expect(page.locator('#btnStudioModels')).toContainText('Авто-тайминг');
  await page.locator('#segOrig').click(); await page.locator('#segBg').click();
  await page.locator('.graphite-section').filter({ hasText: 'Припев' }).click();
  await expect(page.locator('#segMain')).toHaveClass(/\bon\b/);
  await expect(page.locator('#ln2')).toHaveClass(/selected/);
  await expect(page.locator('.graphite-section').filter({ hasText: 'Припев' })).toHaveAttribute('aria-current', 'location');
  await page.locator('#lyrIn').evaluate(el => { el.setAttribute('data-graphite-mount', 'kept'); });
  const reading = (await page.locator('main > .col').first().boundingBox())!.width;
  await page.locator('#btnGraphitePreview').click();
  await expect(page.locator('html')).toHaveAttribute('data-graphite-view', 'preview');
  await expect.poll(async () => (await page.locator('main > .col').first().boundingBox())!.width).toBeLessThan(reading);
  await expect(page.locator('#lyrIn')).toHaveAttribute('data-graphite-mount', 'kept');
  await page.locator('#btnGraphiteText').click();
  await expect(page.locator('#sidebarResize')).toHaveAttribute('aria-valuenow', '600');
  await page.locator('#btnStageEditText').click();
  await page.locator('#previewEditText').fill('Мы оставим след');
  await page.locator('#previewEditText').evaluate(el => el.setAttribute('data-draft-instance', 'kept'));
  await page.locator('#btnGraphitePreview').click();
  await expect(page.locator('#previewEditText')).toHaveText('Мы оставим след');
  await expect(page.locator('#previewEditText')).toHaveAttribute('data-draft-instance', 'kept');
  expect((await (await request.get('/api/project')).json()).project.lines[2].text).toBe(lines[2].text);
  // Keyboard activation must also resize without triggering the toolbar's save guard.
  await page.locator('#btnGraphiteText').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#previewEditText')).toHaveAttribute('data-draft-instance', 'kept');
  await page.locator('#btnPreviewSave').click();
  await expect.poll(async () => (await (await request.get('/api/project')).json()).project.lines[2].text).toBe('Мы оставим след');
  await page.locator('#btnStageExactTime').click();
  await expect(page.locator('#wordInspector')).toBeVisible();
  await expect(page.locator('#btnProjectCheck')).toBeVisible();
  await page.locator('#btnStudioExport').click();
  await expect(page.locator('#btnDl')).toBeVisible();
});

test('view changes keep invalid drafts open while content navigation stays blocked', async ({ page, request }) => {
  await page.locator('#ln0 .t').click();
  await page.locator('#btnStageEditText').click();
  await page.locator('#previewEditText').fill('');
  await page.locator('#btnGraphitePreview').click();
  await expect(page.locator('html')).toHaveAttribute('data-graphite-view', 'preview');
  await expect(page.locator('#previewEditText')).toBeVisible();
  await page.locator('#nav-text').click();
  await expect(page.locator('main')).toHaveClass(/page-sync/);
  await expect(page.locator('#previewEditText')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#previewEditError')).toContainText('Введи текст');
  await expect(page.locator('.graphite-section').filter({ hasText: 'Припев' })).toBeDisabled();
  expect((await (await request.get('/api/project')).json()).project.lines[0].text).toBe(lines[0].text);
  await page.locator('#btnPreviewCancel').click();
  await page.locator('#nav-text').click();
  await expect(page.locator('main')).toHaveClass(/page-text/);
});

for (const size of [{ width: 1440, height: 1000 }, { width: 1280, height: 800 }]) {
  test(`Graphite fits real editor at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.locator('#ln0 .t').click();
    await expect(page.locator('#btnPlay')).toBeVisible();
    await expect(page.locator('#btnProjectCheck')).toBeVisible();
    await expect(page.locator('#btnStudioExport')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const stage = (await page.locator('.stage').boundingBox())!;
    const dock = (await page.locator('#dock').boundingBox())!;
    expect(stage.height).toBeGreaterThan(230);
    expect(stage.y + stage.height).toBeLessThanOrEqual(dock.y + 2);
    for (const control of ['#seek', '#btnMute', '#vol', '#playbackSource', '#studioPlaybackRate', 'label:has(#fileAudio)']) {
      const target = page.locator('.stage .player').locator(control);
      await expect(target).toBeVisible();
      const bounds = (await target.boundingBox())!;
      const player = (await page.locator('.stage .player').boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(player.x);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(player.x + player.width + 1);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(player.y + player.height + 1);
    }
    expect((await page.locator('#seek').boundingBox())!.width).toBeGreaterThanOrEqual(100);
    await page.screenshot({ path: test.info().outputPath(`graphite-${size.width}.png`) });
    await page.locator('#btnEditorCommands').click();
    await expect(page.locator('#btnAutoAlign')).toBeVisible();
    await expect(page.locator('#btnAlignPanel')).toContainText('Модели и настройки');
    await page.keyboard.press('Escape');
    await page.locator('#btnWorkspaceLayout').click();
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'classic');
    await expect(page.locator('.graphite-structure')).toHaveCount(0);
    await expect(page.locator('#btnStudioExport')).toHaveText('Экспорт TTML');
    expect(await page.locator('#lyrIn .lt').count()).toBeGreaterThan(0);
  });
}
