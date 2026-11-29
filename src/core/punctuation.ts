import type { Layer, Line, WordSync } from './types.ts';
import { splitWords, units } from './words.ts';

/** Closing punctuation is part of the preceding word, never a separate sung block.
 * Keep line breaks, opening quotes, dashes and all other spacing as authored. */
const closingPunctuation = (text: string): string => text.replace(/([^\s|])(?:[^\S\r\n]|\|)+(?=[,.;:!?…%‰)\]}»”’]+(?:[\s|]|$))/gu, '$1');
/** A lexical hyphen is always a syllable boundary; dashes and numeric ranges aren't. */
export const hyphenBoundaries = (text: string): string => text
  .replace(/\|([-‐‑]+)/gu, '$1|')
  .replace(/(?<=\p{L}[-‐‑])(?=\p{L})/gu, '|');
export const attachPunctuation = (text: string): string => hyphenBoundaries(closingPunctuation(text));

/** Drop standalone punctuation spans without extending/redistributing real word timings. */
export function punctuationTrack(text: string, sync?: WordSync[] | null): { text: string; sync: WordSync[] | undefined } {
  const joinedText = closingPunctuation(text), next = hyphenBoundaries(joinedText);
  if (next === text) return { text, sync: sync || undefined };
  const old = units(text), fresh = units(joinedText);
  if (!sync || sync.length !== old.length) return { text: next, sync: undefined };
  let at = 0; const mapped: WordSync[] = [];
  for (const target of fresh) {
    const first = at; let joined = '';
    do { joined += closingPunctuation(old[at++]?.w || ''); } while (joined !== target.w && at < old.length && target.w.startsWith(joined));
    if (joined !== target.w) return { text: next, sync: undefined };
    const span = sync[first], parts = units(hyphenBoundaries(target.w));
    if (parts.length === 1) mapped.push({ ...span });
    else if (span.a == null || span.b == null) mapped.push(...parts.map(() => ({ ...span })));
    else mapped.push(...splitWords(hyphenBoundaries(target.w), span.a, span.b).map(w => {
      const part = { ...span, a: Math.round(w.a * 1000) / 1000, b: Math.round(w.b * 1000) / 1000, g: 1 as const };
      delete part.c; // new internal boundary is estimated, not manually verified
      return part;
    }));
  }
  return { text: next, sync: at === old.length ? mapped : undefined };
}

export function punctuationLine(line: Line): Line {
  let out = line;
  for (const layer of ['orig','tr','bgo','bg'] as Layer[]) {
    const text = layer === 'orig' ? line.text : layer === 'tr' ? line.tr : line.bg?.[layer === 'bgo' ? 'text' : 'tr'] || '';
    const next = punctuationTrack(text, line.sync?.[layer]);
    if (next.text === text) continue;
    if (out === line) out = structuredClone(line);
    if (layer === 'orig') out.text = next.text; else if (layer === 'tr') out.tr = next.text; else out.bg![layer === 'bgo' ? 'text' : 'tr'] = next.text;
    if (next.sync) (out.sync ||= {})[layer] = next.sync;
    else if (out.sync) delete out.sync[layer];
    if ((!next.sync || units(closingPunctuation(text)).length !== units(next.text).length) && out.approved) delete out.approved[layer];
  }
  return out;
}
