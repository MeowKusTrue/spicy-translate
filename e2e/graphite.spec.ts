import { expect, test } from '@playwright/test';
import { closeTools, openMenu, openTools } from './menus.ts';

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
  await openMenu(page, 'lines'); await expect(page.locator('.graphite-structure')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#btnStudioModels')).toBeVisible();
  await expect(page.locator('#btnStudioModels')).toContainText('Авто-тайминг');
  await page.locator('#segOrig').click(); await page.locator('.back-heading').click();
  await openMenu(page, 'lines');
  await page.locator('.graphite-section').filter({ hasText: 'Припев' }).click();
  await expect(page.locator('#segMain')).toHaveClass(/\bon\b/);
  await expect(page.locator('#ln2')).toHaveClass(/selected/);
  await expect(page.locator('.graphite-section').filter({ hasText: 'Припев' })).toHaveAttribute('aria-current', 'location');
  await page.locator('#lyrIn').evaluate(el => { el.setAttribute('data-graphite-mount', 'kept'); });
  const reading = (await page.locator('main > .col').first().boundingBox())!.width;
  await openTools(page); await page.locator('#btnGraphitePreview').click();
  await expect(page.locator('html')).toHaveAttribute('data-graphite-view', 'preview');
  await expect.poll(async () => (await page.locator('main > .col').first().boundingBox())!.width).toBeLessThan(reading);
  await expect(page.locator('#lyrIn')).toHaveAttribute('data-graphite-mount', 'kept');
  await openTools(page); await page.locator('#btnGraphiteText').click();
  await expect(page.locator('#sidebarResize')).toHaveAttribute('aria-valuenow', '600');
  await closeTools(page); await page.locator('#btnStageEditText').click();
  await page.locator('#previewEditText').fill('Мы оставим след');
  await page.locator('#previewEditText').evaluate(el => el.setAttribute('data-draft-instance', 'kept'));
  await openTools(page); await page.locator('#btnGraphitePreview').click();
  await expect(page.locator('#previewEditText')).toHaveText('Мы оставим след');
  await expect(page.locator('#previewEditText')).toHaveAttribute('data-draft-instance', 'kept');
  expect((await (await request.get('/api/project')).json()).project.lines[2].text).toBe(lines[2].text);
  // Keyboard activation must also resize without triggering the toolbar's save guard.
  await page.locator('#btnGraphiteText').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#previewEditText')).toHaveAttribute('data-draft-instance', 'kept');
  await closeTools(page); await expect(page.locator('#previewEditText')).toHaveAttribute('data-draft-instance', 'kept');
  await page.locator('#btnPreviewSave').click();
  await expect.poll(async () => (await (await request.get('/api/project')).json()).project.lines[2].text).toBe('Мы оставим след');
  await openMenu(page, 'stage'); await page.locator('#btnStageExactTime').click();
  await expect(page.locator('#wordInspector')).toBeVisible();
  await openMenu(page, 'project'); await expect(page.locator('#btnProjectCheck')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#btnStudioExport').click();
  await expect(page.locator('#btnDl')).toBeVisible();
});

test('view changes keep invalid drafts open while content navigation stays blocked', async ({ page, request }) => {
  await page.locator('#ln0 .t').click();
  await page.locator('#btnStageEditText').click();
  await page.locator('#previewEditText').fill('');
  await openTools(page); await page.locator('#btnGraphitePreview').click();
  await expect(page.locator('html')).toHaveAttribute('data-graphite-view', 'preview');
  await expect(page.locator('#previewEditText')).toBeVisible();
  await page.locator('#nav-text').click();
  await expect(page.locator('main')).toHaveClass(/page-sync/);
  await expect(page.locator('#previewEditText')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#previewEditError')).toContainText('Введи текст');
  await expect(page.locator('.graphite-section').filter({ hasText: 'Припев' })).toBeDisabled();
  expect((await (await request.get('/api/project')).json()).project.lines[0].text).toBe(lines[0].text);
  await closeTools(page); await page.locator('#btnPreviewCancel').click();
  await page.locator('#nav-text').click();
  await expect(page.locator('main')).toHaveClass(/page-text/);
});

for (const size of [{ width: 1440, height: 1000 }, { width: 1280, height: 800 }]) {
  test(`Graphite fits real editor at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.locator('#ln0 .t').click();
    await expect(page.locator('#btnPlay')).toBeVisible();
    await expect(page.locator('#btnStudioExport')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const stage = (await page.locator('.stage').boundingBox())!;
    const dock = (await page.locator('#dock').boundingBox())!;
    expect(stage.height).toBeGreaterThan(230);
    expect(stage.y + stage.height).toBeLessThanOrEqual(dock.y + 2);
    const player = page.locator('#dock > .player');
    const box = (await player.boundingBox())!, map = (await page.locator('#seek').boundingBox())!;
    expect(map.x + map.width).toBeLessThanOrEqual(box.x + box.width + 1);
    // Before audio is loaded the file button stays in the row; the other sound controls share one menu.
    await expect(player.locator('label:has(#fileAudio)')).toBeVisible();
    await openMenu(page, 'sound');
    for (const control of ['#btnMute', '#vol', '#playbackSource', '#studioPlaybackRate']) {
      const target = player.locator(control);
      await expect(target).toBeVisible();
      const bounds = (await target.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(size.width);
    }
    await page.keyboard.press('Escape');
    // Roomy: words are tall enough to read and grab, and no row of the workspace is clipped.
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('timelineTracks')!).getPropertyValue('--mH')))).toBeGreaterThanOrEqual(38);
    for (const row of ['.studio-header', '#dock > .player', '#timelineSelection', '.stage-context-actions'])
      expect(await page.locator(row).evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect((await page.locator('#seek').boundingBox())!.width).toBeGreaterThanOrEqual(100);
    await page.screenshot({ path: test.info().outputPath(`graphite-${size.width}.png`) });
    // The player sits right above the timeline and goes back to the preview when the timeline is hidden.
    const above = (await page.locator('#dock > .player').boundingBox())!, tracks = (await page.locator('#timelineTracks').boundingBox())!;
    expect(above.y + above.height).toBeLessThanOrEqual(tracks.y + 1);
    await expect(page.locator('.player')).toHaveCount(1);
    await page.evaluate(() => { localStorage.setItem('studioTimeline', '0'); });
    await page.reload(); await page.locator('#nav-sync').click();
    await expect(page.locator('.stage .player #btnPlay')).toBeVisible();
    await expect(page.locator('.player')).toHaveCount(1);
    await page.evaluate(() => { localStorage.setItem('studioTimeline', '1'); });
    await page.reload(); await page.locator('#nav-sync').click();
    await expect(page.locator('#dock > .player #btnPlay')).toBeVisible();
    // Moving the player between the timeline and the preview keeps the clock right while paused.
    await page.locator('#ln1 .t').click(); await expect(page.locator('#clock')).toContainText('0:06 /');
    await openTools(page); await page.locator('#btnToggleTimeline').click();
    await expect(page.locator('.stage .player #clock')).toContainText('0:06 /');
    await page.locator('#btnToggleTimeline').click(); await closeTools(page);
    await page.locator('#btnEditorCommands').click();
    await expect(page.locator('#btnAutoAlign')).toBeVisible();
    await expect(page.locator('#btnAlignPanel')).toContainText('Модели и настройки');
    await page.keyboard.press('Escape');
    await openMenu(page, 'project'); await page.locator('#btnWorkspaceLayout').click();
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'classic');
    await expect(page.locator('.graphite-structure')).toHaveCount(0);
    await expect(page.locator('#btnStudioExport')).toHaveText('Экспорт TTML');
    expect(await page.locator('#lyrIn .lt').count()).toBeGreaterThan(0);
  });
}
