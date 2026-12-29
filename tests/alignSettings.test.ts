import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  storage:new Map<string,string>(),
  state:{meta:{lang:'ru'},alignPanel:null as Record<string,any>|null,setup:null as unknown},
}));
vi.mock('../src/state.ts',()=>({S:mock.state,emit:vi.fn(),toast:vi.fn(),ls:{
  get:(key:string,fallback:string|null=null)=>mock.storage.get(key)??fallback,
  set:(key:string,value:unknown)=>{mock.storage.set(key,String(value));return true;},
}}));
vi.mock('../src/live.ts',()=>({checkServer:vi.fn(async()=>true)}));
vi.mock('../src/persist.ts',()=>({projectJSON:vi.fn(),scheduleSave:vi.fn(),snapshot:vi.fn()}));
vi.mock('../src/sync.ts',()=>({afterSyncChange:vi.fn(),snap:vi.fn()}));
vi.mock('../src/waveform/wave.ts',()=>({W:{multi:[]}}));
vi.mock('../src/projectSession.ts',()=>({session:{generation:0}}));
vi.mock('../src/audio.ts',()=>({pause:vi.fn()}));
vi.mock('../src/audioWorkflow.ts',()=>({cancelAudioWorkflow:vi.fn(),importVocalFile:vi.fn(),runAudioWorkflow:vi.fn()}));
const response=(value:unknown)=>new Response(JSON.stringify(value),{status:200});
beforeEach(()=>{
  vi.resetModules();mock.storage.clear();mock.state.alignPanel=null;mock.state.setup=null;mock.state.meta.lang='ru';
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>response(url.includes('/gpu')?{backend:'cuda',names:['GPU']}:{installed:true,backend:'cuda',running:false})));
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

it('keeps a selected install target when the modal closes and the module reloads',async()=>{
  let config=await import('../src/autoAlign.ts');await config.openAlignPanel();
  config.setAlignBackend('cpu');
  config.closeAlignPanel();await config.openAlignPanel();
  expect(mock.state.alignPanel!.pick).toBe('cpu');
  config.closeAlignPanel();vi.resetModules();config=await import('../src/autoAlign.ts');await config.openAlignPanel();
  expect(mock.state.alignPanel!.pick).toBe('cpu');
  expect(mock.state.alignPanel!.st.backend).toBe('cuda');
  expect(vi.mocked(fetch).mock.calls.every(([,init])=>!init?.method)).toBe(true);
});

it('retains manually selected models and search options through close and module reload',async()=>{
  let config=await import('../src/autoAlign.ts');
  const options={sep:'kim-vocal-2',asr:'large-v3',aligner:'mms',locateLines:true,passes:2,detectBack:false} as const;
  config.setModelOptions(options);await config.openAlignPanel();config.closeAlignPanel();
  vi.resetModules();config=await import('../src/autoAlign.ts');expect(config.modelOptions).toEqual(options);
});

it('presets reset all relevant options, follow the hardware, and never touch the install target',async()=>{
  let config=await import('../src/autoAlign.ts');
  config.setModelOptions({sep:'kim-vocal-2',asr:'large-v3',aligner:'mms',locateLines:true,passes:2});
  expect(config.currentAlignPreset('cuda')).toBeNull();
  config.setAlignBackend('dml');config.applyAlignPreset('cpu','cuda');expect(config.currentAlignPreset('cuda')).toBe('cpu');expect(config.backendSelection).toBe('dml');
  expect(config.modelOptions.passes).toBe(1);expect(config.modelOptions.locateLines).toBe(false);
  config.applyAlignPreset('balanced','cuda');expect(config.currentAlignPreset('cuda')).toBe('balanced');expect(config.modelOptions.aligner).toBe('song');
  config.applyAlignPreset('maximum','cuda');expect(config.currentAlignPreset('cuda')).toBe('maximum');
  expect(config.backendSelection).toBe('dml');
  expect(config.modelOptions).toEqual({sep:'roformer',asr:'large-v3',aligner:'song',locateLines:true,passes:3,detectBack:false});
  config.setModelOptions({passes:2});expect(config.currentAlignPreset('cuda')).toBeNull();
  vi.resetModules();config=await import('../src/autoAlign.ts');
  expect(config.modelOptions.passes).toBe(2);expect(config.backendSelection).toBe('dml');
  expect(JSON.parse(mock.storage.get('alignConfig')!).version).toBe(1);
  expect(fetch).not.toHaveBeenCalled();
});

it('old setup and GPU responses cannot overwrite a closed and reopened panel',async()=>{
  const config=await import('../src/autoAlign.ts');
  let oldSetup!:(value:ReturnType<typeof response>)=>void;
  vi.mocked(fetch).mockImplementationOnce(()=>new Promise(resolve=>{oldSetup=resolve;}) as Promise<Response>);
  const opening=config.openAlignPanel();config.closeAlignPanel();await config.openAlignPanel();
  const current=mock.state.alignPanel;
  oldSetup(response({installed:false,backend:'old',running:false}));await opening;
  expect(mock.state.alignPanel).toBe(current);expect(current!.st.backend).toBe('cuda');

  config.closeAlignPanel();let oldGpu!:(value:ReturnType<typeof response>)=>void;
  vi.mocked(fetch).mockImplementation(async(url)=>String(url).includes('/gpu')
    ? new Promise(resolve=>{oldGpu=resolve;}) as Promise<Response>
    : response({installed:true,backend:'cpu',running:false}) as Response);
  await config.openAlignPanel();config.closeAlignPanel();
  vi.mocked(fetch).mockImplementation(async(url)=>response(String(url).includes('/gpu')?{backend:'xpu',names:['New']}:{installed:true,backend:'cpu',running:false}) as Response);
  await config.openAlignPanel();await vi.waitFor(()=>expect(mock.state.alignPanel!.gpu?.backend).toBe('xpu'));
  oldGpu(response({backend:'cuda',names:['Old']}));await new Promise(resolve=>setTimeout(resolve,0));
  expect(mock.state.alignPanel!.gpu.backend).toBe('xpu');
});
