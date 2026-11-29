import type { Layer, Line, WordSync } from './types.ts';
import { units, unitsText } from './words.ts';
import { editorText } from './editor.ts';

export type TransferResult = { lines: Line[]; at: number } | { error: string };
/** Swap roles of the two vocal tracks, including the parallel language and protections. */
export function swapVocalTracks(lines: Line[], i: number): TransferResult {
  if (!lines[i]) return { error: 'Строка не найдена.' };
  const out = structuredClone(lines), l = out[i], old = lines[i];
  l.text = old.bg?.text || ''; l.tr = old.bg?.tr || '';
  l.bg = { text: old.text, tr: old.tr };
  l.sync = {}; l.approved = {};
  for (const [a,b] of [['orig','bgo'],['tr','bg']] as [Layer,Layer][]) {
    for (const [from,to] of [[a,b],[b,a]]) {
      if (old.sync?.[from]) l.sync[to] = structuredClone(old.sync[from]);
      if (old.approved?.[from]) l.approved[to] = true;
    }
  }
  if (!l.bg.text && !l.bg.tr) delete l.bg;
  if (!Object.keys(l.approved).length) delete l.approved;
  return { lines: out, at: i };
}

/** Join a boundary word (including all its syllables) to the neighbouring phrase.
 * Absolute spans/flags are copied exactly; text order cannot change. */
export function joinBoundaryWord(lines: Line[], i: number, k: number, layer: Layer, direction: -1 | 1): TransferResult {
  const to = i + direction, src = lines[i], dst = lines[to];
  if (!src || !dst) return { error: 'Нет соседней строки.' };
  if ((src.agent || 'v1') !== (dst.agent || 'v1')) return { error: 'У строк разные исполнители.' };
  const us = units(editorText(src,layer)), target = units(editorText(dst,layer));
  if (!us[k]) return { error: 'Выбери слово.' };
  let a = k, b = k+1;
  while (a && !us[a-1].sp) a--;
  while (b < us.length && !us[b-1].sp) b++;
  if (direction === -1 ? a !== 0 : b !== us.length) return { error: 'К предыдущей строке можно присоединить первое слово, к следующей — последнее. Порядок слов сохраняется.' };
  const out = structuredClone(lines), count = us.length;
  const timings = (l: Line, n: number): WordSync[] => l.sync?.[layer]?.length === n
    ? structuredClone(l.sync[layer]!) : Array.from({length:n},()=>({a:null,b:null}));
  const sy = timings(src,count), ty = timings(dst,target.length), moved = us.slice(a,b), ms = sy.slice(a,b);
  const put = (l: Line, text: string, sync: WordSync[]) => {
    if (layer === 'orig') l.text = text; else if (layer === 'tr') l.tr = text;
    else (l.bg ||= {text:'',tr:''})[layer === 'bgo' ? 'text' : 'tr'] = text;
    (l.sync ||= {})[layer] = sync;
    if (l.approved) delete l.approved[layer];
    const times = sync.filter(w=>w.a != null && w.b != null);
    if (times.length) { l.t = Math.min(l.t,...times.map(w=>w.a!)); l.end = Math.max(l.end,...times.map(w=>w.b!)); }
  };
  put(out[i],unitsText([...us.slice(0,a),...us.slice(b)]),[...sy.slice(0,a),...sy.slice(b)]);
  put(out[to],unitsText(direction === -1 ? [...target,...moved] : [...moved,...target]),direction === -1 ? [...ty,...ms] : [...ms,...ty]);
  let at = to;
  const l = out[i];
  if (!l.text.trim() && !l.tr.trim() && !l.bg?.text.trim() && !l.bg?.tr.trim() && !l.sec) {
    out.splice(i,1); if (i < to) at--;
  }
  return {lines:out,at};
}
