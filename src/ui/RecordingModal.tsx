import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { S } from '../state.ts';
import { pause, volumeGain } from '../audio.ts';
import { MOVE_NAMES, WORD_MOVES, type WordMove } from '../core/wordMoves.ts';
import { drawRecording, recordVideo, type RecordingScene } from '../recording.ts';
import { recordingFilename, recordingRange, recordingSizes, type RecordingFormat } from '../core/recording.ts';
import '../recording.css';

interface Snapshot { audio: Blob | null; duration: number; cover: string; scene: RecordingScene; monitorGain: number }
let dismiss: (() => void) | undefined;

/** No App/state registration required. Parent can call this or the recording.ts entry point. */
export function openRecording() {
  if (dismiss) return;
  pause();
  const snapshot: Snapshot = {
    audio: S.audioBlob, duration: S.duration, cover: S.cover, monitorGain: volumeGain(S.vol),
    scene: { title: S.meta.title, artist: S.meta.artist, move: S.move, lines: structuredClone(S.lines) },
  };
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host), focus = document.activeElement;
  dismiss = () => {
    root.unmount(); host.remove(); dismiss = undefined;
    if (focus instanceof HTMLElement && focus.isConnected) focus.focus();
  };
  root.render(<RecordingModal snapshot={snapshot} onClose={() => dismiss?.()} />);
}

export function RecordingModal({ snapshot, onClose }: { snapshot: Snapshot; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<ReturnType<typeof recordVideo> | null>(null), alive = useRef(true);
  const outputUrl = useRef('');
  const [format, setFormat] = useState<RecordingFormat>('portrait');
  const [start, setStart] = useState(0), [end, setEnd] = useState(Math.min(30, snapshot.duration));
  const [scene, setScene] = useState(snapshot.scene), [coverReady, setCoverReady] = useState(!snapshot.cover);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'recording' | 'finishing'>('idle');
  const [elapsed, setElapsed] = useState(0), [output, setOutput] = useState<{ url: string; filename: string } | null>(null);
  const busy = phase !== 'idle';
  useEffect(() => {
    alive.current = true; dialog.current?.showModal();
    return () => { alive.current = false; session.current?.cancel(); URL.revokeObjectURL(outputUrl.current); };
  }, []);
  useEffect(() => {
    if (!snapshot.cover) return;
    let active = true;
    const image = new Image(); image.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => finish(false), 10000);
    const finish = (ok: boolean) => {
      if (!active) return;
      clearTimeout(timeout); active = false;
      if (ok) setScene(current => ({ ...current, cover: image }));
      else setNotice('Обложку загрузить не удалось. Видео будет с музыкальной иконкой.');
      setCoverReady(true);
    };
    image.onload = () => finish(true); image.onerror = () => finish(false); image.src = snapshot.cover;
    return () => { active = false; clearTimeout(timeout); image.onload = image.onerror = null; };
  }, [snapshot]);
  useEffect(() => {
    if (!canvas.current || busy) return;
    const [w, h] = recordingSizes[format]; canvas.current.width = w; canvas.current.height = h;
    try { drawRecording(canvas.current, scene, Number.isFinite(start) ? start : 0); }
    catch (e) { setError((e as Error).message); }
  }, [format, scene, start, busy]);
  const begin = async () => {
    if (session.current || !canvas.current || !snapshot.audio) return;
    setError('');
    try { recordingRange(start, end, snapshot.duration); }
    catch (e) { setError((e as Error).message); return; }
    URL.revokeObjectURL(outputUrl.current); outputUrl.current = ''; setOutput(null);
    setPhase('preparing'); setElapsed(0);
    const current = recordVideo({ audio: snapshot.audio, canvas: canvas.current, scene, format, start, end, monitorGain: snapshot.monitorGain,
      onProgress: seconds => { if (alive.current) { setPhase('recording'); setElapsed(seconds); } },
    });
    session.current = current;
    try {
      const blob = await current.result;
      if (!alive.current) return;
      const url = URL.createObjectURL(blob); outputUrl.current = url;
      setOutput({ url, filename: recordingFilename(scene.title, blob.type) });
    } catch (e) { if (alive.current) setError((e as Error).message); }
    finally { session.current = null; if (alive.current) setPhase('idle'); }
  };
  const stop = () => { setPhase('finishing'); session.current?.stop(); };
  return <dialog ref={dialog} className="recording-modal" aria-labelledby="recording-title"
    onCancel={e => { e.preventDefault(); onClose(); }} onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
    <header className="recording-header"><h2 id="recording-title">Записать видео</h2><button type="button" onClick={onClose} aria-label="Закрыть запись">✕</button></header>
    <div className="recording-body">
      <div className="recording-preview"><canvas ref={canvas} aria-label="Предпросмотр записываемого видео" /></div>
      <div className="recording-controls">
        <p className="hint">Обложка, музыка, визуализатор и строки песни. Записывается только видео — интерфейс редактора в файл не попадёт.</p>
        <fieldset disabled={busy}><legend>Формат</legend>
          <div className="recording-formats">{(['portrait', 'square', 'landscape'] as const).map((value, i) => <button type="button" key={value} aria-pressed={format === value} onClick={() => setFormat(value)}>{['9:16', '1:1', '16:9'][i]}</button>)}</div>
          <label>Начало, сек<input type="number" min="0" max={snapshot.duration} step="0.1" value={Number.isNaN(start) ? '' : start} onChange={e => setStart(e.target.valueAsNumber)} /></label>
          <label>Конец, сек<input type="number" min="0" max={snapshot.duration} step="0.1" value={Number.isNaN(end) ? '' : end} onChange={e => setEnd(e.target.valueAsNumber)} /></label>
        </fieldset>
        <fieldset disabled={busy}><legend>Текст</legend><label>Стиль слов<select id="recordingMove" value={scene.move || ''} onChange={e => setScene({ ...scene, move: (e.target.value || undefined) as WordMove | undefined })}><option value="">Строка целиком</option>{WORD_MOVES.map(m => <option key={m} value={m}>{MOVE_NAMES[m]}</option>)}</select></label></fieldset>
        <p className="hint">{recordingSizes[format].join(' × ')} · 30 fps · со звуком<br />Запись идёт в реальном времени. Держите окно открытым. Закрытие отменит текущую запись.</p>
        {!snapshot.audio && <p role="alert">Сначала загрузите аудио в проект.</p>}
        {notice && <p className="hint">{notice}</p>}
        {error && <p role="alert" className="err">{error}</p>}
        <p role="status" aria-live="polite">{phase === 'preparing' ? 'Подготовка аудио…' : phase === 'finishing' ? 'Сохранение видео…' : phase === 'recording' ? `● Запись · ${elapsed.toFixed(1)} с` : output ? 'Видео готово. Скачайте файл ниже.' : 'Готово к записи'}</p>
        {busy ? <button type="button" disabled={phase === 'finishing'} onClick={stop}>{phase === 'preparing' ? 'Отменить' : 'Остановить и сохранить'}</button>
          : <button type="button" onClick={() => void begin()} disabled={!snapshot.audio || !coverReady}>Начать запись</button>}
        {output && <div className="recording-output"><video ref={video => { if (video) video.volume = snapshot.monitorGain; }} controls src={output.url} aria-label="Готовая запись" /><a href={output.url} download={output.filename}>Скачать {output.filename}</a></div>}
      </div>
    </div>
  </dialog>;
}
