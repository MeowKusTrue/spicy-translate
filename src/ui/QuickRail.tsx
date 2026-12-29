import { useEffect } from 'react';
import { S, emit, isBg, isTr, ls, mkLayer, toast } from '../state.ts';
import { setLoop, setSnap } from '../hotkeys.ts';
import { resetLine, setLayer, spreadSelLine } from '../sync.ts';
import { addBgHere, addLineHere, copyTiming, fitLines, pasteTimingHere, repeatChorus } from '../lineEdit.ts';
import { reviewProject } from '../exporting.ts';
import { autoAlign } from '../autoAlign.ts';
import { openRecording } from '../recording.ts';
import { drawWave } from '../waveform/wave.ts';
import { openPalette } from './Palette.tsx';
import { openSyllableReview } from './SyllableReview.tsx';
import { inspectorOpen, toggleInspector } from './WordInspector.tsx';
import { workspaceLayout } from './layout.ts';
import { useDialogFocus } from './dialogFocus.ts';
import { RAIL_DEFAULT, moveRailItem, readRail, type RailConfig } from '../core/quickRail.ts';
import '../quickRail.css';

/** `edits` marks commands that must wait while a text or syllable draft is open. */
type Tool = { name: string; label: string; path: string; run: () => unknown; edits?: boolean; on?: () => boolean };
const TOOLS: Record<string, Tool> = {
  align: { name: 'Расставить слова по голосу', label: 'Расставить', path: 'M4 12h2M9 7v10M13 4v16M17 8v8M20 12h1', run: () => autoAlign('words'), edits: true },
  vocal: { name: 'Выделить голос', label: 'Голос', path: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v4', run: () => autoAlign('separate') },
  syllables: { name: 'Разбить слово по слогам', label: 'По слогам', path: 'M4 7h5v10H4zM15 7h5v10h-5zM12 4v16', run: openSyllableReview, edits: true },
  fitLine: { name: 'Подогнать строку под её слова', label: 'Подогнать', path: 'M4 5v14M20 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3', run: () => S.sel ? fitLines(S.sel.i) : toast('Сначала выбери строку.', 'err'), edits: true },
  fitAll: { name: 'Подогнать все строки', label: 'Все строки', path: 'M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4', run: () => fitLines(), edits: true },
  copy: { name: 'Копировать ритм строки', label: 'Копировать', path: 'M9 9h11v11H9zM5 15H4V4h11v1', run: copyTiming, edits: true },
  paste: { name: 'Вставить тайминги', label: 'Вставить', path: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM12 11v6M9 14l3 3 3-3', run: pasteTimingHere, edits: true },
  repeat: { name: 'Тайминг строки на повторы припева', label: 'На повторы', path: 'M4 9h13l-3-3M20 15H7l3 3', run: repeatChorus, edits: true },
  spread: { name: 'Раскидать слова строки ровно', label: 'Поровну', path: 'M4 8v8M9 8v8M15 8v8M20 8v8', run: spreadSelLine, edits: true },
  reset: { name: 'Сбросить разметку строки', label: 'Сбросить', path: 'M4 12a8 8 0 1 0 3-6M4 4v4h4', run: resetLine, edits: true },
  addLine: { name: 'Новая строка у курсора', label: 'Строка', path: 'M4 7h16M4 12h8M4 17h8M18 12v8M14 16h8', run: addLineHere, edits: true },
  addBack: { name: 'Новый бэк у курсора', label: 'Бэк', path: 'M4 7h9M7 12h6M18 11v8M14 15h8M4 17h6', run: addBgHere, edits: true },
  track: { name: 'Дорожка: основа или бэк', label: 'Дорожка', path: 'M7 4v15M4 16l3 3 3-3M17 20V5M14 8l3-3 3 3', run: () => setLayer(mkLayer(!isBg(S.layer), isTr(S.layer))), on: () => isBg(S.layer), edits: true },
  loop: { name: 'Крутить строку по кругу', label: 'Цикл', path: 'M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4', run: () => setLoop(!S.loop), on: () => S.loop },
  snap: { name: 'Магнит: края прилипают', label: 'Магнит', path: 'M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0zM5 8h4M15 8h4', run: () => setSnap(!S.snap), on: () => S.snap },
  inspector: { name: 'Точное время слова', label: 'Время', path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2', run: toggleInspector, on: inspectorOpen },
  check: { name: 'Проверить проект', label: 'Проверить', path: 'M4 12l5 5L20 6', run: reviewProject, edits: true },
  record: { name: 'Записать видео', label: 'Видео', path: 'M3 6h12v12H3zM15 10l6-3v10l-6-3', run: openRecording },
  palette: { name: 'Все действия', label: 'Действия', path: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5', run: openPalette },
};
const IDS = Object.keys(TOOLS);
const config = () => readRail(ls.get('quickRail'), IDS);
const save = (value: RailConfig) => { ls.set('quickRail', JSON.stringify(value)); emit(); };
const Icon = ({ path }: { path: string }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
export const openRailSettings = () => { S.railEdit = true; emit(); };
const closeRailSettings = () => { S.railEdit = false; emit(); };

export function QuickRail() {
  const c = config(), side = workspaceLayout() === 'studio' && S.page === 'sync' ? c.side : 'off';
  useEffect(() => {
    const root = document.documentElement; root.dataset.rail = side; root.dataset.railLabels = c.labels ? 'on' : 'off';
    requestAnimationFrame(drawWave);
    return () => { delete root.dataset.rail; };
  }, [side, c.labels]);
  if (side === 'off') return null;
  const draft = !!S.editDraft && S.editDraft.owner !== 'preview';
  return <nav className="quick-rail" id="quickRail" aria-label="Быстрая панель">
    <div className="quick-rail-items">{c.items.map(id => { const t = TOOLS[id], on = t.on?.(); return <button key={id} id={'rail-' + id} title={t.name} aria-label={t.name} aria-pressed={on} disabled={t.edits && draft} onClick={() => t.run()}><Icon path={t.path} />{c.labels && <span>{t.label}</span>}</button>; })}</div>
    <button id="btnRailSettings" title="Настроить быструю панель" aria-label="Настроить быструю панель" onClick={openRailSettings}><Icon path="M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0" />{c.labels && <span>Настроить</span>}</button>
  </nav>;
}

export const RailSettings = () => S.railEdit ? <RailDialog /> : null;
function RailDialog() {
  useDialogFocus('railSettings', true, closeRailSettings);
  const c = config(), rest = IDS.filter(id => !c.items.includes(id));
  return <div className="modal" id="railSettings" role="dialog" aria-modal="true" aria-labelledby="railTitle" onMouseDown={e => { if ((e.target as Element).id === 'railSettings') closeRailSettings(); }}><div className="help rail-dialog">
    <header><h3 id="railTitle">Быстрая панель</h3><button className="sm ic" aria-label="Закрыть" onClick={closeRailSettings}>✕</button></header>
    <div className="rail-options">
      <span className="tseg" role="group" aria-label="Место панели">{([['left', 'Слева'], ['right', 'Справа'], ['off', 'Скрыть']] as const).map(([v, label]) => <button key={v} id={'railSide-' + v} aria-pressed={c.side === v} onClick={() => save({ ...c, side: v })}>{label}</button>)}</span>
      <label><input type="checkbox" id="railLabels" checked={c.labels} onChange={e => save({ ...c, labels: e.target.checked })} />Подписи под значками</label>
    </div>
    <div className="rail-columns">
      <section aria-labelledby="railOn"><h4 id="railOn">На панели</h4>{c.items.map((id, i) => <div className="rail-row" key={id} data-tool={id}><Icon path={TOOLS[id].path} /><span>{TOOLS[id].name}</span>
        <button aria-label={`Выше: ${TOOLS[id].name}`} title="Выше" disabled={!i} onClick={() => save({ ...c, items: moveRailItem(c.items, i, -1) })}>↑</button>
        <button aria-label={`Ниже: ${TOOLS[id].name}`} title="Ниже" disabled={i === c.items.length - 1} onClick={() => save({ ...c, items: moveRailItem(c.items, i, 1) })}>↓</button>
        <button aria-label={`Убрать: ${TOOLS[id].name}`} title="Убрать" onClick={() => save({ ...c, items: c.items.filter(x => x !== id) })}>✕</button></div>)}
        {!c.items.length && <p className="hint">Добавь команды из списка справа.</p>}</section>
      <section aria-labelledby="railOff"><h4 id="railOff">Можно добавить</h4>{rest.map(id => <button className="rail-row rail-add" key={id} data-tool={id} aria-label={`Добавить: ${TOOLS[id].name}`} onClick={() => save({ ...c, items: [...c.items, id] })}><Icon path={TOOLS[id].path} /><span>{TOOLS[id].name}</span><b aria-hidden="true">+</b></button>)}</section>
    </div>
    <footer><button id="btnRailReset" onClick={() => save(RAIL_DEFAULT)}>Вернуть как было</button><button className="pri" id="btnRailDone" onClick={closeRailSettings}>Готово</button></footer>
  </div></div>;
}
