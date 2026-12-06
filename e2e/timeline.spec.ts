import { expect, test } from '@playwright/test';
const fixture={v:1,meta:{title:'Zoom regression',artist:'Test',lang:'ru',mode:'original',md:[]},lines:Array.from({length:120},(_,i)=>({t:1+i*3,end:4+i*3,text:'тихое море',tr:'',...(i===0?{sec:'Припев'}:{}),sync:{orig:[{a:1+i*3,b:2+i*3},{a:2+i*3,b:4+i*3}]}}))};
test.beforeEach(async({page,request})=>{await request.put('/api/project?by=page',{data:fixture});await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('dockH','420')});await page.setViewportSize({width:1600,height:1000});await page.goto('/');await page.locator('#nav-sync').click();});
test('paused Ctrl+wheel paints promptly, coalesces a burst and preserves timing',async({page,request})=>{
 const wave=page.locator('#wave');const before=await wave.evaluate((e:HTMLCanvasElement)=>e.toDataURL());const scale=await page.locator('#timelineScale').textContent();
 await wave.dispatchEvent('wheel',{deltaY:-80,ctrlKey:true,clientX:600,bubbles:true});
 await expect(page.locator('#timelineScale')).not.toHaveText(scale!);await expect.poll(()=>wave.evaluate((e:HTMLCanvasElement)=>e.toDataURL())).not.toBe(before);await expect(page.locator('#timelineFollow')).toHaveAttribute('aria-pressed','false');
 const elapsed=await wave.evaluate(async(el)=>{const begin=performance.now();let clears=0;const original=CanvasRenderingContext2D.prototype.clearRect;CanvasRenderingContext2D.prototype.clearRect=function(...args){clears++;return original.apply(this,args)};for(let i=0;i<1000;i++)el.dispatchEvent(new WheelEvent('wheel',{deltaY:i%2?3:-3,ctrlKey:true,clientX:600,bubbles:true,cancelable:true}));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));CanvasRenderingContext2D.prototype.clearRect=original;return {ms:performance.now()-begin,clears};});console.log('1000-event zoom burst',elapsed);expect(elapsed.ms).toBeLessThan(1500);expect(elapsed.clears).toBeLessThan(20);
 await page.locator('#timelineFitSong').click();await expect(page.locator('#timelinePan')).toBeDisabled();await page.getByRole('button',{name:'Приблизить таймлайн',exact:true}).click();await expect(page.locator('#timelinePan')).toBeEnabled();
 const project=(await(await request.get('/api/project')).json()).project;expect(project.lines).toEqual(fixture.lines);
});
test('text saves before the first timeline drag and before zoom, with undo',async({page,request})=>{
 await page.locator('#ln0 .t').click();await page.locator('#pl0').dblclick();await page.locator('#previewEditText').fill('тихое синее море');
 const b=(await page.locator('#wave').boundingBox())!;
 await page.mouse.move(b.x+210,b.y+20);await page.mouse.down();await page.mouse.move(b.x+230,b.y+20,{steps:5});await page.mouse.up();await expect(page.locator('#previewEditText')).toHaveCount(0);
 const project=async()=>(await(await request.get('/api/project')).json()).project;await expect.poll(async()=>(await project()).lines[0].text).toBe('тихое синее море');expect((await project()).lines[0].sync.orig[0].a).not.toBe(1);
 await page.getByRole('button',{name:'Отменить',exact:true}).click();await expect.poll(async()=>(await project()).lines[0].sync.orig[0].a).toBe(1);
 await page.locator('#ln0 .t').click();await page.locator('#pl0').dblclick();await page.locator('#previewEditText').fill('новое синее море');await page.locator('#wave').dispatchEvent('wheel',{deltaY:-60,ctrlKey:true,clientX:500,bubbles:true});await expect(page.locator('#previewEditText')).toHaveCount(0);await expect.poll(async()=>(await project()).lines[0].text).toBe('новое синее море');
});

test('invalid auto-save keeps the draft; keyboard zoom and manual navigation keep their state during playback',async({page,request})=>{
 await page.locator('#ln0 .t').click();await page.locator('#pl0').dblclick();await page.locator('#previewEditText').fill('');const scale=await page.locator('#timelineScale').textContent();await page.locator('#timelineFitSong').click();await expect(page.locator('.preview-edit-error')).toContainText('Строка пуста');await expect(page.locator('#previewEditText')).toBeVisible();await expect(page.locator('#timelineScale')).toHaveText(scale!);await page.locator('#btnPreviewCancel').click();
 await page.locator('#timelineFitSong').click();await page.locator('#timelineZoom').focus();await page.keyboard.press('End');await expect(page.locator('#timelineScale')).toContainText('1500');await page.locator('#timelinePan').focus();await page.keyboard.press('End');await expect(page.locator('#timelineFollow')).toHaveAttribute('aria-pressed','false');const range=await page.locator('#timelineRange').textContent();await page.locator('#btnPlay').click();await expect(page.locator('#btnPlay')).toHaveText('❚❚');await page.waitForTimeout(200);await expect(page.locator('#timelineRange')).toHaveText(range!);await page.locator('#timelineCursor').click();await expect(page.locator('#timelineFollow')).toHaveAttribute('aria-pressed','true');await expect(page.locator('#timelineRange')).not.toHaveText(range!);await page.locator('#btnPlay').click();
 expect((await(await request.get('/api/project')).json()).project.lines).toEqual(fixture.lines);
});

test('switching to playback saves the changed preview and executes the first click',async({page,request})=>{
 await page.locator('#ln0 .t').click();await page.locator('#pl0').dblclick();await page.locator('#previewEditText').fill('новое море');await page.locator('#btnPlay').click();await expect(page.locator('#previewEditText')).toHaveCount(0);await expect(page.locator('#btnPlay')).toHaveText('❚❚');await expect.poll(async()=>(await(await request.get('/api/project')).json()).project.lines[0].text).toBe('новое море');await page.locator('#btnPlay').click();
});

test('phrase strip is above words, can be hidden persistently and never catches bottom audio drags',async({page,request})=>{
 const phrases=page.locator('.phrases-heading'), main=page.locator('.main-heading'), wave=page.locator('#wave');
 await expect(phrases).toBeVisible();
 const phraseBox=(await phrases.boundingBox())!, mainBox=(await main.boundingBox())!;
 expect(phraseBox.y+phraseBox.height).toBeLessThanOrEqual(mainBox.y);
 const before=(await(await request.get('/api/project')).json()).project.lines;
 const box=(await wave.boundingBox())!;
 await page.mouse.click(box.x+300,box.y+box.height-12);
 await expect.poll(()=>page.locator('#seek').inputValue().then(Number)).toBeGreaterThan(0);
 await page.mouse.move(box.x+200,box.y+box.height-12); await page.mouse.down();
 await page.mouse.move(box.x+250,box.y+box.height-12,{steps:4}); await page.mouse.up();
 expect((await(await request.get('/api/project')).json()).project.lines).toEqual(before);
 const toggle=page.locator('#timelineLines'); await toggle.click();
 await expect(toggle).toHaveAttribute('aria-pressed','false'); await expect(phrases).toHaveCount(0);
 await page.reload(); await page.locator('#nav-sync').click();
 await expect(toggle).toHaveAttribute('aria-pressed','false'); await expect(phrases).toHaveCount(0);
 await toggle.click(); await expect(phrases).toBeVisible();
});

test('section labels never intercept seeking or dragging at the top of audio',async({page,request})=>{
 const project=structuredClone(fixture);
 const wave=page.locator('#wave'), box=(await wave.boundingBox())!;
 const y=await page.locator('#timelineTracks').evaluate(e=>parseFloat(getComputedStyle(e).getPropertyValue('--wY'))+8);
 const scale=parseFloat((await page.locator('#timelineScale').textContent())!);
 await page.mouse.click(box.x+420,box.y+y);
 await expect.poll(()=>page.locator('#seek').inputValue().then(Number)).toBeCloseTo(420/scale,1);
 await page.mouse.move(box.x+420,box.y+y); await page.mouse.down();
 await page.mouse.move(box.x+460,box.y+y,{steps:4}); await page.mouse.up();
 expect((await(await request.get('/api/project')).json()).project.lines).toEqual(project.lines);
});

test('resizing a visible lane preserves the remembered height of hidden phrases',async({page,request})=>{
 const phrases=page.locator('.phrases-heading');
 const remembered=await page.evaluate(()=>JSON.parse(localStorage.getItem('lanes')||'{"m":58,"b":42,"l":26}'));
 await page.locator('#timelineLines').click();
 const wave=(await page.locator('#wave').boundingBox())!;
 const border=await page.locator('#timelineTracks').evaluate(e=>{
  const c=getComputedStyle(e);return parseFloat(c.getPropertyValue('--mY'))+parseFloat(c.getPropertyValue('--mH'));
 });
 await page.mouse.move(wave.x+30,wave.y+border);await page.mouse.down();
 await page.mouse.move(wave.x+30,wave.y+border+15,{steps:5});await page.mouse.up();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lanes')||'{}').l)).toBe(remembered.l);
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('lanes')||'{}').m)).not.toBe(remembered.m);
 await page.reload();await page.locator('#nav-sync').click();
 await expect(page.locator('#timelineLines')).toHaveAttribute('aria-pressed','false');
 await page.locator('#timelineLines').click();
 await expect(phrases).toBeVisible();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('lanes')||'{}').l)).toBe(remembered.l);
 expect((await(await request.get('/api/project')).json()).project.lines).toEqual(fixture.lines);
});

test('overview single click only navigates while double click seeks and starts playback',async({page,request})=>{
 const rate=8000,frames=rate*20,b=Buffer.alloc(44+frames*2);
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
 b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);
 b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);
 await page.locator('#fileAudio').setInputFiles({name:'overview.wav',mimeType:'audio/wav',buffer:b});
 const mini=page.locator('#mini'),box=(await mini.boundingBox())!;
 await mini.click({position:{x:box.width*.02,y:box.height/2}});
 await expect(page.locator('#btnPlay')).not.toHaveText('❚❚');
 await mini.dblclick({position:{x:box.width*.02,y:box.height/2}});
 await expect(page.locator('#btnPlay')).toHaveText('❚❚');
 await expect.poll(()=>page.locator('#seek').inputValue().then(Number)).toBeGreaterThan(1);
 await mini.dblclick({position:{x:box.width*.03,y:box.height/2}});
 await expect(page.locator('#btnPlay')).toHaveText('❚❚');
 await page.locator('#btnPlay').click();
 expect((await(await request.get('/api/project')).json()).project.lines).toEqual(fixture.lines);
});
