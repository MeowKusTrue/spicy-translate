import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  state: { vol: .3, audioBlob: new Blob(['original']), hasAudio: false, vt: 0, vStart: 0, playing: false, rate: 1 },
  media: { volume: 1, preload: '' }, set: vi.fn(), emit: vi.fn(),
}));
vi.mock('../src/state.ts', () => ({ S: mock.state, ls: { set: mock.set }, emit: mock.emit }));
vi.mock('../src/preview.ts', () => ({ PV: { lastAct: -2 } }));
let playback: typeof import('../src/audio.ts');
beforeAll(async () => {
  vi.stubGlobal('document', { createElement: () => mock.media });
  playback = await import('../src/audio.ts');
});
beforeEach(() => { vi.clearAllMocks(); });

describe('playback volume', () => {
  it('gives low slider percentages fine gain control, with exact silence and unity', () => {
    for (const v of [0, .01, .02, .05, .1, .3, .57, 1]) {
      playback.setVolume(v);
      expect(mock.media.volume).toBeCloseTo(v * v, 10);
      expect(mock.state.vol).toBe(v);
      expect(mock.set).toHaveBeenLastCalledWith('vol', v);
    }
  });
  it('clamps invalid settings and preserves the original export bytes', async () => {
    const original = mock.state.audioBlob;
    for (const [input, expected] of [[-1, 0], [2, 1], [NaN, .3], [Infinity, .3]]) {
      playback.setVolume(input);
      expect(mock.state.vol).toBe(expected);
      expect(mock.media.volume).toBeCloseTo(expected * expected);
    }
    expect(mock.state.audioBlob).toBe(original);
    expect(await original.text()).toBe('original');
  });
  it('tracks explicit seeks even while paused or to the same timestamp', () => {
    const listener = vi.fn(), unsubscribe = playback.subscribeSeek(listener);
    playback.seekTo(10); playback.seekTo(10);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe(); playback.seekTo(12);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
