import { editorText } from './editor.ts';
import { units } from './words.ts';
import type { Layer, Line } from './types.ts';

export function previewStatus(line: Line, layer: Layer) {
  const total = units(editorText(line, layer)).length;
  const sync = line.sync?.[layer], matching = sync?.length === total;
  const valid = matching ? sync.filter(w => w && w.a != null && w.b != null && Number.isFinite(w.a) && Number.isFinite(w.b) && w.a >= 0 && w.b > w.a) : [];
  const marked = valid.length;
  const kind = !marked ? 'missing' : marked < total ? 'partial' : valid.some(w => w.g) ? 'autodraft' : 'ready';
  const label = !total ? 'Нет текста на дорожке' : kind === 'missing' ? 'Нет таймингов' : kind === 'partial' ? 'Частично размечено' : kind === 'autodraft' ? 'Авточерновик' : 'Тайминги заданы';
  const hint = total && (kind === 'missing' || kind === 'partial') ? 'Недостающие времена рассчитаны только для превью.' : kind === 'autodraft' ? 'Проверь тайминги на слух.' : '';
  return { kind, label, hint, total, marked };
}
