/** Shared by downloads, linked project folders and server exports. Language belongs in the document. */
export function exportFilename(meta: { artist: string; title: string; lang?: string }, extension: string): string {
  const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();
  const base = [clean(meta.artist), clean(meta.title)].filter(Boolean).join(' - ') || 'lyrics';
  return `${base}.${extension}`;
}
