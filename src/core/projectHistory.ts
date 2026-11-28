import type { Snap } from '../persist.ts';

export interface RecentProject { key: string; latest: Snap; history: Snap[] }

/** Project heads for the picker; history stays intact for explicit version recovery. */
export function recentProjects(snaps: readonly Snap[]): RecentProject[] {
  const groups = new Map<string, RecentProject>();
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const sorted = [...snaps].sort((a, b) => b.at - a.at || (b.id ?? 0) - (a.id ?? 0));
  for (const s of sorted) {
    // Old snapshots have no project UUID. Never guess that unrelated untitled work is one project.
    const artist = norm(s.artist), title = norm(s.title);
    const key = artist || title ? JSON.stringify([artist, title]) : `unnamed:${s.id ?? `${s.at}:${s.json}`}`;
    const group = groups.get(key);
    if (group) group.history.push(s);
    else groups.set(key, { key, latest: s, history: [s] });
  }
  return [...groups.values()];
}
