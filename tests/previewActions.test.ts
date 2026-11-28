import { beforeEach, expect, it, vi } from 'vitest';
import type { Layer } from '../src/core/types.ts';
const mock = vi.hoisted(() => ({state:{},edit:{active:false},seek:vi.fn(),emit:vi.fn(),center:vi.fn()}));
vi.mock('../src/state.ts',()=>({S:mock.state,emit:mock.emit}));
vi.mock('../src/audio.ts',()=>({seekTo:mock.seek}));
vi.mock('../src/previewEdit.ts',()=>({PREVIEW_EDIT:mock.edit}));
vi.mock('../src/waveform/wave.ts',()=>({centerOnSel:mock.center}));
import { S } from '../src/state.ts';
import { choosePreviewWord, nextPreviewReview } from '../src/previewActions.ts';

beforeEach(()=>{
  vi.clearAllMocks();mock.edit.active=false;
  Object.assign(S,{sel:null,layer:'orig',editDraft:null,ver:7,undo:[],redo:[],meta:{title:'Unchanged'},lines:[
    {t:0,end:2,text:'ready',tr:'',sync:{orig:[{a:0,b:2}]}},
    {t:3,end:5,text:'no timing',tr:'',bg:{text:'echo',tr:''}},
    {t:7,end:9,text:'auto',tr:'',sync:{orig:[{a:7,b:9,g:1}]}},
  ]});
});
it('selection and seeking leave timings, protection, project metadata, undo and revision untouched',()=>{
  const before=structuredClone({lines:S.lines,meta:S.meta,undo:S.undo,redo:S.redo,ver:S.ver});
  S.lines.forEach(line=>Object.freeze(line));Object.freeze(S.lines);
  expect(choosePreviewWord(1,'bgo',0,3.25)).toBe(true);
  expect(S.sel).toEqual({i:1,k:0});expect(S.layer).toBe('bgo');
  expect(mock.seek).toHaveBeenCalledExactlyOnceWith(3.25);expect(mock.emit).toHaveBeenCalledOnce();
  expect(mock.center).not.toHaveBeenCalled();
  expect({lines:S.lines,meta:S.meta,undo:S.undo,redo:S.redo,ver:S.ver}).toEqual(before);
});
it.each([[-1,'orig',0,0],[99,'orig',0,0],[.5,'orig',0,0],[1,'orig',-1,3],[1,'orig',2,3],[1,'orig',.5,3],[1,'tr',0,3],[1,'invalid',0,3],[1,'orig',0,-1],[1,'orig',0,NaN],[1,'orig',0,Infinity]])('rejects invalid navigation (%s,%s,%s,%s)',(i,layer,k,time)=>{
  expect(choosePreviewWord(i as number,layer as Layer,k as number,time as number)).toBe(false);
  expect(S.sel).toBeNull();expect(mock.seek).not.toHaveBeenCalled();expect(mock.emit).not.toHaveBeenCalled();
});
it.each(['preview','edit'])('does not navigate while %s draft owns the editor',kind=>{
  if(kind==='preview')mock.edit.active=true;
  else S.editDraft={i:1,layer:'orig',line:S.lines[1],owner:'preview'};
  expect(choosePreviewWord(1,'orig',0,3)).toBe(false);expect(nextPreviewReview()).toBe(false);
  expect(mock.seek).not.toHaveBeenCalled();expect(mock.center).not.toHaveBeenCalled();
});
it('cycles real review items, uses stored/fallback clocks, and never fills missing timings',()=>{
  const before=structuredClone(S.lines);
  expect(nextPreviewReview()).toBe(true);expect(S.sel).toEqual({i:1,k:0});
  expect(mock.seek.mock.calls.at(-1)![0]).toBeGreaterThanOrEqual(3);
  expect(nextPreviewReview()).toBe(true);expect(S.sel).toEqual({i:1,k:1});
  expect(nextPreviewReview()).toBe(true);expect(S.sel).toEqual({i:2,k:0});expect(mock.seek).toHaveBeenLastCalledWith(7);
  expect(nextPreviewReview()).toBe(true);expect(S.sel).toEqual({i:1,k:0});
  expect(S.lines).toEqual(before);expect(mock.center).toHaveBeenCalledTimes(4);
});
it('reviews only the active layer and safely handles no work',()=>{
  S.layer='bgo';expect(nextPreviewReview()).toBe(true);expect(S.sel).toEqual({i:1,k:0});
  S.layer='tr';expect(nextPreviewReview()).toBe(false);
});
it('reviews an untimed translated backing inside its known original backing envelope',()=>{
  S.layer='bg'; S.sel=null;
  S.lines=[{t:0,end:20,text:'lead',tr:'',bg:{text:'эхо',tr:'an echo'},sync:{bgo:[{a:8,b:9}]}}];
  const before=structuredClone(S.lines);
  expect(nextPreviewReview()).toBe(true);
  expect(mock.seek).toHaveBeenLastCalledWith(8);
  expect(nextPreviewReview()).toBe(true);
  expect(mock.seek.mock.calls.at(-1)![0]).toBeGreaterThan(8);
  expect(mock.seek.mock.calls.at(-1)![0]).toBeLessThan(9);
  expect(S.lines).toEqual(before);
});
