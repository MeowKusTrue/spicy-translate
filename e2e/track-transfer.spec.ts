import {expect,test} from '@playwright/test';
const lines=[{t:1,end:3,text:'Так-|как',tr:'',sync:{orig:[{a:1,b:1.3},{a:1.8,b:3,c:.8}]}},
 {t:4,end:6,text:'дальше',tr:'',sync:{orig:[{a:4,b:6}]}}];
test('vocal conversion, backing reassignment and word join retain exact spans with undo',async({page,request})=>{
 await request.put('/api/project?by=page',{data:{v:1,meta:{title:'Transfer',artist:'Test',lang:'ru',mode:'original',md:[]},lines}});
 await page.addInitScript(()=>{localStorage.setItem('helpSeen','1');localStorage.setItem('sylMem','0');});
 await page.goto('/');await page.locator('#nav-sync').click();await page.locator('#ln0 .t').click();
 const current=async()=>(await(await request.get('/api/project')).json()).project.lines;
 const open=async()=>{await page.locator('#btnTrackTransfer').click();await expect(page.locator('#trackTransfer')).toBeVisible();};
 await open();await page.locator('#btnSwapVocalTracks').click();
 await expect.poll(async()=>(await current())[0].sync.bgo).toEqual(lines[0].sync.orig);
 await open();await page.locator('#btnSwapVocalTracks').click();
 await expect.poll(current).toEqual(lines);
 await open();await page.getByRole('button',{name:'К следующей строке',exact:true}).click();
 await expect.poll(async()=>(await current()).length).toBe(1);
 expect((await current())[0].sync.orig).toEqual([...lines[0].sync.orig,...lines[1].sync.orig]);
 await page.keyboard.press('Control+z');await expect.poll(current).toEqual(lines);
 await open();await page.locator('#btnSwapVocalTracks').click();await open();
 await page.getByLabel('Строка для бэка',{exact:true}).selectOption('1');await page.locator('#btnTransferBacking').click();
 await expect.poll(async()=>(await current()).length).toBe(1);
 expect((await current())[0].sync.bgo).toEqual(lines[0].sync.orig);
 expect((await current())[0].sync.orig).toEqual(lines[1].sync.orig);
 await page.keyboard.press('Control+z');await expect.poll(async()=>(await current()).length).toBe(2);
});
