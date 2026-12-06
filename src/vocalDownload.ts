import type { AlignOptions } from './core/autoAlign.ts';

export type VocalCacheMode = 'auto' | 'generated';
const flights = new Map<string, Promise<Blob>>();

/** Recover large-response transport failures using bounded, independently retried pieces. */
async function chunkedVocal(url:string):Promise<Blob> {
  const chunks:Blob[]=[], step=4*1024*1024;let offset=0,total=Infinity,version='';
  while(offset<total){
    let piece:Blob|undefined;
    for(let attempt=0;attempt<3;attempt++){
      try{
        const r=await fetch(url+`&offset=${offset}&length=${step}`,{cache:'no-store'});
        if(!r.ok)throw Error(`WAV HTTP ${r.status}`);
        const size=Number(r.headers.get('x-vocal-size')), nextVersion=r.headers.get('x-vocal-version');
        if(!Number.isSafeInteger(size)||size<=0||size>2**31||!nextVersion)throw Error('Сервер не поддерживает загрузку WAV частями');
        if(version&&(version!==nextVersion||total!==size))throw Error('Файл вокала изменился во время загрузки');
        total=size;version=nextVersion;
        const blob=await r.blob();if(blob.size!==Math.min(step,total-offset))throw Error('Неполная часть WAV');
        piece=blob;break;
      }catch(error){if(attempt===2)throw error;}
    }
    chunks.push(piece!);offset+=piece!.size;
  }
  return new Blob(chunks,{type:'audio/wav'});
}

async function connectionHint(): Promise<string> {
  try {
    const response = await fetch('/api/version', { cache: 'no-store' });
    return response.ok
      ? 'Локальный сервер отвечает, но ответ WAV обрывается.'
      : `Проверка локального сервера вернула HTTP ${response.status}.`;
  } catch {
    return 'Локальный сервер сейчас не отвечает.';
  }
}

async function requestVocal(url: string): Promise<Blob> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const reason = body.error ? `${body.error} (HTTP ${response.status})` : `HTTP ${response.status}`;
        // Missing/invalid cache entries cannot be fixed by downloading the same URL again.
        if (response.status < 500) throw Object.assign(new Error(reason), { final: true });
        throw new Error(reason);
      }
      return await response.blob();
    } catch (error) {
      lastError = error;
      if ((error as { final?: boolean })?.final) break;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt === 1 ? 500 : 1500));
    }
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  if ((lastError as { final?: boolean })?.final) {
    throw new Error(`Сервер не отдал вокал: ${reason}. Проверь, что выбранная модель действительно завершила выделение.`);
  }
  const health = await connectionHint();
  if(health.startsWith('Локальный сервер отвечает')) {
    try { return await chunkedVocal(url); } catch(error) {
      throw new Error(`${health} Не удалось подключить готовый вокал частями: ${(error as Error).message}. Кэш сохранён; повторное выделение не требуется.`);
    }
  }
  throw new Error(`Редактор не получил WAV после 3 попыток: ${reason}. ${health} Восстанови связь и повтори подключение вокала; готовый кэш не будет обрабатываться заново.`);
}

/** One shared download per source: restore and an explicit workflow must not fetch/decode duplicate WAVs. */
export function downloadVocal(audioKey: string, sep?: AlignOptions['sep'], cache: VocalCacheMode = 'auto'): Promise<Blob> {
  const query = new URLSearchParams({ audioKey });
  if (sep) query.set('sep', sep);
  if (cache === 'generated') query.set('operation', 'separate');
  const url = '/api/align/vocals?' + query;
  const existing = flights.get(url);
  if (existing) return existing;
  const pending = requestVocal(url);
  flights.set(url, pending);
  const clear = () => { if (flights.get(url) === pending) flights.delete(url); };
  pending.then(clear, clear);
  return pending;
}
