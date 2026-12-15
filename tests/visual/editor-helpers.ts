import { expect, type BrowserContext, type Page } from '@playwright/test';

import { openApp, prepare } from './helpers';

/**
 * Открыть вкладку «Сцены» стола мастера из аккаунта `visual-display`.
 *
 * Сценарии снимков (desktop/mobile/tablet) отличаются только кадром и
 * проверками, поэтому вход и ожидание канваса живут здесь: три копии одного
 * и того же пути уже расходились бы при смене вкладки.
 */
export async function openScenesTab(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await prepare(context, { account: 'display', language: 'en' });
  await openApp(page, `/tables/${partyId}?tab=scenes`);
  await expect(page.getByTestId('scene-editor')).toBeVisible();
  await expect(page.getByTestId('scenes-gallery')).toBeVisible();
}

/**
 * Открыть полноэкранный редактор: карандаш на карточке сцены.
 * Галерея — единственный режим вкладки, поэтому тесты редактора должны
 * пройти этот путь, а не ждать канвас сразу.
 */
export async function openSceneEditorTab(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await openScenesTab(page, context, partyId);
  await page.getByTestId('scene-gallery-edit').first().click();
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

/**
 * Геометрия канваса и счётчики фигур для сценариев рисования: точки задаются
 * долями канваса, поэтому тест не зависит от вьюпорта проекта. Общая
 * обвязка desktop- и touch-сценариев «Готово»/полигона.
 */
export async function sceneCanvasTools(page: Page) {
  const canvas = page.getByTestId('scene-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('канвас сцены не найден');
  const point = (fx: number, fy: number) => ({
    x: box.x + box.width * fx,
    y: box.y + box.height * fy,
  });
  const count = (kind: string) =>
    page.locator(`[data-primitive-kind="${kind}"]`).count();
  return {
    canvas,
    box,
    point,
    done: page.getByTestId('scene-polygon-done'),
    polygonCount: () => count('polygon'),
    lineCount: () => count('polyline'),
  };
}
