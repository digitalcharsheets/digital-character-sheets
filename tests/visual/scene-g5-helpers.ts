import { expect, type BrowserContext, type Page } from '@playwright/test';

import type { SceneRecord } from '@/lib/scene';

import {
  G5_IDS,
  G5_SCENE_NAME,
  G5_USER_TEMPLATE_ID,
  g5ScenePatch,
  g5UserTemplate,
} from '../support/scene-g5-fixtures';
import {
  openSceneEditorFromGallery,
  openScratchScenesTab,
  openWorkspaceLocationOverview,
  seedScratchParty,
} from './editor-helpers';
import { openApp } from './helpers';

/**
 * ─── LANDMARK: G5 VISUAL HELPERS ──────────────────────────────────────────
 * Общая обвязка визуальных сценариев G5 (слои, экспорт, шаблоны/дубликат):
 * временный стол со сценой «Layers workshop» (группа стен, эллипс, метка,
 * три токена), локации «Wide hall» 48×32 и «Tiny room» 16×12, открытие
 * редактора/обзора, навигация по вкладкам инспектора, строки слоёв и
 * чтение сцены через API. Данные фикстуры — в `tests/support/scene-g5-fixtures`.
 *
 * Кадры не зависят от демо-стола: всё создаётся в отдельном временном столе,
 * поэтому мутации (перемещение слоёв, дубликат, создание из шаблона) не
 * задевают `visual-display`.
 */

export const G5_WIDE_LOCATION = 'Wide hall';
export const G5_TINY_LOCATION = 'Tiny room';
export const G5_WIDE_SCENE_NAME = 'Wide scene';

/** Начальный порядок строк панели слоёв: сверху вниз. */
export const G5_INITIAL_LAYER_KEYS = [
  `sp:${G5_IDS.label}`,
  `sp:${G5_IDS.ellipse}`,
  `grp:${G5_IDS.group}`,
  `sp:${G5_IDS.southWall}`,
  `sp:${G5_IDS.northWall}`,
  `sp:${G5_IDS.floor}`,
  `tk:${G5_IDS.hiddenToken}`,
  `tk:${G5_IDS.enemyToken}`,
  `tk:${G5_IDS.pcToken}`,
];

export interface G5Party {
  partyId: string;
  chapterId: string;
  sceneId: string;
  wideLocationId: string;
  tinyLocationId: string;
  wideSceneId: string;
}

/** Временный стол G5 со сценой-мастерской и двумя локациями. */
export async function seedG5Party(
  page: Page,
  context: BrowserContext,
): Promise<G5Party> {
  const scratch = await seedScratchParty(page, context, {
    name: 'G5 workshop scratch',
    chapters: ['Chapter One'],
    locations: [
      {
        chapter: 0,
        name: G5_WIDE_LOCATION,
        cols: 48,
        rows: 32,
        scenes: [
          {
            name: G5_WIDE_SCENE_NAME,
            grid: { cols: 16, rows: 12 },
            x: 0,
            y: 0,
          },
        ],
      },
      {
        chapter: 0,
        name: G5_TINY_LOCATION,
        cols: 16,
        rows: 12,
        scenes: [],
      },
    ],
    standalone: [
      {
        name: G5_SCENE_NAME,
        chapter: 0,
        grid: { cols: 16, rows: 12 },
        background: 'stone-dark',
      },
    ],
  });
  const sceneId = scratch.sceneIds[G5_SCENE_NAME];
  expect(sceneId, 'сцена Layers workshop создана').toBeTruthy();
  const response = await page.request.patch(
    `/api/parties/${scratch.partyId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data: g5ScenePatch() },
  );
  expect(response.status(), 'PATCH Layers workshop').toBe(200);
  const wideLocationId = scratch.locationIds[0];
  const tinyLocationId = scratch.locationIds[1];
  expect(wideLocationId && tinyLocationId, 'обе локации созданы').toBeTruthy();
  return {
    partyId: scratch.partyId,
    chapterId: scratch.chapterIds[0],
    sceneId,
    wideLocationId,
    tinyLocationId,
    wideSceneId: scratch.sceneIds[G5_WIDE_SCENE_NAME],
  };
}

/** Открыть вкладку «Сцены» временного стола и полноэкранный редактор мастерской. */
export async function openG5Editor(page: Page, partyId: string): Promise<void> {
  await openScratchScenesTab(page, partyId);
  await openSceneEditorFromGallery(page, G5_SCENE_NAME);
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
  await expect(
    page.locator(`[data-primitive-id="${G5_IDS.floor}"]`),
  ).toBeVisible();
}

/** Обзор локации G5 из библиотеки. */
export async function openG5Location(
  page: Page,
  partyId: string,
  name: string,
): Promise<void> {
  await openWorkspaceLocationOverview(page, partyId, name);
}

export function editorOverlay(page: Page) {
  return page.getByTestId('scene-editor-overlay');
}

/** Переключить вкладку правой панели редактора. */
export async function openEditorTab(
  page: Page,
  name: 'Properties' | 'Layers' | 'Scene' | 'Turns',
): Promise<void> {
  await editorOverlay(page).getByRole('tab', { name }).click();
  await expect(editorOverlay(page).getByRole('tab', { name })).toHaveAttribute(
    'aria-selected',
    'true',
  );
}

/** Готово: мастерская возвращает обзор локации или снимает выбор сцены. */
export async function closeEditor(page: Page): Promise<void> {
  await editorOverlay(page).getByTestId('gm-workspace-done').click();
  await expect(page.getByTestId('gm-workspace-done')).toHaveCount(0);
}

export function layerRow(page: Page, key: string) {
  return page.locator(`[data-layer-key="${key}"]`);
}

export function layerGroup(page: Page) {
  return page.getByTestId('scene-layer-group');
}

export function layerTokens(page: Page) {
  return page.getByTestId('scene-layer-token');
}

/** Текущий порядок строк (data-layer-key) сверху вниз. */
export function layerKeys(page: Page): Promise<string[]> {
  return page
    .locator('[data-layer-key]')
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('data-layer-key') ?? ''),
    );
}

export async function expectLayerOrder(
  page: Page,
  expected: string[],
): Promise<void> {
  await expect.poll(() => layerKeys(page)).toEqual(expected);
}

/** Клик по строке слоя (по подписи, не по кнопкам действий). */
export async function clickLayerRow(
  page: Page,
  key: string,
  modifiers: Array<'Control' | 'Shift' | 'Meta'> = [],
): Promise<void> {
  await layerRow(page, key)
    .locator('[data-layer-label]')
    .first()
    .click({ modifiers });
}

/** Положить пользовательский шаблон в localStorage устройства (как после сохранения). */
export async function seedUserTemplateInBrowser(
  page: Page,
  partyId: string,
  template = g5UserTemplate(),
): Promise<void> {
  await page.evaluate(
    ({ partyId: id, payload }) => {
      window.localStorage.setItem(
        `dcs:scene-templates:${id}`,
        JSON.stringify({ v: 1, templates: [payload] }),
      );
    },
    { partyId, payload: template },
  );
}

export function userTemplateTile(page: Page, id = G5_USER_TEMPLATE_ID) {
  return page.getByTestId(`scene-template-user-${id}`);
}

/** Открыть диалог создания сцены из библиотеки или обзора локации. */
export async function openCreateDialog(
  page: Page,
  from: 'library' | 'location',
): Promise<void> {
  if (from === 'location') {
    await page.getByTestId('location-new-scene').click();
    await expect(page.getByTestId('scene-create-dialog')).toBeVisible();
    return;
  }
  if ((await page.getByTestId('gm-workspace-edit').count()) === 0) {
    const partyId =
      new URL(page.url()).pathname.split('/').filter(Boolean)[1] ?? '';
    await openApp(page, `/tables/${partyId}/gm?mode=edit`);
    await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
  }
  await page
    .getByTestId('gm-run-scene-chapter-toggle')
    .first()
    .click({ button: 'right' });
  await expect(page.getByTestId('gm-workspace-tree-menu')).toBeVisible();
  await page.getByTestId('gm-workspace-tree-menu-new-scene').click();
  await expect(page.getByTestId('scene-create-dialog')).toBeVisible();
}

/** Заполнить имя и отправить диалог создания; ждать редактор новой сцены. */
export async function submitCreateDialog(
  page: Page,
  name: string,
): Promise<void> {
  await page
    .getByTestId('scene-create-dialog')
    .getByLabel('Scene name')
    .fill(name);
  await page.getByTestId('scene-create-submit').click();
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
}

/** Открыть диалог экспорта из вкладки «Сцена». */
export async function openExportDialog(page: Page): Promise<void> {
  await openEditorTab(page, 'Scene');
  await page.getByTestId('scene-export-open').click();
  await expect(page.getByTestId('scene-export-dialog')).toBeVisible();
}

export async function readSceneRecord(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<SceneRecord> {
  const response = await page.request.get(
    `/api/parties/${partyId}/scenes/${sceneId}`,
  );
  expect(response.status(), 'GET сцены').toBe(200);
  const body = (await response.json()) as { scene: SceneRecord };
  return body.scene;
}

export interface PartyScenesSnapshot {
  scenes: Array<{
    id: string;
    name: string;
    chapterId?: string;
    locationId?: string;
    grid: { cols: number; rows: number; unit: string; size: number };
    background: string;
    texture: string;
    primitiveCount: number;
    tokenCount: number;
    visibleToPlayers: boolean;
  }>;
  locations: Array<{
    id: string;
    name: string;
    cols: number;
    rows: number;
    scenes: Array<{ sceneId: string; x: number; y: number }>;
  }>;
}

export async function listPartyScenes(
  page: Page,
  partyId: string,
): Promise<PartyScenesSnapshot> {
  const response = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(response.status(), 'GET списка сцен').toBe(200);
  return (await response.json()) as PartyScenesSnapshot;
}
