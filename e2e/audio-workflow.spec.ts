import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
function wav(){ const b=Buffer.alloc(44+32000);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);return b; }
const original=wav(), key=createHash('sha256').update(original).digest('hex');
const project={v:1,meta:{title:'Separate operations',artist:'Test',lang:'ru',mode:'original',md:[]},lines:[{t:0,end:1,text:'known text',tr:'',sync:null,bg:{text:'known echo',tr:''}}]};

test('recovered lyrics require review, retain translation, support playback and undo',async({page,request})=>{
 const lines=[{t:0,end:1,text:'known text',tr:'перевод',sync:{tr:[{a:0,b:1}]}}];
 await request.put('/api/project?by=page',{data:{...project,lines}});let started=false;
 await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('sylMem','0');});
 await page.route(/\/api\/align(?:\?.*)?$/,route=>{
  if(route.request().method()==='POST'){started=true;return route.fulfill({json:{ok:true,runId:'recovery'}});}
  return route.fulfill({json:{available:true,running:false,runId:started?'recovery':'',audioKey:key,vocals:true,result:started?{...project,lines,alignmentCandidates:[{row:0,line:{...lines[0],sync:{orig:[{a:.1,b:.4,g:1},{a:.5,b:.9,g:1}]}}}]}:null}});
 });
 await page.route('**/api/align/audio?*',route=>route.fulfill({json:{ok:true,audioKey:key,vocals:true}}));
 await page.route('**/api/align/vocals*',route=>route.fulfill({contentType:'audio/wav',body:original}));
 const current=async()=> (await(await request.get('/api/project')).json()).project;
 await page.goto('/');await page.locator('#fileAudio').setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:original});
 await page.locator('#nav-sync').click();await page.locator('#btnEditorCommands').click();await page.locator('#btnAutoAlign').click();
 const dialog=page.locator('#alignmentReview');
 await dialog.getByRole('button',{name:/Проверить спорные/}).click();
 await expect(dialog).toBeVisible();await expect(dialog).toContainText('Строка 1');await expect(dialog).toContainText('known text');
 await expect(dialog.getByRole('button',{name:'Применить',exact:true})).toBeEnabled();
 await page.screenshot({path:test.info().outputPath('alignment-review.png')});
 expect((await current()).lines[0].sync.orig).toBeUndefined();
 await dialog.getByRole('button',{name:'Прослушать строку 1'}).click();
 await dialog.getByRole('button',{name:'Применить',exact:true}).click();await expect(dialog).toBeHidden();
 await expect.poll(async()=> (await current()).lines[0].sync.orig?.[0].a).toBe(.1);
 expect((await current()).lines[0].sync.tr).toEqual(lines[0].sync.tr);
 await page.keyboard.press('Control+z');await expect.poll(async()=> (await current()).lines[0].sync.orig).toBeUndefined();
 await page.locator('#btnAutoAlign').click();await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'Оставить прежние'}).click();await expect(dialog).toBeHidden();
 expect((await current()).lines[0].sync.orig).toBeUndefined();
});

test('words without saved vocals separate the voice first, show it, and never move the panes',async({page,request})=>{
 await request.put('/api/project?by=page',{data:project});const jobs:string[]=[];let hold=true;
 await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('workspaceLayout','studio');localStorage.setItem('sylMem','0');localStorage.setItem('alignConfig',JSON.stringify({version:1,backend:'auto',options:{sep:'roformer',asr:'turbo',aligner:'w2v',locateLines:false,passes:1,detectBack:false}}));});
 await page.route(/\/api\/align(?:\?.*)?$/,route=>{
  if(route.request().method()==='POST'){jobs.push(new URL(route.request().url()).searchParams.get('operation')!);return route.fulfill({json:{ok:true,runId:'run-'+jobs.length}});}
  const step=jobs.at(-1);
  return route.fulfill({json:{available:true,running:!!step&&hold,runId:step?'run-'+jobs.length:'',audioKey:key,vocals:jobs.length>0,stage:step==='separate'?'demucs':'align',done:1,total:4,device:'cuda',plan:step==='separate'?['demucs']:[],
   result:step==='words'&&!hold?{...project,lines:[{...project.lines[0],sync:{orig:[{a:.1,b:.4,g:1},{a:.5,b:.9,g:1}]}}]}:null}});
 });
 await page.route('**/api/align/audio?*',route=>route.fulfill({json:{ok:true,audioKey:key,vocals:false}}));
 await page.route('**/api/align/vocals*',route=>jobs.length?route.fulfill({contentType:'audio/wav',body:original}):route.fulfill({status:404}));
 await page.goto('/');await page.locator('#fileAudio').setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:original});
 await page.locator('#nav-sync').click();await expect(page.locator('#rail-align')).toBeEnabled();
 const panes=()=>page.evaluate(()=>['main > .col','.stage','#dock','#quickRail'].map(q=>{const r=document.querySelector(q)!.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round);}));
 await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
 const before=await panes();
 await page.locator('#rail-align').click();
 const card=page.locator('#alignCard');
 await expect(card.locator('.stg .on')).toContainText(/выделяю голос/i);await expect(card.locator('.stg li')).toContainText([/подключаю/i,/выделяю голос/i,/подгоняю слова/i,/сохраняю/i]);
 expect(await panes()).toEqual(before);
 await card.getByRole('button',{name:'Свернуть ход обработки'}).click();await expect(card.locator('.stg')).toHaveCount(0);await expect(card.getByRole('progressbar')).toBeVisible();
 await card.getByRole('button',{name:'Показать этапы'}).click();
 hold=false;await expect(card).toHaveCount(0);expect(jobs).toEqual(['separate','words']);expect(await panes()).toEqual(before);
 await expect(page.locator('#appToast')).toContainText('Расставлены слова');
 await expect.poll(async()=>(await(await request.get('/api/project')).json()).project.lines[0].sync?.orig?.[0].a).toBe(.1);
});

test('the lyrics model times words on the whole song without separating the voice',async({page,request})=>{
 await request.put('/api/project?by=page',{data:project});const jobs:URLSearchParams[]=[];
 await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('workspaceLayout','studio');localStorage.setItem('sylMem','0');localStorage.setItem('alignConfig',JSON.stringify({version:1,backend:'auto',options:{sep:'roformer',asr:'turbo',aligner:'song',locateLines:false,passes:1,detectBack:false}}));});
 await page.route(/\/api\/align(?:\?.*)?$/,route=>{
  if(route.request().method()==='POST'){jobs.push(new URL(route.request().url()).searchParams);return route.fulfill({json:{ok:true,runId:'mix'}});}
  return route.fulfill({json:{available:true,running:false,runId:jobs.length?'mix':'',audioKey:key,vocals:false,result:jobs.length?{...project,lines:[{...project.lines[0],sync:{orig:[{a:.1,b:.4,g:1},{a:.5,b:.9,g:1}]}}]}:null}});
 });
 await page.route('**/api/align/audio?*',route=>route.fulfill({json:{ok:true,audioKey:key,vocals:false}}));
 await page.goto('/');await page.locator('#fileAudio').setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:original});
 await page.locator('#nav-sync').click();await page.locator('#rail-align').click();
 await expect(page.locator('#appToast')).toContainText('Расставлены слова');
 expect(jobs.map(q=>[q.get('operation'),q.get('voice')])).toEqual([['words','mix']]);
});

test('a failed run says why while the tools panel is closed',async({page,request})=>{
 await request.put('/api/project?by=page',{data:project});
 await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('workspaceLayout','studio');});
 await page.route(/\/api\/align(?:\?.*)?$/,route=>route.fulfill({json:{available:true,running:false,audioKey:key,vocals:false}}));
 await page.route('**/api/align/audio?*',route=>route.fulfill({status:500,json:{error:'диск заполнен'}}));
 await page.goto('/');await page.locator('#fileAudio').setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:original});
 await page.locator('#nav-sync').click();await page.locator('#rail-align').click();
 const toast=page.locator('#appToast');await expect(toast).toContainText('диск заполнен');await expect(toast).toBeInViewport({ratio:1});
 await toast.click();await expect(toast).toHaveCount(0);
});

test('separation without lyrics saves a vocal but never applies returned text',async({page,request})=>{
 const empty={...project,lines:[]};await request.put('/api/project?by=page',{data:empty});let started=false, operation='';
 await page.addInitScript(()=>localStorage.setItem('helpSeen','1'));
 await page.route('**/lrclib.net/api/search?*',route=>route.fulfill({json:[]}));
 await page.route(/\/api\/align(?:\?.*)?$/,route=>{
  if(route.request().method()==='POST'){operation=new URL(route.request().url()).searchParams.get('operation')!;started=true;return route.fulfill({json:{ok:true}});}
  return route.fulfill({json:{available:true,running:false,audioKey:key,vocals:started,result:started?project:null}});
 });
 await page.route('**/api/align/audio?*',route=>route.fulfill({json:{ok:true,audioKey:key,vocals:false}}));
 await page.route('**/api/align/vocals*',route=>started?route.fulfill({contentType:'audio/wav',body:original}):route.fulfill({status:404}));
 await page.goto('/');await page.locator('#fileAudioCard').setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:original});await page.locator('#btnExtractVocals').click();
 await expect(page.locator('#playbackSource option[value=voice]')).toHaveJSProperty('disabled',false);
 await expect(page.locator('#btnExtractVocals')).toBeEnabled();expect(operation).toBe('separate');
 expect((await(await request.get('/api/project')).json()).project.lines).toEqual([]);
});


test('completed alignment is reapplied only after consent, persists new timing and undoes in one step',async({page,request})=>{
 const lines=[{t:0,end:1,text:'known text',tr:'перевод',approved:{orig:true},sync:{orig:[{a:0,b:.5},{a:.5,b:1}],tr:[{a:0,b:1}]}}];
 await request.put('/api/project?by=page',{data:{...project,lines}});
 let started=false,jobs=0,submitted:any;
 await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('sylMem','0');(window as any).confirm=async()=> (window as any).retryAllowed===true;});
 await page.route(/\/api\/align(?:\?.*)?$/,route=>{
  if(route.request().method()==='POST'){jobs++;submitted=route.request().postDataJSON();started=true;return route.fulfill({json:{ok:true,runId:'retry'}});}
  return route.fulfill({json:{available:true,running:false,runId:started?'retry':'',audioKey:key,vocals:true,result:started?{...project,lines:[{...lines[0],sync:{orig:[{a:.1,b:.4,g:1},{a:.6,b:.9,g:1}]}}]}:null}});
 });
 await page.route('**/api/align/audio?*',route=>route.fulfill({json:{ok:true,audioKey:key,vocals:true}}));
 await page.route('**/api/align/vocals*',route=>route.fulfill({contentType:'audio/wav',body:original}));
 await page.goto('/');await page.locator('#fileAudio').setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:original});
 await page.locator('#nav-sync').click();await page.locator('#btnEditorCommands').click();
 await page.locator('#btnAutoAlign').click();expect(jobs).toBe(0);
 const current=async()=> (await(await request.get('/api/project')).json()).project;
 expect((await current()).lines).toEqual(lines);
 await page.evaluate(()=>{(window as any).retryAllowed=true;});await page.locator('#btnAutoAlign').click();
 await expect.poll(()=>jobs).toBe(1);expect(submitted.lines[0].approved).toBeUndefined();expect(submitted.lines[0].sync.orig.every((w:any)=>w.g)).toBe(true);
 await expect.poll(async()=> (await current()).lines[0].sync.orig[0].a).toBe(.1);
 await expect(page.locator('#btnAutoAlign')).toBeEnabled();await expect(page.locator('#dockMsg')).toContainText('Расставлены слова в строках: 1');
 expect((await current()).lines[0].sync.tr).toEqual(lines[0].sync.tr);
 await page.keyboard.press('Control+z');await expect.poll(async()=> (await current()).lines[0].sync.orig).toEqual(lines[0].sync.orig);
 expect((await current()).lines[0].approved.orig).toBe(true);
});

test('zero applied timings are reported after vocal caching, not hidden by a success message',async({page,request})=>{
 await request.put('/api/project?by=page',{data:project});let started=false;
 await page.addInitScript(()=>localStorage.setItem('helpSeen','1'));
 await page.route(/\/api\/align(?:\?.*)?$/,route=>{
  if(route.request().method()==='POST'){started=true;return route.fulfill({json:{ok:true}});}
  return route.fulfill({json:{available:true,running:false,audioKey:key,vocals:true,result:started?project:null}});
 });
 await page.route('**/api/align/audio?*',route=>route.fulfill({json:{ok:true,audioKey:key,vocals:true}}));
 await page.route('**/api/align/vocals*',route=>route.fulfill({contentType:'audio/wav',body:original}));
 await page.goto('/');await page.locator('#fileAudio').setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:original});
 await page.locator('#nav-sync').click();await page.locator('#btnEditorCommands').click();await page.locator('#btnAutoAlign').click();
 await expect.poll(()=>started).toBe(true);await expect(page.locator('#btnAutoAlign')).toBeEnabled();
 await expect(page.locator('#dockMsg')).toContainText('Результат не добавил новых таймингов');
});


test('word-box selection plus unlock aligns only those rows even when global locate mode is saved',async({page,request})=>{
 const lines=[{t:0,end:.5,text:'first half',tr:'',approved:{orig:true},sync:{orig:[{a:0,b:.2},{a:.2,b:.5}]}},{t:.5,end:1,text:'second half',tr:'',approved:{orig:true},sync:{orig:[{a:.5,b:.7},{a:.7,b:1}]}}];
 await request.put('/api/project?by=page',{data:{...project,lines}});let started=false,query='',submitted:any;
 await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('layout','classic');localStorage.setItem('alignModels',JSON.stringify({locateLines:true}));(window as any).confirm=async()=>{throw new Error('Selection must not disable audio lookup or prompt to use rough windows');};});
 await page.route(/\/api\/align(?:\?.*)?$/,route=>{
  if(route.request().method()==='POST'){query=route.request().url();submitted=route.request().postDataJSON();started=true;return route.fulfill({json:{ok:true}});}
  return route.fulfill({json:{available:true,running:false,audioKey:key,vocals:true,result:started?{...project,lines:[{...lines[0],sync:{orig:[{a:.1,b:.3,g:1},{a:.3,b:.4,g:1}]}},{...lines[1],approved:undefined,sync:{orig:[{a:.55,b:.75,g:1},{a:.8,b:.95,g:1}]}}]}:null}});
 });
 await page.route('**/api/align/audio?*',route=>route.fulfill({json:{ok:true,audioKey:key,vocals:true}}));
 await page.route('**/api/align/vocals*',route=>route.fulfill({contentType:'audio/wav',body:original}));
 await page.setViewportSize({width:1600,height:1000});await page.goto('/');await page.locator('#fileAudio').setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:original});
 await page.locator('#nav-sync').click();await page.locator('#ln1 .t').click();
 const chips=page.locator('#syncLines .sl.cur .chip');await chips.nth(0).click();await chips.nth(1).click({modifiers:['Control']});
 await expect(page.locator('#selectionBar')).toContainText('Выбрано слов: 2');await page.locator('#btnUnlockTiming').click();
 await page.locator('#btnEditorCommands').click();await expect(page.locator('#btnAutoAlign')).toHaveText('Расставить слова · строк: 1');
 await page.locator('#btnAutoAlign').click();
 await expect.poll(()=>query).toContain('locateLines=1');expect(submitted.lines).toHaveLength(2);
 expect(submitted.lines[0].approved).toEqual({orig:true,bgo:true});expect(submitted.lines[0].sync).toEqual(lines[0].sync);
 expect(submitted.lines[1].text).toBe('second half');expect(submitted.lines[1].approved?.orig).toBeFalsy();
 const current=async()=> (await(await request.get('/api/project')).json()).project;
 await expect.poll(async()=> (await current()).lines[1].sync.orig[0].a).toBe(.55);
 expect((await current()).lines[0]).toEqual(lines[0]);
 await expect(page.locator('#btnAutoAlign')).toBeEnabled();await expect(page.locator('#dockMsg')).toContainText('только выделенные строки (2)');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('alignModels')!).locateLines)).toBe(true);
 await page.keyboard.press('Control+z');await expect.poll(async()=> (await current()).lines[1].sync.orig[0].a).toBe(.5);
 expect((await current()).lines[0]).toEqual(lines[0]);
});
