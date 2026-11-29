import { useEffect, useRef, useState } from 'react';
import { S, emit, toast } from '../state.ts';
import { swapVocalTracks, joinBoundaryWord, type TransferResult } from '../core/trackTransfer.ts';
import { linkBacking } from '../core/backing.ts';
import { plainW } from '../core/words.ts';
import type { Layer } from '../core/types.ts';
import { snap, afterSyncChange } from '../sync.ts';
import { buildPreview } from '../preview.ts';
import { W } from '../waveform/wave.ts';

let draft: {i:number;k:number;layer:Layer;lines:typeof S.lines;json:string}|null=null;
export function openTrackTransfer(i=S.sel?.i,k=S.sel?.k??0,layer=S.layer) {
  if (i == null || !S.lines[i] || S.editDraft) return;
  draft={i,k,layer,lines:S.lines,json:JSON.stringify(S.lines)};emit();
}
function close(){draft=null;emit();}
export function TrackTransfer() {
  const d=draft, ref=useRef<HTMLDivElement>(null), [target,setTarget]=useState('');
  useEffect(()=>{
    if(!d)return;
    setTarget(''); const previous=document.activeElement as HTMLElement|null;
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
      if(e.key==='Tab'){
        const controls=[...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled)')||[])];
        const first=controls[0],last=controls.at(-1);
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',key,true);
    return()=>{document.removeEventListener('keydown',key,true);previous?.isConnected&&previous.focus();};
  },[d]);
  if(!d)return null;
  const line=S.lines[d.i], hasMain=!!(line?.text.trim()||line?.tr.trim()), hasBack=!!(line?.bg?.text.trim()||line?.bg?.tr.trim());
  const apply=(operation:()=>TransferResult,layer:Layer=d.layer)=>{
    if(S.lines!==d.lines||JSON.stringify(S.lines)!==d.json||S.editDraft)return toast('Проект изменился. Открой перенос заново.','err');
    const result=operation(); if('error'in result)return toast(result.error,'err');
    snap();S.lines=result.lines;S.sel={i:result.at,k:0};S.layer=layer;S.picked.clear();W.multi=[];
    close();buildPreview(true);afterSyncChange(true,0,false);toast('Перенесено с сохранением таймингов. Ctrl+Z — отмена.','ok');
  };
  return <div className="modal" id="trackTransfer" role="dialog" aria-modal="true" aria-labelledby="trackTransferTitle"><div className="help" ref={ref} style={{width:'min(720px,94vw)',maxHeight:'85dvh',overflow:'auto'}}>
    <button className="sm" onClick={close}>Закрыть</button><h3 id="trackTransferTitle">Перенос · строка {d.i+1}</h3>
    <p>{plainW(line.text||line.bg?.text||line.tr||'')}</p>
    <p>Времена слов и слогов сохраняются. Ctrl+Z отменяет перенос.</p>
    <button id="btnSwapVocalTracks" onClick={()=>apply(()=>swapVocalTracks(S.lines,d.i),hasMain?(d.layer==='tr'||d.layer==='bg'?'bg':'bgo'):(d.layer==='tr'||d.layer==='bg'?'tr':'orig'))}>
      {hasMain&&hasBack?'Поменять основу и бэк местами':hasMain?'Сделать строку бэком':'Сделать бэк основной строкой'}</button>
    <h4>Передать бэк другой строке</h4>
    <label>Куда перенести<select aria-label="Строка для бэка" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Выбери строку…</option>{S.lines.map((l,i)=>i!==d.i&&l.text.trim()?<option key={i} value={i}>{i+1}. {plainW(l.text).slice(0,90)}</option>:null)}</select></label>
    <button id="btnTransferBacking" disabled={!hasBack||target===''} onClick={()=>apply(()=>linkBacking(S.lines,d.i,+target),d.layer==='tr'||d.layer==='bg'?'bg':'bgo')}>Передать бэк</button>
    <h4>Присоединить выбранное слово со всеми слогами</h4>
    <p className="hint">Первое слово — к предыдущей строке, последнее — к следующей. Остальной текст сохраняет порядок.</p>
    <div className="row"><button disabled={d.i===0} onClick={()=>apply(()=>joinBoundaryWord(S.lines,d.i,d.k,d.layer,-1))}>К предыдущей строке</button>
    <button disabled={d.i===S.lines.length-1} onClick={()=>apply(()=>joinBoundaryWord(S.lines,d.i,d.k,d.layer,1))}>К следующей строке</button></div>
  </div></div>;
}
