import { beforeEach, expect, it, vi } from 'vitest';
import type { Line } from '../src/core/types.ts';
const mock = vi.hoisted(() => ({
  state: {} as Record<string, unknown>, generation: { generation: 0 },
  snapshot: vi.fn(), snap: vi.fn(), changed: vi.fn(), save: vi.fn(), pause: vi.fn(), toast: vi.fn(),
}));
vi.mock('../src/state.ts', () => ({ S: mock.state, emit: vi.fn(), ls: { get: () => '{}', set: vi.fn() }, toast: mock.toast }));
vi.mock('../src/persist.ts', () => ({ projectJSON: () => JSON.stringify(mock.state.lines), snapshot: mock.snapshot, scheduleSave: mock.save }));
vi.mock('../src/sync.ts', () => ({ snap: mock.snap, afterSyncChange: mock.changed }));
vi.mock('../src/projectSession.ts', () => ({ session: mock.generation }));
vi.mock('../src/audio.ts', () => ({ pause: mock.pause }));
vi.mock('../src/audioWorkflow.ts', () => ({ runAudioWorkflow: vi.fn(), importVocalFile: vi.fn(), cancelAudioWorkflow: vi.fn() }));
vi.mock('../src/waveform/wave.ts', () => ({ W: { multi: [] } }));
vi.mock('../src/live.ts', () => ({ checkServer: vi.fn() }));
import { S } from '../src/state.ts';
import { acceptBacking, applyAlignmentCandidates, canAcceptBacking, closeBackingReview } from '../src/autoAlign.ts';
import { alignmentCandidates } from '../src/core/autoAlign.ts';

const proposal: Line = { t: 1, end: 2, text: '', tr: '', bg: { text: 'new echo', tr: '' } };
function review(picked = new Set<number>()) {
  S.backingReview = { candidates: [proposal, structuredClone(proposal)], picked, audio: S.audioBlob!, generation: mock.generation.generation, project: JSON.stringify(S.lines) };
}
beforeEach(() => {
  vi.clearAllMocks(); mock.snapshot.mockResolvedValue(undefined); mock.generation.generation = 0;
  Object.assign(S, { audioBlob: new Blob(['original']), align: null, busyAuto: false, editDraft: null, alignmentReview: null, backingReview: null,
    lines: [{ t: 8, end: 9, text: 'first', tr: 'translation', sync: { orig: [{ a: 8, b: 9 }] } }, { t: 2, end: 3, text: 'second', tr: '' }] });
});
it('closing or accepting no selection leaves all project data unchanged', async () => {
  const before = structuredClone(S.lines); review(); await acceptBacking();
  expect(S.lines).toEqual(before); expect(mock.snapshot).not.toHaveBeenCalled();
  closeBackingReview(); expect(S.backingReview).toBeNull(); expect(S.lines).toEqual(before); expect(mock.snap).not.toHaveBeenCalled();
});
it('inserts only selected proposals once, appends without reordering, and records undo', async () => {
  const before = structuredClone(S.lines); review(new Set([0, 1])); await acceptBacking();
  expect(S.lines.slice(0, 2)).toEqual(before); expect(S.lines).toHaveLength(3); expect(S.lines[2].bg?.text).toBe('new echo');
  expect(mock.snap).toHaveBeenCalledOnce(); expect(mock.snapshot).toHaveBeenCalledOnce(); expect(mock.save).toHaveBeenCalledOnce();
  expect(S.backingReview).toBeNull();
});
it('does not create an undo entry when chosen backing already exists', async () => {
  S.lines.push(structuredClone(proposal)); review(new Set([0])); const before = structuredClone(S.lines);
  await acceptBacking(); expect(S.lines).toEqual(before); expect(mock.snap).not.toHaveBeenCalled(); expect(mock.snapshot).not.toHaveBeenCalled();
});
it.each(['audio', 'generation', 'text'] as const)('rejects stale %s before insertion', async kind => {
  review(new Set([0]));
  if (kind === 'audio') S.audioBlob = new Blob(['replacement']);
  if (kind === 'generation') mock.generation.generation++;
  if (kind === 'text') S.lines[0].text = 'edited';
  const before = structuredClone(S.lines); expect(canAcceptBacking()).toBe(false);
  await acceptBacking(); expect(S.lines).toEqual(before); expect(mock.snapshot).not.toHaveBeenCalled(); expect(mock.snap).not.toHaveBeenCalled();
});
it('rechecks ownership after asynchronous snapshot before mutating', async () => {
  review(new Set([0])); mock.snapshot.mockImplementation(async () => { mock.generation.generation++; });
  const before = structuredClone(S.lines); await acceptBacking(); expect(S.lines).toEqual(before); expect(mock.snap).not.toHaveBeenCalled();
});
it('applies backing candidate alone without resetting original, and keeps the other candidate usable', () => {
  S.lines = [{t:0,end:4,text:'lead',tr:'translation',bg:{text:'echo',tr:'эхо'}}];
  const before = structuredClone(S.lines);
  const candidates = alignmentCandidates([
    {row:0,layer:'orig',line:{...before[0],sync:{orig:[{a:.2,b:1}]}}},
    {row:0,layer:'bgo',line:{...before[0],sync:{orig:[{a:99,b:100}],bgo:[{a:2,b:3}]}}},
  ],before,null);
  S.alignmentReview = {candidates,before,audio:S.audioBlob!,generation:0,replace:false};
  applyAlignmentCandidates([{row:0,layer:'bgo'}]);
  expect(S.lines[0].sync?.orig).toBeUndefined(); expect(S.lines[0].sync?.bgo).toEqual([{a:2,b:3,g:1}]);
  expect(S.alignmentReview?.candidates.map(c=>c.layer)).toEqual(['orig']);
  applyAlignmentCandidates([{row:0,layer:'orig'}]);
  expect(S.lines[0].sync?.orig).toEqual([{a:.2,b:1,g:1}]); expect(S.lines[0].sync?.bgo).toEqual([{a:2,b:3,g:1}]);
  expect(mock.snap).toHaveBeenCalledTimes(2); expect(S.alignmentReview).toBeNull();
});
