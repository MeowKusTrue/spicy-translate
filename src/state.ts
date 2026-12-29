// App state: one mutable object S (same shape as the single-file version) + a change counter for React.
// Hot paths (rAF loop, wave drag) mutate S and paint the DOM/canvas directly; everything else calls emit().
import { useSyncExternalStore } from 'react';
import { splitWords, syncComplete, units, wordList } from './core/index.ts';
import type { Layer, Line, MetaEntry, Mode, WordSync } from './core/index.ts';
import type { WordMove } from './core/wordMoves.ts';
import type { LlmProvider } from './core/llm.ts';
import type { AudioProgressState } from './core/audioProgress.ts';
import type { AlignmentCandidate } from './core/autoAlign.ts';

export type Msg = { msg: string; cls: string };
export type Page = 'track' | 'text' | 'tr' | 'sync' | 'export';
export interface LrclibHit { id: number; trackName: string; artistName: string; albumName: string | null; duration: number; syncedLyrics: string | null; plainLyrics: string | null }

export const ls = {
  get(k: string, d: string | null = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, String(v)); return true; } catch { return false; } },
};

export const S = {
  lines: [] as Line[],
  meta: { title: '', artist: '', lang: 'ru', mode: 'original' as Mode, md: [] as MetaEntry[] }, // md: song metadata (authors, album…)
  duration: 0,
  // playback / clock
  hasAudio: false, playing: false, vt: 0, vStart: 0, rate: 1, vol: 0.3,
  audioBlob: null as Blob | null, audioUrl: '',
  // word sync
  picked: new Set<number>(), pickAnchor: -1,
  layer: 'tr' as Layer, sel: null as { i: number; k: number } | null, undo: [] as string[], redo: [] as string[],
  cover: '', coverBg: true, blur: true, // preview: cover picture (object URL) behind the lyrics, blur of the other lines
  folder: null as null | { label: string; saved: number }, // the project folder of this track (src/folder.ts)
  srcDur: 0, // length of the track version the timings came from (LRCLIB), for «Растянуть»
  sylMem: true, // split a word once -> split everywhere (src/syllables.ts)
  waveHints: ls.get('waveHints', '0') === '1', // optional timeline hover help, off by default
  waveView: 'wave' as 'wave' | 'spec', // the wave panel shows the waveform or a spectrogram
  chips: 'big' as 'big' | 'small' | 'off', // word chips under the wave
  dock: false, fx: true, move: 'spicy' as WordMove, snap: true, onsetSnap: true, waveVoice: false, autoFit: false, fitPad: { a: 0, b: 0 }, loop: false, voff: 0, lat: 100, // autoFit: line ends follow their words (+fitPad ms of slack)
  align: null as null | (AudioProgressState & { device: string; sub?: string; elapsed?: number; cancelled?: boolean }), // auto-timing in progress
  alignPanel: null as null | { gpu: import('./autoAlign.ts').Gpu | null; st: import('./autoAlign.ts').SetupState | null; pick: string; err: string },
  backingReview: null as null | { candidates: Line[]; picked: Set<number>; audio: Blob; generation: number; project: string },
  transcriptionReview: null as null | { lines: Line[]; audio: Blob; generation: number; project: string },
  alignmentReview: null as null | { candidates: AlignmentCandidate[]; before: Line[]; audio: Blob; generation: number; replace: boolean },
  setup: null as null | { step: string; pct: number }, // auto-timing install in progress
  ver: 0, // bumps whenever preview timings change
  // form fields
  q: '', manual: '', results: [] as LrclibHit[],
  exp: { spread: true, offset: '0', roman: false }, shiftMs: 100,
  llm: { prov: 'gemini' as LlmProvider, model: '', url: '', key: '', style: '' },
  // ui
  st1: { msg: '', cls: '' } as Msg, st2: { msg: '', cls: '' } as Msg, toast: { msg: '', cls: '' } as Msg,
  save: { msg: '💾 —', cls: '' } as Msg, live: null as Msg | null,
  qa: null as import('./core/exportLint.ts').ExportIssue[] | null, paste: null as string | null, out: null as string | null,
  help: false, metaEd: false, typing: false, busyAuto: false, busyLlm: false,
  palette: null as null | { q: string; i: number }, // Ctrl+K
  railEdit: false, // the quick panel's settings
  maxed: false, // desktop app window maximized
  page: 'track' as Page, prevPage: 'tr' as Page, // the tab shown; the sync tab opens the dock
  spell: null as null | { busy: boolean; hits: import('./spell.ts').SpellHit[]; msg: string; ignored: string[] }, // spelling check of the lyrics
  genius: null as null | { q: string; hits: import('./genius.ts').GeniusHit[]; busy: boolean; msg: string; cls: string; text?: string; heads?: { row: number; label: string }[]; seed?: Line[]; title?: string; id?: number; ignored: string[] }, // «Текст с Genius» + its check
  full: null as null | { o: string; t: string; dirty: boolean }, // «Текст» tab draft
  syllableReview: null as null | { i: number; k: number; layer: Layer; text: string },
  editDraft: null as null | { i: number; layer: Layer; line: Line; owner: 'preview' | 'syllables' | 'back' },
  find: null as null | { q: string; r: string; where: 'tr' | 'orig' | 'all'; cs: boolean; word: boolean },
};

/* ---------- change notification for React ---------- */
const subs = new Set<() => void>();
let rev = 0;
export function emit() { rev++; subs.forEach(f => f()); }
export const revision = () => rev;
export function useS() { return useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb); }; }, () => rev); }

export const r3 = (x: number) => Math.round(x * 1000) / 1000;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** preview / word chips ahead of the clock by v ms (speakers and Bluetooth delay the sound; set by ear) */
export function setVoff(v: number) { S.voff = clamp(Math.round(v), -1000, 1000); ls.set('voff', String(S.voff)); emit(); }
export function status(which: 'st1' | 'st2', msg?: string, cls?: string) { S[which] = { msg: msg || '', cls: cls || '' }; emit(); }
let toastT: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string, cls?: string) {
  S.toast = { msg, cls: cls || '' }; clearTimeout(toastT); toastT = setTimeout(() => { S.toast = { msg: '', cls: '' }; emit(); }, cls === 'err' ? 9000 : 4000);
  status('st2', msg, cls);
}

/* ---------- words / layers ---------- */
export function layerText(l: Line, layer: Layer) { return layer === 'tr' ? (l.tr || '') : layer === 'orig' ? l.text : layer === 'bg' ? (l.bg?.tr || '') : (l.bg?.text || ''); }
export function wordsOf(i: number, layer: Layer) { return wordList(layerText(S.lines[i], layer)); }
export function ensureSync(i: number, layer: Layer): WordSync[] {
  const l = S.lines[i], n = wordsOf(i, layer).length;
  l.sync = l.sync || {};
  let s = l.sync[layer];
  if (!s || s.length !== n) s = l.sync[layer] = Array.from({ length: n }, () => ({ a: null, b: null }));
  return s;
}
export type ViewWord = { word: string; sp: boolean; a: number | null; b: number | null; real?: boolean; g?: boolean; pending?: boolean; ghost?: boolean };
export function displayLine(i: number, layer: Layer) { return S.editDraft?.i === i && S.editDraft.layer === layer ? S.editDraft.line : S.lines[i]; }
export function setEditDraft(draft: typeof S.editDraft) { S.editDraft = draft; S.ver++; document.body.classList.toggle('text-drafting', !!draft); emit(); }
// what to show/draw for a line+layer: real timings where set, ghost spread otherwise
export function viewWords(i: number, layer: Layer): ViewWord[] {
  const l = displayLine(i, layer), us = units(layerText(l, layer)), sy = l.sync && l.sync[layer];
  if (sy && sy.length === us.length) {
    return us.map((u, k) => (sy[k].a != null && sy[k].b != null) ? { word: u.w, sp: u.sp, a: sy[k].a, b: sy[k].b, real: true, g: !!sy[k].g } : { word: u.w, sp: u.sp, a: null, b: null, pending: true });
  }
  return splitWords(layerText(l, layer), l.t, l.end).map(w => ({ ...w, ghost: true }));
}
// g:1 on a word = auto-placed (spread), not yet confirmed by hand; any real edit clears it
export const conf = (...xs: (WordSync | null | undefined)[]) => xs.forEach(x => { if (x) { delete x.g; delete x.c; } });
/** an auto word the model was unsure of (check it by ear) */
export const DOUBT = 0.2; // bench.py (1143 words): flags 19 % of auto words, catches 57 % of the ones off by > 200 ms
export const doubtful = (x: WordSync | null | undefined) => !!x && !!x.g && x.c != null && x.c < DOUBT;
export function lineState(i: number, layer: Layer): 'none' | 'part' | 'done' {
  const n = wordsOf(i, layer).length, sy = S.lines[i].sync && S.lines[i].sync![layer];
  if (!n) return 'none';
  if (syncComplete(sy, n) && !sy.some(x => x.g)) return 'done';
  if (sy && sy.length === n && sy.some(x => !x.g && (x.a != null || x.b != null))) return 'part';
  return 'none';
}
export function spreadLine(i: number, layer: Layer) {
  const l = S.lines[i], ws = wordsOf(i, layer); if (!ws.length || l.approved?.[layer]) return;
  l.sync = l.sync || {};
  l.sync[layer] = splitWords(layerText(l, layer), l.t, l.end).map(w => ({ a: r3(w.a), b: r3(w.b), g: 1 as const }));
}
// make every word of the line a real, draggable block right away (gaps are filled by an even spread, flagged g)
export function fillLine(i: number, layer: Layer) {
  const l = S.lines[i], n = wordsOf(i, layer).length; if (!n || l.approved?.[layer] || lineState(i, layer) === 'done') return false;
  const sy = ensureSync(i, layer); if (sy.every(x => x.a != null && x.b != null)) return false;
  const full = sy.every(x => x.a == null && x.b == null);
  if (full) { spreadLine(i, layer); return true; }
  sy.forEach((x, k) => {
    const nx = sy.slice(k + 1).find(y => y.a != null);
    if (x.a != null && x.b == null) x.b = r3(Math.min(x.a + 0.3, nx ? nx.a! : l.end));
    else if (x.b != null && x.a == null) x.a = r3(Math.max(k && sy[k - 1].b != null ? sy[k - 1].b! : l.t, x.b - 0.3));
  });
  const ws = wordsOf(i, layer);
  for (let k = 0; k < n;) {
    if (sy[k].a != null) { k++; continue; }
    let e = k; while (e < n && sy[e].a == null) e++;
    const t0 = k && sy[k - 1].b != null ? sy[k - 1].b! : l.t, t1 = e < n ? sy[e].a! : Math.max(l.end, t0 + 0.3 * (e - k));
    splitWords(ws.slice(k, e).join(' '), t0, t1).forEach((w, j) => { sy[k + j].a = r3(w.a); sy[k + j].b = r3(w.b); sy[k + j].g = 1; });
    k = e;
  }
  return true;
}
export function mainLayerFor(i: number): Layer { return S.meta.mode !== 'translation' ? 'orig' : (S.lines[i].tr && S.lines[i].tr.trim() ? 'tr' : 'orig'); }
/* a layer = track (main / bg) × language (translation / original); the wave shows both tracks of the language */
export const isBg = (l: Layer) => l === 'bg' || l === 'bgo';
export const isTr = (l: Layer) => l === 'tr' || l === 'bg';
export const mkLayer = (bg: boolean, tr: boolean): Layer => bg ? (tr ? 'bg' : 'bgo') : (tr ? 'tr' : 'orig');
export function setText(i: number, layer: Layer, v: string) {
  const l = S.lines[i];
  if (l.approved && layerText(l,layer) !== v) { delete l.approved[layer]; if (!Object.keys(l.approved).length) delete l.approved; }
  if (layer === 'tr') l.tr = v; else if (layer === 'orig') l.text = v;
  else { l.bg = l.bg || { text: '', tr: '' }; if (layer === 'bg') l.bg.tr = v; else l.bg.text = v; }
}
