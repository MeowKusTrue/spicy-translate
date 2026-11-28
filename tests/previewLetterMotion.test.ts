import { describe, expect, it } from 'vitest';
import { karaokeLetterMotion } from '../src/core/karaokeMotion.ts';

describe('Spring letter state targets', () => {
  it('keeps upcoming letters at rest while the current letter rises', () => {
    // Second of four letters is 70% through its window.
    expect(karaokeLetterMotion(.425, 1, 4).s).toBeCloseTo(1.175);
    expect(karaokeLetterMotion(.425, 2, 4)).toEqual({ s: .95, y: .01, g: 0 });
    expect(karaokeLetterMotion(.425, 3, 4)).toEqual({ s: .95, y: .01, g: 0 });
  });
  it('lets earlier letters trail the active letter rather than individually staying fully grown', () => {
    expect(karaokeLetterMotion(.425, 0, 4).s).toBeCloseTo(1.0625);
    const active = karaokeLetterMotion(.675, 2, 4);
    const near = karaokeLetterMotion(.675, 1, 4), far = karaokeLetterMotion(.675, 0, 4);
    expect(near.s).toBeLessThan(active.s);
    expect(far.s).toBeLessThan(near.s);
    expect(near.g).toBeLessThan(active.g);
    expect(far.g).toBeLessThan(near.g);
  });
  it('returns to complete rest after the word and resets immediately before it on a backwards seek', () => {
    for (const i of [0, 1, 2, 3]) {
      expect(karaokeLetterMotion(1, i, 4)).toEqual({ s: 1, y: 0, g: 0 });
      expect(karaokeLetterMotion(-1, i, 4)).toEqual({ s: .95, y: .01, g: 0 });
    }
  });
});
