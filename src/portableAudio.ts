export interface PackedAudio { data:string; type:string; name?:string }
export async function packAudio(blob:Blob):Promise<PackedAudio> {
  if(blob.size>120e6)throw Error('Для упаковки аудио поддерживаются файлы до 120 МБ.');
  const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
  return {data,type:blob.type,name:(blob as File).name};
}
export function unpackAudio(value:unknown):Blob|null {
  if(!value||typeof value!=='object')return null;
  const x=value as PackedAudio;
  if(typeof x.data!=='string'||x.data.length>160e6||!/^[A-Za-z0-9+/]*={0,2}$/.test(x.data))throw Error('Некорректное упакованное аудио');
  const bytes=atob(x.data), buffer=new Uint8Array(bytes.length);
  for(let i=0;i<bytes.length;i++)buffer[i]=bytes.charCodeAt(i);
  return new File([buffer],typeof x.name==='string'?x.name:'project-audio', {type:typeof x.type==='string'?x.type:'audio/mpeg'});
}
