import { expect, test, type Page } from '@playwright/test';

async function setSize(page: Page, size: number) {
  const slider = page.locator('#textEditorSize');
  await slider.focus(); await slider.press('Home');
  for (let current = 16; current < size; current++) await slider.press('ArrowRight');
}

const project = {
  v: 1, meta: { title: 'Text appearance', artist: 'Sandbox', lang: 'ru', mode: 'original', md: [] },
  lines: Array.from({ length: 60 }, (_, i) => ({
    t: i * 3, end: i * 3 + 3, text: `Строка${i + 1}`, tr: `Перевод${i + 1}`,
    sync: { orig: [{ a: i * 3 + 1, b: i * 3 + 2 }], tr: [{ a: i * 3 + 1, b: i * 3 + 2 }] },
  })),
};

test.beforeEach(async ({ page, request, baseURL }) => {
  expect(new URL(baseURL!).port).not.toBe('8787');
  await request.put('/api/project?by=page', { data: project });
  await page.addInitScript(() => {
    localStorage.setItem('helpSeen', '1');
    if (!sessionStorage.getItem('textAppearanceTestReady')) {
      localStorage.setItem('workspaceLayout', 'studio');
      sessionStorage.setItem('textAppearanceTestReady', '1');
    }
  });
  await page.setViewportSize({ width: 2560, height: 1392 });
  await page.goto('/');
  await page.locator('#nav-text').click();
});

test('large centred text uses the full workspace and all three layouts share the gutter rhythm', async ({ page, request }) => {
  const editor = page.locator('#fullO');
  await expect(editor).toHaveCSS('font-size', '22px');
  await expect(editor).toHaveCSS('text-align', 'center');
  await expect(page.locator('#btnTextAlignCenter')).toHaveAttribute('aria-pressed', 'true');
  expect((await editor.boundingBox())!.width).toBeGreaterThan(2250);
  await page.screenshot({ path: test.info().outputPath('text-centred-2560.png'), animations: 'disabled' });
  const views = page.getByRole('group', { name: 'Поля текстового редактора', exact: true });
  await views.getByRole('button', { name: 'Рядом', exact: true }).click();
  await expect(page.locator('#fullT')).toBeVisible();
  for (const size of [16, 22, 32]) {
    await setSize(page, size);
    await expect(editor).toHaveCSS('font-size', size + 'px');
    const geometry = await page.locator('.textab').evaluate(el => {
      const o = el.querySelector<HTMLTextAreaElement>('#fullO')!, t = el.querySelector<HTMLTextAreaElement>('#fullT')!;
      const gutter = el.querySelector<HTMLElement>('.gut')!, row = gutter.firstElementChild as HTMLElement;
      return { line: getComputedStyle(o).lineHeight, trLine: getComputedStyle(t).lineHeight,
        gutterLine: getComputedStyle(gutter).lineHeight, row: row.getBoundingClientRect().height,
        padding: getComputedStyle(o).paddingTop, gutterPadding: getComputedStyle(gutter).paddingTop,
        oTop: o.getBoundingClientRect().top, tTop: t.getBoundingClientRect().top, gTop: gutter.getBoundingClientRect().top,
        wrap: o.wrap };
    });
    expect(geometry.trLine).toBe(geometry.line); expect(geometry.gutterLine).toBe(geometry.line);
    expect(geometry.row).toBe(parseFloat(geometry.line)); expect(geometry.padding).toBe(geometry.gutterPadding);
    expect(geometry.oTop).toBe(geometry.tTop); expect(geometry.oTop).toBe(geometry.gTop); expect(geometry.wrap).toBe('off');
    await editor.evaluate(el => { el.scrollTop = 350; el.dispatchEvent(new Event('scroll', { bubbles: true })); });
    await expect.poll(() => page.locator('.textab').evaluate(el => {
      const o = el.querySelector('#fullO')!, t = el.querySelector('#fullT')!, g = el.querySelector('.gut')!;
      return Math.max(Math.abs(o.scrollTop - t.scrollTop), Math.abs(o.scrollTop - g.scrollTop));
    })).toBeLessThanOrEqual(1);
  }
  await views.getByRole('button', { name: 'Перевод', exact: true }).click();
  await expect(editor).toBeHidden(); await expect(page.locator('#fullT')).toBeVisible();
  expect((await page.locator('#fullT').boundingBox())!.width).toBeGreaterThan(2250);
  await views.getByRole('button', { name: 'Оригинал', exact: true }).click();
  await expect(editor).toBeVisible(); await expect(page.locator('#fullT')).toBeHidden();
  await expect(page.locator('#btnFullApply')).toBeDisabled();
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(project.lines);
});

test('appearance persists across navigation and reload, while malformed stored values fall back safely', async ({ page, request }) => {
  await setSize(page, 28);
  await page.locator('#btnTextAlignLeft').click();
  await page.locator('#nav-export').click(); await page.locator('#nav-text').click();
  await expect(page.locator('#fullO')).toHaveCSS('font-size', '28px');
  await expect(page.locator('#fullO')).toHaveCSS('text-align', 'left');
  await page.reload();
  await expect(page.locator('#textEditorSize')).toHaveValue('28');
  await expect(page.locator('#btnTextAlignLeft')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => { localStorage.setItem('textEditorSize', 'broken'); localStorage.setItem('textEditorAlign', 'broken'); });
  await page.reload();
  await expect(page.locator('#fullO')).toHaveCSS('font-size', '22px');
  await expect(page.locator('#fullO')).toHaveCSS('text-align', 'center');
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(project.lines);
});

test('appearance controls keep the current editor, caret, draft, and native undo history', async ({ page, request }) => {
  const editor = page.locator('#fullO'), text = project.lines.map(l => l.text).join('\n');
  await editor.focus(); await editor.evaluate(el => (el as HTMLTextAreaElement).setSelectionRange(3, 3));
  await page.keyboard.insertText('!');
  await expect(editor).toHaveValue(text.slice(0, 3) + '!' + text.slice(3));
  const textarea = await editor.elementHandle();
  await page.locator('#btnTextLarger').click(); await page.locator('#btnTextAlignLeft').click();
  await expect(editor).toBeFocused();
  expect(await editor.evaluate((el, original) => el === original, textarea)).toBe(true);
  expect(await editor.evaluate(el => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([4, 4]);
  await expect(page.locator('#btnFullApply')).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(editor).toHaveValue(text);
  expect((await (await request.get('/api/project')).json()).project.lines).toEqual(project.lines);
});

test('classic layout retains full-width editing with persisted maximum and minimum size', async ({ page }) => {
  await page.evaluate(() => { localStorage.setItem('workspaceLayout', 'classic'); localStorage.setItem('textEditorSize', '99'); });
  await page.setViewportSize({ width: 1440, height: 900 }); await page.reload();
  await expect(page.locator('#fullO')).toHaveCSS('font-size', '32px');
  await expect(page.locator('#btnTextLarger')).toBeDisabled();
  expect((await page.locator('#fullO').boundingBox())!.width).toBeGreaterThan(1150);
  await setSize(page, 16);
  await expect(page.locator('#btnTextSmaller')).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('text-classic-1440.png'), animations: 'disabled' });
});
