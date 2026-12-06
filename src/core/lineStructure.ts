import type { Layer, Line, Unit, WordSync } from './types.ts';
import { editorText } from './editor.ts';
import { units, unitsText } from './words.ts';

export type LineStructureResult =
  | { lines: Line[]; at: number; k: number; layer: Layer }
  | { error: string };

const layers: Layer[] = ['orig', 'tr', 'bgo', 'bg'];
const validIndex = (i: number, n: number) => Number.isInteger(i) && i >= 0 && i < n;
const endpoint = (t: number | null) => t === null || typeof t === 'number' && Number.isFinite(t) && t >= 0;

/** Validate touched lines only; never discard malformed timing to make an edit fit. */
function validate(line: Line): string | undefined {
  if (!Number.isFinite(line.t) || !Number.isFinite(line.end) || line.t < 0 || line.end <= line.t)
    return 'Некорректные границы строки.';
  if (line.agent !== undefined && !['v1', 'v2', 'v1000'].includes(line.agent))
    return 'Неизвестный исполнитель строки.';
  if (line.sync != null && (typeof line.sync !== 'object' || Array.isArray(line.sync)))
    return 'Некорректные дорожки таймингов.';
  for (const layer of layers) {
    const sync = line.sync?.[layer];
    if (sync === undefined) continue;
    if (!Array.isArray(sync) || sync.length !== units(editorText(line, layer)).length)
      return 'Число таймингов не совпадает с числом блоков текста.';
    for (const span of sync) {
      if (!span || !endpoint(span.a) || !endpoint(span.b) || span.a !== null && span.b !== null && span.b <= span.a)
        return 'Некорректное время слова. Прежняя синхра сохранена.';
    }
  }
}

/** Build fragments without stale layer metadata, retaining the line's other properties. */
function blank(source: Line): Line {
  const out = structuredClone(source);
  out.text = ''; out.tr = '';
  delete out.bg; delete out.sync; delete out.approved;
  return out;
}

function put(line: Line, layer: Layer, text: Unit[], sync: WordSync[] | undefined, approved: boolean) {
  if (!text.length) return;
  const value = unitsText(text);
  if (layer === 'orig') line.text = value;
  else if (layer === 'tr') line.tr = value;
  else (line.bg ||= { text: '', tr: '' })[layer === 'bgo' ? 'text' : 'tr'] = value;
  if (sync) (line.sync ||= {})[layer] = sync.map(span => ({ ...span }));
  if (approved) (line.approved ||= {})[layer] = true;
}

/** Complete split fragments follow their words; partial ones retain the source envelope. */
function bounds(line: Line, fit: boolean) {
  const spans = layers.flatMap(layer => {
    const n = units(editorText(line, layer)).length;
    return line.sync?.[layer] || Array.from({ length: n }, () => ({ a: null, b: null }));
  });
  const points = spans.flatMap(span => [span.a, span.b].filter((t): t is number => t !== null));
  if (!points.length) return;
  if (fit && spans.every(span => span.a !== null && span.b !== null)) {
    line.t = Math.min(...points); line.end = Math.max(...points);
  } else {
    line.t = Math.min(line.t, ...points); line.end = Math.max(line.end, ...points);
  }
}

/** Split before the selected whole word, including all its syllables.
 * Every populated companion layer needs an explicit whole-word cut (0..unit count).
 * No timing is inferred, rounded or resampled; the section stays on the left. */
export function splitLineAtWord(
  lines: readonly Line[], i: number, k: number, layer: Layer,
  companionCuts: Partial<Record<Layer, number>>,
): LineStructureResult {
  if (!validIndex(i, lines.length) || !lines[i]) return { error: 'Строка не найдена.' };
  if (!layers.includes(layer)) return { error: 'Неизвестная дорожка.' };
  const source = lines[i], error = validate(source);
  if (error) return { error };
  const selected = units(editorText(source, layer));
  if (!validIndex(k, selected.length)) return { error: 'Выбери слово.' };
  let cut = k;
  while (cut > 0 && !selected[cut - 1].sp) cut--;
  if (cut === 0) return { error: 'Перед первым словом строку разделить нельзя.' };
  if (!companionCuts || typeof companionCuts !== 'object' || Array.isArray(companionCuts)
    || Object.keys(companionCuts).some(key => key === layer || !layers.includes(key as Layer)))
    return { error: 'Укажи границы только для соседних дорожек.' };

  const left = blank(source), right = blank(source);
  delete right.sec;
  for (const track of layers) {
    const text = units(editorText(source, track));
    const boundary = track === layer ? cut : companionCuts[track];
    if (boundary === undefined && !text.length) continue;
    if (boundary === undefined || !Number.isInteger(boundary) || boundary < 0 || boundary > text.length
      || boundary > 0 && boundary < text.length && !text[boundary - 1].sp)
      return { error: 'Для каждой заполненной дорожки выбери границу между целыми словами.' };
    const sync = source.sync?.[track];
    put(left, track, text.slice(0, boundary), sync?.slice(0, boundary), !!source.approved?.[track]);
    put(right, track, text.slice(boundary), sync?.slice(boundary), !!source.approved?.[track]);
  }
  bounds(left, true); bounds(right, true);
  const out = lines.map(line => structuredClone(line));
  out.splice(i, 1, left, right);
  return { lines: out, at: i + 1, k: 0, layer };
}

/** Merge whole adjacent lines in lyric order, preserving the four vocal/language roles.
 * Different singers or any section boundary on the right cannot be represented losslessly. */
export function mergeAdjacentLine(
  lines: readonly Line[], i: number, direction: -1 | 1, layer: Layer,
): LineStructureResult {
  if (!validIndex(i, lines.length) || !lines[i]) return { error: 'Строка не найдена.' };
  if (!layers.includes(layer)) return { error: 'Неизвестная дорожка.' };
  if (direction !== -1 && direction !== 1) return { error: 'Выбери предыдущую или следующую строку.' };
  const to = i + direction;
  if (!validIndex(to, lines.length) || !lines[to]) return { error: 'Нет соседней строки.' };
  const at = Math.min(i, to), left = lines[at], right = lines[at + 1];
  const error = validate(left) || validate(right);
  if (error) return { error };
  if ((left.agent || 'v1') !== (right.agent || 'v1')) return { error: 'У строк разные исполнители.' };
  if (right.sec) return { error: 'Справа начинается секция. Объединение потеряет её границу.' };
  const merged = blank(left);
  merged.t = Math.min(left.t, right.t); merged.end = Math.max(left.end, right.end);
  for (const track of layers) {
    const a = units(editorText(left, track)), b = units(editorText(right, track));
    if (a.length) a[a.length - 1].sp = true;
    const sa = left.sync?.[track], sb = right.sync?.[track];
    const placeholders = (n: number): WordSync[] => Array.from({ length: n }, () => ({ a: null, b: null }));
    const sync = sa || sb ? [...(sa || placeholders(a.length)), ...(sb || placeholders(b.length))] : undefined;
    const approved = (!a.length || !!left.approved?.[track]) && (!b.length || !!right.approved?.[track]);
    put(merged, track, [...a, ...b], sync, approved);
  }
  bounds(merged, false);
  const out = lines.map(line => structuredClone(line));
  out.splice(at, 2, merged);
  const offset = direction === -1 ? units(editorText(left, layer)).length : 0;
  const k = Math.min(offset, Math.max(0, units(editorText(merged, layer)).length - 1));
  return { lines: out, at, k, layer };
}
