import { expect, test, type Page } from '@playwright/test';

async function openPanel(page: Page) {
  await page.locator('#btnStudioModels').click();
  await expect(page.locator('#alignPanel')).toBeVisible();
  await expect(page.locator('#alignInstalledBackend')).not.toContainText('Проверяю');
}
const tab = (page: Page, id: 'run' | 'models' | 'setup') => page.locator('#alignTab-' + id).click();
const model = (page: Page, group: string) => page.locator(`#${group} input:checked`);
test.beforeEach(async ({page}) => {
  await page.addInitScript(() => { localStorage.setItem('helpSeen','1'); localStorage.setItem('workspaceLayout','studio'); localStorage.setItem('theme','dark'); });
  await page.route(/\/api\/align\/setup(?:\?.*)?$/, route => route.fulfill({json:{running:false,installed:true,external:false,backend:'cuda',bytes:2e9,error:'',dir:'sandbox'}}));
  await page.route('**/api/align/gpu', route => route.fulfill({json:{names:['NVIDIA RTX 3080'],backend:'cuda',why:'Тестовое оборудование',memoryTotal:10240,memoryFree:5120}}));
});

test('hardware install target survives close and reopen',async({page})=>{
  await page.setViewportSize({width:1440,height:900});await page.goto('/');await openPanel(page);await tab(page,'setup');
  await page.getByRole('radio',{name:'Только процессор',exact:false}).check();
  await expect(page.locator('#alignInstalledBackend')).toContainText('видеокарта NVIDIA');
  await page.locator('#alignPanel').getByTitle('Закрыть (установка продолжится)',{exact:true}).click();
  await openPanel(page);await tab(page,'setup');
  await expect(page.getByRole('radio',{name:'Только процессор',exact:false})).toBeChecked();
  await page.reload();await openPanel(page);await tab(page,'setup');
  await expect(page.getByRole('radio',{name:'Только процессор',exact:false})).toBeChecked();
});

for(const viewport of [{width:1440,height:900},{width:1280,height:720}]) {
  test(`every section keeps its header, footer and size ${viewport.width}`,async({page})=>{
    await page.setViewportSize(viewport);await page.goto('/');await openPanel(page);
    const panel=page.locator('#alignPanel > .apanel');
    await panel.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
    const first=(await panel.boundingBox())!;
    expect(first.y).toBeGreaterThanOrEqual(0);expect(first.y+first.height).toBeLessThanOrEqual(viewport.height);
    for(const id of ['run','models','setup'] as const){
      await tab(page,id);
      expect(await panel.boundingBox()).toEqual(first);
      expect(await page.locator('#alignTabBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await page.locator('#alignTabBody').evaluate(el=>{el.scrollTop=el.scrollHeight;});
      await expect(page.locator('#alignPanel .align-panel-header')).toBeInViewport({ratio:1});
      await expect(page.locator('#alignPanel .align-panel-footer')).toBeInViewport({ratio:1});
      await page.screenshot({path:test.info().outputPath(`align-${id}-${viewport.width}.png`)});
    }
  });
}

test('a first visit takes the recommended models for the found card and says what will run',async({page})=>{
  await page.goto('/');await openPanel(page);
  await expect(page.locator('#alignBalanced')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#alignPresetStatus')).toContainText('RoFormer');
  await expect(page.locator('#alignPresetStatus')).toContainText('w2v-BERT Lyrics');
  await page.locator('#alignPresetStatus button').last().click();
  await expect(model(page,'alignModel')).toHaveValue('song');
  await expect(page.locator('#alignPanel em')).toHaveCount(3);
});

test('presets and manual models persist and never start installation',async({page})=>{
  const installs:string[]=[];
  page.on('request',request=>{if(request.url().includes('/api/align/setup')&&request.method()==='POST')installs.push(request.url());});
  await page.goto('/');await openPanel(page);
  await page.locator('#alignMaximum').click();
  await expect(page.locator('#alignMaximum')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#alignBalanced')).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#alignLocateLines')).toBeChecked();
  await expect(page.locator('#alignPasses button[aria-pressed="true"]')).toHaveText('3');
  await page.locator('#alignLightPreset').click();
  await expect(page.locator('#alignLocateLines')).not.toBeChecked();
  await expect(page.locator('#alignPasses button[aria-pressed="true"]')).toHaveText('1');
  await tab(page,'models');
  await expect(model(page,'alignSeparator')).toHaveValue('htdemucs');
  await page.locator('#alignSeparator input[value="kim-vocal-2"]').check();
  await page.locator('#alignAsr input[value="large-v3"]').check();
  await page.locator('#alignModel input[value="mms"]').check();
  await tab(page,'run');
  await expect(page.locator('.align-presets button[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator('#alignPresetStatus')).toContainText('Свой набор');
  await page.locator('#alignPasses button').nth(1).click();
  await page.locator('#btnAlignDone').click();await page.reload();await openPanel(page);
  await expect(page.locator('#alignPasses button[aria-pressed="true"]')).toHaveText('2');
  await tab(page,'models');
  await expect(model(page,'alignSeparator')).toHaveValue('kim-vocal-2');
  await expect(model(page,'alignAsr')).toHaveValue('large-v3');
  await expect(model(page,'alignModel')).toHaveValue('mms');
  expect(installs).toEqual([]);
});

test('keyboard focus stays inside and Escape returns to the button',async({page})=>{
  await page.goto('/');await openPanel(page);
  const close=page.locator('#alignPanel .close');
  await expect(page.locator('#btnAlignRun')).toBeDisabled();
  await close.focus();await page.locator('#alignTab-run').focus();
  await page.keyboard.press('Shift+Tab');await expect(page.locator('#btnAlignDone')).toBeFocused();
  await page.keyboard.press('Tab');await expect(page.locator('#alignTab-run')).toBeFocused();
  await page.keyboard.press('Escape');await expect(page.locator('#alignPanel')).toHaveCount(0);
  await expect(page.locator('#btnStudioModels')).toBeFocused();
});

test('installation opens its section, locks the choices and can be cancelled',async({page})=>{
  let cancelled=0;
  await page.route(/\/api\/align\/setup(?:\?.*)?$/,route=>{
    if(route.request().method()==='DELETE'){cancelled++;return route.fulfill({json:{ok:true}});}
    return route.fulfill({json:{running:!cancelled,step:'Загрузка',pct:25,installed:false,external:false,backend:'cuda',error:''}});
  });
  await page.goto('/');await openPanel(page);
  await expect(page.locator('#alignTab-setup')).toHaveAttribute('aria-selected','true');
  await expect(page.locator('#alignPanel .aprog')).toContainText('25%');
  await expect(page.getByRole('radio',{name:'Только процессор',exact:false})).toBeDisabled();
  await tab(page,'models');await expect(page.locator('#alignModel input').first()).toBeDisabled();
  await tab(page,'run');for(const id of ['alignBalanced','alignMaximum','alignLocateLines'])await expect(page.locator('#'+id)).toBeDisabled();
  await page.locator('#btnAlignCancel').click();
  await expect.poll(()=>cancelled).toBe(1);
  await expect(page.locator('#btnAlignInstall')).toBeEnabled();
});
