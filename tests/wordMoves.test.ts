import { expect, it } from 'vitest';
import { plaqueAt, readWordMove, wordPose } from '../src/core/wordMoves.ts';

it('every style waits before the word and settles at rest after it', () => {
  for (const move of ['pop', 'rise', 'type'] as const) {
    expect(wordPose(move, 0, 1, 2, 5).p).toBe(0);
    const end = wordPose(move, 2, 1, 2, 5);
    expect(end.p).toBe(1); expect(end.s).toBeCloseTo(1); expect(end.y).toBeCloseTo(0); expect(end.r).toBeCloseTo(0);
  }
});
it('typing reveals whole characters in order', () => {
  const shown = [1, 1.1, 1.2, 1.3, 1.5].map(t => wordPose('type', t, 1, 2, 5).p * 5);
  expect(shown).toEqual([...shown].sort((a, b) => a - b));
  shown.forEach(n => expect(n).toBeCloseTo(Math.round(n)));
});
it('the plaque goes to the latest started word and survives degenerate input', () => {
  const words = [{ a: 1 }, { a: 2 }];
  expect(plaqueAt(words, 0).to).toBe(-1);
  expect(plaqueAt(words, 1.5)).toEqual({ to: 0, k: 1 });
  expect(plaqueAt(words, 2).to).toBe(1); expect(plaqueAt(words, 2).k).toBeLessThan(1);
  expect(Number.isFinite(wordPose('type', 1, 1, 1, 0).p)).toBe(true);
});
it('an unknown saved style falls back to Spicy', () => { expect(readWordMove('evil')).toBe('spicy'); expect(readWordMove('box')).toBe('box'); });
