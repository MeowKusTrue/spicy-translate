import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addBacking, alignArgs, alignOptions, backingCandidates, recommendedModels, wordAlignmentScope, prepareWordAlignment, mergeWordAlignment, alignmentSelection, alignmentCandidates } from '../src/core/autoAlign.ts';
import type { Line } from '../src/core/types.ts';

describe('auto alignment models and backing import', () => {
  it('requires explicit valid pass count and forwards only bounded pass/layer CLI options', () => {
    expect(alignOptions().passes).toBe(1);
    for (const passes of [0,4,-1,2.5,'3',NaN]) expect(alignOptions({passes} as never).passes).toBe(1);
    expect(alignOptions({passes:3}).passes).toBe(3);
    expect(alignArgs(new URLSearchParams('passes=3&layers=bgo'))).toEqual(['--sep','htdemucs','--asr','turbo','--aligner','w2v','--passes','3','--layers','bgo']);
    expect(alignArgs(new URLSearchParams('passes=999&layers=--force'))).not.toContain('--passes');
    expect(alignArgs(new URLSearchParams('passes=999&layers=--force'))).not.toContain('--layers');
  });
  it('keeps original and backing proposals separately on the same row, ignoring other supplied layers', () => {
    const before: Line[] = [{t:0,end:4,text:'lead',tr:'перевод',bg:{text:'echo',tr:'эхо'},sync:{tr:[{a:1,b:2}],bg:[{a:2,b:3}]}}];
    const orig={row:0,layer:'orig',line:{...before[0],sync:{orig:[{a:.5,b:1,g:1}]}}};
    const bgo={row:0,layer:'bgo',line:{...before[0],tr:'evil',sync:{orig:[{a:99,b:100}],bgo:[{a:2,b:3,g:1}],tr:[{a:99,b:100}]}}};
    const got=alignmentCandidates([orig,bgo,bgo,{...bgo,layer:'tr'}],before,null);
    expect(got.map(c=>c.layer)).toEqual(['orig','bgo']);
    expect(got[1].line.sync).toEqual({bgo:[{a:2,b:3,g:1}]});
    const applied=mergeWordAlignment(before[0],got[1].line,before[0])!;
    expect(applied.text).toBe('lead');expect(applied.bg).toEqual(before[0].bg);
    expect(applied.sync?.orig).toEqual(before[0].sync?.orig);
    expect(applied.sync?.tr).toEqual(before[0].sync?.tr);expect(applied.sync?.bg).toEqual(before[0].sync?.bg);
    expect(alignmentCandidates([{...bgo,line:{...bgo.line,bg:{text:'new text',tr:''}}}],before,null)).toEqual([]);
    expect(alignmentCandidates([bgo],[{...before[0],approved:{bgo:true}}],null)).toEqual([]);
  });
  it('scopes existing-backing requests and forced reruns without releasing original protection',()=>{
    const lines:Line[]=[{t:0,end:2,text:'lead',tr:'',bg:{text:'echo',tr:''},approved:{orig:true,bgo:true}}];
    expect(prepareWordAlignment(lines,true,null,['bgo'])[0].approved).toEqual({orig:true});
    expect(lines[0].approved).toEqual({orig:true,bgo:true});
    expect(wordAlignmentScope(lines,['bgo'])).toEqual({pending:0,protectedLayers:1});
  });
  it('sanitizes new backing drafts without trusting worker originals, approval or translations',()=>{
    const got=backingCandidates([{t:1,end:2,text:'evil lead',tr:'evil',approved:{bgo:true},bg:{text:' echo ',tr:'evil'},sync:{bgo:[{a:1,b:2}]}}]);
    expect(got).toEqual([{t:1,end:2,text:'',tr:'',bg:{text:'echo',tr:''},sync:{bgo:[{a:1,b:2,g:1}]}}]);
    expect(backingCandidates([{t:-1,end:2,bg:{text:'bad'}},{t:1,end:2,bg:{text:42}}])).toEqual([]);
  });
  it('adding reviewed backing preserves existing lyric order even with crossed timings', () => {
    const lines: Line[] = [{t:8,end:9,text:'first',tr:''},{t:1,end:2,text:'second',tr:''}];
    const candidate: Line = {t:3,end:4,text:'',tr:'',bg:{text:'echo',tr:''}};
    expect(addBacking(lines,[candidate]).slice(0,2)).toEqual(lines);
    expect(addBacking(lines,[])).toEqual(lines);
  });
  it('restricts recovery proposals to requested matching rows and original timing only', () => {
    const before: Line[] = [{t:0,end:3,text:'one word',tr:'translation',sync:{tr:[{a:0,b:3}]}}, {t:3,end:6,text:'other word',tr:''}];
    const candidate = {row:0,line:{...before[0],tr:'corrupted',sync:{orig:[{a:.2,b:1,g:1},{a:1,b:2,g:1}],tr:[{a:99,b:100}]}}};
    const got = alignmentCandidates([candidate, candidate, {...candidate,row:-1}, {...candidate,row:1}], before, [0]);
    expect(got).toHaveLength(1);
    expect(got[0].line.tr).toBe('translation');
    const applied = mergeWordAlignment(before[0], got[0].line, before[0])!;
    expect(applied.sync?.tr).toEqual(before[0].sync?.tr);
    expect(alignmentCandidates([candidate], before, [1])).toEqual([]);
    expect(alignmentCandidates([{...candidate,line:{...candidate.line,text:'changed'}}], before, null)).toEqual([]);
    expect(alignmentCandidates([{row:0,line:{...before[0],sync:{orig:[{a:2,b:1}]}}}], before, null)).toEqual([]);
    expect(alignmentCandidates(null,before,null)).toEqual([]);
    const hand: Line = {...before[0],sync:{orig:[{a:0,b:1.5},{a:null,b:null}]}};
    expect(alignmentCandidates([candidate],[hand],null)).toEqual([]); // Preserving the hand word would overlap the proposed second word.
    const protectedLine: Line = {...before[0],approved:{orig:true}};
    expect(alignmentCandidates([candidate],[protectedLine],null)).toEqual([]);
    expect(alignmentCandidates([candidate],[protectedLine],null,true)).toHaveLength(1);
  });
  it('suggests a starting point for the selected hardware and song language', () => {
    expect(recommendedModels('cuda', 'ru')).toEqual({ sep: 'roformer', asr: 'turbo', aligner: 'song' });
    expect(recommendedModels('cpu', 'en')).toEqual({ sep: 'htdemucs', asr: 'turbo', aligner: 'w2v' });
    expect(recommendedModels('dml', 'fr')).toEqual({ sep: 'htdemucs', asr: 'turbo', aligner: 'mms' });
    expect(recommendedModels('xpu', 'ru').sep).toBe('htdemucs');
  });
  it('forwards supported models and backing recognition only', () => {
    expect(alignArgs(new URLSearchParams('sep=roformer&asr=large-v3&aligner=mms&detectBack=1&transcribe=1&lang=ru')))
      .toEqual(['--sep', 'roformer', '--asr', 'large-v3', '--aligner', 'mms', '--transcribe', '--detect-back', '--song-lang', 'ru']);
    expect(alignArgs(new URLSearchParams('sep=kim-vocal-2')))
      .toEqual(['--sep', 'kim-vocal-2', '--asr', 'turbo', '--aligner', 'w2v']);
    expect(alignArgs(new URLSearchParams('aligner=giga'))).toEqual(['--sep', 'htdemucs', '--asr', 'turbo', '--aligner', 'giga']);
    expect(alignArgs(new URLSearchParams('aligner=song'))).toEqual(['--sep', 'htdemucs', '--asr', 'turbo', '--aligner', 'song']);
    expect(alignArgs(new URLSearchParams('sep=../../file&asr=--force&aligner=evil&lang=--force&detectBack=true')))
      .toEqual(['--sep', 'htdemucs', '--asr', 'turbo', '--aligner', 'w2v']);
  });
  it('opts into locating known lyrics explicitly and rejects truthy strings', () => {
    expect(alignArgs(new URLSearchParams('locateLines=1'))).toContain('--locate-lines');
    expect(alignArgs(new URLSearchParams('locateLines=true'))).not.toContain('--locate-lines');
    expect(alignArgs(new URLSearchParams(''))).not.toContain('--locate-lines');
  });
  it('adds overlapping backing lines without changing lead, translation or hand timings; skips duplicates', () => {
    const lines: Line[] = [{ t: 1, end: 4, text: 'original', tr: 'перевод', sync: { orig: [{ a: 1, b: 4 }] }, bg: { text: 'эхо', tr: 'echo' } }];
    const original = structuredClone(lines);
    const c: Line = { t: 2, end: 3, text: '', tr: '', bg: { text: 'новый бэк', tr: '' }, sync: { bgo: [{ a: 2, b: 2.5, g: 1 }, { a: 2.5, b: 3, g: 1 }] } };
    const result = addBacking(lines, [c, c, { ...c, bg: { text: 'Э|ХО!', tr: '' } }, { ...c, end: NaN }]);
    expect(lines).toEqual(original);
    expect(result).toHaveLength(2); expect(result[0]).toEqual(lines[0]);
    expect(result[1].sync?.bgo).toEqual(c.sync?.bgo);
    expect(addBacking(result, [c])).toEqual(result);
  });
  it('keeps API versions aligned and packages the lyric locator', () => {
    const files = ['../server/index.ts', '../src/live.ts', '../scripts/launch.mjs', '../desktop/src-tauri/src/main.rs'];
    const versions = files.map(file => fs.readFileSync(new URL(file, import.meta.url), 'utf8').match(/(?:SERVER_API|API)(?::\s*u32)?\s*=\s*(\d+)/)?.[1]);
    expect(versions).not.toContain(undefined); expect(new Set(versions).size).toBe(1);
    const config = JSON.parse(fs.readFileSync(new URL('../desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
    expect(config.bundle.resources['../../experiments/auto-align/giga.py']).toBe('auto-align/giga.py');
    expect(config.bundle.resources['../../experiments/auto-align/song.py']).toBe('auto-align/song.py');
    expect(config.bundle.resources['../../experiments/auto-align/line_windows.py']).toBe('auto-align/line_windows.py');
  });
  it('allows the dialog command used by native confirmation in the desktop editor', () => {
    const c = JSON.parse(fs.readFileSync(new URL('../desktop/src-tauri/capabilities/editor.json', import.meta.url), 'utf8'));
    expect(c.permissions).toContain('dialog:allow-message');
    expect(c.windows).toContain('main');
  });
});


describe('word timing retry on already synced projects', () => {
  it('accepts timings for existing units without adding or removing syllable boundaries', () => {
    for (const text of ['Малина', 'Ма|ли|на', 'два\u00a0слова']) {
      const before: Line = {t:1,end:3,text,tr:''};
      const sync = text.includes('|') ? [{a:1,b:1.5,g:1 as const},{a:1.5,b:2,g:1 as const},{a:2,b:3,g:1 as const}] : [{a:1,b:3,g:1 as const}];
      const result: Line = {...before,sync:{orig:sync}};
      expect(mergeWordAlignment(before,result,before)?.text).toBe(text);
      expect(mergeWordAlignment(before,{...result,text:text + '|а'},before)).toBeNull();
      expect(before.sync).toBeUndefined();
    }
  });
  const line = (): Line => ({ t: 0, end: 3, text: 'Старые слова', tr: 'Translation', approved: {orig:true}, sync: {orig:[{a:0,b:1},{a:1,b:3}],tr:[{a:0,b:3}]} });
  const result = (): Line => ({t:0,end:3,text:'Старые слова',tr:'',sync:{orig:[{a:.3,b:1.2,g:1},{a:1.5,b:2.8,g:1}]}});
  it('identifies complete and protected layers rather than starting a silent no-op',()=>{
    expect(wordAlignmentScope([line()])).toEqual({pending:0,protectedLayers:1});
    expect(wordAlignmentScope([{t:0,end:3,text:'Новый текст',tr:''}])).toEqual({pending:1,protectedLayers:0});
  });
  it('unlocks only request copies and applies an explicitly confirmed replacement with translation intact',()=>{
    const before=line(), request=prepareWordAlignment([before],true);
    expect(before.approved?.orig).toBe(true); expect(request[0].approved).toBeUndefined();
    expect(request[0].sync!.orig!.every(w=>w.g)).toBe(true);
    expect(mergeWordAlignment(before,result(),before)).toBeNull();
    const next=mergeWordAlignment(before,result(),before,true)!;
    expect(next.sync!.orig).toEqual(result().sync!.orig);expect(next.sync!.tr).toEqual(before.sync!.tr);
    expect(next.tr).toBe(before.tr);expect(next.approved).toBeUndefined();expect(before.approved?.orig).toBe(true);
  });
  it('never applies a stale retry or unlocks a protected layer without valid timings',()=>{
    const before=line(), changed=structuredClone(before);changed.sync!.orig![0].b=.9;
    expect(mergeWordAlignment(changed,result(),before,true)).toBeNull();
    const bad=result();bad.sync!.orig![0].b=NaN;
    expect(mergeWordAlignment(before,bad,before,true)).toBeNull();
    expect(before.approved?.orig).toBe(true);
  });
  it('sends the full song for repeat context while protecting everything outside the selection',()=>{
    const lines: Line[]=[line(),line(),{...result(),approved:{bgo:true}}];
    const before=structuredClone(lines), request=prepareWordAlignment(lines,true,[1]);
    expect(request).toHaveLength(3);
    expect(request[0].approved).toEqual({orig:true,bgo:true});
    expect(request[0].sync).toEqual(lines[0].sync);
    expect(request[1].approved).toBeUndefined();expect(request[1].sync!.orig!.every(w=>w.g)).toBe(true);
    expect(request[2].approved).toEqual({orig:true,bgo:true});
    expect(request[2].sync).toEqual(lines[2].sync);
    expect(lines).toEqual(before);
  });
});

it('uses selected phrase rows or canvas words consistently and never treats a lone cursor as selection',()=>{
  expect(alignmentSelection(new Set(),[{i:18},{i:17},{i:18}],35)).toEqual([17,18]);
  expect(alignmentSelection(new Set([25,22]),[{i:17}],35)).toEqual([22,25]);
  expect(alignmentSelection(new Set(),[],35)).toBeNull();
});
