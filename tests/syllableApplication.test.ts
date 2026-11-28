import { beforeEach, expect, it, vi } from 'vitest';
import type { Layer, Line } from '../src/core/types.ts';

const mock = vi.hoisted(() => ({
  state: {lines: [] as Line[], sylMem:true},
  storage: new Map([['sylDict', JSON.stringify({малина:[2,4]})]]),
}));
vi.mock('../src/state.ts', () => ({
  S: mock.state, emit: vi.fn(), toast: vi.fn(),
  ls: {get: (key:string, fallback:string) => mock.storage.get(key) ?? fallback, set: (key:string,value:string) => mock.storage.set(key,value)},
  layerText: (line:Line, layer:Layer) => layer === 'orig' ? line.text : layer === 'tr' ? line.tr : layer === 'bgo' ? line.bg?.text || '' : line.bg?.tr || '',
  setText: (i:number, layer:Layer, text:string) => {
    const line = mock.state.lines[i];
    if (layer === 'orig') line.text = text;
    else if (layer === 'tr') line.tr = text;
    else if (line.bg) line.bg[layer === 'bgo' ? 'text' : 'tr'] = text;
  },
}));
import { learnAndSpread, spreadSplits, SYL } from '../src/syllables.ts';

beforeEach(() => {
  mock.state.sylMem = true;
  for (const key of Object.keys(SYL)) delete SYL[key];
  SYL.малина = [2,4];
  mock.state.lines = [{t:1,end:3,text:'Малина',tr:'малина',bg:{text:'малина',tr:'малина'},sync:{orig:[{a:1,b:3}]}}];
});
it('does not apply remembered splits during load or ordinary text application, even with legacy memory enabled', () => {
  const before = structuredClone(mock.state.lines);
  expect(spreadSplits()).toBe(0);
  expect(mock.state.lines).toEqual(before);
});
it('learning a manual split does not split other occurrences or layers', () => {
  const before = structuredClone(mock.state.lines);
  learnAndSpread('ма|лина');
  expect(SYL.малина).toEqual([2]);
  expect(mock.state.lines).toEqual(before);
});
it('applies remembered splits only for explicitly requested words and preserves protected layers', () => {
  mock.state.lines[0].approved = {tr:true};
  expect(spreadSplits(new Set(['груша']))).toBe(0);
  expect(spreadSplits(new Set(['малина']))).toBe(3);
  expect(mock.state.lines[0].text).toBe('Ма|ли|на');
  expect(mock.state.lines[0].tr).toBe('малина');
  const spans = mock.state.lines[0].sync!.orig!;
  expect(spans).toHaveLength(3);
  expect([spans[0].a,spans[2].b]).toEqual([1,3]);
  expect(spans.every((w,k) => w.b! > w.a! && (!k || w.a === spans[k-1].b))).toBe(true);
});
