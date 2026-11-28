import { expect, it } from 'vitest';
import { lintExport, qaCheck, type Line } from '../src/core/index.ts';

it('checks backing-only words including invalid times and unmarked backing', () => {
  const line: Line = { t: 1, end: 4, text: '', tr: '', bg: { text: 'Йо да', tr: '' }, sync: { bgo: [{ a: 2, b: 1 }, { a: 2, b: Infinity }] } };
  const messages = qaCheck([line], 'original').map(x => x.msg);
  expect(messages.some(x => x.includes('бэк «Йо»') && x.includes('конец раньше'))).toBe(true);
  expect(messages.some(x => x.includes('бэк «да»') && x.includes('некорректное время'))).toBe(true);
  expect(qaCheck([{ ...line, sync: undefined }], 'original').some(x => x.msg.includes('бэк: слова не размечены'))).toBe(true);
});

it('reports invalid existing word times even when the rest of a line is unmarked', () => {
  const line: Line = { t: 1, end: 4, text: 'Раз два три', tr: '', sync: { orig: [{ a: 2, b: 1 }, { a: null, b: null }, { a: NaN, b: 4 }] } };
  expect(qaCheck([line], 'original').filter(x => x.sev === 'err')).toHaveLength(2);
});

it('reports invalid row bounds and handles separators without crashing or changing order', () => {
  const lines: Line[] = [{ t: 5, end: 2, text: '|', tr: '' }, { t: -1, end: 3, text: 'Раз', tr: '' }];
  const before = structuredClone(lines);
  const result = qaCheck(lines, 'original');
  expect(result.some(x => x.i === 0 && x.msg.includes('границы строки'))).toBe(true);
  expect(result.some(x => x.i === 1 && x.msg.includes('границы строки'))).toBe(true);
  expect(lines).toEqual(before);
  expect(() => lintExport({ lines, mode: 'original' })).not.toThrow();
});

it('checks actual chronological overlaps without suggesting a shift for reversed but disjoint rows', () => {
  const lines: Line[] = [{ t: 30, end: 35, text: 'Поздняя', tr: '' }, { t: 1, end: 11, text: 'Ранняя', tr: '' }];
  const overlaps = (rows: Line[]) => lintExport({ lines: rows, mode: 'original' }).filter(x => x.msg.startsWith('начинается раньше конца строки'));
  expect(overlaps(lines)).toEqual([]);
  const crossing = [{ ...lines[0] }, { ...lines[1], end: 32 }];
  const before = structuredClone(crossing), issues = overlaps(crossing);
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatchObject({ i: 0, msg: 'начинается раньше конца строки 2 на 2.00 с' });
  expect(issues[0].fix?.line).toMatchObject({ t: 32, end: 37, text: 'Поздняя' });
  expect(crossing).toEqual(before);
});
