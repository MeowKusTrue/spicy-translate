import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  time: 0, next: null as null | (() => void), draw: vi.fn(),
  state: { dock: true, playing: true, hasAudio: false, duration: 120, voff: 0, loop: false, sel: null, ver: 0 },
  wave: { follow: true, drag: null as unknown, pend: null as unknown, flash: null, viewportDirty: false },
}));
vi.mock('../src/state.ts', () => ({ S: mock.state, revision: () => 0, viewWords: () => [] }));
vi.mock('../src/audio.ts', () => ({ now: () => 20 + mock.time / 1000, pause: vi.fn(), seekTo: vi.fn() }));
vi.mock('../src/preview.ts', () => ({ previewFrame: vi.fn() }));
vi.mock('../src/waveform/wave.ts', () => ({ W: mock.wave, drawWaveFrame: mock.draw }));
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); mock.time = 0; mock.wave.follow = true; mock.wave.pend = mock.wave.drag = null;
  vi.spyOn(performance, 'now').mockImplementation(() => mock.time);
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { mock.next = callback; });
  vi.stubGlobal('document', { getElementById: () => null, querySelectorAll: () => [] });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function frames() {
  const loop = await import('../src/loop.ts'); loop.startLoop();
  for (let i=0; i<12; i++) { mock.time += 1000/60; mock.next!(); }
}
it('renders continuous following at display cadence rather than every other frame', async () => {
  await frames(); expect(mock.draw).toHaveBeenCalledTimes(12);
});
it('retains the reduced drawing cadence when following is disabled or a gesture suspends it', async () => {
  mock.wave.follow = false; await frames(); expect(mock.draw.mock.calls.length).toBeLessThan(9);
});
it('suspends display-rate following for a pending pointer gesture', async () => {
  mock.wave.pend={type:'pan'}; await frames(); expect(mock.draw.mock.calls.length).toBeLessThan(9);
});
