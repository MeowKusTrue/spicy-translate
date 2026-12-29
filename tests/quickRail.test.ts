import { expect, it } from 'vitest';
import { RAIL_DEFAULT, moveRailItem, readRail } from '../src/core/quickRail.ts';

it('keeps a saved panel, drops unknown and repeated commands', () => {
  expect(readRail('{"side":"right","labels":false,"items":["b","gone","a","b"]}', ['a', 'b'])).toEqual({ side: 'right', labels: false, items: ['b', 'a'] });
  expect(readRail('{"items":[]}', ['a'])).toEqual({ side: 'left', labels: true, items: [] });
});
it('falls back to the default panel for a broken value', () => {
  for (const raw of [null, '', 'broken', '[]', '{"side":"right"}']) expect(readRail(raw, ['a'])).toEqual(RAIL_DEFAULT);
});
it('moves a command by one place and stays inside the list', () => {
  expect(moveRailItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
  expect(moveRailItem(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
});
