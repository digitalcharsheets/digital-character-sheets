import {
  expect,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

import {
  rectInsideCanvas,
  rectsOverlapCells,
  RESIZE_BACKGROUND,
  RESIZE_CANVAS_AFTER,
  RESIZE_CANVAS_BEFORE,
  RESIZE_CELL,
  RESIZE_GRID_A_AFTER,
  RESIZE_GRID_A_BEFORE,
  RESIZE_GRID_B,
  RESIZE_LOCATION_NAME,
  RESIZE_PLACEMENT_AFTER,
  RESIZE_PLACEMENT_BEFORE,
  RESIZE_SCENE_A_NAME,
  RESIZE_SCENE_B_NAME,
  type SceneRectCells,
} from '../support/scene-resize';
import { blockingViolations } from './axe';
import {
  expectMapPreviewsReady,
  expectNoToasts,
  openLocationOverview,
  openScratchScenesTab,
  seedScratchParty,
} from './editor-helpers';
import { expectNoHorizontalOverflow, expectNoRawI18nKeys } from './helpers';

/**
 * ─── LANDMARK: SCENE RESIZE VISUAL HELPERS ────────────────────────────────
 * Общая обвязка сценария A для desktop- и tablet-спек: сид временного стола
 * «Edge hall» 130×130 с A 4×4 в (126,0) и B 4×4 в (126,4), проверка обзора
 * (холст, строки списка, плитки карты и отсутствие нахлёста) и сверка
 * серверной раскладки после PATCH.
 *
 * Плитки карты позиционируются процентами от холста (`canvasTilePercent`),
 * поэтому их клеточная геометрия читается из inline-стилей `left/top/width/
 * height` и сверяется с ожидаемыми прямоугольниками; дополнительно рамки
 * плиток в пикселях не должны пересекаться. Это ловит и ошибку раскладки, и
 * ошибку отрисовки, не завися от размера кадра.
 */

export interface ResizeScratch {
  partyId: string;
  locationId: string;
  aId: string;
  bId: string;
}

/** Временный стол сценария A: 130×130, A 4×4 в (126,0), B 4×4 в (126,4). */
export async function seedResizeParty(
  page: Page,
  context: BrowserContext,
): Promise<ResizeScratch> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Resize scratch',
    chapters: ['Chapter One'],
    locations: [
      {
        chapter: 0,
        name: RESIZE_LOCATION_NAME,
        cols: RESIZE_CANVAS_BEFORE.cols,
        rows: RESIZE_CANVAS_BEFORE.rows,
        grid: RESIZE_CELL,
        background: RESIZE_BACKGROUND,
        scenes: [
          {
            name: RESIZE_SCENE_A_NAME,
            grid: RESIZE_GRID_A_BEFORE,
            x: RESIZE_PLACEMENT_BEFORE.a.x,
            y: RESIZE_PLACEMENT_BEFORE.a.y,
          },
          {
            name: RESIZE_SCENE_B_NAME,
            grid: RESIZE_GRID_B,
            x: RESIZE_PLACEMENT_BEFORE.b.x,
            y: RESIZE_PLACEMENT_BEFORE.b.y,
          },
        ],
      },
    ],
  });
  const locationId = scratch.locationIds[0];
  const aId = scratch.sceneIds[RESIZE_SCENE_A_NAME];
  const bId = scratch.sceneIds[RESIZE_SCENE_B_NAME];
  expect(locationId, 'локация сценария ресайза создана').toBeTruthy();
  expect(aId, 'сцена A создана').toBeTruthy();
  expect(bId, 'сосед B создан').toBeTruthy();
  return { partyId: scratch.partyId, locationId, aId, bId };
}

export interface ResizeLayoutWant {
  canvas: { cols: number; rows: number };
  placement: { a: { x: number; y: number }; b: { x: number; y: number } };
  gridA: { cols: number; rows: number };
  gridB: { cols: number; rows: number };
}

/** Ожидаемая раскладка до ресайза: 130×130, A (126,0) 4×4, B (126,4) 4×4. */
export const RESIZE_LAYOUT_BEFORE: ResizeLayoutWant = {
  canvas: RESIZE_CANVAS_BEFORE,
  placement: RESIZE_PLACEMENT_BEFORE,
  gridA: RESIZE_GRID_A_BEFORE,
  gridB: RESIZE_GRID_B,
};

/** Ожидаемая раскладка после ресайза: 150×130, A (126,0) 24×8, B (122,4) 4×4. */
export const RESIZE_LAYOUT_AFTER: ResizeLayoutWant = {
  canvas: RESIZE_CANVAS_AFTER,
  placement: RESIZE_PLACEMENT_AFTER,
  gridA: RESIZE_GRID_A_AFTER,
  gridB: RESIZE_GRID_B,
};

/**
 * Клеточный прямоугольник плитки сцены на карте локации: inline-стили
 * `left/top/width/height` заданы процентами от холста.
 */
async function readTileCells(
  page: Page,
  map: Locator,
  sceneId: string,
): Promise<SceneRectCells> {
  const wrap = page.locator(
    `[data-testid="location-map-tile-wrap"][data-scene-id="${sceneId}"]`,
  );
  await expect(wrap, `плитка сцены ${sceneId}`).toHaveCount(1);
  const style = await wrap.evaluate((element) => {
    const node = element as HTMLElement;
    return {
      left: Number.parseFloat(node.style.left),
      top: Number.parseFloat(node.style.top),
      width: Number.parseFloat(node.style.width),
      height: Number.parseFloat(node.style.height),
    };
  });
  const cols = Number(await map.getAttribute('data-cols'));
  const rows = Number(await map.getAttribute('data-rows'));
  expect(cols, 'холст карты в клетках').toBeGreaterThan(0);
  expect(rows, 'холст карты в клетках').toBeGreaterThan(0);
  // Браузер сериализует проценты в inline-стиле с ограниченной точностью
  // (96.9231% вместо 96.923076…), поэтому клетка восстанавливается с
  // погрешностью ~1e-5; округляем до 1e-4 клетки, чтобы границы и касания
  // сцен сравнивались точно (126 + 4 = 130, а не 130.00003).
  const cell = (value: number) => Math.round(value * 10_000) / 10_000;
  return {
    x: cell((style.left / 100) * cols),
    y: cell((style.top / 100) * rows),
    cols: cell((style.width / 100) * cols),
    rows: cell((style.height / 100) * rows),
  };
}

function expectCellsClose(
  label: string,
  actual: SceneRectCells,
  expected: SceneRectCells,
): void {
  // Проценты в inline-стиле браузер сериализует с ограниченной точностью
  // (например, 96.9231% вместо 96.923076…), поэтому клетка восстанавливается
  // с погрешностью ~1e-4; 1e-3 клетки — заведомо меньше пикселя.
  expect(actual.x, `${label}: x в клетках`).toBeCloseTo(expected.x, 3);
  expect(actual.y, `${label}: y в клетках`).toBeCloseTo(expected.y, 3);
  expect(actual.cols, `${label}: ширина в клетках`).toBeCloseTo(
    expected.cols,
    3,
  );
  expect(actual.rows, `${label}: высота в клетках`).toBeCloseTo(
    expected.rows,
    3,
  );
}

function overlapOnAxis(
  first: { start: number; size: number },
  second: { start: number; size: number },
): number {
  return (
    Math.min(first.start + first.size, second.start + second.size) -
    Math.max(first.start, second.start)
  );
}

/**
 * Проверить обзор локации в ожидаемой раскладке: заголовок и метаданные
 * холста, подписи позиций в списке, плитки карты (позиция/размер в клетках),
 * отсутствие нахлёста и выхода за холст, отсутствие ошибок раскладки.
 */
export async function expectResizeOverview(
  page: Page,
  scratch: ResizeScratch,
  want: ResizeLayoutWant,
): Promise<void> {
  const overview = page.getByTestId('location-overview');
  await expect(overview).toBeVisible();
  await expect(page.getByTestId('location-title')).toHaveText(
    RESIZE_LOCATION_NAME,
  );
  await expect(overview).toContainText(
    `Scenes: 2 · ${want.canvas.cols}×${want.canvas.rows} cells`,
  );
  const map = page.getByTestId('location-map');
  await expect(map).toHaveAttribute('data-cols', String(want.canvas.cols));
  await expect(map).toHaveAttribute('data-rows', String(want.canvas.rows));
  await expectMapPreviewsReady(page, 2);

  const row = (id: string) =>
    page.locator(`[data-testid="location-scene-row"][data-scene-id="${id}"]`);
  await expect(page.getByTestId('location-scene-row')).toHaveCount(2);
  await expect(row(scratch.aId)).toContainText(RESIZE_SCENE_A_NAME);
  await expect(row(scratch.bId)).toContainText(RESIZE_SCENE_B_NAME);
  await expect(
    row(scratch.aId).getByTestId('location-scene-position'),
    'позиция A в списке',
  ).toHaveText(`x ${want.placement.a.x} · y ${want.placement.a.y}`);
  await expect(
    row(scratch.bId).getByTestId('location-scene-position'),
    'позиция B в списке',
  ).toHaveText(`x ${want.placement.b.x} · y ${want.placement.b.y}`);

  const expectedA: SceneRectCells = { ...want.placement.a, ...want.gridA };
  const expectedB: SceneRectCells = { ...want.placement.b, ...want.gridB };
  const tileA = await readTileCells(page, map, scratch.aId);
  const tileB = await readTileCells(page, map, scratch.bId);
  expectCellsClose('плитка A', tileA, expectedA);
  expectCellsClose('плитка B', tileB, expectedB);
  expect(rectsOverlapCells(tileA, tileB), 'A и B не пересекаются').toBe(false);
  expect(rectInsideCanvas(tileA, want.canvas), 'A внутри холста').toBe(true);
  expect(rectInsideCanvas(tileB, want.canvas), 'B внутри холста').toBe(true);

  // Пиксельные рамки плиток тоже не пересекаются: касание стороной — норма,
  // поэтому допускаем 1 px на округление, но не нахлёст.
  const boxA = await page
    .locator(
      `[data-testid="location-map-tile-wrap"][data-scene-id="${scratch.aId}"]`,
    )
    .boundingBox();
  const boxB = await page
    .locator(
      `[data-testid="location-map-tile-wrap"][data-scene-id="${scratch.bId}"]`,
    )
    .boundingBox();
  expect(boxA, 'рамка плитки A').not.toBeNull();
  expect(boxB, 'рамка плитки B').not.toBeNull();
  const overlapX = overlapOnAxis(
    { start: boxA!.x, size: boxA!.width },
    { start: boxB!.x, size: boxB!.width },
  );
  const overlapY = overlapOnAxis(
    { start: boxA!.y, size: boxA!.height },
    { start: boxB!.y, size: boxB!.height },
  );
  expect(
    overlapX <= 1 || overlapY <= 1,
    `рамки плиток не пересекаются (пересечение ${overlapX.toFixed(1)}×${overlapY.toFixed(1)} px)`,
  ).toBe(true);

  await expect(page.getByTestId('location-map-collision')).toHaveCount(0);
  await expect(page.getByTestId('layout-error')).toHaveCount(0);
}

interface SavedLocationSummary {
  id: string;
  cols: number;
  rows: number;
  scenes: Array<{ sceneId: string; x: number; y: number }>;
}

interface SavedSceneSummary {
  id: string;
  name: string;
  grid: { cols: number; rows: number; unit: string; size: number };
}

interface SavedSceneList {
  scenes: SavedSceneSummary[];
  locations: SavedLocationSummary[];
}

/**
 * Сверить серверную раскладку после PATCH: холст 150×130, A осталась в
 * (126,0) и выросла до 24×8, B сдвинут в (122,4) без нахлёста. Читаем список
 * тем же API, что и клиент, — это фиксирует и ответ PATCH, и то, что увидят
 * обзор/список после `loadList`.
 */
export async function expectResizeSavedLayout(
  page: Page,
  scratch: ResizeScratch,
): Promise<void> {
  const response = await page.request.get(
    `/api/parties/${scratch.partyId}/scenes`,
  );
  expect(response.status(), 'GET списка сцен после ресайза').toBe(200);
  const list = (await response.json()) as SavedSceneList;
  const location = list.locations.find(
    (item) => item.id === scratch.locationId,
  );
  expect(location, 'локация в списке сцен').toBeDefined();
  expect(location!.cols, 'холст локации после авто-фита').toBe(
    RESIZE_CANVAS_AFTER.cols,
  );
  expect(location!.rows, 'холст локации после авто-фита').toBe(
    RESIZE_CANVAS_AFTER.rows,
  );
  expect(location!.scenes, 'расстановка после авто-фита').toEqual([
    {
      sceneId: scratch.aId,
      x: RESIZE_PLACEMENT_AFTER.a.x,
      y: RESIZE_PLACEMENT_AFTER.a.y,
    },
    {
      sceneId: scratch.bId,
      x: RESIZE_PLACEMENT_AFTER.b.x,
      y: RESIZE_PLACEMENT_AFTER.b.y,
    },
  ]);
  const scene = (id: string) => list.scenes.find((item) => item.id === id);
  expect(scene(scratch.aId)?.grid, 'сетка A после ресайза').toMatchObject(
    RESIZE_GRID_A_AFTER,
  );
  expect(scene(scratch.bId)?.grid, 'сетка B не изменилась').toMatchObject(
    RESIZE_GRID_B,
  );
  expect(scene(scratch.aId)?.name).toBe(RESIZE_SCENE_A_NAME);
  expect(scene(scratch.bId)?.name).toBe(RESIZE_SCENE_B_NAME);
}

/**
 * Открыть обзор «Edge hall» с исходной раскладкой: вкладка сцен → карточка
 * локации → проверка 130×130, A (126,0), B (126,4).
 */
export async function openResizeOverview(
  page: Page,
  scratch: ResizeScratch,
  want: ResizeLayoutWant,
): Promise<void> {
  await openScratchScenesTab(page, scratch.partyId);
  await openLocationOverview(page, RESIZE_LOCATION_NAME);
  await expectResizeOverview(page, scratch, want);
}

/**
 * Сквозной шаг редактора: «Edit» сцены A → `#scene-cols`/`#scene-rows`
 * 4×4 → 24×8 → «Готово» → PATCH с новой сеткой. На планшете свойства скрыты
 * до явного открытия: выезжает панель 340 px, затем вкладка «Сцена». После
 * «Готово» ждём закрытия оверлея и возврата к обзору.
 */
export async function applyResizeInEditor(
  page: Page,
  scratch: ResizeScratch,
  options: { slideOver?: boolean } = {},
): Promise<void> {
  await page
    .locator(
      `[data-testid="location-scene-row"][data-scene-id="${scratch.aId}"]`,
    )
    .getByTestId('location-scene-edit')
    .click();
  const overlay = page.getByTestId('scene-editor-overlay');
  await expect(overlay).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();

  if (options.slideOver) {
    const toggle = page.getByTestId('scene-editor-properties-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('scene-properties-panel')).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('scene-properties-panel')).toBeVisible();
  }

  await overlay.getByRole('tab', { name: 'Scene' }).click();
  const colsInput = page.locator('#scene-cols');
  const rowsInput = page.locator('#scene-rows');
  await expect(colsInput).toHaveValue(String(RESIZE_GRID_A_BEFORE.cols));
  await expect(rowsInput).toHaveValue(String(RESIZE_GRID_A_BEFORE.rows));
  await expect(colsInput).toBeEnabled();
  await colsInput.fill(String(RESIZE_GRID_A_AFTER.cols));
  await rowsInput.fill(String(RESIZE_GRID_A_AFTER.rows));
  await expect(colsInput).toHaveValue(String(RESIZE_GRID_A_AFTER.cols));
  await expect(rowsInput).toHaveValue(String(RESIZE_GRID_A_AFTER.rows));
  await expect(page.getByTestId('scene-save-state')).toHaveText(
    'Unsaved changes',
  );

  // «Готово» сохраняет сцену: PATCH несёт новую сетку, сервер сам расширяет
  // холст и двигает соседа (без 409 и без ручных правок).
  const patchResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      response
        .url()
        .endsWith(`/api/parties/${scratch.partyId}/scenes/${scratch.aId}`),
  );
  await page.getByTestId('scene-editor-done').click();
  const patchResponse = await patchResponsePromise;
  expect(patchResponse.status(), 'PATCH ресайза сцены').toBe(200);
  const patchBody = patchResponse.request().postDataJSON() as {
    grid?: { cols?: number; rows?: number };
  };
  expect(patchBody.grid, 'PATCH несёт новую сетку A').toMatchObject(
    RESIZE_GRID_A_AFTER,
  );
  const patchResult = (await patchResponse.json()) as {
    scene?: { grid?: { cols?: number; rows?: number } };
  };
  expect(patchResult.scene?.grid, 'ответ PATCH с новой сеткой A').toMatchObject(
    RESIZE_GRID_A_AFTER,
  );
  await expect(overlay).toHaveCount(0);
  await expect(page.getByTestId('location-overview')).toBeVisible();
}

/**
 * Проверить обзор и серверную раскладку сразу после «Готово» (без F5):
 * холст 150×130, A (126,0) 24×8, B (122,4); ошибок/тостов/overflow/axe нет,
 * адрес по-прежнему указывает на локацию.
 */
export async function expectResizeAfterSave(
  page: Page,
  scratch: ResizeScratch,
  label: string,
): Promise<void> {
  await expectResizeOverview(page, scratch, RESIZE_LAYOUT_AFTER);
  await expectResizeSavedLayout(page, scratch);
  await expectNoToasts(page);
  await expect(
    page.getByTestId('scene-save-state'),
    'оверлей закрыт — бейджа сохранения нет',
  ).toHaveCount(0);
  expect(
    new URL(page.url()).searchParams.get('location'),
    'обзор локации остаётся в адресе',
  ).toBe(scratch.locationId);
  await expectNoRawI18nKeys(page, label);
  await expectNoHorizontalOverflow(page);
  expect(
    await blockingViolations(page),
    `${label}: axe serious/critical`,
  ).toEqual([]);
}
