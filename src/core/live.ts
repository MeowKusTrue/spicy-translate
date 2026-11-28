// Which lines the karaoke preview shows as active and which it keeps painting.
// A line becomes active `look` s before it starts (so CSS transitions land on time) and stays active until shortly
// after its last word; it keeps being painted a bit longer so the last word finishes its fill instead of freezing.
// Overlapping lines (duets, background vocals) are all active at once. `idx` = the newest active line (scroll target).
export function liveLines(R: { a: number; b: number }[], T: number, look = 0.3) {
  let act = -1, idx = -1;
  const live: number[] = [], active: number[] = [];
  for (let i = 0; i < R.length; i++) {
    if (T + look < R[i].a) continue;
    if (act < 0 || R[i].a >= R[act].a) act = i;
    if (T <= R[i].b + 0.6) live.push(i);
    if (T <= R[i].b + 0.15) {
      active.push(i);
      if (idx < 0 || R[i].a >= R[idx].a) idx = i;
    }
  }
  return { act, live, active, idx };
}

/** Exact media-time focus, retaining document indices even when timestamps cross. */
export function currentPreviewLine(R: { a: number; b: number }[], T: number) {
  let active = -1, previous = -1;
  R.forEach((r, i) => {
    if (r.a <= T) {
      if (previous < 0 || r.a >= R[previous].a) previous = i;
      if (T < r.b && (active < 0 || r.a >= R[active].a)) active = i;
    }
  });
  return active >= 0 ? active : previous;
}

/** Find silence in the chronological union, not between adjacent document rows. */
export function previewGaps(R: { a: number; b: number }[], minGap = 3) {
  const sorted = R.map((r, i) => ({ ...r, i })).filter(r => Number.isFinite(r.a) && Number.isFinite(r.b) && r.b >= r.a).sort((x, y) => x.a - y.a || x.i - y.i);
  const gaps: { a: number; b: number; before: number }[] = [];
  let end = 0;
  for (const r of sorted) {
    if (r.a - end >= minGap) gaps.push({ a: end, b: r.a, before: r.i });
    end = Math.max(end, r.b);
  }
  return gaps;
}
