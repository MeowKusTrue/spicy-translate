// «Авто-тайминг» panel: the GPU that was found, which PyTorch build to install, install progress, cancel / remove.
import { S, emit } from '../state.ts';
import { DEVICES, acceptBacking, alignExistingBacking, autoAlign, canAcceptBacking, cancelOrRemoveAlign, closeAlignPanel, closeBackingReview, installAlign, modelOptions, openFolder, setModelOptions } from '../autoAlign.ts';
import { fmtTime, recommendedModels, type AlignOptions } from '../core/index.ts';
import { alignPresetOptions } from '../core/alignOptions.ts';
import { pause, playWord } from '../audio.ts';
import { useEffect, useState } from 'react';
import { alignRunBackend, applyAlignPreset, currentAlignPreset, refreshAlignSize, selectedAlignLines, setAlignBackend } from '../autoAlign.ts';
import { useDialogFocus } from './dialogFocus.ts';
import '../alignPanel.css';

const GB = (b: number) => b >= 1e9 ? (b / 1e9).toFixed(2) + ' ГБ' : Math.round(b / 1e6) + ' МБ';
const OPTS: [string, string, string][] = [
  ['auto', 'Авто', 'по найденной видеокарте'],
  ['cuda', 'NVIDIA (CUDA)', 'около 3 ГБ, самая быстрая; RTX 50xx тоже'],
  ['xpu', 'Intel Arc (XPU)', 'около 2,5 ГБ'],
  ['dml', 'AMD или другая (DirectML)', 'около 1 ГБ; голос выделяет процессор'],
  ['cpu', 'Только процессор', 'около 1 ГБ, обработка дольше'],
];
type Key = 'sep' | 'asr' | 'aligner';
type Model = { value: string; name: string; short: string; facts: string; text: string };
/** Accuracy: share of lead word starts within 100 ms on our four songs (experiments/auto-align/README.md). */
const GROUPS: { key: Key; id: string; title: string; text: string; models: Model[] }[] = [
  { key: 'sep', id: 'alignSeparator', title: 'Голос', text: 'Отделяет вокал от музыки', models: [
    { value: 'roformer', name: 'MelBand-RoFormer', short: 'RoFormer', facts: 'около 5 ГБ видеопамяти', text: 'Чище убирает инструменты. На процессоре медленно.' },
    { value: 'htdemucs', name: 'HTDemucs', short: 'HTDemucs', facts: '80 МБ', text: 'Лёгкая. Подходит для процессора, AMD и Intel.' },
    { value: 'kim-vocal-2', name: 'MDX-Net Kim Vocal 2', short: 'Kim Vocal 2', facts: '64 МБ', text: 'Запасной вариант, если две другие путают голос с музыкой.' },
  ] },
  { key: 'asr', id: 'alignAsr', title: 'Текст', text: 'Слышит слова: нужен для получения текста, поиска строк и новых бэков', models: [
    { value: 'turbo', name: 'Whisper large-v3-turbo', short: 'Whisper Turbo', facts: '1,6 ГБ', text: 'Быстрая. Хватает для большинства песен.' },
    { value: 'large-v3', name: 'Whisper large-v3', short: 'Whisper large-v3', facts: 'нужно больше видеопамяти', text: 'Попробуй, если Turbo пропускает слова. Не хватает памяти — верни Turbo.' },
  ] },
  { key: 'aligner', id: 'alignModel', title: 'Тайминг', text: 'Ставит известные слова на своё время', models: [
    { value: 'song', name: 'w2v-BERT Lyrics', short: 'w2v-BERT Lyrics', facts: '2,3 ГБ · 83 % слов точнее 100 мс', text: 'Обучена на песнях, в наших замерах лучшая. Голос нужен только для поиска строк. Без видеокарты медленная.' },
    { value: 'w2v', name: 'wav2vec2', short: 'wav2vec2', facts: '1,3 ГБ · 75 % слов точнее 100 мс', text: 'Русский и английский. Работает и без мощной видеокарты.' },
    { value: 'mms', name: 'MMS-FA', short: 'MMS-FA', facts: 'много языков · 69 % слов точнее 100 мс', text: 'Для песен не на русском и не на английском.' },
    { value: 'giga', name: 'GigaAM v4', short: 'GigaAM', facts: 'русский и английский', text: 'Считает на процессоре, чуть грубее wav2vec2.' },
  ] },
];
const chain = (o: Pick<AlignOptions, Key>) => GROUPS.map(g => g.models.find(m => m.value === o[g.key])!.short);
const TABS = [['run', 'Запуск'], ['models', 'Модели'], ['setup', 'Установка']] as const;
type Tab = typeof TABS[number][0];

export const AlignPanel = () => S.alignPanel ? <AlignWindow p={S.alignPanel} /> : null;
function AlignWindow({ p }: { p: NonNullable<typeof S.alignPanel> }) {
  useDialogFocus('alignPanel', true, closeAlignPanel);
  const [picked, setTab] = useState<Tab | null>(null);
  const st = p.st, gpu = p.gpu, busy = !!st?.running, locked = !!S.align || busy, ready = !!st && (st.installed || st.external);
  const tab = picked ?? (st && !ready ? 'setup' : 'run'), backend = alignRunBackend();
  const rec = recommendedModels(backend, S.meta.lang), preset = currentAlignPreset(backend), lines = selectedAlignLines()?.length;
  useEffect(() => { if (tab === 'setup' && st?.installed && st.bytes == null) refreshAlignSize(); }, [tab, st?.installed, st?.bytes]);
  const run = (work: () => unknown) => { closeAlignPanel(); void work(); };
  const light = JSON.stringify(alignPresetOptions('cpu', S.meta.lang)) !== JSON.stringify(alignPresetOptions('balanced', S.meta.lang, backend));
  const presets = ([
    ['cpu', 'alignLightPreset', 'Быстро', 'Лёгкие модели, меньше памяти'],
    ['balanced', 'alignBalanced', 'Рекомендуем', backend ? 'Подобрано под твоё железо' : 'Определяю оборудование…'],
    ['maximum', 'alignMaximum', 'Максимум', 'Три прохода и полный Whisper: дольше, нужно больше памяти'],
  ] as const).filter(([id]) => id !== 'cpu' || light);
  const device = st?.external ? 'Окружение разработчика' : st?.installed ? DEVICES[st.backend] || st.backend : '';
  return <div className="modal" id="alignPanel" role="dialog" aria-modal="true" aria-labelledby="alignPanelTitle" onMouseDown={e => { if ((e.target as Element).id === 'alignPanel' && !busy) closeAlignPanel(); }}>
    <div className="help apanel">
      <header className="align-panel-header">
        <h3 id="alignPanelTitle">Авто-тайминг</h3>
        <div className="align-tabs" role="tablist" aria-label="Разделы авто-тайминга">{TABS.map(([id, title]) => <button key={id} type="button" role="tab" id={'alignTab-' + id} aria-selected={tab === id} aria-controls="alignTabBody" onClick={() => setTab(id)}>{title}</button>)}</div>
        <small className={'align-ready' + (ready ? ' ok' : '')} id="alignInstalledBackend">{!st ? 'Проверяю…' : ready ? `Готово: ${device}` : busy ? 'Устанавливается…' : 'Не установлен'}</small>
        <button className="sm ic close" title="Закрыть (установка продолжится)" aria-label="Закрыть настройки авто-тайминга" onClick={closeAlignPanel}>✕</button>
      </header>
      {p.err && <p className="align-alert aerr" role="alert">{p.err}</p>}
      <div className="align-panel-body" id="alignTabBody" role="tabpanel" aria-labelledby={'alignTab-' + tab} key={tab}>
        {tab === 'run' && <fieldset disabled={locked}>
          <h4>Качество</h4>
          <div className="align-presets" role="group" aria-label="Набор моделей">
            {presets.map(([id, buttonId, title, text]) => <button key={id} id={buttonId} type="button" disabled={id === 'balanced' && !backend} aria-pressed={preset === id} onClick={() => applyAlignPreset(id, backend)}><b>{title}</b><span>{text}</span><small>{chain(alignPresetOptions(id, S.meta.lang, backend)).join(' · ')}</small></button>)}
          </div>
          <div className="align-chain" id="alignPresetStatus" role="status"><span>{preset ? 'Выбрано' : 'Свой набор'}</span>{GROUPS.map((g, i) => <button key={g.key} type="button" title={g.text + '. Нажми, чтобы сменить'} onClick={() => setTab('models')}><small>{g.title}</small>{chain(modelOptions)[i]}</button>)}</div>
          <label className="align-option"><span><b>Сначала найти строки по аудио</b><small>Включи, если время строк неверное или его нет. Если строки уже на местах, не нужно.</small></span><input id="alignLocateLines" type="checkbox" checked={modelOptions.locateLines} onChange={e => setModelOptions({ locateLines: e.target.checked })} /></label>
          <div className="align-option"><span><b>Проходы</b><small id="alignPassesHint">{modelOptions.passes === 1 ? 'Один проход: быстрее всего.' : `Слова считаются ${modelOptions.passes} раза, близкие результаты усредняются, спорные остаются для проверки.`}</small></span>
            <span className="tseg" id="alignPasses" role="group" aria-label="Проходы">{([1, 2, 3] as const).map(n => <button key={n} type="button" aria-pressed={modelOptions.passes === n} onClick={() => setModelOptions({ passes: n })}>{n}</button>)}</span></div>
          <h4>Отдельные действия</h4>
          <div className="align-actions">
            <button type="button" id="btnAlignSeparate" disabled={!S.hasAudio} onClick={() => run(() => autoAlign('separate'))}><b>Выделить голос</b><small>Текст и тайминги не меняются</small></button>
            <button type="button" id="btnAlignExistingBacking" disabled={!S.audioBlob || !S.lines.some(l => l.bg?.text.trim())} onClick={() => run(alignExistingBacking)}><b>Уточнить тайминги бэков</b><small>Только те бэки, что уже введены</small></button>
            <button type="button" id="btnDetectBacking" disabled={!S.audioBlob || !S.lines.length} onClick={() => run(() => autoAlign('backing'))}><b>Найти новые бэки</b><small>Покажет список, добавишь нужные</small></button>
          </div>
          <p className="hint">Ручные и утверждённые тайминги защищены. Результат — черновик, проверь его на слух.</p>
        </fieldset>}
        {tab === 'models' && GROUPS.map(g => <fieldset key={g.key} id={g.id} disabled={locked}>
          <legend>{g.title}<small>{g.text}</small></legend>
          <div className="align-models">{g.models.map(m => <label key={m.value}>
            <input type="radio" name={g.id} value={m.value} checked={modelOptions[g.key] === m.value} onChange={() => setModelOptions({ [g.key]: m.value })} />
            <span><b>{m.name}{backend && rec[g.key] === m.value ? <em>рекомендуем</em> : null}</b><small>{m.facts}</small><span>{m.text}</span></span>
          </label>)}</div>
        </fieldset>)}
        {tab === 'setup' && <>
          {busy || st?.error ? <div className="aprog" role="status"><div className="abar"><i style={{ width: (st?.pct || 0) + '%' }} /></div><div className="astep"><b>{st?.step || 'старт'}</b><span>{st?.pct || 0}%</span></div>{st?.file && <small className="afile">{st.file}{st.size ? ` — ${GB(st.got)} из ${GB(st.size)}` : ''}</small>}{st?.error ? <small className="aerr">{st.error}</small> : st?.last && <small className="alog">{st.last}</small>}</div> : null}
          <dl className="align-facts">
            <div><dt>Видеокарта</dt><dd>{gpu ? gpu.names.join(', ') || 'Не найдена' : 'Определяю…'}{gpu && <small>{gpu.why}</small>}</dd></div>
            {gpu?.memoryTotal != null && <div id="alignMemory"><dt>Видеопамять</dt><dd>{((gpu.memoryFree || 0) / 1024).toFixed(1)} ГБ свободно из {(gpu.memoryTotal / 1024).toFixed(1)}</dd></div>}
            <div><dt>Установлено</dt><dd>{!st ? 'Проверяю…' : st.external ? <>Окружение разработчика<small>experiments/auto-align/.venv, управляется отдельно</small></> : st.installed ? device + (st.bytes ? `, ${GB(st.bytes)}` : '') : 'Нет'}</dd></div>
          </dl>
          {!st?.external && <fieldset disabled={locked}><legend>Под что устанавливать<small>Установленное не изменится, пока не нажмёшь «{st?.installed ? 'Переустановить' : 'Установить'}»</small></legend>
            <div className="align-models">{OPTS.map(([v, title, hint]) => <label key={v}>
              <input type="radio" name="abk" value={v} checked={p.pick === v} onChange={() => setAlignBackend(v)} />
              <span><b>{title}</b><small>{v === 'auto' && gpu ? `сейчас: ${DEVICES[gpu.backend] || gpu.backend}` : hint}</small></span>
            </label>)}</div></fieldset>}
          <div className="align-setup-actions">
            {!st?.external && st?.installed && !busy && <><button type="button" id="btnAlignReinstall" title="Удалит текущий Python и поставит под выбранное" disabled={!!S.align} onClick={() => installAlign(true)}>Переустановить</button><button type="button" className="danger" id="btnAlignRemove" disabled={!!S.align} onClick={cancelOrRemoveAlign}>Удалить{st.bytes ? ` (${GB(st.bytes)})` : ''}</button></>}
            <button type="button" onClick={() => openFolder('python')}>Открыть папку</button>
          </div>
          <p className="hint">Python и PyTorch ставятся в папку приложения, система не меняется. Модели скачиваются при первом запуске: размеры указаны во вкладке «Модели». Установка идёт и после закрытия окна.</p>
        </>}
      </div>
      <footer className="align-panel-footer">
        <small id="alignSavedHint">Выбор сохраняется сам</small>
        <button id="btnAlignDone" onClick={closeAlignPanel}>Готово</button>
        {busy ? <button className="danger" id="btnAlignCancel" onClick={cancelOrRemoveAlign}>Отменить установку</button>
          : st && !ready ? <button className="pri" id="btnAlignInstall" disabled={!!S.align} onClick={() => { setTab('setup'); void installAlign(false); }}>Установить</button>
          : <button className="pri" id="btnAlignRun" disabled={locked || !ready || !S.hasAudio || !S.lines.length} title={S.hasAudio ? undefined : 'Сначала загрузи аудио'} onClick={() => run(() => autoAlign('words'))}>{lines ? `Расставить слова · строк: ${lines}` : 'Расставить слова'}</button>}
      </footer>
    </div>
  </div>;
}

export function BackingReview() {
  useDialogFocus('backingReview', !!S.backingReview, closeBackingReview);
  const r = S.backingReview; if (!r) return null;
  const applicable = canAcceptBacking();
  return <div className="modal" id="backingReview" role="dialog" aria-modal="true" aria-labelledby="backingTitle"><div className="help apanel">
    <h3 id="backingTitle">Найденные бэки — проверь на слух</h3>
    <p>Ничего из этого списка ещё не добавлено. Модель может ошибаться в словах. Выбери нужные фразы: они появятся отдельными бэк-строками в конце списка. Существующий текст, порядок и бэки сохранятся; Ctrl+Z отменит добавление.</p>
    {r.candidates.map((c, i) => <div className="row" key={i}><label className="row"><input type="checkbox" checked={r.picked.has(i)} onChange={e => { if (e.target.checked) r.picked.add(i); else r.picked.delete(i); emit(); }} /><span><small>{fmtTime(c.t)}–{fmtTime(c.end)}</small> {c.bg?.text}</span></label><button className="sm" onClick={() => playWord({ a: c.t, b: c.end })}>Слушать</button></div>)}
    {!applicable && <p role="alert">Трек или разметка изменились. Эти предложения нельзя добавить.</p>}
    <div className="row"><button className="sm" onClick={pause}>Стоп</button><button className="pri" id="btnBackingApply" disabled={!r.picked.size || !applicable} onClick={() => void acceptBacking()}>Добавить выбранные ({r.picked.size})</button><button id="btnBackingCancel" onClick={closeBackingReview}>Закрыть без добавления</button></div>
  </div></div>;
}
