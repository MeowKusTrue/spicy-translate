import { describe, expect, it } from 'vitest';
import { liveLines } from '../src/core/index.ts';
import { currentPreviewLine, previewGaps } from '../src/core/live.ts';

describe('liveLines', () => {
  const R = [{ a: 1, b: 3 }, { a: 2.8, b: 5 }, { a: 8, b: 9 }];
  it('overlapping lines are both active; the newest is the scroll target', () => {
    expect(liveLines(R, 2.9)).toEqual({ act: 1, live: [0, 1], active: [0, 1], idx: 1 });
  });
  it('the previous line keeps painting after it stops being active (no frozen half-filled word)', () => {
    const r = liveLines(R, 3.4);
    expect(r.active).toEqual([1]);
    expect(r.live).toEqual([0, 1]);
  });
  it('next line activates `look` seconds early; gaps have no active line', () => {
    expect(liveLines(R, 7.75).active).toEqual([2]);
    expect(liveLines(R, 6.5)).toMatchObject({ act: 1, active: [], idx: -1 });
  });
  it('scans past future document rows to find later active indices', () => {
    expect(liveLines([{a:10,b:12},{a:1,b:4},{a:2,b:6}],2.9))
      .toEqual({act:2,live:[1,2],active:[1,2],idx:2});
  });
  it('selects the newest chronological overlap, never the last document row', () => {
    const crossed = [{a:3,b:7},{a:2,b:6},{a:1,b:8}];
    expect(liveLines(crossed,4)).toEqual({act:0,live:[0,1,2],active:[0,1,2],idx:0});
    expect(liveLines(crossed,9)).toEqual({act:0,live:[],active:[],idx:-1});
    expect(currentPreviewLine(crossed,4)).toBe(0);
    expect(currentPreviewLine(crossed,9)).toBe(0);
    expect(currentPreviewLine(crossed,0)).toBe(-1);
  });
  it('computes real interludes from the union of all row spans without reordering them', () => {
    const crossed = [{a:10,b:12},{a:1,b:20},{a:25,b:26},{a:4,b:5}], before = structuredClone(crossed);
    expect(previewGaps(crossed,3)).toEqual([{a:20,b:25,before:2}]);
    expect(crossed).toEqual(before);
    expect(previewGaps([{a:10,b:12},{a:1,b:2}],3)).toEqual([{a:2,b:10,before:0}]);
  });
});
