import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page, request }) => {
  await request.put('/api/project?by=page', { data: {
    v: 1, meta: { title: 'Continuous center follow', artist: 'Test', mode: 'original', lang: 'en', md: [] },
    lines: Array.from({ length: 24 }, (_, i) => ({ t: i * 5, end: i * 5 + 4, text: 'steady moving timeline', tr: '', sync: { orig: [{ a: i*5, b: i*5+1 }, { a: i*5+1, b: i*5+2 }, { a: i*5+2, b: i*5+4 }] } })),
  } });
  await page.addInitScript(() => {
    localStorage.setItem('helpSeen', '1'); localStorage.setItem('dockH', '340');
    const original = CanvasRenderingContext2D.prototype.fillRect;
    (window as any).__cursorFrames = [];
    CanvasRenderingContext2D.prototype.fillRect = function(x, y, w, h) {
      if (this.canvas.id === 'wave' && w === 1.5 && h === this.canvas.clientHeight) (window as any).__cursorFrames.push({ x, width: this.canvas.clientWidth });
      return original.call(this,x,y,w,h);
    };
  });
  await page.setViewportSize({ width: 1600, height: 1000 }); await page.goto('/'); await page.locator('#nav-sync').click();
});
async function seek(page: Page, t: number) {
  await page.locator('#seek').fill(String(t));
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

test('the interior cursor stays centered while the timeline advances on every display frame', async ({ page }, info) => {
  await seek(page,30); await page.locator('#btnPlay').click();
  const frames = await page.evaluate(() => new Promise<{ x:number; width:number }[]>(resolve => {
    (window as any).__cursorFrames = []; let remaining=45;
    const next = () => { if (--remaining) requestAnimationFrame(next); else resolve((window as any).__cursorFrames); }; requestAnimationFrame(next);
  }));
  await page.locator('#btnPlay').click();
  await info.attach('center-follow-frames.json',{body:JSON.stringify(frames),contentType:'application/json'});
  expect(frames.length).toBeGreaterThanOrEqual(40);
  for (const frame of frames) expect(Math.abs(frame.x-frame.width/2)).toBeLessThan(1);
});

test('manual navigation disables follow and re-enabling it centers immediately; the song edges stay bounded', async ({ page }) => {
  await seek(page,30);
  await page.locator('#timelinePan').fill('5'); await expect(page.locator('#timelineFollow')).toHaveAttribute('aria-pressed','false');
  await seek(page,50); await expect(page.locator('#timelinePan')).toHaveValue('5');
  await page.locator('#timelineFollow').click();
  await expect.poll(() => page.evaluate(() => {
    const frames=(window as any).__cursorFrames as {x:number;width:number}[]; const last=frames.at(-1)!;return Math.abs(last.x-last.width/2);
  })).toBeLessThan(1);
  await seek(page,0); await expect(page.locator('#timelinePan')).toHaveValue('0');
  await page.locator('#seek').press('End');
  await expect.poll(() => page.locator('#timelinePan').evaluate(el=> Math.abs(Number((el as HTMLInputElement).value)-Number((el as HTMLInputElement).max)))).toBeLessThan(.02);
});
