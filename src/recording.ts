import type { Line } from './core/types.ts';
import { karaokeMotion } from './core/karaokeMotion.ts';
import { plaqueAt, wordPose, type WordMove } from './core/wordMoves.ts';
import { plainW, type TimedWord } from './core/index.ts';
import { recordingWords, recordingCue, recordingMime, recordingRange, recordingSizes, type RecordingFormat } from './core/recording.ts';

export interface RecordingScene {
  title: string; artist: string; lines: Line[]; cover?: CanvasImageSource;
  /** caption style; absent = the whole line at once */
  move?: WordMove;
}
export interface RecordingOptions {
  audio: Blob; canvas: HTMLCanvasElement; scene: RecordingScene;
  format: RecordingFormat; start: number; end: number;
  /** Linear listening gain only; exported audio stays at source level. Defaults to 1. */
  monitorGain?: number;
  onProgress?: (seconds: number) => void;
}

/** The line word by word, wrapped and shrunk until every row fits the box; a frame depends on time only. */
function drawWords(c: CanvasRenderingContext2D, words: TimedWord[], move: WordMove, time: number, box: { x: number; y: number; width: number; height: number; px: number }) {
  if (!words.length) return;
  type Glyph = { word: TimedWord; text: string; x: number; w: number };
  let px = box.px, rows: { w: number; glyphs: Glyph[] }[] = [];
  for (;; px *= .9) {
    c.font = `800 ${px}px sans-serif`; rows = [{ w: 0, glyphs: [] }];
    const space = c.measureText(' ').width * (move === 'box' ? 1.5 : 1);
    words.forEach((word, i) => {
      const text = plainW(word.word), w = c.measureText(text).width, gap = i && words[i - 1].sp !== false ? space : 0;
      let row = rows[rows.length - 1];
      if (gap && row.w + gap + w > box.width) rows.push(row = { w: 0, glyphs: [] });
      const x = row.w ? row.w + gap : 0; row.glyphs.push({ word, text, x, w }); row.w = x + w;
    });
    if (px < 14 || rows.length * px * 1.22 <= box.height && rows.every(r => r.w <= box.width)) break;
  }
  const glyphs = rows.flatMap((r, i) => r.glyphs.map(g => ({ ...g, x: box.x - r.w / 2 + g.x, y: box.y + (i - (rows.length - 1) / 2) * px * 1.22 })));
  const { to, k } = move === 'box' ? plaqueAt(words, time) : { to: -1, k: 0 };
  c.save(); c.textAlign = 'left'; c.textBaseline = 'middle';
  if (to >= 0) {
    const g = glyphs[to], from = to && glyphs[to - 1].y === g.y ? glyphs[to - 1] : g, pad = px * .18;
    c.fillStyle = '#cfb4ec'; c.beginPath();
    c.roundRect(from.x + (g.x - from.x) * k - pad, g.y - px * .6, from.w + (g.w - from.w) * k + pad * 2, px * 1.2, px * .26); c.fill();
  }
  glyphs.forEach((g, i) => {
    const { a, b } = g.word, q = time <= a ? 0 : time >= b ? 1 : (time - a) / (b - a), spicy = karaokeMotion(q);
    const v = move === 'spicy' ? { s: spicy.s, y: spicy.y, r: 0, p: q } : wordPose(move, time, a, b, [...g.text].length);
    c.save(); c.translate(g.x + g.w / 2, g.y + v.y * px); c.rotate(v.r); c.scale(v.s, v.s);
    const put = (color: string) => { c.fillStyle = color; c.fillText(g.text, -g.w / 2, 0); };
    if (i === to) put('#241933');
    else {
      if (v.p < 1) put('rgba(255,255,255,.32)');
      if (v.p > 0) { c.beginPath(); c.rect(-g.w / 2 - px * .1, -px, v.p < 1 ? g.w * v.p + px * .1 : g.w + px * .2, px * 2); c.clip(); put('#ffffff'); }
    }
    c.restore();
  });
  c.restore();
}

export function drawRecording(canvas: HTMLCanvasElement, scene: RecordingScene, time: number, spectrum?: Uint8Array) {
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas недоступен.');
  const w = canvas.width, h = canvas.height, s = Math.min(w, h), pad = s * .08;
  c.fillStyle = '#16151b'; c.fillRect(0, 0, w, h);
  const size = Math.min(s * .48, h * .36), x = (w - size) / 2, y = h * .09;
  c.save(); c.beginPath(); c.roundRect(x, y, size, size, s * .025); c.clip();
  c.fillStyle = '#34303d'; c.fillRect(x, y, size, size);
  if (scene.cover) {
    // Crop to a square without stretching uploaded artwork.
    const image = scene.cover as HTMLImageElement;
    const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
    const side = Math.min(iw, ih);
    c.drawImage(image, (iw - side) / 2, (ih - side) / 2, side, side, x, y, size, size);
  } else {
    c.fillStyle = '#d8c3ef'; c.textAlign = 'center'; c.font = `${size * .4}px sans-serif`; c.fillText('♪', w / 2, y + size * .65);
  }
  c.restore(); c.textAlign = 'center';
  const text = (value: string, top: number, font: number, color: string, rows = 1) => {
    c.font = `600 ${font}px sans-serif`; c.fillStyle = color;
    const wrapped: string[] = []; let row = '';
    for (const word of value.split(' ')) {
      if (row && c.measureText(row + ' ' + word).width > w - pad * 2) { wrapped.push(row); row = word; }
      else row += (row ? ' ' : '') + word;
    }
    if (row) wrapped.push(row);
    wrapped.slice(0, rows).forEach((line, i) => c.fillText(line + (i === rows - 1 && wrapped.length > rows ? '…' : ''), w / 2, top + i * font * 1.3, w - pad * 2));
  };
  text(scene.title || 'Без названия', y + size + s * .07, s * .038, '#faf7ff');
  text(scene.artist, y + size + s * .12, s * .026, '#b9b1c5');
  const cue = recordingCue(scene.lines, time);
  if (cue) {
    if (scene.move) drawWords(c, recordingWords(scene.lines, time), scene.move, time, { x: w / 2, y: h * .7, width: w - pad * 2, height: s * .17, px: s * .062 });
    else text(cue.text, h * .68, s * .038, '#ffffff', 2);
    text(cue.translation, h * .82, s * .029, '#d8c3ef', 2);
  }
  const bars = 48, bw = (w - pad * 2) / bars;
  c.fillStyle = '#cfb4ec';
  for (let i = 0; i < bars; i++) {
    const amplitude = spectrum ? spectrum[Math.floor(i * spectrum.length / bars)] / 255 : 0;
    const bh = Math.max(3, amplitude * s * .08);
    c.fillRect(pad + i * bw, h * .59 - bh / 2, bw * .6, bh);
  }
}

/** Independent audio graph: never seeks, pauses, or changes the editor's player/state. */
export function recordVideo(options: RecordingOptions) {
  let context: AudioContext | undefined, source: AudioBufferSourceNode | undefined;
  let recorder: MediaRecorder | undefined, stream: MediaStream | undefined;
  let audioStream: MediaStream | undefined, frame = 0, timer: ReturnType<typeof setTimeout> | undefined;
  let settled = false, stopping = false;
  let resolve!: (blob: Blob) => void, reject!: (error: Error) => void;
  const result = new Promise<Blob>((yes, no) => { resolve = yes; reject = no; });
  const cleanup = () => {
    cancelAnimationFrame(frame); clearTimeout(timer);
    document.removeEventListener('visibilitychange', visibility);
    if (source) { source.onended = null; try { source.stop(); } catch { /* already ended */ } source.disconnect(); }
    if (recorder) {
      recorder.onstop = null; recorder.onerror = null; recorder.ondataavailable = null;
      try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* failed encoder */ }
    }
    stream?.getTracks().forEach(t => t.stop()); audioStream?.getTracks().forEach(t => t.stop());
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  };
  const fail = (error: unknown) => {
    if (settled) return;
    settled = true; cleanup(); reject(error instanceof Error ? error : new Error(String(error)));
  };
  const stop = () => {
    if (settled || stopping) return;
    if (!recorder || recorder.state === 'inactive') { fail(new Error('Запись отменена.')); return; }
    stopping = true;
    try { source?.stop(); recorder.stop(); }
    catch (error) { fail(error); }
    // A failed encoder must not leave the modal or audio graph running forever.
    clearTimeout(timer); timer = setTimeout(() => fail(new Error('Кодировщик не завершил запись. Повторите попытку.')), 10000);
  };
  const visibility = () => { if (document.hidden) fail(new Error('Запись прервана: держите окно редактора открытым.')); };
  void (async () => {
    try {
      if (typeof MediaRecorder === 'undefined' || typeof AudioContext === 'undefined' || !options.canvas.captureStream)
        throw new Error('Запись недоступна в этом браузере. Используйте Chrome или Edge.');
      const mimeType = recordingMime(mime => MediaRecorder.isTypeSupported(mime));
      context = new AudioContext();
      // Resume synchronously from the Start click before decoding awaits anything.
      await context.resume();
      if (settled) return;
      const buffer = await context.decodeAudioData(await options.audio.arrayBuffer());
      if (settled) return;
      recordingRange(options.start, options.end, buffer.duration);
      const [w, h] = recordingSizes[options.format]; options.canvas.width = w; options.canvas.height = h;
      drawRecording(options.canvas, options.scene, options.start);
      source = context.createBufferSource(); source.buffer = buffer;
      const analyser = context.createAnalyser(); analyser.fftSize = 256;
      const destination = context.createMediaStreamDestination(); audioStream = destination.stream;
      const monitor = context.createGain(), gain = options.monitorGain ?? 1;
      monitor.gain.value = Number.isFinite(gain) ? Math.min(1, Math.max(0, gain)) : 0;
      source.connect(analyser); analyser.connect(destination);
      analyser.connect(monitor); monitor.connect(context.destination);
      stream = options.canvas.captureStream(30);
      audioStream.getAudioTracks().forEach(t => stream!.addTrack(t));
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 192_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => fail(new Error('Ошибка кодировщика видео. Попробуйте другой браузер.'));
      recorder.onstop = () => {
        if (settled) return;
        const blob = new Blob(chunks, { type: recorder!.mimeType || mimeType });
        if (!blob.size) { fail(new Error('Получен пустой файл. Повторите запись.')); return; }
        settled = true; cleanup(); resolve(blob);
      };
      const began = context.currentTime, length = options.end - options.start;
      const spectrum = new Uint8Array(analyser.frequencyBinCount);
      const paint = () => {
        if (settled || stopping) return;
        try {
          const elapsed = Math.min(length, Math.max(0, context!.currentTime - began));
          analyser.getByteFrequencyData(spectrum);
          drawRecording(options.canvas, options.scene, options.start + elapsed, spectrum);
          options.onProgress?.(elapsed);
          if (elapsed >= length) { stop(); return; }
          frame = requestAnimationFrame(paint);
        } catch (error) { fail(error); }
      };
      if (document.hidden) throw new Error('Откройте окно редактора перед записью.');
      recorder.start(250);
      source.onended = stop;
      source.start(began, options.start, length);
      timer = setTimeout(stop, length * 1000 + 100);
      document.addEventListener('visibilitychange', visibility);
      paint();
    } catch (error) { fail(error); }
  })();
  return { result, stop, cancel: () => fail(new Error('Запись отменена.')) };
}

/** Toolbar entry point; the modal mounts itself and reads a snapshot only on open. */
export async function openRecording() {
  const modal = await import('./ui/RecordingModal.tsx');
  modal.openRecording();
}
