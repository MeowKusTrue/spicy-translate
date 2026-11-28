import { expect, it } from 'vitest';
import { previewStatus } from '../src/core/previewStatus.ts';
import type { Line } from '../src/core/types.ts';

const line: Line = { t: 1, end: 5, text: 'кра|си|во два\u00a0слова', tr: '', bg: { text: 'echo', tr: '' } };
it('distinguishes missing, partial, auto draft and valid stored timing without requiring approval', () => {
  expect(previewStatus(line, 'orig')).toMatchObject({kind:'missing',total:4,marked:0});
  const full = [{a:1,b:2},{a:2,b:3},{a:3,b:4},{a:4,b:5}];
  expect(previewStatus({...line,sync:{orig:full}}, 'orig').kind).toBe('ready');
  expect(previewStatus({...line,sync:{orig:full.map(w=>({...w,g:1 as const,c:.9}))}}, 'orig').kind).toBe('autodraft');
  expect(previewStatus({...line,sync:{orig:[full[0],{a:null,b:null},full[2],full[3]]}}, 'orig')).toMatchObject({kind:'partial',marked:3});
});
it('does not call malformed or mismatched timings ready, including approved but incomplete text', () => {
  for(const orig of [[{a:1,b:2}], [{a:NaN,b:2},{a:-1,b:3},{a:3,b:3},{a:4,b:Infinity}]])
    expect(previewStatus({...line,approved:{orig:true},sync:{orig}}, 'orig').kind).toBe('missing');
  expect(previewStatus(line,'bgo')).toMatchObject({kind:'missing',total:1});
  expect(previewStatus(line,'tr').label).toBe('Нет текста на дорожке');
});
it('explains computed preview timing separately from stored automatic timing', () => {
  expect(previewStatus(line,'orig').hint).toContain('только для превью');
  expect(previewStatus({...line,sync:{bgo:[{a:1,b:3,g:1}]}},'bgo').hint).toBe('Проверь тайминги на слух.');
});
