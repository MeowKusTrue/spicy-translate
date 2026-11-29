/** Source phrases sit above word tracks; audio occupies the remaining bottom area. */
export function timelineLaneGeometry(h: number, main: number, back: number, lines: number, showLines: boolean) {
  let mH = main, bH = back, lH = showLines ? lines : 0;
  const room = h - 9 - 64, sum = mH + bH + lH;
  if (sum > room) { const k = Math.max(.3, room / sum); mH *= k; bH *= k; lH *= k; }
  mH = Math.round(mH); bH = Math.round(bH); lH = Math.round(lH);
  const lY = 3, mY = showLines ? lY + lH + 3 : 3, bY = mY + mH + 3, wY = bY + bH + 3;
  return { mY, mH, bY, bH, wY, lY, lH, aEnd: h };
}
