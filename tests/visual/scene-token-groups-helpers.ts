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

/**
 * Кнопка «⋯» не перекрывает токены (включая подписи) и лежит внутри канваса.
 * На планшете оверлей редактора растягивает её до 40×40, и прежняя позиция
 * справа от рамки залезала на соседний токен; позиция должна учитывать
 * соседей и край.
 */
export async function expectTokenMenuTriggerClear(page: Page): Promise<void> {
  const trigger = page.getByTestId('scene-context-menu-trigger');
  await expect(trigger).toBeVisible();
  await expect
    .poll(
      async () => {
        const triggerBox = await trigger.boundingBox();
        const canvasBox = await page.getByTestId('scene-canvas').boundingBox();
        if (!triggerBox || !canvasBox) return -1;
        const insideCanvas =
          triggerBox.x >= canvasBox.x - 1 &&
          triggerBox.y >= canvasBox.y - 1 &&
          triggerBox.x + triggerBox.width <=
            canvasBox.x + canvasBox.width + 1 &&
          triggerBox.y + triggerBox.height <=
            canvasBox.y + canvasBox.height + 1;
        if (!insideCanvas) return -1;
        // Токены и их подписи: кнопка не должна закрывать ни кружок, ни имя.
        const tokenBoxes = await page
          .locator('[data-token-id], [data-testid="token-label"]')
          .evaluateAll((nodes) =>
            nodes.map((node) => {
              const rect = node.getBoundingClientRect();
              return {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
              };
            }),
          );
        return tokenBoxes.filter((token) => {
          const overlapX =
            Math.min(triggerBox.x + triggerBox.width, token.x + token.width) -
            Math.max(triggerBox.x, token.x);
          const overlapY =
            Math.min(triggerBox.y + triggerBox.height, token.y + token.height) -
            Math.max(triggerBox.y, token.y);
          return overlapX > 0 && overlapY > 0;
        }).length;
      },
      { message: '«⋯» не перекрывает токены и лежит внутри канваса' },
    )
    .toBe(0);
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
