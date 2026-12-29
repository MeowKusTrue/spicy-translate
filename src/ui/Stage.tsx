import { DraftAgentPicker, AgentPicker } from './AgentPicker.tsx';
// Right column: Spicy-like preview (content painted by preview.ts into #lyrIn) over the album cover,
// its settings in the top-right corner, the player at the bottom (or above the timeline, see playerInDock).
import { memo, useEffect, type CSSProperties, type ReactNode } from 'react';
import { S, emit, ls, setVoff } from '../state.ts';
import { pause, play, seekTo, setRate, setVolume, playbackSource, hasVoiceAudio, setPlaybackSource } from '../audio.ts';
import { PV, buildPreview } from '../preview.ts';
import { MOVE_NAMES, WORD_MOVES, type WordMove } from '../core/wordMoves.ts';
import { loadAudioFile } from '../load.ts';
import { trackKey } from '../persist.ts';
import { clearCover, findCover, restoreCover, setCover } from '../cover.ts';
import { restoreFolder } from '../folder.ts';
import { setTheme, theme, type Theme } from '../theme.ts';
import { workspaceLayout } from './layout.ts';
import { StudioIcon } from './GraphiteWorkspace.tsx';
import { W, navigateTimeline, songLen } from '../waveform/wave.ts';
import { timelineShown } from './Studio.tsx';
import { cancelPreviewEdit, PREVIEW_EDIT, editPreview, savePreviewEdit } from '../previewEdit.ts';
import { openSyllableReview } from './SyllableReview.tsx';
import { inspectorOpen, toggleInspector } from './WordInspector.tsx';
import { editorReview } from '../core/editor.ts';
import { previewStatus } from '../core/previewStatus.ts';
import { nextPreviewReview } from '../previewActions.ts';

// React must never re-render the lyrics container's children: preview.ts owns them.
const Lyrics = memo(() => <div className="lyrics" id="lyr"><div className="lyrics-inner" id="lyrIn" /></div>);
const RATES = [0.5, 0.75, 1, 1.25, 1.5];
let preMute = 0.3;

const flag = (k: 'fx' | 'blur' | 'coverBg', v: boolean) => { S[k] = v; ls.set(k, v ? '1' : '0'); PV.lastAct = -2; emit(); };
function Slider({ min, max, step, value, onChange, id, title }: { min: number; max: number; step: number; value: number; onChange: (v: number) => void; id?: string; title?: string }) {
  return <input type="range" className="rng" id={id} aria-label={title} title={title} min={min} max={max} step={step} value={value} onKeyDown={e => { if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) e.stopPropagation(); }}
    style={{ '--p': ((value - min) / (max - min)) * 100 + '%' } as CSSProperties} onChange={e => onChange(parseFloat(e.target.value))} />;
}
function Switch({ id, label, hint, on, set }: { id: string; label: string; hint?: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="srow sw"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" id={id} checked={on} onChange={e => set(e.target.checked)} /></label>;
}
function Seg<T extends string | number>({ items, value, set }: { items: [T, string][]; value: T; set: (v: T) => void }) {
  return <span className="sseg">{items.map(([v, t]) => <button key={String(v)} className={v === value ? 'on' : ''} onClick={() => set(v)}>{t}</button>)}</span>;
}

function Settings() {
  const voff = S.voff || 0;
  return <details className="menu stset" id="previewSettings">
    <summary className="sbtn" title="Настройки превью и плеера">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h10M19 6h1M4 12h3M12 12h8M4 18h12M20 18h0" /><circle cx="16.5" cy="6" r="2.2" /><circle cx="9.5" cy="12" r="2.2" /><circle cx="18" cy="18" r="2.2" /></svg>
      <span>Настройки превью…</span>
    </summary>
    <div className="pop sets">
      <div className="sh">Звук</div>
      <div className="srow" title="Клавиши [ и ] — медленнее / быстрее, ' — обычная"><span>Скорость</span><Seg items={RATES.map(r => [r, r + '×'] as [number, string])} value={S.rate} set={setRate} /></div>
      <div className="sh">Анимация</div>
      <Switch id="fxChk" label="Анимация слов" hint="выключи, если отвлекает: останется только заливка" on={S.fx} set={v => flag('fx', v)} />
      <label className="srow"><span>Стиль<small>{S.move === 'spicy' ? 'так увидят слушатели' : 'только превью и запись видео; Spicy рисует по-своему'}</small></span>
        <select id="wordMove" disabled={!S.fx} value={S.move} onChange={e => { S.move = e.target.value as WordMove; ls.set('wordMove', S.move); buildPreview(true); emit(); }}>{WORD_MOVES.map(m => <option key={m} value={m}>{MOVE_NAMES[m]}</option>)}</select></label>
      <Switch id="blurChk" label="Размывать соседние строки" on={S.blur} set={v => flag('blur', v)} />
      <div className="srow col">
        <span>Сдвиг анимации<small>отстаёт от звука → вправо, спешит → влево</small></span>
        <span className="srow"><Slider id="voff" min={-500} max={500} step={10} value={voff} onChange={setVoff} /><span className="val">{voff > 0 ? '+' : ''}{voff} мс</span>
          <button className="ic" title="Сбросить" disabled={!voff} onClick={() => setVoff(0)}>↺</button></span>
      </div>
      <div className="sh">Обложка</div>
      <Switch id="coverChk" label="Обложка за текстом" hint="размытый фон из обложки, как в Spicy" on={S.coverBg} set={v => flag('coverBg', v)} />
      <div className="srow cov">
        {S.cover ? <img src={S.cover} alt="" /> : <span className="noimg">нет</span>}
        <span className="row">
          <label className="btn sm" title="Картинку можно и просто перетащить на страницу">Файл…<input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) setCover(f); e.target.value = ''; }} /></label>
          <button className="sm" title="Поиск обложки по исполнителю и названию (iTunes)" disabled={!S.meta.title} onClick={findCover}>Найти</button>
          <button className="sm" disabled={!S.cover} onClick={clearCover}>Убрать</button>
        </span>
      </div>
      <div className="sh">Интерфейс</div>
      <div className="srow"><span>Тема редактора</span><Seg items={[['auto', 'авто'], ['dark', 'чёрная'], ['light', 'белая']] as [Theme, string][]} value={theme()} set={t => { setTheme(t); emit(); }} /></div>
    </div>
  </details>;
}

/** The studio keeps the player right above the timeline; without a timeline it returns to the preview. */
export const playerInDock = () => workspaceLayout() === 'studio' && S.dock && timelineShown();
/** `map` lies under the seek slider, `tools` go beside it: only the timeline has them. */
export function Player({ map, tools }: { map?: ReactNode; tools?: ReactNode }) {
  const studio = workspaceLayout() === 'studio';
  const seek = <input aria-label="Позиция воспроизведения" type="range" id="seek" min="0" max={map ? songLen() : S.duration} step="0.05" defaultValue="0" onChange={e => {
    const t = parseFloat(e.target.value); seekTo(t);
    if (map && !W.follow) navigateTimeline(t - (document.getElementById('wave')?.clientWidth || 800) / W.px / 2);
  }} />;
  const volume = <div className="player-volume">
      <button className="ic" id="btnMute" aria-label="Включить или выключить звук" title="Включить или выключить звук" onClick={() => { const v = S.vol; if (v > 0) { preMute = v; setVolume(0); } else setVolume(preMute || 0.3); }}>{S.vol === 0 ? '🔇' : S.vol < 0.4 ? '🔉' : '🔊'}</button>
      <Slider id="vol" min={0} max={1} step={0.01} value={S.vol} onChange={setVolume} title="Громкость" /><span className="val">{Math.round(S.vol * 100)}%</span>
    </div>;
  const source = <label title={hasVoiceAudio() ? 'Источник звука; вид таймлайна не меняется' : 'Только голос доступен после выделения через авто-тайминг'}>Слушать: <select id="playbackSource" aria-label="Слушать" disabled={!S.hasAudio} value={playbackSource()} onChange={e => setPlaybackSource(e.target.value as 'mix' | 'voice')}><option value="mix">весь трек</option><option value="voice" disabled={!hasVoiceAudio()}>только голос</option></select></label>;
  const offset = <button className={'sm voffb' + (S.voff ? ' on' : '')} title={'Синхронизация текста со звуком, на слух во время проигрывания: текст отстаёт — «=», спешит — «-» (по 20 мс). Клик — сбросить.'} onClick={() => setVoff(0)}>⇆ {S.voff > 0 ? '+' : ''}{S.voff || 0} мс</button>;
  const file = <label className="btn sm" title="Свой аудиофайл (можно просто перетащить на страницу)">♪ аудио<input type="file" id="fileAudio" accept="audio/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) loadAudioFile(f); }} /></label>;
  if (!studio) return <div className="player">
    <button className="round" id="btnPlay" title="Играть / пауза (Space)" onClick={() => S.playing ? pause() : play()}>{S.playing ? '❚❚' : '▶'}</button>
    {seek}
    <div className="time" id="clock">0:00 / 0:00</div>
    {source}{volume}{offset}{file}
  </div>;
  return <div className="player">
    <button className="round" id="btnPlay" title="Играть / пауза (Space)" onClick={() => S.playing ? pause() : play()}>{S.playing ? '❚❚' : '▶'}</button>
    <div className="time" id="clock">0:00 / 0:00</div>
    <div className={'song-map' + (map ? ' mapped' : '')}>{map}{seek}</div>
    {tools}
    {!S.hasAudio && file}
    <details className="menu up sound-menu" id="soundMenu">
      <summary className="btn sm" aria-label="Звук и скорость" title="Звук и скорость"><StudioIcon kind="volume" />{S.rate !== 1 && `${S.rate}×`}</summary>
      <div className="pop">
        <small>Громкость</small>{volume}
        <label>Скорость <select id="studioPlaybackRate" aria-label="Скорость воспроизведения" value={S.rate} onChange={e => setRate(Number(e.target.value))}>{RATES.map(rate => <option key={rate} value={rate}>{rate}×</option>)}</select></label>
        {source}
        <small>Сдвиг текста: клавиши «=» и «-», клик — сбросить</small>{offset}
        {S.hasAudio && file}
      </div>
    </details>
  </div>;
}

export function Stage() {
  const key = trackKey();
  useEffect(() => { restoreCover(); restoreFolder(); }, [key]);
  const bg = S.coverBg && S.cover, studio = workspaceLayout() === 'studio';
  const selected = S.sel && S.lines[S.sel.i], timing = selected ? previewStatus(selected, S.layer) : null;
  const reviewCount = editorReview(S.lines, S.layer).length;
  const editSelected = () => {
    if (!savePreviewEdit() || !S.sel) return;
    const row = document.getElementById('pl' + S.sel.i); if (!row) return;
    const host = S.layer === 'bg' || S.layer === 'bgo' ? row.querySelector<HTMLElement>('.bg') || row : row;
    editPreview(S.sel.i, host, S.layer);
  };
  return <div className={'stage' + (bg ? ' hascover' : '')}>
    {bg ? <div className="cbg" aria-hidden="true"><img src={S.cover} alt="" /><img src={S.cover} alt="" /></div> : <div className="glow"></div>}
    <div className="stage-top">
      {S.cover && <img className="art" src={S.cover} alt="" />}
      <div className="ttl"><b id="pTitle">{S.meta.title || 'Превью'}</b><span id="pArtist">{S.lines.length || S.meta.artist ? S.meta.artist : 'Загрузи трек слева'}</span></div>
      <Settings />
    </div>
    {studio ? <div className="stage-preview-label preview-workflow-status" id="previewWorkflowStatus" role="status" aria-live="polite">
      <span>{S.sel ? `Строка ${S.sel.i + 1} · ${S.layer === 'bgo' || S.layer === 'bg' ? 'бэк' : 'основа'} · ${timing?.label || 'Выбери слово'}` : 'Нажми строку в превью или слева'}</span>
      {timing?.hint && <small id="previewTimingHint">{timing.hint}</small>}
    </div> : <div className="preview-edit-hint">Двойной клик по тексту или Enter на строке — править здесь</div>}
    <Lyrics />
    {studio && S.page === 'sync' && <div className="stage-context-actions">
      {PREVIEW_EDIT.active ? <><DraftAgentPicker /><small id="previewInlineHint">Границы | видны · Enter — сохранить · Tab — следующая строка · Esc — отменить</small><button className="sm" id="btnPreviewSave" onClick={savePreviewEdit}>Сохранить</button><button className="sm" id="btnPreviewCancel" onClick={cancelPreviewEdit}>Отмена</button></> : <>
      <AgentPicker ids={S.sel ? [S.sel.i] : []} label="Исполнитель строки" /><button className="sm" id="btnStageEditText" disabled={!S.sel || !!S.editDraft && S.editDraft.owner !== 'preview'} onClick={editSelected}>Править текст</button>
      <button className="sm" id="btnStageReviewNext" hidden={!reviewCount} disabled={!!S.editDraft} onClick={nextPreviewReview}>Следующее для проверки · {reviewCount}</button>
      <details className="menu up stage-more" id="stageMore" onClickCapture={e => { if ((e.target as Element).closest('button')) e.currentTarget.open = false; }}>
        <summary className="btn sm" aria-label="Ещё действия со строкой" title="Ещё действия со строкой">⋯</summary>
        <div className="pop">
          <button className="sm" id="btnStageSyllables" disabled={!S.sel || !!S.editDraft} onClick={openSyllableReview}>По слогам</button>
          <button className="sm" id="btnStageExactTime" disabled={!S.sel || !!S.editDraft} aria-expanded={inspectorOpen()} onClick={toggleInspector}>Точное время</button>
        </div>
      </details>
      </>}
    </div>}
    {!playerInDock() && <Player />}
  </div>;
}
