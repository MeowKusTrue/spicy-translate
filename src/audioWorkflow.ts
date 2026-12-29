import { S, emit, toast } from './state.ts';
import { checkServer } from './live.ts';
import { projectJSON, scheduleSave, snapshot } from './persist.ts';
import { transcriptionDraft } from './core/transcription.ts';
import { setLines } from './load.ts';
import { snap } from './sync.ts';
import { setPage } from './hotkeys.ts';
import { originalAudioKey, persistVoiceAudio } from './audioCache.ts';
import { cacheVoiceAudio } from './audio.ts';
import { buildVoicePeaks, drawWave, W } from './waveform/wave.ts';
import { session } from './projectSession.ts';
import { alignmentCandidates, alignmentSelection, backingCandidates, prepareWordAlignment, wordAlignmentScope, type AlignmentLayer, type AlignOptions } from './core/autoAlign.ts';
import { advanceAudioProgress, readAudioProgress } from './core/audioProgress.ts';
import type { Line } from './core/index.ts';
import { downloadVocal } from './vocalDownload.ts';

export type AudioOperation = 'separate' | 'words' | 'transcribe' | 'backing';
let workflow: { cancelled: boolean } | null = null;
export function cancelAudioWorkflow() {
  if (workflow) workflow.cancelled = true;
  if (S.align) { S.align.cancelled = true; emit(); }
}
async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, init), body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'HTTP ' + response.status);
  return body;
}
function capture() {
  const original = S.audioBlob!, generation = session.generation, title = S.meta.title, artist = S.meta.artist;
  return { original, generation, current: () => S.audioBlob === original && session.generation === generation && S.meta.title === title && S.meta.artist === artist };
}
async function uploadOriginal(original: Blob, sep: AlignOptions['sep']) {
  const key = await originalAudioKey(original);
  const query = new URLSearchParams({ ext: (original as File).name?.split('.').pop() || 'mp3', sep });
  const result = await api('/api/align/audio?' + query, { method: 'POST', body: original });
  if (result.audioKey !== key) throw new Error('Сервер не подтвердил аудио этого трека. Перезапусти сервер и повтори.');
  return { key, vocals: !!result.vocals };
}
async function attachVoice(original: Blob, vocal: Blob, current: () => boolean) {
  if (!current()) return;
  if (!await buildVoicePeaks(vocal) || !current()) throw new Error('Не удалось прочитать выделенный вокал.');
  cacheVoiceAudio(vocal);
  const saved = await persistVoiceAudio(original, vocal);
  if (!current()) return;
  toast(saved ? 'Микс и голос сохранены для этого аудио. «Слушать» переключает звук.' : 'Голос готов, но браузер не сохранил аудиокэш. После закрытия может потребоваться загрузка заново.', saved ? 'ok' : 'err');
}

export async function runAudioWorkflow(operation: AudioOperation, options: AlignOptions, hooks: { openSetup: () => Promise<void>; merge: (lines: Line[], only: number[] | null, before: Line[], replace: boolean) => number }, backingOnly = false) {
  if (S.align || S.setup || S.busyAuto || S.transcriptionReview || S.backingReview) return toast('Заверши текущую операцию или проверку результатов.', 'err');
  if (!S.audioBlob) return toast('Сначала подключи исходный аудиофайл.', 'err');
  if (operation === 'words' && !S.lines.length) return toast('Сначала добавь текст или нажми «Получить текст». Выделить голос можно и без текста.', 'err');
  if (operation === 'transcribe' && S.lines.length) return toast('В треке уже есть текст. Получение текста не перезаписывает существующие строки.', 'err');
  if (operation === 'backing' && !S.lines.length) return toast('Сначала добавь основной текст: он помогает отличать бэки от основного вокала.', 'err');
  const layers: AlignmentLayer[] = backingOnly ? ['bgo'] : ['orig', 'bgo'];
  const locate = options.locateLines;
  const only = operation === 'words' ? alignmentSelection(S.picked, W.multi, S.lines.length) : null;
  const source = capture(), sourceLines = S.lines, sourceProject = projectJSON(), begun = Date.now();
  const before = structuredClone(S.lines);
  let replace = false;
  if (operation === 'words') {
    const scope = wordAlignmentScope(only ? only.map(i => before[i]) : before, layers);
    if (!scope.pending && scope.protectedLayers) {
      replace = await confirm(`Все исходные строки уже размечены или защищены (${scope.protectedLayers} дорожек). Поэтому обычная расстановка их пропускает.\nРасставить их заново, заменив прежние тайминги? Перевод не меняется. Перед запуском будет снимок; после применения доступна Ctrl+Z.`);
      if (!replace || !source.current() || projectJSON() !== sourceProject || S.align || S.busyAuto) return;
    } else if (!scope.pending) return toast('Нет исходного текста или бэков для расстановки. Добавь оригинал: перевод автоматически не размечается.', 'err');
  }
  S.alignmentReview = null;
  const token = { cancelled: false }; workflow = token;
  const active = () => source.current() && !token.cancelled;
  let plan = operation === 'transcribe' ? ['upload', 'demucs', 'transcribe', 'align', 'cache'] : operation === 'separate' ? ['upload', 'demucs', 'cache'] : operation === 'backing' ? ['upload', 'demucs', 'karaoke', 'backing', 'cache'] : ['upload', ...(locate ? ['locate'] : []), ...(options.passes > 1 ? ['align'] : [...(locate ? ['recover'] : []), 'align']), 'cache'];
  const stage = (name: string) => { S.align = advanceAudioProgress(S.align, { stage: name, phase: name, done: 0, total: 0, device: '', plan, elapsed: Date.now() - begun }); emit(); };
  stage('check');
  try {
    if (!await checkServer() || !active()) return;
    const state = await api('/api/align?sep=' + options.sep);
    if (!active()) return;
    if (!state.available) { S.align = null; emit(); await hooks.openSetup(); return; }
    stage('upload');
    const uploaded = await uploadOriginal(source.original, options.sep);
    if (!active()) return;
    // The lyrics-trained aligner is as accurate on the full mix (84 % within 100 ms both ways, 1079 words); the others are not.
    // Searching for the lines still needs the voice: 77 of 183 lines found against 64 on the mix.
    const onMix = operation === 'words' && !uploaded.vocals && options.aligner === 'song' && !locate && !backingOnly;
    const separateFirst = !uploaded.vocals && !onMix && (operation === 'words' || operation === 'transcribe');
    if (operation === 'words' && separateFirst) plan = ['upload', 'demucs', ...plan.slice(1)];
    if (operation === 'transcribe' && uploaded.vocals) plan = ['upload', 'transcribe', 'align', 'cache'];
    if (operation === 'words') await snapshot('перед расстановкой слов');
    if (!active() || operation === 'words' && S.lines !== sourceLines) return;
    const project = JSON.parse(projectJSON());
    if (operation === 'words') project.lines = prepareWordAlignment(before, replace, only, layers);
    const body = JSON.stringify(project);
    async function execute(step: AudioOperation) {
      if (!active()) return null;
      if (operation === 'transcribe' && (S.lines.length || projectJSON() !== sourceProject)) throw new Error('Проект изменился; получение текста остановлено.');
      const phase = step === 'separate' ? 'demucs' : step === 'transcribe' ? 'transcribe' : step === 'backing' ? 'backing' : locate ? 'locate' : 'align';
      stage(phase);
      const query = new URLSearchParams({ operation: step, audioKey: uploaded.key, sep: options.sep, asr: options.asr, aligner: options.aligner, passes: String(options.passes), layers: backingOnly ? 'bgo' : 'both', locateLines: step === 'words' && locate ? '1' : '0', detectBack: step === 'backing' ? '1' : '0', lang: S.meta.lang, ...(onMix ? { voice: 'mix' } : {}) });
      const started = await api('/api/align?' + query, { method: 'POST', body });
      try {
        for (;;) {
          if (!active()) return null;
          await new Promise(resolve => setTimeout(resolve, 1000));
          if (!active()) return null;
          const result = await api('/api/align?sep=' + options.sep);
          if (!active()) return null;
          if (started.runId && result.runId !== started.runId) throw new Error('Другой запуск заменил результат на сервере. Чужие данные не применены.');
          if (result.audioKey && result.audioKey !== uploaded.key) throw new Error('Сервер переключился на другое аудио; результат не применён.');
          if (result.running) {
            if (Array.isArray(result.plan) && step === operation && (operation === 'words' || operation === 'backing')) {
              const steps: string[] = result.plan.filter((s: unknown): s is string => typeof s === 'string' && s !== 'upload' && s !== 'cache');
              // The plan is empty until align.py reports it.
              if (steps.length) plan = ['upload', ...new Set([...(separateFirst ? ['demucs'] : []), ...steps]), 'cache'];
            }
            S.align = advanceAudioProgress(S.align, { ...readAudioProgress(result), phase, device: typeof result.device === 'string' ? result.device : '', plan, sub: typeof result.sub === 'string' ? result.sub : undefined, elapsed: Date.now() - begun }); emit(); continue;
          }
          if (result.error) throw new Error(result.error);
          return result;
        }
      } finally {
        // Cancellation can arrive while POST is starting. Stop that owned job once its id is known.
        if (token.cancelled && started.runId) {
          try { const owner = await api('/api/align?sep=' + options.sep); if (owner.running && owner.runId === started.runId) await api('/api/align', { method: 'DELETE' }); } catch { /* The visible cancel action reports server errors. */ }
        }
      }
    }
    if (separateFirst) {
      const separated = await execute('separate');
      if (!separated || !active()) return;
      if (!separated.vocals) throw new Error('Выделение закончилось без вокала. Следующий этап не запущен.');
      if (separated.vocalSource === 'htdemucs' && options.sep !== 'htdemucs') toast(`${options.sep === 'kim-vocal-2' ? 'Kim Vocal 2' : 'RoFormer'} не применён: используется вокал HTDemucs.`, 'err');
    }
    if (operation === 'words' && S.lines !== sourceLines) throw new Error('Текст проекта изменился, пока выделялся голос. Голос сохранён, запусти ещё раз.');
    const result = await execute(operation);
    if (!result || !active()) return;
    let draft: Line[] | null = null, wordSummary = '', wordCount = 0;
    if (operation === 'transcribe') {
      if (S.lines.length || projectJSON() !== sourceProject) throw new Error('Проект изменился во время обработки. Текст не заменён.');
      draft = transcriptionDraft(result.result?.lines);
    }
    if (operation === 'words') {
      if (S.lines !== sourceLines || !result.result?.lines) throw new Error('Текст проекта изменился или сервер не вернул тайминги.');
      const returned = (result.result.lines as Line[]).map(line => backingOnly ? { ...line, sync: { bgo: line.sync?.bgo } } : line);
      const count = hooks.merge(only ? only.map(i => returned[i]) : returned, only, before, replace);
      const scope = wordAlignmentScope(only ? only.map(i => before[i]) : before, layers);
      wordSummary = count ? `Расставлены слова в строках: ${count}. Это черновик; Ctrl+Z — отмена.${!replace && scope.protectedLayers ? ` Защищённых дорожек пропущено: ${scope.protectedLayers}.` : ''}` : result.result.warnings?.length ? 'Новые тайминги не применены.' : 'Результат не добавил новых таймингов: проверь защиту строк и совпадение текста.';
      wordCount = count;
      const reviewBefore = structuredClone(S.lines);
      const candidates = alignmentCandidates(result.result.alignmentCandidates, reviewBefore, only, replace).filter(c => layers.includes(c.layer));
      if (candidates.length) {
        S.alignmentReview = { candidates, before: reviewBefore, audio: source.original, generation: source.generation, replace };
        if (!count) wordSummary = 'Автоматически применённых изменений нет.';
        wordSummary += ` Предложено восстановление строк: ${candidates.length}; доступны по кнопке «Проверить спорные тайминги».`;
      }
    }
    if (operation === 'backing') {
      if (projectJSON() !== sourceProject) throw new Error('Проект изменился во время поиска. Новые бэки не добавлены.');
      const candidates = backingCandidates(result.result?.backingCandidates);
      if (candidates.length) S.backingReview = { candidates, picked: new Set(), audio: source.original, generation: source.generation, project: sourceProject };
      else toast('Новых бэков для проверки не найдено. Текст и тайминги не изменены.');
      emit();
    }
    if (result.vocals) {
      if (operation === 'separate' && result.vocalSource === 'htdemucs' && options.sep !== 'htdemucs') toast(`${options.sep === 'kim-vocal-2' ? 'Kim Vocal 2' : 'RoFormer'} не применён: доступен сохранённый вокал HTDemucs. Это другой разделитель.`, 'err');
      stage('cache');
      const vocal = await downloadVocal(uploaded.key, options.sep, operation === 'separate' ? 'generated' : 'auto');
      if (active()) await attachVoice(source.original, vocal, active);
    } else if (operation === 'separate') throw new Error('Сервер завершил выделение, но не вернул вокал.');
    if (wordSummary && active()) {
      const warnings: string[] = result.result.warnings || [];
      if (only) wordSummary += ` Область: только выделенные строки (${only.map(i => i + 1).join(', ')}). ${locate ? 'Поиск по аудио учитывает всю песню и ручные опоры.' : 'Использованы текущие времена строк.'}`;
      if (backingOnly) wordSummary += ' Изменяются только тайминги введённых бэков; основной текст и его тайминги сохранены.';
      toast(wordSummary + (warnings.length ? ' ' + warnings.join(' ') : ''), wordCount && !warnings.length ? 'ok' : 'err');
    }
    if (draft && active()) {
      if (S.lines.length || projectJSON() !== sourceProject) throw new Error('Проект изменился. Черновик не применён.');
      S.transcriptionReview = { lines: draft, audio: source.original, generation: source.generation, project: sourceProject }; emit();
    }
  } catch (error) { if (active()) toast((operation === 'separate' ? 'Выделение голоса: ' : operation === 'transcribe' ? 'Получение текста: ' : 'Расстановка слов: ') + (error as Error).message, 'err'); }
  finally {
    if (workflow === token) workflow = null;
    S.align = null; emit(); drawWave();
    if (token.cancelled && source.current()) toast('Обработка отменена.');
  }
}

export function canApplyTranscription() {
  const draft = S.transcriptionReview;
  return !!draft && !S.align && !S.busyAuto && !S.editDraft && !S.lines.length && S.audioBlob === draft.audio && session.generation === draft.generation && projectJSON() === draft.project;
}
export function closeTranscription() { S.transcriptionReview = null; emit(); }
export async function applyTranscription() {
  const draft = S.transcriptionReview;
  if (!draft || !canApplyTranscription()) return toast('Трек изменился. Распознанный текст не применён.', 'err');
  await snapshot('перед применением распознанного текста');
  if (S.transcriptionReview !== draft || !canApplyTranscription()) return toast('Трек изменился. Распознанный текст не применён.', 'err');
  snap(); S.transcriptionReview = null;
  setLines(structuredClone(draft.lines), S.duration, true);
  if (S.lines.length) S.sel = { i: 0, k: 0 };
  scheduleSave(); setPage('sync'); emit();
  toast('Распознанный черновик добавлен. Проверь слова и времена на слух. Ctrl+Z — отмена.', 'ok');
}

export async function importVocalFile(file: File, sep: AlignOptions['sep']) {
  if (S.align || S.setup || S.busyAuto || S.transcriptionReview) return toast('Заверши текущую операцию или проверку распознанного текста.', 'err');
  if (!S.audioBlob) return toast('Сначала загрузи исходный микс, затем вокал той же длительности.', 'err');
  const source = capture(); S.align = { stage: 'import', done: 0, total: 0, device: '' }; emit();
  try {
    if (!await checkServer() || !source.current()) return;
    const { key } = await uploadOriginal(source.original, sep);
    if (!source.current()) return;
    await api('/api/align/vocals?audioKey=' + key, { method: 'POST', body: file });
    if (!source.current()) return;
    // Play and cache exactly the validated WAV used by the server's word aligner.
    const vocal = await downloadVocal(key, sep);
    if (source.current()) await attachVoice(source.original, vocal, source.current);
  } catch (error) { if (source.current()) toast('Вокал не подключён: ' + (error as Error).message, 'err'); }
  finally { S.align = null; emit(); drawWave(); }
}
