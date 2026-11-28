import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mock=vi.hoisted(()=>({time:20}));
vi.mock('../src/audio.ts',()=>({now:()=>mock.time,subscribeSeek:()=>()=>{}}));
vi.mock('../src/waveform/peaks.worker.ts?worker&inline',()=>({default:class {}}));
vi.mock('../src/waveform/spec.worker.ts?worker&inline',()=>({default:class {}}));

function canvas() {
  const ctx={fillRect:vi.fn(),drawImage:vi.fn(),fillText:vi.fn()} as any;
  const proxy=new Proxy(ctx,{get:(obj,key)=>key in obj?obj[key]:()=>{}});
  return {width:0,height:0,clientWidth:800,clientHeight:280,getContext:()=>proxy,ctx};
}
let wave:ReturnType<typeof canvas>, renderer:typeof import('../src/waveform/wave.ts');
beforeEach(async()=>{
  vi.resetModules(); mock.time=20;wave=canvas();
  vi.stubGlobal('document',{createElement:()=>canvas(),getElementById:(id:string)=>id==='wave'?wave:null});
  vi.stubGlobal('window',{devicePixelRatio:1});
  // Reuse the current state module after resetModules so the renderer sees the same project.
  const {S:state}=await import('../src/state.ts');
  Object.assign(state,{dock:true,playing:true,duration:120,lines:[],ver:state.ver+1,layer:'orig'});
  renderer=await import('../src/waveform/wave.ts');
  renderer.W.peaks=new Float32Array(24000).fill(.5); renderer.W.start=0;renderer.W.follow=true;
});
afterEach(()=>vi.unstubAllGlobals());

it('reuses the oversized audio raster across continuous follow frames instead of rescanning peaks every frame',()=>{
  renderer.drawWaveFrame();
  const audio=wave.ctx.drawImage.mock.calls.find((args:unknown[])=>args.length===9)![0] as ReturnType<typeof canvas>;
  const writes=audio.ctx.fillRect.mock.calls.length;
  expect(audio.width).toBe(wave.width*2);expect(writes).toBe(1600);
  for(let n=0;n<90;n++){mock.time+=1/60;renderer.drawWaveFrame();}
  expect(audio.ctx.fillRect).toHaveBeenCalledTimes(writes);
  expect((mock.time-renderer.W.start)*renderer.W.px).toBeCloseTo(400,7);
});

it('invalidates audio pixels when the source or zoom changes',()=>{
  renderer.drawWaveFrame();
  const audio=wave.ctx.drawImage.mock.calls.find((args:unknown[])=>args.length===9)![0] as ReturnType<typeof canvas>;
  const writes=audio.ctx.fillRect.mock.calls.length;
  renderer.W.peaks=new Float32Array(24000).fill(.1); renderer.drawWaveFrame();
  expect(audio.ctx.fillRect).toHaveBeenCalledTimes(writes*2);
  renderer.W.px*=2;renderer.drawWaveFrame();
  expect(audio.ctx.fillRect).toHaveBeenCalledTimes(writes*3);
});
