import { expect, test, type Page } from '@playwright/test';

const seek = async (page: Page, t: number) => page.locator('#seek').evaluate((el, t) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(t));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, t);

test.beforeEach(async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: { v: 1,
    meta: { title: 'Backing clock', artist: 'Test', lang: 'en', mode: 'original', md: [] },
    lines: [
      { t: 1, end: 12, text: 'a long lead phrase', tr: '', bg: { text: 'echo', tr: '' },
        sync: { orig: [{a:1,b:2,g:1,c:.91},{a:2,b:3,g:1},{a:3,b:4},{a:4,b:5}], bgo: [{ a: 7, b: 7.8, g: 1 }] } },
      { t: 13, end: 18, text: 'untimed lead', tr: '', agent: 'v2', bg: { text: 'untimed echo', tr: '' } },
      { t: 20, end: 30, text: 'end', tr: '', bg: { text: 'hold', tr: '' }, sync: { bgo: [{ a: 22, b: 27 }] } },
      { t: 35, end: 36, text: 'outro', tr: '' },
    ] } });
  await page.addInitScript(() => { localStorage.setItem('helpSeen', '1'); localStorage.setItem('sylMem', '0'); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/'); await page.locator('#nav-sync').click();
});

test('stored unreviewed model timings animate lead and backing without changing their spans', async ({ page, request }) => {
  await seek(page, 1.4);
  const lead = page.locator('#pl0>.w').first();
  await expect(lead).not.toHaveAttribute('data-estimated', 'true');
  // Spring presents a 1-second held syllable over 750 ms and eases its active letter.
  const springFill = -20 + 60 * (1 - Math.cos(Math.PI * .4 / .75));
  await expect.poll(() => lead.locator('.lt').evaluate(e => parseFloat(e.style.getPropertyValue('--gp')))).toBeCloseTo(springFill, 0);
  await seek(page, 7.4);
  const backing = page.locator('#pl0>.bg');
  await expect(backing).toHaveAttribute('data-state', 'act');
  await expect.poll(() => backing.locator('.w').evaluate(e => parseFloat(e.style.getPropertyValue('--gp')))).toBeCloseTo(40, 0);
  const line = (await (await request.get('/api/project')).json()).project.lines[0];
  expect(line.sync.orig.slice(0, 2)).toEqual([{a:1,b:2,g:1,c:.91},{a:2,b:3,g:1}]);
  expect(line.sync.bgo).toEqual([{a:7,b:7.8,g:1}]);
});

test('compact backing uses its own active window and exact word sweep', async ({ page }) => {
  const bg = page.locator('#pl0>.bg'), word = bg.locator('.w');
  await seek(page, 4);
  await expect(bg).toHaveAttribute('data-state', 'ns');
  const width = await bg.evaluate(e => ({ own: e.getBoundingClientRect().width, row: e.parentElement!.getBoundingClientRect().width }));
  expect(width.own).toBeLessThan(width.row / 2);
  await seek(page, 7.4); await expect(bg).toHaveAttribute('data-state', 'act');
  await expect.poll(() => word.evaluate(e => parseFloat(e.style.getPropertyValue('--gp')))).toBeCloseTo(40, 0);
  await seek(page, 8); await expect(bg).toHaveAttribute('data-state', 'sung');
  await expect(page.locator('#pl0')).toHaveClass(/sung/); // all supplied lead/backing spans ended by 7.8 s
  await expect(page.locator('.pl.dots.act')).toHaveCount(1); // real silence begins at 7.8, not the stale row end at 12
  await expect(word).toHaveCSS('background-image', 'none');
  await seek(page, 6); await expect(bg).toHaveAttribute('data-state', 'ns');
  await expect(word).toHaveCSS('background-image', 'none');
});

test('untimed backing animates as a draft and stays compact with opposite alignment', async ({ page }) => {
  await seek(page, 15);
  const bg = page.locator('#pl1>.bg');
  await expect(bg.locator('.w')).toHaveCount(2);
  for (const word of await bg.locator('.w').all()) {
    await expect(word).toHaveAttribute('data-estimated', 'true');
    const glyph = await word.evaluate(el => {
      const node = el.querySelector<HTMLElement>('.lt') || el as HTMLElement;
      return { gradient: getComputedStyle(node).backgroundImage, fill: parseFloat(node.style.getPropertyValue('--gp')) };
    });
    expect(glyph.gradient).toContain('linear-gradient');
    expect(Number.isFinite(glyph.fill)).toBe(true);
  }
  const edges = await bg.evaluate(e => ({ own: e.getBoundingClientRect().right, row: e.parentElement!.getBoundingClientRect().right }));
  expect(Math.abs(edges.own - edges.row)).toBeLessThan(1);
});

test('Spring held-letter presentation settles early while backing retains its supplied duration', async ({ page, request }) => {
  await seek(page, 26.5);
  const bg = page.locator('#pl2>.bg');
  await expect(bg).toHaveAttribute('data-state', 'act');
  const last = bg.locator('.lt').last();
  // Original Spring's 250 ms presentation trim leaves the stored vocal envelope untouched.
  await expect.poll(() => last.evaluate(e => parseFloat(e.style.getPropertyValue('--gp')))).toBeGreaterThan(80);
  expect(await last.evaluate(e => parseFloat(e.style.getPropertyValue('--gp')))).toBeLessThan(100);
  await seek(page, 26.8); await expect(bg).toHaveAttribute('data-state', 'act');
  await expect.poll(() => last.evaluate(e => parseFloat(e.style.getPropertyValue('--gp')))).toBe(100);
  await seek(page, 27); await expect(bg).toHaveAttribute('data-state', 'sung');
  expect((await (await request.get('/api/project')).json()).project.lines[2].sync.bgo).toEqual([{ a: 22, b: 27 }]);
});

test('reduced motion keeps readable timing fill with no scale, lift or glow', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seek(page, 7.4);
  const word = page.locator('#pl0>.bg>.w');
  await expect(word).toHaveCSS('scale', '1');
  await expect(word).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  await expect.poll(() => word.evaluate(e => e.style.getPropertyValue('--go'))).toBe('0.0000');
  await expect.poll(() => word.evaluate(e => parseFloat(e.style.getPropertyValue('--gp')))).toBeCloseTo(40, 0);
  await seek(page, 26.8);
  for (const letter of await page.locator('#pl2 .bg .lt').all()) await expect(letter).toHaveCSS('scale', '1');
  await seek(page, 32);
  const dots = page.locator('.pl.dots.act .dot');
  await expect(dots).toHaveCount(3);
  for (const dot of await dots.all()) {
    await expect(dot).toHaveCSS('scale', '1');
    await expect.poll(() => dot.evaluate(e => e.style.getPropertyValue('--go'))).toBe('0.0000');
  }
});

test('crossed row times retain document order and focus the newest chronological vocal without false dots', async ({ page }) => {
  const project = { v: 1,
    meta: { title: 'Crossed clocks', artist: 'Test', lang: 'en', mode: 'original', md: [] },
    lines: [{t:10,end:12,text:'newest overlap',tr:''},{t:1,end:20,text:'long overlap',tr:''},
      {t:25,end:26,text:'late',tr:''},{t:4,end:5,text:'early',tr:''}] };
  // Reload restores the browser's existing project, so an API write alone cannot replace this fixture.
  await page.locator('#nav-export').click();
  await page.locator('#fileProj').setInputFiles({ name: 'crossed.spicy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  await page.locator('#nav-sync').click();
  await expect(page.locator('#ln1 .compact-text').first()).toHaveText('long overlap');
  expect(await page.locator('#lyrIn>.pl:not(.dots)').evaluateAll(es => es.map(e => e.id))).toEqual(['pl0','pl1','pl2','pl3']);
  await expect(page.locator('#lyrIn>.dots')).toHaveCount(1); // only the actual 20–25 s silence
  await seek(page, 11);
  await expect(page.locator('#ln0')).toHaveClass(/\bon\b/);
  await expect(page.locator('#ln1')).toHaveClass(/\bon\b/);
  const scrollError = (id: string) => page.locator('#lyrIn').evaluate((e, id) => {
    const target = document.getElementById(id)!;
    const expected = -(target.offsetTop + target.offsetHeight / 2 - e.parentElement!.clientHeight / 2);
    return Math.abs(new DOMMatrix(getComputedStyle(e).transform).m42 - expected);
  }, id);
  await expect.poll(() => scrollError('pl0')).toBeLessThan(1);
  await seek(page, 27);
  await expect.poll(() => scrollError('pl2')).toBeLessThan(1);
});
