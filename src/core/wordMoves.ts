/** Caption styles for the preview, computed from media time only: a seek or a recording always gives the same frame. */
export const MOVE_NAMES = { spicy: 'Как в Spicy Lyrics', pop: 'По слову', box: 'Плашка', type: 'Печать', rise: 'Взлёт' } as const;
export const WORD_MOVES = ['spicy', 'pop', 'box', 'type', 'rise'] as const;
export type WordMove = (typeof WORD_MOVES)[number];
export const readWordMove = (v: unknown): WordMove => WORD_MOVES.find(m => m === v) ?? 'spicy';
/** a word lights up this much before the voice: the eye reads it as simultaneous */
export const MOVE_LEAD = .06;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
/** a slight overshoot and return */
const back = (x: number) => 1 + 2.2 * (clamp01(x) - 1) ** 3 + 1.2 * (clamp01(x) - 1) ** 2;

/** s scale, y lift in em, r rotation in rad, p sung share of the word (0..1) */
export function wordPose(move: Exclude<WordMove, 'spicy'>, T: number, a: number, b: number, chars: number) {
  const age = T + MOVE_LEAD - a, rest = { s: 1, y: 0, r: 0, p: age < 0 ? 0 : 1 };
  if (move === 'box') return { ...rest, p: 1 };
  if (move === 'type') return { ...rest, p: age < 0 ? 0 : Math.ceil(clamp01((age + 1e-9) / Math.max(.001, Math.min(b - a, .09 * chars))) * chars) / Math.max(1, chars) };
  if (move === 'pop') { const p = age / .16; return { ...rest, s: .78 + .22 * back(p), p: easeOut(p * 1.6) }; }
  const p = age / .32; return { s: 1, y: (1 - back(p)) * .3, r: (1 - easeOut(p)) * .06, p: easeOut(p * 1.6) };
}
/** index of the last word that has begun, and how far the plaque has travelled to it */
export function plaqueAt(words: { a: number }[], T: number) {
  const t = T + MOVE_LEAD; let to = -1;
  words.forEach((w, i) => { if (w.a <= t && (to < 0 || w.a >= words[to].a)) to = i; });
  return { to, k: to < 0 ? 0 : easeOut((t - words[to].a) / .14) };
}
