import type { Line, Mode, TimedWord, WordSync } from './types.ts';
import { units } from './words.ts';

/** Stored spans stay exact. Missing runs get ephemeral, length-weighted preview timing
 * between their nearest valid anchors and row bounds; generated spans remain real:false.
 */
export function previewWords(text: string, sync: WordSync[] | null | undefined, a: number, b: number): TimedWord[] {
  const us = units(text), times = Array.isArray(sync) && sync.length === us.length ? sync : undefined;
  const start = Number.isFinite(a) ? a : 0, end = Number.isFinite(b) ? Math.max(start, b) : start;
  const words = us.map((u, i) => {
    const t = times?.[i], real = !!t && t.a != null && t.b != null && Number.isFinite(t.a) && Number.isFinite(t.b) && t.b > t.a;
    return { word: u.w, sp: u.sp, a: real ? t!.a! : start, b: real ? t!.b! : end, real };
  });
  for (let i = 0; i < words.length;) {
    if (words[i].real) { i++; continue; }
    const from = i;
    while (i < words.length && !words[i].real) i++;
    const lo = Math.min(end, Math.max(start, from ? words[from - 1].b : start));
    // Crossed/overlapping anchors can leave no usable gap. Collapse fallback only; never repair real spans.
    const hi = Math.max(lo, Math.min(end, Math.max(start, i < words.length ? words[i].a : end)));
    const total = words.slice(from, i).reduce((n, w) => n + Math.max(1, w.word.length), 0);
    let used = 0, cursor = lo;
    for (let k = from; k < i; k++) {
      used += Math.max(1, words[k].word.length);
      words[k].a = cursor;
      words[k].b = k === i - 1 ? hi : lo + (hi - lo) * used / total;
      cursor = words[k].b;
    }
  }
  return words;
}

/** A fully timed vocal uses its stored word envelope, just as its exported TTML does.
 * An incomplete vocal retains its row fallback without clipping any supplied span.
 */
export function previewEnvelope(words: TimedWord[], a: number, b: number) {
  if (!words.length) return { a, b };
  const starts = words.map(w => w.a), ends = words.map(w => w.b);
  if (words.every(w => w.real)) return { a: Math.min(...starts), b: Math.max(...ends) };
  return { a: Math.min(a, ...starts), b: Math.max(b, ...ends) };
}

export function backingPreview(line: Line, mode: Mode) {
  if (!line.bg) return null;
  const layer = mode !== 'original' && line.bg.tr.trim() ? 'bg' : 'bgo';
  const text = (layer === 'bg' ? line.bg.tr : line.bg.text).trim();
  if (!text) return null;
  const own = previewWords(text, line.sync?.[layer], line.t, line.end);
  const timed = own.filter(w => w.real);
  // A translated backing may borrow the original phrase envelope, never its word timings.
  const edges = timed.length ? timed : previewWords(line.bg.text, line.sync?.bgo, line.t, line.end).filter(w => w.real);
  const a = edges.length ? Math.min(...edges.map(w => w.a)) : line.t;
  const b = edges.length ? Math.max(...edges.map(w => w.b)) : line.end;
  return { a, b, words: previewWords(text, line.sync?.[layer], a, b) };
}
