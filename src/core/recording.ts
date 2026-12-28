import type { Line } from './types.ts';
import { units } from './words.ts';
import { previewWords } from './previewTiming.ts';

export const recordingSizes = {
  portrait: [720, 1280], square: [1080, 1080], landscape: [1280, 720],
} as const;
export type RecordingFormat = keyof typeof recordingSizes;

export function recordingRange(start: number, end: number, duration: number) {
  if (![start, end, duration].every(Number.isFinite) || start < 0 || end <= start || end > duration)
    throw new Error('Выберите фрагмент внутри аудио: конец должен быть позже начала.');
  return { start, end };
}

export const recordingCodecs = ['video/mp4;codecs=avc1.424028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
export function recordingMime(supported: (mime: string) => boolean) {
  const mime = recordingCodecs.find(supported);
  if (!mime) throw new Error('Браузер не поддерживает запись видео со звуком. Откройте редактор в Chrome или Edge.');
  return mime;
}
export function recordingFilename(title: string, mime: string) {
  return (title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 100) || 'Spicy-edit') + (mime.startsWith('video/mp4') ? '.mp4' : '.webm');
}

/** Use the same NBSP/syllable rules as the editor, without modifying its timings. */
export function recordingCue(lines: readonly Line[], time: number) {
  const line = lines.find(l => l.t <= time && l.end > time);
  const plain = (text: string) => units(text).map(u => u.w + (u.sp ? ' ' : '')).join('').trim();
  return line ? { text: plain(line.text), translation: plain(line.tr) } : null;
}
/** the same line as timed words, for the animated caption styles */
export function recordingWords(lines: readonly Line[], time: number) {
  const line = lines.find(l => l.t <= time && l.end > time);
  return line?.text.trim() ? previewWords(line.text, line.sync?.orig, line.t, line.end) : [];
}
