// Live preview that moves like Spicy Lyrics, so a maker sees what listeners will see.
// Reimplemented from how Spicy behaves (its code is AGPL; nothing is copied):
// - Spring renderer scale, lift and glow targets follow media progress;
//   the fill is a soft gradient sweeping left to right;
// - a syllable that lasts ≥ 1 s is drawn letter by letter over Spring's presentation window;
//   and the one being sung follows the Spring renderer's emphasis targets;
// - a gap of ≥ 3 s between lines shows three breathing dots;
// - lines not being sung are dimmed and blurred by their distance from the current one.
// Built imperatively into #lyrIn (React owns only the container): per-frame painting must not go through React.
import { karaokeMotion, liveLines, plainW, type Line, type TimedWord } from './core/index.ts';
import { motionCurve as curve, karaokeFill, karaokeLetterMotion, springSyllableOrigin, springEmphasisEnd, springLetterFill, KaraokeSpring as Spring } from './core/karaokeMotion.ts';
import { backingPreview, previewWords, previewEnvelope } from './core/previewTiming.ts';
import { plaqueAt, wordPose } from './core/wordMoves.ts';
import { currentPreviewLine, previewGaps } from './core/live.ts';
import { S, displayLine, layerText, mainLayerFor } from './state.ts';
import { audio, seekTo, subscribeSeek } from './audio.ts';
import { PREVIEW_EDIT, editPreview } from './previewEdit.ts';
import { choosePreviewWord } from './previewActions.ts';
import './previewMotion.css';

export const PV = { lastAct: -2 };
const inner = () => document.getElementById('lyrIn');

/* ---------- motion primitives ---------- */
const C = {
  dScale: curve([[0, 0.75], [0.7, 1.05], [1, 1]]),
  dLift: curve([[0, 0], [0.9, -0.12], [1, 0]]),
  dGlow: curve([[0, 0], [0.6, 1], [1, 1]]),
  dOp: curve([[0, 0.35], [0.6, 1], [1, 1]]),
};
const LETTER_MIN = 1, GAP_DOTS = 3, DOT_PAD = 0.55, DOT_HIDE = 0.5, BLUR = 1.25;

type Springs = { s: Spring; y: Spring; g: Spring; o?: Spring };
const dotSprings = (): Springs => ({ s: new Spring(0.75, 0.7, 0.6), y: new Spring(0, 1.25, 0.4), g: new Spring(0, 1, 0.5), o: new Spring(0.35, 1, 0.5) });
const wordSprings = (): Springs => ({ s: new Spring(.95, .88, .64), y: new Spring(.01, 1.45, .4), g: new Spring(0, 1.18, .56) });
interface Part { el: HTMLElement; a: number; b: number; sp?: Springs; c: Record<string, number> }
interface Word extends Part { letters?: Part[]; dot?: boolean; real?: boolean; animated?: boolean; emphasisEnd?: number }
interface PLine { ref?: Line; el: HTMLElement; a: number; b: number; words: Word[]; i: number; dots?: boolean; gapBefore?: number; st?: string; backing?: { el: HTMLElement; a: number; b: number }; plaque?: HTMLElement }

/** words of the main line + the small line under it (translation in bilingual mode, background vocals otherwise) */
function lineWords(i: number) {
  const l = displayLine(i, S.layer), ml = mainLayerFor(i);
  const wm = previewWords(layerText(l, ml), l.sync && l.sync[ml], l.t, l.end);
  let wb: TimedWord[] | null = null;
  const backing = S.meta.mode !== 'bilingual' ? backingPreview(l, S.meta.mode) : null;
  if (S.meta.mode === 'bilingual') { if (l.tr && l.tr.trim()) wb = previewWords(l.tr.trim(), l.sync && l.sync.tr, l.t, l.end); }
  else wb = backing?.words || null;
  return { wm, wb, backing };
}

/* ---------- building ---------- */
let LINES: PLine[] = [], dirty = false;
const dirtyRows = new Set<number>();
let visibility: IntersectionObserver | null = null;
let layout: ResizeObserver | null = null;
const visible = new Set<Element>();
const entering = new Set<Element>();
let seekPending = true, watchingPlayback = false;
/** A transport discontinuity invalidates motion and user-scroll hold, independently of focus. */
export function resetPreviewMotion() {
  seekPending = true;
  PV.lastAct = -2;
  SCR.manual = 0; SCR.until = 0;
  lastBlur = '';
}
function watchPlayback() {
  if (watchingPlayback) return;
  watchingPlayback = true;
  subscribeSeek(resetPreviewMotion);
  // Direct media seeks and source restoration do not necessarily pass through seekTo().
  audio.addEventListener('seeking', resetPreviewMotion);
  audio.addEventListener('seeked', resetPreviewMotion);
  audio.addEventListener('loadedmetadata', resetPreviewMotion);
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const span = (cls: string, text = '') => { const e = document.createElement('span'); e.className = cls; e.textContent = text; return e; };
function mkWords(host: HTMLElement, arr: TimedWord[], out: Word[]) {
  arr.forEach((w, k) => {
    const txt = plainW(w.word), chars = [...txt], d = w.b - w.a;
    const animated = Number.isFinite(w.a) && Number.isFinite(w.b) && d > 0;
    const rtl = /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(txt);
    let wd: Word;
    if (animated && d >= LETTER_MIN && chars.length && !rtl) {
      const el = span('w lg'), emphasisEnd = springEmphasisEnd(w.a, w.b), step = (emphasisEnd - w.a) / chars.length;
      wd = { el, a: w.a, b: w.b, emphasisEnd, c: {}, letters: chars.map((ch, j) => { const le = span('lt' + (ch.trim() ? '' : ' sp'), ch); el.appendChild(le); return { el: le, a: w.a + j * step, b: w.a + (j + 1) * step, c: {} }; }) };
    } else wd = { el: span('w', txt), a: w.a, b: w.b, c: {} };
    wd.real = w.real;
    wd.animated = animated;
    const before = k > 0 && arr[k - 1].sp === false, after = w.sp === false && k + 1 < arr.length;
    wd.el.style.setProperty('transform-origin', `${springSyllableOrigin(before, after, rtl) * 100}% 50%`);
    wd.el.dataset.unitIndex = String(k);
    wd.el.dataset.join = !before && !after ? 'single' : !before ? 'first' : !after ? 'last' : 'middle';
    if (!w.real) wd.el.dataset.estimated = 'true';
    if (!animated) wd.el.dataset.untimed = 'true';
    host.appendChild(wd.el); out.push(wd);
    if (w.sp !== false) host.appendChild(document.createTextNode(' '));
  });
}
function dotTimes(a: number, b: number) {
  const T = b - a, ends = [a + T / 3 - DOT_PAD / 3, a + 2 * T / 3 - 2 * DOT_PAD / 3, b - DOT_PAD];
  return ends.map((end, k) => ({ a: k ? ends[k - 1] : a, b: end }));
}
function mkDots(a: number, b: number, agent: string, gapBefore: number): PLine {
  const el = document.createElement('div'); el.className = 'pl dots'; el.dataset.agent = agent;
  const g = document.createElement('div'); g.className = 'dg'; el.appendChild(g);
  const words: Word[] = dotTimes(a, b).map(time => { const d = span('dot', '•'); g.appendChild(d); return { el: d, ...time, c: {}, dot: true }; });
  const line: PLine = { el, a, b, words, i: -1, dots: true, gapBefore };
  el.onclick = () => seekTo(line.a);
  return line;
}
export function buildPreview(keepPos?: boolean) {
  if (PREVIEW_EDIT.active) { dirty = true; return; }
  S.ver++; dirty = false; dirtyRows.clear();
  const box = inner(); if (!box) return;
  watchPlayback();
  visibility?.disconnect(); layout?.disconnect(); visible.clear(); entering.clear();
  box.innerHTML = ''; LINES = []; box.dataset.move = S.fx && !reducedMotion.matches ? S.move : 'spicy';
  if (!S.lines.length) { box.innerHTML = '<div class="empty">Тут появится живое превью лирики</div>'; return; }
  const R = ranges();
  const gaps = new Map(previewGaps(R, GAP_DOTS).map(gap => [gap.before, gap]));
  S.lines.forEach((l, i) => {
    const gap = gaps.get(i);
    if (gap) { const d = mkDots(gap.a, gap.b, l.agent || 'v1', i); box.appendChild(d.el); LINES.push(d); }
    const { wm, wb, backing } = lineWords(i), words: Word[] = [];
    const el = document.createElement('div'); el.className = 'pl'; el.id = 'pl' + i; el.dataset.agent = l.agent || 'v1';
    mkWords(el, wm, words);
    let bg: PLine['backing'];
    if (wb) { const b = span('bg'); el.appendChild(b); mkWords(b, wb, words); if (backing) bg = { el: b, a: backing.a, b: backing.b }; }
    el.tabIndex = 0; el.title = 'Двойной клик или Enter — изменить текст прямо здесь';
    el.onclick = e => {
      if (PREVIEW_EDIT.active) return;
      const target = e.target as HTMLElement, bg = target.closest('.bg'), word = target.closest<HTMLElement>('.w');
      const current = S.lines[i]; if (!current) return;
      const layer = bg ? (S.meta.mode === 'bilingual' ? 'tr' : S.meta.mode !== 'original' && current.bg?.tr.trim() ? 'bg' : 'bgo') : mainLayerFor(i);
      const k = word ? Number(word.dataset.unitIndex) : 0, words = lineWords(i);
      const time = word ? (bg ? words.wb : words.wm)?.[k]?.a ?? current.t : current.t;
      choosePreviewWord(i, layer, k, time);
    };
    el.ondblclick = e => {
      e.preventDefault(); const bg = (e.target as HTMLElement).closest('.bg') as HTMLElement | null;
      const layer = bg ? (S.meta.mode === 'bilingual' ? 'tr' : S.meta.mode !== 'original' && l.bg?.tr.trim() ? 'bg' : 'bgo') : mainLayerFor(i);
      const host = bg || el, word = (e.target as HTMLElement).closest<HTMLElement>('.w');
      const wordIndex = word ? Number(word.dataset.unitIndex) : -1;
      editPreview(i, host, layer, wordIndex >= 0 ? wordIndex : undefined);
    };
    el.onkeydown = e => { if (e.key === 'Enter' && e.target === el) { e.preventDefault(); editPreview(i, el); } };
    box.appendChild(el); LINES.push({ el, ref: l, a: R[i].a, b: R[i].b, words, i, backing: bg });
  });
  visibility = new IntersectionObserver(entries => { for (const e of entries) { if (e.isIntersecting) { if (!visible.has(e.target)) entering.add(e.target); visible.add(e.target); } else { visible.delete(e.target); entering.delete(e.target); } } }, { root: box.parentElement, rootMargin: '200px 0px' });
  LINES.forEach(l => visibility!.observe(l.el));
  if (typeof ResizeObserver !== 'undefined') {
    // Text edits, panel resizing and interlude collapse can move the same focused row.
    // Invalidate geometry only; a layout change is not a transport seek.
    layout = new ResizeObserver(() => { PV.lastAct = -2; });
    layout.observe(box); if (box.parentElement) layout.observe(box.parentElement);
  }
  lastBlur = '';
  PV.lastAct = -2;
  if (!keepPos) resetPreviewMotion();
}
/** a line's words or timings changed: rebuilt on the next frame (several edits in one frame cost one rebuild) */
export function refreshPreviewLine(i: number) { S.ver++; dirty = true; dirtyRows.add(i); }

const RNG = { ver: -1, r: [] as { a: number; b: number }[] };
function ranges() { // combined vocal windows, recomputed only when lyrics/timings change
  if (RNG.ver === S.ver && RNG.r.length === S.lines.length) return RNG.r;
  RNG.ver = S.ver; const old = RNG.r; RNG.r = S.lines.map((l, i) => {
    if (old.length === S.lines.length && dirtyRows.size && !dirtyRows.has(i)) return old[i];
    const { wm, wb } = lineWords(i), ws = wm.concat(wb || []);
    return previewEnvelope(ws, l.t, l.end);
  });
  return RNG.r;
}

/** Mouse timing edits usually affect one phrase; keep every other preview node and its state. */
function updatePreviewRows() {
  if (!dirtyRows.size || dirtyRows.size > 12) return false;
  const R = ranges(), rows = [...dirtyRows].map(i => LINES.find(l => l.i === i));
  if (LINES.filter(row => !row.dots).length !== R.length || rows.some(row => !row || row.ref !== S.lines[row.i] || !R[row.i])) return false;
  // Moving a word edge changes the vocal envelope, but usually not the row/dot topology.
  // Reuse the existing interludes; only adding/removing a gap requires rebuilding the layout.
  const gaps = new Map(previewGaps(R, GAP_DOTS).map(gap => [gap.before, gap]));
  const dots = LINES.filter(row => row.dots);
  if (dots.length !== gaps.size || dots.some(row => row.gapBefore == null || !gaps.has(row.gapBefore))) return false;
  for (const row of rows as PLine[]) {
    row.a = R[row.i].a; row.b = R[row.i].b;
    const {wm,wb,backing} = lineWords(row.i); row.words = []; row.backing = undefined; row.el.replaceChildren(); mkWords(row.el,wm,row.words);
    if (wb) { const b = span('bg'); row.el.appendChild(b); mkWords(b,wb,row.words); if (backing) row.backing = { el: b, a: backing.a, b: backing.b }; }
  }
  for (const row of dots) {
    const gap = gaps.get(row.gapBefore!)!;
    if (row.a === gap.a && row.b === gap.b) continue;
    row.a = gap.a; row.b = gap.b;
    dotTimes(gap.a, gap.b).forEach((time, k) => { row.words[k].a = time.a; row.words[k].b = time.b; });
  }
  lastBlur = ''; PV.lastAct = -2;
  dirtyRows.clear(); dirty = false; return true;
}

/* ---------- painting ---------- */
/** write a style only when it moved by more than eps (most words are at rest most of the time) */
function put(p: Part, prop: string, v: number, eps: number, css: (v: number) => string) {
  const o = p.c[prop]; if (o !== undefined && Math.abs(o - v) <= eps) return;
  p.c[prop] = v; p.el.style.setProperty(prop, css(v));
}
const px = (v: number) => v.toFixed(2) + 'px', pct = (v: number) => v.toFixed(1) + '%', num = (v: number) => v.toFixed(4);
const lift = (v: number) => `translate3d(0,calc(var(--motion-size,var(--ls)) * ${v.toFixed(5)}),0)`;
const stateOf = (T: number, a: number, b: number) => T < a ? 0 : T >= b ? 2 : 1; // not sung · active · sung
const prog = (T: number, a: number, b: number) => T <= a ? 0 : T >= b ? 1 : (T - a) / (b - a);

function springs(p: Part, mk: () => Springs, s: number, y: number, g: number, o: number | undefined, dt: number) {
  if (!p.sp) { p.sp = mk(); p.sp.s.p = s; p.sp.y.p = y; p.sp.g.p = g; if (p.sp.o && o !== undefined) p.sp.o.p = o; } // start where it belongs: no jump after a rebuild
  p.sp.s.g = s; p.sp.y.g = y; p.sp.g.g = g; if (p.sp.o && o !== undefined) p.sp.o.g = o;
  return { s: p.sp.s.step(dt), y: p.sp.y.step(dt), g: p.sp.g.step(dt), o: p.sp.o ? p.sp.o.step(dt) : 1 };
}
function paintWord(w: Word, T: number, dt: number, fx: boolean) {
  const st = stateOf(T, w.a, w.emphasisEnd ?? w.b), p = prog(T, w.a, w.emphasisEnd ?? w.b);
  if (w.dot) {
    const q = st === 1 ? p : st / 2;
    const v = fx ? springs(w, dotSprings, C.dScale(q), C.dLift(q), C.dGlow(q), C.dOp(q), dt) : { s: 1, y: 0, g: 0, o: C.dOp(q) };
    if (!fx) w.sp = undefined;
    put(w, 'transform', v.y, 1e-4, lift); put(w, 'scale', v.s, 1e-3, num); put(w, 'opacity', v.o, 1e-3, num);
    put(w, '--gb', 4 + 6 * v.g, 0.5, px); put(w, '--go', v.g * 0.9, 0.01, num);
    return;
  }
  if (fx && S.move !== 'spicy' && w.animated) {
    const v = wordPose(S.move, T, w.a, w.b, w.letters?.length || w.el.textContent!.length), n = w.letters?.length || 1;
    put(w, 'transform', v.y, 1e-4, y => `translate3d(0,${y.toFixed(4)}em,0) rotate(${v.r.toFixed(4)}rad)`); put(w, 'scale', v.s, 1e-3, num); put(w, '--go', 0, 0.01, num);
    if (w.letters) w.letters.forEach((l, k) => { put(l, '--gp', karaokeFill(v.p * n - k), 0.05, pct); put(l, '--go', 0, 0.01, num); });
    else put(w, '--gp', S.move === 'type' ? v.p * 100 : karaokeFill(v.p), 0.05, pct);
    return;
  }
  const target = fx && w.animated ? karaokeMotion(p) : { s: 1, y: 0, g: 0 };
  const v = fx && w.animated ? springs(w, wordSprings, target.s, target.y, target.g, undefined, dt) : target;
  if (!fx) w.sp = undefined;
  put(w, 'scale', v.s, 1e-3, num); put(w, 'transform', v.y, 1e-4, lift);
  if (!w.letters) {
    put(w, '--gp', !w.animated ? -20 : karaokeFill(p), 0.05, pct);
    put(w, '--gb', 4 + 2 * v.g, 0.5, px); put(w, '--go', Math.min(v.g * 0.35, 1), 0.01, num);
    return;
  }
  w.letters.forEach((l, k) => {
    const lp = prog(T, l.a, l.b);
    const gp = springLetterFill(lp);
    const target = fx ? karaokeLetterMotion(p, k, w.letters!.length) : { s: 1, y: 0, g: 0 };
    const lv = fx ? springs(l, wordSprings, target.s, target.y, target.g, undefined, dt) : target;
    if (!fx) l.sp = undefined;
    put(l, '--gp', gp, 0.05, pct); put(l, 'transform', lv.y * 2, 1e-4, lift); put(l, 'scale', lv.s, 1e-3, num);
    put(l, '--gb', 4 + 12 * lv.g, 0.5, px); put(l, '--go', Math.min(lv.g * 1.85, 1), 0.01, num);
  });
}

/** the plaque slides to the word being sung; onto another row it jumps */
function paintPlaque(L: PLine, T: number, on: boolean) {
  const words = on ? L.words.filter(w => w.animated && !w.el.closest('.bg')) : [], { to, k } = plaqueAt(words, T);
  L.words.forEach(w => { const lit = w === words[to]; if (w.el.classList.contains('onbox') !== lit) w.el.classList.toggle('onbox', lit); });
  if (to < 0) { if (L.plaque) L.plaque.hidden = true; return; }
  if (!L.plaque?.isConnected) { L.plaque = span('plaque'); L.plaque.ariaHidden = 'true'; L.el.prepend(L.plaque); }
  const box = (w: Word) => ({ x: w.el.offsetLeft, y: w.el.offsetTop, w: w.el.offsetWidth, h: w.el.offsetHeight });
  const b = box(words[to]), prev = to ? box(words[to - 1]) : b, q = prev.y === b.y && !reducedMotion.matches ? k : 1, s = L.plaque.style;
  L.plaque.hidden = false;
  s.width = px(prev.w + (b.w - prev.w) * q); s.height = px(b.h); s.transform = `translate3d(${px(prev.x + (b.x - prev.x) * q)},${px(b.y)},0)`;
}

let lastT = performance.now(), lastMediaT = NaN, lastBlur = '', scrCur = -2, wheelOn = false;
const LOOK = 0.3; // scroll to a line slightly before its first word
/* wheel over the preview scrolls it by hand; it returns to the current line 3 s after the last wheel */
const SCR = { base: 0, manual: 0, until: 0 };
function applyScroll(instant = false) { const el = inner(); if (!el) return; el.style.transition = instant || reducedMotion.matches ? 'none' : SCR.manual ? 'transform .12s ease-out' : ''; el.style.transform = `translateY(${SCR.base + SCR.manual}px)`; }
/** one animation frame of the preview at playback time t */
export function previewFrame(t: number) {
  if (PREVIEW_EDIT.active) return;
  if (dirty && !updatePreviewRows()) buildPreview(true);
  const nowMs = performance.now(), frameDt = Math.min(0.25, (nowMs - lastT) / 1000); lastT = nowMs;
  const T = t + (S.voff || 0) / 1000, R = ranges();
  // Pauses and explicit seeks pin motion to the media clock and discard spring momentum.
  // Also detect direct media seeks that bypass seekTo(). Fill is always linear and unsmoothed.
  const jumped = !Number.isFinite(lastMediaT) || T < lastMediaT || T - lastMediaT > Math.max(.1, frameDt * 4);
  const reset = seekPending || jumped;
  if (reset) { resetPreviewMotion(); seekPending = false; }
  const dt = !S.playing || reset ? 0 : frameDt;
  lastMediaT = T;
  if (!wheelOn) { const lyr = inner()?.parentElement; if (lyr) { wheelOn = true; lyr.addEventListener('wheel', e => { if (PREVIEW_EDIT.active) return; e.preventDefault(); SCR.manual -= e.deltaY; SCR.until = performance.now() + 3000; applyScroll(); }, { passive: false }); } }
  // line states; the blur map is redrawn only when the current line changes
  const cur = currentPreviewLine(LINES, T);
  LINES.forEach((L, k) => {
    if (L.backing) {
      const bg = L.backing, state = T < bg.a ? 'ns' : T >= bg.b ? 'sung' : 'act';
      if (bg.el.dataset.state !== state) bg.el.dataset.state = state;
    }
    const st = T < L.a ? 'ns' : T >= L.b ? 'sung' : 'act';
    const cls = 'pl' + (L.dots ? ' dots' : '') + ' ' + st + (L.dots && st === 'act' && T > L.b - DOT_HIDE ? ' hide' : '');
    if (L.st !== cls) { L.st = cls; L.el.className = cls; }
  });
  const sounding = LINES.flatMap((line, k) => T >= line.a && T < line.b ? [k] : []);
  const blurKey = `${cur}:${sounding.join(',')}:${S.blur}`;
  if (blurKey !== lastBlur) {
    lastBlur = blurKey;
    LINES.forEach((L, k) => { const d = sounding.length ? Math.min(...sounding.map(i => Math.abs(k - i))) : Math.abs(k - cur); L.el.style.setProperty('--blur', S.blur && d && cur >= 0 ? Math.min(BLUR * d, BLUR * 5.465).toFixed(2) + 'px' : '0px'); });
  }
  const { act, active, idx } = liveLines(R, T, LOOK), key = idx + ':' + cur;
  // React can replace editor className without changing the media focus. Reconcile overlaps
  // on every frame, writing only changed classes (as with the timeline's "now" chips).
  document.querySelectorAll('.ln').forEach(e => {
    const on = active.includes(+e.id.slice(2));
    if (e.classList.contains('on') !== on) e.classList.toggle('on', on);
  });
  if (key !== PV.lastAct + ':' + scrCur) {
    PV.lastAct = idx; scrCur = cur;
    const dl = LINES[cur]?.dots && T >= LINES[cur].a && T < LINES[cur].b ? LINES[cur].el : null; // an interlude: centre the dots
    const target = dl || document.getElementById('pl' + (idx >= 0 ? idx : Math.max(0, act))), box = inner();
    if (target && box) { const lyr = box.parentElement as HTMLElement; SCR.base = -(target.offsetTop + target.offsetHeight / 2 - lyr.clientHeight / 2); if (!SCR.manual) applyScroll(reset); }
    if (idx >= 0 && S.playing) { const r = document.getElementById('ln' + idx); if (r) r.scrollIntoView({ block: 'center', behavior: reset || reducedMotion.matches ? 'instant' : 'smooth' }); }
  }
  if (SCR.manual && performance.now() > SCR.until) { SCR.manual = 0; applyScroll(); }
  // Hidden lines need no per-letter style writes; active overlaps still paint even outside the viewport.
  for (const L of LINES) if (reset || visible.has(L.el) || (T >= L.a && T < L.b)) {
    const rowDt = entering.has(L.el) ? 0 : dt;
    for (const w of L.words) paintWord(w, T, rowDt, S.fx && !reducedMotion.matches);
    if (S.move === 'box' && !L.dots || L.plaque) paintPlaque(L, T, S.move === 'box' && S.fx && T >= L.a && T < L.b);
    entering.delete(L.el);
  }
}

