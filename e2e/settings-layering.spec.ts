import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

async function receivesPointer(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  await expect.poll(() => locator.evaluate(el => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return !!hit && (el === hit || el.contains(hit));
  })).toBe(true);
}

async function entryFixture(page: Page, request: APIRequestContext, layout: string, simple: boolean) {
  await request.put('/api/project?by=page', { data: {
    v: 1, meta: { title: 'Settings entry fixture', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] },
    lines: [{ t: 1, end: 4, text: 'Исходная строка', tr: '' }],
  } });
  await page.addInitScript(({ layout, simple }) => {
    localStorage.setItem('workspaceLayout', layout); localStorage.setItem('simpleEditor', simple ? '1' : '0');
    localStorage.setItem('helpSeen', '1'); localStorage.setItem('studioCommands', '0');
  }, { layout, simple });
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('/');
}

for (const layout of ['studio', 'classic']) {
  test(`preview settings entry leaves Text for a visible preview without losing text draft: ${layout}`, async ({ page, request }) => {
    await entryFixture(page, request, layout, false);
    await page.locator('#nav-text').click();
    await page.locator('#fullO').fill('Несохранённый черновик');
    await expect(page.locator('.stage')).toBeHidden();
    await page.locator('#btnWorkspaceSettings').click();
    await page.locator('#workspaceSettings').getByRole('button', { name: 'Настройки превью и звука…', exact: true }).click();
    await expect(page.locator('#nav-sync')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.stage')).toBeVisible();
    await expect(page.locator('#previewSettings')).toHaveAttribute('open', '');
    await receivesPointer(page.locator('#fxChk'));
    await page.keyboard.press('Escape'); await page.locator('#nav-text').click();
    await expect(page.locator('#fullO')).toHaveValue('Несохранённый черновик');
    expect((await (await request.get('/api/project')).json()).project.lines[0].text).toBe('Исходная строка');
  });
}

test('timing settings entry exits classic simple mode and opens usable controls', async ({ page, request }) => {
  await entryFixture(page, request, 'classic', true);
  await page.locator('#nav-sync').click();
  await expect(page.locator('#btnSimpleEditor')).toHaveText('Все инструменты');
  await expect(page.locator('#editorCommands')).toBeHidden();
  await page.locator('#btnWorkspaceSettings').click();
  await page.locator('#workspaceSettings').getByRole('button', { name: 'Настройки разметки…', exact: true }).click();
  await expect(page.locator('#editorCommands')).toBeVisible();
  await expect(page.locator('#btnSimpleEditor')).toHaveText('Упростить вид');
  expect(await page.evaluate(() => localStorage.getItem('simpleEditor'))).toBe('0');
  await expect(page.locator('#timingSettings')).toHaveAttribute('open', '');
  await receivesPointer(page.locator('#lat')); await receivesPointer(page.locator('#snapChk'));
  await page.keyboard.press('Escape');
  await page.locator('#btnSimpleEditor').click(); await expect(page.locator('#editorCommands')).toBeHidden();
  await page.locator('#btnSimpleEditor').click(); await expect(page.locator('#editorCommands')).toBeVisible();
});

for (const layout of ['studio', 'classic']) for (const width of [1280, 1440]) {
  test(`settings stay discoverable and clickable above editor surfaces: ${layout} ${width}`, async ({ page, request }) => {
    await request.put('/api/project?by=page', { data: {
      v: 1, meta: { title: 'Settings layering fixture', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] },
      lines: [{ t: 1, end: 4, text: 'Небо над нами', tr: 'Sky above us', sync: { orig: [{ a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 4 }] } }],
    } });
    await page.addInitScript(layout => {
      localStorage.setItem('workspaceLayout', layout);
      localStorage.setItem('helpSeen', '1'); localStorage.setItem('theme', 'dark');
      localStorage.setItem('studioCommands', '0'); localStorage.setItem('simpleEditor', '0');
    }, layout);
    await page.setViewportSize({ width, height: 900 }); await page.goto('/'); await page.locator('#nav-sync').click();
    await page.locator('#ln0 .t').click();
    const workspace = page.locator('#workspaceSettings'), workspaceButton = page.locator('#btnWorkspaceSettings');
    if (layout === 'studio') await expect(workspaceButton).toHaveAccessibleName('Настройки и проект'); else await expect(workspaceButton).toContainText('Настройки');
    await expect(page.locator('#previewSettings > summary')).toHaveText('Настройки превью…');
    // Keyboard-open keeps the tools panel open, reproducing two overlapping stacking contexts.
    await page.locator('#btnEditorCommands').click();
    await page.locator('#btnWordInspector').click(); await expect(page.locator('#wordInspector')).toBeVisible();
    await workspaceButton.focus(); await workspaceButton.press('Enter');
    await expect(page.locator('#editorCommands')).toBeVisible();
    const mode = page.locator(layout === 'studio' ? '#workspaceSettings #mode-bilingual' : '.studio-mode #mode-bilingual');
    if (layout === 'studio') {
      const button = await mode.boundingBox(), toolbar = await page.locator('.editor-tools-panel').boundingBox();
      expect(Math.min(button!.y + button!.height, toolbar!.y + toolbar!.height) - Math.max(button!.y, toolbar!.y)).toBeGreaterThan(0);
      await receivesPointer(mode); await mode.click();
    } else {
      await workspaceButton.click(); await receivesPointer(mode); await mode.click(); await workspaceButton.click();
    }
    await expect(page.locator('#mode-bilingual')).toHaveAttribute('aria-pressed', 'true');
    if (!await workspace.evaluate(el => (el as HTMLDetailsElement).open)) await workspaceButton.click();
    const previewAction = workspace.getByRole('button', { name: 'Настройки превью и звука…', exact: true });
    await receivesPointer(previewAction); await previewAction.click();
    await expect(page.locator('#previewSettings')).toHaveAttribute('open', '');
    for (const id of ['fxChk', 'blurChk', 'voff', 'coverChk']) {
      await expect(page.locator('#' + id)).toBeVisible(); await receivesPointer(page.locator('#' + id));
    }
    const theme = page.locator('#previewSettings').getByRole('button', { name: 'чёрная', exact: true });
    await receivesPointer(theme); await theme.click();
    await page.keyboard.press('Escape');
    await workspaceButton.click();
    await workspace.getByRole('button', { name: 'Настройки разметки…', exact: true }).click();
    await expect(page.locator('#editorCommands')).toBeVisible();
    await expect(page.locator('#timingSettings')).toHaveAttribute('open', '');
    for (const id of ['lat', 'snapChk', 'onsetChk', 'sylMemChk', 'autoFitChk', 'padA', 'padB']) {
      await expect(page.locator('#' + id)).toBeVisible(); await receivesPointer(page.locator('#' + id));
    }
    await page.keyboard.press('Escape');
    await workspaceButton.click(); await workspace.getByRole('button', { name: 'Метаданные песни…', exact: true }).click();
    const close = page.locator('#metaEd').getByTitle('Закрыть (Esc)', { exact: true });
    await expect(close).toBeVisible(); await receivesPointer(close); await close.click();
    await workspaceButton.click();
    await page.screenshot({ path: test.info().outputPath(`settings-${layout}-${width}.png`) });
  });
}
