import { describe, expect, it } from 'vitest';
import { buildLRC, buildSRT, buildTTML, entriesToLines, importLyrics, lineSpans, parseLRC, parseSRT, parseTTML, type Line } from '../src/core/index.ts';

const fixture = (): Line[] => [
  {t:8,end:10,text:'first',tr:'первый',sec:'Verse',agent:'v2',sync:{orig:[{a:8,b:10}],tr:[{a:8,b:10}]}},
  {t:1,end:3,text:'second',tr:'второй',sec:'Chorus',sync:{orig:[{a:1,b:3}],tr:[{a:1,b:3}]}},
  {t:1,end:4,text:'third',tr:'третий',agent:'v1000',sync:{orig:[{a:1,b:4}],tr:[{a:1,b:4}]}},
];

describe('lyric order through import and export', () => {
  it('keeps all export modes in lyric order, including crossed times, equal starts and section metadata', () => {
    for (const mode of ['original','translation','bilingual'] as const) for (const wordSpread of [false,true]) {
      const lines = fixture(), before = structuredClone(lines), opts = {lines,mode,wordSpread};
      const xml = buildTTML(opts), back = parseTTML(xml);
      const expected = mode === 'translation' ? ['первый','второй','третий'] : ['first','second','third'];
      expect(back.map(l => l.text)).toEqual(expected);
      expect(back.map(l => l.agent || 'v1')).toEqual(['v2','v1','v1000']);
      expect(back.map(l => l.sec || '')).toEqual(['Verse','Chorus','']);
      expect(lineSpans(opts).map(l => l.a)).toEqual([8,1,1]);
      expect(parseLRC(buildLRC(opts)).map(l => l.text)).toEqual(lineSpans(opts).map(l => l.text.replace(/\n/g,' / ')));
      expect(parseSRT(buildSRT(opts)).map(l => l.text)).toEqual(lineSpans(opts).map(l => l.text.replace(/\n/g,' ')));
      expect(lines).toEqual(before);
    }
  });
  it('preserves grouped simultaneous TTML paragraphs as separate rows in document order', () => {
    const xml = '<tt><body><div itunes:song-part="Verse" timeContainer="par">'
      + '<p begin="8" end="10" ttm:agent="v2"><span begin="8" end="10">lead</span></p>'
      + '<p begin="1" end="4" ttm:agent="v1000"><span ttm:role="x-bg"><span begin="1" end="4">echo</span></span></p>'
      + '<p begin="1" end="3"><span begin="1" end="3">other</span></p>'
      + '</div><div itunes:song-part="Chorus"><p begin="0" end="1">chorus</p></div></body></tt>';
    const lines = parseTTML(xml);
    expect(lines.map(l => l.text)).toEqual(['lead','','other','chorus']);
    expect(lines.map(l => l.t)).toEqual([8,1,1,0]);
    expect(lines.map(l => l.sec || '')).toEqual(['Verse','','','Chorus']);
    expect(lines[0].agent).toBe('v2');
    expect(lines[1].agent).toBe('v1000');
    expect(lines[1].bg?.text).toBe('echo');
    expect(lines[1].sync?.bgo).toEqual([{a:1,b:4}]);
  });
  it('keeps single-stamp LRC file order while expanding compact repeated timestamps chronologically', () => {
    expect(importLyrics('[00:08.00]first\n[00:01.00]second\n[00:01.00]third','song.lrc').lines.map(l => l.text)).toEqual(['first','second','third']);
    expect(parseLRC('[00:08.00][00:20.00]chorus\n[00:12.00]verse').map(l => [l.t,l.text])).toEqual([[8,'chorus'],[12,'verse'],[20,'chorus']]);
  });
  it('infers LRC ends from chronological neighbours without changing file order', () => {
    const entries = [{t:8,text:'first'},{t:1,text:'second'},{t:5,text:'third'}];
    const before = structuredClone(entries);
    expect(entriesToLines(entries,12).map(l => [l.text,l.t,l.end])).toEqual([['first',8,12],['second',1,5],['third',5,8]]);
    expect(entries).toEqual(before);
  });
});
