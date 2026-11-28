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
    <h2>Структура песни</h2>
    <div className="graphite-section-list">{sections.map(({ i, label }, k) => <button
      key={i} className="graphite-section" aria-current={k === active ? 'location' : undefined}
      disabled={!!S.editDraft || PREVIEW_EDIT.active} title={label} onClick={() => jump(i)}>
      <span>{label}</span><time>{mmss(S.lines[i].t)}</time>
    </button>)}</div>
    <div className="graphite-track-summary"><b>{S.meta.artist || 'Текущий проект'}</b>
      <span>{S.lines.length} строк · {S.meta.mode === 'original' ? 'Оригинал' : S.meta.mode === 'translation' ? 'Перевод' : 'Два языка'}</span>
      <span>{S.hasAudio ? 'Аудио загружено' : 'Аудио не загружено'}</span>
      <p>Выбери строку в тексте.<br />Слова и время — на таймлайне.</p>
    </div>
  </nav>;
}

export function StudioIcon({ kind }: { kind: 'wave' | 'undo' | 'redo' | 'search' }) {
  const paths = {
    wave: 'M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4',
    undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12',
    redo: 'm16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12',
    search: 'm16 16 5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  };
  return <svg className="studio-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]} /></svg>;
}
