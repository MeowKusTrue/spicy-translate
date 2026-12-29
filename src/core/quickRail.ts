export interface RailConfig { side: 'left' | 'right' | 'off'; labels: boolean; items: string[] }
export const RAIL_DEFAULT: RailConfig = { side: 'left', labels: true, items: ['align', 'syllables', 'fitLine', 'copy', 'paste', 'loop', 'snap'] };

/** A saved panel survives unknown or repeated commands; a broken value means the default panel. */
export function readRail(saved: string | null, known: string[]): RailConfig {
  let v: Partial<RailConfig> | null = null;
  try { v = JSON.parse(saved || 'null'); } catch { /* broken value: default below */ }
  if (!v || typeof v !== 'object' || !Array.isArray(v.items)) return RAIL_DEFAULT;
  return { side: v.side === 'right' || v.side === 'off' ? v.side : 'left', labels: v.labels !== false, items: [...new Set(v.items)].filter(id => known.includes(id)) };
}
export function moveRailItem(items: string[], i: number, by: -1 | 1) {
  const next = [...items], j = i + by;
  if (j < 0 || j >= next.length) return next;
  [next[i], next[j]] = [next[j], next[i]]; return next;
}
