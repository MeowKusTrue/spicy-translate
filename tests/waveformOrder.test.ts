import { beforeEach, expect, it, vi } from 'vitest';
import { S } from '../src/state.ts';

const mock = vi.hoisted(() => ({ wave: { drag: null as any, pend: null as any, snapAt: null }, up: null as null | (() => void) }));
vi.mock('../src/audio.ts', () => ({ now: vi.fn(), playWord: vi.fn(), seekTo: vi.fn() }));
vi.mock('../src/preview.ts', () => ({ buildPreview: vi.fn(), refreshPreviewLine: vi.fn() }));
vi.mock('../src/persist.ts', () => ({ scheduleSave: vi.fn() }));
vi.mock('../src/sync.ts', () => ({ fitLines: () => false, selectWord: vi.fn(), setLayer: vi.fn(), snap: vi.fn(), stepSel: vi.fn() }));
vi.mock('../src/agents.ts', () => ({ pickLine: vi.fn() }));
vi.mock('../src/lineEdit.ts', () => ({}));
vi.mock('../src/agentMenu.ts', () => ({}));
vi.mock('../src/contextMenu.ts', () => ({}));
vi.mock('../src/waveform/wave.ts', () => ({ W: mock.wave, requestWaveRender: vi.fn(), drawWave: vi.fn() }));
import { setupWave } from '../src/waveform/edit.ts';

beforeEach(() => {
  vi.stubGlobal('window', { addEventListener: (name: string, handler: () => void) => { if (name === 'mouseup') mock.up = handler; } });
  S.lines = [{ t: 30, end: 35, text: 'first', tr: '' }, { t: 1, end: 5, text: 'second', tr: '' }];
  S.sel = { i: 0, k: 0 }; S.picked.clear();
  mock.wave.drag = mock.wave.pend = null;
  setupWave({ style: {}, addEventListener: vi.fn() } as unknown as HTMLCanvasElement);
});

for (const type of ['ledge', 'line', 'lines', 'sec']) {
  it(`preserves source order and selection indices after a ${type} timing move crosses another phrase`, () => {
    const order = [...S.lines], selection = S.sel;
    mock.wave.drag = { type, i: 0, l: S.lines[0], ls: [S.lines[0]], onto: -1 };
    mock.up!();
    expect(S.lines[0]).toBe(order[0]); expect(S.lines[1]).toBe(order[1]);
    expect(S.sel).toBe(selection); expect(S.sel?.i).toBe(0);
    if (type === 'lines') expect([...S.picked]).toEqual([0]);
  });
}
