import { beforeEach, expect, it, vi } from 'vitest';
import type { Line } from '../src/core/types.ts';

const mock = vi.hoisted(() => ({ audio: { duration: 0 } }));
// setLines owns state/duration; these modules require browser media and rendering at import time.
vi.mock('../src/audio.ts', () => ({ audio: mock.audio, pause: vi.fn(), seekTo: vi.fn(), clearVoiceAudio: vi.fn(), volumeGain: vi.fn() }));
vi.mock('../src/preview.ts', () => ({ buildPreview: vi.fn() }));
vi.mock('../src/cover.ts', () => ({ restoreCover: vi.fn() }));
vi.mock('../src/syllables.ts', () => ({ spreadSplits: vi.fn() }));
vi.mock('../src/persist.ts', () => ({ idbGet: vi.fn(), idbPut: vi.fn(), restoreProject: vi.fn(), saveProject: vi.fn(), snapshot: vi.fn(), trackKey: vi.fn() }));
vi.mock('../src/sync.ts', () => ({ CH: {}, selectWord: vi.fn() }));
vi.mock('../src/audioCache.ts', () => ({ clearLastOriginalReference: vi.fn(), persistOriginalAudio: vi.fn(), restoreCachedVoice: vi.fn() }));
vi.mock('../src/waveform/wave.ts', () => ({ W: {}, buildPeaks: vi.fn(), clearProjectWave: vi.fn(), clearVoiceWave: vi.fn(), drawWave: vi.fn() }));

import { S } from '../src/state.ts';
import { loadManual, setLines } from '../src/load.ts';

beforeEach(() => {
  S.lines = []; S.hasAudio = false; S.duration = 0; S.sel = null;
  S.meta.mode = 'original'; mock.audio.duration = 0;
});

it('keeps playback long enough for every imported LRC row without reordering the lyrics', () => {
  loadManual('[00:30.00]Late\n[00:01.00]Early', 'song.lrc');
  expect(S.lines.map(l => [l.text, l.t, l.end])).toEqual([['Late', 30, 35], ['Early', 1, 11]]);
  expect(S.duration).toBe(37);
});

it('uses the furthest end even when it belongs to a middle row starting earlier', () => {
  const lines: Line[] = [
    { t: 30, end: 35, text: 'Late', tr: '' },
    { t: 5, end: 90, text: 'Long', tr: '' },
    { t: 1, end: 11, text: 'Early', tr: '' },
  ];
  const before = structuredClone(lines);
  setLines(lines, 0);
  expect(S.duration).toBe(92);
  expect(S.lines).toEqual(before);
  expect(lines).toEqual(before);
});

it('still includes a longer declared duration and attached audio duration', () => {
  const lines: Line[] = [{ t: 1, end: 5, text: 'Short', tr: '' }];
  setLines(lines, 120);
  expect(S.duration).toBe(120);
  S.hasAudio = true; mock.audio.duration = 150;
  setLines(lines, 120);
  expect(S.duration).toBe(150);
});

it('keeps an empty project at zero instead of adding lyric padding', () => {
  setLines([], 0);
  expect(S.duration).toBe(0);
});
