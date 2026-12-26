import { expect, type BrowserContext, type Page } from '@playwright/test';

import type { SceneBackground, SceneGrid, ScenePatch } from '@/lib/scene';

import {
  openSceneEditorFromGallery,
  openScratchScenesTab,
  seedScratchParty,
} from './editor-helpers';
import { openApp, prepare } from './helpers';
import { expectDisplayLive } from './layout-helpers';

/**
 * ─── LANDMARK: SCENE SCRATCH VISUAL HELPERS ───────────────────────────────
 * Общая обвязка визуальных сцен-фикстур на временном столе: создать стол с
 * одной сценой, PATCH-нуть primitives/токены через публичный API, включить
 * сцену на ТВ и выпустить display-ссылку; открыть ТВ (1920×1080, тёмная) или
 * редактор (1440×900, светлая) по имени сцены. Демо-стол и общие эталоны не
 * трогаются: у каждого сценария свой временный стол.
 */

export interface ScratchScene {
  partyId: string;
  sceneId: string;
  token: string;
}

export interface ScratchSceneSeed {
  /** Имя сцены в галерее (по нему же открывается редактор). */
  sceneName: string;
  grid: SceneGrid;
  background: SceneBackground;
  patch: ScenePatch;
  /** Имя временного стола мастера. */
  scratchName: string;
}

/** Создать временный стол, PATCH-нуть фикстуру и включить её на ТВ. */
export async function seedScratchScene(
  page: Page,
  context: BrowserContext,
  seed: ScratchSceneSeed,
): Promise<ScratchScene> {
  const scratch = await seedScratchParty(page, context, {
    name: seed.scratchName,
    chapters: ['Chapter One'],
    standalone: [
      {
        name: seed.sceneName,
        chapter: 0,
        grid: seed.grid,
        background: seed.background,
      },
    ],
  });
  const sceneId = scratch.sceneIds[seed.sceneName];
  expect(sceneId, `сцена «${seed.sceneName}» создана`).toBeTruthy();
  const patched = await page.request.patch(
    `/api/parties/${scratch.partyId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data: seed.patch },
  );
  expect(patched.status(), `PATCH фикстуры «${seed.sceneName}»`).toBe(200);
  const active = await page.request.put(
    `/api/parties/${scratch.partyId}/active-scene`,
    { data: { sceneId } },
  );
  expect(active.status(), `активная сцена «${seed.sceneName}»`).toBe(200);
  const issued = await page.request.post(
    `/api/parties/${scratch.partyId}/display`,
    { data: {} },
  );
  expect(issued.ok(), 'выпуск display-ссылки').toBe(true);
  const { token } = (await issued.json()) as { token: string };
  expect(token, 'токен display-ссылки').toBeTruthy();
  return { partyId: scratch.partyId, sceneId, token };
}

/** Открыть ТВ 1920×1080 в тёмной теме и английском. */
export async function openScratchDisplay(
  page: Page,
  context: BrowserContext,
  token: string,
): Promise<void> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await prepare(context, {
    authenticated: false,
    language: 'en',
    theme: 'dark',
  });
  await openApp(page, `/display/${token}`);
  await expect(page.getByTestId('display-screen')).toBeVisible();
  await expectDisplayLive(page);
}

async function openScratchLight(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(context, {
    authenticated: false,
    language: 'en',
    theme: 'light',
  });
  await openScratchScenesTab(page, partyId);
}

/** Открыть сцену временного стола в просмотрщике (1440×900, light, en). */
export async function openScratchViewer(
  page: Page,
  context: BrowserContext,
  partyId: string,
  sceneName: string,
): Promise<void> {
  await openScratchLight(page, context, partyId);
  await page
    .getByTestId('scene-gallery-card')
    .filter({ hasText: sceneName })
    .getByTestId('scene-gallery-open')
    .click();
  await expect(page.getByTestId('scene-viewer')).toBeVisible();
}

/** Открыть сцену временного стола в редакторе (1440×900, light, en). */
export async function openScratchEditor(
  page: Page,
  context: BrowserContext,
  partyId: string,
  sceneName: string,
): Promise<void> {
  await openScratchLight(page, context, partyId);
  await openSceneEditorFromGallery(page, sceneName);
}
