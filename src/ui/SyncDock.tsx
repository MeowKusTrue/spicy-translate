import { openLineStructure } from './LineStructure.tsx';
import './toolbar-context.css';
import { timingClipboardInfo, timingPasteMode, setTimingPasteMode } from '../lineEdit.ts';
import { openTrackTransfer } from './TrackTransfer.tsx';
import { openAgentMenu } from '../agentMenu.ts';
import { TimelineTools, TimelineHeaders, TimelinePosition } from './TimelineTools.tsx';
import { Player, playerInDock } from './Stage.tsx';
import { SelectionBar } from './SelectionBar.tsx';
import { pickWord } from '../selection.ts';
// Bottom dock: top bar, waveform, word chips, F/G/H toolbar with "Строка ⋯" and ⚙ menus.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { fmtTime, layerProgress, mmss, parseDur, plainW, units, wordList } from '../core/index.ts';
import { ReviewBar, WordInspector, inspectorOpen, toggleInspector } from './WordInspector.tsx';
import { S, displayLine, doubtful, isBg, isTr, layerText, lineState, ls, mkLayer, viewWords, wordsOf, emit } from '../state.ts';
import { audio } from '../audio.ts';
import { dockMouseDown, setLoop, setSnap, toggleDock, toggleEditorFocus } from '../hotkeys.ts';
import { setDockH, setupGrip } from '../dockSize.ts';
import { SYL, forgetAll, setSylMem } from '../syllables.ts';
import { setAgent } from '../agents.ts';
import { stretchAll, copyTiming, fitLines, pasteTimingHere, repeatChorus, setAutoFit, setFitPad, shiftLines } from '../lineEdit.ts';
import { alignLabel, autoAlign, selectedAlignLines, importVocals, openAlignPanel, setupLabel } from '../autoAlign.ts';
import { AudioProgress } from './AudioProgress.tsx';
import { W, songLen, waveSpec } from '../waveform/wave.ts';
const setWaveView = (v: typeof S.waveView) => { S.waveView = v; ls.set('waveView', v); emit(); drawWave(); };
import {
  clearLayer, doRedo, doUndo, joinWords, mark, nudgeWord, playSel, resetLine, resetWord, selectWord, setLayer,
  splitWord, spreadAll, spreadSelLine, stepWord, syllabifyLine, wordLabel,
} from '../sync.ts';
import { centerOnSel, drawWave, zoomAt } from '../waveform/wave.ts';
import { setupMini, setupWave } from '../waveform/edit.ts';
import { timelineShown, toggleTimeline, linesShown, toggleLines, commandsShown, toggleCommands } from './Studio.tsx';
import { SyllableReview, openSyllableReview } from './SyllableReview.tsx';
import { stepInfo } from './App.tsx';
import { workspaceLayout } from './layout.ts';
import { StudioIcon } from './GraphiteWorkspace.tsx';

function Guide() {
  const { cur, n } = stepInfo();
  if (!n) return <>Сначала найди трек слева или перетащи .lrc / аудио.</>;
  if (!S.hasAudio) return <>Перетащи аудиофайл на страницу — без звука размечать нечего.</>;
  if (cur === 2 && S.layer === 'tr') return <>Перевода ещё нет — переведи слева или размечай оригинал.</>;
  if (S.sel) return <><b>«{wordLabel(S.sel.i, S.sel.k)}»</b> · строка {S.sel.i + 1} — Space и жми F, потом G на каждом слове</>;
  return <>Кликни слово, с которого начнёшь.</>;
}
function wordInfo() {
  const x = S.sel && S.lines[S.sel.i]?.sync && S.lines[S.sel.i].sync![S.layer], q = x && x[S.sel!.k];
  return q && q.a != null && q.b != null ? `${fmtTime(q.a)} → ${fmtTime(q.b)} (${Math.round((q.b - q.a) * 1000)} мс)${q.g ? ' · авто' : ''}${q.b - q.a >= 1 ? ' · ✦ долгое' : ''}` : '';
}

const CHIPS = [['big', 'Aa', 'Слова крупно: текущая строка и соседние'], ['small', 'a', 'Слова мелко: только текущая строка'], ['off', '✕', 'Скрыть слова — волне больше места']] as const;
export function setChips(m: typeof S.chips) { S.chips = m; ls.set('chips', m); emit(); requestAnimationFrame(() => drawWave()); }
const ChipsMode = () => <span className="tseg chipsm" title="Слова под волной">{CHIPS.map(([m, t, h]) => <button key={m} className={S.chips === m ? 'on' : ''} title={h} onClick={() => setChips(m)}>{t}</button>)}</span>;

function Chips() {
  if (!S.lines.length) return <div className="keys">Загрузи трек и аудио (♪), затем жми F / G / H в такт слову.</div>;
  const ci = S.sel ? S.sel.i : 0, rows = [], few = S.chips === 'small';
  for (let i = few ? ci : Math.max(0, ci - 1); i <= Math.min(S.lines.length - 1, few ? ci : ci + 2); i++) {
    const l = displayLine(i, S.layer), text = layerText(l, S.layer), ws = wordList(text), us = units(text), vw = viewWords(i, S.layer), sy = l.sync?.[S.layer];
    rows.push(<div key={i} className={'sl' + (i === ci ? ' cur' : '')}>
      <span className="lab">{mmss(S.lines[i].t)}</span>
      {!ws.length && <span className="keys">{isBg(S.layer) ? '(нет бэка — двойной клик по дорожке «бэк» или E)' : S.layer === 'tr' ? '(нет перевода — E, чтобы вписать)' : '(пусто — E, чтобы вписать)'}</span>}
      {ws.map((w, k) => {
        const x = sy && sy.length === ws.length ? sy[k] : null;
        let cls = 'chip' + (w.includes(' ') ? ' grp' : '');
        if (x && x.a != null && x.b != null && !x.g) cls += ' t'; else if (x && x.a != null && x.b != null) cls += ' half';
        if (S.sel && S.sel.i === i && S.sel.k === k) cls += ' sel';
        if (x && doubtful(x)) cls += ' doubt';
        const picked = W.multi.some(q => q.i === i && q.k === k && q.layer === S.layer); if (picked) cls += ' multi';
        if (!us[k].sp && k < ws.length - 1) cls += ' syl'; if (k && !us[k - 1].sp) cls += ' cont';
        const v = vw[k], has = v && v.a != null;
        return <span key={k} role="button" tabIndex={0} aria-pressed={!!picked} className={cls} data-a={has ? v.a! : undefined} data-b={has ? v.b! : undefined}
          onClick={e => pickWord(i, k, e)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); pickWord(i,k,e); } }}
          onContextMenu={e => openAgentMenu(e, i, {k,layer:S.layer})}>{plainW(w)}</span>;
      })}
    </div>);
  }
  return <>{rows}</>;
}

const SyncLines = () => <div className={'sync-lines ' + S.chips} id="syncLines">{S.chips !== 'off' && <Chips />}<ChipsMode /></div>;

/** «Растянуть под другую версию»: old length -> new length (audio) */
function Stretch() {
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const f0 = S.srcDur || songLen(), t0 = S.hasAudio ? audio.duration || 0 : 0;
  const a = from ? parseDur(from) : f0, b = to ? parseDur(to) : t0;
  return <div className="opt col"><span>Другая версия трека<small>растянуть / сжать все тайминги под новую длительность (sped up, другой мастер)</small></span>
    <span className="row"><input type="text" id="strFrom" placeholder={fmtTime(f0)} value={from} title="Длительность версии, под которую размечено" onChange={e => setFrom(e.target.value)} style={{ width: 82 }} />→
      <input type="text" id="strTo" placeholder={t0 ? fmtTime(t0) : 'м:сс'} value={to} title="Длительность новой версии (по умолчанию — загруженное аудио)" onChange={e => setTo(e.target.value)} style={{ width: 82 }} />
      <button className="sm" id="btnStretch" disabled={!(a > 0 && b > 0) || Math.abs(a - b) < 0.01} onClick={() => { stretchAll(a, b); setFrom(''); setTo(''); }}>{a > 0 && b > 0 && Math.abs(a - b) >= 0.01 ? `${b > a ? '+' : ''}${((b / a - 1) * 100).toFixed(1)}%` : 'Растянуть'}</button></span></div>;
}

export function SyncDock() {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => setupWave(cv.current!), []);
  const mini = useRef<HTMLCanvasElement>(null);
  const studio = workspaceLayout() === 'studio', withPlayer = playerInDock();
  useEffect(() => { if (mini.current) setupMini(mini.current); drawWave(); }, [studio, withPlayer]); // each layout mounts its own overview canvas
  const gr = useRef<HTMLDivElement>(null);
  useEffect(() => setupGrip(gr.current!), []);
  useEffect(() => { const observer = new ResizeObserver(() => requestAnimationFrame(drawWave)); if (cv.current) observer.observe(cv.current); return () => observer.disconnect(); }, []);
  const progress = layerProgress(S.lines, S.layer), inspect = inspectorOpen();
  const embeddedInspector = inspect;
  const width = () => cv.current?.clientWidth || 800;
  return <div className={'dock montage-dock' + (S.playing ? ' rec' : '')} id="dock" hidden={!S.dock || !timelineShown()} onMouseDown={dockMouseDown}>
    <div className="grip" ref={gr} role="separator" tabIndex={0} aria-label="Высота таймлайна" aria-orientation="horizontal" aria-valuemin={300} aria-valuemax={Math.max(320,innerHeight-120)} onKeyDown={e => { if (['ArrowUp','ArrowDown','Home'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); setDockH(e.key === 'Home' ? 440 : (document.getElementById('dock')?.clientHeight || 440) + (e.key === 'ArrowUp' ? 24 : -24)); } }} title="Потяни, чтобы изменить высоту панели (двойной клик — как было)"></div>
    {withPlayer && <Player map={<canvas id="mini" ref={mini} aria-hidden="true"></canvas>} tools={<TimelineTools />} />}
    {!studio && <TimelineTools />}
    {!studio && <ReviewBar />}
    <div className={'editor-workspace' + (embeddedInspector ? ' inspecting' : '')}>
      <div className="timeline-surface">
        {!studio && <div className="timeline-overview"><span>Обзор песни</span><canvas id="mini" ref={mini} title="Вся песня: клик/тяни — показать это место, 2× — играть отсюда. Зелёное — размечено, жёлтое — частично, розовое — отдельные бэки"></canvas></div>}
        <div className="timeline-ruler"><span>Время</span><canvas id="timelineRuler" aria-hidden="true" /></div>
        <div id="timelineTracks" className="timeline-tracks"><TimelineHeaders /><canvas id="wave" ref={cv}></canvas></div>
        {!studio && <TimelinePosition />}
        <div id="waveTip" className="wtip" hidden></div>
    {!studio && <SyncLines />}

      </div>
      {embeddedInspector && <WordInspector />}
    </div>
    <TimelineSelection />
  </div>;
}

/** Selected-word actions stay next to the canvas; the full inspector is optional. */
function TimelineSelection() {
  const word = S.sel ? wordLabel(S.sel.i, S.sel.k) : '';
  const studio = workspaceLayout() === 'studio';
  return <div className="timeline-selection" id="timelineSelection">
    <div className="timeline-selected"><b>{word ? `«${word}»` : 'Выбери слово на дорожке'}</b><span id="timelineWordTime"><span id="wordInfo">{wordInfo()}</span></span></div>
    <div className="timeline-word-actions" hidden={!S.sel}>
      <button className="sm" id="timelineListenWord" disabled={!S.sel || !S.hasAudio} onClick={playSel}>Слушать слово</button>
      <button className="sm" id="timelineExactTime" hidden={studio} aria-expanded={inspectorOpen()} aria-controls="wordInspector" onClick={toggleInspector}>Точное время</button>
    </div>
    <fieldset className="timeline-context-actions" hidden={!S.sel} disabled={!!S.editDraft && S.editDraft.owner !== 'preview'} aria-label="Действия выбранного слова">
      <WordActions />
    </fieldset>
  </div>;
}

function closeMenuOnEscape(event: ReactKeyboardEvent<HTMLDetailsElement>) {
  if (event.key !== 'Escape') return;
  event.preventDefault(); event.stopPropagation();
  event.currentTarget.open = false;
  event.currentTarget.querySelector('summary')?.focus();
}

function WordActions() {
  const studio = workspaceLayout() === 'studio';
  const transfer = <button id="btnTrackTransfer" className="sm" disabled={!S.sel||!!S.editDraft} onClick={()=>openTrackTransfer()}>Перенести…</button>;
  const joinSplit = <><button className="sm" id="btnJoin" title="Склеить со следующим (M): два слова → один блок, два слога → один" onClick={joinWords}>⛓ Склеить</button><button className="sm" id="btnSplit" title="Разделить (U): обычное слово → слоги, склеенный блок → слова" onClick={splitWord}>✂ Слоги</button></>;
  return (
    <div className="actions contextual-word-bar" id="wordBar">
      <span className="grp"><button className="sm ic" id="wbPrev" aria-label="Предыдущее слово на таймлайне" title="Предыдущее слово (A)" onClick={() => stepWord(-1)}>‹</button><button className="sm ic" id="wbNext" aria-label="Следующее слово на таймлайне" title="Следующее слово (D)" onClick={() => stepWord(1)}>›</button></span>
      <span className="grp marks">
        <button className="mk kf" id="wbF" title="Жми, когда певец НАЧАЛ слово" onClick={() => mark('F')}><kbd>F</kbd>Начало</button>
        <button className="mk kg" id="wbG" title="Жми, когда началось СЛЕДУЮЩЕЕ слово: текущее закроется, следующее откроется. Основная клавиша." onClick={() => mark('G')}><kbd>G</kbd>Следующее</button>
        <button className="mk kh" id="wbH" title="Жми в конце слова, только если дальше пауза / вдох / конец строки" onClick={() => mark('H')}><kbd>H</kbd>Конец</button>
      </span>
      <span className="grp">
        <button className="sm ic" id="wbBack" title="Сдвинуть слово −10 мс (,)" onClick={() => nudgeWord(-0.01)}>−10</button><button className="sm ic" id="wbFwd" title="Сдвинуть слово +10 мс (.)" onClick={() => nudgeWord(0.01)}>+10</button>
      </span>
      <span className="grp">
        {!studio && <>{transfer}{joinSplit}</>}
        <details className="menu up word-menu" id="timelineLineActions" onKeyDown={closeMenuOnEscape}>
          <summary className="btn sm">Строка ⋯</summary>
          <div className="pop">
            <button className="sm" id="btnSylLine" onClick={syllabifyLine}>✂ Разбить строку на слоги</button>
            <button className="sm" id="btnCopyTiming" title="Ctrl+Shift+C — запомнить, как размечены слова этой строки" onClick={copyTiming}>⧉ Копировать тайминг строки</button>
            <button className="sm" id="btnPasteTiming" title="Ctrl+Shift+V — на выделенные строки (или строку выбранного слова); разное число слов — ритм растягивается" onClick={pasteTimingHere}>⧉ Вставить тайминг в строку</button>
            <button className="sm" id="btnChorus" title="C — та же разметка слов на все строки с таким же текстом (припев), со сдвигом по началу строки" onClick={repeatChorus}>⧉ Тайминг строки → на повторы (C)</button>
            <button className="sm" id="btnLineStructure" disabled={!S.sel} onClick={()=>S.sel&&openLineStructure(S.sel.i,{k:S.sel.k,layer:S.layer})}>Разделить / объединить…</button>
            <button className="sm" id="btnFitLine" title="Начало и конец строки = её размеченные слова (полоса строк под волной). Края строки можно и тянуть мышью." onClick={() => fitLines(S.sel?.i)}>⇔ Подогнать строку под слова</button>
            <button className="sm" id="btnFitAll" onClick={() => fitLines()}>⇔ Подогнать все строки под слова</button>
            <button className="sm" id="btnLineSpread" onClick={spreadSelLine}>↔ Раскидать слова строки ровно</button>
            <button className="sm" id="btnAllSpread" onClick={spreadAll}>↔ Раскидать все неразмеченные строки</button>
            <button className="sm" id="btnLineReset" onClick={resetLine}>⌫ Сбросить строку</button>
            <button className="sm danger" id="btnLayerClear" onClick={clearLayer}>🗑 Очистить весь слой</button>
          </div>
        </details>
      </span>
      <details className="menu up word-menu" id="timelineMoreWordActions" onKeyDown={closeMenuOnEscape} onClickCapture={e => { if (studio && (e.target as Element).closest('button')) e.currentTarget.open = false; }}>
        <summary className="btn sm">Ещё…</summary>
        <div className="pop">
          {studio && <>{joinSplit}{transfer}<button className="sm" id="wbExactTime" onClick={toggleInspector}>Точное время</button></>}
          <button className="sm" id="wbPlay" title="Проиграть слово (ПКМ по слову)" onClick={playSel}>▶ Слушать слово</button>
          <button className="sm" id="wbReset" title="Сбросить слово (Del)" onClick={resetWord}>⌫ Сбросить слово</button>
          <span className="grp voice"><small>Голос</small>
            <button className="sm ic" data-agent="v1" title="Исполнитель 1 — слева (клавиша 1). Выдели строки слева: клик, Shift — диапазон, Ctrl — по одной" onClick={() => setAgent('v1')}>1</button>
            <button className="sm ic" data-agent="v2" title="Исполнитель 2 — справа (клавиша 2)" onClick={() => setAgent('v2')}>2</button>
            <button className="sm ic" data-agent="v1000" title="Вместе (клавиша 3)" onClick={() => setAgent('v1000')}>1+2</button>
          </span>
          <span className="grp"><button className="sm" id="wbUndo" title="Отменить (Ctrl+Z)" onClick={doUndo}>↶ Отменить</button><button className="sm" id="wbRedo" title="Вернуть (Ctrl+Shift+Z)" onClick={doRedo}>↷ Повторить</button></span>
        </div>
      </details>
    </div>
  );
}

function TimingPasteOptions() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const menu = ref.current;
      if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  // Match pasteTimingHere's existing exception: after copying a picked source,
  // clicking another line pastes there even if the source checkbox remains picked.
  const pickedSource = S.picked.size === 1 && timingClipboardInfo().startsWith(`Строка ${[...S.picked][0] + 1} ·`);
  const ids = pickedSource && S.sel && !S.picked.has(S.sel.i) ? [S.sel.i]
    : S.picked.size ? [...S.picked].sort((a, b) => a - b) : S.sel ? [S.sel.i] : [];
  const track = `${isTr(S.layer) ? 'Перевод' : 'Оригинал'} · ${isBg(S.layer) ? 'Бэк' : 'Основа'}`;
  const destination = ids.length === 1 ? `строка ${ids[0] + 1}`
    : ids.length ? `строки ${ids.map(i => i + 1).join(', ')}` : 'выбери строку';
  return <details className="menu timing-paste-options" id="timingPasteOptions" ref={ref} onKeyDown={closeMenuOnEscape}>
    <summary className="btn sm" id="btnTimingPasteOptions" aria-label="Параметры вставки таймингов" title="Режим, источник и назначение вставки">Режим ▾</summary>
    <div className="pop timing-paste-pop">
      <label htmlFor="timingPasteMode">Режим вставки таймингов</label>
      <select id="timingPasteMode" value={timingPasteMode} onChange={e => setTimingPasteMode(e.target.value as typeof timingPasteMode)}>
        <option value="rhythm">Ритм от начала строки</option><option value="duration">Только длительности</option><option value="absolute">Точное время источника</option><option value="cursor">От ползунка</option>
      </select>
      <p id="timingPasteSource" role="status">Источник: {timingClipboardInfo()}</p>
      <p id="timingPasteDestination" aria-live="polite">Куда: {destination} · {track}</p>
      <small>Время слова из контекстного меню вставляется в выбранное слово. Тайминг строки — в строки назначения.</small>
      <small>Копировать: Ctrl+Shift+C · Вставить: Ctrl+Shift+V · Отменить: Ctrl+Z</small>
    </div>
  </details>;
}

const toolbarHeight = (el: HTMLElement) => {
  const resize = () => { document.documentElement.style.setProperty('--editorToolbarH', el.getBoundingClientRect().height + 'px'); drawWave(); };
  const o = new ResizeObserver(resize); o.observe(el); resize(); return () => o.disconnect();
};
const ActivityCards = () => <>
    {S.align && <AudioProgress />}
    {!S.align && S.setup && <div className="runbar"><i style={{ width: S.setup.pct + '%' }} /></div>}
    <SyllableReview />
</>;
/** The Studio header is one fixed row, so progress and syllable forms get their own row below it. */
export function EditorActivity() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current ? toolbarHeight(ref.current) : undefined, []);
  return <div className="editor-activity" ref={ref} hidden={S.page !== 'sync'}><ActivityCards /></div>;
}

export function EditorToolbar() {
  const ref = useRef<HTMLDivElement>(null);
  const simple = ls.get('simpleEditor', '0') === '1';
  const [view, setView] = useState(() => ls.get('graphiteView', 'text') === 'preview' ? 'preview' : 'text');
  const studio = workspaceLayout() === 'studio', tools = commandsShown(), minimal = studio ? !tools : simple;
  useEffect(() => { document.documentElement.dataset.editorTools = tools ? 'open' : 'closed'; }, [tools]);
  useEffect(() => {
    document.documentElement.dataset.graphiteView = view;
    requestAnimationFrame(drawWave);
  }, [view]);
  useEffect(() => {
    if (!studio || !tools) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !ref.current?.contains(event.target)) toggleCommands(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) { toggleCommands(); document.getElementById('btnEditorCommands')?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [studio, tools]);
  const changeLayout = () => { ls.set('simpleEditor', simple ? '0' : '1'); emit(); };
  useEffect(() => ref.current && !studio ? toolbarHeight(ref.current) : undefined, []);
  const progress = layerProgress(S.lines, S.layer), inspect = inspectorOpen(), width = () => document.getElementById('wave')?.clientWidth || 800;
  const syllables = <button id="btnQuickSyllables" className="sm" disabled={!!S.editDraft && S.editDraft.owner !== 'preview'} onClick={() => { openSyllableReview(); if (studio && S.syllableReview) toggleCommands(); }}>По слогам</button>;
  const commands = <button hidden={!studio && simple} id="btnEditorCommands" className="sm" aria-expanded={tools} aria-controls="editorCommands" onClick={toggleCommands}>{studio ? 'Инструменты' : 'Команды и настройки ▾'}</button>;
  const quickbar = <div className="editor-quickbar">
      {studio && <div className="graphite-view-picker" role="group" aria-label="Рабочее полотно">
        <button className="sm" id="btnGraphiteText" aria-pressed={view === 'text'} onClick={() => { setView('text'); ls.set('graphiteView', 'text'); window.dispatchEvent(new Event('graphite-view-change')); }}>Текст</button>
        <button className="sm" id="btnGraphitePreview" aria-pressed={view === 'preview'} onClick={() => { setView('preview'); ls.set('graphiteView', 'preview'); window.dispatchEvent(new Event('graphite-view-change')); }}>Просмотр</button>
      </div>}
      <button id="btnSimpleEditor" className="sm" aria-pressed={simple} onClick={changeLayout}>{simple ? 'Все инструменты' : 'Упростить вид'}</button>
      <button id="btnFitEveryLine" className="sm" disabled={!!S.editDraft && S.editDraft.owner !== 'preview'} onClick={() => fitLines()}>Подогнать все строки</button>
      {!studio && syllables}
      <button id="btnQuickCopyTiming" className="sm" disabled={!S.sel||!!S.editDraft} onClick={copyTiming}>Копировать ритм</button>
      <button id="btnQuickPasteTiming" className="sm" disabled={(!S.sel && !S.picked.size)||!!S.editDraft} title={timingClipboardInfo()} onClick={pasteTimingHere}>Вставить тайминги</button>
      <TimingPasteOptions />
      <span className="quick-divider" />
      <button id="btnToggleLines" className="sm" aria-pressed={linesShown()} onClick={toggleLines}>Строки</button>
      <button id="btnToggleTimeline" className="sm" aria-pressed={timelineShown()} onClick={toggleTimeline}>Таймлайн</button>
      {!studio && commands}
      {(!studio || !playerInDock()) && <span className="tseg" title="Что размечаем: перевод или оригинал (T)">
        <button className={isTr(S.layer) ? 'on' : ''} id="segTr" onClick={() => setLayer(mkLayer(isBg(S.layer), true))}>Перевод</button>
        <button className={isTr(S.layer) ? '' : 'on'} id="segOrig" onClick={() => setLayer(mkLayer(isBg(S.layer), false))}>Оригинал</button>
      </span>}
      <span className="tseg trk" title="Дорожка: основная строка или бэк (B). Клик по дорожке на волне тоже переключает">
        <button className={isBg(S.layer) ? '' : 'on'} id="segMain" onClick={() => setLayer(mkLayer(false, isTr(S.layer)))}>Основа</button>
        <button className={isBg(S.layer) ? 'on bg' : ''} id="segBg" onClick={() => setLayer(mkLayer(true, isTr(S.layer)))}>Бэк</button>
      </span>

    </div>;
  return <div id="editorToolbar" className="editor-toolbar" ref={ref} hidden={S.page !== 'sync'}>
    {studio ? commands : quickbar}
    <div className={studio ? 'editor-tools-panel' : undefined} hidden={studio && !tools}>
    {studio && <>{quickbar}{tools && <><ReviewBar /><SyncLines /></>}</>}
    {studio ? (tools && <SelectionBar />) : simple ? <p className="hint" style={{ margin: '4px 14px 8px' }}>1. Выбери строку слева. 2. Двойной клик по тексту — правка. 3. Тяни слова на таймлайне — время. Готово? Открой «Экспорт».</p> : <SelectionBar />}
    <fieldset disabled={!!S.editDraft && S.editDraft.owner !== 'preview'} id="editorCommands" className="editor-commands" hidden={(!studio && simple) || !tools}>
    <div className="bar">
      {studio && syllables}
      <button hidden={studio || minimal} id="btnQuickProperties" className="sm" aria-pressed={inspect} onClick={toggleInspector}>Свойства</button>
      <label className="row"><input id="waveHints" type="checkbox" checked={S.waveHints} onChange={e => { S.waveHints = e.target.checked; ls.set('waveHints', S.waveHints ? '1' : '0'); const tip = document.getElementById('waveTip'); if (tip && !S.waveHints) tip.hidden = true; emit(); }} />Подсказки при наведении на таймлайн</label>
      <b className="ttl">Редактор слов</b>
      <button className="sm" id="btnSeparateVoice" disabled={!S.hasAudio || !!S.align || !!S.setup} title="Только выделить и сохранить вокал. Текст и тайминги не меняются." onClick={() => autoAlign('separate')}>Выделить голос</button>
      <button className={'sm' + (S.align || S.setup ? ' busy' : '')} id="btnAutoAlign" disabled={!!S.align || !!S.setup} title="Расставить существующие слова по сохранённому вокалу. Счётчик показывает число выбранных строк, включая все слова оригинала и бэка в них." onClick={() => autoAlign('words')}>{S.setup ? '⬇ ' + setupLabel() : S.align ? '⏳ ' + alignLabel() : selectedAlignLines() ? `Расставить слова · строк: ${selectedAlignLines()!.length}` : 'Расставить слова'}</button>
      <label className="btn sm" title="Загрузить вокал из RX или другого редактора: от начала трека, без обрезки и изменения скорости.">Загрузить вокал<input id="fileVocalsSync" type="file" accept="audio/*" hidden disabled={!S.hasAudio || !!S.align || !!S.setup} onChange={e => { const file = e.target.files?.[0]; if (file) importVocals(file); e.target.value = ''; }} /></label>
      <button className="sm" id="btnAlignPanel" title="Авто-тайминг: видеокарта, установка, удаление" onClick={openAlignPanel}>Модели и настройки</button>
      {W.peaks && <span className="tseg" title="Волна или спектрограмма: согласные и ноты видно лучше, магнит липнет к их атакам"><button className={S.waveView === 'wave' ? 'on' : ''} id="viewWave" onClick={() => setWaveView('wave')}>волна</button><button className={S.waveView === 'spec' ? 'on' : ''} id="viewSpec" disabled={!waveSpec()} title={waveSpec() ? '' : 'считаю спектрограмму…'} onClick={() => setWaveView('spec')}>{waveSpec() ? 'спектр' : 'спектр…'}</button></span>}
      {W.vpeaks && <span className="tseg" title="Показать волну микса или голоса (не меняет звук)">Показать: <button className={S.waveVoice ? '' : 'on'} onClick={() => { S.waveVoice = false; emit(); drawWave(); }}>микс</button><button className={S.waveVoice ? 'on' : ''} onClick={() => { S.waveVoice = true; emit(); drawWave(); }}>голос</button></span>}
      <span className="hint-line" id="guideTxt"><Guide /></span>
      <small id="dockMsg" className={S.toast.cls}>{S.toast.msg}</small><span className={'kbd' + (S.typing ? ' warn' : '')} id="kbd">{S.typing ? '⌨ клавиши выключены — кликни по волне' : ''}</span>
      <small className="stat" id="syncStat">{progress.total ? `Тайминги дорожки: ${progress.done}/${progress.total}` : 'На этой дорожке нет текста'}</small>
      <button className={'sm inspector-toggle' + (inspect ? ' on' : '')} id="btnWordInspector" aria-controls="wordInspector" aria-expanded={inspect} onClick={toggleInspector}>Свойства</button>
      <button className="sm" id="btnEditorFocus" aria-pressed={document.body.classList.contains('editor-focus')} title="Развернуть редактор на всё окно" onClick={toggleEditorFocus}>{document.body.classList.contains('editor-focus') ? 'Обычный вид' : 'Фокус'}</button>
      <details className="menu" id="timingSettings">
        <summary className="btn sm" title="Настройки разметки">Настройки разметки…</summary>
        <div className="pop gear">
          <label className="opt"><span>Реакция, мс<small>вычитается из момента нажатия</small></span><input type="number" id="lat" defaultValue={S.lat} step="10" min="0" max="500" onChange={e => { S.lat = +e.target.value || 0; ls.set('lat', e.target.value); }} /></label>
          <label className="opt"><span>Магнит <kbd>N</kbd><small>края прилипают при перетаскивании</small></span><input type="checkbox" id="snapChk" checked={S.snap} onChange={e => setSnap(e.target.checked)} /></label>
          <label className="opt"><span>…и к атакам звука<small>начала нот на волне (метки внизу волны)</small></span><input type="checkbox" id="onsetChk" checked={S.onsetSnap} onChange={e => { S.onsetSnap = e.target.checked; ls.set('onsetSnap', S.onsetSnap ? '1' : '0'); emit(); }} /></label>
          <label className="opt"><span>Запоминать слоги<small>сохранять варианты разбиения; применение к другим строкам — только по команде{Object.keys(SYL).length ? ` · запомнено: ${Object.keys(SYL).length}` : ''}</small></span><input type="checkbox" id="sylMemChk" checked={S.sylMem} onChange={e => setSylMem(e.target.checked)} /></label>
          {Object.keys(SYL).length > 0 && <button className="sm" id="btnSylForget" title={Object.keys(SYL).slice(0, 30).join(', ')} onClick={async () => await confirm(`Забыть все запомненные разбиения (${Object.keys(SYL).length} слов)? Уже разбитые слова останутся как есть.`) && forgetAll()}>Забыть слоги ({Object.keys(SYL).length})</button>}
          <label className="opt"><span>Строки сами по словам<small>начало и конец строки следуют за её размеченными словами</small></span><input type="checkbox" id="autoFitChk" checked={S.autoFit} onChange={e => setAutoFit(e.target.checked)} /></label>
          <div className="opt"><span>Запас строки, мс<small>до первого / после последнего слова; минус — короче слов</small></span><span className="row"><input type="number" id="padA" step="50" value={S.fitPad.a} onChange={e => setFitPad('a', +e.target.value || 0)} style={{ width: 70 }} /><input type="number" id="padB" step="50" value={S.fitPad.b} onChange={e => setFitPad('b', +e.target.value || 0)} style={{ width: 70 }} /></span></div>
          <div className="opt"><span>Сдвиг строк<small>со всеми словами; LRC от другой версии трека</small></span><span className="row"><input type="number" id="shiftMs" step="50" value={S.shiftMs} onChange={e => { S.shiftMs = +e.target.value || 0; emit(); }} style={{ width: 76 }} /><small>мс</small></span></div>
          <span className="row"><button className="sm" id="btnShiftAfter" title="Строки, начинающиеся после курсора воспроизведения" onClick={() => shiftLines(S.shiftMs)}>→ после курсора</button><button className="sm" id="btnShiftAllBack" onClick={() => shiftLines(-S.shiftMs, true)}>← вся песня</button><button className="sm" id="btnShiftAll" onClick={() => shiftLines(S.shiftMs, true)}>→ вся песня</button></span>
          <Stretch />
          <button className={'sm' + (S.loop ? ' pri' : '')} id="btnLoop" title="L" onClick={() => setLoop(!S.loop)}>{S.loop ? '🔁 Кручу строку (L)' : '🔁 Крутить строку по кругу (L)'}</button>
          <span className="row"><button className="sm" id="btnZoomOut" title="Ctrl+колесо" onClick={() => zoomAt(width() / 2, 1 / 1.4)}>− зум</button><button className="sm" id="btnZoomIn" onClick={() => zoomAt(width() / 2, 1.4)}>+ зум</button><button className="sm" id="btnFit" onClick={centerOnSel}>⤢ вписать строку</button></span>
        </div>
      </details>
      <button className="sm" id="btnHelp" title="Как размечать" onClick={() => { S.help = !S.help; emit(); }}>?</button>
      <button className="sm" id="btnDockClose" title="Закрыть" onClick={() => toggleDock(false)}>✕</button>
    </div>
    </fieldset>
    </div>
    {!studio && <ActivityCards />}
  </div>;
}
