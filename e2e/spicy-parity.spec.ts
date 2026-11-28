import { expect, test, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

// Independent Spring reference: Spikerko/spicy-lyrics commit 1c02f47cd64ed8c34bb76dd8ff00755db9d1d66f.
// Mixed.css:308-345 supplies the origins below; LyricsAnimator.ts:46-69 supplies the curves.
// No application motion/geometry helpers are imported. This checks paused target poses,
// not spring integration during playback, typography, glow, scrolling, or Bloom.
const upstreamCSS = `
  .line { display:block; text-align:left; width:640px; margin:0; padding:0; border:0; font:700 40px/1.1818181818 Arial;
    letter-spacing:0; white-space:nowrap; }
  .line .word { display:inline-block; transform-origin:center center; }
  .line .word.PartOfWord { transform-origin:right center; }
  .line .word.PartOfWord + .word.PartOfWord { transform-origin:center center; }
  .line .word.PartOfWord + .word { transform-origin:left center; }
`;
const fixtures = [
  { name: 'two joined syllables', parts: ['wi', 'de'] },
  { name: 'three joined syllables', parts: ['mi', 'ni', 'mum'] },
];
// Natural cubic spline through Y=(0,.01),(.9,-1/60),(1,0), evaluated independently at .7.
const poses = { before: { scale: .95, y: .4 }, active: { scale: 1.0505, y: -1.4067489711934156 }, after: { scale: 1, y: 0 } };
const tolerance = .08; // CSS px; includes production's four-decimal scale / five-decimal lift writes.

async function seek(page: Page, time: number) {
  await page.locator('#seek').evaluate((element, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, String(value));
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }, time);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

for (const fixture of fixtures) {
  test(`Spring reference geometry: ${fixture.name}`, async ({ page, request }, info) => {
    const lines = [{ t: 10, end: 10 + fixture.parts.length * .5, text: fixture.parts.join('|'), tr: '',
      sync: { orig: fixture.parts.map((_, i) => ({ a: 10 + i * .5, b: 10 + (i + 1) * .5 })) } }];
    await request.put('/api/project?by=page', { data: { v: 1,
      meta: { title: 'Independent Spring geometry', artist: 'Sandbox', lang: 'en', mode: 'original', md: [] }, lines } });
    await page.addInitScript(() => {
      for (const [key, value] of Object.entries({ workspaceLayout: 'classic', helpSeen: '1', sylMem: '0', fx: '1', voff: '0', blur: '0' })) localStorage.setItem(key, value);
    });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    await expect(page.locator('#pl0 > .w')).toHaveCount(fixture.parts.length);
    await page.addStyleTag({ content: `
      #lyrIn { --ls:40px; }
      #pl0 { display:block!important; text-align:left!important; width:640px!important; margin:0!important; padding:0!important; border:0!important;
        font:700 40px/1.1818181818 Arial!important; letter-spacing:0!important; white-space:nowrap!important;
        --motion-size:40px; transition:none!important; }
    ` });
    await page.evaluate(({ parts, css }) => {
      const host = document.createElement('div'); host.id = 'upstream-spring-reference';
      host.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none';
      const root = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style'); style.textContent = css; root.appendChild(style);
      const row = document.createElement('div'); row.className = 'line';
      parts.forEach((text, i) => {
        const word = document.createElement('span'); word.textContent = text;
        word.className = 'word' + (i < parts.length - 1 ? ' PartOfWord' : ''); row.appendChild(word);
      });
      root.appendChild(row); document.body.appendChild(host);
    }, { parts: fixture.parts, css: upstreamCSS });
    await page.evaluate(() => document.fonts.ready.then(() => {}));

    const samples: unknown[] = [];
    const phases = [-1, ...fixture.parts.map((_, i) => i), fixture.parts.length];
    for (const phase of phases) {
      const time = phase < 0 ? 9.9 : phase === fixture.parts.length ? lines[0].end + .1 : 10 + phase * .5 + .35;
      const expected = fixture.parts.map((_, i) => phase < 0 || i > phase ? poses.before : i === phase ? poses.active : poses.after);
      await seek(page, time);
      const measured = await page.evaluate(({ expected }) => {
        const actualRow = document.getElementById('pl0')!;
        const reference = document.getElementById('upstream-spring-reference')!.shadowRoot!;
        const referenceRow = reference.querySelector('.line')!;
        reference.querySelectorAll<HTMLElement>('.word').forEach((word, i) => {
          word.style.scale = String(expected[i].scale);
          word.style.transform = `translate3d(0,${expected[i].y}px,0)`;
        });
        const measure = (row: Element, selector: string) => {
          const parent = row.getBoundingClientRect();
          return [...row.querySelectorAll<HTMLElement>(selector)].map(word => {
            const box = word.getBoundingClientRect(), css = getComputedStyle(word);
            const range = document.createRange(); range.selectNodeContents(word);
            const glyph = range.getBoundingClientRect();
            return { text: word.textContent, origin: css.transformOrigin.split(' ').map(Number.parseFloat),
              box: [box.x - parent.x, box.y - parent.y, box.width, box.height],
              glyph: [glyph.x - parent.x, glyph.y - parent.y, glyph.width, glyph.height] };
          });
        };
        return { actual: measure(actualRow, ':scope > .w'), reference: measure(referenceRow, '.word') };
      }, { expected });
      samples.push({ time, expected, ...measured });
      for (let i = 0; i < fixture.parts.length; i++) {
        const actual = measured.actual[i], reference = measured.reference[i];
        expect.soft(actual.text, `t=${time}, syllable ${i}: text`).toBe(fixture.parts[i]);
        for (const property of ['origin', 'box', 'glyph'] as const) {
          actual[property].forEach((value, axis) => {
            expect.soft(Math.abs(value - reference[property][axis]), `t=${time}, syllable ${i}, ${property}[${axis}]`).toBeLessThanOrEqual(tolerance);
          });
        }
      }
    }
    const measurements = info.outputPath('spring-reference-measurements.json');
    await writeFile(measurements, JSON.stringify(samples, null, 2));
    await info.attach('spring-reference-measurements.json', { path: measurements, contentType: 'application/json' });
  });
}
