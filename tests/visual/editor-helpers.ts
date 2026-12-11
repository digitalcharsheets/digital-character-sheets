import { expect, type BrowserContext, type Page } from '@playwright/test';

import { openApp, prepare } from './helpers';

/**
 * Открыть вкладку «Сцены» стола мастера из аккаунта `visual-display`.
 *
 * Сценарии снимков (desktop/mobile/tablet) отличаются только кадром и
 * проверками, поэтому вход и ожидание канваса живут здесь: три копии одного
 * и того же пути уже расходились бы при смене вкладки.
 */
export async function openSceneEditorTab(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await prepare(context, { account: 'display', language: 'en' });
  await openApp(page, `/tables/${partyId}?tab=scenes`);
  await expect(page.getByTestId('scene-editor')).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
}

/**
 * Открыть вкладку «Сцены» стола глазами игрока: та же партия `visual-display`,
 * но read-only и только с открытыми мастером сценами.
 */
export async function openPlayerScenesTab(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await prepare(context, { account: 'displayPlayer', language: 'en' });
  await openApp(page, `/tables/${partyId}?tab=scenes`);
  await expect(page.getByTestId('player-scenes')).toBeVisible();
}
