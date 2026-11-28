// Remembered syllable splits are suggestions, never permission to change another word or track.
import { applySplits, learnSplits, sylKey, type Layer } from './core/index.ts';
import { S, emit, layerText, ls, setText, toast } from './state.ts';

const KEY = 'sylDict';
export const SYL: Record<string, number[]> = (() => { try { return JSON.parse(ls.get(KEY, '{}') || '{}'); } catch { return {}; } })();
const save = () => ls.set(KEY, JSON.stringify(SYL));
const LAYERS: Layer[] = ['orig', 'tr', 'bgo', 'bg'];

/** Apply only explicitly requested dictionary keys. Legacy load/edit calls without keys leave text intact. */
export function spreadSplits(only?: Set<string>) {
  if (!S.sylMem || !only?.size) return 0;
  let n = 0;
  S.lines.forEach((l, i) => LAYERS.forEach(layer => {
    if (l.approved?.[layer]) return;
    const r = applySplits(layerText(l, layer), l.sync && l.sync[layer], SYL, only); if (!r) return;
    setText(i, layer, r.text); n += r.n;
    if (r.sync !== undefined) { if (!l.sync) l.sync = {}; if (r.sync) l.sync[layer] = r.sync; else delete l.sync[layer]; }
  }));
  return n;
}
/** Remember a manual split without applying it elsewhere. */
export function learnAndSpread(text: string) {
  if (!S.sylMem) return;
  const got = learnSplits(text, SYL); if (!got.length) return;
  save();
  toast(`Запомнил слоги: ${got.length === 1 ? '«' + got[0] + '»' : got.length + ' слов'}.`, 'ok');
}
/** a word was put back together: forget it */
export function forgetWord(w: string) { const k = sylKey(w); if (k && SYL[k]) { delete SYL[k]; save(); } }
export function forgetAll() { for (const k of Object.keys(SYL)) delete SYL[k]; save(); emit(); toast('Запомненные слоги забыты.', 'ok'); }
export function setSylMem(on: boolean) { S.sylMem = on; ls.set('sylMem', on ? '1' : '0'); emit(); }
