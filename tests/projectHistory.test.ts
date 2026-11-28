import { describe, expect, it } from 'vitest';
import { recentProjects } from '../src/core/projectHistory.ts';
import type { Snap } from '../src/persist.ts';

const snap = (id: number, at: number, title = 'Song', artist = 'Artist'): Snap => ({
  id, at, title, artist, key: `${artist} - ${title}`, n: 1, tr: 0, reason: 'вручную',
  json: JSON.stringify({ v: 1, meta: { artist, title }, lines: [{ t: 0, end: 2, text: `version ${id}` }] }),
});

describe('recent projects', () => {
  it('shows one latest version per song while retaining every recoverable version', () => {
    const input = [snap(1, 10), snap(2, 30), snap(3, 20, 'Other'), snap(4, 40, ' SONG ', ' ARTIST ')];
    const before = JSON.stringify(input);
    const groups = recentProjects(input);
    expect(groups.map(g => g.latest.id)).toEqual([4, 3]);
    expect(groups[0].history.map(s => s.id)).toEqual([4, 2, 1]);
    expect(groups[1].history.map(s => s.id)).toEqual([3]);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('does not merge different artists or unrelated unnamed projects', () => {
    const groups = recentProjects([snap(1, 10), snap(2, 20, 'Song', 'Other'), snap(3, 30, '', ''), snap(4, 40, '', '')]);
    expect(groups.map(g => g.latest.id)).toEqual([4, 3, 2, 1]);
  });

  it('resolves equal timestamps by snapshot id and handles empty history', () => {
    expect(recentProjects([snap(1, 10), snap(2, 10)])[0].latest.id).toBe(2);
    expect(recentProjects([])).toEqual([]);
  });
});
