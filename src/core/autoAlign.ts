import { allowAutomation, mergeAutoLayer } from './approval.ts';
import { editorText } from './editor.ts';
import { syncComplete, wordList } from './words.ts';
import type { Layer, Line } from './types.ts';

export interface AlignOptions { sep: 'htdemucs' | 'roformer' | 'kim-vocal-2'; asr: 'turbo' | 'large-v3'; aligner: 'w2v' | 'mms' | 'giga' | 'song'; detectBack: boolean; locateLines: boolean; passes: 1 | 2 | 3 }
/** A starting point, not a measured quality ranking for the user's song. */
export function recommendedModels(backend: string, lang: string): Pick<AlignOptions, 'sep' | 'asr' | 'aligner'> {
  return { sep: backend === 'cuda' ? 'roformer' : 'htdemucs', asr: 'turbo', aligner: !/^(ru|en)$/.test(lang) ? 'mms' : backend === 'cuda' ? 'song' : 'w2v' };
}
export function alignOptions(value: Partial<AlignOptions> = {}): AlignOptions {
  return { sep: value.sep === 'roformer' || value.sep === 'kim-vocal-2' ? value.sep : 'htdemucs', asr: value.asr === 'large-v3' ? 'large-v3' : 'turbo',
    aligner: value.aligner === 'mms' || value.aligner === 'giga' || value.aligner === 'song' ? value.aligner : 'w2v', detectBack: value.detectBack === true, locateLines: value.locateLines === true,
    passes: value.passes === 2 || value.passes === 3 ? value.passes : 1 };
}
/** Only known Python options may cross the HTTP boundary. */
export function alignArgs(q: URLSearchParams): string[] {
  const o = alignOptions({ sep: q.get('sep'), asr: q.get('asr'), aligner: q.get('aligner'), detectBack: q.get('detectBack') === '1', locateLines: q.get('locateLines') === '1', passes: q.get('passes') === '2' ? 2 : q.get('passes') === '3' ? 3 : 1 } as AlignOptions);
  const args = ['--sep', o.sep, '--asr', o.asr, '--aligner', o.aligner];
  if (q.get('transcribe') === '1') args.push('--transcribe');
  if (o.detectBack) args.push('--detect-back');
  if (o.locateLines) args.push('--locate-lines');
  if (o.passes > 1) args.push('--passes', String(o.passes));
  if (q.get('layers') === 'bgo' || q.get('layers') === 'orig') args.push('--layers', q.get('layers')!);
  if (/^(ru|en|uk|de|fr|es|it|pt|ja|ko|zh)$/.test(q.get('lang') || '')) args.push('--song-lang', q.get('lang')!);
  return args;
}

/** Import reviewed backing phrases as independent lines; never overwrite an existing backing part. */
export function addBacking(lines: Line[], candidates: Line[]): Line[] {
  const out = structuredClone(lines);
  const norm = (s: string) => s.replace(/\|/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const c of candidates) {
    if (!c.bg?.text.trim() || !Number.isFinite(c.t) || !Number.isFinite(c.end) || c.end <= c.t) continue;
    if (out.some(l => l.bg && norm(l.bg.text) === norm(c.bg!.text) && l.t < c.end && c.t < l.end)) continue;
    out.push({ t: c.t, end: c.end, text: '', tr: '', bg: { text: c.bg.text, tr: '' }, sync: { bgo: structuredClone(c.sync?.bgo || []) } });
  }
  return out;
}

/** The worker and editor must agree on which original/backing layers may be updated. */
export type AlignmentLayer = 'orig' | 'bgo';
export interface AlignmentCandidate { row: number; layer: AlignmentLayer; line: Line }
export const alignmentCandidateKey = (row: number, layer: AlignmentLayer = 'orig') => `${row}:${layer}`;

export function wordAlignmentScope(lines: Line[], layers: readonly AlignmentLayer[] = ['orig', 'bgo']) {
  let pending = 0, protectedLayers = 0;
  for (const line of lines) for (const layer of layers) {
    const n = wordList(editorText(line, layer)).length; if (!n) continue;
    const sy = line.sync?.[layer];
    if (line.approved?.[layer] || syncComplete(sy, n) && !sy.some(w => w.g)) protectedLayers++;
    else pending++;
  }
  return { pending, protectedLayers };
}
/** Re-run permission applies to this snapshot only, never to edits made while the model runs. */
export function mergeWordAlignment(line: Line, result: Line, before: Line, replace = false): Line | null {
  if (JSON.stringify(line) !== JSON.stringify(before) || line.text !== result.text) return null;
  const next = structuredClone(line); let changed = false;
  for (const layer of ['orig', 'bgo'] as Layer[]) {
    const n = wordList(editorText(line, layer)).length;
    if (!n || editorText(line, layer) !== editorText(result, layer) || !syncComplete(result.sync?.[layer], n)
      || result.sync![layer]!.some(w => !Number.isFinite(w.a) || !Number.isFinite(w.b) || w.a! < 0 || w.b! <= w.a!)) continue;
    if (replace) allowAutomation(next, layer);
    if (mergeAutoLayer(next, result, layer)) changed = true;
  }
  return changed ? next : null;
}
export function prepareWordAlignment(lines: Line[], replace: boolean, only: number[] | null = null, layers: readonly AlignmentLayer[] = ['orig', 'bgo']) {
  const request = structuredClone(lines);
  const selected = only && new Set(only);
  for (const [i, line] of request.entries()) {
    // Keep the whole song as context for repeated choruses, but process only the selection.
    for (const layer of ['orig', 'bgo'] as const) {
      if (selected && !selected.has(i) || !layers.includes(layer)) line.approved = { ...line.approved, [layer]: true };
      else if (replace) allowAutomation(line, layer);
    }
  }
  return request;
}

/** Match the scope used by «Разрешить автоматику», including canvas/word-box selection. */
export function alignmentSelection(picked: Iterable<number>, multi: { i: number }[], count: number): number[] | null {
  const rows = [...picked];
  const ids = [...new Set(rows.length ? rows : multi.map(w => w.i))].filter(i => Number.isInteger(i) && i >= 0 && i < count).sort((a,b) => a-b);
  return ids.length ? ids : null;
}

/** Proposals carry exactly one existing layer; ignore all worker-supplied text/metadata changes. */
export function alignmentCandidates(value: unknown, before: Line[], only: number[] | null, replace = false): AlignmentCandidate[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(candidate => {
    const row = candidate?.row, line = candidate?.line, layer: AlignmentLayer = candidate?.layer ?? 'orig';
    const key = alignmentCandidateKey(row, layer);
    if (layer !== 'orig' && layer !== 'bgo') return [];
    if (!Number.isInteger(row) || row < 0 || row >= before.length || seen.has(key)
      || only && !only.includes(row) || !line || line.text !== before[row].text
      || layer === 'bgo' && (!before[row].bg?.text || line.bg?.text !== before[row].bg?.text)
      || !Array.isArray(line.sync?.[layer]) || line.sync[layer].some((w: unknown) => !w || typeof w !== 'object')) return [];
    const result: Line = { ...before[row], sync: { [layer]: line.sync[layer] } };
    const merged = mergeWordAlignment(before[row], result, before[row], replace);
    if (!merged) return [];
    const spans = merged.sync![layer]!;
    if (spans.some((w, k) => k > 0 && w.a! < spans[k-1].b! - .002)) return [];
    result.sync = { [layer]: spans };
    seen.add(key);
    return [{ row: row as number, layer, line: result }];
  });
}

/** New backing text is an unapproved review draft, never trusted project data. */
export function backingCandidates(value: unknown): Line[] {
  if (!Array.isArray(value) || value.length > 2000) return [];
  return value.flatMap(raw => {
    if (!raw || typeof raw.bg?.text !== 'string' || !raw.bg.text.trim() || !Number.isFinite(raw.t) || raw.t < 0 || !Number.isFinite(raw.end) || raw.end <= raw.t) return [];
    const line: Line = { t: raw.t, end: raw.end, text: '', tr: '', bg: { text: raw.bg.text.trim(), tr: '' } };
    const spans = raw.sync?.bgo;
    if (Array.isArray(spans) && spans.length === wordList(line.bg!.text).length && spans.every(w => w && Number.isFinite(w.a) && Number.isFinite(w.b) && w.a >= line.t && w.b <= line.end && w.b > w.a)
      && spans.every((w, k) => !k || w.a >= spans[k - 1].b - .002)) {
      line.sync = { bgo: spans.map(w => ({ a: w.a, b: w.b, g: 1 as const })) };
    }
    return [line];
  });
}
