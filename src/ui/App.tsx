import { LineStructure } from './LineStructure.tsx';
import { useState } from 'react';
import { TrackTransfer } from './TrackTransfer.tsx';
import { S, emit, ls, useS } from '../state.ts';
import { PAGES, setPage } from '../hotkeys.ts';
import { MetaModal } from './MetaModal.tsx';
import { AudioCard, ExportCard, HistoryCard, LinesCard, Next, SearchCard, TextCard, TranslateCard } from './Cards.tsx';
import { Stage } from './Stage.tsx';
import { QuickRail, RailSettings, openRailSettings } from './QuickRail.tsx';
import { SyncDock, EditorActivity, EditorToolbar } from './SyncDock.tsx';
import { HelpModal } from './HelpModal.tsx';
import { Drop } from './Drop.tsx';
import { Palette, openPalette } from './Palette.tsx';
import { AlignPanel, BackingReview } from './AlignPanel.tsx';
import { TranscriptionReview } from './TranscriptionReview.tsx';
import { AlignmentReview } from './AlignmentReview.tsx';
import { isApp, winClose, winMax, winMin } from '../desktop.ts';
import { stopLine } from '../core/index.ts';
import { ModePicker, commandsShown, linesShown, toggleCommands } from './Studio.tsx';
import { doRedo, doUndo } from '../sync.ts';
import { openAlignPanel } from '../autoAlign.ts';
import { SidebarResize } from './SidebarResize.tsx';
import { resetWorkspaceLayout, setWorkspaceLayout, workspaceLayout } from './layout.ts';
import { savePreviewEdit } from '../previewEdit.ts';
import { reviewProject } from '../exporting.ts';
import { StudioIcon } from './GraphiteWorkspace.tsx';
import { AudioProgress } from './AudioProgress.tsx';

export function stepInfo() {
  const n = S.lines.length, tr = S.lines.filter(l => l.tr && l.tr.trim()).length;
  const done = stopLine(S.lines, S.meta.mode).done;
  const st: [string, boolean][] = [['1 Текст', n > 0], ['2 Аудио', S.hasAudio], ['3 Перевод', S.meta.mode === 'original' || n > 0 && tr === n], ['4 Синхра ' + (n ? done + '/' + n : ''), n > 0 && done === n], ['5 QA и экспорт', false]];
  const f = st.findIndex(x => !x[1]); return { st, cur: f < 0 ? 4 : f, n, tr, done };
}

/** tabs in the header: each shows how far that step is */
function Nav() {
  const studio = workspaceLayout() === 'studio';
  const { n, tr, done } = stepInfo(), errs = (S.qa || []).filter(x => x.sev === 'err').length;
  const badge: Record<string, [string, boolean]> = {
    track: [n ? (S.hasAudio ? '✓' : 'без ♪') : '', n > 0 && S.hasAudio],
    text: [n ? String(n) : '', false],
    tr: [S.meta.mode === 'original' ? 'не требуется' : n ? `${tr}/${n}` : '', S.meta.mode === 'original' || n > 0 && tr === n],
    sync: [n ? `${done}/${n}` : '', n > 0 && done === n],
    export: [S.qa ? (errs ? '!' + errs : '✓') : '', !!S.qa && !errs],
  };
  return <nav className="nav" role="tablist">{PAGES.map(([id, label], k) => {
    if (studio && (id === 'track' || id === 'tr' && S.meta.mode === 'original')) return null;
    const [b, ok] = badge[id];
    if (studio && id === 'export') label = 'Проверка';
    return <button key={id} role="tab" aria-selected={S.page === id} id={'nav-' + id} className={S.page === id ? 'on' : ''} title={`Alt+${k + 1}`} disabled={!n && id !== 'track' && id !== 'export'} onClick={() => setPage(id)}>
      <i>{k + 1}</i>{label}{id === 'text' && S.full?.dirty ? ' •' : ''}{b && <em className={ok ? 'ok' : ''}>{b}</em>}
    </button>;
  })}</nav>;
}

function Page() {
  switch (S.page) {
    case 'track': return <><SearchCard /><AudioCard />{S.lines.length > 0 && <Next to="text" label="Дальше: текст" />}<HistoryCard /></>;
    case 'text': return <><TextCard />{S.lines.length > 0 && <Next to={S.meta.mode === 'original' ? 'sync' : 'tr'} label={S.meta.mode === 'original' ? 'Дальше: редактор слов' : 'Дальше: перевод'} />}</>;
    case 'tr': return <><TranslateCard /><LinesCard /><Next to="sync" label="Дальше: синхра по словам" /></>;
    case 'sync': return <LinesCard />;
    case 'export': return <ExportCard />;
  }
}

export function App() {
  useS();
  const [layoutReset, setLayoutReset] = useState(0);
  const resetLayout = () => {
    resetWorkspaceLayout();
    // Refresh cached presentation preferences without remounting content editors.
    setLayoutReset(n => n + 1);
  };
  const studio = workspaceLayout() === 'studio';
  const changeLayout = () => { if (!savePreviewEdit()) return; setWorkspaceLayout(studio ? 'classic' : 'studio'); };
  const showSettings = (target: 'previewSettings' | 'timingSettings') => {
    const menu = document.getElementById('workspaceSettings') as HTMLDetailsElement | null;
    if (menu) menu.open = false;
    if (target === 'timingSettings' || S.page === 'text') {
      setPage('sync');
      if (S.page !== 'sync') return; // Navigation can be blocked by an active edit draft.
    }
    if (target === 'timingSettings') {
      ls.set('simpleEditor', '0');
      if (!commandsShown()) toggleCommands(); else emit();
    }
    requestAnimationFrame(() => {
      const settings = document.getElementById(target) as HTMLDetailsElement | null;
      if (settings) { settings.open = true; settings.querySelector('summary')?.focus(); }
    });
  };
  const settingsItems = <>
    <button className="sm" onClick={() => showSettings('previewSettings')}>Настройки превью и звука…</button>
    <button className="sm" onClick={() => showSettings('timingSettings')}>Настройки разметки…</button>
    <button className="sm" onClick={() => { S.metaEd = true; emit(); }}>Метаданные песни…</button>
    {S.live && <small>{S.live.msg}</small>}
    <button className="sm" onClick={openPalette}>Все действия · Ctrl+K</button>
  </>;
  return <>
    {studio ? <header className="studio-header" data-tauri-drag-region={isApp || undefined}>
      <h1 className="studio-track" data-tauri-drag-region={isApp || undefined}><b data-tauri-drag-region={isApp || undefined}>{S.meta.title || 'Новый проект'}</b><small data-tauri-drag-region={isApp || undefined}>{S.meta.artist || 'Загрузи текст и аудио'}</small></h1>
      <Nav />
      <span className="studio-history-actions" role="group" aria-label="История правок"><button className="sm studio-undo" aria-label="Отменить" title="Ctrl+Z" disabled={!!S.editDraft || !S.undo.length} onClick={doUndo}><StudioIcon kind="undo" /></button><button className="sm studio-undo" aria-label="Повторить" title="Ctrl+Shift+Z" disabled={!!S.editDraft || !S.redo.length} onClick={doRedo}><StudioIcon kind="redo" /></button></span>
      <div style={{ flex: 1, alignSelf: 'stretch' }} data-tauri-drag-region={isApp || undefined}></div>
      <span className={'pill ' + S.save.cls} id="saveInd" title={'Проект сохраняется автоматически. ' + S.save.msg}>{S.save.msg}</span>
      <EditorToolbar key={layoutReset} />
      <button className="sm graphite-automation" id="btnStudioModels" onClick={openAlignPanel}>Авто-тайминг</button>
      <button className="pri sm" id="btnStudioExport" title="Проверить и экспортировать" onClick={() => setPage('export')}>Экспорт</button>
      <details className="menu workspace-menu" id="workspaceSettings" onClickCapture={e => { if ((e.target as Element).closest('.pop > button')) e.currentTarget.open = false; }}>
        <summary className="btn sm" id="btnWorkspaceSettings" aria-label="Настройки и проект" title="Настройки и проект">⋯</summary>
        <div className="pop">
          <button className="sm" id="btnWorkspaceProjects" onClick={() => setPage('track')}>Проекты</button>
          <button className="sm" id="btnProjectCheck" disabled={!S.lines.length} onClick={reviewProject}>Проверить проект</button>
          <small>Что попадёт в TTML</small><ModePicker />
          <button className="sm" id="btnQuickRail" onClick={openRailSettings}>Быстрая панель…</button>
          {settingsItems}
          <button className="sm" id="btnResetWorkspaceLayout" title="Восстановить вид Studio и панели; текст, аудио и история правок сохраняются" onClick={resetLayout}>Сбросить раскладку</button>
          <button className="sm" id="btnWorkspaceLayout" title="Меняет только компоновку; анимация караоке сохраняется" aria-pressed={true} onClick={changeLayout}>Прежний вид</button>
        </div>
      </details>
      {isApp && <WinButtons />}
    </header> : null}
    {studio ? <EditorActivity /> : <>
    <header className="studio-header" data-tauri-drag-region={isApp || undefined}>
      <div className="logo" data-tauri-drag-region={isApp || undefined}>S</div>
      <div className="brand" data-tauri-drag-region={isApp || undefined}><h1 data-tauri-drag-region={isApp || undefined}>Spicy Translate</h1><span data-tauri-drag-region={isApp || undefined}>синхронный перевод для Spicy Lyrics · TTML</span></div>
      <div className="studio-track"><b>{S.meta.title || 'Новый проект'}</b><small>{S.meta.artist || 'Загрузи текст и аудио, чтобы начать'}</small></div>
      <div style={{ flex: 1, alignSelf: 'stretch' }} data-tauri-drag-region={isApp || undefined}></div>
      <button className="sm studio-layout-toggle" id="btnWorkspaceLayout" title="Меняет только компоновку; анимация караоке сохраняется" aria-pressed={false} onClick={changeLayout}>Новый вид</button>
      <button className="sm palbtn" id="btnPalette" title="Все действия с поиском" aria-label="Все действия с поиском" onClick={openPalette}>⌘ <kbd>Ctrl+K</kbd></button>
      <span className={'pill ' + (S.live?.cls || '')} id="liveLink" title="Связь с локальным сервером / MCP" hidden={!S.live}>{S.live?.msg}</span>
      <span className={'pill ' + S.save.cls} id="saveInd" title="Проект сохраняется автоматически в браузере">{S.save.msg}</span>
      <span className="studio-history-actions" role="group" aria-label="История правок"><button className="sm studio-undo" aria-label="Отменить" title="Ctrl+Z" disabled={!!S.editDraft || !S.undo.length} onClick={doUndo}>↶</button><button className="sm studio-undo" aria-label="Повторить" title="Ctrl+Shift+Z" disabled={!!S.editDraft || !S.redo.length} onClick={doRedo}>↷</button></span>
      <button className="sm" id="btnResetWorkspaceLayout" title="Восстановить вид Studio и панели; текст, аудио и история правок сохраняются" onClick={resetLayout}>Сбросить раскладку</button>
      <button className="sm" id="btnProjectCheck" disabled={!S.lines.length} onClick={reviewProject}>Проверить проект</button>
      <button className="pri sm" id="btnStudioExport" onClick={() => setPage('export')}>Экспорт TTML</button>
      {isApp && <WinButtons />}
    </header>
    <div className="studio-nav"><Nav />
      <button className="sm" id="btnStudioModels" onClick={openAlignPanel}>Автоматизация</button>
      <div className="studio-mode"><small>Задача проекта</small><ModePicker /></div>
      <details className="menu workspace-menu" id="workspaceSettings">
        <summary className="btn sm" id="btnWorkspaceSettings">Настройки…</summary>
        <div className="pop">{settingsItems}</div>
      </details>
    </div>
    <EditorToolbar key={layoutReset} />
    </>}
    <AlignmentReview />
    <main className={'page-' + S.page + (studio && S.page === 'sync' ? ' graphite-workspace' : '') + (S.page === 'sync' && !linesShown() ? ' studio-hide-lines' : '')}>
      <div className="col" key={S.page}><Page /></div>
      <div className="col"><Stage /></div>
      {S.page === 'sync' && linesShown() && <SidebarResize key={layoutReset} />}
    </main>
    <SyncDock />
    <QuickRail />
    {S.align && S.page !== 'track' && <AudioProgress location={S.page === 'sync' ? 'timeline' : 'audio'} floating />}
    <Toast />
    <RailSettings />
    <HelpModal />
    <MetaModal />
    <Palette />
    <AlignPanel />
    <TranscriptionReview />
    <BackingReview />
    <TrackTransfer />
    <LineStructure />
    <Drop />
  </>;
}

/** The dock prints messages inside the tools panel; everywhere that is closed they would be lost. */
function Toast() {
  const { msg, cls } = S.toast;
  const inDock = S.page === 'sync' && (workspaceLayout() === 'studio' ? commandsShown() : ls.get('simpleEditor', '0') !== '1');
  return !msg || inDock ? null : <button type="button" id="appToast" className={'app-toast ' + cls} role={cls === 'err' ? 'alert' : 'status'} title="Скрыть" onClick={() => { S.toast = { msg: '', cls: '' }; emit(); }}>{msg}</button>;
}

/** the desktop app has no system frame: minimize / maximize / close live in our title bar */
function WinButtons() {
  const ico = (d: string) => <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1" /></svg>;
  return <div className="winctl">
    <button title="Свернуть" onClick={winMin}>{ico('M0 5.5h10')}</button>
    <button title={S.maxed ? 'Восстановить' : 'Развернуть'} onClick={winMax}>{S.maxed ? ico('M2.5 .5h7v7M.5 2.5h7v7h-7z') : ico('M.5 .5h9v9h-9z')}</button>
    <button className="x" title="Закрыть" onClick={winClose}>{ico('M0 0l10 10M10 0L0 10')}</button>
  </div>;
}
