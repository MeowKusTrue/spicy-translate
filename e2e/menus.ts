import type { Page } from '@playwright/test';

/** Studio keeps rare commands in menus: open the one that owns the control, unless it is open already. */
const MENUS = { project: '#workspaceSettings', lines: '#linesMenu', stage: '#stageMore', view: '#timelineView', sound: '#soundMenu', line: '#timelineLineActions', word: '#timelineMoreWordActions' };
export async function openMenu(page: Page, name: keyof typeof MENUS) {
  const menu = page.locator(MENUS[name]);
  if (await menu.getAttribute('open') === null) await menu.locator('> summary').click();
}
export async function openTools(page: Page) {
  const button = page.locator('#btnEditorCommands');
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
}
export async function closeTools(page: Page) {
  const button = page.locator('#btnEditorCommands');
  if (await button.getAttribute('aria-expanded') === 'true') await button.click();
}
