import { S, emit } from './state.ts';
import { seekTo } from './audio.ts';
import { PREVIEW_EDIT } from './previewEdit.ts';
import { editorReview, editorText } from './core/editor.ts';
import { units } from './core/words.ts';
import { backingPreview, previewWords } from './core/previewTiming.ts';
import type { Layer } from './core/types.ts';
import { centerOnSel } from './waveform/wave.ts';

const isLayer = (layer: string): layer is Layer => ['orig', 'tr', 'bgo', 'bg'].includes(layer);

/** Navigation only: unlike selectWord(), never fills neighboring words or stores timings. */
export function choosePreviewWord(i: number, layer: Layer, k: number, time: number): boolean {
  if (PREVIEW_EDIT.active || S.editDraft || !isLayer(layer) || !Number.isInteger(i) || !Number.isInteger(k)
    || i < 0 || i >= S.lines.length || k < 0 || !Number.isFinite(time) || time < 0) return false;
  if (k >= units(editorText(S.lines[i], layer)).length) return false;
  S.layer = layer; S.sel = { i, k };
  seekTo(time); emit();
  return true;
}

export function nextPreviewReview(): boolean {
  if (PREVIEW_EDIT.active || S.editDraft) return false;
  const layer = S.layer, queue = editorReview(S.lines, layer);
  if (!queue.length) return false;
  const sel = S.sel, current = sel ? queue.findIndex(item => item.i === sel.i && item.k === sel.k) : -1;
  const after = sel ? queue.findIndex(item => item.i > sel.i || item.i === sel.i && item.k > sel.k) : 0;
  const next = current >= 0 ? (current + 1) % queue.length : Math.max(0, after);
  const target = queue[next], line = S.lines[target.i];
  const words = layer === 'bg' || layer === 'bgo'
    ? backingPreview(line, layer === 'bg' ? 'translation' : 'original')?.words
    : previewWords(editorText(line, layer), line.sync?.[layer], line.t, line.end);
  const word = words?.[target.k];
  if (!word || !choosePreviewWord(target.i, layer, target.k, word.a)) return false;
  centerOnSel();
  return true;
}
