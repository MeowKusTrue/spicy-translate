import { useState } from 'react';
import { S } from '../state.ts';
import { DEVICES, STAGES, alignEta, alignPct, cancelAlign, stageFrac } from '../autoAlign.ts';
import { audioProgressDetail } from '../core/audioProgress.ts';
import '../progress.css';

const mb = (bytes = 0) => (bytes / 1048576).toFixed(bytes > 1e8 ? 0 : 1);
const clock = (ms = 0) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const label = (stage: string) => { const text = STAGES[stage] || stage; return text[0]?.toUpperCase() + text.slice(1); };

/** Floating over the workspace, so starting and stopping a run never moves the panes. */
export function AudioProgress({ location = 'timeline', floating = false }: { location?: 'audio' | 'timeline'; floating?: boolean }) {
  const [small, setSmall] = useState(false);
  const a = S.align;
  if (!a) return null;
  const plan = a.plan?.length ? a.plan : ['demucs', 'karaoke', 'align'];
  const actual = plan.indexOf(a.stage), cur = actual >= 0 ? actual : plan.indexOf(a.phase || ''), fraction = stageFrac(), percent = alignPct();
  const importing = a.stage === 'import', detail = audioProgressDetail(a);
  // Counters stand at zero while the model loads, up to a minute on the first run.
  const waiting = !a.cancelled && (actual < 0 || !(a.done || a.subDone)), eta = waiting || a.bytes ? '' : alignEta();
  const title = a.cancelled ? 'Отменяю обработку…' : importing ? 'Подключаю вокал' : plan.includes('backing') ? 'Поиск новых бэков' : plan.includes('transcribe') ? 'Получаю текст' : plan.includes('align') ? 'Расставляю слова' : 'Выделяю голос';
  const now = a.cancelled ? 'Следующий этап не будет запущен' : (a.stage === 'align' && waiting ? 'Загружаю модель' : label(a.stage)) + (a.device ? ` · ${DEVICES[a.device] || a.device}` : ''), compact = floating && small;
  return <section className={'alcard' + (floating ? ' floating' : '') + (compact ? ' compact' : '')} id={location === 'audio' ? 'audioAlignCard' : 'alignCard'} aria-label="Ход обработки аудио">
    <header>
      <div><b>{title}</b><small role="status" aria-live="polite">{now}</small></div>
      <b className="pct" title="Общий ход по этапам, приблизительно">{percent}%</b>
      {floating && <button type="button" className="alcard-fold" aria-expanded={!small} aria-label={small ? 'Показать этапы' : 'Свернуть ход обработки'} title={small ? 'Показать этапы' : 'Свернуть'} onClick={() => setSmall(!small)}><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d={small ? 'M4 6l4 4 4-4' : 'M4 10l4-4 4 4'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
    </header>
    <div className={'track' + (waiting ? ' waiting' : '')} role="progressbar" aria-label="Общий ход по этапам (приблизительно)" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ transform: `scaleX(${percent / 100})` }} /></div>
    {!compact && <>
      {!importing && <ol className="stg">{plan.map((step, index) => <li key={step} className={index < cur ? 'ok' : index === cur ? 'on' : ''}>
        <i aria-hidden="true">{index < cur && <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}</i>
        <span>{label(step)}</span>
        {index === cur && !waiting && <small>{a.stage === 'align' && a.total ? `${a.done} из ${a.total}` : `${Math.round(fraction * 100)}%`}</small>}
      </li>)}</ol>}
      {a.bytes ? <p className="note">Скачиваю модель: {mb(a.subDone)}{a.subTotal ? ` из ${mb(a.subTotal)}` : ''} МБ. Это нужно только один раз.</p> : null}
      {detail && (a.track || a.pass || a.stage === 'backing') && a.stage !== 'align' && <p className="note">{detail}</p>}
      {(['orig', 'bgo'] as const).filter(track => track !== a.track && a.tracks?.[track]).map(track => <p key={track} className="note">{audioProgressDetail({ stage: 'recover', ...a.tracks![track]!, track })}</p>)}
      <footer>
        <small>{clock(a.elapsed)}{eta && ` · осталось ${eta}`}</small>
        <button type="button" className="sm" id={location === 'audio' ? 'audioAlignCancel' : 'btnAlignCancel'} disabled={importing || !!a.cancelled} title={importing ? 'Проверка загруженного файла: дождись завершения' : 'Остановить весь запуск'} onClick={cancelAlign}>{a.cancelled ? 'Отменяю…' : 'Отменить'}</button>
      </footer>
    </>}
  </section>;
}
