import { describe, expect, it } from 'vitest';
import { recordingCue, recordingFilename, recordingMime, recordingRange, recordingSizes } from '../src/core/recording.ts';

describe('recording export helpers', () => {
  it('has exact social video aspect ratios', () => {
    expect(recordingSizes.portrait[0] / recordingSizes.portrait[1]).toBe(9 / 16);
    expect(recordingSizes.square[0]).toBe(recordingSizes.square[1]);
    expect(recordingSizes.landscape[0] / recordingSizes.landscape[1]).toBe(16 / 9);
  });
  it('rejects empty, reversed, non-finite and out-of-track clips', () => {
    for (const [start, end, duration] of [[0, 0, 5], [3, 2, 5], [-1, 3, 5], [0, 6, 5], [NaN, 3, 5], [0, Infinity, 5]])
      expect(() => recordingRange(start, end, duration)).toThrow();
    expect(recordingRange(1, 5, 5)).toEqual({ start: 1, end: 5 });
  });
  it('selects only supported containers and names the actual format', () => {
    expect(recordingMime(m => m === 'video/webm')).toBe('video/webm');
    expect(() => recordingMime(() => false)).toThrow();
    expect(recordingFilename('A:/B?', 'video/mp4;codecs=avc1')).toBe('AB.mp4');
    expect(recordingFilename(' ', 'video/webm')).toBe('Spicy-edit.webm');
  });
  it('shows timed lyrics with editor syllable/NBSP rules without mutating lines', () => {
    const lines = [{ t: 1, end: 3, text: 'кра|си|во два\u00a0слова', tr: 'so beau|tiful' }];
    const before = structuredClone(lines);
    expect(recordingCue(lines, 0)).toBeNull();
    expect(recordingCue(lines, 1)).toEqual({ text: 'красиво два\u00a0слова', translation: 'so beautiful' });
    expect(recordingCue(lines, 3)).toBeNull();
    expect(lines).toEqual(before);
  });
});
