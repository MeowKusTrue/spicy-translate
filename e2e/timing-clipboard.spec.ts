import {expect,test} from '@playwright/test';
const lines=[{t:1,end:4,text:'раз два',tr:'',sync:{orig:[{a:1,b:1.4},{a:2,b:3}]}},
 {t:10,end:14,text:'три четыре',tr:'',approved:{orig:true},sync:{orig:[{a:10,b:10.1},{a:12,b:12.1}]}}];
test('quick timing copy changes the destination, supports duration/absolute modes and undo',async({page,request})=>{
 await request.put('/api/project?by=page',{data:{v:1,meta:{title:'Timing clipboard',artist:'Test',lang:'ru',mode:'original',md:[]},lines}});
 await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('sylMem','0');localStorage.setItem('workspaceLayout','classic');});
 await page.goto('/');await page.locator('#nav-sync').click();await page.locator('#ln0 .t').click();
 await page.locator('#btnQuickCopyTiming').click();await page.locator('#ln1 .t').click();
 const current=async()=>(await(await request.get('/api/project')).json()).project.lines;
 await page.locator('#btnQuickPasteTiming').click();
 await expect.poll(async()=>(await current())[1].sync.orig.map((w:any)=>[w.a,w.b])).toEqual([[10,10.4],[11,12]]);
 expect((await current())[0]).toEqual(lines[0]);
 await page.keyboard.press('Control+z');await expect.poll(current).toEqual(lines);
 await page.locator('#btnTimingPasteOptions').click();await page.getByLabel('Режим вставки таймингов').selectOption('duration');await page.keyboard.press('Escape');await page.locator('#btnQuickPasteTiming').click();
 await expect.poll(async()=>(await current())[1].sync.orig.map((w:any)=>[w.a,w.b])).toEqual([[10,10.4],[12,13]]);
 await page.keyboard.press('Control+z');await expect.poll(current).toEqual(lines);
 await page.locator('#btnTimingPasteOptions').click();await page.getByLabel('Режим вставки таймингов').selectOption('absolute');await page.keyboard.press('Escape');await page.locator('#btnQuickPasteTiming').click();
 await expect.poll(async()=>(await current())[1].sync.orig.map((w:any)=>[w.a,w.b])).toEqual([[1,1.4],[2,3]]);
 await page.keyboard.press('Control+z');await expect.poll(current).toEqual(lines);
 await page.locator('#ln0 .t').click();
 await page.locator('#syncLines .chip').filter({hasText:'раз'}).first().click({button:'right'});
 await page.getByRole('menuitem',{name:'Копировать время слова',exact:true}).click();
 await page.locator('#syncLines .chip').filter({hasText:'четыре'}).first().click();
 await page.locator('#btnTimingPasteOptions').click();await page.getByLabel('Режим вставки таймингов').selectOption('duration');await page.keyboard.press('Escape');await page.locator('#btnQuickPasteTiming').click();
 await expect.poll(async()=>(await current())[1].sync.orig.map((w:any)=>[w.a,w.b])).toEqual([[10,10.1],[12,12.4]]);
});
