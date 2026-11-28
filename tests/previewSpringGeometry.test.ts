import { describe, expect, it } from 'vitest';
import { springSyllableOrigin, springEmphasisEnd, springLetterFill } from '../src/core/karaokeMotion.ts';

describe('Spring presentation geometry and letter clock', () => {
  it('anchors joined syllables at their shared boundaries and mirrors RTL', () => {
    expect(springSyllableOrigin(false, true)).toBe(1);
    expect(springSyllableOrigin(true, true)).toBe(.5);
    expect(springSyllableOrigin(true, false)).toBe(0);
    expect(springSyllableOrigin(false, false)).toBe(.5);
    expect(springSyllableOrigin(false, true, true)).toBe(0);
    expect(springSyllableOrigin(true, true, true)).toBe(.5);
    expect(springSyllableOrigin(true, false, true)).toBe(1);
  });
  it('produces the source Spring sideways extent without an invented translation', () => {
    // A 40px fragment at x=100 scaled by 1.05 about its right edge grows 2px to the left.
    const origin = springSyllableOrigin(false, true);
    expect(100 + (1 - 1.05) * origin * 40).toBeCloseTo(98);
    expect(100 + (1 - 1.05) * origin * 40 + 40 * 1.05).toBeCloseTo(140);
    // Its final neighbour grows to the right, away from their shared join.
    const lastOrigin = springSyllableOrigin(true, false);
    expect(140 + (1 - 1.05) * lastOrigin * 40).toBe(140);
    expect(140 + (1 - 1.05) * lastOrigin * 40 + 40 * 1.05).toBe(182);
  });
  it('ends long-letter presentation 250 ms early without changing the supplied span', () => {
    const supplied = {a:3,b:6};
    expect(springEmphasisEnd(supplied.a,supplied.b)).toBe(5.75);
    expect(supplied).toEqual({a:3,b:6});
    expect(springEmphasisEnd(3,3.5)).toBe(3.5); // not letter-capable
  });
  it('uses Spring sine easing for letter fill, while retaining exact boundary states', () => {
    expect(springLetterFill(0)).toBe(-20);
    expect(springLetterFill(.25)).toBeCloseTo(-2.426406871,7);
    expect(springLetterFill(.5)).toBeCloseTo(40);
    expect(springLetterFill(.75)).toBeCloseTo(82.426406871,7);
    expect(springLetterFill(1)).toBe(100);
  });
});
