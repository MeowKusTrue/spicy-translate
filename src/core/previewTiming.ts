import type { Line, Mode, TimedWord, WordSync } from './types.ts';
import { units } from './words.ts';

/** Animate valid stored spans, including unreviewed g:1 timings with or without confidence.
 * Only missing/invalid times use a static fallback; preview never invents a word spread.
 */
export function previewWords(text: string, sync: WordSync[] | null | undefined, a: number, b: number): TimedWord[] {
  const us = units(text), times = sync?.length === us.length ? sync : undefined;
  return us.map((u, i) => {
    const t = times?.[i], real = !!t && t.a != null && t.b != null && Number.isFinite(t.a) && Number.isFinite(t.b) && t.b > t.a;
    return { word: u.w, sp: u.sp, a: real ? t!.a! : a, b: real ? t!.b! : b, real };
  });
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
  return { a, b, words: own.map(w => w.real ? w : { ...w, a, b }) };
}
