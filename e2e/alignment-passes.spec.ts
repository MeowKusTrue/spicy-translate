import { createHash } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// All model/status/stem requests are intercepted. Only project persistence uses the sandbox server.
function wav(sample = 0) {
  const b = Buffer.alloc(44 + 16000 * 12 * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  b.writeInt16LE(sample, 44); return b;
}
const original = wav(), audioKey = createHash('sha256').update(original).digest('hex');
const fixture = {
  v: 1, meta: { title: 'Independent alignment passes', artist: 'Test', lang: 'en', mode: 'original', md: [] },
  // Deliberately crossed times: accepting an early backing must never sort existing rows.
  lines: [
    { t: 6, end: 9, text: 'lead phrase', tr: 'keep translation', bg: { text: 'known echo', tr: 'keep backing translation' },
      sync: { orig: [{ a: 6, b: 7, g: 1 }, { a: 7, b: 9, g: 1 }], tr: [{ a: 6, b: 9 }], bg: [{ a: 6, b: 9 }] } },
    { t: 0, end: 3, text: 'opening phrase', tr: '', approved: { orig: true }, sync: { orig: [{ a: 0, b: 1 }, { a: 1, b: 3 }] } },
  ],
};
const fresh = { t: 1, end: 2, text: '', tr: '', bg: { text: 'fresh echo', tr: '' }, sync: { bgo: [{ a: 1, b: 1.4, g: 1 }, { a: 1.5, b: 2, g: 1 }] } };
const discoveries = [
  { t: 6, end: 8, text: '', tr: '', bg: { text: 'KNOWN ECHO!', tr: '' } },
  fresh,
  { ...fresh, bg: { text: 'FRESH ECHO!', tr: '' } },
  { t: 10, end: 11, text: '', tr: '', bg: { text: 'unselected phrase', tr: '' } },
];

function wordResult() {
  return {
    ...structuredClone(fixture),
    // A words run must ignore unsolicited new text entirely.
    backingCandidates: structuredClone(discoveries),
    alignmentCandidates: [{ row: 0, layer: 'bgo', line: {
      ...structuredClone(fixture.lines[0]),
      // The backend proposal contains a different orig track; accepting bgo must ignore it.
      sync: { orig: [{ a: 9, b: 10 }, { a: 10, b: 11 }], bgo: [{ a: 6.2, b: 6.8, g: 1 }, { a: 7.1, b: 7.8, g: 1 }] },
    } }],
  };
}
const current = async (request: APIRequestContext) => (await (await request.get('/api/project')).json()).project;

async function mockWorkflow(page: Page, request: APIRequestContext) {
  await request.put('/api/project?by=page', { data: structuredClone(fixture) });
  const state = {
    posts: [] as { query: URLSearchParams; project: typeof fixture }[], polls: 0, cancellations: 0,
    started: false, complete: false, runId: 'owned-pass-run', returnedRunId: 'owned-pass-run', returnedKey: audioKey,
    result: wordResult() as Record<string, unknown>,
    progress: { stage: 'recover', done: 2, total: 2, pass: 1, passTotal: 3, track: 'orig', attempted: 2, resolved: 1, unresolved: 1 },
  };
  await page.addInitScript(() => { localStorage.setItem('helpSeen', '1'); localStorage.setItem('sylMem', '0'); localStorage.setItem('dockH', '340'); });
  await page.route(/\/api\/align\/setup(?:\?.*)?$/, route => route.fulfill({ json: { running: false, installed: true, external: true, backend: 'cpu', error: '' } }));
  await page.route('**/api/align/gpu', route => route.fulfill({ json: { names: [], backend: 'cpu', why: 'Test stub' } }));
  await page.route(/\/api\/align(?:\?.*)?$/, route => {
    const method = route.request().method();
    if (method === 'POST') {
      state.posts.push({ query: new URL(route.request().url()).searchParams, project: route.request().postDataJSON() });
      state.started = true;
      return route.fulfill({ json: { ok: true, runId: state.runId } });
    }
    if (method === 'DELETE') { state.cancellations++; state.complete = true; return route.fulfill({ json: { ok: true } }); }
    if (!state.started) return route.fulfill({ json: { available: true, running: false, audioKey, vocals: true } });
    state.polls++;
    return route.fulfill({ json: {
      available: true, running: !state.complete, runId: state.returnedRunId, audioKey: state.returnedKey, vocals: true,
      plan: state.posts.at(-1)?.query.get('operation') === 'backing' ? ['demucs', 'karaoke', 'backing'] : ['locate', 'align', 'recover'],
      ...state.progress, result: state.complete ? state.result : null,
    } });
  });
  await page.route('**/api/align/audio?*', route => {
    const body = route.request().postDataBuffer()!;
    return route.fulfill({ json: { ok: true, audioKey: createHash('sha256').update(body).digest('hex'), vocals: true } });
  });
  await page.route('**/api/align/vocals*', route => route.fulfill({ contentType: 'audio/wav', body: original }));
  // No alignment endpoint may fall through and accidentally start a real model.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/');
  await page.locator('#fileAudio').setInputFiles({ name: 'source.wav', mimeType: 'audio/wav', buffer: original });
  await page.locator('#nav-sync').click(); await page.locator('#btnEditorCommands').click();
  return state;
}

async function openSettings(page: Page) {
  await page.locator('#btnAlignPanel').click(); await expect(page.locator('#alignPanel')).toBeVisible(); await page.locator('#alignTab-run').click();
}
async function closeSettings(page: Page) {
  await page.locator('#alignPanel').getByTitle('Закрыть (установка продолжится)', { exact: true }).click();
  await expect(page.locator('#alignPanel')).toBeHidden();
}
async function discover(page: Page) {
  await openSettings(page);
  await page.getByRole('button', { name: 'Найти новые бэки' }).click();
}
async function settle(page: Page) {
  await expect(page.locator('#alignCard')).toBeHidden();
  await expect(page.locator('#btnAutoAlign')).toBeEnabled();
}

test('selected passes reach the API and actual orig/bgo pass counts stay visible without regressing progress', async ({ page, request }) => {
  const state = await mockWorkflow(page, request);
  await openSettings(page);
  await expect(page.locator('#alignPasses button[aria-pressed="true"]')).toHaveText('1');
  await page.locator('#alignPasses button').nth(2).click();
  await page.locator('#alignLocateLines').uncheck();
  await expect(page.locator('#alignPassesHint')).toContainText('близкие результаты усредняются');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('alignConfig')!).options.passes)).toBe(3);
  await closeSettings(page); await page.locator('#btnAutoAlign').click();
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0].query.get('operation')).toBe('words');
  expect(state.posts[0].query.get('passes')).toBe('3');
  expect(state.posts[0].query.get('locateLines')).toBe('0');
  expect(state.posts[0].query.get('detectBack')).toBe('0');
  expect(state.posts[0].query.get('layers')).toBe('both');
  const card = page.locator('#alignCard');
  await expect(card).toContainText('Основной текст'); await expect(card).toContainText('проход 1 из 3');
  await expect(card).toContainText('проверены окна: 2 из 2'); await expect(card).toContainText('строк с вариантами: 1');
  await expect(card).toContainText('без варианта: 1');
  const percent = Number(await card.getByRole('progressbar').getAttribute('aria-valuenow'));
  state.progress = { stage: 'recover', done: 0, total: 2, pass: 2, passTotal: 3, track: 'bgo', attempted: 4, resolved: 1, unresolved: 2 };
  await expect(card).toContainText('Бэки'); await expect(card).toContainText('проход 2 из 3');
  await expect(card).toContainText('проверены окна: 0 из 2'); await expect(card).toContainText('проверок всего: 4');
  expect(Number(await card.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(percent);
  state.complete = true;
  await expect(page.locator('#alignmentReview')).toBeVisible(); await settle(page);
  await expect(page.locator('#backingReview')).toBeHidden();
  expect((await current(request)).lines).toEqual(fixture.lines);
  await page.locator('#alignmentReview').getByRole('button', { name: 'Оставить прежние', exact: true }).click();
  expect((await current(request)).lines).toEqual(fixture.lines);
});

test('an existing bgo proposal is reviewed, applied and undone independently of original text and timing', async ({ page, request }) => {
  const state = await mockWorkflow(page, request); state.complete = true;
  await openSettings(page);
  await page.getByRole('button', { name: 'Уточнить тайминги бэков' }).click();
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0].query.get('operation')).toBe('words');
  expect(state.posts[0].query.get('detectBack')).toBe('0');
  expect(state.posts[0].query.get('layers')).toBe('bgo');
  expect(state.posts[0].project.lines[0].approved?.orig).toBe(true);
  const review = page.locator('#alignmentReview');
  await expect(review).toBeVisible(); await settle(page);
  await expect(review.getByRole('button', { name: /Проверить спорные/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('dialog')).toBeHidden();
  await review.getByRole('button', { name: /Проверить спорные/ }).click();
  const proposal = review.locator('li[data-layer="bgo"]').filter({ hasText: 'known echo' });
  await expect(proposal).toHaveCount(1);
  expect((await current(request)).lines).toEqual(fixture.lines);
  await proposal.getByRole('button', { name: 'Применить', exact: true }).click();
  const expected = structuredClone(fixture.lines) as any[];
  expected[0].sync.bgo = wordResult().alignmentCandidates[0].line.sync.bgo;
  await expect.poll(async () => (await current(request)).lines).toEqual(expected);
  await expect(page.locator('#backingReview')).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await current(request)).lines).toEqual(fixture.lines);
});

test('new backing discovery requires explicit selection; cancel, deduplication, source order and undo are preserved', async ({ page, request }) => {
  const state = await mockWorkflow(page, request);
  state.result = { ...structuredClone(fixture), backingCandidates: structuredClone(discoveries) }; state.complete = true;
  await openSettings(page); await page.locator('#alignPasses button').nth(1).click(); await closeSettings(page);
  await discover(page);
  const review = page.locator('#backingReview');
  await expect(review).toBeVisible(); await settle(page);
  expect(state.posts[0].query.get('operation')).toBe('backing');
  expect(state.posts[0].query.get('detectBack')).toBe('1');
  expect(state.posts[0].query.get('passes')).toBe('2');
  await expect(review.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(page.locator('#btnBackingApply')).toBeDisabled();
  expect((await current(request)).lines).toEqual(fixture.lines);
  await page.locator('#btnBackingCancel').click(); await expect(review).toBeHidden();
  expect((await current(request)).lines).toEqual(fixture.lines);
  await discover(page); await expect(review).toBeVisible(); await settle(page);
  const choices = review.getByRole('checkbox'); await expect(choices).toHaveCount(4);
  await choices.nth(0).check(); await choices.nth(1).check(); await choices.nth(2).check();
  await page.locator('#btnBackingApply').click();
  await expect(review).toBeHidden();
  await expect.poll(async () => (await current(request)).lines).toEqual([...fixture.lines, fresh]);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await current(request)).lines).toEqual(fixture.lines);
});

for (const stale of ['runId', 'audioKey'] as const) {
  test(`a completed backing result with a stale ${stale} cannot open review or alter the project`, async ({ page, request }) => {
    const state = await mockWorkflow(page, request);
    state.result = { ...structuredClone(fixture), backingCandidates: [fresh] };
    await discover(page); await expect.poll(() => state.posts.length).toBe(1);
    if (stale === 'runId') state.returnedRunId = 'another-run'; else state.returnedKey = '0'.repeat(64);
    state.complete = true;
    await settle(page);
    await expect(page.locator('#dockMsg')).toContainText(stale === 'runId' ? 'Чужие данные не применены' : 'результат не применён');
    await expect(page.locator('#backingReview')).toBeHidden(); await expect(page.locator('#alignmentReview')).toBeHidden();
    expect((await current(request)).lines).toEqual(fixture.lines);
  });
}

test('replacing the original while backing discovery is running discards its late result', async ({ page, request }) => {
  const state = await mockWorkflow(page, request);
  state.result = { ...structuredClone(fixture), backingCandidates: [fresh] };
  await discover(page); await expect.poll(() => state.polls).toBeGreaterThan(0);
  await page.locator('#fileAudio').setInputFiles({ name: 'replacement.wav', mimeType: 'audio/wav', buffer: wav(123) });
  state.complete = true;
  await settle(page);
  await expect(page.locator('#backingReview')).toBeHidden(); await expect(page.locator('#alignmentReview')).toBeHidden();
  expect((await current(request)).lines).toEqual(fixture.lines);
});

test('a reviewed backing selection becomes unavailable when the original audio changes', async ({ page, request }) => {
  const state = await mockWorkflow(page, request);
  state.result = { ...structuredClone(fixture), backingCandidates: [fresh] }; state.complete = true;
  await discover(page);
  const review = page.locator('#backingReview');
  await expect(review).toBeVisible(); await settle(page);
  await review.getByRole('checkbox').check(); await expect(page.locator('#btnBackingApply')).toBeEnabled();
  await page.locator('#fileAudio').setInputFiles({ name: 'replacement.wav', mimeType: 'audio/wav', buffer: wav(321) });
  await expect(page.locator('#btnBackingApply')).toBeDisabled();
  await expect(review.getByRole('alert')).toContainText('изменились');
  expect((await current(request)).lines).toEqual(fixture.lines);
});

test('backing discovery started from Export keeps accessible progress across pages and can be cancelled there', async ({ page, request }) => {
  const state = await mockWorkflow(page, request);
  state.result = { ...structuredClone(fixture), backingCandidates: [fresh] };
  state.progress = { stage: 'backing', done: 1, total: 4, pass: 2, passTotal: 3, track: 'bgo', attempted: 5, resolved: 1, unresolved: 3 };
  await page.locator('#nav-export').click();
  await page.locator('#btnStudioModels').click(); await page.locator('#alignTab-run').click();
  await page.locator('#alignPasses button').nth(2).click();
  await page.getByRole('button', { name: 'Найти новые бэки' }).click();
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0].query.get('operation')).toBe('backing');
  const card = page.locator('#audioAlignCard');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Поиск новых бэков');
  await expect(card).toContainText('Бэки'); await expect(card).toContainText('проход 2 из 3');
  await expect(card).toContainText('обработано: 1 из 4');
  await expect(card.getByRole('progressbar', { name: 'Общий ход по этапам (приблизительно)', exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Отменить', exact: true })).toBeEnabled();
  await page.locator('#nav-sync').click();
  await expect(card).toBeHidden(); await expect(page.locator('#alignCard')).toBeVisible();
  await expect(page.locator('#alignCard')).toContainText('проход 2 из 3');
  await page.locator('#nav-export').click();
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect.poll(() => state.cancellations).toBeGreaterThan(0);
  await expect(card).toBeHidden();
  await expect(page.locator('#backingReview')).toBeHidden(); await expect(page.locator('#alignmentReview')).toBeHidden();
  expect((await current(request)).lines).toEqual(fixture.lines);
});
