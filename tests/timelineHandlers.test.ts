import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { S } from '../src/state.ts';
import { timelineLaneGeometry } from '../src/core/timelineLanes.ts';

const mock = vi.hoisted(() => ({
  lanes: { m: 58, b: 42, l: 26 },
  wave: {
    drag: null as any, pend: null as any, snapAt: null, ctrl: false,
    start: 0, px: 100, showLines: true,
    G: { mY: 32, mH: 58, bY: 93, bH: 42, wY: 138, lY: 3, lH: 26, aEnd: 280 },
  },
}));
vi.mock('../src/audio.ts', () => ({ now: () => 0, play: vi.fn(), playWord: vi.fn(), seekTo: vi.fn() }));
vi.mock('../src/preview.ts', () => ({ buildPreview: vi.fn(), refreshPreviewLine: vi.fn() }));
vi.mock('../src/persist.ts', () => ({ scheduleSave: vi.fn() }));
vi.mock('../src/sync.ts', () => ({ fitLines: vi.fn(), selectWord: vi.fn(), setLayer: vi.fn(), snap: vi.fn(), stepSel: vi.fn() }));
vi.mock('../src/agents.ts', () => ({}));
vi.mock('../src/lineEdit.ts', () => ({ editing: () => false }));
vi.mock('../src/agentMenu.ts', () => ({}));
vi.mock('../src/contextMenu.ts', () => ({ closeContextMenu: vi.fn() }));
vi.mock('../src/waveform/wave.ts', () => ({
  W: mock.wave, LANES: mock.lanes, songLen: () => 100,
  requestWaveRender: vi.fn(), drawWave: vi.fn(), navigateTimeline: vi.fn(),
}));

import { setupMini, setupWave } from '../src/waveform/edit.ts';
import { play, seekTo } from '../src/audio.ts';
import { drawWave, navigateTimeline } from '../src/waveform/wave.ts';

let events: Map<string, (event: MouseEvent) => void>, storage: Map<string, string>;
function canvas(height = 280) {
  return {
    style: {}, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    getBoundingClientRect: () => ({ left: 100, top: 10, width: 800, height }),
  } as unknown as HTMLCanvasElement;
}
const mouse = (x: number, y = 0) => ({ clientX: x + 100, clientY: y + 10, button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }) as MouseEvent;

beforeEach(() => {
  vi.clearAllMocks(); events = new Map(); storage = new Map();
  const addEventListener = (name: string, handler: (event: MouseEvent) => void) => events.set(name, handler);
  const removeEventListener = (name: string) => events.delete(name);
  vi.stubGlobal('window', { addEventListener, removeEventListener });
  vi.stubGlobal('addEventListener', addEventListener); vi.stubGlobal('removeEventListener', removeEventListener);
  vi.stubGlobal('document', { getElementById: () => ({ clientWidth: 800 }) });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  Object.assign(mock.lanes, { m: 58, b: 42, l: 26 });
  Object.assign(mock.wave, { drag: null, pend: null, snapAt: null, start: 0, px: 100, showLines: true });
  S.playing = false; S.editDraft = null;
  S.lines = [{ t: 1, end: 3, text: 'one', tr: '', sync: { orig: [{ a: 1, b: 3 }] } }];
});
afterEach(() => vi.unstubAllGlobals());

describe('overview mouse handlers', () => {
  it('single click and dragging navigate without seeking or starting playback', () => {
    const cv = canvas(); setupMini(cv);
    cv.onmousedown!.call(cv, mouse(400));
    expect(navigateTimeline).toHaveBeenLastCalledWith(46);
    events.get('mousemove')!(mouse(600));
    expect(navigateTimeline).toHaveBeenLastCalledWith(71);
    events.get('mouseup')!(mouse(600));
    expect(events.has('mousemove')).toBe(false);
    expect(seekTo).not.toHaveBeenCalled(); expect(play).not.toHaveBeenCalled();
  });

  it('double click seeks before starting paused playback', () => {
    const cv = canvas(); setupMini(cv);
    cv.ondblclick!.call(cv, mouse(400));
    expect(seekTo).toHaveBeenCalledExactlyOnceWith(50);
    expect(play).toHaveBeenCalledTimes(1);
    expect(vi.mocked(seekTo).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(play).mock.invocationCallOrder[0]);
  });

  it('double click while playing only seeks and does not restart playback', () => {
    S.playing = true;
    const cv = canvas(); setupMini(cv);
    cv.ondblclick!.call(cv, mouse(200));
    expect(seekTo).toHaveBeenCalledExactlyOnceWith(25);
    expect(play).not.toHaveBeenCalled(); expect(S.playing).toBe(true);
  });
});

describe('lane resize mouse handlers', () => {
  for (const { which, showLines, height } of [
    { which: 'm', showLines: false, height: 280 },
    { which: 'b', showLines: false, height: 280 },
    { which: 'l', showLines: true, height: 180 },
  ] as const) {
    it(`resizing ${which} at height ${height} saves only that lane, with phrases ${showLines ? 'visible' : 'hidden'}`, () => {
      mock.wave.showLines = showLines;
      const renderGeometry = () => {
        mock.wave.G = timelineLaneGeometry(height, mock.lanes.m, mock.lanes.b, mock.lanes.l, showLines);
      };
      vi.mocked(drawWave).mockImplementation(renderGeometry); renderGeometry();
      const before = { ...mock.lanes }, lines = structuredClone(S.lines), undo = S.undo;
      const boundary = { m: mock.wave.G.bY, b: mock.wave.G.wY, l: mock.wave.G.mY }[which] - 1.5;
      const cv = canvas(height); setupWave(cv);
      cv.onmousedown!.call(cv, mouse(200, boundary));
      events.get('mousemove')!(mouse(200, boundary + 14));
      const resizedHeight = { m: mock.wave.G.mH, b: mock.wave.G.bH, l: mock.wave.G.lH }[which];
      events.get('mouseup')!(mouse(200, boundary + 14));
      expect(mock.lanes).toEqual({ ...before, [which]: resizedHeight });
      expect(JSON.parse(storage.get('lanes')!)).toEqual({ ...before, [which]: resizedHeight });
      expect(S.lines).toEqual(lines); expect(S.undo).toBe(undo);
      if (!showLines) {
        expect(mock.wave.G.lH).toBe(0);
        expect(timelineLaneGeometry(280, mock.lanes.m, mock.lanes.b, mock.lanes.l, true).lH).toBe(26);
      }
    });
  }
});
