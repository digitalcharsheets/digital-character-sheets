import { expect, type Page } from '@playwright/test';

import { openScratchScenesTab } from './editor-helpers';

/**
 * Открыть полноэкранный редактор первой сцены временного стола: вкладка
 * Scenes → карточка → редактор. Общая часть `openCurvesEditor` и
 * `openBooleanEditor`, чтобы два визуальных хелпера не копировали один и тот
 * же сценарий открытия (dedupe-гейт).
 */
export async function openSceneEditorFromGallery(
  page: Page,
  partyId: string,
): Promise<void> {
  await openScratchScenesTab(page, partyId);
  await page.getByTestId('scene-gallery-edit').first().click();
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
}
