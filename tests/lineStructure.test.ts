import { describe, expect, it } from 'vitest';
import { splitLineAtWord, mergeAdjacentLine, type LineStructureResult } from '../src/core/index.ts';
import { units } from '../src/core/words.ts';
import { editorText } from '../src/core/editor.ts';
import type { Layer, Line } from '../src/core/types.ts';

const layers: Layer[] = ['orig', 'tr', 'bgo', 'bg'];
const line = (): Line => ({
  t: 0, end: 12, text: 'до Так-|как два\u00a0слова', tr: 'before because two words',
  bg: { text: 'ти|хо эй', tr: 'quiet hey' }, agent: 'v2', sec: 'Припев',
  approved: { orig: true, tr: true, bgo: true, bg: true },
  sync: {
    orig: [{ a: 1.123456, b: 2, c: .91 }, { a: 3, b: 3.5, g: 1 }, { a: 4, b: 5 }, { a: 7, b: 8 }],
    tr: [{ a: 1, b: 2 }, { a: 3, b: 5, c: .5 }, { a: 6, b: 7 }, { a: 7, b: 8 }],
    bgo: [{ a: 2, b: 3 }, { a: 3, b: 4, g: 1 }, { a: 8, b: 9 }],
    bg: [{ a: 2, b: 4 }, { a: 8, b: 10 }],
  },
});
const cuts = { tr: 1, bgo: 2, bg: 1 };
function success(r: LineStructureResult) {
  if ('error' in r) throw Error(r.error);
  return r;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

describe('splitLineAtWord', () => {
  it('splits before the whole selected word and conserves all tracks, flags, approvals and section ownership', () => {
    const source = line(), input = freeze([source]), before = structuredClone(input);
    const r = success(splitLineAtWord(input, 0, 2, 'orig', cuts));
    expect(r).toMatchObject({ at: 1, k: 0, layer: 'orig' });
    expect(r.lines.map(l => l.text)).toEqual(['до', 'Так-|как два\u00a0слова']);
    expect(r.lines.map(l => l.tr)).toEqual(['before', 'because two words']);
    expect(r.lines.map(l => l.bg)).toEqual([{ text: 'ти|хо', tr: 'quiet' }, { text: 'эй', tr: 'hey' }]);
    expect(r.lines.map(l => l.sec)).toEqual(['Припев', undefined]);
    expect(r.lines.map(l => l.agent)).toEqual(['v2', 'v2']);
    expect(r.lines.map(l => [l.t, l.end])).toEqual([[1, 4], [3, 10]]);
    for (const layer of layers) {
      expect(r.lines.flatMap(l => units(editorText(l, layer)))).toEqual(units(editorText(source, layer)));
      expect(r.lines.flatMap(l => l.sync?.[layer] || [])).toEqual(source.sync![layer]);
      expect(r.lines.every(l => l.approved?.[layer])).toBe(true);
    }
    expect(input).toEqual(before);
    r.lines[1].sync!.orig![0].a = 99;
    expect(source.sync!.orig![1].a).toBe(3);
  });

  it.each(layers)('supports %s as the selected track with explicit companion boundaries', layer => {
    const source = line(), us = units(editorText(source, layer));
    const k = us.findIndex((_, j) => j > 0 && us[j - 1].sp);
    const companions = Object.fromEntries(layers.filter(l => l !== layer).map(l => [l, units(editorText(source, l)).length]));
    const r = success(splitLineAtWord([source], 0, k, layer, companions));
    expect(r.lines[1].sync?.[layer]).toEqual(source.sync![layer]!.slice(k));
    expect(r.layer).toBe(layer);
  });

  it('can keep or move entire companion tracks, removes empty metadata and permits an untimed split', () => {
    const source = line(); delete source.sync;
    const r = success(splitLineAtWord([source], 0, 3, 'orig', { tr: 0, bgo: 3, bg: 0 }));
    expect(r.lines.map(l => l.text)).toEqual(['до Так-|как', 'два\u00a0слова']);
    expect(r.lines[0].tr).toBe(''); expect(r.lines[1].tr).toBe(source.tr);
    expect(r.lines[0].bg).toEqual({ text: source.bg!.text, tr: '' });
    expect(r.lines[1].bg).toEqual({ text: '', tr: source.bg!.tr });
    expect(r.lines[0].approved?.tr).toBeUndefined();
    expect(r.lines[1].approved?.bgo).toBeUndefined();
    expect(r.lines.map(l => [l.t, l.end])).toEqual([[0, 12], [0, 12]]);
    expect(r.lines.every(l => !l.sync)).toBe(true);
  });

  it('preserves partial endpoints and expands fallback envelopes to include known endpoints', () => {
    const source: Line = { t: 2, end: 4, text: 'one two three', tr: '', sync: { orig: [
      { a: null, b: 5, g: 1, c: .3 }, { a: 1, b: null, c: .7 }, { a: null, b: null },
    ] } };
    const r = success(splitLineAtWord([source], 0, 1, 'orig', {}));
    expect(r.lines.map(l => [l.t, l.end])).toEqual([[2, 5], [1, 4]]);
    expect(r.lines.flatMap(l => l.sync!.orig!)).toEqual(source.sync!.orig);
  });

  it('does not require cuts on empty tracks or create a backing for lead-only text', () => {
    const source: Line = { t: 0, end: 3, text: 'one two', tr: '', sync: null };
    const r = success(splitLineAtWord([source], 0, 1, 'orig', {}));
    expect(r.lines.map(l => l.bg)).toEqual([undefined, undefined]);
    expect(r.lines.map(l => l.agent)).toEqual([undefined, undefined]);
  });

  it.each([undefined, 'v1', 'v2', 'v1000'] as const)('preserves agent %s through split and merge', agent => {
    const source = line(); source.agent = agent;
    const split = success(splitLineAtWord([source], 0, 1, 'orig', cuts));
    const merged = success(mergeAdjacentLine(split.lines, 0, 1, 'orig'));
    expect(split.lines.map(l => l.agent)).toEqual([agent, agent]);
    expect(merged.lines[0].agent).toBe(agent);
    for (const layer of layers) {
      expect(units(editorText(merged.lines[0], layer))).toEqual(units(editorText(source, layer)));
      expect(merged.lines[0].sync?.[layer]).toEqual(source.sync![layer]);
    }
  });

  it('keeps neighbouring lyric order even when times are reversed', () => {
    const first: Line = { t: 20, end: 22, text: 'first', tr: '' };
    const last: Line = { t: 1, end: 2, text: 'last', tr: '' };
    const r = success(splitLineAtWord([first, line(), last], 1, 1, 'orig', cuts));
    expect(r.lines.map(l => l.text)).toEqual(['first', 'до', 'Так-|как два\u00a0слова', 'last']);
    expect(r.lines[0]).toEqual(first); expect(r.lines[3]).toEqual(last);
  });

  it.each([0, -1, 4, .5, NaN])('rejects invalid or first-word index %s without mutation', k => {
    const input = freeze([line()]);
    expect(splitLineAtWord(input, 0, k, 'orig', cuts)).toHaveProperty('error');
  });

  it('rejects a selected syllable in the first word', () => {
    expect(splitLineAtWord([{ t: 0, end: 3, text: 'мо|ре дальше', tr: '' }], 0, 1, 'orig', {})).toHaveProperty('error');
  });

  it.each([{}, { tr: 1, bgo: 1, bg: 1 }, { ...cuts, tr: -1 }, { ...cuts, tr: 5 }, { ...cuts, tr: .5 }, { ...cuts, tr: NaN }, { ...cuts, orig: 1 }])('rejects missing, syllabic, extraneous active or invalid companion cuts %j', companionCuts => {
    expect(splitLineAtWord(freeze([line()]), 0, 1, 'orig', companionCuts)).toHaveProperty('error');
  });
});

describe('mergeAdjacentLine', () => {
  const pair = (): Line[] => {
    const a = line(), b = line(); delete b.sec;
    b.t = 20; b.end = 25; b.text = 'потом'; b.tr = ''; delete b.bg;
    b.sync = { orig: [{ a: 18.123456, b: 19, g: 1, c: .2 }] }; b.approved = { orig: true };
    return [a, b];
  };

  it.each([-1, 1] as const)('merges both directions in lyric order without altering spans', direction => {
    const input = freeze(pair()), before = structuredClone(input);
    const r = success(mergeAdjacentLine(input, direction === -1 ? 1 : 0, direction, 'orig'));
    expect(r.at).toBe(0); expect(r.k).toBe(direction === -1 ? 4 : 0);
    expect(r.lines[0].text).toBe('до Так-|как два\u00a0слова потом');
    expect(r.lines[0]).toMatchObject({ t: 0, end: 25, sec: 'Припев', agent: 'v2', approved: input[0].approved });
    for (const layer of layers) expect(r.lines[0].sync?.[layer]).toEqual(input.flatMap(l => l.sync?.[layer] || []));
    expect(input).toEqual(before);
    r.lines[0].sync!.orig![0].c = 0;
    expect(input[0].sync!.orig![0].c).toBe(.91);
  });

  it('inserts placeholders only for a missing contributing sync and combines backing without role changes', () => {
    const a: Line = { t: 9, end: 10, text: 'first', tr: '', bg: { text: 'эхо', tr: 'echo' }, sync: { bgo: [{ a: 8, b: null, c: .4 }] }, approved: { orig: true, bgo: true } };
    const b: Line = { t: 1, end: 3, text: 'мо|ре', tr: '', bg: { text: 'эй', tr: '' }, sync: { orig: [{ a: 1, b: 2 }, { a: 2, b: 3 }] }, approved: { bgo: true } };
    const r = success(mergeAdjacentLine([a, b], 0, 1, 'bgo'));
    expect(r.lines[0].sync!.orig).toEqual([{ a: null, b: null }, ...b.sync!.orig!]);
    expect(r.lines[0].sync!.bgo).toEqual([...a.sync!.bgo!, { a: null, b: null }]);
    expect(r.lines[0].sync!.bg).toBeUndefined();
    expect(r.lines[0].bg).toEqual({ text: 'эхо эй', tr: 'echo' });
    expect(r.lines[0].approved).toEqual({ bgo: true });
    expect([r.lines[0].t, r.lines[0].end]).toEqual([1, 10]);
  });

  it('keeps overlap, crossed times, exact decimals and default v1 equivalence', () => {
    const a: Line = { t: 8, end: 10, text: 'мо|ре', tr: '', sync: { orig: [{ a: 8, b: 9 }, { a: 8.5, b: 10 }] } };
    const b: Line = { t: 1, end: 4, text: 'позже', tr: '', agent: 'v1', sync: { orig: [{ a: .123456, b: 12.654321 }] } };
    const r = success(mergeAdjacentLine([a, b], 1, -1, 'orig'));
    expect(r.lines[0].text).toBe('мо|ре позже');
    expect(r.lines[0].sync!.orig).toEqual([...a.sync!.orig!, ...b.sync!.orig!]);
    expect([r.lines[0].t, r.lines[0].end]).toEqual([.123456, 12.654321]);
    expect(r.lines[0].agent).toBeUndefined();
  });

  it('rejects conflicting agents and every right section, including matching labels', () => {
    const input = pair(); input[1].agent = 'v1000';
    expect(mergeAdjacentLine(freeze(input), 0, 1, 'orig')).toHaveProperty('error');
    for (const sec of ['Припев', 'Куплет']) {
      const xs = pair(); xs[1].sec = sec;
      expect(mergeAdjacentLine(freeze(xs), 1, -1, 'orig')).toHaveProperty('error');
    }
  });

  it.each([-1, .5, NaN, 2])('rejects invalid line index %s', i => {
    expect(mergeAdjacentLine(freeze(pair()), i, 1, 'orig')).toHaveProperty('error');
    expect(splitLineAtWord(freeze(pair()), i, 1, 'orig', cuts)).toHaveProperty('error');
  });

  it('rejects missing neighbours and invalid direction', () => {
    expect(mergeAdjacentLine(pair(), 0, -1, 'orig')).toHaveProperty('error');
    expect(mergeAdjacentLine(pair(), 1, 1, 'orig')).toHaveProperty('error');
    expect(mergeAdjacentLine(pair(), 0, 0 as 1, 'orig')).toHaveProperty('error');
  });

  it('handles empty selected layers and empty contributors without granting approval', () => {
    const input: Line[] = [
      { t: 0, end: 2, text: 'one', tr: '', approved: { orig: true, tr: true } },
      { t: 3, end: 4, text: '', tr: '', bg: { text: 'hey', tr: '' } },
    ];
    const r = success(mergeAdjacentLine(input, 1, -1, 'orig'));
    expect(r.k).toBe(0);
    expect(r.lines[0].approved).toEqual({ orig: true });
    expect(r.lines[0].sync).toBeUndefined();
    expect(success(mergeAdjacentLine(input, 1, -1, 'tr')).k).toBe(0);
  });

  it('validates the right line too and leaves unrelated lines and lyric order intact', () => {
    const input = pair(); input[1].sync!.orig = [];
    expect(mergeAdjacentLine(input, 0, 1, 'orig')).toHaveProperty('error');
    const neighbour: Line = { t: 100, end: 101, text: 'unrelated', tr: '', sec: 'Other' };
    const r = success(mergeAdjacentLine(freeze([neighbour, ...pair(), neighbour]), 2, -1, 'orig'));
    expect(r.at).toBe(1); expect(r.lines[0]).toEqual(neighbour); expect(r.lines[2]).toEqual(neighbour);
    r.lines[0].text = 'changed'; expect(neighbour.text).toBe('unrelated');
  });
});

describe('structural input validation', () => {
  it.each([
    (l: Line) => { l.sync!.tr = []; },
    (l: Line) => { l.sync!.tr = null as never; },
    (l: Line) => { l.sync!.tr = {} as never; },
    (l: Line) => { l.sync = [] as never; },
    (l: Line) => { l.sync!.orig = new Array(4); },
    (l: Line) => { l.sync!.orig![0] = null as never; },
    (l: Line) => { l.sync!.orig![0].a = NaN; },
    (l: Line) => { l.sync!.orig![0].a = undefined as never; },
    (l: Line) => { l.sync!.orig![0].b = Infinity; },
    (l: Line) => { l.sync!.orig![0].a = -1; },
    (l: Line) => { l.sync!.orig![0].b = 1; },
    (l: Line) => { l.t = -1; },
    (l: Line) => { l.end = l.t; },
    (l: Line) => { l.t = NaN; },
    (l: Line) => { l.end = Infinity; },
    (l: Line) => { l.agent = 'v3' as never; },
  ])('rejects invalid touched data atomically', corrupt => {
    const source = line(); corrupt(source);
    const other: Line = { t: 15, end: 16, text: 'next', tr: '', agent: 'v2' };
    const input = freeze([source, other]), before = structuredClone(input);
    expect(splitLineAtWord(input, 0, 1, 'orig', cuts)).toHaveProperty('error');
    expect(mergeAdjacentLine(input, 0, 1, 'orig')).toHaveProperty('error');
    expect(input).toEqual(before);
  });

  it('rejects invalid layers', () => {
    expect(splitLineAtWord([line()], 0, 1, 'wrong' as Layer, cuts)).toHaveProperty('error');
    expect(mergeAdjacentLine([line(), line()], 0, 1, 'wrong' as Layer)).toHaveProperty('error');
  });
});
