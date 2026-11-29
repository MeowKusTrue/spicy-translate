import { expect, it } from 'vitest';
import { timelineLaneGeometry } from '../src/core/timelineLanes.ts';
it('puts phrases above words and leaves the bottom entirely for seeking audio', () => {
  const g = timelineLaneGeometry(300, 58, 42, 26, true);
  expect(g.lY + g.lH).toBeLessThan(g.mY);
  expect(g.mY + g.mH).toBeLessThan(g.bY);
  expect(g.bY + g.bH).toBeLessThan(g.wY);
  expect(g.aEnd).toBe(300);
});
it('hiding phrases frees their height and keeps audio usable in small docks', () => {
  for (const height of [180,300,500]) {
    const on = timelineLaneGeometry(height,58,42,26,true), off = timelineLaneGeometry(height,58,42,26,false);
    expect(off.lH).toBe(0); expect(off.mY).toBe(3);
    expect(off.wY).toBeLessThan(on.wY);
    expect(off.aEnd-off.wY).toBeGreaterThan(60);
  }
});
