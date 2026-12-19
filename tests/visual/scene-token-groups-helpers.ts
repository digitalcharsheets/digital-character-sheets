import { expect, type BrowserContext, type Page } from '@playwright/test';

import type { ScenePoint, SceneRecord } from '@/lib/scene';

import {
  TG_GRID,
  TG_IDS,
  TG_SCENE_NAME,
  tokenGroupVisualPatch,
} from '../support/scene-token-groups-visual';
import {
  openSceneEditorFromGallery,
  openScratchScenesTab,
  saveSceneEditor,
  sceneWorldToClient,
  seedScratchParty,
} from './editor-helpers';

/**
 * ─── LANDMARK: SCENE TOKEN GROUPS VISUAL HELPERS ──────────────────────────
 * Временный стол со сценой «Token groups workshop», открытие полноэкранного
 * редактора, мировые клики/протяжки (общий `sceneWorldToClient`) и чтение
 * сцены через API. Данные фикстуры — в `tests/support/scene-token-groups-
 * visual.ts`, чтобы Playwright-спека не тянула vitest-зависимые фикстуры.
 */

const SCENE_URL = (partyId: string, sceneId: string) =>
  `/api/parties/${partyId}/scenes/${sceneId}`;

/** Временный стол со сценой «Token groups workshop» (PATCH с фикстурой). */
export async function seedTokenGroupScenes(
  page: Page,
  context: BrowserContext,
): Promise<{ partyId: string; sceneId: string }> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Token groups scratch',
    chapters: ['Chapter One'],
    standalone: [
      {
        name: TG_SCENE_NAME,
        grid: TG_GRID,
        background: 'stone-dark',
      },
    ],
  });
  const sceneId = scratch.sceneIds[TG_SCENE_NAME];
  expect(sceneId, 'сцена Token groups workshop создана').toBeTruthy();
  const response = await page.request.patch(
    SCENE_URL(scratch.partyId, sceneId),
    {
      headers: { 'If-Match': '*' },
      data: tokenGroupVisualPatch(),
    },
  );
  expect(response.status(), 'PATCH Token groups workshop').toBe(200);
  return { partyId: scratch.partyId, sceneId };
}

/** Открыть полноэкранный редактор сцены «Token groups workshop». */
export async function openTokenGroupEditor(
  page: Page,
  partyId: string,
): Promise<void> {
  await openScratchScenesTab(page, partyId);
  await openSceneEditorFromGallery(page, TG_SCENE_NAME);
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
  await expect(page.locator(`[data-token-id="${TG_IDS.t1}"]`)).toBeVisible();
}

/** Мировая клетка → координаты окна. */
export function tokenGroupWorldToClient(
  page: Page,
  point: ScenePoint,
): Promise<{ x: number; y: number }> {
  return sceneWorldToClient(page, TG_GRID, point);
}

export async function clickWorld(
  page: Page,
  point: ScenePoint,
  modifier?: 'Control' | 'Shift',
): Promise<void> {
  const client = await tokenGroupWorldToClient(page, point);
  if (modifier) await page.keyboard.down(modifier);
  try {
    await page.mouse.click(client.x, client.y);
  } finally {
    if (modifier) await page.keyboard.up(modifier);
  }
}

/** Протяжка мышью между мировыми точками. */
export async function dragWorld(
  page: Page,
  from: ScenePoint,
  to: ScenePoint,
): Promise<void> {
  const start = await tokenGroupWorldToClient(page, from);
  const end = await tokenGroupWorldToClient(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, {
    steps: 8,
  });
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

/** Оверлеи выбранных токенов (`token-selection`). */
export function selectedTokenRings(page: Page) {
  return page.getByTestId('token-selection');
}

/** Прочитать сцену через API (после Save). */
export async function readTokenGroupScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<SceneRecord> {
  const response = await page.request.get(SCENE_URL(partyId, sceneId));
  expect(response.ok(), 'чтение сцены').toBe(true);
  return ((await response.json()) as { scene: SceneRecord }).scene;
}

export { saveSceneEditor };
