import { expect, test, type Page } from '@playwright/test';

async function openPanel(page: Page) {
  await page.locator('#btnStudioModels').click();
  await expect(page.locator('#alignPanel')).toBeVisible();
  await expect(page.locator('#alignRecommendation')).toContainText('Whisper Turbo');
}
async function hardware(page: Page) {
  const details = page.locator('#alignPanel .align-hardware');
  if (!await details.evaluate(el => (el as HTMLDetailsElement).open)) await details.locator('summary').click();
}
test.beforeEach(async ({page}) => {
  await page.addInitScript(() => { localStorage.setItem('helpSeen','1'); localStorage.setItem('workspaceLayout','studio'); localStorage.setItem('theme','dark'); });
  await page.route(/\/api\/align\/setup(?:\?.*)?$/, route => route.fulfill({json:{running:false,installed:true,external:false,backend:'cuda',bytes:2e9,error:'',dir:'sandbox'}}));
  await page.route('**/api/align/gpu', route => route.fulfill({json:{names:['NVIDIA RTX 3080'],backend:'cuda',why:'Тестовое оборудование',memoryTotal:10240,memoryFree:5120}}));
});

test('hardware install target survives close and reopen',async({page})=>{
  await page.setViewportSize({width:1440,height:900});await page.goto('/');await openPanel(page);await hardware(page);
  await page.getByRole('radio',{name:'Только процессор',exact:false}).check();
  await expect(page.locator('#alignInstalledBackend')).toContainText('видеокарта NVIDIA');
  await page.locator('#alignPanel').getByTitle('Закрыть (установка продолжится)',{exact:true}).click();
  await openPanel(page);await hardware(page);
  await expect(page.getByRole('radio',{name:'Только процессор',exact:false})).toBeChecked();
  await page.reload();await openPanel(page);await hardware(page);
  await expect(page.getByRole('radio',{name:'Только процессор',exact:false})).toBeChecked();
});

for(const viewport of [{width:1440,height:900},{width:1280,height:720}]) {
  test(`wide compact panel geometry ${viewport.width}x${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport);await page.goto('/');await openPanel(page);
    const panel=page.locator('#alignPanel > .apanel');
    await panel.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
    const box=await panel.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(960);expect(box!.width).toBeLessThanOrEqual(1120);
    expect(box!.height).toBeLessThanOrEqual(Math.min(780,viewport.height*.9)+1);
    const left=await page.locator('#alignPanel .align-panel-main').boundingBox(),right=await page.locator('#alignPanel .align-panel-status').boundingBox();
    expect(right!.x).toBeGreaterThan(left!.x+left!.width-1);
    await page.screenshot({path:test.info().outputPath(`align-panel-${viewport.width}-initial.png`)});
    await page.locator('#alignAdvanced > summary').click();await hardware(page);
    await page.locator('#alignPanel .align-panel-body').evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await expect(page.locator('#alignPanel .align-panel-header')).toBeInViewport();
    await expect(page.locator('#alignPanel .align-panel-footer')).toBeInViewport();
    await page.screenshot({path:test.info().outputPath(`align-panel-${viewport.width}.png`)});
  });
}

for (const desktop of [false, true]) {
  test(`header contains its title and description without overlapping settings: desktop=${desktop}`, async ({ page }) => {
    await page.setViewportSize({width:1440,height:900}); await page.goto('/');
    if (desktop) await page.evaluate(() => document.documentElement.classList.add('app'));
    await openPanel(page);
    await page.locator('#alignPanel > .apanel').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    const geometry = await page.locator('#alignPanel').evaluate(el => ({
      header: el.querySelector('.align-panel-header')!.getBoundingClientRect().toJSON(),
      description: el.querySelector('#alignPanelIntro')!.getBoundingClientRect().toJSON(),
      body: el.querySelector('.align-panel-body')!.getBoundingClientRect().toJSON(),
    }));
    expect(geometry.description.bottom).toBeLessThanOrEqual(geometry.header.bottom);
    expect(geometry.body.y).toBeGreaterThanOrEqual(geometry.header.bottom - 1);
  });
}

test('maximum preset and install target persist while custom changes clear exact preset selection',async({page})=>{
  const installs:string[]=[];
  page.on('request',request=>{if(request.url().includes('/api/align/setup')&&request.method()==='POST')installs.push(request.postData()||'');});
  await page.setViewportSize({width:1440,height:900});await page.goto('/');await openPanel(page);await hardware(page);
  await page.getByRole('radio',{name:'NVIDIA (CUDA)',exact:false}).check();
  await page.locator('#alignMaximum').click();
  await expect(page.locator('#alignMaximum')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#alignBalanced')).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#alignLightPreset')).toHaveAttribute('aria-pressed','false');
  await page.locator('#alignAdvanced > summary').click();
  await expect(page.locator('#alignSeparator')).toHaveValue('roformer');
  await expect(page.locator('#alignAsr')).toHaveValue('large-v3');
  await expect(page.locator('#alignModel')).toHaveValue('song');
  await expect(page.locator('#alignLocateLines')).toBeChecked();
  await expect(page.locator('#alignPasses')).toHaveValue('3');
  await page.locator('#btnAlignDone').click();await openPanel(page);
  await expect(page.locator('#alignMaximum')).toHaveAttribute('aria-pressed','true');
  await page.reload();await openPanel(page);await hardware(page);
  await expect(page.getByRole('radio',{name:'NVIDIA (CUDA)',exact:false})).toBeChecked();
  await expect(page.locator('#alignMaximum')).toHaveAttribute('aria-pressed','true');
  await page.locator('#alignAdvanced > summary').click();await page.locator('#alignSeparator').selectOption('kim-vocal-2');
  await expect(page.locator('#alignPanel .align-presets button[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator('#alignPresetStatus')).toContainText('Свои настройки');
  await page.locator('#alignModel').selectOption('mms');await page.locator('#alignPasses').selectOption('2');
  await page.locator('#alignLocateLines').uncheck();
  await page.locator('#btnAlignDone').click();await page.reload();await openPanel(page);
  await page.locator('#alignAdvanced > summary').click();
  await expect(page.locator('#alignSeparator')).toHaveValue('kim-vocal-2');
  await expect(page.locator('#alignAsr')).toHaveValue('large-v3');
  await expect(page.locator('#alignModel')).toHaveValue('mms');
  await expect(page.locator('#alignPasses')).toHaveValue('2');
  await expect(page.locator('#alignLocateLines')).not.toBeChecked();
  await expect(page.locator('#alignPanel .align-presets button[aria-pressed="true"]')).toHaveCount(0);
  expect(installs).toEqual([]);
});

test('all three presets reset the full configuration and never start installation',async({page})=>{
  await page.goto('/');await openPanel(page);
  await page.locator('#alignMaximum').click();await page.locator('#alignLightPreset').click();
  await expect(page.locator('#alignLightPreset')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#alignLocateLines')).not.toBeChecked();await expect(page.locator('#alignPasses')).toHaveValue('1');
  await hardware(page);await expect(page.getByRole('radio',{name:'Только процессор',exact:false})).toBeChecked();
  await page.locator('#alignBalanced').click();
  await expect(page.locator('#alignBalanced')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#alignLightPreset')).toHaveAttribute('aria-pressed','false');
  await expect(page.getByRole('radio',{name:/^Авто/,exact:false})).toBeChecked();
  await expect(page.locator('#alignInstalledBackend')).toContainText('видеокарта NVIDIA');
});

test('mobile keeps header and footer visible, scrolls manual controls and traps keyboard focus',async({page})=>{
  await page.setViewportSize({width:390,height:844});await page.goto('/');await openPanel(page);
  const dialog=page.locator('#alignPanel'),panel=dialog.locator(':scope > .apanel');
  await panel.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
  const box=await panel.boundingBox();expect(box!.width).toBeLessThanOrEqual(370);expect(box!.height).toBeLessThanOrEqual(844*.92+1);
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await expect(dialog.locator('.align-panel-header')).toBeInViewport();await expect(dialog.locator('.align-panel-footer')).toBeInViewport();
  const close=dialog.getByTitle('Закрыть (установка продолжится)',{exact:true});
  await close.focus();await page.keyboard.press('Shift+Tab');await expect(page.locator('#btnAlignDone')).toBeFocused();
  await page.keyboard.press('Tab');await expect(close).toBeFocused();
  await page.locator('#alignAdvanced > summary').click();await page.locator('#alignModel').scrollIntoViewIfNeeded();
  await expect(page.locator('#alignModel')).toBeInViewport();await expect(dialog.locator('.align-panel-footer')).toBeInViewport();
  await hardware(page);await page.getByRole('radio',{name:'Только процессор',exact:false}).scrollIntoViewIfNeeded();
  await expect(dialog.locator('.align-panel-header')).toBeInViewport();
  await page.screenshot({path:test.info().outputPath('align-panel-mobile.png')});
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(page.locator('#btnStudioModels')).toBeFocused();
});

test('installation locks configuration while retaining cancel and close controls',async({page})=>{
  let cancelled=0;
  await page.route(/\/api\/align\/setup(?:\?.*)?$/,route=>{
    if(route.request().method()==='DELETE'){cancelled++;return route.fulfill({json:{ok:true}});}
    return route.fulfill({json:{running:!cancelled,step:'Загрузка',pct:25,installed:false,external:false,backend:'cuda',error:''}});
  });
  await page.goto('/');await openPanel(page);
  for(const id of ['alignBalanced','alignMaximum','alignLightPreset','alignLocateLines','alignPasses','btnAlignRecommended'])await expect(page.locator('#'+id)).toBeDisabled();
  await page.locator('#alignAdvanced > summary').click();
  for(const id of ['alignSeparator','alignAsr','alignModel'])await expect(page.locator('#'+id)).toBeDisabled();
  await hardware(page);await expect(page.getByRole('radio',{name:'Только процессор',exact:false})).toBeDisabled();
  await expect(page.locator('#btnAlignCancel')).toBeEnabled();await page.locator('#btnAlignCancel').click();
  await expect.poll(()=>cancelled).toBe(1);
  await expect(page.locator('#btnAlignDone')).toBeEnabled();
});
