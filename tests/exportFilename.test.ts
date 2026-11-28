import { describe, expect, it } from 'vitest';
import { exportFilename } from '../src/core/exportFilename.ts';

describe('export filenames', () => {
  it.each(['ttml', 'lrc', 'srt', 'spicy.json'])('omits a language suffix from %s exports', ext => {
    expect(exportFilename({ artist: 'Artist', title: 'Song', lang: 'ru' }, ext)).toBe(`Artist - Song.${ext}`);
  });
  it('keeps intentional parentheses in song titles and removes unsafe characters', () => {
    expect(exportFilename({ artist: 'AC/DC', title: 'Song (Live): "Yes"?' }, 'ttml')).toBe('ACDC - Song (Live) Yes.ttml');
  });
  it.each([
    [{ artist: '', title: '' }, 'lyrics.ttml'],
    [{ artist: ' ', title: 'Song' }, 'Song.ttml'],
    [{ artist: 'Artist', title: '' }, 'Artist.ttml'],
    [{ artist: '<>', title: '???' }, 'lyrics.ttml'],
  ])('uses useful names for incomplete metadata', (meta, expected) => {
    expect(exportFilename(meta, 'ttml')).toBe(expected);
  });
});
