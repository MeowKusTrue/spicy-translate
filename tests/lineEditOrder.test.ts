import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Line } from '../src/core/types.ts';

const mock = vi.hoisted(() => ({state:{
  lines:[] as Line[], picked:new Set<number>(), sel:null as {i:number;k:number}|null,
  duration:30, fitPad:{a:0,b:0}, meta:{mode:'original'}, pickAnchor:-1,
}, wave:{multi:[]}}));
vi.mock('../src/state.ts', () => ({
  S:mock.state, emit:vi.fn(), toast:vi.fn(), ls:{set:vi.fn()}, r3:(x:number)=>Math.round(x*1000)/1000,
  isBg:(l:string)=>l==='bg'||l==='bgo', isTr:(l:string)=>l==='tr'||l==='bg',
}));
vi.mock('../src/audio.ts', () => ({now:()=>4}));
vi.mock('../src/syllables.ts', () => ({learnAndSpread:vi.fn(),spreadSplits:vi.fn()}));
vi.mock('../src/preview.ts', () => ({buildPreview:vi.fn()}));
vi.mock('../src/persist.ts', () => ({scheduleSave:vi.fn()}));
vi.mock('../src/sync.ts', () => ({CH:{},afterSyncChange:vi.fn(),restore:vi.fn(),selectWord:vi.fn(),setLayer:vi.fn(),snap:vi.fn()}));
vi.mock('../src/waveform/wave.ts', () => ({W:mock.wave,drawWave:vi.fn(),laneY:vi.fn()}));
import { addLineAfter, copyLines, dropCopies, dropTimingOnto, duplicateLine, fitLines, pasteLines, shiftLines, shiftPicked } from '../src/lineEdit.ts';

beforeEach(() => {
  vi.useFakeTimers();
  mock.state.lines = [
    {t:8,end:10,text:'first',tr:'',sync:{orig:[{a:8,b:10}]}},
    {t:1,end:3,text:'second',tr:'',sync:{orig:[{a:1,b:3}]}},
    {t:5,end:7,text:'third',tr:'',sync:{orig:[{a:5,b:7}]}},
  ];
  mock.state.picked = new Set(); mock.state.sel = {i:0,k:0};
  vi.stubGlobal('navigator',{clipboard:{writeText:()=>Promise.resolve()}});
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const order = () => mock.state.lines.map(l => l.text);
it('adds a row immediately after its chosen lyric row even when times cross', () => {
  addLineAfter(0);
  expect(order()).toEqual(['first','','second','third']);
  expect(mock.state.sel).toEqual({i:0,k:0});
});
it('shifts all or later phrases without sorting existing rows or changing the selected row', () => {
  shiftLines(1000,true);
  expect(order()).toEqual(['first','second','third']);
  shiftLines(-5000);
  expect(order()).toEqual(['first','second','third']);
  expect(mock.state.sel).toEqual({i:0,k:0});
});
it('keeps selected rows and lyric order when a picked phrase crosses another', () => {
  mock.state.picked.add(2); shiftPicked(10000);
  expect(order()).toEqual(['first','second','third']);
  expect([...mock.state.picked]).toEqual([2]);
  expect(mock.state.lines[2].t).toBe(15);
});
it('inserts a duplicate immediately after its source rather than sorting the song', () => {
  duplicateLine(1);
  expect(order()).toEqual(['first','second','second','third']);
  expect(mock.state.sel).toEqual({i:2,k:0});
});
it('copies selected rows in lyric order and appends pasted copies without sorting existing rows', () => {
  mock.state.picked = new Set([2,0]); copyLines(); pasteLines(0);
  expect(order()).toEqual(['first','second','third','first','third']);
  expect(mock.state.sel).toEqual({i:3,k:0});
  expect([...mock.state.picked]).toEqual([3,4]);
});
it('appends dropped word copies without sorting existing rows', () => {
  dropCopies([{layer:'orig',w:'copy',a:0,b:1}]);
  expect(order()).toEqual(['first','second','third','copy']);
});
it('transfers timing without moving the destination row', () => {
  dropTimingOnto(mock.state.lines[0],2,0);
  expect(order()).toEqual(['first','second','third']);
  expect(mock.state.sel).toEqual({i:2,k:0});
  expect(mock.state.lines[2].t).toBe(0);
});
it('fits every phrase without sorting or changing the selected row', () => {
  mock.state.lines[0].sync!.orig![0] = {a:12,b:14};
  fitLines();
  expect(order()).toEqual(['first','second','third']);
  expect(mock.state.sel).toEqual({i:0,k:0});
  expect(mock.state.lines[0].t).toBe(12);
});
