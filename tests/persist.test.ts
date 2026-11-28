import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Browser-only rendering/audio modules are irrelevant to durable storage, and import DOM at startup.
vi.mock('../src/preview.ts', () => ({ buildPreview: vi.fn() }));
vi.mock('../src/live.ts', () => ({ LIVE: { applying: false }, pushLive: vi.fn() }));
vi.mock('../src/load.ts', () => ({ setLines: vi.fn(), setMode: vi.fn() }));
vi.mock('../src/audio.ts', () => ({ audio: {}, pause: vi.fn(), clearVoiceAudio: vi.fn() }));
vi.mock('../src/waveform/wave.ts', () => ({ clearProjectWave: vi.fn() }));
vi.mock('../src/folder.ts', () => ({ detachFolder: vi.fn() }));
vi.mock('../src/hotkeys.ts', () => ({ setPage: vi.fn() }));
vi.mock('../src/previewEdit.ts', () => ({ PREVIEW_EDIT: { active: false } }));
vi.mock('../src/audioCache.ts', () => ({ clearLastOriginalReference: vi.fn(), syncOriginalReference: () => true }));

import { S } from '../src/state.ts';
import { listSnaps, saveProject, snapshot } from '../src/persist.ts';

const storage = new Map<string, string>();
const records: unknown[] = [];
let transactions: any[] = [];

beforeEach(() => {
  storage.clear(); records.length = 0; transactions = [];
  Object.assign(S.meta, { title: 'Song', artist: 'Artist', lang: 'ru', mode: 'original', md: [] });
  S.lines = [{ t: 0, end: 2, text: 'hello', tr: '' }];
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) });
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request: any = {};
      queueMicrotask(() => {
        request.result = {
          transaction: () => {
            const tx: any = { objectStore: () => ({
              add: (rec: unknown) => { tx.record = rec; },
              getAll: () => { const q: any = {}; queueMicrotask(() => { q.result = [...records]; q.onsuccess(); }); return q; },
            }) };
            transactions.push(tx); return tx;
          },
        };
        request.onsuccess();
      });
      return request;
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

async function pendingTransaction() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  return transactions.at(-1);
}

describe('project persistence', () => {
  it('updates the existing autosave entry instead of adding an entry for every save', () => {
    saveProject();
    S.lines[0].text = 'edited'; saveProject(); saveProject();
    expect([...storage.keys()].filter(k => k.startsWith('proj:'))).toEqual(['proj:artist - song']);
    expect(JSON.parse(storage.get('proj:artist - song')!).lines[0].text).toBe('edited');
    expect(JSON.parse(storage.get('last')!).lines[0].text).toBe('edited');
    expect(transactions).toHaveLength(0);
  });

  it('retries the same snapshot after an aborted transaction and deduplicates only committed snapshots', async () => {
    const body = JSON.stringify({ meta: S.meta, lines: S.lines });
    let settled = false;
    const failed = snapshot('test', body).then(() => { settled = true; });
    const first = await pendingTransaction();
    expect(settled).toBe(false);
    first.onabort(); await failed;
    const retried = snapshot('test', body);
    const second = await pendingTransaction();
    expect(second).not.toBe(first);
    records.push(second.record); second.oncomplete(); await retried;
    expect((await listSnaps()).map(s => s.json)).toEqual([body]);
    const count = transactions.length;
    await snapshot('test', body);
    expect(transactions).toHaveLength(count);
  });

  it('coalesces concurrent saves of the same snapshot into one committed version', async () => {
    const body = JSON.stringify({ meta: S.meta, lines: [{ ...S.lines[0], text: 'concurrent version' }] });
    const first = snapshot('manual', body), second = snapshot('auto', body);
    const tx = await pendingTransaction();
    expect(transactions).toHaveLength(1);
    records.push(tx.record); tx.oncomplete();
    await Promise.all([first, second]);
    expect((await listSnaps()).map(s => s.json)).toEqual([body]);
  });
});
