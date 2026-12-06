import { useEffect, useRef, useState } from 'react';
import { S, emit, toast } from '../state.ts';
import { editorText } from '../core/editor.ts';
import { units, plainW } from '../core/words.ts';
import { splitLineAtWord, mergeAdjacentLine } from '../core/lineStructure.ts';
import type { Layer } from '../core/types.ts';
import { snap, afterSyncChange } from '../sync.ts';
import { buildPreview } from '../preview.ts';
import { W } from '../waveform/wave.ts';

const layers:Layer[]=['orig','tr','bgo','bg'];
const labels:Record<Layer,string>={orig:'Оригинал',tr:'Перевод',bgo:'Бэк · оригинал',bg:'Бэк · перевод'};
let draft:{i:number;k?:number;layer:Layer;lines:typeof S.lines;json:string}|null=null;
export function openLineStructure(i:number,word?:{k:number;layer:Layer}) {
  if(S.editDraft||S.full?.dirty)return toast('Примени или отмени текущую правку текста.','err');
  if(!S.lines[i])return;
  draft={i,k:word?.k,layer:word?.layer??S.layer,lines:S.lines,json:JSON.stringify(S.lines)};emit();
}
function close(){draft=null;emit();}
export function LineStructure() {
  const d=draft, box=useRef<HTMLDivElement>(null);
  const [mode,setMode]=useState<'split'|'previous'|'next'>('split');
  const [cuts,setCuts]=useState<Partial<Record<Layer,number>>>({});
  useEffect(()=>{
    if(!d)return;setMode(d.k==null?'next':'split');setCuts({});
    const active=document.activeElement as HTMLElement|null;
    const previous=active&&active!==document.body?active:document.querySelector<HTMLElement>(`#ln${d.i} .t`);
    box.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const key=(e:KeyboardEvent)=>{
      // The preview is read-only until Apply: timing/undo/navigation shortcuts
      // must not mutate the project behind the dialog.
      e.stopImmediatePropagation();
      if((e.ctrlKey||e.metaKey)&&['KeyF','KeyK','KeyS','KeyZ'].includes(e.code)||e.altKey&&/^Digit[1-5]$/.test(e.code))e.preventDefault();
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
      if(e.key==='Tab'){
        const all=[...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled)')||[])];
        if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all.at(-1)?.focus();}
        else if(!e.shiftKey&&document.activeElement===all.at(-1)){e.preventDefault();all[0]?.focus();}
        else if(!box.current?.contains(document.activeElement)){e.preventDefault();all[0]?.focus();}
      }
    };window.addEventListener('keydown',key,true);
    return()=>{
      window.removeEventListener('keydown',key,true);
      if(previous?.isConnected){if(!previous.hasAttribute('tabindex')&&!previous.matches('button,input,select,textarea,a[href]'))previous.tabIndex=-1;previous.focus({preventScroll:true});}
    };
  },[d]);
  if(!d)return null;
  const source=d.lines[d.i];
  const result=mode==='split'?splitLineAtWord(d.lines,d.i,d.k??0,d.layer,cuts):mergeAdjacentLine(d.lines,d.i,mode==='previous'?-1:1,d.layer);
  const apply=()=>{
    if(S.lines!==d.lines||JSON.stringify(S.lines)!==d.json||S.editDraft||S.full?.dirty)return toast('Проект изменился. Открой предпросмотр заново.','err');
    if('error'in result)return;
    snap();S.lines=result.lines;S.sel={i:result.at,k:result.k};S.layer=result.layer;S.picked.clear();S.pickAnchor=-1;W.multi=[];S.full=null;
    close();buildPreview(true);afterSyncChange(true,0,false);toast('Структура строк изменена. Времена слов сохранены. Ctrl+Z — отмена.','ok');
  };
  const preview='error'in result?[]:mode==='split'?result.lines.slice(d.i,d.i+2):[result.lines[result.at]];
  return <div className="modal" id="lineStructure" role="dialog" aria-modal="true" aria-labelledby="lineStructureTitle"><div className="help" ref={box} style={{width:'min(900px,94vw)',maxHeight:'85dvh',overflow:'auto'}}>
    <button className="sm" onClick={close}>Отмена</button><h3 id="lineStructureTitle">Разделить или объединить · строка {d.i+1}</h3>
    <div className="row"><button disabled={d.k==null} aria-pressed={mode==='split'} onClick={()=>setMode('split')}>Разделить перед словом</button><button disabled={d.i===0} aria-pressed={mode==='previous'} onClick={()=>setMode('previous')}>Объединить с предыдущей</button><button disabled={d.i===d.lines.length-1} aria-pressed={mode==='next'} onClick={()=>setMode('next')}>Объединить со следующей</button></div>
    {mode==='split'&&layers.filter(l=>l!==d.layer&&editorText(source,l).trim()).map(layer=>{
      const us=units(editorText(source,layer));const boundaries=[0,...us.flatMap((u,k)=>u.sp?[k+1]:[])];
      return <label key={layer} className="fld">{labels[layer]} — начало второй строки<select aria-label={`Граница: ${labels[layer]}`} value={cuts[layer]??''} onChange={e=>setCuts({...cuts,[layer]:Number(e.target.value)})}><option value="" disabled>Выбери границу…</option>{boundaries.map(k=><option key={k} value={k}>{k===0?'Весь текст во вторую':k===us.length?'Весь текст в первую':'Перед: '+plainW(us.slice(k,k+4).map(u=>u.w+(u.sp?' ':'')).join(''))}</option>)}</select></label>;
    })}
    {'error'in result?<p role="status">{result.error}</p>:<div aria-label="Результат изменения">{preview.map((line,i)=><div className="card" key={i}><b>{mode==='split'?`Строка ${d.i+i+1}`:'Объединённая строка'}</b>{layers.filter(l=>editorText(line,l).trim()).map(l=><p key={l}><small>{labels[l]}: </small>{editorText(line,l)}</p>)}<small>{line.t.toFixed(3)}–{line.end.toFixed(3)} с · {line.agent||'v1'}{line.sec?' · '+line.sec:''}</small></div>)}</div>}
    <p className="hint">Времена и паузы слов сохраняются. Перевод и бэки остаются на своих дорожках.</p>
    <button className="pri" id="btnApplyLineStructure" disabled={'error'in result} onClick={apply}>Применить</button>
  </div></div>;
}
