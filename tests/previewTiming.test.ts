import { describe, expect, it } from 'vitest';
import { previewWords, backingPreview, previewEnvelope } from '../src/core/previewTiming.ts';
import type { Line } from '../src/core/types.ts';

describe('preview animates untimed words without changing supplied timing', () => {
  it('keeps stored unreviewed timings in a partial layer and fits the missing run between them', () => {
    expect(previewWords('one two three', [{ a: 3, b: 3.4 }, { a: null, b: null }, { a: 4, b: 5, g: 1 }], 1, 10))
      .toEqual([{ word: 'one', sp: true, a: 3, b: 3.4, real: true }, { word: 'two', sp: true, a: 3.4, b: 4, real: false }, { word: 'three', sp: true, a: 4, b: 5, real: true }]);
  });
  it('spreads a completely unmarked row by text length with no stored synchronization', () => {
    expect(previewWords('a bbb', undefined, 2, 10).map(w => [w.a,w.b,w.real])).toEqual([[2,4,false],[4,10,false]]);
    expect(previewWords('', undefined, 2, 10)).toEqual([]);
  });
  it('bounds multiple missing runs by their closest supplied neighbours and row edges', () => {
    const sync = [{a:null,b:null},{a:3,b:4,g:1 as const},{a:null,b:null},{a:NaN,b:6},{a:8,b:9},{a:null,b:null}];
    const before = structuredClone(sync);
    expect(previewWords('a b c ddd e f',sync,1,11).map(w => [w.a,w.b,w.real]))
      .toEqual([[1,3,false],[3,4,true],[4,5,false],[5,8,false],[8,9,true],[9,11,false]]);
    expect(sync).toEqual(before);
  });
  it('retains overlaps and crossed real anchors exactly and collapses impossible fallback gaps', () => {
    const sync=[{a:8.125,b:10.5},{a:null,b:null},{a:2.25,b:6.75,g:1 as const}];
    const before=structuredClone(sync), got=previewWords('left missing right',sync,0,12);
    expect([got[0].a,got[0].b,got[2].a,got[2].b]).toEqual([8.125,10.5,2.25,6.75]);
    expect(got[1].a).toBe(got[1].b); expect(got[1].real).toBe(false);
    expect(sync).toEqual(before);
  });
  it('discards stale arrays and malformed entries while retaining syllable and NBSP unit boundaries', () => {
    const stale=[{a:99,b:100}], before=structuredClone(stale);
    expect(previewWords('a bbb',stale,2,10).map(w => [w.a,w.b,w.real])).toEqual([[2,4,false],[4,10,false]]);
    expect(stale).toEqual(before);
    const got=previewWords('a|bbb two\u00a0words',[null, {a:4,b:5}, {a:5,b:Infinity}] as any,2,10);
    expect(got.map(w => [w.word,w.sp,w.real])).toEqual([['a',false,false],['bbb',true,true],['two\u00a0words',true,false]]);
    expect(got.map(w => [w.a,w.b])).toEqual([[2,4],[4,5],[5,10]]);
  });
  it('previews stored model spans with or without confidence, preserving their exact times and review flags', () => {
    const sync = [{ a: 3.125, b: 3.75, g: 1 as const, c: .91 }, { a: 4.2, b: 5.875, g: 1 as const }], before = structuredClone(sync);
    expect(previewWords('one two', sync, 0, 20).map(w => [w.a, w.b, w.real]))
      .toEqual([[3.125, 3.75, true], [4.2, 5.875, true]]);
    expect(sync).toEqual(before);
    expect(previewWords('missing', [{ a: null, b: 5, g: 1 }], 0, 20)[0].real).toBe(false);
    expect(previewWords('invalid', [{ a: 5, b: 4, g: 1, c: .99 }], 0, 20)[0].real).toBe(false);
  });
  it('rejects invalid, reversed and stale timing arrays', () => {
    for (const sync of [[{ a: NaN, b: 4 }], [{ a: 4, b: Infinity }], [{ a: 4, b: 3 }], [{ a: 4, b: 4 }], [{ a: 1, b: 2 }, { a: 2, b: 3 }]])
      expect(previewWords('echo', sync, 0, 10)[0]).toEqual({ word: 'echo', sp: true, a: 0, b: 10, real: false });
  });
});

describe('preview vocal window follows stored spans as exported to Spicy', () => {
  it('uses the complete vocal envelope without extending it to stale row bounds', () => {
    const words = previewWords('lead echo', [{a:2,b:3,g:1},{a:7,b:7.8,g:1}], 1, 12);
    expect(previewEnvelope(words, 1, 12)).toEqual({a:2,b:7.8});
    expect(words.map(w => [w.a,w.b])).toEqual([[2,3],[7,7.8]]);
  });
  it('includes every supplied overlap, even when unit timestamps cross document order', () => {
    const words = previewWords('one two three', [{a:8,b:10},{a:2,b:11},{a:5,b:7}], 1, 20);
    expect(previewEnvelope(words, 1, 20)).toEqual({a:2,b:11});
  });
  it('keeps the row fallback for missing timing, while retaining stored spans outside it', () => {
    expect(previewEnvelope(previewWords('one two', [{a:0,b:15},{a:null,b:null}],1,12),1,12)).toEqual({a:0,b:15});
    expect(previewEnvelope(previewWords('one two',undefined,1,12),1,12)).toEqual({a:1,b:12});
    expect(previewEnvelope([],1,12)).toEqual({a:1,b:12});
  });
});

describe('backing has its own clock', () => {
  const line: Line = { t: 0, end: 20, text: 'lead', tr: '', bg: { text: 'э|хо', tr: 'an echo' }, sync: { bgo: [{ a: 8, b: 8.2 }, { a: 8.2, b: 8.7 }] } };
  it('uses backing edges rather than the lead span without changing the input', () => {
    const before = structuredClone(line), bg = backingPreview(line, 'original')!;
    expect([bg.a, bg.b]).toEqual([8, 8.7]);
    expect(bg.words.map(w => [w.a, w.b, w.real])).toEqual([[8, 8.2, true], [8.2, 8.7, true]]);
    expect(line).toEqual(before);
  });
  it('spreads an untimed translation inside the original backing envelope as preview-only timing', () => {
    const bg = backingPreview(line, 'translation')!;
    expect([bg.a, bg.b]).toEqual([8, 8.7]);
    expect(bg.words.every(w => !w.real)).toBe(true);
    expect(bg.words[0].a).toBe(8); expect(bg.words[0].b).toBeCloseTo(8 + .7 * 2 / 6);
    expect(bg.words[1].a).toBe(bg.words[0].b); expect(bg.words[1].b).toBe(8.7);
  });
  it('prefers translated backing timing, including overlaps and out-of-order units', () => {
    const bg = backingPreview({ ...line, sync: { ...line.sync, bg: [{ a: 9, b: 9.4 }, { a: 7, b: 9.2 }] } }, 'translation')!;
    expect([bg.a, bg.b]).toEqual([7, 9.4]);
    expect(bg.words.map(w => [w.a, w.b])).toEqual([[9, 9.4], [7, 9.2]]);
  });
  it('does not drop a known backing timestamp because another word is missing', () => {
    const bg = backingPreview({ ...line, sync: { bgo: [{ a: 8, b: 8.2 }, { a: null, b: null }] } }, 'original')!;
    expect([bg.a, bg.b]).toEqual([8, 8.2]);
    expect(bg.words.map(w => w.real)).toEqual([true, false]);
    expect(bg.words[1].a).toBe(8.2); expect(bg.words[1].b).toBe(8.2);
  });
  it('uses ephemeral row bounds for fully unmarked backing, preserving the whole project', () => {
    const untimed:Line={t:3,end:11,text:'lead',tr:'',bg:{text:'a bbb',tr:'cc dd'}}, before=structuredClone(untimed);
    const original=backingPreview(untimed,'original')!, translated=backingPreview(untimed,'translation')!;
    expect(original.words.map(w=>[w.a,w.b,w.real])).toEqual([[3,5,false],[5,11,false]]);
    expect(translated.words.map(w=>[w.a,w.b,w.real])).toEqual([[3,7,false],[7,11,false]]);
    expect(untimed).toEqual(before);
  });
  it('ignores stale translated timing and borrows the compact original backing clock', () => {
    const stale:Line={...line,sync:{...line.sync,bg:[{a:0,b:20}]}},before=structuredClone(stale);
    const got=backingPreview(stale,'translation')!;
    expect([got.a,got.b]).toEqual([8,8.7]);
    expect(got.words.every(w=>!w.real && w.a>=8 && w.b<=8.7)).toBe(true);
    expect(got.words[0].b).toBe(got.words[1].a);
    expect(stale).toEqual(before);
  });
  it('uses unreviewed backing spans for its own envelope regardless of confidence metadata', () => {
    const unreviewed: Line = { ...line, sync: { bgo: [{ a: 8, b: 8.2, g: 1, c: .9 }, { a: 8.2, b: 8.7, g: 1 }] } }, before = structuredClone(unreviewed);
    const bg = backingPreview(unreviewed, 'original')!;
    expect([bg.a, bg.b]).toEqual([8, 8.7]);
    expect(bg.words.map(w => [w.a, w.b, w.real])).toEqual([[8, 8.2, true], [8.2, 8.7, true]]);
    expect(unreviewed).toEqual(before);
  });
});
