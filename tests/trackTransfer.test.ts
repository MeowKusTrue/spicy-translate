import { expect, it } from 'vitest';
import { swapVocalTracks, joinBoundaryWord } from '../src/core/trackTransfer.ts';
import { linkBacking } from '../src/core/backing.ts';
import type { Line } from '../src/core/types.ts';
const lines = ():Line[] => [{t:1,end:4,text:'Так-|как',tr:'because',agent:'v2',sec:'Припев',
 sync:{orig:[{a:1,b:1.5,c:.9},{a:2,b:3,g:1}],tr:[{a:1,b:3}]},approved:{orig:true}},
 {t:4,end:7,text:'дальше',tr:'',agent:'v2',sync:{orig:[{a:4,b:7}]}}];
it('round trips lead/backing including timing metadata, both languages and protection',()=>{
 const input=lines(), before=structuredClone(input), first=swapVocalTracks(input,0);
 if ('error'in first) throw Error(first.error);
 expect(first.lines[0].sync?.bgo).toEqual(input[0].sync?.orig);
 expect(first.lines[0].bg?.text).toBe(input[0].text); expect(first.lines[0].approved?.bgo).toBe(true);
 const back=swapVocalTracks(first.lines,0); if ('error'in back) throw Error(back.error);
 expect(back.lines).toEqual(input); expect(input).toEqual(before);
});
it('joins the whole syllabified word and retains every absolute span without changing word order',()=>{
 const input=lines(), before=structuredClone(input), r=joinBoundaryWord(input,0,1,'orig',1);
 if ('error'in r) throw Error(r.error);
 expect(r.lines[1].text).toBe('Так-|как дальше');
 expect(r.lines[1].sync?.orig).toEqual([...input[0].sync!.orig!,...input[1].sync!.orig!]);
 expect(r.lines[0].tr).toBe('because'); expect(r.lines[0].sync?.tr).toEqual(input[0].sync?.tr);
 expect(input).toEqual(before);
 expect('error'in joinBoundaryWord([{t:0,end:1,text:'до после',tr:''},...input],0,1,'orig',-1)).toBe(true);
});
it('transfers a backing to a chosen row including protection and rejects occupied targets',()=>{
 const input=lines(), swapped=swapVocalTracks(input,0); if ('error'in swapped) throw Error(swapped.error);
 // Section boundaries remain in place; lead conversion moved the translation too.
 delete swapped.lines[0].sec;
 const r=linkBacking(swapped.lines,0,1); if ('error'in r) throw Error(r.error);
 expect(r.lines[r.at].sync?.bgo).toEqual(input[0].sync?.orig);
 expect(r.lines[r.at].approved?.bgo).toBe(true);
 const occupied=lines();occupied[1].bg={text:'занято',tr:''};
 const from=structuredClone(swapped.lines);from[1].bg={text:'занято',tr:''};
 expect('error'in linkBacking(from,0,1)).toBe(true);
});
