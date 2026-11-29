export interface AudioTrackProgress {
  stage?: string;
  done: number; total: number; pass?: number; passTotal?: number;
  attempted?: number; resolved?: number; unresolved?: number; candidates?: number;
}
export interface AudioProgressState extends AudioTrackProgress {
  stage: string; plan?: string[]; phase?: string;
  subDone?: number; subTotal?: number; bytes?: boolean; track?: 'orig' | 'bgo';
  tracks?: Partial<Record<'orig' | 'bgo', AudioTrackProgress>>;
  /** Highest overall estimate reached in this workflow; counters remain actual per-pass values. */
  progress?: number;
}
const weights: Record<string, number> = { upload: 5, cache: 5, demucs: 30, karaoke: 15, transcribe: 25, locate: 25, recover: 10, backing: 25, align: 30 };
const fraction = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

export function audioStageFraction(state: AudioProgressState | null): number {
  if (!state) return 0;
  if ((state.stage === 'recover' || state.stage === 'backing' || state.stage === 'locate') && state.pass && state.passTotal && state.passTotal > 0) {
    const current = state.total > 0 ? fraction(state.done / state.total) : 1;
    return fraction((state.pass - 1 + current) / state.passTotal);
  }
  if (state.total > 0 && state.done >= state.total) return 1;
  if (state.subTotal && !state.bytes && state.total <= 1) return fraction((state.subDone || 0) / state.subTotal);
  return state.total > 0 ? fraction(state.done / state.total) : 0;
}

/** Weighted stage completion, not a promise of elapsed time or model-download completion. */
export function audioProgressPercent(state: AudioProgressState | null): number {
  if (!state) return 0;
  const plan = state.plan?.length ? state.plan : ['demucs', 'karaoke', 'align'];
  const all = plan.reduce((sum, step) => sum + (weights[step] || 10), 0);
  const actual = plan.indexOf(state.stage), current = actual >= 0 ? actual : plan.indexOf(state.phase || '');
  if (current < 0) return Math.round(fraction((state.progress || 0) / 100) * 100);
  const before = plan.slice(0, current).reduce((sum, step) => sum + (weights[step] || 10), 0);
  return Math.max(Math.round(fraction((before + (actual >= 0 ? (weights[state.stage] || 10) * audioStageFraction(state) : 0)) / all) * 100), Math.round(fraction((state.progress || 0) / 100) * 100));
}

/** Pass/window totals can shrink on retries, and backing restarts its own counters. */
export function advanceAudioProgress<T extends AudioProgressState>(previous: AudioProgressState | null, next: T): T & AudioProgressState {
  const tracks = { ...previous?.tracks, ...next.tracks };
  if (next.track) {
    const { done, total, pass, passTotal, attempted, resolved, unresolved, candidates } = next;
    tracks[next.track] = { stage: next.stage, done, total, pass, passTotal, attempted, resolved, unresolved, candidates };
  }
  return { ...next, tracks, progress: Math.max(audioProgressPercent(previous), audioProgressPercent(next)) };
}

/** Reject malformed API counters instead of displaying NaN, negative counts, or truthy flags. */
export function readAudioProgress(value: unknown): AudioProgressState {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const counter = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0;
  const optional = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
  const pass = (n: unknown) => n === 1 || n === 2 || n === 3 ? n : undefined;
  return {
    stage: typeof raw.stage === 'string' ? raw.stage : 'start', done: counter(raw.done), total: counter(raw.total),
    subDone: counter(raw.subDone), subTotal: counter(raw.subTotal), bytes: raw.bytes === true,
    pass: pass(raw.pass), passTotal: pass(raw.passTotal), track: raw.track === 'orig' || raw.track === 'bgo' ? raw.track : undefined,
    attempted: optional(raw.attempted), resolved: optional(raw.resolved), unresolved: optional(raw.unresolved), candidates: optional(raw.candidates),
  };
}

export function audioProgressDetail(state: AudioProgressState): string {
  const count = (value: number) => Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  const details: string[] = [];
  if (state.track) details.push(state.track === 'bgo' ? 'Бэки' : 'Основной текст');
  if (state.pass && state.passTotal) details.push(`проход ${count(state.pass)} из ${count(state.passTotal)}`);
  if (state.total > 0) details.push(`${state.stage === 'recover' ? 'проверены окна' : state.stage === 'align' ? 'обработаны дорожки строк' : 'обработано'}: ${count(state.done)} из ${count(state.total)}`);
  else if (state.pass) details.push('нет окон для проверки');
  if (state.attempted != null) details.push(`проверок всего: ${count(state.attempted)}`);
  if (state.resolved != null) details.push(`строк с вариантами: ${count(state.resolved)}`);
  if (state.unresolved != null) details.push(`без варианта: ${count(state.unresolved)}`);
  if (state.candidates != null && state.resolved == null) details.push(`вариантов для проверки: ${count(state.candidates)}`);
  return details.join(' · ');
}
