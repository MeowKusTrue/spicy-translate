import { describe, expect, it } from 'vitest';
import { advanceAudioProgress, audioProgressDetail, audioProgressPercent, audioStageFraction } from '../src/core/audioProgress.ts';
const plan=['upload','demucs','transcribe','align','cache'];
describe('combined audio progress',()=>{
 it('counts full recognition passes without showing completion after the first pass',()=>{
  expect(audioStageFraction({stage:'locate',pass:1,passTotal:3,done:4,total:4})).toBeCloseTo(1/3);
  expect(audioStageFraction({stage:'locate',pass:2,passTotal:3,done:2,total:4})).toBe(.5);
  expect(audioStageFraction({stage:'locate',pass:3,passTotal:3,done:4,total:4})).toBe(1);
 });
 it('normalizes actual retry-window counts across passes, including skipped passes',()=>{
  expect(audioStageFraction({stage:'recover',pass:1,passTotal:3,done:4,total:4})).toBeCloseTo(1/3);
  expect(audioStageFraction({stage:'recover',pass:2,passTotal:3,done:0,total:2})).toBeCloseTo(1/3);
  expect(audioStageFraction({stage:'recover',pass:2,passTotal:3,done:1,total:2})).toBe(.5);
  expect(audioStageFraction({stage:'recover',pass:3,passTotal:3,done:0,total:0})).toBe(1);
 });
 it('keeps progress monotonic and track counts separate when backing retries start',()=>{
  const plan=['upload','locate','align','recover','cache'];
  const orig=advanceAudioProgress(null,{stage:'recover',track:'orig' as const,pass:3,passTotal:3,done:2,total:2,resolved:4,unresolved:1,plan});
  const backing=advanceAudioProgress(orig,{stage:'recover',track:'bgo' as const,pass:1,passTotal:3,done:0,total:3,resolved:0,unresolved:3,plan});
  expect(audioProgressPercent(backing)).toBe(audioProgressPercent(orig));
  expect(backing.tracks?.orig?.resolved).toBe(4);
  expect(backing.tracks?.bgo?.resolved).toBe(0);
  expect(backing.done).toBe(0);expect(backing.total).toBe(3);
  const device=advanceAudioProgress(backing,{stage:'device',phase:'recover',done:0,total:0,plan});
  expect(audioProgressPercent(device)).toBe(audioProgressPercent(backing));
 });
 it('labels retry windows and proposals as distinct from applied changes or model bytes',()=>{
  const detail=audioProgressDetail({stage:'recover',track:'bgo',pass:2,passTotal:3,done:1,total:4,attempted:7,resolved:2,unresolved:3,candidates:2});
  expect(detail).toContain('Бэки');expect(detail).toContain('проход 2 из 3');
  expect(detail).toContain('проверены окна: 1 из 4');expect(detail).toContain('проверок всего: 7');
  expect(detail).toContain('строк с вариантами: 2');expect(detail).toContain('без варианта: 3');
  expect(detail).not.toContain('примен');
 });
 it('uses chunk counts when a stage only exposes a binary completion flag',()=>{
  expect(audioStageFraction({stage:'demucs',done:0,total:1,subDone:5,subTotal:10})).toBe(.5);
  expect(audioStageFraction({stage:'demucs',done:1,total:1,subDone:5,subTotal:10})).toBe(1);
 });
 it('prefers actual stage counters and does not count model bytes as recognized words',()=>{
  expect(audioStageFraction({stage:'transcribe',done:1,total:4,subDone:9,subTotal:10})).toBe(.25);
  expect(audioStageFraction({stage:'device',done:0,total:1,bytes:true,subDone:9,subTotal:10})).toBe(0);
 });
 it('retains completed separation when the next job loads recognition models',()=>{
  const separated=audioProgressPercent({stage:'demucs',done:1,total:1,plan});
  expect(audioProgressPercent({stage:'device',phase:'transcribe',done:0,total:0,plan,bytes:true,subDone:5,subTotal:10})).toBe(separated);
  expect(audioProgressPercent({stage:'transcribe',done:1,total:4,plan})).toBeGreaterThan(separated);
 });
 it('starts cached vocals directly at recognition without a separation stage',()=>{
  expect(audioProgressPercent({stage:'transcribe',done:0,total:4,plan:['upload','transcribe','align','cache']})).toBe(8);
 });
 it('does not invent progress when there is no counter or known phase',()=>{
  expect(audioProgressPercent({stage:'check',done:0,total:0,plan})).toBe(0);
  expect(audioStageFraction({stage:'align',done:-1,total:4})).toBe(0);
  expect(audioProgressPercent(null)).toBe(0);expect(audioStageFraction(null)).toBe(0);
 });
});
