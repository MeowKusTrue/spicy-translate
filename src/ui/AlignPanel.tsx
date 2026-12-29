import { refreshAlignSize } from '../autoAlign.ts';
// «Авто-тайминг» panel: the GPU that was found, which PyTorch build to install, install progress, cancel / remove.
import { S, emit } from '../state.ts';
import { DEVICES, acceptBacking, alignExistingBacking, autoAlign, canAcceptBacking, cancelOrRemoveAlign, closeAlignPanel, closeBackingReview, installAlign, modelOptions, openFolder, setModelOptions } from '../autoAlign.ts';
import { fmtTime, recommendedModels } from '../core/index.ts';
import { pause, playWord } from '../audio.ts';
import { useEffect } from 'react';
import { applyAlignPreset, currentAlignPreset, recommendedAlignOptions, setAlignBackend } from '../autoAlign.ts';
import '../alignPanel.css';

function useDialogFocus(id: string, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const box = document.getElementById(id), previous = document.activeElement as HTMLElement | null;
    box?.querySelector<HTMLElement>('button')?.focus();
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab' || !box) return;
      const all = [...box.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex="0"]')].filter(x => x.getClientRects().length);
      const first = all[0], last = all.at(-1); if (!first) return;
      if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keys, true);
    return () => { document.removeEventListener('keydown', keys, true); previous?.focus({ preventScroll: true }); };
  }, [id, open, close]);
}

const GB = (b: number) => b >= 1e9 ? (b / 1e9).toFixed(2) + ' ГБ' : Math.round(b / 1e6) + ' МБ';
const OPTS: [string, string, string][] = [
  ['auto', 'Авто', 'по найденной видеокарте'],
  ['cuda', 'NVIDIA (CUDA)', '≈3 ГБ, быстро; RTX 50xx тоже'],
  ['xpu', 'Intel Arc (XPU)', '≈2.5 ГБ'],
  ['dml', 'AMD / другая (DirectML)', '≈1 ГБ; голос режется на процессоре'],
  ['cpu', 'Только процессор', '≈1 ГБ, обработка дольше'],
];

export function AlignPanel() {
  useDialogFocus('alignPanel', !!S.alignPanel, closeAlignPanel);
  const p = S.alignPanel; if (!p) return null;
  const st = p.st, gpu = p.gpu, busy = !!st?.running, locked = !!S.align || busy;
  const backend = p.pick === 'auto' ? gpu?.backend || '' : p.pick;
  const rec = recommendedModels(backend, S.meta.lang), preset = currentAlignPreset();
  const presets = [
    ['balanced', 'alignBalanced', 'Сбалансированный', 'Turbo · обычная обработка'],
    ['maximum', 'alignMaximum', 'Максимальное качество', 'Полная large-v3 · 3 прохода'],
    ['cpu', 'alignLightPreset', 'Без мощной видеокарты', 'HTDemucs + Turbo · для процессора'],
  ] as const;
  return <div className="modal" id="alignPanel" role="dialog" aria-modal="true" aria-labelledby="alignPanelTitle" aria-describedby="alignPanelIntro" onMouseDown={e => { if ((e.target as Element).id === 'alignPanel' && !busy) closeAlignPanel(); }}>
    <div className="help apanel">
      <header className="align-panel-header">
        <div><h3 id="alignPanelTitle">Авто-тайминг</h3><p id="alignPanelIntro">Настрой модели следующего запуска. Результат — черновик для проверки на слух.</p></div>
        <button className="sm ic close" title="Закрыть (установка продолжится)" aria-label="Закрыть настройки авто-тайминга" onClick={closeAlignPanel}>✕</button>
      </header>
      <div className="align-panel-body">
        <section className="align-panel-main" aria-label="Настройки следующего запуска">
          <fieldset disabled={locked}>
            <legend>Набор моделей</legend>
            <div className="align-presets" role="group" aria-label="Набор моделей">
              {presets.map(([id, buttonId, title, description]) => <button key={id} id={buttonId} type="button" className={preset === id ? 'on' : ''} aria-pressed={preset === id} onClick={() => applyAlignPreset(id)}><b>{title}</b><small>{description}</small></button>)}
            </div>
            <p className="hint align-preset-note" id="alignPresetStatus" role="status">{preset === 'maximum' ? 'Тяжёлый профиль: больше памяти и времени; улучшение не гарантировано. На 10 ГБ следи за свободной памятью.' : preset ? 'Набор выбран. Любое ручное изменение сразу сохраняется.' : 'Свои настройки — выбранные параметры сохраняются автоматически.'}</p>
            <div className="align-run-options">
              <label className="row align-locate"><input id="alignLocateLines" type="checkbox" checked={modelOptions.locateLines} onChange={e => setModelOptions({ locateLines: e.target.checked })} />Сначала найти строки по аудио</label>
              <label className="fld">Проходы распознавания<select id="alignPasses" aria-describedby="alignPassesHint" value={modelOptions.passes} onChange={e => setModelOptions({ passes: Number(e.target.value) as 1 | 2 | 3 })}><option value={1}>1 — обычная обработка</option><option value={2}>2 — сравнить и усреднить</option><option value={3}>3 — сравнить и усреднить</option></select></label>
            </div>
            <p className="hint" id="alignPassesHint">{modelOptions.locateLines ? 'Каждый проход заново ищет строки по аудио и уточняет слова.' : 'Слова уточняются внутри текущих времён строк, без повторного поиска строк.'} Проходы используют разный аудиоконтекст. Совпавшие времена усредняются; спорные и ручные тайминги сохраняются.</p>
            <details className="align-advanced" id="alignAdvanced"><summary>Настроить модели вручную</summary>
              <div className="align-model-fields">
                <label className="fld">Выделение вокала<select id="alignSeparator" aria-describedby="alignSepHint" value={modelOptions.sep} onChange={e => setModelOptions({ sep: e.target.value as typeof modelOptions.sep })}><option value="htdemucs">HTDemucs</option><option value="roformer">MelBand-RoFormer</option><option value="kim-vocal-2">MDX-Net Kim Vocal 2</option></select></label>
                <label className="fld">Распознавание текста<select id="alignAsr" aria-describedby="alignAsrHint" value={modelOptions.asr} onChange={e => setModelOptions({ asr: e.target.value as typeof modelOptions.asr })}><option value="turbo">Whisper large-v3-turbo</option><option value="large-v3">Whisper large-v3</option></select></label>
                <label className="fld">Тайминги известного текста<select id="alignModel" aria-describedby="alignTimingHint" value={modelOptions.aligner} onChange={e => setModelOptions({ aligner: e.target.value as typeof modelOptions.aligner })}><option value="w2v">wav2vec2 — русский / английский</option><option value="mms">MMS-FA — многоязычный</option><option value="song">w2v-BERT Lyrics — обучена на песнях</option><option value="giga">GigaAM v4 — русский / английский, процессор</option></select></label>
              </div>
              <details className="align-model-help"><summary>Как выбрать модели</summary>
                <p className="hint" id="alignSepHint">{modelOptions.sep === 'kim-vocal-2' ? 'Kim Vocal 2: около 64 МБ при первом запуске; для бэков используется UVR MDX-Net Karaoke 2.' : modelOptions.sep === 'roformer' ? 'MelBand-RoFormer: сравни с HTDemucs, если инструменты мешают слышать слова. На процессоре может быть медленно.' : 'HTDemucs: стартовый вариант для процессора, AMD или Intel.'}</p>
                <p className="hint" id="alignAsrHint">{modelOptions.asr === 'turbo' ? 'Turbo быстрее. Полную large-v3 попробуй при пропусках слов.' : 'Полная large-v3 требует больше памяти; при нехватке памяти верни Turbo.'} Используется отдельным поиском новых бэков и получением текста. Для готового текста — если включён поиск строк или дополнительные проверки.</p>
                <p className="hint" id="alignTimingHint">wav2vec2 — старт для русского и английского; MMS-FA — другие языки или сравнение на той же фразе; w2v-BERT Lyrics — обучена на песнях, в наших замерах точнее всех, расставляет и бэки; при первом запуске скачает 2,3 ГБ, без видеокарты медленная; GigaAM — без видеокарты, в среднем чуть грубее. Эти модели расставляют известные слова.</p>
              </details>
            </details>
            <details className="align-workflow-help"><summary>Как работают проходы и защита разметки</summary><p className="hint">2–3 прохода включают поиск готовых строк по всей песне. Затем слова уточняются по каждому найденному варианту. Усредняются только близкие границы при согласии большинства проходов: разные повторы не смешиваются. Бэки проверяются по собственному тексту. Ручные и готовые тайминги защищены. Поиск новых бэк-фраз — отдельная операция с проверкой перед добавлением.</p></details>
            <div className="align-backing-actions">
              <button id="btnAlignExistingBacking" disabled={!S.audioBlob || !S.lines.some(l => l.bg?.text.trim())} onClick={() => { closeAlignPanel(); void alignExistingBacking(); }}>Уточнить тайминги введённых бэков</button>
              <button id="btnDetectBacking" disabled={!S.audioBlob || !S.lines.length} onClick={() => { closeAlignPanel(); void autoAlign('backing'); }}>Найти новые бэки по аудио</button>
            </div>
            <p className="hint">Уточнение не добавляет текст. Новые фразы появляются только после отдельного поиска и твоего выбора.</p>
          </fieldset>
          <div className="aprog" id="alignRecommendation"><b>Стартовый набор для оборудования</b><p>{backend ? `${rec.sep === 'roformer' ? 'MelBand-RoFormer' : 'HTDemucs'} + Whisper Turbo + ${rec.aligner === 'song' ? 'w2v-BERT Lyrics' : rec.aligner === 'w2v' ? 'wav2vec2' : 'MMS-FA'}.` : 'Определяю оборудование…'} Качество проверь на слух.</p><button className="sm" id="btnAlignRecommended" disabled={locked || !backend} onClick={() => setModelOptions(recommendedAlignOptions(backend, S.meta.lang))}>Выбрать стартовый набор</button></div>
        </section>
        <aside className="align-panel-status" aria-label="Среда и установка">
          <h4>Среда и оборудование</h4>
          {p.err && <div className="aprog" role="alert"><small className="aerr">{p.err}</small></div>}
          <div className="arow"><b>Видеокарта</b><span>{gpu ? <>{gpu.names.join(', ') || 'Не найдена'}<small>{gpu.why}</small></> : 'определяю…'}</span></div>
          {gpu?.memoryTotal != null && <p className="hint" id="alignMemory">Память NVIDIA: {(gpu.memoryTotal / 1024).toFixed(1)} ГБ всего, {((gpu.memoryFree || 0) / 1024).toFixed(1)} ГБ свободно. Свободная память меняется.</p>}
          <div className="arow" id="alignInstalledBackend"><b>Установлено</b><span>{!st ? 'проверяю…' : st.external ? 'Окружение разработчика' : st.installed ? <>{DEVICES[st.backend] || st.backend || '—'}{st.bytes ? ` · ${GB(st.bytes)}` : ''}</> : busy ? 'установка…' : 'Не установлено'}</span></div>
          {!st?.external && <details className="align-hardware" onToggle={e => { if (e.currentTarget.open) refreshAlignSize(); }}><summary>Оборудование и переустановка</summary>
            <fieldset disabled={locked}><legend>Для установки</legend><div className="aopts">{OPTS.map(([v, title, hint]) => <label key={v} className={p.pick === v ? 'on' : ''}>
              <input type="radio" name="abk" value={v} checked={p.pick === v} onChange={() => setAlignBackend(v)} /><span><b>{title}{v === 'auto' && gpu ? ` → ${DEVICES[gpu.backend] || gpu.backend}` : ''}</b><small>{hint}</small></span>
            </label>)}</div></fieldset>
          </details>}
          <p className="hint" id="alignInstallTarget">Для установки: {p.pick === 'auto' ? 'автоматически' : DEVICES[p.pick] || p.pick}. Выбор сохраняется; установленная среда изменится только после установки или переустановки.</p>
          {st?.external && <details><summary>Где находится окружение</summary><p className="hint">Используется experiments/auto-align/.venv. Окружение разработчика управляется отдельно.</p></details>}
          {busy || st?.error ? <div className="aprog" role="status"><div className="abar"><i style={{width:(st?.pct || 0)+'%'}} /></div><div className="astep"><b>{st?.step || 'старт'}</b><span>{st?.pct || 0}%</span></div>{st?.file && <small className="afile">{st.file}{st.size ? ` — ${GB(st.got)} из ${GB(st.size)}` : ''}</small>}{st?.error ? <small className="aerr">{st.error}</small> : st?.last && <small className="alog">{st.last}</small>}</div> : null}
          <details className="align-install-help"><summary>Место и загрузки</summary><p className="hint">Свой Python, PyTorch и модели устанавливаются в папку приложения. Система не меняется. Модели могут скачать ещё около 1.5 ГБ при первом запуске. Установка продолжается после закрытия окна.</p></details>
        </aside>
      </div>
      <footer className="align-panel-footer">
        <small id="alignSavedHint">Настройки сохраняются автоматически на этом устройстве.</small>
        <div className="align-panel-footer-actions">
          {!st?.external && (busy ? <button className="danger" id="btnAlignCancel" onClick={cancelOrRemoveAlign}>Отменить установку</button> : st?.installed ? <><button id="btnAlignReinstall" title="Удалит текущий Python и поставит под выбранную видеокарту" disabled={!!S.align} onClick={() => installAlign(true)}>Переустановить под выбранное</button><button className="danger" id="btnAlignRemove" disabled={!!S.align} onClick={cancelOrRemoveAlign}>Удалить{st.bytes ? ` (${GB(st.bytes)})` : ''}</button></> : <button className="pri" id="btnAlignInstall" disabled={!!S.align || !st} onClick={() => installAlign(false)}>Установить</button>)}
          <button className="sm" onClick={() => openFolder('python')}>Открыть папку</button>
          <button className="pri sm" id="btnAlignDone" onClick={closeAlignPanel}>Готово</button>
        </div>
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
