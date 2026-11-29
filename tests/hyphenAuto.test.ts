import { expect, it } from 'vitest';
import { attachPunctuation, punctuationLine, punctuationTrack } from '../src/core/punctuation.ts';
import { importLyrics, parseTTML } from '../src/core/import.ts';
import { buildTTML } from '../src/core/export.ts';
import { textDraftLine } from '../src/core/textDraft.ts';

it('always splits letter hyphens once, preserving existing syllables and punctuation', () => {
  const text = 'Так-как Кис-кисунь а-а-а ко|рабль из‐за кто‑то — вот - так 1-2';
  const expected = 'Так-|как Кис-|кисунь а-|а-|а ко|рабль из‐|за кто‑|то — вот - так 1-2';
  expect(attachPunctuation(text)).toBe(expected);
  expect(attachPunctuation(expected)).toBe(expected);
  expect(attachPunctuation('а|-а|-а')).toBe('а-|а-|а');
});

it('splits only the affected time span and preserves adjacent words and existing splits', () => {
  const sync = [{a:1,b:2,c:.9},{a:3,b:5,g:1 as const},{a:6,b:7}];
  const fixed = punctuationTrack('до Так-как после',sync);
  expect(fixed.text).toBe('до Так-|как после');
  expect(fixed.sync?.[0]).toEqual(sync[0]); expect(fixed.sync?.at(-1)).toEqual(sync[2]);
  expect(fixed.sync?.[1].a).toBe(3); expect(fixed.sync?.[2].b).toBe(5);
  expect(fixed.sync?.[1].b).toBe(fixed.sync?.[2].a);
  expect(fixed.sync?.[1].g).toBe(1);
  const ready = [{a:1,b:1.2},{a:1.8,b:3}];
  expect(punctuationTrack('Так-|как',ready).sync).toEqual(ready);
});

it('normalizes input, imported old projects and TTML on both vocals without losing line timing', () => {
  const line = {t:1,end:5,text:'Так-как',tr:'',bg:{text:'Кис-кисунь',tr:''},
    sync:{orig:[{a:1,b:3}],bgo:[{a:3,b:5}]}};
  expect(importLyrics('Так-как').lines[0].text).toBe('Так-|как');
  expect(textDraftLine(line,'orig','Так-как').text).toBe('Так-|как');
  const fixed = punctuationLine(line);
  expect(fixed.bg?.text).toBe('Кис-|кисунь'); expect(fixed.t).toBe(1); expect(fixed.end).toBe(5);
  expect(line.text).toBe('Так-как');
  const parsed = parseTTML(buildTTML({lines:[line],mode:'original'}))[0];
  expect(parsed.text).toBe('Так-|как'); expect(parsed.bg?.text).toBe('Кис-|кисунь');
  expect(parsed.sync?.orig?.[0].a).toBe(1); expect(parsed.sync?.orig?.at(-1)?.b).toBe(3);
});
