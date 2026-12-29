// «Авто-тайминг»: the local server runs the experiments/auto-align prototype (Demucs + wav2vec2) on the track's audio;
// word timings come back flagged auto (dashed), hand-marked words are never touched. Also brings the separated voice.
import { alignmentSelection, mergeWordAlignment } from './core/index.ts';
import { audioProgressDetail, audioProgressPercent, audioStageFraction } from './core/audioProgress.ts';
import { S, emit, ls, toast } from './state.ts';
import { addBacking, alignmentCandidateKey, alignOptions, type AlignOptions, type AlignmentLayer } from './core/autoAlign.ts';
import { checkServer } from './live.ts';
import { projectJSON, scheduleSave, snapshot } from './persist.ts';
import { afterSyncChange, snap } from './sync.ts';

import type { Line } from './core/index.ts';
import { W } from './waveform/wave.ts';
import { session } from './projectSession.ts';
import { pause } from './audio.ts';
import { cancelAudioWorkflow, importVocalFile, runAudioWorkflow, type AudioOperation } from './audioWorkflow.ts';
import { alignBackend, alignPresetMatch, alignPresetOptions, readAlignConfig, type AlignPreset } from './core/alignOptions.ts';

const savedConfig = readAlignConfig(ls.get('alignConfig'), ls.get('alignModels'));
export let modelOptions: AlignOptions = savedConfig.options;
export let backendSelection = savedConfig.backend;
const saveAlignConfig = () => ls.set('alignConfig', JSON.stringify({ version: 1, options: modelOptions, backend: backendSelection }));
export function setModelOptions(value: Partial<AlignOptions>) { modelOptions = { ...alignOptions({ ...modelOptions, ...value }), detectBack: false }; saveAlignConfig(); emit(); }
/** Installation target only: changing this does not reinstall or switch the running backend. */
export function setAlignBackend(value: string) {
  backendSelection = alignBackend(value); if (S.alignPanel) S.alignPanel.pick = backendSelection;
  saveAlignConfig(); emit();
}
export const applyAlignPreset = (preset: AlignPreset, backend: string) => setModelOptions(alignPresetOptions(preset, S.meta.lang, backend));
export const currentAlignPreset = (backend: string) => alignPresetMatch(modelOptions, S.meta.lang, backend);
/** The installed build decides what runs; before installation, the chosen or the detected device. */
export function alignRunBackend() {
  const p = S.alignPanel; if (!p) return '';
  return p.st?.installed && !p.st.external && p.st.backend || (p.pick === 'auto' ? p.gpu?.backend : p.pick) || '';
}
export const STAGES: Record<string, string> = { check: 'проверяю сервер и кэш', upload: 'подключаю исходное аудио', cache: 'сохраняю аудио и готовлю результат', start: 'запуск', import: 'подключаю вокал', device: 'загружаю модели', demucs: 'выделяю голос', karaoke: 'делю голос и бэк', transcribe: 'распознаю текст', locate: 'ищу строки по аудио', recover: 'восстанавливаю пропущенные строки', backing: 'распознаю бэки', align: 'подгоняю слова' };
export const stageFrac = (state = S.align) => audioStageFraction(state);
export const alignLabel = () => { const a = S.align; if (!a) return ''; const detail = audioProgressDetail(a); return `${STAGES[a.stage] || a.stage}${detail ? ' · ' + detail : '…'}`; };
/** overall progress of a run, 0..100, by the stages it will go through (plan from align.py) */
export const alignPct = () => audioProgressPercent(S.align);
/** «ещё ~1:20» from the time so far (once there is something to go by) */
export function alignEta() {
  const a = S.align, p = alignPct(); if (!a?.elapsed || p < 8 || p >= 99) return '';
  const s = Math.round(a.elapsed / 1000 * (100 - p) / p); return s < 60 ? `~${s} с` : `~${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export async function cancelAlign() { if (S.align?.stage === 'import') return toast('Проверка загруженного вокала уже идёт. Дождись завершения; исходный микс не меняется.'); cancelAudioWorkflow(); try { await api('/api/align', { method: 'DELETE' }); toast('Авто-тайминг: отменяю…'); } catch (e) { toast('Не вышло отменить: ' + (e as Error).message, 'err'); } }
export const DEVICES: Record<string, string> = { cuda: 'видеокарта NVIDIA', xpu: 'видеокарта Intel', dml: 'видеокарта (DirectML)', cpu: 'процессор' };

async function api(path: string, init?: RequestInit) { const r = await fetch(path, init); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; }
export const selectedAlignLines = () => alignmentSelection(S.picked, W.multi, S.lines.length);
export function autoAlign(operation: AudioOperation = 'words') {
  return runAudioWorkflow(operation, { ...modelOptions, detectBack: false }, { openSetup: openAlignPanel, merge });
}
export function alignExistingBacking() {
  return runAudioWorkflow('words', { ...modelOptions, detectBack: false }, { openSetup: openAlignPanel, merge }, true);
}
export function importVocals(file: File) { return importVocalFile(file, modelOptions.sep); }
export function canApplyAlignmentCandidate(row: number, layer: AlignmentLayer = 'orig') {
  const draft = S.alignmentReview, candidate = draft?.candidates.find(c => c.row === row && c.layer === layer);
  return !!(draft && candidate && !S.align && S.audioBlob === draft.audio && session.generation === draft.generation
    && S.lines[row] && mergeWordAlignment(S.lines[row], candidate.line, draft.before[row], draft.replace));
}
export function closeAlignmentReview() { pause(); S.alignmentReview = null; emit(); }
export function applyAlignmentCandidates(rows: (number | { row: number; layer: AlignmentLayer })[]) {
  const draft = S.alignmentReview; if (!draft) return;
  const keys = new Set(rows.map(value => typeof value === 'number' ? alignmentCandidateKey(value) : alignmentCandidateKey(value.row, value.layer)));
  const selected = draft.candidates.filter(c => keys.has(alignmentCandidateKey(c.row, c.layer)) && canApplyAlignmentCandidate(c.row, c.layer));
  if (!selected.length) return toast('Нет подходящих строк: проект или разметка изменились.', 'err');
  const changes = new Map<number, Line>();
  for (const candidate of selected) {
    const current = changes.get(candidate.row) || S.lines[candidate.row];
    const next = mergeWordAlignment(current, candidate.line, current, draft.replace);
    if (next) changes.set(candidate.row, next);
  }
  if (!changes.size) return;
  snap();
  for (const [row, next] of changes) { S.lines[row] = next; draft.before[row] = structuredClone(next); }
  afterSyncChange(true); scheduleSave();
  draft.candidates = draft.candidates.filter(c => !selected.includes(c));
  if (!draft.candidates.length) closeAlignmentReview(); else emit();
  toast(`Применены варианты дорожек: ${selected.length}. Ctrl+Z — отмена.`, 'ok');
}
export function canAcceptBacking() {
  const draft = S.backingReview;
  return !!draft && !S.align && !S.busyAuto && !S.editDraft && S.audioBlob === draft.audio && session.generation === draft.generation && projectJSON() === draft.project;
}
export function closeBackingReview() { pause(); S.backingReview = null; emit(); }
export async function acceptBacking() {
  const draft = S.backingReview;
  if (!draft || !canAcceptBacking()) return toast('Трек изменился. Найденные бэки не добавлены.', 'err');
  const selected = draft.candidates.filter((_, i) => draft.picked.has(i));
  if (!selected.length) return;
  const next = addBacking(S.lines, selected), count = next.length - S.lines.length;
  if (!count) { closeBackingReview(); return toast('Выбранные бэки уже есть в проекте.'); }
  await snapshot('перед добавлением найденных бэков');
  if (S.backingReview !== draft || !canAcceptBacking()) return toast('Трек изменился. Найденные бэки не добавлены.', 'err');
  snap(); S.lines = next; afterSyncChange(true); scheduleSave(); closeBackingReview();
  toast(`Добавлены бэки: ${count}. Проверь текст и тайминги на слух. Ctrl+Z — отмена.`, 'ok');
}
/** take auto timings for lines whose texts still match; anything marked by hand here stays as it is */
function merge(res: Line[], only: number[] | null, before: Line[], replace = false) {
  const changes = S.lines.flatMap((line, i) => {
    const result = res[only ? only.indexOf(i) : i];
    if (!result || !before[i]) return [];
    const next = mergeWordAlignment(line, result, before[i], replace);
    return next ? [{ i, next }] : [];
  });
  if (!changes.length) return 0;
  snap(); for (const { i, next } of changes) S.lines[i] = next;
  afterSyncChange(true); scheduleSave(); return changes.length;
}

/* ---------- the «Авто-тайминг» panel: GPU found, which PyTorch build, install with progress, cancel, remove ---------- */
export type Gpu = { names: string[]; backend: string; why: string; cu?: string; memoryTotal?: number; memoryFree?: number };
export type SetupState = { running: boolean; step: string; pct: number; error: string; installed: boolean; backend: string; file: string; got: number; size: number; last: string; bytes?: number; dir: string; external: boolean };
let polling = false;
async function refresh(withSize = false) {
  const p = S.alignPanel; if (!p) return;
  const status = await api('/api/align/setup' + (withSize ? '?size=1' : ''));
  if (S.alignPanel !== p) return;
  p.st = status; emit();
}
export async function openAlignPanel() {
  const p = S.alignPanel = { gpu: null, st: null, pick: backendSelection, err: '' }; emit();
  const fail = (m: string) => { if (S.alignPanel === p) { p.err = m; emit(); } };
  try { await refresh(); }
  catch { return fail(await checkServer().catch(() => false)
    ? 'Сервер не ответил на запрос установки — попробуй ещё раз.'
    : 'Сервер старой версии или недоступен. Перезапусти его: в Claude Code /mcp → spicy-translate → Reconnect (или закрой Claude Code), либо открой редактор приложением / батником.'); }
  if (S.alignPanel !== p) return;
  api('/api/align/gpu').then(g => { if (S.alignPanel === p) { S.alignPanel.gpu = g; if (!ls.get('alignConfig') && !ls.get('alignModels')) applyAlignPreset('balanced', alignRunBackend()); else emit(); } }).catch(() => { if (S.alignPanel === p) { S.alignPanel.gpu = { names: [], backend: 'cpu', why: 'не удалось определить видеокарту' }; emit(); } });
  if (S.alignPanel.st?.running) poll();
}
export const refreshAlignSize = () => refresh(true).catch(() => {});
export const closeAlignPanel = () => { S.alignPanel = null; emit(); };
async function poll() {
  if (polling) return; polling = true;
  try {
    for (;;) {
      await new Promise(r => setTimeout(r, 1000));
      if (!S.alignPanel && !S.setup) break;
      const p = S.alignPanel, j: SetupState = await api('/api/align/setup');
      S.setup = j.running ? { step: j.step, pct: j.pct } : null;
      if (p && S.alignPanel === p) p.st = j;
      emit();
      if (!j.running) {
        if (j.error) toast('Установка авто-тайминга: ' + j.error, j.error === 'отменено' ? 'ok' : 'err');
        else if (j.installed) toast('Авто-тайминг установлен. Жми «✨ Авто-тайминг».', 'ok');
        if (S.alignPanel) await refresh(true);
        break;
      }
    }
  } finally { polling = false; }
}
export async function installAlign(reinstall = false) {
  const p = S.alignPanel; if (!p) return;
  await api('/api/align/setup', { method: 'POST', body: JSON.stringify({ backend: p.pick === 'auto' ? undefined : p.pick, reinstall }) });
  S.setup = { step: 'старт', pct: 0 }; emit(); poll();
}
export async function cancelOrRemoveAlign() {
  const p = S.alignPanel; if (!p?.st) return;
  if (!p.st.running && !await confirm(`Удалить авто-тайминг${p.st.bytes ? ` (${(p.st.bytes / 1e9).toFixed(1)} ГБ)` : ''}? Модели в кэше HuggingFace / torch останутся.`)) return;
  await api('/api/align/setup', { method: 'DELETE' }); await refresh(true);
}
export const openFolder = (what: 'python' | 'data') => api('/api/open?what=' + what, { method: 'POST' }).catch(e => toast((e as Error).message, 'err'));
export const setupLabel = () => S.setup ? `${S.setup.step}${S.setup.pct ? ' · ' + S.setup.pct + '%' : ''}` : '';
