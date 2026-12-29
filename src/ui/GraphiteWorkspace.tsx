import { S, isTr, layerText } from '../state.ts';
import { mmss, plainW, type Layer } from '../core/index.ts';
import { focusLine } from '../lineEdit.ts';
import { seekTo } from '../audio.ts';
import { PREVIEW_EDIT } from '../previewEdit.ts';

/** Navigate existing section boundaries; unsectioned songs get useful row ranges. */
export function GraphiteNavigation() {
  const sections: { i: number; label: string }[] = [];
  S.lines.forEach((line, i) => {
    if (line.sec) sections.push({ i, label: line.sec });
  });
  if (sections.length) {
    if (sections[0].i !== 0) sections.unshift({ i: 0, label: 'Начало песни' });
  } else {
    for (let i = 0; i < S.lines.length; i += 8) sections.push({ i, label: `Строки ${i + 1}–${Math.min(i + 8, S.lines.length)}` });
  }
  const selected = S.sel?.i ?? 0;
  const active = sections.reduce((found, section, i) => section.i <= selected ? i : found, -1);
  const jump = (i: number) => {
    if (S.editDraft || PREVIEW_EDIT.active) return;
    const line = S.lines[i];
    const preferred: Layer[] = isTr(S.layer) ? [S.layer, 'tr', 'bg', 'orig', 'bgo'] : [S.layer, 'orig', 'bgo', 'tr', 'bg'];
    const layer = preferred.find(k => plainW(layerText(line, k)).trim()) || S.layer;
    focusLine(i, layer);
    seekTo(line.t);
    document.getElementById('ln' + i)?.scrollIntoView({ block: 'nearest' });
  };
  return <nav className="graphite-structure" aria-label="Структура песни">
    <small>Перейти к части</small>
    <div className="graphite-section-list">{sections.map(({ i, label }, k) => <button
      key={i} className="graphite-section" aria-current={k === active ? 'location' : undefined}
      disabled={!!S.editDraft || PREVIEW_EDIT.active} title={label} onClick={() => jump(i)}>
      <span>{label}</span><time>{mmss(S.lines[i].t)}</time>
    </button>)}</div>
  </nav>;
}

export function StudioIcon({ kind }: { kind: 'volume' | 'undo' | 'redo' | 'plus' | 'minus' | 'prev' | 'next' | 'settings' }) {
  const paths = {
    volume: 'M4 9v6h4l5 4V5L8 9zM16.500 8.500a5 5 0 0 1 0 7M19 6a8.500 8.500 0 0 1 0 12',
    undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12',
    redo: 'm16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    prev: 'm14 6-6 6 6 6',
    next: 'm10 6 6 6-6 6',
    settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  };
  return <svg className="studio-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]} /></svg>;
}
