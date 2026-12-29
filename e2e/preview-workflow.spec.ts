import { expect, test, type Page } from '@playwright/test';
import { openMenu } from './menus.ts';

const lines = [
  {t:1,end:2,text:'Готово',tr:'',sync:{orig:[{a:1,b:2}]}},
  {t:3,end:6,text:'Без таймингов',tr:'',bg:{text:'эхо',tr:''}},
  {t:7,end:9,text:'Автоматический черновик',tr:'',sync:{orig:[{a:7,b:8,g:1},{a:8,b:9,g:1}]}},
  {t:11,end:13,text:'Частичная разметка',tr:'',sync:{orig:[{a:11,b:12},{a:null,b:null}]}},
];
async function at(page: Page, time: number) {
  await page.locator('#seek').evaluate((input, time) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,String(time));
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }, time);
}
test.beforeEach(async ({page,request})=>{
  await request.put('/api/project?by=page',{data:{v:1,meta:{title:'Preview workflow fixture',artist:'Sandbox',mode:'original',lang:'ru',md:[]},lines}});
  await page.addInitScript(()=>{
    localStorage.setItem('workspaceLayout','studio');localStorage.setItem('helpSeen','1');
    localStorage.setItem('theme','dark');localStorage.setItem('wordInspector','0');localStorage.setItem('studioCommands','0');
  });
  await page.setViewportSize({width:1440,height:1000});await page.goto('/');await page.locator('#nav-sync').click();
});

test('clicking untimed preview selects the actual word, enables actions and keeps stored project untouched',async({page,request})=>{
  await at(page,4);
  await page.locator('#pl1 > .w').last().click();
  await expect(page.locator('#previewWorkflowStatus')).toContainText('Строка 2');
  await expect(page.locator('#previewWorkflowStatus')).toContainText('Нет таймингов');
  await expect(page.locator('#previewTimingHint')).toContainText('только для превью');
  for(const id of ['btnStageEditText','btnStageSyllables','btnStageExactTime'])await expect(page.locator('#'+id)).toBeEnabled();
  await openMenu(page,'stage');await page.locator('#btnStageExactTime').click();
  await expect(page.locator('#wordInspector')).toContainText('Строка 2 · слово 2');
  expect((await(await request.get('/api/project')).json()).project.lines).toEqual(lines);
});

test('status distinguishes stored ready, automatic and partial timing; backing selection uses its own layer',async({page,request})=>{
  for(const [row,time,label] of [[0,1.5,'Тайминги заданы'],[2,7.5,'Авточерновик'],[3,11.5,'Частично размечено']] as const){
    await at(page,time);await page.locator(`#pl${row} > .w`).first().click();
    await expect(page.locator('#previewWorkflowStatus')).toContainText(label);
  }
  await at(page,4);await page.locator('#pl1 > .bg .w').first().click();
  await expect(page.locator('#previewWorkflowStatus')).toContainText('бэк');
  await expect(page.locator('#previewWorkflowStatus')).toContainText('Нет таймингов');
  expect((await(await request.get('/api/project')).json()).project.lines).toEqual(lines);
});

test('next review advances through missing and automatic words without creating or confirming timing',async({page,request})=>{
  await at(page,1.5);await page.locator('#pl0 > .w').click();
  const next=page.locator('#btnStageReviewNext');await expect(next).toHaveText('Следующее для проверки · 5');
  await next.click();await expect(page.locator('#previewWorkflowStatus')).toContainText('Строка 2');
  await openMenu(page,'stage');await page.locator('#btnStageExactTime').click();await expect(page.locator('#wordInspector')).toContainText('Строка 2 · слово 1');
  await next.click();await expect(page.locator('#wordInspector')).toContainText('Строка 2 · слово 2');
  await next.click();await expect(page.locator('#previewWorkflowStatus')).toContainText('Строка 3');
  await expect(page.locator('#previewWorkflowStatus')).toContainText('Авточерновик');
  await expect(next).toHaveText('Следующее для проверки · 5');
  expect((await(await request.get('/api/project')).json()).project.lines).toEqual(lines);
});
