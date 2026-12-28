import { AgentPicker } from './AgentPicker.tsx';
import { openAgentMenu } from '../agentMenu.ts';
import { isApp } from '../desktop.ts';
// Left column: 1 search/load, 2 translation + line editor, 3 export + QA.
import { mmss, plainW, stopLine, wordList } from '../core/index.ts';
import { S, doubtful, emit, lineState, ls, mainLayerFor, status } from '../state.ts';
import { seekTo, hasVoiceAudio } from '../audio.ts';
import { buildPreview } from '../preview.ts';
import { idbPut, listRecentProjects, newEmptyProject, loadProject, restoreSnap, scheduleSave, snapshot, trackKey } from '../persist.ts';
import type { RecentProject } from '../core/projectHistory.ts';
import { loadManual, loadTrack, openLyricsFile, search, setMode } from '../load.ts';
import { selectWord, snap, doUndo, doRedo } from '../sync.ts';
import { CompactLines } from './CompactLines.tsx';
import { ModePicker } from './Studio.tsx';
import { LLM_DEFAULTS, readProvider } from '../core/llm.ts';
import { LANGS, applyPaste, autoTranslate, clearTr, copyPrompt, llmTranslate } from '../translate.ts';
import { copyTTML, download, gotoQa, reviewProject, saveLRC, saveProjectFile, saveProjectWithAudio, saveSRT, toggleCode } from '../exporting.ts';
import { drawWave } from '../waveform/wave.ts';
import { openRecording } from '../recording.ts';
import { agentOf, clearPicked, cycleAgent, pickLine } from '../agents.ts';
import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { secPick } from '../waveform/edit.ts';
import { secColor } from '../waveform/wave.ts';
import { focusRow, shiftPicked, slashCommit } from '../lineEdit.ts';
import { spellCheck, spellFix, spellIgnore, spellLeft } from '../spell.ts';
import { addBg, addBgHere, addLineAfter, addLineHere, applyFull, bracketsToBg, delBg, delLine, editText, fillRepeats, findOpts, focusLine, fullRows, replaceEverywhere, resetFull } from '../lineEdit.ts';
import { setPage } from '../hotkeys.ts';
import { META_KEYS, openMeta, openSongwriters } from './MetaModal.tsx';
/** «✍ Автор: A, B · 💿 Album» for the export card */
const metaSummary = () => S.meta.md.map(m => { const v = m.value.filter(x => x.trim()); const d = META_KEYS.find(k => k[0] === m.key); return v.length ? (d ? d[2] : m.key + ':') + ' ' + v.join(', ') : ''; }).filter(Boolean).join(' · ');
import { autoAlign, importVocals, openFolder } from '../autoAlign.ts';
import { AudioProgress } from './AudioProgress.tsx';
import { loadAudioFile } from '../load.ts';
import { W } from '../waveform/wave.ts';
import type { Page } from '../state.ts';
import { findAll } from '../core/index.ts';
import { folderSupported, openProjectFolder, pickFolder, saveToFolder, unlinkFolder } from '../folder.ts';
import { openGeniusBrowser, acceptDiff, canUndoGenius, geniusDiff, geniusPaste, geniusPick, geniusQuery, geniusSearch, geniusToText, ignoreDiff, resetIgnored, undoGenius } from '../genius.ts';
import { selectGeniusChanges, type GeniusMode } from '../core/geniusImport.ts';

const set = (f: () => void) => { f(); emit(); };
/** the audio is cached in IndexedDB under «artist - title»: after renaming, keep it under the new name too */
const rekeyAudio = () => { if (S.audioBlob) idbPut(trackKey(), S.audioBlob); };
const St = ({ id, m }: { id: string; m: { msg: string; cls: string } }) => <div className={'status ' + m.cls} id={id}>{m.msg}</div>;

export function SearchCard() {
  return <section className="card">
    <h2>Найти трек и тайминги</h2>
    <div className="row">
      <input type="text" id="q" placeholder="Исполнитель — название (например: Eminem Lose Yourself)" value={S.q}
        onChange={e => set(() => S.q = e.target.value)} onKeyDown={e => { if (e.key === 'Enter') search(); }} />
      <button className="pri" id="btnSearch" onClick={search}>Найти</button>
    </div>
    <div className="row" style={{ marginTop: 8 }}>
      {folderSupported() && <button id="btnOpenFolder" className="sm" title="Папка проекта: подниму проект (или TTML) и аудио из неё" onClick={openProjectFolder}>📂 Папка проекта</button>}
      <label className="btn sm" id="btnOpenFile" title="TTML (свой, Apple, Spicy, NaeNae — с исполнителями, бэками, пословной разметкой и секциями), LRC, SRT, текст или проект .spicy.json. Можно и просто перетащить файл на страницу.">📂 Открыть файл<input type="file" accept=".ttml,.xml,.lrc,.srt,.txt,.json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) openLyricsFile(f); e.target.value = ''; }} /></label>
    </div>
    <div className="res" id="results">{S.results.slice(0, 25).map(d => {
      const synced = !!d.syncedLyrics;
      return <div className="item" key={d.id} onClick={() => loadTrack(d)}>
        <div><b>{d.trackName}</b><small>{`${d.artistName} · ${d.albumName || '—'} · ${mmss(d.duration || 0)}`}</small></div>
        <span className={'tag ' + (synced ? 'ok' : '')}>{synced ? 'synced' : 'plain'}</span>
      </div>;
    })}</div>
    <p className="hint">Источник синхро-текста — <a href="https://lrclib.net" target="_blank" rel="noreferrer">LRCLIB</a> (открытая база, без ключей). Если нужного трека нет — вставь свой LRC ниже.</p>
    <Genius />
    <details style={{ marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', color: 'var(--mut)', fontSize: 13 }}>Вставить LRC / текст вручную</summary>
      <textarea id="manual" placeholder={'[00:12.30] первая строка\n[00:15.80] вторая строка'} value={S.manual} onChange={e => set(() => S.manual = e.target.value)} />
      <div className="row" style={{ marginTop: 8 }}>
        <button id="btnManual" onClick={() => loadManual(S.manual)}>Загрузить из поля</button>
        <label className="btn" title="Свой текст для нового трека: .txt, .lrc, .srt, .ttml (наш, Apple, Spicy — с исполнителями, бэками и разметкой)">Файл .txt .lrc .srt .ttml<input type="file" id="fileLrc" accept=".lrc,.txt,.srt,.ttml,.xml" hidden
          onChange={async e => { const f = e.target.files?.[0]; if (f) { const t = await f.text(); if (!/\.(ttml|xml)$/i.test(f.name)) S.manual = t; loadManual(t, f.name); } e.target.value = ''; }} /></label>
      </div>
    </details>
    <div className="grid2" style={{ marginTop: 12 }}>
      <label className="fld"><small>Название</small><input type="text" id="mTitle" placeholder="Название трека" value={S.meta.title} onChange={e => { set(() => S.meta.title = e.target.value); scheduleSave(); }} onBlur={rekeyAudio} /></label>
      <label className="fld"><small>Исполнитель</small><input type="text" id="mArtist" placeholder="Исполнитель" value={S.meta.artist} onChange={e => { set(() => S.meta.artist = e.target.value); scheduleSave(); }} onBlur={rekeyAudio} /></label>
    </div>
    <St id="st1" m={S.st1} />
  </section>;
}

function Genius() {
  const g = S.genius;
  const [paste, setPaste] = useState<string | null>(null);
  return <div className="genius">
    <h3><span className="gl">G</span>Текст с Genius<small>сначала сверка, затем импорт: тайминги совпавших слов и перевод сохраняются</small></h3>
    <div className="row">
      <input type="text" id="gq" placeholder="Исполнитель название" value={geniusQuery()} onChange={e => set(() => S.genius = { hits: [], busy: false, msg: '', cls: '', ignored: [], ...S.genius, q: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') geniusSearch(); }} />
      <button id="btnGenius" disabled={g?.busy} onClick={() => geniusSearch()}>{g?.busy ? '…' : 'Найти на Genius'}</button>
    </div>
    {isApp && <button className="sm" id="btnGeniusBrowser" onClick={() => openGeniusBrowser()}>Открыть Genius в приложении</button>}
    <button className="sm" id="btnGeniusPaste" style={{ marginTop: 8 }} onClick={() => setPaste(paste === null ? '' : null)}>Вставить текст с Genius</button>
    {paste !== null && <div className="gimport">
      <label className="fld"><small>Текст со страницы Genius</small><textarea id="geniusPaste" value={paste} onChange={e => setPaste(e.target.value)} placeholder="Скопируй текст песни из браузера. Заголовки [Куплет] и [Припев] можно оставить." /></label>
      <p className="hint">Откроется сверка с проектом: ничего не заменится без применения.</p>
      <div className="row"><button className="sm pri" id="btnGeniusPastePreview" disabled={!paste.trim() || g?.busy} onClick={() => { if (geniusPaste(paste)) setPaste(null); }}>Сверить с проектом</button><button className="sm" onClick={() => setPaste(null)}>Отмена</button></div>
    </div>}
    {!!g?.hits.length && <div className="res" id="gres">{g.hits.map(h => <div className="item" key={h.id} onClick={() => !g.busy && geniusPick(h)}>
      {h.art ? <img src={h.art} alt="" /> : <span className="noart" />}<div><b>{h.title}</b><small>{h.artist}</small></div><span className="tag">взять текст</span>
    </div>)}</div>}
    {g?.msg && <div className={'status ' + g.cls}>{g.msg}</div>}
    {g?.text && <GeniusDiff key={g.id} />}
  </div>;
}
const KIND = { edit: 'правка', add: 'нет у нас', del: 'нет на Genius' };
function GeniusDiff() {
  const ds = geniusDiff();
  const [mode, setMode] = useState<GeniusMode>('merge');
  const [removeMissing, setRemoveMissing] = useState(false), [sections, setSections] = useState(false);
  const selected = selectGeniusChanges(ds, mode, removeMissing);
  const count = (kind: 'add' | 'edit' | 'del') => selected.filter(d => d.kind === kind).length;
  const missing = ds.filter(d => d.kind === 'del').length;
  return <div className="gdiff">
    <div className="row"><b>Сверка с Genius{S.genius?.title ? ` · ${S.genius.title}` : ''}</b><span className="sp" />
      <button className="sm" id="btnGeniusUndo" disabled={!canUndoGenius()} title="Отменить последний импорт. После других правок используй Ctrl+Z." onClick={undoGenius}>↶ Отменить импорт</button>
      <button className="sm" title="Весь текст Genius во вкладку «Текст» — править руками" onClick={geniusToText}>В «Текст»</button>
      <button className="sm ic" aria-label="Закрыть сверку" title="Закрыть сверку" onClick={() => set(() => { S.genius = { ...S.genius!, text: undefined, msg: '' }; })}>✕</button></div>
    <div className="gimport">
      <label className="fld"><small>Режим импорта</small><select id="geniusMode" value={mode} onChange={e => setMode(e.target.value as GeniusMode)}>
        <option value="merge">Добавить и заменить</option><option value="add">Только новые строки</option><option value="edit">Только замены существующих</option>
      </select></label>
      <label><input type="checkbox" id="geniusRemove" checked={removeMissing} disabled={mode !== 'merge' || !missing} onChange={e => setRemoveMissing(e.target.checked)} /> Удалить строки, которых нет на Genius ({missing})</label>
      <label><input type="checkbox" id="geniusSections" checked={sections} disabled={!S.genius?.heads?.length} onChange={e => setSections(e.target.checked)} /> Заменить секции по Genius ({S.genius?.heads?.length || 0})</label>
      <p className="hint" aria-live="polite">Будет добавлено: {count('add')} · заменено: {count('edit')} · удалено: {count('del')}. Остальные строки сохранятся.
        {count('add') > 0 && ' У новых строк время примерное — проверь на волне.'}</p>
      <div className="row">
        <button className="sm pri" id="btnGeniusAll" disabled={S.genius?.busy || (!selected.length && !sections)} onClick={() => acceptDiff(selected, sections)}>Применить изменения ({selected.length})</button>
        {!!S.genius?.ignored.length && <button className="sm" id="btnGeniusResetIgnored" onClick={resetIgnored}>Вернуть пропущенные ({S.genius.ignored.length})</button>}
      </div>
    </div>
    {!selected.length && <p className="hint">В выбранном режиме нет текстовых изменений.</p>}
    <div className="gdiff-list">{selected.map(d => <div key={d.key} className={'gd ' + d.kind}>
      <span className="k">{KIND[d.kind]}{d.kind !== 'add' && <small> · стр. {d.m + 1}</small>}</span>
      <span className="tx">{d.from && <s>{d.from}</s>}{d.to && <ins>{d.to}</ins>}</span>
      {d.kind !== 'add' && <button className="sm ic" title="Показать строку" onClick={() => { seekTo(S.lines[d.m].t); focusLine(d.m, 'orig'); }}>▶</button>}
      <button className="sm ic ok" aria-label={d.kind === 'del' ? 'Удалить эту строку' : d.kind === 'add' ? 'Добавить эту строку' : 'Заменить эту строку'} title={d.kind === 'del' ? 'Удалить строку' : d.kind === 'add' ? 'Добавить строку (время — между соседями)' : 'Принять текст Genius; разметка совпавших слов останется'} onClick={() => acceptDiff([d])}>✓</button>
      <button className="sm ic" aria-label="Пропустить это отличие" title="Оставить как у нас" onClick={() => ignoreDiff(d)}>✕</button>
    </div>)}</div>
  </div>;
}

function LineRow({ i }: { i: number }) {
  const l = S.lines[i];
  return <div onContextMenu={e => { if (!(e.target as Element).closest('input,textarea,[contenteditable]')) openAgentMenu(e, i); }} className={'ln' + (S.picked.has(i) ? ' picked' : '') + (l.text.trim() ? '' : ' bgonly')} id={'ln' + i} onClick={e => { if (!(e.target as HTMLElement).closest('input,textarea,button,.t')) pickLine(i, e); }}>
    <div className="t" onClick={() => { seekTo(l.t); selectWord(i, 0); }}>
      {mmss(l.t) + '.' + String(Math.floor((l.t % 1) * 10))}
      {lineState(i, mainLayerFor(i)) === 'done' && <i className="sd" title="слова синхронизированы" />}
      {!l.sec && <button className="secb" title="Секция с этой строки (Припев, Куплет…)" onClick={e => { e.stopPropagation(); secPick(e.nativeEvent, i); }}>§</button>}
      <button className="ag" data-agent={agentOf(i).id} title={agentOf(i).title + ' (клик или V — сменить)'} onClick={e => { e.stopPropagation(); cycleAgent(i); }}>{agentOf(i).label}</button>
    </div>
    <div className="txt">
      <AgentPicker ids={[i]} label="Исполнитель строки" />
      <textarea rows={2} className="o" title="Оригинал — можно править" placeholder="(без основной строки — только бэк)" value={l.text} onFocus={() => { snap(); focusLine(i, 'orig'); }} onChange={e => editText(i, 'orig', e.target.value)} onBlur={() => slashCommit(i, 'orig')} />
      <textarea hidden={S.meta.mode === 'original'} rows={2} className="tr" lang={S.meta.lang} spellCheck placeholder="перевод…" value={l.tr || ''} onFocus={() => { snap(); focusLine(i, 'tr'); }} onChange={e => editText(i, 'tr', e.target.value)} onBlur={() => { slashCommit(i, 'tr'); fillRepeats(i); }} />
      {l.bg
        ? <div className="bgrow">
            <span className="bglab" title="Фоновый вокал: в Spicy мелкой строкой под основной">{l.text.trim() ? 'Бэк к строке ' + (i + 1) : 'Самостоятельный бэк'}</span>
            <textarea rows={2} placeholder="бэк: оригинал" value={l.bg.text} onFocus={() => { snap(); focusLine(i, 'bgo'); }} onChange={e => editText(i, 'bgo', e.target.value)} onBlur={() => slashCommit(i, 'bgo')} />
            <textarea hidden={S.meta.mode === 'original'} rows={2} placeholder="бэк: перевод" value={l.bg.tr} onFocus={() => { snap(); focusLine(i, 'bg'); }} onChange={e => editText(i, 'bg', e.target.value)} onBlur={() => slashCommit(i, 'bg')} />
            <button className="sm ic" title="Убрать бэк" onClick={e => { e.stopPropagation(); delBg(i); }}>✕</button>
          </div>
        : <button className="addbg" title="Добавить фоновый вокал (бэки, ад-либы) к этой строке" onClick={e => { e.stopPropagation(); addBg(i); }}>+ бэк</button>}
    </div>
    <span className="rowact">
      <button className="sm ic" title="Вставить пустую строку после этой" onClick={e => { e.stopPropagation(); addLineAfter(i); }}>+</button>
      <button className="sm ic" title="Удалить строку (Ctrl+Z вернёт)" onClick={e => { e.stopPropagation(); delLine(i); }}>🗑</button>
    </span>
  </div>;
}

export function TranslateCard() {
  const llm = (k: 'model' | 'url' | 'key' | 'style') => ({ value: S.llm[k], onChange: (e: { target: { value: string } }) => set(() => S.llm[k] = e.target.value) });
  return <section className="card">
    <h2>Перевод</h2>
    <div className="grid2">
      <select id="lang" value={S.meta.lang} onChange={e => set(() => S.meta.lang = e.target.value)}>
        {LANGS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <button className="pri" id="btnAuto" disabled={S.busyAuto} onClick={autoTranslate}>Автоперевод (Google)</button>
    </div>
    <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
      <button id="btnPrompt" title="Скопирует промпт со строками — вставь в Claude/ChatGPT для художественного перевода" onClick={copyPrompt}>Промпт для LLM</button>
      <button id="btnPaste" onClick={() => { set(() => S.paste = S.paste ?? ''); setTimeout(() => document.getElementById('pasteTa')?.focus()); }}>Вставить перевод списком</button>
      <button id="btnClear" className="danger" title="Стереть весь перевод (Ctrl+Z — вернуть)" onClick={clearTr}>Очистить</button>
      <button id="btnRepeats" title="Повторы строк (припев) получают уже сделанный перевод, если у них его нет" disabled={!S.lines.length} onClick={() => fillRepeats()}>↻ Перевод на повторы</button>
      <button id="btnFind" title="Найти и заменить по всей песне" disabled={!S.lines.length} onClick={() => set(() => S.find = S.find ? null : { q: '', r: '', where: 'all', cs: false, word: true })}>🔎 Заменить</button>
      <button id="btnSpell" title="Орфография перевода (или оригинала, если перевода нет), английские слова тоже. Текст уходит в Яндекс.Спеллер." disabled={!S.lines.length || S.spell?.busy} onClick={spellCheck}>{S.spell?.busy ? 'Проверяю…' : '✓ Орфография'}</button>
    </div>
    <SpellBox />
    <details className="llm" id="llmBox">
      <summary>🤖 Перевод через LLM (с контекстом всей песни)</summary>
      <div className="grid2">
        <select id="llmProv" value={S.llm.prov} onChange={e => set(() => S.llm = { ...S.llm, prov: readProvider(e.target.value), model: '', url: '', key: '' })}><option value="gemini">Gemini (свой ключ)</option><option value="openai">OpenAI-совместимый (OpenRouter, Ollama, LM Studio…)</option><option value="anthropic">Anthropic (Claude)</option></select>
        <input type="text" id="llmModel" placeholder={LLM_DEFAULTS[S.llm.prov].model || 'модель, напр. claude-sonnet-5-6'} {...llm('model')} />
      </div>
      <div className="grid2">
        <input type="text" id="llmUrl" placeholder={LLM_DEFAULTS[S.llm.prov].url || 'Base URL, напр. https://openrouter.ai/api/v1'} {...llm('url')} />
        <input type="password" autoComplete="off" id="llmKey" placeholder="API-ключ (хранится только в этом браузере)" {...llm('key')} />
      </div>
      <textarea id="llmStyle" style={{ minHeight: 60, marginTop: 8 }} placeholder="Стиль и глоссарий: «разговорный, мат оставляй», «gaslighter = газлайтер», имена не переводить…" {...llm('style')} />
      <div className="row" style={{ marginTop: 8 }}><button className="pri" id="btnLlm" disabled={S.busyLlm} onClick={llmTranslate}>Перевести через LLM</button><small className="hint" style={{ margin: 0 }}>Ключ уходит напрямую провайдеру.{S.llm.prov === 'gemini' && <> Взять его: <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.</>} Нет ключа — используй «Промпт для LLM».</small></div>
    </details>
    <div id="pasteBox" hidden={S.paste == null} style={{ marginTop: 10 }}>
      <textarea id="pasteTa" placeholder="Вставь сюда готовый перевод — по одной строке на строку оригинала (нумерация «1.» тоже ок)" value={S.paste || ''} onChange={e => set(() => S.paste = e.target.value)} />
      <div className="row" style={{ marginTop: 8 }}><button className="pri" id="btnPasteApply" onClick={applyPaste}>Применить</button><button id="btnPasteCancel" onClick={() => set(() => S.paste = null)}>Отмена</button></div>
    </div>
    {S.find && <FindBox />}
    <St id="st2" m={S.st2} />
  </section>;
}

/** the lines list (translation and sync tabs): texts, singers, background vocals, add / delete lines */
function SpellBox() {
  const sp = S.spell; if (!sp || sp.busy) return null;
  const left = spellLeft();
  return <div className="spell">
    <div className="row"><b>{sp.msg || (left.length ? `Орфография: ${left.length}` : 'Орфография: ошибок не нашёл ✓')}</b><span style={{ flex: 1 }} /><button className="sm ic" title="Закрыть" onClick={() => set(() => S.spell = null)}>✕</button></div>
    {left.slice(0, 60).map((h, k) => <div className="sp" key={k}>
      <button className="sm ln-n" title="К строке" onClick={() => focusRow(h.i, h.layer === 'tr' || h.layer === 'bg' ? 'input.tr' : 'input.o')}>{h.i + 1}</button>
      <s>{h.word}</s>→{h.s.length ? h.s.map(v => <button key={v} className="sm ok" title="Заменить в строке" onClick={() => spellFix(h, v)}>{v}</button>) : <small>нет вариантов</small>}
      <button className="sm ic" title="Это не ошибка (до конца сеанса)" onClick={() => spellIgnore(h)}>не ошибка</button>
    </div>)}
  </div>;
}

/** picked lines: move them together (all words of every track) */
function PickBar() {
  const [ms, setMs] = useState('');
  const n = S.picked.size;
  if (!n) return <p className="hint" style={{ margin: '6px 0 0' }}>Клик по строке — выбрать, Shift — диапазон, Ctrl — добавить (в полосе строк под волной — рамкой). Выбранные двигаются вместе.</p>;
  const go = (v: number) => shiftPicked(v);
  return <div className="pickbar">
    <b>Строк: {n}</b>
    <button className="sm" title="На 1 с раньше" onClick={() => go(-1000)}>−1 с</button>
    <button className="sm" title="На 100 мс раньше" onClick={() => go(-100)}>−0.1</button>
    <button className="sm" title="На 100 мс позже" onClick={() => go(100)}>+0.1</button>
    <button className="sm" title="На 1 с позже" onClick={() => go(1000)}>+1 с</button>
    <input type="number" step="10" placeholder="мс" value={ms} onChange={e => setMs(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && +ms) { go(+ms); setMs(''); } }} title="Сдвиг в мс (минус — раньше), Enter" />
    <button className="sm ic" title="Снять выбор (Esc)" onClick={() => clearPicked()}>✕</button>
  </div>;
}

export function LinesCard() {
  const [query, setQuery] = useState('');
  if (!S.lines.length) return null;
  if (S.page === 'sync') return <CompactLines />;
  return <section className="card linescard">
    <h2>Строки <small>{S.lines.length}</small></h2>
    <div className="row ltools" style={{ flexWrap: 'wrap' }}>
      <button className="sm" id="btnAddLine" title="Пустая строка в точке воспроизведения — для своих слов или бэка, которого нет в найденном тексте" onClick={addLineHere}>+ строка у курсора</button>
      <button className="sm" id="btnAddBg" title="Отдельный бэк (без основной строки) в точке воспроизведения" onClick={addBgHere}>+ бэк у курсора</button>
      <button className="sm" id="btnParens" title="«текст (бэк)» → «(бэк)» уходит в фоновый вокал строки, тайминги слов переезжают вместе со словами" onClick={bracketsToBg}>( ) → бэки</button>
    </div>
    <label className="line-search"><input id="lineSearch" type="search" aria-label="Найти строку" placeholder="Найти строку…" value={query} onChange={e => setQuery(e.target.value)} /></label>
    <details className="selection-help"><summary>Выбор и сдвиг нескольких строк</summary><PickBar /></details>
    <div className="lines" id="lines" style={{ marginTop: 10 }}>{S.lines.map((l, i) => query && ![l.text, l.tr, l.bg?.text, l.bg?.tr].join(' ').toLowerCase().includes(query.toLowerCase()) ? null : <Fragment key={i}>
      {l.sec && <button className="sechd" style={{ '--sc': secColor(l.sec) } as CSSProperties} title="Секция до следующей: клик — сменить / убрать" onClick={e => secPick(e.nativeEvent, i)}>{l.sec}</button>}
      <LineRow i={i} />
    </Fragment>)}</div>
  </section>;
}


const doubts = () => S.lines.reduce((n, l) => n + Object.values(l.sync || {}).reduce((m, ws) => m + (ws || []).filter(doubtful).length, 0), 0);
export function ExportCard() {
  const bi = S.meta.mode === 'bilingual', qa = S.qa, errs = qa ? qa.filter(x => x.sev === 'err').length : 0, st = stopLine(S.lines, S.meta.mode);
  return <section className="card">
    <h2>Импорт, проверка и экспорт</h2>
    {!S.lines.length && <p className="hint">Проект пока пустой. Нажми «Открыть проект / TTML» ниже или перетащи файл сюда. После загрузки можно проверить текст и тайминги без экспорта.</p>}
    <ModePicker />
    <p className="hint" id="modeHint">{S.meta.mode === 'original' ? 'Экспортируется оригинал и его бэки. Перевод не требуется и не заменяет оригинальный текст.' : bi
      ? 'Экспериментально: оригинал — основная строка, перевод — мелким фоновым вокалом под ней. Пословный режим включается сам; слои синхронизируются отдельно (переключатель в панели синхры).'
      : 'Переведённый текст становится основной лирикой — самый безопасный вариант для Spicy Lyrics.'}</p>
    <label className="chk"><input type="checkbox" id="spread" checked={S.exp.spread} disabled={bi} onChange={e => set(() => S.exp.spread = e.target.checked)} /><span>Пословная подсветка (караоке)<small>Слова равномерно размазываются по длительности строки. Тайминг приблизительный, но выглядит живо.</small></span></label>
    <label className="chk"><input type="checkbox" id="roman" checked={S.exp.roman} onChange={e => set(() => S.exp.roman = e.target.checked)} /><span>Транслитерация латиницей<small>Spicy покажет под строкой кириллицы, как читается: «ty moya» — для тех, кто не читает по-русски.</small></span></label>
    <button className="metarow" id="btnMeta" title="Название, исполнители, авторы, альбом — как в AMLL" onClick={openMeta}>
      <span><small>Метаданные песни</small>{metaSummary() || 'Авторы, альбом — добавить'}</span><span aria-hidden="true">›</span>
    </button>
    <label className="offset">Сдвиг всей лирики, мс<input type="number" id="offset" step="50" value={S.exp.offset} onChange={e => set(() => S.exp.offset = e.target.value)} /></label>
    {S.lines.length > 0 && <div className={'stop ' + (st.i < 0 ? 'ok' : '')} id="stopLine">{st.i < 0
      ? <>Тайминги заданы во всех строках ✓ ({st.n}). Проверь на слух.</>
      : <><span>Размечено строк: <b>{st.done}</b> из {st.n}.{doubts() ? <> Сомнительных слов авто-тайминга: <b>{doubts()}</b> (<kbd>Q</kbd> на вкладке «Синхра»).</> : null} Ты остановился на строке <b>{st.i + 1}</b>: «{plainW(S.lines[st.i].tr.trim() || S.lines[st.i].text || S.lines[st.i].bg?.text || '').slice(0, 60)}»</span>
        <button className="sm" id="btnStop" onClick={() => { gotoQa(st.i); setPage('sync'); }}>Продолжить отсюда →</button></>}</div>}
    <div className="row" style={{ marginTop: 12 }}>
      <button className="pri" id="btnDl" title="Перед сохранением — проверка: ошибки, слова короче 50 мс, неразмеченные строки" onClick={download}>Скачать .ttml</button>
      <button id="btnCopy" onClick={copyTTML}>Копировать</button>
      <button id="btnShow" onClick={toggleCode}>{S.out == null ? 'Показать код' : 'Скрыть код'}</button>
    </div>
    <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
      <button className="sm" id="btnLrc" onClick={saveLRC}>LRC</button><button className="sm" id="btnSrt" onClick={saveSRT}>SRT (субтитры)</button>
      <button className="sm" id="btnProjSave" onClick={saveProjectFile}>Сохранить проект</button>
      <button className="sm" id="btnProjPack" disabled={!S.audioBlob} onClick={saveProjectWithAudio}>Проект с аудио…</button>
      <button className="sm" id="btnRecordVideo" disabled={!S.hasAudio} onClick={openRecording}>Записать видео · 9:16 / 1:1 / 16:9</button>
      <label className="btn sm" style={{ padding: '6px 10px', fontSize: 12.5 }} title="Проект .spicy.json или готовый TTML (тайминги, бэки, секции)">Открыть проект / TTML<input type="file" id="fileProj" accept=".json,.ttml,.xml,.lrc" hidden
        onChange={e => { const f = e.target.files?.[0]; if (f) openLyricsFile(f); e.target.value = ''; }} /></label>
    </div>
    {folderSupported() && <div className="pfolder" id="projFolder">
      {S.folder
        ? <><span>📁 <b title={S.folder.label}>{S.folder.label.split(/[\\/]/).pop()}</b><small>{S.folder.saved ? `сохранено в ${new Date(S.folder.saved).toLocaleTimeString().slice(0, 5)}` : 'TTML, проект и аудио — сюда'}</small></span>
          <button className="sm pri" id="btnFolderSave" onClick={saveToFolder}>Сохранить сюда <kbd>Ctrl+S</kbd></button><button className="sm" onClick={pickFolder}>Сменить</button><button className="sm ic" title="Отвязать папку от трека" onClick={unlinkFolder}>✕</button></>
        : <><span>Папка проекта<small>TTML, проект и аудио лежат вместе; <kbd>Ctrl+S</kbd> сохраняет туда без вопросов</small></span><button className="sm" id="btnFolderPick" onClick={() => saveToFolder()}>📁 Выбрать папку и сохранить</button></>}
    </div>}
    <div className="row" style={{ marginTop: 8 }}><button className="sm" id="btnQa" disabled={!S.lines.length} title="Проверить проект и выбрать исправления без экспорта файла" onClick={reviewProject}>Проверить и исправить</button>
      <small className="hint" id="qaSum" style={{ margin: 0 }}>{qa && S.lines.length ? (qa.length ? `ошибок: ${errs}, замечаний: ${qa.length - errs}` : 'всё чисто ✓') : ''}</small></div>
    <div className="qa" id="qaOut">{(qa || []).slice(0, 80).map((x, k) => <button type="button" key={k} className={x.sev} onClick={() => x.action === 'metadata' ? openSongwriters() : gotoQa(x.i, x.layer)}>{`${x.action === 'metadata' ? 'Метаданные песни' : `строка ${x.i + 1}`}: ${x.msg}`}</button>)}</div>
    <pre className="out" id="out" hidden={S.out == null}>{S.out}</pre>
    <ol className="steps" style={{ marginTop: 14 }}>
      <li>Открой песню в Spotify со Spicy Lyrics, нажми <b>Lyrics Manager</b>.</li>
      <li><b>Upload TTML</b> → выбери файл → <b>Persistent Upload</b> (останется в локальной библиотеке).</li>
      <li>Если не обновилось — очисти кэш Spicy Lyrics и открой трек заново.</li>
    </ol>
  </section>;
}

function FindBox() {
  const f = S.find!, n = findAll(S.lines, findOpts()).n;
  const up = (p: Partial<NonNullable<typeof S.find>>) => set(() => Object.assign(S.find!, p));
  return <div className="findbox" id="findBox">
    <div className="grid2">
      <input type="text" id="findQ" placeholder="найти…" value={f.q} autoFocus onChange={e => up({ q: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') replaceEverywhere(); }} />
      <input type="text" id="findR" placeholder="заменить на… (пусто = удалить)" value={f.r} onChange={e => up({ r: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') replaceEverywhere(); }} />
    </div>
    <div className="row" style={{ marginTop: 6, flexWrap: 'wrap' }}>
      <select id="findWhere" value={f.where} onChange={e => up({ where: e.target.value as 'tr' | 'orig' | 'all' })} style={{ width: 'auto' }}>
        <option value="tr">в переводе</option><option value="orig">в оригинале</option><option value="all">везде</option>
      </select>
      <label className="chk inline"><input type="checkbox" checked={f.word} onChange={e => up({ word: e.target.checked })} />целое слово</label>
      <label className="chk inline"><input type="checkbox" checked={f.cs} onChange={e => up({ cs: e.target.checked })} />Аа</label>
      <small className="hint" id="findN" style={{ margin: 0 }}>{f.q ? `совпадений: ${n}` : ''}</small>
      <button className="sm pri" id="btnReplace" disabled={!n} onClick={replaceEverywhere}>Заменить всё</button>
    </div>
  </div>;
}

/** «Текст» tab: the whole song, original and translation side by side, row = line, (…) = background vocals */
function TextTab() {
  const [view, setView] = useState<'orig' | 'tr' | 'both'>(S.meta.mode === 'original' ? 'orig' : 'both');
  const [fontSize, setFontSize] = useState(() => {
    const saved = Number(ls.get('textEditorSize', '22'));
    return Number.isFinite(saved) ? Math.max(16, Math.min(32, Math.round(saved))) : 22;
  });
  const [alignment, setAlignment] = useState<'left' | 'center'>(() => ls.get('textEditorAlign') === 'left' ? 'left' : 'center');
  const refs = { g: useRef<HTMLDivElement>(null), o: useRef<HTMLTextAreaElement>(null), t: useRef<HTMLTextAreaElement>(null) };
  const resizeText = (size: number) => { const next = Math.max(16, Math.min(32, size)); setFontSize(next); ls.set('textEditorSize', next); };
  const alignText = (value: 'left' | 'center') => { setAlignment(value); ls.set('textEditorAlign', value); };
  const keepCaret = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (document.activeElement === refs.o.current || document.activeElement === refs.t.current) e.preventDefault();
  };
  const f = S.full; if (!f) return null;
  const { o, t, map } = fullRows(), n = Math.max(o.length, t.length, 1), hasT = t.some(Boolean), bad = hasT && t.length !== o.length;
  const added = map.filter(m => m < 0).length, removed = S.lines.length - map.filter(m => m >= 0).length;
  const scroll = (src: HTMLElement) => { for (const r of [refs.g, refs.o, refs.t]) if (r.current && r.current !== src) r.current.scrollTop = src.scrollTop; };
  const edit = (k: 'o' | 't', v: string) => set(() => { S.full![k] = v; S.full!.dirty = true; });
  const key = (e: React.KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); applyFull(); }
    else if (e.key.toLowerCase() === 'z' && !f.dirty) { e.preventDefault(); e.stopPropagation(); e.shiftKey ? doRedo() : doUndo(); }
  };
  return <div className="textab-wrap" onKeyDown={key} data-text-align={alignment} style={{ '--text-editor-size': `${fontSize}px`, '--text-editor-row-height': `${Math.round(fontSize * 1.65)}px` } as CSSProperties}>
    <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
      <button className="pri sm" id="btnFullApply" disabled={!f.dirty} title="Ctrl+Enter" onClick={applyFull}>Применить</button>
      <button className="sm" id="btnFullReset" disabled={!f.dirty} onClick={resetFull}>Сбросить</button>
      <span role="group" aria-label="Поля текстового редактора">{([['orig','Оригинал'],['tr','Перевод'],['both','Рядом']] as const).map(([value,label]) => <button key={value} className="sm" aria-pressed={view===value} onClick={() => setView(value)}>{label}</button>)}</span>
      <small className={'hint' + (bad ? ' err' : '')} id="fullStat" style={{ margin: 0 }}>{bad ? `оригинал ${o.length} строк, перевод ${t.length} — выровняй столбцы`
        : f.dirty ? `не применено${added ? ` · новых строк ${added}` : ''}${removed ? ` · удалится ${removed}` : ''}` : 'строка = строка песни · (в скобках) = бэк · | = граница слога'}</small>
    </div>
    <div className="text-appearance" role="group" aria-label="Вид текста">
      <div className="text-size-control">
        <label htmlFor="textEditorSize">Размер текста</label>
        <button type="button" className="sm" id="btnTextSmaller" aria-label="Уменьшить размер текста" disabled={fontSize <= 16} onMouseDown={keepCaret} onClick={() => resizeText(fontSize - 1)}>A−</button>
        <input id="textEditorSize" type="range" min="16" max="32" step="1" value={fontSize} onChange={e => resizeText(Number(e.target.value))} />
        <button type="button" className="sm" id="btnTextLarger" aria-label="Увеличить размер текста" disabled={fontSize >= 32} onMouseDown={keepCaret} onClick={() => resizeText(fontSize + 1)}>A+</button>
        <output id="textEditorSizeValue" htmlFor="textEditorSize">{fontSize} px</output>
      </div>
      <div className="text-align-control" role="group" aria-label="Выравнивание текста">
        {([['left','Слева'],['center','По центру']] as const).map(([value,label]) => <button type="button" key={value} id={value === 'left' ? 'btnTextAlignLeft' : 'btnTextAlignCenter'} className="sm" aria-pressed={alignment === value} onMouseDown={keepCaret} onClick={() => alignText(value)}>{label}</button>)}
      </div>
    </div>
    <p className="hint">Переносы строк сохраняют времена слов, если порядок текста прежний. При разделении самого слова его время делится только между новыми частями. Ctrl+Enter — применить, Ctrl+Z после применения — отменить.</p>
    <div className={'textab' + (view !== 'both' ? ' textab-single' : '')}>
      <div className="th">Строка · время</div><div className="th" hidden={view==='tr'}>Оригинал</div><div className="th" hidden={view==='orig'}>Перевод</div>
      <div className="gut" ref={refs.g}>{Array.from({ length: n }, (_, j) => {
        const m = j < o.length ? map[j] : -2, l = m >= 0 ? S.lines[m] : null;
        return <div key={j} className={m === -1 ? 'new' : ''} title={l ? 'перейти к строке' : m === -1 ? 'новая строка' : ''} onClick={() => { if (l) seekTo(l.t); }}>{j+1} · {l ? mmss(l.t) : m === -1 ? 'новая' : ''}</div>;
      })}</div>
      <textarea id="fullO" aria-label="Оригинал песни" hidden={view==='tr'} ref={refs.o} wrap="off" spellCheck={false} value={f.o} onScroll={e => scroll(e.currentTarget)} onChange={e => edit('o', e.target.value)} />
      <textarea id="fullT" aria-label="Перевод песни" hidden={view==='orig'} ref={refs.t} wrap="off" spellCheck={false} value={f.t} placeholder="перевод — напротив своей строки" onScroll={e => scroll(e.currentTarget)} onChange={e => edit('t', e.target.value)} />
    </div>
  </div>;
}

/** «Текст» tab: the whole song */
export function TextCard() {
  if (!S.lines.length) return <section className="card"><h2>Текст песни</h2><p className="hint">Сначала загрузи текст на вкладке «Трек».</p><Next to="track" label="К выбору трека" /></section>;
  return <section className="card textcard"><h2>Текст песни <small>слова сохраняют свои тайминги при переносах</small></h2><TextTab /></section>;
}
export function AudioCard() {
  return <section className="card">
    <h2>Аудио</h2>
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <label className="btn pri">♪ Выбрать аудиофайл<input id="fileAudioCard" type="file" accept="audio/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) loadAudioFile(f); e.target.value = ''; }} /></label>
      {!S.lines.length && <button className="btn pri" id="btnTranscribeText" disabled={!S.hasAudio || !!S.align || !!S.setup || !!S.transcriptionReview} title="Готовый вокал используется повторно. Если его нет — сначала выделю голос, затем распознаю текст." onClick={() => autoAlign('transcribe')}>{S.align?.plan?.includes('transcribe') ? 'Получаю текст…' : 'Получить текст'}</button>}
      <button className="btn sm" id="btnExtractVocals" disabled={!S.hasAudio || !!S.align || !!S.setup} onClick={() => autoAlign('separate')}>Выделить голос</button>
      <label className="btn sm" title="Вокал из RX/DAW: тот же старт и длительность, без обрезки и изменения темпа">Загрузить вокал из RX / файла<input id="fileVocalsCard" type="file" accept="audio/*" hidden disabled={!S.hasAudio || !!S.align || !!S.setup} onChange={e => { const file = e.target.files?.[0]; if (file) importVocals(file); e.target.value = ''; }} /></label>
      <span className={'hint' + (S.hasAudio ? ' okc' : '')} style={{ margin: 0 }}>{S.hasAudio ? (W.peaks ? '✓ аудио и волна готовы' : '✓ аудио подключено') : 'Или перетащи файл на страницу — по имени файла подберу текст.'}</span>
      {hasVoiceAudio() && <span className="hint okc">✓ Вокал подключён. Выбор «Слушать» у плеера меняет звук.</span>}
    </div>
    {!S.lines.length && !S.align && <p className="hint">Одна кнопка «Получить текст» подготовит голос при необходимости и распознает песню. Затем проверь черновик. «Выделить голос» отдельно нужно, только если нужен сам вокал.</p>}
    {S.align && <AudioProgress location="audio" />}
  </section>;
}
/** big "next step" button at the bottom of a tab */
export function Next({ to, label }: { to: Page; label: string }) {
  return <button className="next" id={'next-' + to} onClick={() => setPage(to)}>{label} →</button>;
}

/** history: every project version kept in this browser (auto every 3 min and before anything replaces it) */
export function HistoryCard() {
  const [list, setList] = useState<RecentProject[] | null>(null), [q, setQ] = useState('');
  const load = () => listRecentProjects().then(setList);
  useEffect(() => { load(); }, []);
  const f = q.trim().toLowerCase(), shown = (list || []).filter(({ latest: s }) => !f || (s.artist + ' ' + s.title).toLowerCase().includes(f));
  return <section className="card">
    <h2>Проекты и история <small>последние версии в этом браузере</small></h2>
    <button id="btnNewProject" onClick={async e => { const b = e.currentTarget; b.disabled = true; try { await newEmptyProject(); await load(); } finally { b.disabled = false; } }}>Новый пустой проект</button>
    <div className="row">
      <input type="text" placeholder="найти по названию…" value={q} onChange={e => setQ(e.target.value)} />
      <button className="sm" id="btnSnapNow" disabled={!S.lines.length} onClick={() => snapshot('вручную').then(load)}>📸 Снимок</button>
      <button className="sm" title="Обновить список" onClick={load}>↻</button>
      <button className="sm" id="btnDataDir" title="Папка с проектом сервера, экспортом и авто-таймингом (нужен локальный сервер: приложение, батник, npm run serve)" onClick={() => openFolder('data')}>📂 Папка</button>
    </div>
    <div className="snaps" id="snaps">{list == null ? <p className="hint">Загружаю…</p> : !shown.length ? <p className="hint">Снимков пока нет — они появятся сами через пару минут работы.</p>
      : shown.slice(0, 40).map(({ key, latest: s, history }) => <Fragment key={key}><div className="item" data-project-key={key}>
        <div><b>{s.title || 'без названия'}</b><small>{`${s.artist || '—'} · ${new Date(s.at).toLocaleString()} · строк ${s.n}, перевод ${s.tr}/${s.n} · ${s.reason}`}</small></div>
        <button className="sm" onClick={() => restoreSnap(s).then(load)}>Вернуть</button>
      </div>{history.length > 1 && <details>
        <summary>Предыдущие версии ({history.length - 1})</summary>
        {history.slice(1).map(old => <div className="item" key={old.id ?? old.at}>
          <div><b>{old.title || 'без названия'}</b><small>{`${new Date(old.at).toLocaleString()} · строк ${old.n}, перевод ${old.tr}/${old.n} · ${old.reason}`}</small></div>
          <button className="sm" onClick={() => restoreSnap(old).then(load)}>Вернуть</button>
        </div>)}
      </details>}</Fragment>)}</div>
  </section>;
}
