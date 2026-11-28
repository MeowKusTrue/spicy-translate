/** Natural cubic interpolation of the upstream Spring renderer's motion targets.
 * Spikerko/spicy-lyrics 1c02f47, src/utils/Lyrics/Animator/Lyrics/LyricsAnimator.ts.
 * The preview supplies media progress; its springs ease toward these targets.
 */
export function motionCurve(pts: [number, number][]) {
  const n = pts.length, x = pts.map(p => p[0]), y = pts.map(p => p[1]), m = new Array(n).fill(0);
  const h = x.slice(1).map((v, i) => v - x[i]), c = new Array(n).fill(0), d = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const a = h[i - 1], b = 2 * (h[i - 1] + h[i]) - a * c[i - 1];
    c[i] = h[i] / b;
    d[i] = (6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1]) - a * d[i - 1]) / b;
  }
  for (let i = n - 2; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
  return (t: number) => {
    let i = 0; while (i < n - 2 && t > x[i + 1]) i++;
    const a = x[i + 1] - t, b = t - x[i], w = h[i];
    return (m[i] * a ** 3 + m[i + 1] * b ** 3) / (6 * w) + (y[i] / w - m[i] * w / 6) * a + (y[i + 1] / w - m[i + 1] * w / 6) * b;
  };
}
const scale = motionCurve([[0, .95], [.7, 1.0505], [1, 1]]);
const letterScale = motionCurve([[0, .95], [.7, 1.175], [1, 1]]);
const lift = motionCurve([[0, .01], [.9, -1 / 60], [1, 0]]);
const letterLift = motionCurve([[0, .01], [.9, -1 / 56], [1, 0]]);
const glow = motionCurve([[0, 0], [.15, 1], [.6, 1], [1, 0]]);
export function karaokeMotion(progress: number, letter = false) {
  const p = Number.isNaN(progress) ? 0 : Math.max(0, Math.min(1, progress));
  return { s: (letter ? letterScale : scale)(p), y: (letter ? letterLift : lift)(p), g: glow(p) };
}

/** Spring emphasis is a wave within the word: the active letter leads, earlier
 * letters trail it, upcoming letters wait at rest. This changes motion only;
 * fill and stored word/letter windows remain on their own media timestamps.
 */
export function karaokeLetterMotion(wordProgress: number, index: number, count: number) {
  if (wordProgress >= 1) return { s: 1, y: 0, g: 0 };
  const rest = { s: .95, y: .01, g: 0 };
  if (!(wordProgress > 0) || count <= 0) return rest;
  const position = wordProgress * count, current = Math.floor(position);
  if (index > current) return rest;
  const lead = karaokeMotion(position - current, true), behind = current - index;
  const share = 1 / (1 + behind ** 2.8);
  return { s: rest.s + (lead.s - rest.s) * share, y: rest.y + (lead.y - rest.y) * share, g: lead.g / (1 + .9 * behind) };
}

/** Fill is media position, not an eased animation: averaging letters must preserve word progress. */
export function karaokeFill(progress: number) {
  return -20 + 120 * Math.max(0, Math.min(1, Number.isNaN(progress) ? 0 : progress));
}

/** Spring syllables expand away from their shared join; the middle part stays centred. */
export function springSyllableOrigin(joinedBefore: boolean, joinedAfter: boolean, rtl = false) {
  const origin = joinedBefore === joinedAfter ? .5 : joinedAfter ? 1 : 0;
  return rtl ? 1 - origin : origin;
}

/** Only the presentation of emphasized syllables is trimmed; input timings stay untouched. */
export function springEmphasisEnd(a: number, b: number) { return b - a >= 1 ? b - .25 : b; }

/** Ordinary words fill linearly; the active Spring letter uses the upstream sine easing. */
export function springLetterFill(progress: number) {
  const p = Number.isNaN(progress) ? 0 : Math.max(0, Math.min(1, progress));
  return -20 + 60 * (1 - Math.cos(Math.PI * p));
}

/** Damped spring, with a deterministic snap for paused and seek frames (dt = 0). */
export class KaraokeSpring {
  v = 0; g: number; p: number; f: number; d: number;
  constructor(p: number, f: number, d: number) { this.p = this.g = p; this.f = f; this.d = d; }
  step(dt: number) {
    if (dt <= 0) { this.p = this.g; this.v = 0; return this.p; }
    const w = this.f * 2 * Math.PI, z = this.d, wd = w * Math.sqrt(1 - z * z), o = this.p - this.g, e = Math.exp(-z * w * dt), cs = Math.cos(wd * dt), sn = Math.sin(wd * dt);
    this.p = this.g + e * (o * cs + (this.v + z * w * o) / wd * sn);
    this.v = e * (this.v * cs - (w * w * o + z * w * this.v) / wd * sn);
    return this.p;
  }
}
