import { expect, test } from '@playwright/test';
import { openMenu, openTools } from './menus.ts';

const project = {
  v: 1, meta: { title: 'Workspace reset', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] },
  lines: [
    { t: 1, end: 5, text: 'Небо в ночи', tr: 'Sky at night', sync: { orig: [{ a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 5 }] } },
    { t: 7, end: 60, text: 'Малиновый рассвет', tr: '', sync: { orig: [{ a: 7, b: 8 }, { a: 8, b: 60 }] } },
  ],
};

test.beforeEach(async ({ page, request, baseURL }) => {
  expect(new URL(baseURL!).port).not.toBe('8787');
  await request.put('/api/project?by=page', { data: project });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('workspaceResetReady')) return;
    sessionStorage.setItem('workspaceResetReady', '1');
    for (const [key, value] of Object.entries({
      helpSeen: '1', workspaceLayout: 'classic', graphiteView: 'preview',
      studioLines: '0', studioTimeline: '0', studioCommands: '0',
      editorFocus: '1', simpleEditor: '1', wordInspector: '1',
      studioLinesWidth: '180', dockH: '300', timelineLines: '0',
      textEditorSize: '28', textEditorAlign: 'left', theme: 'dark',
      vol: '0.17', snap: '0', workspaceResetUnrelated: 'keep me',
    })) localStorage.setItem(key, value);
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('#nav-sync').click();
});

test('header reset recovers hidden panels and persists Studio defaults without changing the project', async ({ page, request }) => {
  await expect(page.locator('#dock')).toBeHidden();
  await expect(page.locator('main')).toHaveClass(/studio-hide-lines/);
  const before = (await (await request.get('/api/project')).json()).project;
  const reset = page.getByRole('button', { name: 'Сбросить раскладку', exact: true });
  await expect(reset).toBeVisible();
  await reset.click();

  const assertLayout = async () => {
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'studio');
    await expect(page.locator('body')).not.toHaveClass(/editor-focus/);
    await expect(page.locator('body')).toHaveClass(/dock-open/);
    await expect(page.locator('#btnGraphiteText')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#btnToggleLines')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#btnToggleTimeline')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#ln0')).toBeVisible();
    await expect(page.locator('#dock')).toBeVisible();
    await expect(page.locator('#dock > .grip')).toHaveAttribute('aria-valuenow', '440');
    await expect(page.locator('#sidebarResize')).toHaveAttribute('aria-valuenow', '600');
    await expect(page.locator('#wordInspector')).toHaveCount(0);
    await expect(page.locator('#editorCommands')).toBeHidden();
    await expect(page.locator('#timelineFollow')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#timelineLines')).toHaveAttribute('aria-pressed', 'true');
  };
  await assertLayout();
  expect((await (await request.get('/api/project')).json()).project).toEqual(before);
  expect(await page.evaluate(() => Object.fromEntries(
    ['textEditorSize', 'textEditorAlign', 'theme', 'vol', 'snap', 'workspaceResetUnrelated'].map(k => [k, localStorage.getItem(k)]),
  ))).toEqual({ textEditorSize: '28', textEditorAlign: 'left', theme: 'dark', vol: '0.17', snap: '0', workspaceResetUnrelated: 'keep me' });
  await page.reload();
  await assertLayout();
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(before.lines);
});

test('reset restores follow and sizes on mounted panels and preserves undo and redo', async ({ page, request }) => {
  const reset = page.locator('#btnResetWorkspaceLayout');
  await reset.click();
  await page.locator('#ln0 .t').click();
  await page.locator('#btnStageEditText').click();
  await page.locator('#previewEditText').fill('Небо в тиши');
  await page.locator('#btnPreviewSave').click();
  const savedLines = async () => (await (await request.get('/api/project')).json()).project.lines;
  await expect.poll(async () => (await savedLines())[0].text).toBe('Небо в тиши');
  const edited = await savedLines();
  await openTools(page); await page.locator('#btnGraphitePreview').click();
  await page.locator('#sidebarResize').press('Home');
  await page.locator('#dock > .grip').press('ArrowDown');
  await page.locator('#timelineFollow').click();
  await expect(page.locator('#timelineFollow')).toHaveAttribute('aria-pressed', 'false');
  await openMenu(page, 'project'); await reset.click();
  await expect(page.locator('#btnGraphiteText')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#sidebarResize')).toHaveAttribute('aria-valuenow', '600');
  await expect(page.locator('#dock > .grip')).toHaveAttribute('aria-valuenow', '440');
  await expect(page.locator('#timelineFollow')).toHaveAttribute('aria-pressed', 'true');
  expect(await savedLines()).toEqual(edited);
  await page.getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect.poll(savedLines).toEqual(project.lines);
  await openMenu(page, 'project'); await reset.click();
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect.poll(savedLines).toEqual(edited);
});

test('reset on the text page keeps the unsaved draft, editor instance and font preferences', async ({ page, request }) => {
  await page.locator('#nav-text').click();
  const editor = page.locator('#fullO');
  const original = await editor.elementHandle();
  await editor.fill('Несохранённый текст');
  await page.locator('#btnResetWorkspaceLayout').click();
  await expect(page.locator('#nav-text')).toHaveAttribute('aria-selected', 'true');
  await expect(editor).toHaveValue('Несохранённый текст');
  expect(await editor.evaluate((el, previous) => el === previous, original)).toBe(true);
  await expect(editor).toHaveCSS('font-size', '28px');
  await expect(editor).toHaveCSS('text-align', 'left');
  await expect(page.locator('#btnFullApply')).toBeEnabled();
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(project.lines);
});
