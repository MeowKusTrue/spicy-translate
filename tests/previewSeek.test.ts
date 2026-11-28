import { beforeEach, afterEach, expect, it, vi } from 'vitest';

vi.mock('../src/previewEdit.ts', () => ({ PREVIEW_EDIT: { active: false }, editPreview: vi.fn() }));
vi.mock('../src/previewActions.ts', () => ({ choosePreviewWord: vi.fn() }));

// A small deterministic DOM lets visibility and frame order be controlled without a browser timer.
class Style {
  values = new Map<string, string>(); transform = ''; transition = '';
  setProperty(key: string, value: string) { this.values.set(key, value); }
  getPropertyValue(key: string) { return this.values.get(key) || ''; }
}
class Node extends EventTarget {
  children: Node[] = []; parentElement: Node | null = null; style = new Style(); dataset: Record<string, string> = {};
  className = ''; textContent = ''; clientHeight = 400; offsetHeight = 100; currentTime = 0; paused = true; playbackRate = 1;
  private ident = '';
  tagName: string;
  constructor(tagName = 'DIV') { super(); this.tagName = tagName; }
  set id(value: string) { this.ident = value; ids.set(value, this); }
  get id() { return this.ident; }
  get offsetTop() { return this.parentElement ? this.parentElement.children.indexOf(this) * 100 : 0; }
  set innerHTML(_value: string) { this.children = []; }
  get classList() { return { contains: (s: string) => this.className.split(' ').includes(s), toggle: vi.fn(), add: vi.fn(), remove: vi.fn() }; }
  appendChild(node: Node) { node.parentElement = this; this.children.push(node); return node; }
  replaceChildren(...nodes: Node[]) { this.children = []; nodes.forEach(n => this.appendChild(n)); }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { top: this.offsetTop, bottom: this.offsetTop + this.offsetHeight, height: this.offsetHeight, width: 800 }; }
  scrollIntoView() {}
  pause() { this.paused = true; }
  play() { this.paused = false; return Promise.resolve(); }
}
let ids: Map<string, Node>, inner: Node, host: Node, time: number;
let observer: (entries: { target: Node; isIntersecting: boolean }[]) => void;
let preview: typeof import('../src/preview.ts'), playback: typeof import('../src/audio.ts'), state: typeof import('../src/state.ts');
const word = (row: number) => ids.get('pl' + row)!.children[0];
const visibility = (row: number, isIntersecting: boolean) => observer([{ target: ids.get('pl' + row)!, isIntersecting }]);
function frame(t: number) { time += 16; preview.previewFrame(t); }

beforeEach(async () => {
  vi.resetModules(); ids = new Map(); time = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => time);
  host = new Node(); inner = host.appendChild(new Node()); inner.id = 'lyrIn';
  vi.stubGlobal('document', { createElement: (name: string) => new Node(name.toUpperCase()), createTextNode: (text: string) => Object.assign(new Node('#text'), { textContent: text }), getElementById: (id: string) => ids.get(id) || null, querySelectorAll: () => [] });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof observer) { observer = callback; }
    observe() {} disconnect() {} unobserve() {}
  });
  state = await import('../src/state.ts');
  state.S.lines = Array.from({ length: 20 }, (_, i) => ({ t: i * 10, end: i * 10 + 10, text: 'one two', tr: '', sync: { orig: [{ a: i * 10, b: i * 10 + .4 }, { a: i * 10 + 5, b: i * 10 + 5.4 }] } }));
  state.S.meta.mode = 'original'; state.S.layer = 'orig'; state.S.playing = true; state.S.fx = true; state.S.voff = 0;
  preview = await import('../src/preview.ts'); playback = await import('../src/audio.ts');
  preview.buildPreview(); visibility(0, true);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('drops manual scroll immediately when an explicit seek keeps the same active row', () => {
  frame(.2);
  const centered = inner.style.transform;
  host.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 500 }));
  expect(inner.style.transform).not.toBe(centered);
  playback.seekTo(5.2); frame(5.2);
  expect(inner.style.transform).toBe(centered);
});

it('a hidden previously-active word is at its current rest state on its first visible frame after a backward seek', () => {
  frame(10.2); visibility(1, true); frame(10.22);
  const active = Number(word(1).style.getPropertyValue('scale'));
  expect(active).toBeGreaterThan(.95);
  visibility(1, false);
  playback.seekTo(.2); frame(.2);
  // Scroll or layout brings this future row back: no new media seek happens here.
  visibility(1, true); frame(.216);
  expect(Number(word(1).style.getPropertyValue('scale'))).toBeCloseTo(.95, 3);
  expect(word(1).style.getPropertyValue('--gp')).toBe('-20.0%');
});

it('a hidden not-yet-sung word is fully settled on its first visible frame after a forward seek', () => {
  frame(.2); visibility(1, true); frame(.216);
  expect(Number(word(1).style.getPropertyValue('scale'))).toBeCloseTo(.95, 3);
  visibility(1, false);
  playback.seekTo(80.2); frame(80.2);
  visibility(1, true); frame(80.216);
  expect(Number(word(1).style.getPropertyValue('scale'))).toBeCloseTo(1, 3);
  expect(word(1).style.getPropertyValue('--gp')).toBe('100.0%');
});

it('a native media seek within one frame interval cancels manual scroll without requiring a row change', () => {
  state.S.hasAudio = true; playback.audio.currentTime = .2; frame(.2);
  const centered = inner.style.transform;
  host.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 300 }));
  playback.audio.currentTime = .25;
  playback.audio.dispatchEvent(new Event('seeking')); playback.audio.dispatchEvent(new Event('seeked'));
  frame(.25);
  expect(inner.style.transform).toBe(centered);
});

it('a kept-position rebuild recalculates center after the viewport height changes at the same timestamp', () => {
  frame(.2); expect(inner.style.transform).toBe('translateY(150px)');
  host.clientHeight = 600;
  preview.buildPreview(true); frame(.216);
  expect(inner.style.transform).toBe('translateY(250px)');
});

it('rebuilding for a new project discards the previous project manual scroll hold', () => {
  frame(.2);
  host.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 500 }));
  state.S.lines = structuredClone(state.S.lines.slice(0, 2));
  preview.buildPreview(); frame(.216);
  expect(inner.style.transform).toBe('translateY(150px)');
});

it('a seek deferred during preview editing repaints hidden words and focus when editing closes', async () => {
  frame(.2); const { PREVIEW_EDIT } = await import('../src/previewEdit.ts');
  PREVIEW_EDIT.active = true;
  playback.seekTo(80.2); frame(80.2);
  expect(ids.get('pl0')!.className).toMatch(/\bact\b/);
  PREVIEW_EDIT.active = false; frame(80.216);
  expect(ids.get('pl8')!.className).toMatch(/\bact\b/);
  expect(word(0).style.getPropertyValue('--gp')).toBe('100.0%');
  const target=ids.get('pl8')!;
  expect(inner.style.transform).toBe(`translateY(${host.clientHeight/2-target.offsetTop-target.offsetHeight/2}px)`);
});

it('hidden long-word letters lose old emphasis when a backward seek makes them upcoming again', () => {
  state.S.lines[1] = { t: 10, end: 20, text: 'melody', tr: '', sync: { orig: [{ a: 10, b: 12 }] } };
  preview.buildPreview(); visibility(1, true); frame(10.7);
  const letters = word(1).children;
  expect(letters.some(l => Number(l.style.getPropertyValue('scale')) > 1)).toBe(true);
  visibility(1, false); playback.seekTo(.2); frame(.2);
  visibility(1, true); frame(.216);
  for (const letter of letters) {
    expect(Number(letter.style.getPropertyValue('scale'))).toBeCloseTo(.95, 3);
    expect(letter.style.getPropertyValue('--gp')).toBe('-20.0%');
  }
});

it('interlude dots return to their pre-song pose after being hidden during a backward seek', () => {
  state.S.lines = [state.S.lines[1]]; preview.buildPreview();
  const dots = inner.children.find(n => n.className.includes('dots'))!;
  observer([{ target: dots, isIntersecting: true }]); frame(5);
  const dot = dots.children[0].children[0];
  expect(Number(dot.style.getPropertyValue('scale'))).toBeGreaterThan(.75);
  observer([{ target: dots, isIntersecting: false }]);
  playback.seekTo(12); frame(12); playback.seekTo(0); frame(0);
  observer([{ target: dots, isIntersecting: true }]); frame(.016);
  expect(Number(dot.style.getPropertyValue('scale'))).toBeCloseTo(.75, 2);
});

it('dragging a vocal edge preserves root rows and existing dots while updating their timing', () => {
  frame(.2);
  const roots = [...inner.children], untouched = word(1);
  const dots = roots.find(n => n.className.includes('dots'))!;
  // First vocal ends at 5.4, followed by a real interlude to the next vocal at 10.
  for (let i = 1; i <= 16; i++) {
    state.S.lines[0].sync!.orig![1].b = 5.4 + i / 100;
    preview.refreshPreviewLine(0); frame(5.5);
    expect(inner.children.every((node, k) => node === roots[k])).toBe(true);
    expect(word(1)).toBe(untouched);
  }
  expect(ids.get('pl0')!.className).toMatch(/\bact\b/); // new end 5.56
  expect(dots.className).not.toMatch(/\bact\b/);
  frame(5.6);
  expect(ids.get('pl0')!.className).toMatch(/\bsung\b/);
  expect(dots.className).toMatch(/\bact\b/);
  // The reused dots' click target must also follow their updated start.
  (dots as unknown as HTMLElement).onclick!(new Event('click') as PointerEvent);
  expect(state.S.vt).toBeCloseTo(5.56);
});

it('rebuilds gap layout when an edge drag removes a real interlude', () => {
  frame(.2);
  const roots = [...inner.children];
  state.S.lines[0].sync!.orig![1].b = 8; // silence to 10 is now shorter than 3 seconds
  preview.refreshPreviewLine(0); frame(8.5);
  expect(inner.children[0]).not.toBe(roots[0]);
  expect(inner.children[1].id).toBe('pl1'); // the old interlude before row 1 is gone
});

it('keeps direct unit children while giving joined syllables their Spring growth anchors', () => {
  state.S.lines = [{ t:0,end:2,text:'ти|хо|е море',tr:'',sync:{orig:[{a:0,b:.3},{a:.3,b:.6},{a:.6,b:.9},{a:1,b:1.5}]}}];
  preview.buildPreview(); frame(.2);
  const units = ids.get('pl0')!.children.filter(n => n.classList.contains('w'));
  expect(units).toHaveLength(4);
  expect(units.map(n => n.style.getPropertyValue('transform-origin'))).toEqual(['100% 50%','50% 50%','0% 50%','50% 50%']);
  expect(units.map(n => n.dataset.unitIndex)).toEqual(['0','1','2','3']);
});

it('animates a valid computed fallback even when its provenance remains real false', () => {
  state.S.lines = [{t:0,end:2,text:'echo',tr:''}];
  preview.buildPreview(); frame(.35);
  const node = word(0);
  expect(node.children).toHaveLength(4);
  expect(node.dataset.untimed).toBeUndefined();
  expect(node.dataset.estimated).toBe('true');
  expect(node.children.some(n => parseFloat(n.style.getPropertyValue('--gp')) > -20)).toBe(true);
});

it('finishes the Spring letter presentation before source end without rewriting stored sync', () => {
  state.S.lines = [{t:1,end:4,text:'echo',tr:'',sync:{orig:[{a:1,b:4}]}}];
  preview.buildPreview(); frame(3.8);
  for (const letter of word(0).children) expect(letter.style.getPropertyValue('--gp')).toBe('100.0%');
  expect(state.S.lines[0].sync!.orig).toEqual([{a:1,b:4}]);
});

it('disabling effects keeps the Spring letter fill clock and removes scale, lift and glow', () => {
  state.S.lines = [{t:1,end:3,text:'echo',tr:'',sync:{orig:[{a:1,b:3}]}}];
  preview.buildPreview(); frame(1.109375); // first letter is a quarter through [1,1.4375]
  const letter = word(0).children[0];
  expect(letter.style.getPropertyValue('--gp')).toBe('-2.4%');
  state.S.fx = false; frame(1.109375);
  expect(letter.style.getPropertyValue('--gp')).toBe('-2.4%');
  expect(letter.style.getPropertyValue('scale')).toBe('1.0000');
  expect(letter.style.getPropertyValue('transform')).toContain('0.00000');
  expect(letter.style.getPropertyValue('--go')).toBe('0.0000');
});
