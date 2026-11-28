import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { recordVideo } from '../src/recording.ts';

let track: { stop: ReturnType<typeof vi.fn> }, context: FakeAudio, recorder: FakeRecorder;
let decode: Promise<{ duration: number }>;
let encoded: Blob;
class FakeAudio {
  state = 'running'; currentTime = 0; destination = {};
  close = vi.fn(() => { this.state = 'closed'; return Promise.resolve(); });
  resume = vi.fn(async () => {});
  decodeAudioData = vi.fn(() => decode);
  source = { connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), buffer: null, onended: null };
  analyser = { connect: vi.fn(), fftSize: 0, frequencyBinCount: 128, getByteFrequencyData: vi.fn() };
  monitor = { gain: { value: 1 }, connect: vi.fn() };
  recordingDestination = { stream: { getAudioTracks: () => [track], getTracks: () => [track] } };
  constructor() { context = this; }
  createBufferSource() { return this.source; }
  createAnalyser() { return this.analyser; }
  createGain() { return this.monitor; }
  createMediaStreamDestination() { return this.recordingDestination; }
}
class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive'; mimeType = 'video/webm';
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  constructor() { recorder = this; }
  start() { this.state = 'recording'; }
  stop = vi.fn(() => {
    this.state = 'inactive';
    queueMicrotask(() => { this.ondataavailable?.({ data: encoded }); this.onstop?.(); });
  });
}
const options = () => ({ audio: new Blob(['audio']), canvas: {
  width: 720, height: 1280,
  getContext: () => new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 10 }) : () => {} }),
  captureStream: () => ({ addTrack: vi.fn(), getTracks: () => [track] }),
} as unknown as HTMLCanvasElement,
  scene: { title: '', artist: '', lines: [] }, format: 'portrait' as const, start: 0, end: 1,
});
beforeEach(() => {
  track = { stop: vi.fn() }; decode = Promise.resolve({ duration: 2 });
  encoded = new Blob(['encoded audio + video']);
  vi.stubGlobal('AudioContext', FakeAudio); vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('document', { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1)); vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => { vi.unstubAllGlobals(); });
const ready = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

it.each([[0, 0], [.01 ** 2, .0001], [.3 ** 2, .09], [1, 1], [-1, 0], [2, 1], [NaN, 0], [undefined, 1]])(
  'applies monitor gain %s only to speakers, preserving full-level export', async (monitorGain, expected) => {
    const session = recordVideo({ ...options(), monitorGain }); await ready();
    expect(context.monitor.gain.value).toBeCloseTo(expected!, 10);
    expect(context.source.connect).toHaveBeenCalledExactlyOnceWith(context.analyser);
    expect(context.analyser.connect.mock.calls).toEqual([[context.recordingDestination], [context.monitor]]);
    expect(context.monitor.connect).toHaveBeenCalledExactlyOnceWith(context.destination);
    session.stop(); expect((await session.result).size).toBeGreaterThan(0);
    expect(context.close).toHaveBeenCalledOnce();
  },
);

it('returns the flushed recording on Stop and releases audio/tracks', async () => {
  const session = recordVideo(options()); await ready(); session.stop();
  expect((await session.result).size).toBeGreaterThan(0);
  expect(recorder.state).toBe('inactive'); expect(track.stop).toHaveBeenCalled();
  expect(context.close).toHaveBeenCalledOnce(); expect(context.source.disconnect).toHaveBeenCalledOnce();
  session.stop(); session.cancel(); expect(context.close).toHaveBeenCalledOnce();
});
it('cancels during decoding and ignores late completion', async () => {
  let decoded!: (value: { duration: number }) => void;
  decode = new Promise(resolve => { decoded = resolve; });
  const session = recordVideo(options()); await ready(); session.cancel();
  await expect(session.result).rejects.toThrow('отменена');
  decoded({ duration: 2 }); await ready();
  expect(context.source.start).not.toHaveBeenCalled(); expect(context.close).toHaveBeenCalledOnce();
});
it('cleans up when an encoder fails', async () => {
  const session = recordVideo(options()); await ready(); recorder.onerror?.();
  await expect(session.result).rejects.toThrow('кодировщика');
  expect(track.stop).toHaveBeenCalled(); expect(context.close).toHaveBeenCalledOnce();
});
it('reports invalid decoded clip ranges without starting audio', async () => {
  const session = recordVideo({ ...options(), end: 5 });
  await expect(session.result).rejects.toThrow('фрагмент');
  expect(context.source.start).not.toHaveBeenCalled(); expect(context.close).toHaveBeenCalledOnce();
});
it('rejects empty encoded files and still releases all resources', async () => {
  encoded = new Blob();
  const session = recordVideo(options()); await ready(); session.stop();
  await expect(session.result).rejects.toThrow('пустой файл');
  expect(context.close).toHaveBeenCalledOnce(); expect(track.stop).toHaveBeenCalled();
});
it('cancels recording on window hide instead of exporting frozen frames', async () => {
  const session = recordVideo(options()); await ready();
  const handler = vi.mocked(document.addEventListener).mock.calls.find(call => call[0] === 'visibilitychange')![1] as () => void;
  Object.assign(document, { hidden: true }); handler();
  await expect(session.result).rejects.toThrow('держите окно');
  expect(context.close).toHaveBeenCalledOnce(); expect(track.stop).toHaveBeenCalled();
});
