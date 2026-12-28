import { expect, type Page } from '@playwright/test';

import { openSceneEditorById } from './editor-helpers';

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
  const response = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(response.ok(), 'список сцен scratch для редактора').toBe(true);
  const body = (await response.json()) as {
    scenes?: Array<{ id: string }>;
  };
  const sceneId = body.scenes?.[0]?.id;
  expect(sceneId, 'в scratch-столе есть сцена').toBeTruthy();
  await openSceneEditorById(page, partyId, sceneId!);
}
