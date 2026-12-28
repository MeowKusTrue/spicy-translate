import { expect, test } from '@playwright/test';

test('Gemini translates the song and backings with the own key, undo brings the old text back', async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: { v: 1, meta: { title: 'T', artist: 'A', lang: 'ru', mode: 'translation', md: [] },
    lines: [{ t: 0, end: 2, text: 'one two', tr: 'старое', bg: { text: 'hey', tr: '' } }, { t: 2, end: 4, text: 'three', tr: '' }] } });
  await page.addInitScript(() => localStorage.setItem('helpSeen', '1'));
  let sent: { key?: string; url: string } | undefined, reply: object = { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '[' }] } }] };
  await page.route('https://generativelanguage.googleapis.com/**', route => {
    sent = { key: route.request().headers()['x-goog-api-key'], url: route.request().url() };
    return route.fulfill({ json: reply, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto('/'); await page.locator('#nav-tr').click(); await page.locator('#llmBox > summary').click();
  await expect(page.locator('#llmProv')).toHaveValue('gemini');
  await page.locator('#btnLlm').click(); await expect(page.locator('#st2')).toContainText('API-ключ'); expect(sent).toBeUndefined();
  await page.locator('#llmKey').fill('test-key'); await page.locator('#btnLlm').click();
  await expect(page.locator('#st2')).toContainText('оборвался');
  const lines = async () => (await (await request.get('/api/project')).json()).project.lines;
  expect((await lines())[0].tr).toBe('старое');
  reply = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify([{ i: 0, tr: 'раз два', bg: 'эй' }, { i: 1, tr: 'три' }]) }] } }] };
  await page.locator('#btnLlm').click(); await expect(page.locator('#st2')).toContainText('переведена вся песня');
  expect(sent!.key).toBe('test-key'); expect(sent!.url).not.toContain('test-key');
  await expect.poll(async () => (await lines()).map((l: { tr: string }) => l.tr)).toEqual(['раз два', 'три']); expect((await lines())[0].bg.tr).toBe('эй');
  await page.locator('#llmProv').selectOption('openai'); await expect(page.locator('#llmKey')).toHaveValue('');
  await page.keyboard.press('Escape'); await page.locator('body').click({ position: { x: 2, y: 2 } }); await page.keyboard.press('Control+z');
  await expect.poll(async () => (await lines())[0].tr).toBe('старое');
});
