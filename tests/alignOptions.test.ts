import { expect, it } from 'vitest';
import { alignPresetMatch, alignPresetOptions, readAlignConfig, recommendedAlignOptions } from '../src/core/alignOptions.ts';
import type { AlignOptions } from '../src/core/autoAlign.ts';

it('maximum quality is a complete language-aware profile, never backing discovery',()=>{
  for(const [lang,aligner] of [['ru','song'],['en','song'],['fr','mms'],['kk','mms']]) {
    expect(alignPresetOptions('maximum',lang)).toEqual({sep:'roformer',asr:'large-v3',aligner,locateLines:true,passes:3,detectBack:false});
  }
});
it('preset matching compares every relevant field rather than just the ASR model',()=>{
  const balanced=alignPresetOptions('balanced','ru');
  const differences:Partial<AlignOptions>[]=[{sep:'roformer'},{asr:'large-v3'},{aligner:'mms'},{locateLines:true},{passes:3},{detectBack:true}];
  for(const change of differences) expect(alignPresetMatch({...balanced,...change},'ru','auto')).toBeNull();
  expect(alignPresetMatch(balanced,'ru','cpu')).toBe('cpu');
  expect(alignPresetMatch(balanced,'ru','auto')).toBe('balanced');
  expect(alignPresetMatch(alignPresetOptions('maximum','ru'),'ru','cpu')).toBe('maximum');
});
it('migrates old manually chosen models without resetting newer options or enabling backing discovery',()=>{
  const old={sep:'kim-vocal-2',asr:'large-v3',aligner:'mms',locateLines:true,passes:2,detectBack:true};
  const migrated=readAlignConfig(null,JSON.stringify(old));
  expect(migrated).toEqual({version:1,backend:'auto',options:{...old,detectBack:false}});
  expect(readAlignConfig(JSON.stringify({...migrated,backend:'xpu'}),null)).toEqual({...migrated,backend:'xpu'});
});
it('supplies safe defaults for malformed, future or older incomplete settings',()=>{
  const defaults=alignPresetOptions('balanced','ru');
  for(const raw of ['broken','null','[]','"text"','{"version":99,"backend":"cuda"}']) {
    expect(readAlignConfig(raw,null)).toEqual({version:1,options:defaults,backend:'auto'});
  }
  expect(readAlignConfig(null,'{"asr":"large-v3"}').options).toEqual({...defaults,asr:'large-v3'});
  expect(readAlignConfig('{"version":1,"backend":"invalid","options":null}',null)).toEqual({version:1,options:defaults,backend:'auto'});
});
it('choosing a recommendation resets previous search/recovery settings coherently',()=>{
  expect(recommendedAlignOptions('cuda','fr')).toEqual({sep:'roformer',asr:'turbo',aligner:'mms',locateLines:false,passes:1,detectBack:false});
});
