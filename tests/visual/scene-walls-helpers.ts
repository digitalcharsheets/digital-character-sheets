import { expect, type BrowserContext, type Page } from '@playwright/test';

import type { ScenePatch, SceneRecord, SceneTexture } from '@/lib/scene';

import {
  WALLS_BACKGROUND,
  WALLS_GRID,
  WALLS_PATCH,
  WALLS_SCENE_NAME,
} from '../support/scene-walls';
import { openApp } from './helpers';
import { expectDisplayLive } from './layout-helpers';
import {
  openScratchDisplay,
  openScratchEditor,
  seedScratchScene,
  type ScratchScene,
} from './scene-scratch-helpers';

/**
 * ─── LANDMARK: WALL STYLES VISUAL HELPERS ─────────────────────────────────
 * Временный стол со сценой «Wall styles» (R-11), её активная display-ссылка,
 * ТВ (диорама/flat), PATCH фактуры и редактор. Сев — общим
 * `scene-scratch-helpers`, чтобы не трогать демо-стол.
 */

export type WallsScratch = ScratchScene;

function sceneUrl(scratch: WallsScratch): string {
  return `/api/parties/${scratch.partyId}/scenes/${scratch.sceneId}`;
}

/** Создать временный стол, PATCH-нуть «Wall styles», включить её на ТВ. */
export async function seedWallScenes(
  page: Page,
  context: BrowserContext,
): Promise<WallsScratch> {
  return seedScratchScene(page, context, {
    sceneName: WALLS_SCENE_NAME,
    grid: WALLS_GRID,
    background: WALLS_BACKGROUND,
    patch: WALLS_PATCH,
    scratchName: 'Wall styles scratch',
  });
}

/** Открыть ТВ 1920×1080 в тёмной теме и английском. */
export async function openWallDisplay(
  page: Page,
  context: BrowserContext,
  token: string,
): Promise<void> {
  await openScratchDisplay(page, context, token);
}

/** Открыть «Wall styles» в редакторе (1440×900, светлая тема, «en»). */
export async function openWallEditor(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await openScratchEditor(page, context, partyId, WALLS_SCENE_NAME);
}

/** PATCH фактуры сцены и перезагрузка экрана: payload приходит с сервера. */
export async function patchWallTexture(
  page: Page,
  scratch: WallsScratch,
  texture: SceneTexture,
): Promise<void> {
  const body: ScenePatch = { texture };
  const response = await page.request.patch(sceneUrl(scratch), {
    headers: { 'If-Match': '*' },
    data: body,
  });
  expect(response.status(), `PATCH фактуры ${texture}`).toBe(200);
  const scene = ((await response.json()) as { scene: SceneRecord }).scene;
  expect(scene.texture, 'фактура в ответе PATCH').toBe(texture);
  await openApp(page, `/display/${scratch.token}`);
  await expect(page.getByTestId('display-screen')).toBeVisible();
  await expectDisplayLive(page);
}

/** Точки верхней грани призмы стены (viewBox-координаты диорамы). */
export async function topFacePoints(
  page: Page,
  wallId: string,
): Promise<Array<[number, number]>> {
  const raw = await page
    .locator(
      `[data-testid="diorama-svg"] [data-wall-id="${wallId}:s0"] [data-wall-face="top"]`,
    )
    .getAttribute('points');
  if (!raw) throw new Error(`нет верхней грани у ${wallId}`);
  return raw
    .split(' ')
    .map((pair) => pair.split(',').map(Number) as [number, number]);
}

/** Размах верхней грани вдоль X: растёт вместе с толщиной стены. */
export async function topFaceSpanX(
  page: Page,
  wallId: string,
): Promise<number> {
  const xs = (await topFacePoints(page, wallId)).map(([x]) => x);
  return Math.max(...xs) - Math.min(...xs);
}

/** Отрезки пунктира `M x1 y1 L x2 y2` из `d` пути кромок стены. */
export async function dashSegments(
  page: Page,
  wallId: string,
): Promise<Array<[number, number, number, number]>> {
  const d = await page
    .locator(
      `[data-testid="diorama-svg"] [data-wall-id="${wallId}:s0"] [data-wall-dash="true"]`,
    )
    .getAttribute('d');
  if (!d) throw new Error(`нет пунктира у ${wallId}`);
  return [
    ...d.matchAll(/M (-?[\d.]+) (-?[\d.]+) L (-?[\d.]+) (-?[\d.]+)/gu),
  ].map(
    (match) => match.slice(1).map(Number) as [number, number, number, number],
  );
}
